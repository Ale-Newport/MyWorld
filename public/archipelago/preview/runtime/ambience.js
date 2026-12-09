/* AMBIENT SOUND — birdsong by day and the rustle of the leaves the car scatters.

   Played through the drive's own audio (portfolio/world/systems/Audio.js, its environment() voices): the visitor's mute
   and volume, its compressor and its limits on overlapping sounds all apply, and nothing plays, or is even built, until
   the visitor unmutes (the player starts muted). Part of the Environment's extra effects: switched off with them, and
   under prefers-reduced-motion nothing new is started either. Synthesised (oscillators and filtered noise): no audio files. */

/** How lively the birds are at time of day `s` (0 sunrise .. 1 sunset): a dawn chorus, a quieter midday, a second peak in the golden hour. */
export function birdActivity(s){
 const bump=(x,c,w)=>Math.exp(-((x-c)*(x-c))/(2*w*w));
 return Math.min(1,.35+.65*Math.max(bump(s,.12,.12),bump(s,.88,.1)));
}

export class Ambience{
 /** audio(): the drive's Audio, or null (no drive yet); atmosphere: for the time of day; decor: for the rustle and the trees near the focus. */
 constructor({audio,atmosphere=null,decor=null,random=Math.random}){Object.assign(this,{audio,atmosphere,decor,random});this.nextBird=0;this.calls=0;this.rustles=0;}
 update(now,{effects=true,motion=true}={}){
  const rustle=this.decor?.takeRustle()??0,audio=this.audio();
  if(!audio?.ctx||audio.muted||!(audio.volume>0)||!effects||!motion)return;
  if(rustle>.4){audio.environment('leaves',Math.min(1,.25+rustle/12));this.rustles++;}
  if(now<this.nextBird)return;
  const s=this.atmosphere?.look?.s??.5,lively=birdActivity(s),trees=this.decor?.fallNear?.length??3;
  // Birds sing where there are trees: none in the middle of a plaza or out at sea, more under a grove.
  if(trees>0){audio.environment('bird',Math.min(1,(.3+trees/8)*lively));this.calls++;}
  this.nextBird=now+(3500+this.random()*9000)/lively;
 }
}
