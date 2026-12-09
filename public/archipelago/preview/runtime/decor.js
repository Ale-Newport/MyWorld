import * as THREE from 'three';
import {getTerrainQuery} from '../terrain-query.js';
import {SEA_LEVEL} from '../world-config.js';
import {GROUND,plainGeometry,rasterGround,drain} from './ground-raster.js';
/* THE ISLAND'S SMALL THINGS — fallen leaves and petals, flowers and clover, twigs, cones and pebbles, tufts of grass along
   the edges of paths and roads, worn soil under the trees, leaves falling from the canopies, butterflies over the
   flowers and a few birds.

   Placement is deterministic: everything is derived from the world document itself (where the trees, flower patches and
   rocks stand, what the ground is made of) with a hash of each source's position, so the same world always grows the same
   decor, an edited world regrows around its edits, and nothing depends on the order things were loaded in. The ground is
   read once into a 1 m map (runtime: groundMap): grass, sand and soil from the terrain's own vertex colours, paving and
   roads from the surfaces laid over it, and the footprint of everything that stands on it. Decor only lands where it
   fits: flowers, clover, pebbles and tufts on open grass, clear of paving, roads and objects; leaves under and downwind of
   their tree (on the road too, where the car can scatter them); never in water or inside anything. Each piece sits on the
   ground's height at its own spot (the terrain's triangles, or the paving's), so nothing floats or sinks.

   Drawing: one atlas texture drawn here at start-up (procedural; no image files), one material for every flat and upright
   piece and one for pebbles, in 40 m chunks: a handful of draw calls in view, culled by chunk, faded out with distance in
   the vertex shader (no popping), never shadow casters (the sun's shadow rig never redraws for them). Wind, the car's push
   on tufts and flowers, the falling leaves, the butterflies and the birds are all animated on the GPU from a few uniforms.
   The CPU moves only the leaves the car actually touches: those within reach of the car are found through a 4 m grid,
   given a push, flown for a moment and put down where they land, a few dozen instance matrices at most, uploaded as one
   range per chunk. There is no physics body and no scene node per leaf.

   Quality: TIERS by the GPU governor's level and a touch screen (how much is grown, how far it is drawn, how many falling
   leaves, butterflies and birds), and the CPU governor's tier at run time (fewer creatures, no interaction at tier 2). */

/** Chunking: off. Measured on a phone (CPU ×4), ~60 chunked instanced meshes in view cost more in draw calls (+1 ms a frame, frames over 25 ms ×10)
 * than the GPU saves by culling them: the whole decor is ~4k instances of 4 to 8 vertices. So each kind is ONE instanced mesh for the island (3 draws),
 * and distance is handled in the vertex shader (a piece past the fade collapses to nothing: no fragment runs). CHUNK stays for a world many times larger. */
export const CHUNK=Infinity;
/** By quality tier (0 best): density of what is grown, fade distances (m), the creatures, and whether the car moves leaves. */
export const TIERS=Object.freeze([
 Object.freeze({density:1,fade:[58,88],falling:24,butterflies:8,birds:5,interact:true}),
 Object.freeze({density:.6,fade:[46,70],falling:12,butterflies:5,birds:3,interact:true}),
 Object.freeze({density:.35,fade:[34,52],falling:0,butterflies:0,birds:0,interact:false}),
]);
/** What a cell of the ground map is (runtime/ground-raster.js). */
export {GROUND};

/* ---- deterministic randomness --------------------------------------------------------------------------------------- */
/** A 32-bit hash of up to three numbers (positions in cm, indices), as a float in [0, 1). */
export function hash3(a,b=0,c=0){
 let h=Math.imul((a|0)^0x9e3779b9,0x85ebca6b)^Math.imul((b|0)+0x7f4a7c15,0xc2b2ae35)^Math.imul((c|0)+0x165667b1,0x27d4eb2f);
 h^=h>>>15;h=Math.imul(h,0x2c1b3c6d);h^=h>>>12;h=Math.imul(h,0x297a2d39);h^=h>>>15;
 return (h>>>0)/4294967296;
}
/** A small seeded generator (mulberry32) for the pieces around one source. */
export function rng(seed){let t=(seed*4294967296)>>>0||1;return ()=>{t=(t+0x6d2b79f5)>>>0;let r=Math.imul(t^(t>>>15),1|t);r=(r+Math.imul(r^(r>>>7),61|r))^r;return ((r^(r>>>14))>>>0)/4294967296;};}

/* ---- the ground ----------------------------------------------------------------------------------------------------- */
const shown=o=>{for(let p=o;p;p=p.parent)if((!p.visible&&!p.userData.batched)||p.userData.deleted||p.userData.editorOnly)return false;return true;};
const isTerrain=d=>d.terrain||d.landTile||d.mapTerrainGenerated;
const isWater=d=>d.sea||d.waterObject||d.waterSurface||d.derivedWater||d.surface_type==='water';
const isSurface=(o,d)=>(d.ground_surface&&!isTerrain(d))||d.road_points||d.roadDefinition||d.roadPart||d.experienceSurface||d.mapSurface||d.surfaceDefinition||/^Ground_/.test(o.material?.name??'');
const sourceOf=o=>{for(let p=o.parent;p;p=p.parent){const hit=SOURCES.find(([,re])=>re.test(p.name));if(hit)return hit[0];}return null;};
/** The ground, read once into a grid: what each metre is (GROUND) and how high paving is where there is some. `heightAt(x, z)` is exact: the paving's, else the terrain's own triangles.
 * In two parts: scanGround() reads the world as it stands (which meshes, their matrices, their triangles as plain arrays: quick), and rasterGround()
 * (runtime/ground-raster.js) does the arithmetic on those plain numbers, here, or in the player in a worker while the main thread readies the drive (Decor.prepare). */
export function groundMap(root,options){const scan=scanGround(root,options);return groundOf(scan,drain(rasterGround(scan.job)));}
/** What the ground map is made of, as the world is now: `job`, the terrain, the paving and roads and what stands on the ground as plain numbers for rasterGround(), and
 * the terrain query that answers heights between them. `copy`: the job's arrays are its own, and `transfer` lists their buffers (for a worker). */
export function scanGround(root,{cell=1,seaLevel=root.userData.seaLevel??SEA_LEVEL,copy=false}={}){
 root.updateMatrixWorld(true);
 const terrains=[],surfaces=[],solids=[],box=new THREE.Box3(),bounds=new THREE.Box3(),im=new THREE.Matrix4(),plain=new Map();
 const geometry=g=>{let p=plain.get(g);if(!p)plain.set(g,p=plainGeometry(g,copy));return p;},entry=o=>({geometry:geometry(o.geometry),matrix:o.matrixWorld.elements.slice()});
 root.traverse(o=>{
  if(!o.isMesh||!o.geometry?.attributes.position||!shown(o))return;const d=o.userData;
  if(d.runtime_collider||d.meadowGrass||d.unselectable&&!isTerrain(d)&&!isSurface(o,d))return;
  // A tree stands on its trunk (its canopy is no obstacle to what lies under it); a flower patch is where flowers go.
  const plant=sourceOf(o);if(plant==='flowers'||plant&&plant!=='rocks'&&!/Trunk|stem/i.test(o.name))return;
  if(isTerrain(d)&&!d.sea){const base=o.material?.color;terrains.push({...entry(o),green:!o.geometry.attributes.color&&base&&base.g>base.r*1.1});o.geometry.boundingBox??o.geometry.computeBoundingBox();bounds.union(box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));return;}
  if(isWater(d)){solids.push(o);return;}
  if(isSurface(o,d)){surfaces.push(entry(o));return;}
  solids.push(o);
 });
 // Everything that stands on the ground (a building, a bench, a pond, a trunk): where it comes down to the ground. A small thing by its bounding box; a large one
 // (a building, a circuit's stands, a pond) by its own triangles near the ground, so the lawn inside a race circuit or beside a long wall is still lawn. Thin flat things are paving.
 const footprints=[],corners=b=>[b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z];
 for(const o of solids){
  o.geometry.boundingBox??o.geometry.computeBoundingBox();
  if(o.isInstancedMesh){for(let k=0;k<o.count;k++){o.getMatrixAt(k,im);box.copy(o.geometry.boundingBox).applyMatrix4(im.premultiply(o.matrixWorld));if(box.min.y<=2.2&&box.max.y>=seaLevel)footprints.push({box:corners(box),flat:false,pad:.25});}continue;}
  box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
  if(box.min.y>2.2||box.max.y<seaLevel)continue;
  const water=isWater(o.userData),flat=box.max.y-box.min.y<.12&&!water;
  if((box.max.x-box.min.x)*(box.max.z-box.min.z)<=12){footprints.push({box:corners(box),flat,pad:flat?0:.25});continue;}
  footprints.push({...entry(o),flat,top:box.min.y+1.4});
 }
 if(bounds.isEmpty())bounds.set(new THREE.Vector3(-1,0,-1),new THREE.Vector3(1,0,1));
 const minX=Math.floor(bounds.min.x),minZ=Math.floor(bounds.min.z),w=Math.ceil((bounds.max.x-minX)/cell)+1,h=Math.ceil((bounds.max.z-minZ)/cell)+1;
 const transfer=new Set();if(copy)for(const g of plain.values())for(const a of [g.position?.array,g.color?.array,g.index])if(a)transfer.add(a.buffer);
 return {job:{minX,minZ,w,h,cell,seaLevel,terrains,surfaces,footprints},transfer:[...transfer],query:getTerrainQuery(root),stats:{terrains:terrains.length,surfaces:surfaces.length,solids:solids.length}};
}
/** The ground map of a scan, from rasterGround()'s cells. */
function groundOf({job:{minX,minZ,w,h,cell,seaLevel},query,stats},{kind,paved}){
 const map={minX,minZ,w,h,cell,kind,paved,stats};
 map.index=(x,z)=>{const i=Math.floor((x-minX)/cell),j=Math.floor((z-minZ)/cell);return i<0||j<0||i>=w||j>=h?-1:j*w+i;};
 map.kindAt=(x,z)=>{const i=map.index(x,z);return i<0?GROUND.none:kind[i];};
 /** Every cell within r m of (x, z) is one of `kinds` (a bit mask of 1 << GROUND.*). */
 // Every cell within r of (x, z), the centre's always (offsets are whole cells from it, so r under a cell still checks the centre).
 map.all=(x,z,r,kinds)=>{const k=Math.floor(r/cell)*cell;for(let dz=-k;dz<=r;dz+=cell)for(let dx=-k;dx<=r;dx+=cell){if(dx*dx+dz*dz>r*r+.01)continue;const i=map.index(x+dx,z+dz);if(i<0||!((1<<kind[i])&kinds))return false;}return true;};
 map.heightAt=(x,z)=>{const i=map.index(x,z);if(i>=0&&kind[i]===GROUND.paved&&paved[i]===paved[i])return paved[i];return query.heightAt(x,z,{minHeight:seaLevel,fallback:null});};
 return map;
}
/** Runs a generator to its end in slices of `slice` ms, `pause` (an async yield to the main thread) between them. `spent` gets the time worked, waits left out. */
async function drainAsync(steps,pause,{slice=8,spent=null}={}){
 let r,t=performance.now(),worked=0;
 while(!(r=steps.next()).done){const now=performance.now();if(now-t>=slice){worked+=now-t;await pause();t=performance.now();}}
 worked+=performance.now()-t;if(spent)spent.ms=worked;
 return r.value;
}
/** rasterGround() in a module worker (runtime/ground-worker.js): a promise of its cells, or of null when there is no worker or it fails (the page then does it). */
function rasterInWorker({job,transfer}){
 let worker;
 try{worker=new Worker(new URL('./ground-worker.js',import.meta.url),{type:'module',name:'ground map'});}catch{return null;}
 return new Promise(resolve=>{
  const done=cells=>{worker.terminate();resolve(cells);};
  worker.onmessage=({data})=>done(data.error?null:data);
  worker.onerror=e=>{e.preventDefault();done(null);};worker.onmessageerror=()=>done(null);
  try{worker.postMessage(job,transfer);}catch{done(null);}
 });
}

/* ---- the sources: what grows decor ------------------------------------------------------------------------------------ */
const SOURCES=[['broadleaf',/^Broadleaf Tree\b/],['cherry',/^Cherry Blossom\b/],['snowPine',/^Snow Pine\b/],['pine',/^Pine\b/],['palm',/^Palm Tree\b/],['flowers',/^Flower Patch\b/],['rocks',/^Rock Cluster\b/]];
/** Every tree, flower patch and rock cluster in the world: position, size and a seed from the position (stable across loads and edits elsewhere). */
export function collectSources(root){
 const out=Object.fromEntries(SOURCES.map(([k])=>[k,[]])),p=new THREE.Vector3(),s=new THREE.Vector3();
 root.updateMatrixWorld(true);
 root.traverse(o=>{
  if(o.isMesh||!shown(o))return;const hit=SOURCES.find(([,re])=>re.test(o.name));if(!hit)return;
  for(let q=o.parent;q&&q!==root;q=q.parent)if(SOURCES.some(([,re])=>re.test(q.name)))return;
  o.getWorldPosition(p);o.getWorldScale(s);
  out[hit[0]].push({x:p.x,y:p.y,z:p.z,s:Math.max(.3,(Math.abs(s.x)+Math.abs(s.z))/2),seed:hash3(Math.round(p.x*100),Math.round(p.z*100),hit[0].length)});
 });
 return out;
}

/* ---- the atlas: every flat piece, drawn once --------------------------------------------------------------------------- */
const ATLAS=8,CELLS=Object.freeze({leafOval:0,leafOak:1,leafMaple:2,leafBirch:3,leafLong:4,leafCurl:5,petal:6,petalPair:7,clover:8,clover4:9,daisy:10,flower5:11,florets:12,twig:13,twigFork:14,soil:15,soilRound:16,cone:17,tuft:18,tuftTall:19,sprig:20,sprigBell:21,wing:22});
export {CELLS};
/** The atlas: 8×8 cells, drawn in light greys (an instance's colour gives the hue) with alpha. Deterministic; no image files. */
export function drawAtlas(size=1024){
 const canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(size,size):Object.assign(document.createElement('canvas'),{width:size,height:size});
 const g=canvas.getContext('2d'),c=size/ATLAS,R=rng(.4242);
 const at=(n,fn)=>{g.save();g.translate((n%ATLAS)*c+c/2,Math.floor(n/ATLAS)*c+c/2);g.scale(c/2,c/2);fn();g.restore();};
 const leaf=(shape,{veins=true,lobes=0,stem=.18}={})=>()=>{
  g.beginPath();shape();g.closePath();g.fillStyle='#f2f2f2';g.fill();
  const grad=g.createLinearGradient(-1,0,1,0);grad.addColorStop(0,'rgba(0,0,0,.10)');grad.addColorStop(.5,'rgba(0,0,0,0)');grad.addColorStop(1,'rgba(0,0,0,.16)');g.fillStyle=grad;g.fill();
  if(veins){g.strokeStyle='rgba(60,50,30,.16)';g.lineWidth=.035;g.beginPath();g.moveTo(0,.92);g.lineTo(0,-.85);for(let k=1;k<=2+lobes;k++){const y=.55-k*.42;g.moveTo(0,y+.12);g.lineTo(-.42,y-.12);g.moveTo(0,y+.12);g.lineTo(.42,y-.12);}g.stroke();}
  g.strokeStyle='rgba(80,60,30,.6)';g.lineWidth=.06;g.beginPath();g.moveTo(0,.88);g.lineTo(0,.88+stem);g.stroke();
 };
 at(CELLS.leafOval,leaf(()=>{g.moveTo(0,.9);g.bezierCurveTo(.62,.55,.62,-.45,0,-.95);g.bezierCurveTo(-.62,-.45,-.62,.55,0,.9);}));
 at(CELLS.leafOak,leaf(()=>{g.moveTo(0,.9);for(let k=0;k<4;k++){const y=.6-k*.42;g.quadraticCurveTo(.62,y+.1,.38,y-.08);g.quadraticCurveTo(.5,y-.2,.3,y-.28);}g.quadraticCurveTo(.15,-.95,0,-.95);for(let k=3;k>=0;k--){const y=.6-k*.42;g.quadraticCurveTo(-.5,y-.2,-.38,y-.08);g.quadraticCurveTo(-.62,y+.1,-.3,y+.18);}},{lobes:1}));
 at(CELLS.leafMaple,leaf(()=>{const pts=[];for(let k=0;k<=10;k++){const a=Math.PI*(.5+k/10*1.0)+Math.PI*.5,r=k%2?.38:.92;pts.push([Math.cos(a)*r,Math.sin(a)*r-.05]);}g.moveTo(0,.85);for(const [x,y] of pts)g.lineTo(x*.95,y);g.lineTo(0,.85);},{veins:false}));
 at(CELLS.leafBirch,leaf(()=>{g.moveTo(0,.7);g.bezierCurveTo(.7,.5,.5,-.4,0,-.8);g.bezierCurveTo(-.5,-.4,-.7,.5,0,.7);}));
 at(CELLS.leafLong,leaf(()=>{g.moveTo(0,.95);g.bezierCurveTo(.32,.5,.28,-.5,0,-.98);g.bezierCurveTo(-.28,-.5,-.32,.5,0,.95);}));
 at(CELLS.leafCurl,leaf(()=>{g.moveTo(0,.9);g.bezierCurveTo(.75,.4,.3,-.6,-.1,-.92);g.bezierCurveTo(-.5,-.3,-.45,.55,0,.9);}));
 const petal=()=>{g.beginPath();g.moveTo(0,.8);g.bezierCurveTo(.55,.4,.5,-.55,0,-.78);g.bezierCurveTo(-.5,-.55,-.55,.4,0,.8);g.fillStyle='#f6f6f6';g.fill();g.beginPath();g.moveTo(0,-.78);g.lineTo(.08,-.55);g.lineTo(-.08,-.55);g.fillStyle='rgba(255,255,255,1)';g.fill();};
 at(CELLS.petal,()=>{g.scale(.6,.6);petal();});
 at(CELLS.petalPair,()=>{g.save();g.translate(-.3,.1);g.rotate(-.5);g.scale(.5,.5);petal();g.restore();g.translate(.32,-.15);g.rotate(.7);g.scale(.46,.46);petal();});
 const heart=(a)=>{g.save();g.rotate(a);g.beginPath();g.moveTo(0,0);g.bezierCurveTo(.5,-.1,.62,-.62,.25,-.68);g.bezierCurveTo(.1,-.7,0,-.6,0,-.5);g.bezierCurveTo(0,-.6,-.1,-.7,-.25,-.68);g.bezierCurveTo(-.62,-.62,-.5,-.1,0,0);g.fillStyle='#f0f0f0';g.fill();g.strokeStyle='rgba(255,255,255,.5)';g.lineWidth=.035;g.beginPath();g.moveTo(0,-.08);g.lineTo(0,-.5);g.stroke();g.restore();};
 at(CELLS.clover,()=>{for(let k=0;k<3;k++)heart(k*Math.PI*2/3);});
 at(CELLS.clover4,()=>{g.scale(.92,.92);for(let k=0;k<4;k++)heart(k*Math.PI/2+.2);});
 const centre=(r,col)=>{g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.fillStyle=col;g.fill();};
 at(CELLS.daisy,()=>{for(let k=0;k<12;k++){g.save();g.rotate(k*Math.PI/6);g.beginPath();g.ellipse(0,-.52,.13,.4,0,0,Math.PI*2);g.fillStyle='#fbfbfb';g.fill();g.restore();}centre(.22,'#e8b62c');});
 at(CELLS.flower5,()=>{for(let k=0;k<5;k++){g.save();g.rotate(k*Math.PI*2/5);g.beginPath();g.ellipse(0,-.45,.33,.42,0,0,Math.PI*2);g.fillStyle='#f4f4f4';g.fill();g.restore();}centre(.18,'#f3d36a');});
 at(CELLS.florets,()=>{for(const [x,y,r] of [[-.4,-.2,.3],[.35,-.35,.26],[.05,.4,.32]]){g.save();g.translate(x,y);for(let k=0;k<5;k++){g.save();g.rotate(k*Math.PI*2/5);g.beginPath();g.ellipse(0,-r*.55,r*.32,r*.5,0,0,Math.PI*2);g.fillStyle='#f4f4f4';g.fill();g.restore();}centre(r*.25,'#f0cf5c');g.restore();}});
 const stick=(pts,wd)=>{g.lineCap='round';g.strokeStyle='#e0e0e0';g.lineWidth=wd;g.beginPath();g.moveTo(...pts[0]);for(const p of pts.slice(1))g.lineTo(...p);g.stroke();g.strokeStyle='rgba(0,0,0,.18)';g.lineWidth=wd*.35;g.stroke();};
 at(CELLS.twig,()=>{stick([[-.9,.1],[-.3,0],[.2,.06],[.9,-.05]],.12);stick([[.2,.06],[.5,-.3]],.07);});
 at(CELLS.twigFork,()=>{stick([[-.85,.3],[0,0],[.85,-.25]],.11);stick([[0,0],[.35,.45]],.08);stick([[-.4,.15],[-.6,-.25]],.06);});
 const blob=(r0,wobble,n,core)=>{g.beginPath();for(let k=0;k<=n;k++){const a=k/n*Math.PI*2,r=r0*(1+Math.sin(a*3+R()*.5)*wobble+Math.sin(a*7+1.3)*wobble*.5+(R()-.5)*wobble*.6);k?g.lineTo(Math.cos(a)*r,Math.sin(a)*r):g.moveTo(Math.cos(a)*r,Math.sin(a)*r);}g.closePath();const grad=g.createRadialGradient(0,0,0,0,0,r0);grad.addColorStop(0,core);grad.addColorStop(1,'#eaeaea');g.fillStyle=grad;g.fill();};
 at(CELLS.soil,()=>blob(.9,.12,48,'#c8c8c8'));
 at(CELLS.soilRound,()=>blob(.85,.07,40,'#bdbdbd'));
 // Worn ground thins out into the grass: specks punched out of its rim, more of them towards the edge (alpha-tested, so a grainy edge like the terrain's own grain). Drawing only, no read-back.
 for(const n of [CELLS.soil,CELLS.soilRound])at(n,()=>{g.globalCompositeOperation='destination-out';g.fillStyle='#000';for(let k=0;k<3200;k++){const a=R()*Math.PI*2,r=.95*(.42+.58*(1-(1-R())**2)),d=.022+R()*.03;g.fillRect(Math.cos(a)*r-d/2,Math.sin(a)*r-d/2,d,d);}g.globalCompositeOperation='source-over';});
 at(CELLS.cone,()=>{g.beginPath();g.ellipse(0,0,.38,.75,0,0,Math.PI*2);g.fillStyle='#e6e6e6';g.fill();g.strokeStyle='rgba(0,0,0,.25)';g.lineWidth=.05;for(let k=-3;k<=3;k++){g.beginPath();g.moveTo(-.36,k*.2);g.quadraticCurveTo(0,k*.2+.16,.36,k*.2);g.stroke();}});
 // Upright pieces (seen from the side): the bottom of the cell is the ground.
 const blades=(n,hgt,spread,green=false)=>{for(let k=0;k<n;k++){const x=(k/(n-1)-.5)*spread+(R()-.5)*.1,lean=(R()-.5)*.5,top=-1+hgt*(.6+R()*.4)*2,l=R()*24;g.beginPath();g.moveTo(x-.09,1);g.quadraticCurveTo(x+lean*.4,(1+top)/2,x+lean,top);g.quadraticCurveTo(x+lean*.4+.06,(1+top)/2,x+.09,1);g.closePath();g.fillStyle=green?`rgb(${112+l},${150+l},${70+l*.5})`:`rgb(${226+l},${226+l},${226+l})`;g.fill();}};
 at(CELLS.tuft,()=>blades(9,.55,1.2));
 at(CELLS.tuftTall,()=>blades(12,.92,1.4));
 at(CELLS.sprig,()=>{blades(5,.5,.7,true);for(const [x,y] of [[-.15,-.55],[.2,-.75],[0,-.2]]){g.save();g.translate(x,y);g.scale(.18,.18);for(let k=0;k<5;k++){g.save();g.rotate(k*Math.PI*2/5);g.beginPath();g.ellipse(0,-.5,.38,.5,0,0,Math.PI*2);g.fillStyle='#fafafa';g.fill();g.restore();}centre(.3,'#f2cf55');g.restore();}});
 at(CELLS.sprigBell,()=>{blades(4,.6,.5,true);for(const [x,y] of [[-.1,-.6],[.18,-.4],[-.02,-.85]]){g.beginPath();g.ellipse(x,y,.1,.14,0,0,Math.PI*2);g.fillStyle='#cdb8f0';g.fill();}});
 at(CELLS.wing,()=>{g.beginPath();g.moveTo(-.05,0);g.bezierCurveTo(-.2,-.95,-1,-.9,-.92,-.25);g.bezierCurveTo(-.88,.1,-.6,.2,-.05,.05);g.bezierCurveTo(-.5,.3,-.75,.85,-.35,.82);g.bezierCurveTo(-.15,.8,-.05,.4,-.05,0);g.fillStyle='#f4f4f4';g.fill();g.strokeStyle='rgba(20,20,20,.5)';g.lineWidth=.06;g.stroke();g.beginPath();g.arc(-.6,-.45,.12,0,Math.PI*2);g.fillStyle='rgba(30,30,30,.35)';g.fill();});
 const texture=new THREE.CanvasTexture(canvas);
 texture.name='Decor atlas';texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.needsUpdate=true;
 return texture;
}

/* ---- placement -------------------------------------------------------------------------------------------------------- */
const MASK=Object.freeze({leaf:1<<GROUND.grass|1<<GROUND.soil|1<<GROUND.paved,grass:1<<GROUND.grass,ground:1<<GROUND.grass|1<<GROUND.soil});
const PALETTE=Object.freeze({
 leaves:['#b08a3c','#c79a45','#94703a','#a9a04a','#869441','#cf8a3a','#dcb253','#a45e33','#7c8d3d','#bd6f36','#e0c066','#8b5a32'],
 petals:['#f6c1cc','#f3b3c1','#fbd6de','#eea6b8','#f8cad3'],
 cones:['#7a5534','#8a6240','#6c4a2e'],twigs:['#7b5f43','#6e5139','#8a6d4f'],
 soil:['#857a4e','#8c8053','#7d744a'],needles:['#7b6440','#836b44'],worn:['#9a8a5c','#a29262'],
 flowers:['#ffffff','#fff2a8','#f7b6d2','#cdb8f0','#b8d4f5','#f8b49a','#ffffff'],
 clover:['#4f8a32','#5a9437','#46802e'],tufts:['#5d8a2c','#6a9633','#527f27','#73a03a'],
 pebbles:['#9c9a90','#a8a39a','#8e8c84','#b3ada2','#7f7d76'],
});
const pick=(list,u)=>list[Math.min(list.length-1,Math.floor(u*list.length))];
/** Where everything goes, from the ground map and the sources: plain records (x, y, z, yaw, sx, sy, sz, cell, colour, flutter, movable, tiltX, tiltZ) in three lists.
 * `leaves` and `detail` scale what is grown (0..2, the Environment settings, times the quality tier's density); `wind` is the direction leaves drift to. */
export function placeDecor(map,sources,{leaves=1,detail=1,wind={x:.94,z:-.34}}={}){
 const cards=[],uprights=[],pebbles=[],stats={leaves:0,petals:0,flowers:0,clover:0,twigs:0,cones:0,soil:0,tufts:0,sprigs:0,pebbles:0,rejected:0};
 const put=(list,x,z,mask,r,piece,stat)=>{
  if(!map.all(x,z,r,mask)){stats.rejected++;return false;}
  const y=map.heightAt(x,z);if(y===null||y===undefined||!Number.isFinite(y)){stats.rejected++;return false;}
  piece.x=x;piece.y=y;piece.z=z;list.push(piece);stats[stat]++;return true;
 };
 // A bed centred on a trunk (whose own cell is blocked): it goes down when the ground all round the trunk is open grass or soil.
 const bed=(list,x,z,size,piece,stat)=>{
  for(let k=0;k<6;k++){const a=k/6*Math.PI*2;if(!map.all(x+Math.cos(a)*size*.34,z+Math.sin(a)*size*.34,0,MASK.ground)){stats.rejected++;return false;}}
  const y=map.heightAt(x,z);if(y===null||y===undefined||!Number.isFinite(y)){stats.rejected++;return false;}
  piece.x=x;piece.y=y;piece.z=z;list.push(piece);stats[stat]++;return true;
 };
 const card=(cell,size,colour,{flutter=0,movable=0,tilt=.1,aspect=1,u}={})=>({yaw:u()*Math.PI*2,sx:size,sy:1,sz:size*aspect,cell,colour,flutter,movable,tiltX:(u()-.5)*tilt,tiltZ:(u()-.5)*tilt});
 const LEAF_CELLS=[CELLS.leafOval,CELLS.leafOak,CELLS.leafMaple,CELLS.leafBirch,CELLS.leafLong,CELLS.leafCurl];
 // Under and downwind of each broadleaf tree: its leaves, a few twigs, the soil worn bare under the canopy, tufts at the trunk.
 for(const t of sources.broadleaf){
  const u=rng(t.seed),canopy=2.5*t.s,n=Math.round(34*leaves*t.s);
  for(let k=0;k<n;k++){
   let x,z;if(u()<.72){const a=u()*Math.PI*2,r=canopy*Math.sqrt(u())*1.05;x=t.x+Math.cos(a)*r;z=t.z+Math.sin(a)*r;}
   else{const along=canopy*(1+u()*1.6),side=(u()-.5)*canopy*1.2;x=t.x+wind.x*along-wind.z*side;z=t.z+wind.z*along+wind.x*side;}
   const leafCell=pick(LEAF_CELLS,u());put(cards,x,z,MASK.leaf,0,card(leafCell,.3+u()*.2,pick(PALETTE.leaves,u()),{flutter:1,movable:1,tilt:.3,aspect:1,u}),'leaves');
  }
  const twigs=Math.round(3*detail*t.s);for(let k=0;k<twigs;k++){const a=u()*Math.PI*2,r=canopy*Math.sqrt(u());put(cards,t.x+Math.cos(a)*r,t.z+Math.sin(a)*r,MASK.ground,0,card(u()<.5?CELLS.twig:CELLS.twigFork,.45+u()*.3,pick(PALETTE.twigs,u()),{u,tilt:.05}),'twigs');}
  if(detail>0){const sz=canopy*(.9+u()*.35);bed(cards,t.x+(u()-.5)*.4,t.z+(u()-.5)*.4,sz,card(u()<.6?CELLS.soil:CELLS.soilRound,sz,pick(PALETTE.soil,u()),{u,tilt:0}),'soil');}
  const tufts=Math.round(3*detail);for(let k=0;k<tufts;k++){const a=u()*Math.PI*2,r=.45+u()*.5*t.s;put(uprights,t.x+Math.cos(a)*r,t.z+Math.sin(a)*r,MASK.ground,0,{yaw:u()*Math.PI,sx:.45+u()*.3,sy:.32+u()*.22,sz:.45+u()*.3,cell:u()<.7?CELLS.tuft:CELLS.tuftTall,colour:pick(PALETTE.tufts,u()),flutter:0,movable:0,tiltX:0,tiltZ:0},'tufts');}
 }
 // Under the cherries: petals, pink and many.
 for(const t of sources.cherry){
  const u=rng(t.seed),canopy=2.4*t.s,n=Math.round(40*leaves*t.s);
  for(let k=0;k<n;k++){let x,z;if(u()<.8){const a=u()*Math.PI*2,r=canopy*Math.sqrt(u())*1.1;x=t.x+Math.cos(a)*r;z=t.z+Math.sin(a)*r;}else{const along=canopy*(1+u()*1.8),side=(u()-.5)*canopy;x=t.x+wind.x*along-wind.z*side;z=t.z+wind.z*along+wind.x*side;}
   put(cards,x,z,MASK.leaf,0,card(u()<.75?CELLS.petal:CELLS.petalPair,.13+u()*.08,pick(PALETTE.petals,u()),{flutter:1,movable:1,tilt:.3,u}),'petals');}
  if(detail>0)bed(cards,t.x,t.z,canopy*.95,card(CELLS.soilRound,canopy*.95,pick(PALETTE.soil,u()),{u,tilt:0}),'soil');
 }
 // Under pines: cones and a bed of needles.
 for(const t of [...sources.pine]){
  const u=rng(t.seed),reach=2.1*t.s,n=Math.round(5*detail*t.s);
  for(let k=0;k<n;k++){const a=u()*Math.PI*2,r=.6+reach*Math.sqrt(u());put(cards,t.x+Math.cos(a)*r,t.z+Math.sin(a)*r,MASK.ground,0,card(CELLS.cone,.2+u()*.08,pick(PALETTE.cones,u()),{u,tilt:.1,aspect:1}),'cones');}
  if(detail>0)bed(cards,t.x,t.z,reach*1.6,card(CELLS.soilRound,reach*1.6,pick(PALETTE.needles,u()),{u,tilt:0}),'soil');
 }
 // Around the flower patches: more of their flowers, low and upright.
 const clusters=[];
 const flowerAt=(x,z,u,colour,size)=>put(cards,x,z,MASK.grass,0,card(pick([CELLS.daisy,CELLS.flower5,CELLS.florets],u()),size,colour,{u,tilt:.15}),'flowers');
 for(const f of sources.flowers){
  const u=rng(f.seed),n=Math.round(10*detail);clusters.push({x:f.x,z:f.z});
  for(let k=0;k<n;k++){const a=u()*Math.PI*2,r=1+u()*2.2;flowerAt(f.x+Math.cos(a)*r,f.z+Math.sin(a)*r,u,pick(PALETTE.flowers,u()),.26+u()*.14);}
  const sprigs=Math.round(3*detail);for(let k=0;k<sprigs;k++){const a=u()*Math.PI*2,r=1.1+u()*1.8;put(uprights,f.x+Math.cos(a)*r,f.z+Math.sin(a)*r,MASK.grass,.5,{yaw:u()*Math.PI,sx:.4,sy:.42+u()*.2,sz:.4,cell:u()<.6?CELLS.sprig:CELLS.sprigBell,colour:'#ffffff',flutter:0,movable:0,tiltX:0,tiltZ:0},'sprigs');}
 }
 // Around the rock clusters: pebbles.
 for(const r of sources.rocks){
  const u=rng(r.seed),n=Math.round(10*detail);
  for(let k=0;k<n;k++){const a=u()*Math.PI*2,d=1.4+u()*2.6*r.s,size=.12+u()*.2;put(pebbles,r.x+Math.cos(a)*d,r.z+Math.sin(a)*d,MASK.ground,0,{yaw:u()*Math.PI*2,sx:size,sy:size*(.45+u()*.25),sz:size*(.7+u()*.3),cell:0,colour:pick(PALETTE.pebbles,u()),flutter:0,movable:0,tiltX:(u()-.5)*.3,tiltZ:(u()-.5)*.3},'pebbles');}
 }
 // Open meadows, on a grid hashed from its own coordinates: a few clusters of wild flowers and patches of clover, on grass that is clear of paving and objects.
 const {minX,minZ,w,h,cell,kind}=map;
 const scatter=(step,chance,salt,fn)=>{for(let z=minZ;z<minZ+h*cell;z+=step)for(let x=minX;x<minX+w*cell;x+=step){const cx=Math.floor(x/step),cz=Math.floor(z/step);if(hash3(cx,cz,salt)>=chance*detail)continue;const u=rng(hash3(cx,cz,salt+1));fn(x+u()*step,z+u()*step,u);}};
 scatter(7,.22,101,(x,z,u)=>{if(!map.all(x,z,1.5,MASK.grass))return;const colour=pick(PALETTE.flowers,u()),n=4+Math.floor(u()*6);clusters.push({x,z});for(let k=0;k<n;k++){const a=u()*Math.PI*2,r=u()*1.2;flowerAt(x+Math.cos(a)*r,z+Math.sin(a)*r,u,u()<.8?colour:pick(PALETTE.flowers,u()),.22+u()*.12);}if(u()<.5)put(uprights,x+(u()-.5),z+(u()-.5),MASK.grass,.4,{yaw:u()*Math.PI,sx:.38,sy:.4+u()*.2,sz:.38,cell:CELLS.sprig,colour:'#ffffff',flutter:0,movable:0,tiltX:0,tiltZ:0},'sprigs');});
 scatter(9,.26,202,(x,z,u)=>{if(!map.all(x,z,1.5,MASK.grass))return;const n=8+Math.floor(u()*9),colour=pick(PALETTE.clover,u());for(let k=0;k<n;k++){const a=u()*Math.PI*2,r=u()*1.4;put(cards,x+Math.cos(a)*r,z+Math.sin(a)*r,MASK.grass,0,card(u()<.06?CELLS.clover4:CELLS.clover,.2+u()*.1,colour,{u,tilt:.12}),'clover');}});
 // Where grass meets paving or a road: tufts that break the straight edge, worn soil along the verge, the odd pebble.
 for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
  const at=j*w+i;if(kind[at]!==GROUND.grass)continue;
  const edge=kind[at-1]===GROUND.paved||kind[at+1]===GROUND.paved||kind[at-w]===GROUND.paved||kind[at+w]===GROUND.paved;if(!edge)continue;
  const x0=minX+i*cell,z0=minZ+j*cell,roll=hash3(i,j,303);
  if(roll<.5*detail){const u=rng(hash3(i,j,304));put(uprights,x0+.2+u()*.6,z0+.2+u()*.6,MASK.grass,0,{yaw:u()*Math.PI,sx:.5+u()*.35,sy:.28+u()*.22,sz:.5+u()*.35,cell:u()<.75?CELLS.tuft:CELLS.tuftTall,colour:pick(PALETTE.tufts,u()),flutter:0,movable:0,tiltX:0,tiltZ:0},'tufts');}
  if(roll>1-.1*detail){const u=rng(hash3(i,j,305));put(cards,x0+.5,z0+.5,MASK.leaf,0,card(CELLS.soil,.9+u()*.8,pick(PALETTE.worn,u()),{u,tilt:0,aspect:.6+u()*.3}),'soil');}
  else if(roll<=.9&&roll>.9-.04*detail){const u=rng(hash3(i,j,306)),size=.08+u()*.1;put(pebbles,x0+u(),z0+u(),MASK.ground,0,{yaw:u()*Math.PI*2,sx:size,sy:size*.5,sz:size*.8,cell:0,colour:pick(PALETTE.pebbles,u()),flutter:0,movable:0,tiltX:0,tiltZ:0},'pebbles');}
 }
 return {cards,uprights,pebbles,clusters,stats};
}

/* ---- materials ------------------------------------------------------------------------------------------------------- */
/** The atlas cell's uv (flipY: canvas row 0 is the top of the texture). */
const CELL_UV=`vMapUv=vec2((mod(DECOR_CELL,8.0)+uv.x)/8.0,1.0-(floor(DECOR_CELL/8.0)+1.0-uv.y)/8.0);`;
/** The flat and upright pieces: one MeshStandardMaterial (lit, shadowed, fogged like the island), the atlas, and a vertex shader that fades with distance,
 * lifts a leaf's edge in the wind, sways tufts and sprigs and bends them away from the car. */
function pieceMaterial(atlas,u){
 const m=new THREE.MeshStandardMaterial({name:'Decor · pieces',map:atlas,alphaTest:.5,alphaToCoverage:true,side:THREE.DoubleSide,roughness:.92,metalness:0});
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,u);
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
attribute vec3 aDecor;
uniform float uWindTime;uniform float uWindStrength;uniform vec2 uWindDir;uniform vec4 uCar;uniform vec2 uFade;`)
  .replace('#include <uv_vertex>',`#include <uv_vertex>
#ifdef USE_MAP
#define DECOR_CELL aDecor.x
${CELL_UV}
#endif`)
  .replace('#include <begin_vertex>',`#include <begin_vertex>
vec3 decorOrigin=(modelMatrix*instanceMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;
float decorFade=1.0-smoothstep(uFade.x,uFade.y,distance(cameraPosition,decorOrigin));
float decorPhase=dot(decorOrigin.xz,vec2(.73,.51));
transformed.y+=aDecor.y*uWindStrength*.07*sin(uWindTime*2.6+decorPhase+position.x*3.0)*(position.x+.5);
transformed*=decorFade;`)
  .replace('#include <project_vertex>',`vec4 decorWorld=modelMatrix*instanceMatrix*vec4(transformed,1.0);
if(aDecor.z>.5){
 float sway=(sin(uWindTime*2.1+decorPhase)+.5*sin(uWindTime*3.7+decorPhase*1.3))*uWindStrength*.06;
 vec2 away=decorOrigin.xz-uCar.xz;float dist=length(away);
 float push=uCar.w>0.0?(1.0-smoothstep(.3,uCar.w,dist))*.45:0.0;
 decorWorld.xz+=(uWindDir*sway+away/max(dist,.001)*push)*position.y*decorFade;
}
vec4 mvPosition=viewMatrix*decorWorld;
gl_Position=projectionMatrix*mvPosition;`);
  // Both faces are lit as the side facing the sky (the normals point up): a crossed tuft's far quad, a leaf turned over by the car, are never black.
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;',''));
 };
 m.customProgramCacheKey=()=> 'world-decor-pieces-v2';
 return m;
}
function pebbleMaterial(u){
 const m=new THREE.MeshStandardMaterial({name:'Decor · pebbles',roughness:.95,metalness:0,flatShading:true});
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,u);
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform vec2 uFade;').replace('#include <begin_vertex>',`#include <begin_vertex>
transformed*=1.0-smoothstep(uFade.x,uFade.y,distance(cameraPosition,(modelMatrix*instanceMatrix*vec4(0.0,0.0,0.0,1.0)).xyz));`);
 };
 m.customProgramCacheKey=()=> 'world-decor-pebbles-v1';
 return m;
}
/** Leaves falling from the canopies: each one's whole fall (drop, drift on the wind, swing, tumble, appearing and landing) is a function of time in the vertex shader. */
function fallingMaterial(atlas,u){
 const m=new THREE.MeshStandardMaterial({name:'Decor · falling leaves',map:atlas,alphaTest:.5,alphaToCoverage:true,side:THREE.DoubleSide,roughness:.9,metalness:0});
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,u);
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
attribute vec4 aFall;attribute vec4 aFall2;
uniform float uTime;uniform float uPeriod;uniform float uWindStrength;uniform vec2 uWindDir;uniform vec2 uFade;
float fallT(){return fract(uTime/uPeriod+aFall.w);}
mat3 fallTurn(float t){
 float a=t*13.0+aFall.w*40.0,c=cos(a),s=sin(a),ic=1.0-c;vec3 k=normalize(vec3(sin(aFall.w*17.0),.45,cos(aFall.w*23.0)));
 return mat3(c+k.x*k.x*ic,k.y*k.x*ic+k.z*s,k.z*k.x*ic-k.y*s, k.x*k.y*ic-k.z*s,c+k.y*k.y*ic,k.z*k.y*ic+k.x*s, k.x*k.z*ic+k.y*s,k.y*k.z*ic-k.x*s,c+k.z*k.z*ic);
}`).replace('#include <beginnormal_vertex>','vec3 objectNormal=fallTurn(fallT())*vec3(normal);')
  .replace('#include <uv_vertex>',`#include <uv_vertex>
#ifdef USE_MAP
#define DECOR_CELL aFall2.y
${CELL_UV}
#endif`)
  .replace('#include <begin_vertex>',`float ft=fallT();
float fs=aFall2.z*aFall2.w*smoothstep(0.0,.07,ft)*(1.0-smoothstep(.86,1.0,ft))*(1.0-smoothstep(uFade.x,uFade.y,distance(cameraPosition,aFall.xyz)));
vec3 transformed=fallTurn(ft)*(vec3(position)*fs);
vec2 drift=uWindDir*ft*(1.2+2.6*uWindStrength);
vec2 side=vec2(-uWindDir.y,uWindDir.x)*sin(ft*8.0+aFall.w*30.0)*.55;
transformed+=vec3(aFall.x+drift.x+side.x,mix(aFall.y,aFall2.x+.04,ft),aFall.z+drift.y+side.y);`);
 };
 m.customProgramCacheKey=()=> 'world-decor-falling-v1';
 return m;
}
/** Butterflies: two wings flapping about the body, wandering in loops over their flowers, facing the way they fly. */
function butterflyMaterial(atlas,u){
 const m=new THREE.MeshStandardMaterial({name:'Decor · butterflies',map:atlas,alphaTest:.5,alphaToCoverage:true,side:THREE.DoubleSide,roughness:.8,metalness:0});
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,u);
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
attribute vec4 aFly;attribute vec4 aFly2;uniform float uTime;uniform vec2 uFade;`)
  .replace('#include <uv_vertex>',`#include <uv_vertex>
#ifdef USE_MAP
#define DECOR_CELL ${CELLS.wing.toFixed(1)}
${CELL_UV}
#endif`)
  .replace('#include <begin_vertex>',`float bt=uTime*aFly2.z+aFly.w*50.0;
vec3 flyAt=aFly.xyz+vec3(sin(bt*.53)*1.6+sin(bt*1.3)*.4,.55+.35*sin(bt*.9)+.15*sin(bt*2.3),cos(bt*.41)*1.6+cos(bt*1.1)*.4);
vec2 flyV=vec2(cos(bt*.53)*.85+cos(bt*1.3)*.52,-sin(bt*.41)*.66-sin(bt*1.1)*.44);
float yaw=atan(flyV.x,flyV.y),cy=cos(yaw),sy=sin(yaw),flap=sin(uTime*15.0+aFly.w*20.0)*.95,ang=flap*sign(position.x);
vec3 wing=vec3(position.x*cos(ang),abs(position.x)*sin(ang),position.z);
float fly=aFly2.x*aFly2.y*smoothstep(aFly2.w,aFly2.w+1.5,uTime)*(1.0-smoothstep(uFade.x,uFade.y,distance(cameraPosition,flyAt)));
vec3 transformed=vec3(wing.x*cy+wing.z*sy,wing.y,-wing.x*sy+wing.z*cy)*fly+flyAt;`);
 };
 m.customProgramCacheKey=()=> 'world-decor-butterflies-v1';
 return m;
}
/** A few birds wheeling over the island around a point that follows the player with a lag, flapping and gliding. */
function birdMaterial(u){
 // Gulls: pale, small (0.6 m across) and high enough to circle over the car; a dark bird seen from above reads as a hole in the ground.
 const m=new THREE.MeshStandardMaterial({name:'Decor · birds',color:0xe4e2dc,roughness:.85,metalness:0,side:THREE.DoubleSide,flatShading:true});
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,u);
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
attribute vec4 aBird;uniform float uTime;uniform vec3 uBirdCentre;`)
  .replace('#include <begin_vertex>',`float ba=uTime*aBird.z/aBird.x+aBird.w;
vec3 birdAt=uBirdCentre+vec3(cos(ba)*aBird.x,aBird.y+sin(ba*2.0+aBird.w)*.8,sin(ba)*aBird.x);
float yaw=atan(-sin(ba)*sign(aBird.z),cos(ba)*sign(aBird.z)),cy=cos(yaw),sy=sin(yaw);
float flap=sin(uTime*8.0+aBird.w*3.0)*.7*(.25+.75*step(0.0,sin(uTime*.6+aBird.w*2.0))),ang=flap*sign(position.x);
vec3 wing=vec3(position.x*cos(ang),abs(position.x)*sin(ang),position.z);
vec3 transformed=vec3(wing.x*cy+wing.z*sy,wing.y,-wing.x*sy+wing.z*cy)+birdAt;`);
 };
 m.customProgramCacheKey=()=> 'world-decor-birds-v2';
 return m;
}

/* ---- geometry -------------------------------------------------------------------------------------------------------- */
function flatGeometry(){const g=new THREE.PlaneGeometry(1,1);g.rotateX(-Math.PI/2);return g;}
function uprightGeometry(){
 const a=new THREE.PlaneGeometry(1,1),b=new THREE.PlaneGeometry(1,1);a.translate(0,.5,0);b.translate(0,.5,0);b.rotateY(Math.PI/2);
 const g=new THREE.BufferGeometry(),pa=a.attributes.position.array,pb=b.attributes.position.array,ua=a.attributes.uv.array,ub=a.attributes.uv.array;
 g.setAttribute('position',new THREE.Float32BufferAttribute([...pa,...pb],3));g.setAttribute('uv',new THREE.Float32BufferAttribute([...ua,...ub],2));
 g.setAttribute('normal',new THREE.Float32BufferAttribute(new Array((pa.length+pb.length)/3).fill([0,1,0]).flat(),3));
 g.setIndex([...a.index.array,...Array.from(b.index.array,i=>i+pa.length/3)]);a.dispose();b.dispose();return g;
}
function wingGeometry(){
 // Two quads meeting at the body (x = 0): the left wing's uv runs 0 → .5 from its tip, the right wing mirrors it.
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,-.5, 0,0,-.5, 0,0,.5, -1,0,.5, 0,0,-.5, 1,0,-.5, 1,0,.5, 0,0,.5],3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute([0,1, .5,1, .5,0, 0,0, .5,1, 0,1, 0,0, .5,0],2));
 g.setAttribute('normal',new THREE.Float32BufferAttribute(new Array(8).fill([0,1,0]).flat(),3));
 g.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);return g;
}
function birdGeometry(){
 const g=new THREE.BufferGeometry();
 // A gull from above: a short body and two swept wings (shoulder, wrist, tip), 0.6 m across.
 g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,.11, -.14,0,.03, 0,0,-.05, -.14,0,.03, -.3,0,-.07, -.1,0,-.02, 0,0,.11, 0,0,-.05, .14,0,.03, .14,0,.03, .1,0,-.02, .3,0,-.07, 0,0,.11, 0,-.015,-.13, 0,.02,-.02],3));
 g.computeVertexNormals();return g;
}

/* ---- the decor -------------------------------------------------------------------------------------------------------- */
const tmpM=new THREE.Matrix4(),tmpQ=new THREE.Quaternion(),tmpE=new THREE.Euler(0,0,0,'YXZ'),tmpP=new THREE.Vector3(),tmpS=new THREE.Vector3(),tmpC=new THREE.Color();
const cellKey=(x,z)=>(Math.floor(x/4)+32768)*65536+(Math.floor(z/4)+32768);
/** The leaves the car can push: how far it reaches (m), how long a leaf ignores the car after a push (s). */
export const PUSH=Object.freeze({reach:2.3,speedReach:.05,maxReach:3.4,minSpeed:1.2,rest:.3,gravity:6.5,drag:2.2,terminal:1.6,settle:.08});

export class Decor{
 /** scene: where the chunks go (never the world's root: nothing here is saved or selectable); root: the world; wind: the atmosphere's shared wind uniforms;
  * settings: readEnvironment()'s; tier: 0..2 (TIERS); layer: what the map's photograph leaves out. */
 constructor({scene,root,wind,settings,tier=0,layer=null}){
  Object.assign(this,{scene,root,layer});this.settings={...settings};this.buildTier=Math.max(0,Math.min(2,tier|0));this.tier=this.buildTier;
  this.group=new THREE.Group();this.group.name='Decor';this.group.userData={editorOnly:true,unselectable:true,runtimeOnly:true};scene.add(this.group);
  this.uniforms={...wind,uCar:{value:new THREE.Vector4(0,0,0,0)},uFade:{value:new THREE.Vector2(...TIERS[this.buildTier].fade)},uTime:{value:0},uPeriod:{value:8.5},uBirdCentre:{value:new THREE.Vector3()}};
  this.chunks=[];this.leaves=null;this.grid=new Map();this.active=[];this.car={x:0,z:0,vx:0,vz:0,known:false};this.rustle=0;this.pushes=0;this.effects=settings.effects!==false;this.motion=true;
  this.stats={buildMs:0,prepareMs:0,mapMs:0,placeMs:0,atlasMs:0,finishWallMs:0,waitMs:0,workerMs:null,pieces:0,meshes:0};this.built=false;this.standIns=[];this.scan=this.raster=null;
 }
 /** The whole build at once (the studio): prepare(), then finish(). */
 async build({yieldToMain=null}={}){this.prepare();await this.finish({yieldToMain});return this;}
 /** What has to exist before the first compile, and the world read where it stands: the sources, the ground map's scan (no triangles yet), the atlas,
  * the materials, the creatures, and one empty stand-in mesh per kind of ground piece, made exactly like the real ones, so every program the decor
  * draws with is compiled with the rest of the world. Quick. `worker` (the player): the ground map's triangles are sent to a worker now, and done there
  * while the main thread readies the drive; finish() picks them up while the GPU compiles (main.js presentable()). */
 prepare({worker=false}={}){
  const t0=performance.now();
  this.scan=scanGround(this.root,{copy:worker});this.sources=collectSources(this.root);
  this.raster=worker?rasterInWorker(this.scan):null;
  let t=performance.now();this.atlas??=drawAtlas();this.stats.atlasMs=+(performance.now()-t).toFixed(1);
  this.materials??={pieces:pieceMaterial(this.atlas,this.uniforms),pebbles:pebbleMaterial(this.uniforms),falling:fallingMaterial(this.atlas,this.uniforms),butterflies:butterflyMaterial(this.atlas,this.uniforms),birds:birdMaterial(this.uniforms)};
  this.geometries??={flat:flatGeometry(),upright:uprightGeometry(),pebble:new THREE.IcosahedronGeometry(.5,0),wing:wingGeometry(),bird:birdGeometry()};
  for(const kind of ['cards','uprights','pebbles']){const mesh=this.pieceMesh(kind,[]);mesh.name+=' (compile)';mesh.setColorAt(0,tmpC.set(0xffffff));mesh.count=0;this.group.add(mesh);this.standIns.push(mesh);}
  this.creatures();
  this.stats.prepareMs=+(performance.now()-t0).toFixed(1);
  return this;
 }
 /** The ground map (the worker's, else here: in slices of 8 ms with `yieldToMain` between them) and the placement, then the ground pieces' meshes in place
  * of the stand-ins: their programs are the stand-ins', already compiled. `stats.buildMs` counts this thread's work (prepare's and this), not the waits. */
 async finish({yieldToMain=null}={}){
  const t0=performance.now(),scan=this.scan,raster=this.raster;this.scan=this.raster=null;
  let cells=raster&&await raster,mapMs=0;
  this.stats.waitMs=+(performance.now()-t0).toFixed(1);this.stats.workerMs=cells?+cells.ms.toFixed(1):null;
  if(!cells){
   const steps=rasterGround(scan.job),t=performance.now();
   if(yieldToMain){const spent={ms:0};cells=await drainAsync(steps,yieldToMain,{spent});mapMs=spent.ms;await yieldToMain();}
   else{cells=drain(steps);mapMs=performance.now()-t;}
  }
  let t=performance.now();this.map=groundOf(scan,cells);this.stats.mapMs=+(mapMs+performance.now()-t).toFixed(1);
  t=performance.now();this.grow();this.dropStandIns();this.stats.placeMs=+(performance.now()-t).toFixed(1);
  this.stats.buildMs=+(this.stats.prepareMs+this.stats.mapMs+this.stats.placeMs).toFixed(1);this.stats.finishWallMs=+(performance.now()-t0).toFixed(1);this.built=true;
  return this;
 }
 /** Places everything for the current settings and tier and builds the chunks. */
 grow(){
  const density=TIERS[this.buildTier].density,s=this.settings,w=this.uniforms.uWindDir.value;
  const placed=placeDecor(this.map,this.sources,{leaves:s.leaves*density,detail:s.detail*density,wind:{x:w.x,z:w.y}});
  this.placed=placed.stats;this.clusters=placed.clusters;
  const byChunk=new Map(),bucket=(kind,p)=>{const whole=!Number.isFinite(CHUNK),key=whole?'all':Math.floor(p.x/CHUNK)+','+Math.floor(p.z/CHUNK);let c=byChunk.get(key);if(!c){c={whole,cx:whole?0:(Math.floor(p.x/CHUNK)+.5)*CHUNK,cz:whole?0:(Math.floor(p.z/CHUNK)+.5)*CHUNK,cards:[],uprights:[],pebbles:[]};byChunk.set(key,c);}c[kind].push(p);};
  for(const p of placed.cards)bucket('cards',p);for(const p of placed.uprights)bucket('uprights',p);for(const p of placed.pebbles)bucket('pebbles',p);
  const movable=[];
  for(const c of byChunk.values()){
   const chunk={whole:c.whole,cx:c.cx,cz:c.cz,meshes:[]};
   for(const kind of ['cards','uprights','pebbles']){
    const list=c[kind];if(!list.length)continue;
    const mesh=this.pieceMesh(kind,list);
    list.forEach((p,i)=>{if(p.movable)movable.push({mesh,i,p,chunk});});
    mesh.computeBoundingSphere();mesh.boundingSphere.radius+=6;mesh.frustumCulled=true;
    this.group.add(mesh);chunk.meshes.push(mesh);
   }
   this.chunks.push(chunk);
  }
  // The leaves the car can move: their pose, in arrays, and a 4 m grid to find those within reach.
  const n=movable.length,L=this.leaves={n,mesh:movable.map(m=>m.mesh),index:new Int32Array(n),chunk:movable.map(m=>m.chunk),x:new Float32Array(n),y:new Float32Array(n),z:new Float32Array(n),yaw:new Float32Array(n),tx:new Float32Array(n),tz:new Float32Array(n),sx:new Float32Array(n),sz:new Float32Array(n),vx:new Float32Array(n),vy:new Float32Array(n),vz:new Float32Array(n),spin:new Float32Array(n),ground:new Float32Array(n),touched:new Float32Array(n).fill(-1e9),flying:new Uint8Array(n),key:new Float64Array(n)};
  movable.forEach((m,k)=>{const p=m.p;L.index[k]=m.i;L.x[k]=p.x;L.y[k]=p.y;L.z[k]=p.z;L.yaw[k]=p.yaw;L.tx[k]=p.tiltX;L.tz[k]=p.tiltZ;L.sx[k]=p.sx;L.sz[k]=p.sz;L.ground[k]=p.y;const key=cellKey(p.x,p.z);L.key[k]=key;let cell=this.grid.get(key);if(!cell)this.grid.set(key,cell=[]);cell.push(k);});
  this.stats.pieces=placed.cards.length+placed.uprights.length+placed.pebbles.length;this.stats.meshes=this.chunks.reduce((a,c)=>a+c.meshes.length,0);
 }
 /** One kind of ground piece ('cards', 'uprights' or 'pebbles') as an instanced mesh of the placed records in `list` (none: a stand-in of one instance). */
 pieceMesh(kind,list){
  const geometry=kind==='cards'?this.geometries.flat:kind==='uprights'?this.geometries.upright:this.geometries.pebble,material=kind==='pebbles'?this.materials.pebbles:this.materials.pieces;
  const n=Math.max(1,list.length),mesh=new THREE.InstancedMesh(geometry,material,n);mesh.name=`Decor · ${kind}`;mesh.castShadow=false;mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;
  if(this.layer!==null)mesh.layers.set(this.layer);
  const decor=kind==='pebbles'?null:new Float32Array(n*3);
  list.forEach((p,i)=>{
   mesh.setMatrixAt(i,compose(p,kind));mesh.setColorAt(i,tmpC.set(p.colour));
   if(decor){decor[i*3]=p.cell;decor[i*3+1]=p.flutter;decor[i*3+2]=kind==='uprights'?1:0;}
  });
  if(decor)mesh.geometry=geometry.clone(),mesh.geometry.setAttribute('aDecor',new THREE.InstancedBufferAttribute(decor,3));
  mesh.instanceMatrix.setUsage(kind==='cards'?THREE.DynamicDrawUsage:THREE.StaticDrawUsage);
  return mesh;
 }
 /** The stand-ins have been compiled with the world and the real meshes are in: they go. */
 dropStandIns(){for(const m of this.standIns){m.removeFromParent();if(m.geometry!==this.geometries.pebble)m.geometry.dispose();m.dispose();}this.standIns=[];}
 /** The falling leaves, the butterflies and the birds: one instanced mesh each, drawn whole (their own shaders place them) and never culled by bounds. */
 creatures(){
  const T=TIERS[0],make=(name,geometry,material,count,attrs)=>{
   const g=geometry.clone();for(const [key,size] of attrs)g.setAttribute(key,new THREE.InstancedBufferAttribute(new Float32Array(count*size),size));
   const mesh=new THREE.InstancedMesh(g,material,count);mesh.name=name;mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=false;mesh.matrixAutoUpdate=false;mesh.count=0;
   if(this.layer!==null)mesh.layers.set(this.layer);this.group.add(mesh);return mesh;
  };
  this.falling=make('Decor · falling leaves',this.geometries.flat,this.materials.falling,T.falling,[['aFall',4],['aFall2',4]]);
  this.butterflies=make('Decor · butterflies',this.geometries.wing,this.materials.butterflies,T.butterflies,[['aFly',4],['aFly2',4]]);
  this.birds=make('Decor · birds',this.geometries.bird,this.materials.birds,T.birds,[['aBird',4]]);
  const leafCells=[CELLS.leafOval,CELLS.leafOak,CELLS.leafMaple,CELLS.leafBirch,CELLS.leafLong],leafColours=PALETTE.leaves;
  const fa=this.falling.geometry.attributes.aFall.array,fb=this.falling.geometry.attributes.aFall2.array;
  for(let i=0;i<T.falling;i++){fa[i*4+3]=hash3(i,77);fb[i*4+1]=leafCells[i%leafCells.length];fb[i*4+2]=.2+hash3(i,78)*.12;fb[i*4+3]=0;this.falling.setColorAt(i,tmpC.set(leafColours[i%leafColours.length]));}
  this.fallCycle=new Float64Array(T.falling).fill(NaN);
  const butterflyColours=['#f2a33a','#f7f1d8','#f5dd5a','#8fb8f0','#f2a33a','#ffffff','#e98fb4','#f5dd5a'];
  const ya=this.butterflies.geometry.attributes.aFly.array,yb=this.butterflies.geometry.attributes.aFly2.array;
  for(let i=0;i<T.butterflies;i++){ya[i*4+3]=hash3(i,91);yb[i*4]=.16+hash3(i,92)*.07;yb[i*4+1]=0;yb[i*4+2]=.8+hash3(i,93)*.5;this.butterflies.setColorAt(i,tmpC.set(butterflyColours[i%butterflyColours.length]));}
  const ba=this.birds.geometry.attributes.aBird.array;
  for(let i=0;i<T.birds;i++){const r=16+hash3(i,95)*14;ba[i*4]=r;ba[i*4+1]=6+hash3(i,96)*5;ba[i*4+2]=(5+hash3(i,97)*2.5)*(i%2?1:1);ba[i*4+3]=hash3(i,98)*Math.PI*2;}
  this.flyNext=0;this.fallNear=[];this.fallNearAt=-1e9;
  this.applyTier();
 }
 /** The CPU governor's tier at run time (0..2): fewer creatures, and no leaf pushing at 2. The build's tier stays (nothing is regrown). */
 setTier(tier){this.tier=Math.max(this.buildTier,Math.max(0,Math.min(2,tier|0)));this.applyTier();}
 setEffects(on){this.effects=!!on;this.applyTier();}
 applyTier(){
  if(!this.falling)return;const T=TIERS[this.tier],on=this.effects&&this.motion;
  this.falling.count=on?T.falling:0;this.butterflies.count=on?T.butterflies:0;this.birds.count=on?T.birds:0;
  this.falling.visible=this.falling.count>0;this.butterflies.visible=this.butterflies.count>0;this.birds.visible=this.birds.count>0;
 }
 /** New settings (the studio). The wind is a shared uniform; densities regrow the chunks; effects switch the creatures. */
 setSettings(settings){
  const regrow=settings.leaves!==this.settings.leaves||settings.detail!==this.settings.detail;
  this.settings={...settings};this.setEffects(settings.effects!==false);
  if(regrow&&this.built){this.clear();this.grow();}
 }
 /** The studio, before a test drive: the world may have been edited since the decor was grown (trees moved, paving laid), so it is grown again from it. */
 rebuild(){if(!this.built)return;this.clear();this.map=groundMap(this.root);this.sources=collectSources(this.root);this.grow();}
 clear(){for(const c of this.chunks)for(const m of c.meshes){m.removeFromParent();if(m.geometry!==this.geometries.pebble)m.geometry.dispose();m.dispose();}this.chunks=[];this.grid.clear();this.active.length=0;this.leaves=null;}
 /** A grown leaf's world matrix into its chunk. */
 writeLeaf(k){
  const L=this.leaves;tmpE.set(L.tx[k],L.yaw[k],L.tz[k]);tmpQ.setFromEuler(tmpE);tmpP.set(L.x[k],L.y[k]+.018,L.z[k]);tmpS.set(L.sx[k],1,L.sz[k]);
  L.mesh[k].setMatrixAt(L.index[k],tmpM.compose(tmpP,tmpQ,tmpS));
 }
 /** Per frame. `car`: the car's position (or null), `motion`: false under prefers-reduced-motion. */
 update(now,dt,camera,car,motion=true){
  if(!this.built)return;
  if(motion!==this.motion){this.motion=motion;this.applyTier();}
  const u=this.uniforms;u.uTime.value=now/1000;
  // Chunks beyond the fade are not drawn at all.
  const cam=camera.position,far=u.uFade.value.y+(Number.isFinite(CHUNK)?CHUNK*.75:0);
  for(const c of this.chunks){const vis=c.whole||Math.hypot(c.cx-cam.x,c.cz-cam.z,cam.y)<far;for(const m of c.meshes)m.visible=vis;}
  // The car, for the tufts that bend and the leaves it pushes. A jump (a teleport, a respawn) is not a speed.
  const C=this.car;
  if(car){const jump=C.known?Math.hypot(car.x-C.x,car.z-C.z):Infinity;if(jump<8&&dt>0){const k=Math.min(1,dt*12);C.vx+=((car.x-C.x)/dt-C.vx)*k;C.vz+=((car.z-C.z)/dt-C.vz)*k;}else{C.vx=0;C.vz=0;}C.x=car.x;C.z=car.z;C.known=true;u.uCar.value.set(car.x,car.y,car.z,1.7);}
  else{C.known=false;u.uCar.value.w=0;}
  if(car&&TIERS[this.tier].interact&&this.leaves)this.push(now/1000,dt);
  this.fly(now,dt,car??camera.position);
 }
 /** The leaves within the car's reach are pushed; those in the air fly and land. */
 push(t,dt){
  const L=this.leaves,C=this.car,speed=Math.hypot(C.vx,C.vz),active=this.active;
  if(speed>PUSH.minSpeed){
   const reach=Math.min(PUSH.maxReach,PUSH.reach+speed*PUSH.speedReach),r2=reach*reach,ux=C.vx/speed,uz=C.vz/speed,k0=Math.min(1,speed/12);let pushed=0;
   for(let gz=Math.floor((C.z-reach)/4);gz<=Math.floor((C.z+reach)/4);gz++)for(let gx=Math.floor((C.x-reach)/4);gx<=Math.floor((C.x+reach)/4);gx++){
    const cell=this.grid.get((gx+32768)*65536+(gz+32768));if(!cell)continue;
    for(let n=0;n<cell.length;n++){
     const k=cell[n],dx=L.x[k]-C.x,dz=L.z[k]-C.z,d2=dx*dx+dz*dz;if(d2>r2||t-L.touched[k]<PUSH.rest)continue;
     const d=Math.sqrt(d2)||.01,f=(1-d/reach)*k0,j=hash3(k,Math.floor(t*10));
     L.vx[k]=(dx/d*2.4+ux*1.1)*speed*.16*f+(j-.5)*.6;L.vz[k]=(dz/d*2.4+uz*1.1)*speed*.16*f+(hash3(k,7,Math.floor(t*10))-.5)*.6;
     L.vy[k]=Math.min(3.4,(1.1+speed*.09)*f+.3);L.spin[k]=(j-.5)*16;L.touched[k]=t;
     if(!L.flying[k]){L.flying[k]=1;active.push(k);}pushed++;
    }
   }
   if(pushed){this.rustle+=pushed*k0;this.pushes+=pushed;}
  }
  if(!active.length)return;
  const map=this.map,ranges=this.ranges??=new Map();ranges.clear();const step=Math.min(dt,1/30);
  for(let a=active.length-1;a>=0;a--){
   const k=active[a];
   L.vy[k]=Math.max(-PUSH.terminal,L.vy[k]-PUSH.gravity*step);const drag=Math.exp(-PUSH.drag*step);L.vx[k]*=drag;L.vz[k]*=drag;
   let x=L.x[k]+L.vx[k]*step,z=L.z[k]+L.vz[k]*step;
   // A leaf stays near its chunk (whose bounds the renderer culls with).
   const ch=L.chunk[k];if(!ch.whole&&(Math.abs(x-ch.cx)>CHUNK/2+5||Math.abs(z-ch.cz)>CHUNK/2+5)){x=L.x[k];z=L.z[k];L.vx[k]=L.vz[k]=0;}
   L.x[k]=x;L.z[k]=z;L.y[k]+=L.vy[k]*step;L.yaw[k]+=L.spin[k]*.25*step;
   const ground=map.heightAt(x,z),floor=ground===null||ground===undefined?L.ground[k]:ground;L.ground[k]=floor;
   if(L.y[k]>floor+.01){L.tx[k]+=L.spin[k]*step;L.tz[k]+=L.spin[k]*.6*step;}
   else{
    L.y[k]=floor;L.vy[k]=0;L.vx[k]*=.55;L.vz[k]*=.55;L.tx[k]*=.5;L.tz[k]*=.5;
    if(Math.hypot(L.vx[k],L.vz[k])<PUSH.settle){
     L.flying[k]=0;L.tx[k]=(hash3(k,3)-.5)*.3;L.tz[k]=(hash3(k,4)-.5)*.3;active[a]=active[active.length-1];active.pop();
     const key=cellKey(x,z);if(key!==L.key[k]){const old=this.grid.get(L.key[k]);if(old){const at=old.indexOf(k);if(at>=0){old[at]=old[old.length-1];old.pop();}}let cell=this.grid.get(key);if(!cell)this.grid.set(key,cell=[]);cell.push(k);L.key[k]=key;}
    }
   }
   this.writeLeaf(k);
   const mesh=L.mesh[k],i=L.index[k],r=ranges.get(mesh);if(r){if(i<r[0])r[0]=i;if(i>r[1])r[1]=i;}else ranges.set(mesh,[i,i]);
  }
  for(const [mesh,[a,b]] of ranges){const att=mesh.instanceMatrix;att.clearUpdateRanges();att.addUpdateRange(a*16,(b-a+1)*16);att.needsUpdate=true;}
 }
 /** Falling leaves start from trees near the focus (each one's next fall is chosen when its last one ends, while it is invisible); butterflies keep to flowers near it; the birds' centre follows it. */
 fly(now,dt,focus){
  const t=now/1000,u=this.uniforms;
  if(this.falling.count>0){
   if(now-this.fallNearAt>500){this.fallNearAt=now;const near=this.fallNear;near.length=0;for(const tr of this.sources.broadleaf)if(Math.hypot(tr.x-focus.x,tr.z-focus.z)<34)near.push(tr);for(const tr of this.sources.cherry)if(Math.hypot(tr.x-focus.x,tr.z-focus.z)<34)near.push(tr);}
   const fa=this.falling.geometry.attributes.aFall,fb=this.falling.geometry.attributes.aFall2,A=fa.array,B=fb.array,P=u.uPeriod.value;let changed=false;
   for(let i=0;i<this.falling.count;i++){
    const cycle=Math.floor(t/P+A[i*4+3]);if(cycle===this.fallCycle[i])continue;this.fallCycle[i]=cycle;changed=true;
    const near=this.fallNear;if(!near.length){B[i*4+3]=0;continue;}
    const tree=near[Math.floor(hash3(cycle,i,5)*near.length)],a=hash3(cycle,i,6)*Math.PI*2,r=2.2*tree.s*Math.sqrt(hash3(cycle,i,8)),x=tree.x+Math.cos(a)*r,z=tree.z+Math.sin(a)*r;
    A[i*4]=x;A[i*4+1]=tree.y+(2.4+hash3(cycle,i,9)*1.6)*tree.s;A[i*4+2]=z;const g=this.map.heightAt(x,z);B[i*4]=g??tree.y;B[i*4+3]=1;
   }
   if(changed){fa.needsUpdate=true;fb.needsUpdate=true;}
  }
  if(this.butterflies.count>0&&now>=this.flyNext){
   this.flyNext=now+1000;const ya=this.butterflies.geometry.attributes.aFly,yb=this.butterflies.geometry.attributes.aFly2,A=ya.array,B=yb.array,far=u.uFade.value.y;let changed=false;
   const near=this.clusters.filter(c=>Math.hypot(c.x-focus.x,c.z-focus.z)<38);
   for(let i=0;i<this.butterflies.count;i++){
    // One that is still near keeps its flowers; one that is out of sight (or not yet anywhere) goes to flowers near the focus and fades in there (aFly2.w: when).
    if(B[i*4+1]&&Math.hypot(A[i*4]-focus.x,A[i*4+2]-focus.z)<far+4)continue;
    if(!near.length){if(B[i*4+1]){B[i*4+1]=0;changed=true;}continue;}
    const c=near[Math.floor(hash3(i,Math.floor(t),11)*near.length)];
    A[i*4]=c.x;A[i*4+1]=this.map.heightAt(c.x,c.z)??0;A[i*4+2]=c.z;B[i*4+1]=1;B[i*4+3]=t;changed=true;
   }
   if(changed){ya.needsUpdate=true;yb.needsUpdate=true;}
  }
  if(this.birds.count>0){const c=u.uBirdCentre.value,k=Math.min(1,dt*.25);if(!this.birdsPlaced){c.set(focus.x+20,0,focus.z-15);this.birdsPlaced=true;}c.x+=(focus.x+12-c.x)*k;c.z+=(focus.z-10-c.z)*k;c.y=this.map.heightAt(c.x,c.z)??0;}
 }
 /** How much leaf the car has scattered since the last call (for the rustle in runtime/ambience.js). */
 takeRustle(){const r=this.rustle;this.rustle=0;return r;}
 state(){
  const visible=this.chunks.reduce((a,c)=>a+(c.meshes[0]?.visible?c.meshes.length:0),0);
  return {built:this.built,tier:this.tier,buildTier:this.buildTier,effects:this.effects,chunks:this.chunks.length,meshes:this.stats.meshes,visibleMeshes:visible,pieces:this.stats.pieces,leaves:this.leaves?.n??0,flying:this.active.length,pushes:this.pushes,
   falling:this.falling?.count??0,butterflies:this.butterflies?.count??0,birds:this.birds?.count??0,placed:{...this.placed},map:this.map?.stats,ms:{build:this.stats.buildMs,map:this.stats.mapMs,atlas:this.stats.atlasMs,place:this.stats.placeMs,worker:this.stats.workerMs,wait:this.stats.waitMs}};
 }
 dispose(){this.clear();this.dropStandIns();this.group.removeFromParent();for(const m of [this.falling,this.butterflies,this.birds])if(m){m.geometry.dispose();m.dispose();}for(const m of Object.values(this.materials??{}))m.dispose();for(const g of Object.values(this.geometries??{}))g.dispose();this.atlas?.dispose();}
}
/** A placed piece's matrix: flat pieces lie on the ground (slightly tilted, a hair above it), upright ones stand, pebbles sink a little. */
function compose(p,kind){
 tmpE.set(p.tiltX,p.yaw,p.tiltZ);tmpQ.setFromEuler(tmpE);
 if(kind==='cards'){tmpP.set(p.x,p.y+(p.cell===CELLS.soil||p.cell===CELLS.soilRound?.006:.018),p.z);tmpS.set(p.sx,1,p.sz);}
 else if(kind==='uprights'){tmpP.set(p.x,p.y-.02,p.z);tmpS.set(p.sx,p.sy,p.sz);}
 else{tmpP.set(p.x,p.y+p.sy*.12,p.z);tmpS.set(p.sx,p.sy,p.sz);}
 return tmpM.compose(tmpP,tmpQ,tmpS);
}
