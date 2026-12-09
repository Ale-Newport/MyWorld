/* The decor's ground map off the main thread (runtime/decor.js Decor.prepare): the player posts the triangles it is made of, as plain arrays, while the
   world is being readied for the drive, and this rasterises them with the very code the page would run (runtime/ground-raster.js). No three.js here, and
   no bare imports: a module worker does not get the page's import map. */
import {rasterGround,drain} from './ground-raster.js';

self.onmessage=({data:job})=>{
 const t0=performance.now();
 try{const {kind,paved}=drain(rasterGround(job));self.postMessage({kind,paved,ms:performance.now()-t0},[kind.buffer,paved.buffer]);}
 catch(error){self.postMessage({error:String(error?.stack??error)});}
};
