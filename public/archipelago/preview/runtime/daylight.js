import * as THREE from 'three';
/* THE ISLAND'S DAYLIGHT — the 3D world's sun, sky and air over a day that never reaches night.

   This is the light of the 3D scene only. The page around /world has its own, unrelated, "daylight": the site's
   colour theme held on light while the world is open (src/app/(site)/world/Daylight.tsx and daylight-script.ts).
   Nothing here reads or writes that theme, and the theme never reaches the scene.

   The day runs as a ping-pong, for ever:
     sunrise → morning → midday → afternoon → golden hour → sunset, then back the same way to sunrise, and again.
   `phase` (0..1) is the position in one round trip; `s` (0..1) is the time of day: 0 sunrise, .5 midday, 1 sunset.
   The sun's speed along the way is a trapezoid (ease()): it eases out of each end over the first EASE of a pass,
   travels at a constant speed, and eases into the other end, where it stops and turns back. Position and speed
   are both continuous everywhere, the turns included, so nothing ever jumps or snaps.

   Never night: the sun's elevation is SUN.minElevation° at sunrise and sunset and higher in between, `s` cannot
   leave 0..1 (it is clamped, and the cycle reverses before it could), and every light, exposure and fog value
   is a mix of designed keyframes with floors (FLOORS) that the mix can never go under, whatever the settings.

   The time is real time: the clock is read from the frame's timestamp, never accumulated from frame deltas, so
   the cycle keeps going through a hidden tab, the map, a dialog, an experience or a teleport, and resumes where
   the clock says. Everything here is pure (numbers in, numbers out) and allocation-free per frame. */

/** Named times of day, as positions `s` along one pass. */
export const PHASES=Object.freeze({sunrise:0,morning:.22,midday:.5,afternoon:.72,golden:.9,sunset:1});
export const PHASE_NAMES=Object.freeze(Object.keys(PHASES));
/** Share of each pass spent easing out of one end and into the other. */
export const EASE=.14;
/** The sun's path, degrees: azimuth measured from east (+x) towards south (+z); never below minElevation. */
export const SUN=Object.freeze({minElevation:16,maxElevation:62,riseAzimuth:18,setAzimuth:162,shape:1.5,distance:168});
/** What no mix can go under: the guarantee that it is always day. sun, hemisphere and exposure are enforced by sampleDaylight(); brightness is
 * what they give: the lit ground (groundBrightness) never under 45% of midday's at any time and any atmosphere setting (0.53 at the default, 0.47 at the
 * strongest; tests/world/atmosphere.test.mjs). */
export const FLOORS=Object.freeze({sun:1.4,hemisphere:1.3,exposure:.98,brightness:.45});
/** The atmosphere's settings, as stored in the world document (worldVariant.environment). Every field is optional there. */
export const ENVIRONMENT_DEFAULTS=Object.freeze({cycle:true,dayMinutes:8,start:'morning',atmosphere:1,leaves:1,wind:1,detail:1,effects:true});
export const ENVIRONMENT_LIMITS=Object.freeze({dayMinutes:[1,60],atmosphere:[0,1.5],leaves:[0,2],wind:[0,2],detail:[0,2]});

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const fin=v=>typeof v==='number'&&Number.isFinite(v);
/** The settings a world document asks for, made safe: whatever is missing or malformed is the default. */
export function readEnvironment(variant){
 const raw=variant&&typeof variant==='object'&&variant.environment&&typeof variant.environment==='object'?variant.environment:{},out={...ENVIRONMENT_DEFAULTS};
 if(typeof raw.cycle==='boolean')out.cycle=raw.cycle;
 if(typeof raw.effects==='boolean')out.effects=raw.effects;
 if(typeof raw.start==='string'&&raw.start in PHASES)out.start=raw.start;
 for(const key of Object.keys(ENVIRONMENT_LIMITS))if(fin(raw[key]))out[key]=clamp(raw[key],...ENVIRONMENT_LIMITS[key]);
 return out;
}
/** What is wrong with a stored environment, in words (the studio's validation): an empty list when nothing is. Unknown keys are reported too. */
export function environmentProblems(variant){
 const raw=variant?.environment;if(raw===undefined)return [];
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return ['worldVariant.environment must be an object.'];
 const out=[];
 for(const key of Object.keys(raw))if(!(key in ENVIRONMENT_DEFAULTS))out.push(`worldVariant.environment.${key} is not a setting the world knows.`);
 for(const key of ['cycle','effects'])if(key in raw&&typeof raw[key]!=='boolean')out.push(`worldVariant.environment.${key} must be true or false.`);
 if('start' in raw&&!(typeof raw.start==='string'&&raw.start in PHASES))out.push(`worldVariant.environment.start must be one of ${PHASE_NAMES.join(', ')}.`);
 for(const [key,[a,b]] of Object.entries(ENVIRONMENT_LIMITS))if(key in raw&&!(fin(raw[key])&&raw[key]>=a&&raw[key]<=b))out.push(`worldVariant.environment.${key} must be a number from ${a} to ${b}.`);
 return out;
}
/** Only what differs from the defaults: what the studio stores (an untouched world stores nothing). */
export function environmentDiff(settings){
 const out={};for(const [key,value] of Object.entries(settings))if(key in ENVIRONMENT_DEFAULTS&&value!==ENVIRONMENT_DEFAULTS[key])out[key]=value;
 return out;
}

/* ---- the cycle ----------------------------------------------------------------------------------------------- */
/** One pass, 0..1 → 0..1: a trapezoidal speed profile, C1 everywhere, still at both ends. */
export function ease(q,e=EASE){
 q=clamp(q,0,1);const v=1/(1-e);
 if(q<e)return v*q*q/(2*e);
 if(q>1-e)return 1-v*(1-q)*(1-q)/(2*e);
 return v*(q-e/2);
}
/** ease()'s inverse. */
export function uneased(s,e=EASE){
 s=clamp(s,0,1);const v=1/(1-e),edge=v*e/2;
 if(s<edge)return Math.sqrt(2*e*s/v);
 if(s>1-edge)return 1-Math.sqrt(2*e*(1-s)/v);
 return s/v+e/2;
}
/** A round trip's phase → the time of day `s` and the direction it is going (1 towards sunset, -1 back towards sunrise). */
export function pingPong(phase,out={s:0,direction:1}){
 const p=phase-Math.floor(phase),forward=p<.5;
 out.s=ease(forward?p*2:2-p*2);out.direction=forward?1:-1;
 return out;
}
/** Where a round trip starts for a named time: on the way out (sunset is where the way back begins). */
export const phaseOf=name=>uneased(PHASES[name]??PHASES[ENVIRONMENT_DEFAULTS.start])/2;

/** The sun at time `s`: elevation and azimuth (radians) and the unit vector from the ground towards it. */
export function sunAt(s,out={elevation:0,azimuth:0,x:0,y:1,z:0}){
 s=clamp(s,0,1);const rad=Math.PI/180;
 out.elevation=(SUN.minElevation+(SUN.maxElevation-SUN.minElevation)*Math.pow(Math.sin(Math.PI*s),SUN.shape))*rad;
 out.azimuth=(SUN.riseAzimuth+(SUN.setAzimuth-SUN.riseAzimuth)*s)*rad;
 const c=Math.cos(out.elevation);out.x=Math.cos(out.azimuth)*c;out.y=Math.sin(out.elevation);out.z=Math.sin(out.azimuth)*c;
 return out;
}

/** The time of day, from real time. `settings` as readEnvironment() gives them; `now` in ms on any monotonic clock (the frame's timestamp). */
export class DayClock{
 constructor(settings=ENVIRONMENT_DEFAULTS,now=0){this.settings={...ENVIRONMENT_DEFAULTS};this.anchor=now;this.phase0=0;this.fixed=null;this.state={s:0,direction:1};this.set(settings,now,true);}
 /** A round trip, in ms: there and back. */
 get period(){return this.settings.dayMinutes*2*60000;}
 /** New settings. A new day length keeps the time of day where it is (the sun does not jump); a new start, or switching the cycle on, starts there. */
 set(settings,now,restart=false){
  const before=this.settings,next={...ENVIRONMENT_DEFAULTS,...settings};
  if(!restart&&next.dayMinutes!==before.dayMinutes){this.phase0=this.phaseAt(now);this.anchor=now;}
  if(restart||next.start!==before.start||next.cycle!==before.cycle){this.phase0=phaseOf(next.start);this.anchor=now;}
  this.settings=next;
 }
 /** A fixed time for a preview (the studio's Sunrise / Midday / Sunset buttons, QA): a name or a position 0..1; null resumes the clock. */
 hold(at){this.fixed=at===null||at===undefined?null:typeof at==='string'?PHASES[at]??null:clamp(+at,0,1);}
 phaseAt(now){return this.phase0+(now-this.anchor)/this.period;}
 /** {s, direction} at `now`. */
 at(now){
  if(this.fixed!==null){this.state.s=this.fixed;this.state.direction=0;return this.state;}
  if(!this.settings.cycle){this.state.s=PHASES[this.settings.start];this.state.direction=0;return this.state;}
  return pingPong(this.phaseAt(now),this.state);
 }
}

/* ---- the look ------------------------------------------------------------------------------------------------ */
/* Keyframes along `s`. Midday is the island's look before the cycle existed (sun #ffe8c5 × 2.5, sky light #e6f4ed over
   #727955 × 1.65, exposure 1.05): the identity stays, the rest of the day is warmer and lower around it. Low suns
   light the ground less (sin of the elevation), so the sky light and the exposure rise as the sun goes down: the
   island is never dim, only warmer. Colours are sRGB here and mixed in linear light. */
const KEYS=[
 {s:PHASES.sunrise,sun:'#ffb98a',sunI:2.65,sky:'#f0dcd0',ground:'#6f6656',hemi:1.62,zenith:'#7fa7c6',horizon:'#f6cbab',glow:'#ffb487',fog:'#eed0b8',near:55,far:420,exposure:1.18,sea:'#f3dcd2',seaGlow:'#ff9f7c',seaGlowI:.1,grade:'#fff1e4'},
 {s:PHASES.morning,sun:'#ffdcb5',sunI:2.45,sky:'#eaf2ec',ground:'#717657',hemi:1.68,zenith:'#5c9ec1',horizon:'#cfe5e1',glow:'#ffe3c2',fog:'#cfe3de',near:75,far:520,exposure:1.06,sea:'#f6f9f8',seaGlow:'#ffe6c8',seaGlowI:.04,grade:'#fff9f2'},
 {s:PHASES.midday,sun:'#ffe8c5',sunI:2.5,sky:'#e6f4ed',ground:'#727955',hemi:1.65,zenith:'#4b95b3',horizon:'#b6dcdb',glow:'#fff4dc',fog:'#bddedc',near:95,far:600,exposure:1.05,sea:'#ffffff',seaGlow:'#ffffff',seaGlowI:0,grade:'#ffffff'},
 {s:PHASES.afternoon,sun:'#ffe1b2',sunI:2.42,sky:'#ecf1e4',ground:'#757453',hemi:1.68,zenith:'#5196b4',horizon:'#d3e3d3',glow:'#ffe6bb',fog:'#d2e1d4',near:85,far:560,exposure:1.05,sea:'#fbf7ef',seaGlow:'#ffdcaa',seaGlowI:.03,grade:'#fff9ef'},
 {s:PHASES.golden,sun:'#ffc47e',sunI:2.55,sky:'#f3e0c9',ground:'#6f654b',hemi:1.7,zenith:'#6b9dbd',horizon:'#f3d1a2',glow:'#ffc277',fog:'#edd5b0',near:65,far:470,exposure:1.11,sea:'#f7e4cc',seaGlow:'#ffb56d',seaGlowI:.08,grade:'#fff3e0'},
 {s:PHASES.sunset,sun:'#ffae7f',sunI:2.6,sky:'#efd5cb',ground:'#6b5b52',hemi:1.64,zenith:'#7f99c2',horizon:'#f7b798',glow:'#ff9268',fog:'#efc3aa',near:50,far:400,exposure:1.19,sea:'#f2d6ce',seaGlow:'#ff8e6c',seaGlowI:.12,grade:'#ffece2'},
];
const COLOURS=['sun','sky','ground','zenith','horizon','glow','fog','sea','seaGlow','grade'],SCALARS=['sunI','hemi','near','far','exposure','seaGlowI'];
const linear=hex=>{const c=new THREE.Color(hex);return [c.r,c.g,c.b];};
const TABLE=KEYS.map(k=>{const row={s:k.s};for(const c of COLOURS)row[c]=linear(k[c]);for(const n of SCALARS)row[n]=k[n];return row;});
const MIDDAY=TABLE[2];
/** The look at night (the studio's night preview only; the cycle never goes there), so one code path draws both. */
export const NIGHT=Object.freeze({sun:linear('#b8c8ff'),sunI:.25,sky:linear('#9fb6d6'),ground:linear('#2a3340'),hemi:.34,zenith:linear('#0b1c2d'),horizon:linear('#102c43'),glow:linear('#8aa2c8'),fog:linear('#102c43'),near:80,far:520,exposure:1.05,sea:linear('#9fb3c8'),seaGlow:linear('#000000'),seaGlowI:0,grade:linear('#ffffff')});

const smooth=t=>t*t*(3-2*t);
/** A fresh look object (filled by sampleDaylight; reuse it). */
export function createLook(){const o={s:.5};for(const c of COLOURS)o[c]=[1,1,1];for(const n of SCALARS)o[n]=0;return o;}
/** The look at time `s` into `out`. `strength` 0..1.5 scales how far the day departs from midday (0: the midday look all day,
 * 1: as designed, more: stronger); the result never goes under FLOORS nor outside 0..1 per channel. */
export function sampleDaylight(s,strength=1,out=createLook()){
 s=clamp(s,0,1);let i=0;while(i<TABLE.length-2&&s>TABLE[i+1].s)i++;
 const a=TABLE[i],b=TABLE[i+1],t=smooth(clamp((s-a.s)/(b.s-a.s||1),0,1)),k=clamp(strength,0,1.5);
 out.s=s;
 for(const c of COLOURS){const o=out[c],x=a[c],y=b[c],m=MIDDAY[c];for(let j=0;j<3;j++){const v=x[j]+(y[j]-x[j])*t;o[j]=clamp(m[j]+(v-m[j])*k,0,1);}}
 for(const n of SCALARS){const v=a[n]+(b[n]-a[n])*t;out[n]=MIDDAY[n]+(v-MIDDAY[n])*k;}
 out.sunI=Math.max(FLOORS.sun,out.sunI);out.hemi=Math.max(FLOORS.hemisphere,out.hemi);out.exposure=clamp(out.exposure,FLOORS.exposure,1.25);
 out.near=Math.max(20,out.near);out.far=Math.max(out.near+120,out.far);out.seaGlowI=clamp(out.seaGlowI,0,.2);
 return out;
}
/** Relative luminance (Rec. 709, linear) of an rgb triple. */
export const luminance=c=>.2126*c[0]+.7152*c[1]+.0722*c[2];
/** How bright a level, open piece of ground is under the look and sun (direct + sky light, after exposure), relative to midday's: what "never dim" is measured by. */
export function groundBrightness(look,sunState){
 const own=(look.sunI*luminance(look.sun)*Math.max(0,sunState.y)+look.hemi*luminance(look.sky))*look.exposure;
 const mid=sampleDaylight(PHASES.midday,1,MIDDAY_LOOK),noon=sunAt(PHASES.midday,NOON);
 return own/((mid.sunI*luminance(mid.sun)*noon.y+mid.hemi*luminance(mid.sky))*mid.exposure);
}
const MIDDAY_LOOK=createLook(),NOON={elevation:0,azimuth:0,x:0,y:1,z:0};
