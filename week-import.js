(function(root){
'use strict';
const W=root.WorkshopCore;
const groups=['sections','cards','quiz','exercises'];
const names={sections:'Lernabschnitt',cards:'Karte',quiz:'Quizfrage',exercises:'Rechenaufgabe'};
const clean=s=>s.normalize('NFC').replace(/\r\n?/g,'\n').trim();
const signature=value=>JSON.stringify(value,(_,v)=>typeof v==='string'?clean(v):v);
const headers=m=>[m.title,m.tag,m.minutes,m.intro,m.formula,m.source];
const math=e=>[e.q,e.a,e.unit,e.steps,e.tol];
const position=(values,id)=>values.findIndex(v=>v.id===id);
const copy=structuredClone;
function material(w){
 const {id,title,modules,exercises,meta,fresh}=w;
 const {subject,folder,week,source}=meta;
 return copy({id,idVersion:1,title,modules,exercises,meta:{subject,folder,week,source},fresh});
}
function read(raw){
 if(raw?.app==='lernzeit'||raw?.data?.workshops)throw Error('Das ist eine Komplettsicherung. Stelle sie unter „Meine Daten“ wieder her.');
 return W.normalize(raw);
}
function entries(w,m,group){
 if(group==='exercises')return w.exercises.filter(e=>e.moduleId===m.id).map(e=>({id:e.id,data:math(e),value:e}));
 return m[group].map((data,i)=>({id:m[group+'Ids'][i],data,value:data}));
}
function similar(a,b){
 const normalize=value=>clean(value).toLocaleLowerCase('de-DE').replace(/\s+/gu,' ').replace(/[?!.:]+$/u,'');
 const left=normalize(a),right=normalize(b);
 if(left===right)return true;
 if(Math.min(left.length,right.length)<16)return false;
 const grams=value=>new Set(Array.from({length:value.length-2},(_,i)=>value.slice(i,i+3)));
 const l=grams(left),r=grams(right);
 let overlap=0;
 for(const gram of l)if(r.has(gram))overlap++;
 return 2*overlap/(l.size+r.size)>=0.84;
}
function compare(incoming,existing,anchor,checkSimilarity=false){
 const exact=existing.filter(e=>signature(e.data)===signature(incoming.data));
 const sameId=existing.find(e=>e.id===incoming.id);
 if(sameId&&exact.includes(sameId))return {status:'identisch',old:sameId};
 if(sameId)return {status:'geändert',old:sameId,choices:[sameId]};
 if(exact.length===1)return {status:'identisch',old:exact[0]};
 const choices=exact.length?exact:existing.filter(e=>anchor(e.data)===anchor(incoming.data));
 if(choices.length===1)return {status:'geändert',old:choices[0],choices};
 if(choices.length>1)return {status:'unklar',choices};
 if(checkSimilarity){
  const similarEntries=existing.filter(e=>similar(e.data[0],incoming.data[0]));
  if(similarEntries.length)return {status:'unklar',choices:similarEntries};
 }
 return {status:'neu'};
}
function inspect(target,source){
 if(target.id===source.id)throw Error('Die Zielmappe kann nicht ihre eigene Quelle sein.');
 const moduleEntry=m=>({id:m.id,data:headers(m),value:m});
 const old=target.modules.map(moduleEntry);
 return source.modules.map(m=>{
  const incoming=moduleEntry(m);
  const match=compare(incoming,old,data=>signature(data[0]));
  const rows=groups.flatMap(group=>{
   const existing=match.old?entries(target,match.old.value,group):[];
   return entries(source,m,group).map(entry=>({group,label:names[group],incoming:entry,...compare(entry,existing,data=>signature(data[0]),group!=='sections')}));
  });
  return {incoming,...match,rows};
 });
}
function apply(target,report,select,metadata){
 const w=copy(target);
 const used=new Set([w.id,...w.modules.flatMap(m=>[m.id,...groups.slice(0,3).flatMap(g=>m[g+'Ids'])]),...w.exercises.map(e=>e.id)]);
 const allocate=id=>{while(used.has(id))id=W.uid();used.add(id);return id;};
 const seenTargets=new Set();
 const replacedIds=new Set();
 const {week,source,...meta}=metadata;
 Object.assign(w.meta,meta);
 if(week)w.meta.week=week;
 if(source)w.meta.source=source;
 const fresh=[];
 const mark=(id,old,incoming)=>{if(signature(old)!==signature(incoming)&&!w.progress.review.includes(id))w.progress.review.push(id);};
 for(const [mi,row] of report.entries()){
  const choice=select(mi);
  if(choice==='skip')continue;
  if(row.status==='unklar'&&!choice)throw Error('Bitte unklare Module einzeln entscheiden.');
  const sourceModule=row.incoming.value;
  const duplicate=choice==='both'||row.status==='neu';
  const moduleId=duplicate?allocate(sourceModule.id):row.old?.id??choice?.slice(8);
  const indexed=w.modules.find(m=>m.id===moduleId);
  if(!duplicate&&!indexed)throw Error('Bitte ein Zielmodul auswählen.');
  if(!duplicate&&seenTargets.has(moduleId))throw Error('Mehrere Quellmodule zeigen auf dasselbe Ziel. Importiere sie einzeln oder behalte beide.');
  seenTargets.add(moduleId);
  const m=duplicate?{...copy(sourceModule),id:moduleId,sections:[],cards:[],quiz:[],sectionsIds:[],cardsIds:[],quizIds:[]}:indexed;
  if(duplicate){w.modules.push(m);fresh.push([m.id,week||m.week]);m.week=week||m.week;m.origin=source||m.origin;}
  else if(choice==='replace'||choice?.startsWith('replace:')){
   const [title,tag,minutes,intro,formula,source]=row.incoming.data;
   Object.assign(m,{title,tag,minutes,intro,formula,source});
   mark(m.id,row.old?.data,row.incoming.data);
  }
  // An ambiguous module can only be kept, skipped or added as a separate module.
  for(const [ri,entry] of row.rows.entries()){
   const decision=select(mi,ri);
   if(decision==='skip')continue;
   if(!duplicate&&entry.status==='identisch')continue;
   if(!duplicate&&entry.status==='neu'&&decision==='keep')continue;
   if(!duplicate&&['unklar','geändert'].includes(entry.status)&&!decision)throw Error('Bitte unklare Einträge einzeln entscheiden.');
   if(!duplicate&&decision==='keep')continue;
   const add=duplicate||entry.status==='neu'||decision==='both';
   const oldId=entry.old?.id??decision?.slice(8);
   const id=add?allocate(entry.incoming.id):oldId;
   if(!add&&(!id||replacedIds.has(id)))throw Error('Ein Ziel-Eintrag kann nur einmal ersetzt werden. Prüfe die Konfliktauswahl.');
   if(!add)replacedIds.add(id);
   const value=copy(entry.incoming.value);
   if(entry.group==='exercises'){
    const e={...value,id,moduleId:m.id,m:w.modules.indexOf(m),week:week||value.week,origin:source||value.origin};
    if(add)w.exercises.push(e);
    else{
     const index=position(w.exercises,id);
     if(index<0)throw Error('Rechenaufgabe konnte nicht zugeordnet werden.');
     w.exercises[index]=e;
    }
   }else{
    const index=add?m[entry.group].length:m[entry.group+'Ids'].indexOf(id);
    if(index<0)throw Error('Eintrag konnte nicht zugeordnet werden.');
    m[entry.group][index]=value;
    m[entry.group+'Ids'][index]=id;
   }
   if(add)fresh.push([id,week||value.week||sourceModule.week]);
   else mark(id,entry.old?.data,entry.incoming.data);
  }
 }
 if(fresh.length){
  w.latest=fresh.map(([id])=>id);
  for(const [id,week] of fresh)w.fresh[id]=week;
 }
 return {workshop:W.normalize(w),added:fresh.length};
}
const api={material,read,inspect,apply,signature};
root.WeekImport=api;
if(typeof module!=='undefined')module.exports=api;
})(globalThis);
