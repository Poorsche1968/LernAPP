(function(root){
'use strict';
const W=root.WorkshopCore;
const addDays=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const weekday=date=>(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
function validate(raw,workshops,exams){
 if(raw==null){if(workshops.some(w=>w.meta.examId))throw Error('Fehlender Tagesplan für verknüpfte Klausur.');return null;}
 const folderIds=new Set(workshops.map(w=>w.id));
 const taskIds=new Set();
 if(!W.validId(raw.sourceId)||!Array.isArray(raw.tasks)||raw.tasks.length>10000)throw Error('Ungültiger Tagesplan.');
 const tasks=raw.tasks.map(t=>{
  if(!W.validId(t.id)||taskIds.has(t.id)||!folderIds.has(t.folderId)||typeof t.title!=='string'||t.title.length>200||t.date!==null&&!W.date(t.date)||!Number.isInteger(t.minutes)||t.minutes<1||t.minutes>240||typeof t.done!=='boolean'||typeof t.fixed!=='boolean'||(t.done||t.fixed)&&!t.date)throw Error('Ungültige Lerneinheit.');
  taskIds.add(t.id);
  return {id:t.id,folderId:t.folderId,title:t.title,date:t.date,minutes:t.minutes,done:t.done,fixed:t.fixed};
 });
 const links=new Set();
 for(const w of workshops){
  const id=w.meta.examId;
  if(!id)continue;
  const event=exams.find(e=>e.id===id);
  if(!event||event.date!==w.progress.exam||links.has(id))throw Error('Ungültiger Klausurverweis.');
  links.add(id);
 }
 let settings={};
 if(raw.settings!=null){
  if(typeof raw.settings!=='object'||Array.isArray(raw.settings))throw Error('Ungültige Plan-Einstellungen.');
  settings=Object.fromEntries(Object.entries(raw.settings).map(([id,s])=>{
   if(!folderIds.has(id)||!Array.isArray(s.days)||s.days.some(d=>!Number.isInteger(d)||d<0||d>6)||!Number.isInteger(s.budget)||s.budget<10||s.budget>240||!Number.isInteger(s.count)||s.count<1||s.count>200)throw Error('Ungültige Plan-Einstellungen.');
   return [id,{days:[...new Set(s.days)],budget:s.budget,count:s.count,plannedOn:W.date(s.plannedOn)?s.plannedOn:null}];
  }));
 }
 return {sourceId:raw.sourceId,tasks,settings};
}
function schedule({tasks,folder,today=W.today(),days,budget,candidates,settings={}}){
 const all=tasks.map(t=>({...t}));
 const keep=all.filter(t=>t.folderId!==folder.id||t.fixed||t.done);
 const used=new Map();
 const dailyLimit=new Map();
 for(const t of keep){
  if(!t.date)continue;
  used.set(t.date,(used.get(t.date)||0)+t.minutes);
  dailyLimit.set(t.date,Math.min(dailyLimit.get(t.date)??budget,settings[t.folderId]?.budget??budget));
 }
 for(const [date,minutes] of used){
  if(date>=today&&minutes>dailyLimit.get(date)&&keep.some(t=>t.folderId===folder.id&&t.date===date)){
   throw Error('Am '+date+' sind bereits '+minutes+' Minuten erledigt oder fixiert. Bitte Budget erhöhen oder Fixierung lösen.');
  }
 }
 const exam=folder.progress.exam;
 const start=folder.progress.start>today?folder.progress.start:today;
 const end=exam||addDays(start,7);
 const dates=[];
 if(days.length)for(let d=start;d<end&&dates.length<candidates.length+used.size;d=addDays(d,1))if(days.includes(weekday(d)))dates.push(d);
 const existing=all.filter(t=>t.folderId===folder.id&&!t.fixed&&!t.done);
 const priority=new Map();
 candidates.forEach((title,i)=>{if(!priority.has(title))priority.set(title,i);});
 existing.sort((a,b)=>(priority.get(a.title)??Infinity)-(priority.get(b.title)??Infinity));
 const locks=keep.filter(t=>t.folderId===folder.id&&(t.fixed||t.done&&t.date>=today));
 const remaining=Math.max(0,candidates.length-locks.length);
 const retained=existing.slice(0,remaining).map(t=>t.title);
 const additional=candidates.slice();
 for(const title of [...retained,...locks.map(t=>t.title)]){
  const index=additional.indexOf(title);
  if(index>=0)additional.splice(index,1);
 }
 const pending=[...retained,...additional].slice(0,remaining);

 const placed=pending.map(title=>{
  const match=existing.findIndex(t=>t.title===title);
  const old=match>=0?existing.splice(match,1)[0]:null;
  const minutes=old?.minutes??10;
  const date=dates.find(d=>(used.get(d)||0)+minutes<=(dailyLimit.get(d)??budget))??null;
  if(date)used.set(date,(used.get(date)||0)+minutes);
  return {id:old?.id??W.uid(),folderId:folder.id,title,date,minutes,done:false,fixed:false};
 });
 return [...keep,...placed];
}
function priorities(w,count,now=Date.now()){
 const cards=W.cards(w);
 const items=W.items(w);
 const candidates=w.modules.map((m,i)=>{
  const failures=items.filter(q=>q.m===i&&w.progress.mistakes.includes(q.id)).length;
  const due=cards.filter(c=>c.m===i&&(w.progress.srs[c.id]
   ?w.progress.srs[c.id].due<=now
   :!w.progress.due[c.id]||w.progress.due[c.id]<=W.today(new Date(now)))).length;
  return {title:m.title,score:failures*10+due+(!w.progress.done.includes(m.id)?3:0)};
 }).sort((a,b)=>b.score-a.score);
 return Array.from({length:count},(_,i)=>candidates[i%candidates.length].title);
}
function agenda(workshops,plan,exportedAt=new Date().toISOString()){
 const folders=workshops.filter(w=>!w.meta.archived).map(w=>{
  const p=w.progress;
  const hasProgress=p.done.length||p.known.length||p.practice.length||p.tests.length||p.mistakes.length||Object.keys(p.srs).length;
  return {id:w.id,name:w.title,subject:w.meta.subject,examDate:p.exam||null,progress:hasProgress?Math.round(new Set(p.done).size/w.modules.length*100):null,url:null};
 });
 const ids=new Set(folders.map(f=>f.id));
 const tasks=plan.tasks.filter(t=>t.date&&ids.has(t.folderId)).map(({id,folderId,title,date,minutes,done})=>({id,folderId,title,date,minutes,done}));
 return {schema:'lernzeit.agenda',version:1,sourceId:plan.sourceId,exportedAt,folders,tasks};
}
const api={validate,addDays,schedule,priorities,agenda};
root.LernzeitAgenda=api;
if(typeof module!=='undefined')module.exports=api;
})(globalThis);
