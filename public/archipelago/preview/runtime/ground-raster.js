/* The decor's ground map, the arithmetic part (runtime/decor.js groundMap): what each 1 m cell of the island is, from the triangles of the terrain, the
   paving and the solids. Plain numbers in and out, no three.js and no imports, so the same code runs in the page and in runtime/ground-worker.js, where the
   player computes it while the main thread is busy starting the drive. The numbers are read and transformed exactly as three's
   Vector3.fromBufferAttribute(…).applyMatrix4(matrixWorld) reads and transforms them, so either place gives the very same map. */

/** What a cell of the ground map is. */
export const GROUND=Object.freeze({none:0,grass:1,soil:2,paved:3,blocked:4});

/** For each cell of a w×h grid at (minX, minZ) whose centre lies in triangle a-b-c (x/z), calls fn(index, u, v) with the barycentrics; `pad` widens the triangle by that many metres (conservative cover). */
export function rasterise(ax,az,bx,bz,cx,cz,map,fn,pad=0){
 const {minX,minZ,w,h,cell}=map,x0=Math.max(0,Math.floor((Math.min(ax,bx,cx)-pad-minX)/cell)),x1=Math.min(w-1,Math.floor((Math.max(ax,bx,cx)+pad-minX)/cell));
 const z0=Math.max(0,Math.floor((Math.min(az,bz,cz)-pad-minZ)/cell)),z1=Math.min(h-1,Math.floor((Math.max(az,bz,cz)+pad-minZ)/cell));
 if(x0>x1||z0>z1)return;
 const d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(Math.abs(d)<1e-9)return;
 // The padding, in barycentric terms: a margin over each edge, by its own length.
 const eps=pad>0?pad/Math.max(1e-3,Math.min(Math.hypot(bx-ax,bz-az),Math.hypot(cx-bx,cz-bz),Math.hypot(ax-cx,az-cz))):1e-6;
 for(let j=z0;j<=z1;j++){const pz=minZ+(j+.5)*cell;for(let i=x0;i<=x1;i++){const px=minX+(i+.5)*cell,u=((bz-cz)*(px-cx)+(cx-bx)*(pz-cz))/d,v=((cz-az)*(px-cx)+(ax-cx)*(pz-cz))/d;if(u>=-eps&&v>=-eps&&u+v<=1+eps)fn(j*w+i,u,v);}}
}

/** A geometry as plain arrays for rasterGround(): `position` and `color` as {array, stride, offset}, read the way three reads them (getX/getY/getZ), `index` its
 * index array or null. `copy`: arrays of their own (to transfer to a worker; a geometry's array may be a view into a whole glTF buffer), else the geometry's. */
export function plainGeometry(g,copy=false){
 const read=a=>{
  if(!a)return null;
  // A plain, unnormalised attribute is read as it is; anything else (interleaved, normalised, half floats) is read once through three's own getters.
  if(!a.isInterleavedBufferAttribute&&!a.normalized&&!a.isFloat16BufferAttribute)return {array:copy?a.array.slice():a.array,stride:a.itemSize,offset:0};
  const out=new Float64Array(a.count*3);for(let i=0;i<a.count;i++){out[i*3]=a.getX(i);out[i*3+1]=a.getY(i);out[i*3+2]=a.getZ(i);}
  return {array:out,stride:3,offset:0};
 };
 const index=g.index?.array??null;
 return {position:read(g.attributes.position),color:read(g.attributes.color),index:copy&&index?index.slice():index,count:g.attributes.position.count};
}

/** The ground map's cells, from a job of plain data (decor.js scanGround): {minX, minZ, w, h, cell, seaLevel, terrains: [{geometry, matrix, green}], surfaces: [{geometry, matrix}],
 * footprints: [{box: [minX, minY, minZ, maxX, maxY, maxZ], flat, pad} | {geometry, matrix, flat, top}]}, geometries as plainGeometry(), matrices as three's 16 elements.
 * A generator: it yields between slices of triangles (the page runs it in slices), and returns {kind: Uint8Array, paved: Float32Array}. */
export function* rasterGround(job){
 const {minX,minZ,w,h,cell,seaLevel,terrains,surfaces,footprints}=job,map={minX,minZ,w,h,cell};
 const kind=new Uint8Array(w*h),paved=new Float32Array(w*h).fill(NaN),A=new Float64Array(9),C=new Float64Array(9);
 const triangles=function*({geometry:g,matrix:e},each){
  const P=g.position,p=P.array,ps=P.stride,po=P.offset,c=g.color,ca=c?.array,cs=c?.stride,co=c?.offset,idx=g.index,n=idx?idx.length:g.count;
  for(let t=0;t+2<n;t+=3){
   for(let k=0;k<3;k++){
    const i=idx?idx[t+k]:t+k,at=i*ps+po,x=p[at],y=p[at+1],z=p[at+2];
    // Vector3.applyMatrix4, operation for operation.
    const q=1/(e[3]*x+e[7]*y+e[11]*z+e[15]);
    A[k*3]=(e[0]*x+e[4]*y+e[8]*z+e[12])*q;A[k*3+1]=(e[1]*x+e[5]*y+e[9]*z+e[13])*q;A[k*3+2]=(e[2]*x+e[6]*y+e[10]*z+e[14])*q;
    if(c){const ct=i*cs+co;C[k*3]=ca[ct];C[k*3+1]=ca[ct+1];C[k*3+2]=ca[ct+2];}
   }
   each(A,c?C:null);
   if(t%768===765)yield;
  }
  yield;
 };
 // Terrain: grass where the vertex colours are green, soil and sand where they are not; below the waterline, nothing.
 for(const o of terrains){
  const green=o.green;
  yield* triangles(o,(a,col)=>{
   if(Math.min(a[1],a[4],a[7])<seaLevel+.12)return;
   let k=green?GROUND.grass:GROUND.soil;
   if(col){const r=(col[0]+col[3]+col[6])/3,g=(col[1]+col[4]+col[7])/3,b=(col[2]+col[5]+col[8])/3;k=g>r*1.15&&g>b*1.5?GROUND.grass:GROUND.soil;}
   rasterise(a[0],a[2],a[3],a[5],a[6],a[8],map,i=>{if(kind[i]===GROUND.none||kind[i]===GROUND.soil&&k===GROUND.grass)kind[i]=k;});
  });
 }
 // Paving, roads, bridges, experience floors: covered generously (a half cell over each edge), with their height.
 for(const o of surfaces)yield* triangles(o,a=>{rasterise(a[0],a[2],a[3],a[5],a[6],a[8],map,(i,u,w2)=>{if(kind[i]!==GROUND.blocked){kind[i]=GROUND.paved;const y=a[1]*u+a[4]*w2+a[7]*(1-u-w2);if(!(paved[i]>=y))paved[i]=y;}},cell*.5);});
 // What stands on the ground, in the order it was found: a small thing by its bounding box, a large one by its own triangles near the ground. Thin flat things are paving.
 const fill=(b,flat,pad)=>{
  const x0=Math.max(0,Math.floor((b[0]-pad-minX)/cell)),x1=Math.min(w-1,Math.floor((b[3]+pad-minX)/cell)),z0=Math.max(0,Math.floor((b[2]-pad-minZ)/cell)),z1=Math.min(h-1,Math.floor((b[5]+pad-minZ)/cell));
  for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){const at=j*w+i;if(flat){if(kind[at]!==GROUND.blocked){kind[at]=GROUND.paved;if(!(paved[at]>=b[4]))paved[at]=b[4];}}else kind[at]=GROUND.blocked;}
 };
 for(const f of footprints){
  if(f.box){fill(f.box,f.flat,f.pad);continue;}
  const {flat,top}=f;
  yield* triangles(f,a=>{if(Math.min(a[1],a[4],a[7])>top)return;rasterise(a[0],a[2],a[3],a[5],a[6],a[8],map,i=>{if(flat){if(kind[i]!==GROUND.blocked){kind[i]=GROUND.paved;const y=Math.max(a[1],a[4],a[7]);if(!(paved[i]>=y))paved[i]=y;}}else kind[i]=GROUND.blocked;},.25);});
 }
 return {kind,paved};
}
/** Runs a generator to its end. */
export function drain(steps){let r;while(!(r=steps.next()).done);return r.value;}
