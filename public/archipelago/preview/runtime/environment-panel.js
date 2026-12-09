/* THE STUDIO'S ENVIRONMENT PANEL — the world's time of day, atmosphere and ground detail, as settings of the world document.

   Studio only (main.js imports it on demand: the player never loads it). The settings are worldVariant.environment, saved
   with the world's draft and published with it like everything else in the document, so the revision history, undo and redo
   all cover them. Only what differs from the defaults is stored (runtime/daylight.js environmentDiff): an untouched world
   stores nothing, and a world saved before these settings existed reads as the defaults.

   The Sunrise / Midday / Sunset buttons only preview: they hold the studio's sun at that time and store nothing. "Follow the
   clock" lets it run again. To fix the time of day for visitors, switch the cycle off and choose where it starts. */
import {ENVIRONMENT_DEFAULTS,ENVIRONMENT_LIMITS,PHASE_NAMES,readEnvironment,environmentDiff} from './daylight.js';

const LABELS=Object.freeze({sunrise:'Sunrise',morning:'Morning',midday:'Midday',afternoon:'Afternoon',golden:'Golden hour',sunset:'Sunset'});
const RANGES=Object.freeze([
 ['dayMinutes','Day length · minutes each way',1,v=>`${v} min`],
 ['atmosphere','Light and atmosphere',.05,v=>`${Math.round(v*100)}%`],
 ['leaves','Fallen leaves',.1,v=>`${Math.round(v*100)}%`],
 ['wind','Wind',.1,v=>`${Math.round(v*100)}%`],
 ['detail','Ground detail · flowers, clover, stones, twigs',.1,v=>`${Math.round(v*100)}%`],
]);

/** Builds the panel into the inspector, before its save options. root: the world; editor: for mutate() (undo, dirty, save);
 * apply(settings): shows settings in the studio now (the world's own when null); preview(at): holds the sun (a phase name) or lets it run (null);
 * now(): the atmosphere's state for the status line. Returns {element, open(), refresh(), dispose()}. */
export function createEnvironmentPanel({root,editor,apply,preview,now=()=>null,doc=document}){
 const details=doc.createElement('details');details.id='environment-properties';
 const ranges=RANGES.map(([key,label,step,format])=>{const [min,max]=ENVIRONMENT_LIMITS[key];return `<label class="field env-range">${label} <output id="env-${key}-value"></output><input id="env-${key}" type="range" min="${min}" max="${max}" step="${step}" data-key="${key}"></label>`;}).join('');
 details.innerHTML=`<summary>Environment · daylight</summary>
<label><input type="checkbox" id="env-cycle"> Daylight cycle · sunrise to sunset and back, never night</label>
<label class="field">Time of day at the start<select id="env-start">${PHASE_NAMES.map(n=>`<option value="${n}">${LABELS[n]}</option>`).join('')}</select></label>
${ranges}
<label><input type="checkbox" id="env-effects"> Effects · falling leaves, butterflies, birds, ambient sound</label>
<p class="muted">Preview in the studio (not saved)</p>
<div class="action-grid env-preview"><button type="button" data-at="sunrise">Sunrise</button><button type="button" data-at="midday">Midday</button><button type="button" data-at="sunset">Sunset</button><button type="button" data-at="">Follow the clock</button></div>
<p class="muted" id="env-status" aria-live="polite"></p>
<div class="action-grid"><button type="button" id="env-defaults">Restore defaults</button></div>`;
 const anchor=doc.querySelector('#inspector .save-options');
 if(anchor)anchor.before(details);else (doc.querySelector('#inspector')??doc.body).append(details);
 const $=id=>details.querySelector('#'+id);
 let shown='',held=null;
 const read=()=>readEnvironment(root.userData.worldVariant);
 /** The form's values as settings. */
 const fromForm=()=>{
  const s={...read(),cycle:$('env-cycle').checked,effects:$('env-effects').checked,start:$('env-start').value};
  for(const [key] of RANGES)s[key]=+$('env-'+key).value;
  return s;
 };
 const label=(key,value)=>{const r=RANGES.find(x=>x[0]===key);$(`env-${key}-value`).textContent=r[3](value);};
 const fill=s=>{
  $('env-cycle').checked=s.cycle;$('env-effects').checked=s.effects;$('env-start').value=s.start;
  for(const [key] of RANGES){$('env-'+key).value=String(s[key]);label(key,s[key]);}
  $('env-dayMinutes').disabled=!s.cycle;
 };
 /** Stores settings in the document (one undo step) and shows them. */
 const commit=s=>{
  const diff=environmentDiff(s);
  editor.mutate(()=>{
   const v=root.userData.worldVariant??(root.userData.worldVariant={});
   if(Object.keys(diff).length)v.environment=diff;else delete v.environment;
  });
  shown=JSON.stringify(read());fill(read());apply(null);
 };
 const status=()=>{
  const st=now();if(!st)return;
  const s=read(),where=held?`Previewing ${LABELS[held]}`:s.cycle?`${LABELS[st.name]??st.name} · ${st.direction>0?'towards sunset':st.direction<0?'back towards sunrise':'held'}`:`Fixed at ${LABELS[s.start]}`;
  $('env-status').textContent=s.cycle&&!held?`${where} · a round trip takes ${s.dayMinutes*2} min`:where;
 };
 details.addEventListener('input',e=>{const key=e.target.dataset?.key;if(!key)return;label(key,+e.target.value);apply(fromForm());});
 details.addEventListener('change',e=>{if(e.target.closest?.('.env-preview'))return;if(e.target.matches('input,select'))commit(fromForm());});
 details.querySelector('.env-preview').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;held=b.dataset.at||null;preview(held);status();});
 $('env-defaults').onclick=()=>commit({...ENVIRONMENT_DEFAULTS});
 /** Picks up the document's settings when something else changed them (undo, redo, a reload of the draft). */
 const refresh=()=>{const s=read(),key=JSON.stringify(s);if(key!==shown){shown=key;fill(s);apply(null);}status();};
 shown=JSON.stringify(read());fill(read());status();
 const timer=setInterval(refresh,500);
 return {
  element:details,refresh,
  // The inspector is the 3D view's (the 2D map editor has its own): asked for from the admin, the studio goes to 3D EDIT and shows it.
  open(){if(doc.body.classList.contains('map-editing'))doc.querySelector('#edit')?.click();doc.body.classList.add('show-inspector');details.open=true;details.scrollIntoView({block:'nearest'});details.querySelector('summary')?.focus();},
  dispose(){clearInterval(timer);details.remove();},
 };
}
