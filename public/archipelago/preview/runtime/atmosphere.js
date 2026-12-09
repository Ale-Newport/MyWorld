import * as THREE from 'three';
import {DayClock,ENVIRONMENT_DEFAULTS,NIGHT,PHASES,PHASE_NAMES,SUN,createLook,sampleDaylight,sunAt} from './daylight.js';
/* THE ATMOSPHERE — what the daylight cycle (runtime/daylight.js) does to the scene, every frame, through uniforms only.

   Applied: the sun (direction, colour, intensity; its shadow follows through ShadowRig.setDirection), the sky light
   (hemisphere colours and intensity), the sky (one dome, one draw call: zenith, horizon and the sun's glow), the fog
   (colour, and a distance that opens up as the camera rises, so the studio's overview and the map stay clear),
   the exposure, and, in the player, the water (a tint and the sky's warm reflection as emission) and a light colour
   grade on the ground and the trees.

   No program is ever rebuilt by the cycle: the fog object is created once, before the first compile, and only its
   colour and distances change; lights change colour and intensity, never their number; materials change colours,
   never their defines. The studio's own material colours are never touched (it saves them): tints are player-only.

   Wind lives here too: shared uniforms (time, strength, direction) that the meadow grass, the trees' foliage
   (patchFoliage, player only) and the decor (runtime/decor.js) read in their vertex shaders. */

/** How far the sun must turn (radians) before the shadow is laid along the new direction, by quality tier: about every 0.4 s, 1 s, 2 s at the default day length. */
export const SUN_STEP=[.0025,.006,.012];
/** The wind's direction (from the west-south-west, across the island) and how high above the ground foliage starts to move. */
export const WIND=Object.freeze({x:.94,z:-.34,base:1.5,amplitude:.045});

const SKY_VERTEX=`varying vec3 vDir;
void main(){vDir=(modelMatrix*vec4(position,0.)).xyz;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`;
const SKY_FRAGMENT=`uniform vec3 uZenith;uniform vec3 uHorizon;uniform vec3 uFog;uniform vec3 uGlow;uniform vec3 uSun;uniform float uGlowI;varying vec3 vDir;
void main(){
 vec3 d=normalize(vDir);float h=d.y;
 vec3 col=mix(uHorizon,uZenith,pow(clamp(h,0.,1.),.55));
 col=mix(uFog,col,smoothstep(-.02,.12,h));
 float sun=max(dot(d,uSun),0.);
 col+=uGlow*(pow(sun,6.)*.32+pow(sun,64.)*.55+pow(sun,900.)*2.5)*uGlowI;
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

/** The sky: a dome around the camera, drawn first and behind everything. Not in the map's photograph (layer), not a shadow caster, not part of the world document. */
function createSky(layer){
 const material=new THREE.ShaderMaterial({name:'Atmosphere sky',vertexShader:SKY_VERTEX,fragmentShader:SKY_FRAGMENT,side:THREE.BackSide,depthWrite:false,depthTest:false,fog:false,
  uniforms:{uZenith:{value:new THREE.Color()},uHorizon:{value:new THREE.Color()},uFog:{value:new THREE.Color()},uGlow:{value:new THREE.Color()},uSun:{value:new THREE.Vector3(0,1,0)},uGlowI:{value:1}}});
 const sky=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),material);
 sky.name='Atmosphere · sky';sky.scale.setScalar(1000);sky.frustumCulled=false;sky.renderOrder=-1000;sky.castShadow=false;sky.receiveShadow=false;
 sky.userData={editorOnly:true,unselectable:true,runtimeOnly:true};if(layer!==null&&layer!==undefined)sky.layers.set(layer);
 return sky;
}
const setLinear=(color,rgb)=>color.setRGB(rgb[0],rgb[1],rgb[2],THREE.LinearSRGBColorSpace);

export class Atmosphere{
 /** scene, renderer; sun (DirectionalLight) and hemisphere (HemisphereLight); rig: the player's ShadowRig (null in the studio); sunOffset: the Vector3 main.js
  * places the sun with when there is no rig (kept in step here); player: tints materials (never in the studio); layer: what the map's photograph leaves out. */
 constructor({scene,renderer,sun,hemisphere,rig=null,sunOffset=null,player=false,layer=null,settings=ENVIRONMENT_DEFAULTS,now=performance.now()}){
  Object.assign(this,{scene,renderer,sun,hemisphere,rig,sunOffset,player});
  this.clock=new DayClock(settings,now);this.settings={...this.clock.settings};
  this.look=createLook();this.sunState={elevation:0,azimuth:0,x:0,y:1,z:0};this.dir=new THREE.Vector3();this.applied=new THREE.Vector3(NaN,NaN,NaN);
  this.distance=sunOffset?.length()||SUN.distance;this.step=SUN_STEP[0];this.night=false;this.force=false;this.sunTurns=0;this.offset=0;
  this.fog=new THREE.Fog(0xbddedc,95,600);scene.fog=this.fog;
  if(!scene.background?.isColor)scene.background=new THREE.Color();
  this.sky=createSky(layer);scene.add(this.sky);
  this.wind={uWindTime:{value:0},uWindStrength:{value:settings.wind??1},uWindDir:{value:new THREE.Vector2(WIND.x,WIND.z)}};
  this.water=[];this.graded=[];
  this.update(now,null,0,true);
 }
 /** New settings (the studio's panel, an undo, a restored draft). */
 setSettings(settings,now=performance.now()){
  this.clock.set(settings,now);this.settings={...this.clock.settings};this.wind.uWindStrength.value=this.settings.wind;this.force=true;
 }
 /** Hold a time of day (a name or 0..1) for a preview, or null to follow the clock again. */
 preview(at){this.clock.hold(at);this.force=true;}
 /** The studio's night view: the old night look, the cycle paused underneath. */
 setNight(on){this.night=!!on;this.force=true;}
 /** The quality tier (0 best): how often the sun's shadow is re-laid as it moves. */
 setTier(tier){this.step=SUN_STEP[Math.max(0,Math.min(2,tier|0))];}
 /** The materials the player tints: water (colour × tint, plus the sky's warm reflection as emission) and the graded ground and foliage. Their own colours are kept. */
 attach(root){
  if(!this.player)return;
  const water=new Map(),graded=new Map();
  root.traverse(o=>{
   if(!o.isMesh&&!o.isLineSegments)return;const d=o.userData;
   for(const m of [o.material].flat()){
    if(!m?.color)continue;
    if(d.sea||d.waterObject||d.waterSurface||d.derivedWater)water.set(m,{m,color:m.color.clone(),emissive:m.emissive?.clone()??null});
    else if(o.isMesh&&(d.terrain||d.meadowGrass||d.windFoliage))graded.set(m,{m,color:m.color.clone()});
   }
  });
  this.water=[...water.values()];this.graded=[...graded.values()];this.force=true;
 }
 /** Per frame. `now` the frame's timestamp; `camera` the camera about to draw (fog opens up above the ground); `groundY` the ground under the focus. */
 update(now,camera,groundY=0,force=false){
  const clock=this.clock.at(now+this.offset),look=this.night?NIGHT:sampleDaylight(clock.s,this.settings.atmosphere,this.look);
  const sun=sunAt(this.night?PHASES.midday:clock.s,this.sunState);
  this.dir.set(sun.x,sun.y,sun.z);
  // The fog: its distances follow the camera's height above the ground, so a view from high up (the studio's overview, a top view) is not lost in haze.
  const fog=this.fog;setLinear(fog.color,look.fog);
  if(camera?.isOrthographicCamera){fog.near=1e5;fog.far=2e5;}
  else{const lift=camera?Math.max(0,camera.position.y-groundY-20)/40:0,k=1+lift;fog.near=look.near*k;fog.far=look.far*k;}
  this.scene.background.copy(fog.color);
  this.sun.color.setRGB(look.sun[0],look.sun[1],look.sun[2],THREE.LinearSRGBColorSpace);this.sun.intensity=look.sunI;
  setLinear(this.hemisphere.color,look.sky);setLinear(this.hemisphere.groundColor,look.ground);this.hemisphere.intensity=look.hemi;
  this.renderer.toneMappingExposure=look.exposure;
  const u=this.sky.material.uniforms;setLinear(u.uZenith.value,look.zenith);setLinear(u.uHorizon.value,look.horizon);u.uFog.value.copy(fog.color);setLinear(u.uGlow.value,look.glow);u.uSun.value.copy(this.dir);u.uGlowI.value=this.night?.15:1;
  if(camera){this.sky.position.copy(camera.position);this.sky.updateMatrixWorld();}
  if(this.player)this.tint(look);
  this.turnSun(force||this.force);
  this.force=false;
 }
 /** The sun's direction, re-laid when it has turned `step` radians since the last time (the shadow map is redrawn then). */
 turnSun(force){
  if(!force&&this.applied.x===this.applied.x&&this.applied.angleTo(this.dir)<this.step)return;
  this.applied.copy(this.dir);this.sunTurns++;
  const offset=this.sunOffset;if(offset)offset.copy(this.dir).multiplyScalar(this.distance);
  if(this.rig)this.rig.setDirection(this.dir);
  else this.sun.position.copy(this.sun.target.position).addScaledVector(this.dir,this.distance);
 }
 tint(look){
  const sea=look.sea,glow=look.seaGlow,gi=look.seaGlowI,grade=look.grade;
  for(const w of this.water){w.m.color.setRGB(w.color.r*sea[0],w.color.g*sea[1],w.color.b*sea[2],THREE.LinearSRGBColorSpace);if(w.emissive)w.m.emissive.setRGB(w.emissive.r+glow[0]*gi,w.emissive.g+glow[1]*gi,w.emissive.b+glow[2]*gi,THREE.LinearSRGBColorSpace);}
  for(const g of this.graded)g.m.color.setRGB(g.color.r*grade[0],g.color.g*grade[1],g.color.b*grade[2],THREE.LinearSRGBColorSpace);
 }
 /** The map's photograph is taken in plain midday light, without haze: returns what puts the day back. */
 photograph(){
  const was={exposure:this.renderer.toneMappingExposure,near:this.fog.near,far:this.fog.far,sun:this.sun.color.clone(),sunI:this.sun.intensity,sky:this.hemisphere.color.clone(),ground:this.hemisphere.groundColor.clone(),hemi:this.hemisphere.intensity};
  const look=sampleDaylight(PHASES.midday,1,createLook());
  this.sun.color.setRGB(look.sun[0],look.sun[1],look.sun[2],THREE.LinearSRGBColorSpace);this.sun.intensity=look.sunI;setLinear(this.hemisphere.color,look.sky);setLinear(this.hemisphere.groundColor,look.ground);this.hemisphere.intensity=look.hemi;
  this.renderer.toneMappingExposure=look.exposure;this.fog.near=1e5;this.fog.far=2e5;
  if(this.player)this.tint(look);
  return ()=>{this.renderer.toneMappingExposure=was.exposure;this.fog.near=was.near;this.fog.far=was.far;this.sun.color.copy(was.sun);this.sun.intensity=was.sunI;this.hemisphere.color.copy(was.sky);this.hemisphere.groundColor.copy(was.ground);this.hemisphere.intensity=was.hemi;this.force=true;};
 }
 /** For QA and the studio's readout. */
 state(now=performance.now()){
  const c=this.clock.at(now+this.offset),s=c.s;let name=PHASE_NAMES[0],best=Infinity;for(const n of PHASE_NAMES){const d=Math.abs(PHASES[n]-s);if(d<best){best=d;name=n;}}
  const deg=180/Math.PI;
  return {s:+s.toFixed(4),direction:c.direction,name,night:this.night,held:this.clock.fixed!==null,cycle:this.settings.cycle,elevation:+(this.sunState.elevation*deg).toFixed(2),azimuth:+(this.sunState.azimuth*deg).toFixed(2),
   sunIntensity:+this.sun.intensity.toFixed(3),hemisphere:+this.hemisphere.intensity.toFixed(3),exposure:+this.renderer.toneMappingExposure.toFixed(3),fog:{near:Math.round(this.fog.near),far:Math.round(this.fog.far),color:this.fog.color.getHexString()},sun:this.sun.color.getHexString(),sunTurns:this.sunTurns,wind:this.wind.uWindStrength.value,settings:{...this.settings}};
 }
 dispose(){this.sky.removeFromParent();this.sky.geometry.dispose();this.sky.material.dispose();if(this.scene.fog===this.fog)this.scene.fog=null;}
}

/* ---- wind in the trees (player only) ------------------------------------------------------------------------------ */
const FOLIAGE=/^(Foliage|Needle tier|Palm frond|Frond|Canopy|Crown|Leaves|Leaf cluster|Blossom|Envelope gore)/i;
const PLANT=/Tree|Pine|Palm|Cherry|Blossom|Bush|Shrub|Oak|Birch|Maple|Willow/i;
/** A mesh that is a tree's leaves: named as foliage, under something that is a plant, and reaching above where wind starts. */
function isFoliage(o){
 if(!o.isMesh||Array.isArray(o.material)||!FOLIAGE.test(o.name))return false;
 for(let p=o.parent;p;p=p.parent)if(PLANT.test(p.name)||p.userData.category==='Nature')return true;
 return false;
}
/** Wind in the foliage of the player's trees: each foliage material is replaced, on the trees' leaves only, by a copy whose vertices above WIND.base m sway
 * a few centimetres in the shared wind (a world-space offset in the vertex shader, instancing and batching included). The copies are made before the
 * first compile and the batches are built from them; nothing else uses them. The studio keeps its own materials (it saves them). Returns how many meshes sway. */
export function patchFoliage(root,wind){
 const copies=new Map();let count=0;const box=new THREE.Box3();
 root.traverse(o=>{
  if(!isFoliage(o))return;
  o.geometry.boundingBox??o.geometry.computeBoundingBox();box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);if(box.max.y<WIND.base+.2)return;
  const source=o.material;let copy=copies.get(source);
  if(!copy){copy=source.clone();copy.name=(source.name||'foliage')+' · wind';copy.userData={...source.userData,windFoliage:true};windMaterial(copy,wind);copies.set(source,copy);}
  o.material=copy;o.userData.windFoliage=true;count++;
 });
 return count;
}
/** The vertex shader's wind: three's project_vertex with the world position offset. */
export function windMaterial(material,wind){
 const key=material.customProgramCacheKey(),previous=Object.hasOwn(material,'onBeforeCompile')?material.onBeforeCompile:null;
 material.onBeforeCompile=(shader,renderer)=>{
  previous?.call(material,shader,renderer);
  Object.assign(shader.uniforms,wind);
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uWindTime;uniform float uWindStrength;uniform vec2 uWindDir;').replace('#include <project_vertex>',`vec4 windWorld=vec4(transformed,1.0);
#ifdef USE_BATCHING
 windWorld=batchingMatrix*windWorld;
#endif
#ifdef USE_INSTANCING
 windWorld=instanceMatrix*windWorld;
#endif
windWorld=modelMatrix*windWorld;
float windLift=clamp((windWorld.y-${WIND.base.toFixed(2)})/3.0,0.0,1.0);
float windPhase=dot(windWorld.xz,vec2(.21,.17));
float windGust=.72+.28*sin(uWindTime*.31+windWorld.x*.013);
float windSway=(sin(uWindTime*1.7+windPhase)+.45*sin(uWindTime*2.9+windPhase*1.7))*uWindStrength*windGust*windLift*${WIND.amplitude.toFixed(3)};
windWorld.xz+=uWindDir*windSway+vec2(-uWindDir.y,uWindDir.x)*windSway*.35;
vec4 mvPosition=viewMatrix*windWorld;
gl_Position=projectionMatrix*mvPosition;`);
 };
 material.customProgramCacheKey=()=>key+'|world-wind-v1';
 material.needsUpdate=true;
 return material;
}
