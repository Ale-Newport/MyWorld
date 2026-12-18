/* THE PROJECTS BOARD'S DIRECTORY — every project of the portfolio, from the Projects board's focus bar (focus-ui.js).

   The board shows the projects the island was built around. The directory lists all of them: the site's own and those the daily
   GitHub synchronisation adds, from GET /api/world/projects (src/app/api/world/projects/route.ts), fetched the first time the
   directory is opened and never before. A project that already has its place on the island (the board's own list, matched by id
   or slug) is marked as such. Every entry links to its page, /projects/<slug>. When the route cannot be reached or answers with
   something it should not, the directory is the board's own list: never empty, never an error in the world.

   The route's answer is read as data: only strings and numbers of the expected shape are kept, a link is only ever a
   /projects/<slug> path of this site, and nothing in it is rendered as markup (focus-ui.js writes text). */

export const DIRECTORY_URL='/api/world/projects';
const SLUG=/^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/;
const text=(v,max=240)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';

/** One of the route's projects as an entry, or null when it is not one. */
function entryOf(p,island){
 if(!p||typeof p!=='object')return null;
 const slug=text(p.slug,120).toLowerCase(),title=text(p.title,120);
 if(!SLUG.test(slug)||!title)return null;
 const id=text(p.id,120)||slug,year=typeof p.year==='number'||typeof p.year==='string'?text(String(p.year),12):'';
 return {id,slug,title,summary:text(p.summary),group:text(p.groupLabel,80)||text(p.group,80),year,language:text(p.language,40)||null,href:`/projects/${slug}`,source:p.source==='github'?'github':'portfolio',featured:p.featured===true,onIsland:island.has(id)||island.has(slug)};
}
/** The board's own list as entries (the fallback). `local`: [{id, slug?, title, year?, category?}]. */
export function localEntries(local){
 const out=[],seen=new Set();
 for(const p of local??[]){const slug=text(p.slug??p.id,120).toLowerCase(),title=text(p.title,120);if(!SLUG.test(slug)||!title||seen.has(slug))continue;seen.add(slug);out.push({id:text(p.id,120)||slug,slug,title,summary:text(p.summary??p.description),group:text(p.category,80),year:text(String(p.year??''),12),language:null,href:`/projects/${slug}`,source:'portfolio',featured:false,onIsland:true});}
 return out;
}
/** Every project for the directory: {from: 'site' | 'world', entries}. `local`: the board's projects; `fetchImpl`: fetch (a stand-in in tests). */
export async function loadDirectory({local=[],fetchImpl=globalThis.fetch,url=DIRECTORY_URL,timeoutMs=8000}={}){
 const island=new Set();for(const p of local??[]){if(p?.id)island.add(String(p.id));if(p?.slug)island.add(String(p.slug));}
 const fallback=()=>({from:'world',entries:localEntries(local)});
 if(typeof fetchImpl!=='function')return fallback();
 const abort=typeof AbortController==='function'?new AbortController():null,timer=abort?setTimeout(()=>abort.abort(),timeoutMs):0;
 try{
  const res=await fetchImpl(url,{headers:{accept:'application/json'},credentials:'same-origin',signal:abort?.signal});
  if(!res?.ok)return fallback();
  const body=await res.json(),list=Array.isArray(body?.projects)?body.projects:null;if(!list)return fallback();
  const entries=[],seen=new Set();
  for(const p of list.slice(0,500)){const e=entryOf(p,island);if(e&&!seen.has(e.slug)){seen.add(e.slug);entries.push(e);}}
  return entries.length||body.curated===true?{from:'site',entries}:fallback();
 }catch{return fallback();}
 finally{clearTimeout(timer);}
}
