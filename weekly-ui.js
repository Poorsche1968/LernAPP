'use strict';
const A=LernzeitAgenda;
const safe=escapeHTML;
const weekDialog=$('week-dialog');
const ankiDialog=$('anki-week-dialog');
let reportContext=null,weekBuild=0;
const statuses={neu:'Neu',identisch:'Identisch',geändert:'Geändert',unklar:'Unklar'};
const option=(v,label)=>`<option value="${safe(v)}">${safe(label)}</option>`;
const folderOptions=(exclude)=>state.workshops.filter(w=>w.id!==exclude).map(w=>option(w.id,w.title+(w.meta.archived?' (Archiv)':''))).join('');
const check=(label,id,value)=>`<label class="weekly-check"><input type="checkbox" id="${id}" ${value?'checked':''}>${label}</label>`;
const buttons=(body)=>`<div class="timer-actions">${body}</div>`;
const button=(id,label,primary=false)=>`<button id="${id}" class="${primary?'primary':'secondary'}" type="button">${label}</button>`;
const mapFields=()=>({subject:$('week-subject').value,folder:$('week-folder').value,week:$('week-number').value,source:$('week-origin').value});
function downloadRecovery(){
 const raw=storageBlocked?lastRaw:migrationRecovery||state.recovery;
 if(!raw)return;
 if(storageBlocked){saveText(raw,'lernzeit-original.json');return;}
 try{showBackup(raw);}catch{saveText(raw,'lernzeit-original.json');}
}
function showBackup(raw){
 const data=JSON.parse(raw);
 if(data.active){data.active.segments=C.segments(data.active);data.active.start=null;}
 download({app:'lernzeit',version:1,exportedAt:new Date().toISOString(),data},'lernzeit-wiederherstellung.json');
}
function refreshWeekControls(){
 if(storageBlocked)$('offline-state').textContent='Schreibschutz · Original sichern';
 $('week-undo').hidden=!state.importUndo;
 $('week-recovery').hidden=!(storageBlocked&&lastRaw||migrationRecovery||state.recovery);
 if(!$('kalender').hidden)renderAgenda();
}
function resetWorkshopAfterWrite(id){
 const found=state.workshops.find(w=>w.id===id);
 if(!found){workshop=null;$('workshop-view').hidden=true;return;}
 workshop=found;
 if(!$('workshop-view').hidden)renderWorkshop();
}
function showFolder(id){
 location.hash='lernen';navigate();renderWorkshops();
 const link=[...$('workshop-library').querySelectorAll('[data-open-workshop]')].find(b=>b.dataset.openWorkshop===id);
 if(link)link.click();
}
function openWeekImport(targetId){
 if(storageBlocked)return toast('Bitte zuerst die Originaldaten sichern.');
 if(!state.workshops.length)return toast('Importiere zuerst die Basis als Lernwerkstatt.');
 reportContext=null;
 weekDialog.innerHTML=`<h2>Lernstoff ergänzen</h2><label>Zielmappe<select id="week-target">${folderOptions()}</select></label><div class="weekly-grid"><label>Fach<input id="week-subject" maxlength="120"></label><label>Mappenkennung<input id="week-folder" maxlength="120"></label><label>Unterrichtswoche<input id="week-number" maxlength="40" placeholder="z. B. 2026-W52"></label><label>Quelle<input id="week-origin" maxlength="200"></label></div><label>Separat importierte Werkstatt<select id="week-source"><option value="">JSON-Datei verwenden</option></select></label><label id="week-file-label">JSON-Lernmaterial<input type="file" id="week-file" accept=".json,application/json"></label>${check('Quellwerkstatt anschließend archivieren','week-archive',false)}${buttons(button('week-prepare','Import prüfen',true)+button('week-meta-save','Mappendaten speichern')+button('week-close','Schließen'))}<p role="alert" id="week-message"></p><div id="week-report"></div>`;
 if(targetId)$('week-target').value=targetId;
 const invalidate=()=>{weekBuild++;reportContext=null;$('week-report').replaceChildren();$('week-message').textContent='';};
 const toggleSource=()=>{
  const existing=!!$('week-source').value;
  $('week-file-label').hidden=existing;
  $('week-archive').closest('label').hidden=!existing;
  const target=state.workshops.find(w=>w.id===$('week-target').value);
  $('week-origin').value=(existing?state.workshops.find(w=>w.id===$('week-source').value).title:$('week-file').files[0]?.name||target.meta.source).slice(0,200);
 };
 const selectTarget=()=>{
  invalidate();
  const w=state.workshops.find(w=>w.id===$('week-target').value);
  $('week-subject').value=w.meta.subject;
  $('week-folder').value=w.meta.folder;
  $('week-number').value=w.meta.week;
  $('week-source').innerHTML=option('','JSON-Datei verwenden')+folderOptions(w.id);
  toggleSource();
 };
 $('week-target').onchange=selectTarget;
 $('week-source').onchange=()=>{invalidate();toggleSource();};
 $('week-file').onchange=()=>{invalidate();toggleSource();};
 $('week-close').onclick=()=>weekDialog.close();
 $('week-meta-save').onclick=()=>{
  try{
   const next=structuredClone(state);
   const w=next.workshops.find(w=>w.id===$('week-target').value);
   Object.assign(w.meta,mapFields());
   for(const module of w.modules){if(!module.week)module.week=w.meta.week;}
   writeState(next,{validate:true});
   resetWorkshopAfterWrite(workshop?.id);
   if(workshop)renderWorkshop();
   invalidate();
   $('week-message').textContent='Mappendaten gespeichert.';
  }catch(err){$('week-message').textContent=err.message;}
 };
 $('week-prepare').onclick=prepareWeekImport;
 selectTarget();
 weekDialog.showModal();
}
function displayVersions(row){
 if(row.status==='neu'||row.status==='identisch')return '';
 const alternatives=row.choices??[row.old];
 return `<details class="weekly-versions"><summary>Fassungen ansehen</summary><div class="weekly-grid">${alternatives.map(old=>`<div><strong>Bisher – ${safe(old.data[0])}</strong><pre>${safe(JSON.stringify(old.data,null,2))}</pre></div>`).join('')}<div><strong>Neu</strong><pre>${safe(JSON.stringify(row.incoming.data,null,2))}</pre></div></div></details>`;
}
function decision(row,id,module=false){
 if(row.status==='neu'||row.status==='identisch')return '';
 const candidates=row.status==='unklar'&&!module?row.choices.map(o=>option('replace:'+o.id,'Ersetzen – '+o.data.join(' · ').slice(0,100))).join(''):'';
 return `<label>Entscheidung für ${safe(row.incoming.data[0].slice(0,100))}<select id="${id}">${option('','Bitte entscheiden')}${option('keep','Bisher behalten')}${row.status==='geändert'?option('replace','Ersetzen'):candidates}${option('both','Beide behalten')}${module?option('skip','Dieses Modul überspringen'):''}</select></label>`;
}
async function prepareWeekImport(){
 const generation=++weekBuild;
 reportContext=null;
 $('week-report').replaceChildren();
 $('week-message').textContent='';
 try{
  const target=state.workshops.find(w=>w.id===$('week-target').value);
  const targetSnapshot=JSON.stringify(target);
  const sourceId=$('week-source').value;
  const file=$('week-file').files[0];
  if(!sourceId&&!file)throw Error('Wähle eine JSON-Datei oder eine separat importierte Werkstatt.');
  if(file?.size>5*1024*1024&&!sourceId)throw Error('Die JSON-Datei darf höchstens 5 MB groß sein.');
  const source=sourceId?state.workshops.find(w=>w.id===sourceId):WeekImport.read(JSON.parse(await file.text()));
  if(generation!==weekBuild||!weekDialog.open)return;
  const report=WeekImport.inspect(target,source);
  const status=m=>m.status!=='identisch'?m.status:m.rows.some(r=>r.status==='unklar')?'unklar':m.rows.some(r=>r.status!=='identisch')?'geändert':'identisch';
  reportContext={targetId:target.id,targetSnapshot,sourceId,sourceSnapshot:sourceId?JSON.stringify(source):null,report};
  $('week-report').innerHTML=`<h3>Importvorschau</h3><p>Die Auswahl wird erst beim Speichern übernommen. Lernstände der Quelle bleiben separat.</p>${report.map((m,i)=>`<details class="weekly-module"><summary>${statuses[status(m)]} · ${safe(m.incoming.data[0])} (${m.rows.length} Einträge)</summary>${check('Modul übernehmen','week-module-'+i,true)}${displayVersions(m)}${decision(m,'week-choice-'+i,true)}<ol>${m.rows.map((r,j)=>`<li><strong>${statuses[r.status]} · ${r.label}</strong><p>${safe(r.incoming.data[0])}</p>${displayVersions(r)}${decision(r,'week-choice-'+i+'-'+j)}</li>`).join('')}</ol></details>`).join('')}${buttons(button('week-commit','Auswahl speichern',true))}`;
  $('week-commit').onclick=commitWeekImport;
 }catch(err){if(generation===weekBuild)$('week-message').textContent=err.message;}
}
function commitWeekImport(){
 try{
  const {targetId,targetSnapshot,sourceId,sourceSnapshot,report}=reportContext;
  const current=state.workshops.find(w=>w.id===targetId);
  if(JSON.stringify(current)!==targetSnapshot||sourceId&&JSON.stringify(state.workshops.find(w=>w.id===sourceId))!==sourceSnapshot)throw Error('Ziel oder Quelle wurde geändert. Prüfe den Import erneut.');
  const select=(i,j)=>{
   if(j===undefined){
    if(!$('week-module-'+i).checked)return 'skip';
    const value=$('week-choice-'+i)?.value;
    if($('week-choice-'+i)&&!value)throw Error('Bitte die Entscheidung für „'+report[i].incoming.data[0]+'“ wählen.');
    if(report[i].status==='unklar'&&value==='keep')return 'skip';
    return value;
   }
   const moduleDecision=$('week-choice-'+i)?.value;
   if(moduleDecision==='both'||report[i].status==='neu')return;
   const control=$('week-choice-'+i+'-'+j);
   if(control&&!control.value)throw Error('Bitte jeden Konflikt in „'+report[i].incoming.data[0]+'“ entscheiden.');
   return control?.value;
  };
  if(report.every((_,i)=>select(i)==='skip'))throw Error('Bitte mindestens ein Modul auswählen.');
  const meta=mapFields();
  const {workshop:merged,added}=WeekImport.apply(current,report,select,meta);
  if(merged.progress.active&&!merged.progress.active.finished&&merged.progress.active.ids.some(id=>merged.progress.review.includes(id)&&!current.progress.review.includes(id)))throw Error('Eine Änderung betrifft den laufenden Test. Schließe ihn ab oder behalte die bisherige Fassung.');
  const archive=sourceId&&$('week-archive').checked;
  if(JSON.stringify(merged)===targetSnapshot&&!archive){
   weekDialog.close();return toast('Keine Änderungen vorhanden.');
  }
  const workshops=state.workshops.map(w=>w.id===targetId?merged:archive&&w.id===sourceId?{...w,meta:{...w.meta,archived:true}}:w);
  writeState({...state,workshops,importUndo:{before:backupSnapshot(state),changed:false}},{undo:true,validate:true});
  weekDialog.close();showFolder(targetId);refreshWeekControls();
  toast(added+' neue Inhalte übernommen.');
 }catch(err){$('week-message').textContent=err.message;$('week-message').scrollIntoView({block:'nearest'});}
}
$('week-import-open').onclick=()=>openWeekImport(workshop?.id);
$('week-recovery').onclick=downloadRecovery;
$('week-undo').onclick=()=>{
 const undo=state.importUndo;
 if(!undo)return;
 const message=undo.changed?'Seit dem Import wurden Daten geändert. Beim Rückgängigmachen wird der aktuelle Stand als zusätzliche Wiederherstellungssicherung gespeichert. Fortfahren?':'Letzten Import rückgängig machen?';
 if(!confirm(message))return;
 try{
  const original=loadState(undo.before);
  original.active=state.active;
  if(state.agenda&&!original.agenda)original.agenda={...newAgenda(),sourceId:state.agenda.sourceId};
  writeState({...original,recovery:undo.changed?backupSnapshot(state):state.recovery},{validate:true});
  workshop=null;$('workshop-view').hidden=true;
  selectedDeck=null;$('study').hidden=true;$('goal').value=state.goal;theme();syncTimer();renderWorkshops();renderDecks();renderStats();renderProgress();renderCalendar();refreshWeekControls();
  toast('Der Stand vor dem Import ist wiederhergestellt.');
 }catch(err){toast(err.message);}
};
function wireWeeklyWorkshop(){
 $('week-open-here').onclick=()=>openWeekImport(workshop.id);
 $('week-material').onclick=()=>download(WeekImport.material(workshop),'lernwerkstatt-lernstoff.json');
 $('anki-week-open').onclick=openAnkiWeek;
 const weeks=[...new Set([...Object.values(workshop.fresh),...workshop.modules.map(m=>m.week),...workshop.exercises.map(e=>e.week)].filter(Boolean))].sort();
 const tools=$('week-learning-tools');
 tools.innerHTML=`<div class="timer-actions">${button('week-new','Nur Neues üben')}${button('week-mixed','10 Minuten gemischt')}<span id="mixed-clock"></span><label>Thema<select id="week-theme"></select></label><label>Unterrichtswoche<select id="week-filter">${option('','Alle Wochen')}${option('new','Neu ergänzte Inhalte')}${weeks.map(w=>option(w,w)).join('')}</select></label></div>${workshop.progress.review.length?`<details class="weekly-review"><summary>${workshop.progress.review.length} geänderte Inhalte prüfen</summary><ul>${reviewRows(workshop)}</ul>${button('week-reviewed','Als geprüft markieren')}</details>`:''}`;
 $('week-filter').value=learnWeek;
 $('week-theme').innerHTML=option('','Alle Themen')+workshop.modules.map(m=>option(m.id,m.title)).join('');
 $('week-theme').value=learnTheme;
 function changeFilter(){
  learnWeek=$('week-filter').value;
  learnTheme=$('week-theme').value;
  cardFilter='all';practiceFilter='all';practiceIndex=0;
  workshopCard=0;cardFlipped=false;
  if(workshopPage==='module')workshopPage='modules';
  renderWorkshop();
 }
 $('week-filter').onchange=changeFilter;
 $('week-theme').onchange=changeFilter;
 $('week-new').onclick=()=>{
  resetWorkshopFilters();learnWeek='new';workshopPage='modules';
  const hasModule=workshop.modules.some(m=>workshop.latest.includes(m.id)||m.sectionsIds.some(id=>workshop.latest.includes(id)));
  practiceIndex=0;workshopCard=0;cardFlipped=false;
  if(!hasModule&&W.items(workshop).some(q=>q.type==='number'&&byWeek(q.id,q.m))){workshopPage='practice';practiceFilter='all';}
  if(!hasModule&&W.cards(workshop).some(c=>byWeek(c.id,c.m))&&!workshop.meta.hideCards){workshopPage='cards';cardFilter='all';}
  if(workshopPage==='modules'&&!hasModule&&W.items(workshop).some(q=>byWeek(q.id,q.m)))return startWorkshopTest('mixed');
  if(!hasModule&&workshopPage==='modules')toast('Keine passenden neuen Inhalte in dieser Ansicht.');
  renderWorkshop();
 };
 $('week-mixed').onclick=()=>{
  startWorkshopTest('mixed');
 };
 if(workshopPage==='test'&&workshop.progress.active?.deadline&&!workshop.progress.active.finished)setMixedDeadline();
 if($('week-reviewed'))$('week-reviewed').onclick=()=>{workshop.progress.review=[];persistWorkshop();renderWorkshop();};
}
function reviewRows(w){
 const labels=new Map([...W.cards(w),...W.items(w)].map(item=>[item.id,item.q]));
 for(const m of w.modules){labels.set(m.id,m.title);m.sectionsIds.forEach((id,i)=>labels.set(id,m.sections[i][0]));}
 return w.progress.review.map(id=>'<li>'+safe(labels.get(id)||'Lerninhalt')+'</li>').join('');
}
let mixedDeadline=0,mixedInterval;
function setMixedDeadline(){
 clearInterval(mixedInterval);mixedDeadline=workshop.progress.active.deadline;
 const update=()=>{
  if(!workshop||workshop.progress.active?.label!=='10 Minuten gemischt'||workshop.progress.active.finished){clearInterval(mixedInterval);return;}
  const remaining=Math.max(0,Math.ceil((mixedDeadline-Date.now())/1000));
  const status=$('mixed-clock');
  if(status)status.textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0')+' Min. verbleibend';
  if(!remaining){clearInterval(mixedInterval);if(status)status.textContent='10 Minuten sind um.';}
 };
 update();if(mixedDeadline>Date.now())mixedInterval=setInterval(update,250);
}
function saveText(text,name){
 const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
 const a=document.createElement('a');
 a.href=url;a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function openAnkiWeek(){
 const id=workshop.id;
 const tag=s=>s.trim().replace(/[^\p{L}\p{N}:_.-]+/gu,'_');
 let pending=null;
 ankiDialog.innerHTML=`<h2>Anki-Wochenupdate</h2><label>Umfang<select id="anki-scope">${option('delta','Neu und geändert seit bestätigtem Export')}${option('all','Alle Karten dieser Mappe')}</select></label>${check('Interne Karteikarten in dieser Mappe ausblenden','anki-hide',workshop.meta.hideCards)}<details><summary>Anki einmalig einrichten</summary><ol><li>Eigenen Notiztyp anlegen. Felder in dieser Reihenfolge: ID, Frage, Antwort.</li><li>Vorderseite <code>{{Frage}}</code>. Rückseite <code>{{FrontSide}}&lt;hr id="answer"&gt;{{Antwort}}</code>.</li><li>In Anki importieren. Diesen Notiztyp wählen, Spalten prüfen und vorhandene Notizen desselben Typs nach ID aktualisieren. Danach bei Bedarf mit AnkiWeb synchronisieren.</li></ol><p>Alte Notizen ohne ID können als Dubletten erscheinen. Prüfe den ersten Import in einem Testprofil. Bestehende Anki-Notizen werden nicht automatisch umgestellt.</p></details>${buttons(button('anki-week-download','UTF-8-Text herunterladen',true)+button('anki-week-simple','Einfacher Anki-Export')+button('anki-week-confirm','Import in Anki bestätigen')+button('anki-week-close','Schließen'))}<p role="status" id="anki-week-status"></p>`;
 const mark=$('anki-week-confirm');
 mark.disabled=true;
 $('anki-week-close').onclick=()=>ankiDialog.close();
 $('anki-scope').onchange=()=>{pending=null;mark.disabled=true;};
 $('anki-hide').onchange=e=>{
  try{
   const next=structuredClone(state);
   next.workshops.find(w=>w.id===id).meta.hideCards=e.target.checked;
   writeState(next,{validate:true});
   resetWorkshopAfterWrite(id);
   if(workshop.meta.hideCards&&workshopPage==='cards')workshopPage='overview';
   renderWorkshop();
  }catch(err){e.target.checked=workshop.meta.hideCards;$('anki-week-status').textContent=err.message;}
 };
 $('anki-week-simple').onclick=()=>CardSRS.download(W.cards(workshop).map(c=>({q:c.q,a:c.a,deck:workshop.title+'::'+workshop.modules[c.m].title})),workshop.title);
 $('anki-week-download').onclick=async()=>{
  pending=null;mark.disabled=true;
  const trigger=$('anki-week-download');
  trigger.disabled=true;
  try{
   const w=state.workshops.find(w=>w.id===id);
   if(!w)throw Error('Die Mappe wurde entfernt.');
   const deck=['Berufsschule',w.meta.subject,w.meta.folder||w.title].filter(Boolean).map(s=>s.replace(/[\r\n\t]/g,' ')).join('::');
   const all=$('anki-scope').value==='all';
   $('anki-scope').disabled=true;
   const records=await Promise.all(W.cards(w).map(async c=>{
    const m=w.modules[c.m];
    const week=w.fresh[c.id]||m.week;
    const row={id:w.id+'_'+c.id,q:c.q,a:c.a,deck,tags:['Thema::'+tag(m.tag),week?'Woche::'+tag(week):''].filter(Boolean).join(' ')};
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(row)));
    return {row,key:c.id,hash:Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')};
   }));
   if(!ankiDialog.open||$('anki-week-download')!==trigger)return;
   pending=records.filter(r=>all||w.anki[r.key]!==r.hash);
   if(!pending.length){pending=null;$('anki-week-status').textContent='Keine neuen oder geänderten Karten.';return;}
   saveText(CardSRS.weekly(pending.map(r=>r.row)),'anki-wochenupdate.txt');
   mark.disabled=false;
   $('anki-week-status').textContent=pending.length+' Karten exportiert. Bestätige erst nach der Übernahme in Anki.';
  }catch(err){$('anki-week-status').textContent=err.message;}
  finally{trigger.disabled=false;if($('anki-scope'))$('anki-scope').disabled=false;}
 };
 mark.onclick=()=>{
  if(!pending||!ankiDialog.open)return;
  try{
   const next=structuredClone(state);
   const target=next.workshops.find(w=>w.id===id);
   for(const {key,hash} of pending)target.anki[key]=hash;
   writeState(next,{validate:true});resetWorkshopAfterWrite(id);
   pending=null;mark.disabled=true;$('anki-week-status').textContent='Übernahme bestätigt.';
  }catch(err){$('anki-week-status').textContent=err.message;}
 };
 ankiDialog.showModal();
}
const newAgenda=()=>({sourceId:W.uid(),tasks:[],settings:{}});
function linkExam(next,w,exam,existingId){
 if(exam&&!W.date(exam))throw Error('Bitte ein gültiges Klausurdatum eingeben.');
 next.agenda??=newAgenda();
 const old=next.exams.find(e=>e.id===w.meta.examId);
 if(!exam&&old&&!w.meta.externalExam&&(old.place||old.notes||old.time||old.done||old.date!==old.endDate))w.meta.externalExam=true;
 const selected=exam&&existingId&&next.exams.find(e=>e.id===existingId);
 if(exam&&existingId&&!selected)throw Error('Kalendertermin wurde inzwischen entfernt.');
 if(selected&&next.workshops.some(other=>other.id!==w.id&&other.meta.examId===selected.id))throw Error('Dieser Termin gehört bereits zu einer anderen Mappe.');
 if(old&&!exam&&!w.meta.externalExam)next.exams=next.exams.filter(e=>e.id!==old.id);
 if(selected&&selected.id!==old?.id)w.meta.externalExam=true;
 if(!exam)w.meta.externalExam=false;
 if(exam){
  const event=selected||old||{id:C.uid(),calendarUid:C.uid()+'@lernzeit.local',title:('Klausur · '+w.title).slice(0,120),color:'#95d1ad',place:'',notes:'',time:'',endTime:'',done:false};
  const span=event.date&&event.endDate?W.gap(event.date,event.endDate):0;
  if(event.date!==exam){event.date=exam;event.endDate=A.addDays(exam,span);event.done=false;}
  if(!old&&!selected)next.exams.push(event);
  w.meta.examId=event.id;
 }else w.meta.examId=null;
 w.progress.exam=exam;
}
function saveWorkshopExam(id,exam,start,existingId){
 const next=structuredClone(state);
 const w=next.workshops.find(w=>w.id===id);
 next.agenda??=newAgenda();
 next.agenda.settings[id]??={count:3,days:[0,1,2,3,4],budget:10};
 if(start)w.progress.start=start;
 linkExam(next,w,exam,existingId);
 replanFolder(next,w);
 writeState(next,{validate:true});resetWorkshopAfterWrite(workshop?.id);
 renderCalendar();
}
function syncLinkedExam(next,event,id){
 const folder=next.workshops.find(w=>w.meta.examId===id);
 if(!folder||!id)return;
 folder.progress.exam=event?.date||'';
 folder.meta.examId=event?.id||null;
 if(!event)folder.meta.externalExam=false;
 replanFolder(next,folder);
}
function replanFolder(next,folder){
 const s=next.agenda?.settings[folder.id];
 if(s)s.plannedOn=W.today();
 if(s)next.agenda.tasks=A.schedule({tasks:next.agenda.tasks,folder,days:s.days,budget:s.budget,settings:next.agenda.settings,candidates:A.priorities(folder,s.count)});
}
let agendaScope='seven',agendaFolder='';
function rollAgenda(){
 if(!state.agenda||storageBlocked)return;
 const today=W.today();
 const next=structuredClone(state);
 let changed=false;
 for(const folder of next.workshops){
  const cfg=next.agenda.settings[folder.id];
  if(!cfg||folder.meta.archived||cfg.plannedOn===today)continue;
  replanFolder(next,folder);
  changed=true;
 }
 if(changed){
  try{writeState(next,{validate:true});resetWorkshopAfterWrite(workshop?.id);}
  catch(err){toast(err.message);}
 }
}
function renderAgenda(){
 if(!$('kalender').hidden)rollAgenda();
 const panel=$('agenda-panel');
 const available=state.workshops.filter(w=>!w.meta.archived);
 if(!available.length){
  panel.innerHTML='<h3>Tagesplan</h3><p>Importiere eine Werkstatt, um Lerneinheiten zu planen.</p>';return;
 }
 const current=available.find(w=>w.id===agendaFolder)||available[0];
 agendaFolder=current.id;
 const dates=['Mo','Di','Mi','Do','Fr','Sa','So'];
 const cfg=state.agenda?.settings[current.id]??{count:3,budget:10,days:[0,1,2,3,4]};
 const today=W.today();
 const end=agendaScope==='today'?today:agendaScope==='seven'?A.addDays(today,6):C.dayKey(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,0,12));
 const start=agendaScope==='month'?C.dayKey(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth(),1,12)):today;
 const tasks=(state.agenda?.tasks||[]).filter(t=>t.folderId===current.id);
 const deferred=tasks.filter(t=>!t.done&&(!t.date||t.date<today)).reduce((n,t)=>n+t.minutes,0);
 const listed=tasks.filter(t=>!t.date||t.date>=start&&t.date<=end||!t.done&&t.date<today).sort((a,b)=>(a.date??'9999').localeCompare(b.date??'9999'));
 panel.innerHTML=`<div class="card-heading"><h3>Tagesplan</h3>${button('agenda-open','Zur Mappe ↗')}</div><div class="timer-actions" aria-label="Zeitraum">${[['today','Heute'],['seven','Nächste 7 Tage'],['month','Monat']].map(([value,label])=>`<button data-agenda-scope="${value}" class="secondary" aria-pressed="${value===agendaScope}">${label}</button>`).join('')}</div><form id="agenda-form"><div class="weekly-grid"><label>Mappe<select id="agenda-folder">${available.map(w=>option(w.id,w.title)).join('')}</select></label><label>Kalendertermin verknüpfen<select id="agenda-link"></select></label><label>Klausurdatum (optional)<input id="agenda-exam" type="date" value="${current.progress.exam}"></label><label>Einheiten zu 10 Min.<input id="agenda-count" type="number" min="1" max="200" value="${cfg.count}" required></label><label>Minuten pro freiem Tag<input id="agenda-budget" type="number" min="10" max="240" value="${cfg.budget}" required></label></div><fieldset><legend>Verfügbare Tage</legend><div class="agenda-weekdays">${dates.map((d,i)=>check(d,'agenda-day-'+i,cfg.days.includes(i))).join('')}</div></fieldset><div class="timer-actions"><button class="primary">Plan speichern</button>${button('agenda-export','Für Franky OS exportieren')}</div><p id="agenda-message" role="alert"></p></form><p><strong>${deferred} Min. offen</strong></p><div class="agenda-tasks">${listed.map(t=>`<article><div><strong>${safe(t.title)}</strong><p>${t.date||'Ohne freien Termin'} · ${t.minutes} Min.${t.date&&t.date<today&&!t.done?' · verpasst':''}</p></div><div class="timer-actions"><button class="secondary" data-agenda-done="${safe(t.id)}" ${t.date?'':'disabled'}>${t.done?'Wieder offen':'Erledigt'}</button><button class="secondary" data-agenda-fixed="${safe(t.id)}" ${t.date&&!t.done?'':'disabled'}>${t.fixed?'Fixierung lösen':'Fixieren'}</button></div></article>`).join('')||'<p class="empty">Keine Einheiten in diesem Zeitraum.</p>'}</div>`;
 const link=$('agenda-link');
 const availableExams=state.exams.filter(e=>!e.done&&!state.workshops.some(w=>w.id!==current.id&&w.meta.examId===e.id));
 link.innerHTML=option('',current.meta.examId?'Bestehende Verknüpfung':'Neuer Termin')+availableExams.map(e=>option(e.id,e.title+' · '+e.date)).join('');
 link.onchange=()=>{$('agenda-exam').value=availableExams.find(e=>e.id===link.value)?.date??current.progress.exam;};
 $('agenda-folder').value=current.id;
 $('agenda-folder').onchange=e=>{agendaFolder=e.target.value;renderAgenda();};
 $('agenda-open').onclick=()=>showFolder(current.id);
 panel.querySelectorAll('[data-agenda-scope]').forEach(b=>b.onclick=()=>{agendaScope=b.dataset.agendaScope;renderAgenda();});
 $('agenda-export').onclick=()=>{
  try{
   if(!state.agenda)writeState({...state,agenda:newAgenda()},{validate:true});
   download(A.agenda(state.workshops,state.agenda),'lernzeit-agenda-v1.json');
  }catch(err){toast(err.message);}
 };
 $('agenda-form').onsubmit=e=>{
  e.preventDefault();
  try{
   const next=structuredClone(state),w=next.workshops.find(w=>w.id===current.id);
   next.agenda??=newAgenda();
   const days=dates.flatMap((_,i)=>$('agenda-day-'+i).checked?[i]:[]);
   next.agenda.settings[w.id]={days,budget:Number($('agenda-budget').value),count:Number($('agenda-count').value)};
   linkExam(next,w,$('agenda-exam').value,link.value);
   replanFolder(next,w);
   writeState(next,{validate:true});resetWorkshopAfterWrite(workshop?.id);renderCalendar();
   toast('Tagesplan gespeichert.');
  }catch(err){$('agenda-message').textContent=err.message;}
 };
 panel.querySelectorAll('[data-agenda-done],[data-agenda-fixed]').forEach(b=>b.onclick=()=>{
  try{
   const next=structuredClone(state);
   const task=next.agenda.tasks.find(t=>t.id===(b.dataset.agendaDone||b.dataset.agendaFixed));
   const field=b.dataset.agendaDone?'done':'fixed';
   task[field]=!task[field];
   writeState(next,{validate:true});resetWorkshopAfterWrite(workshop?.id);renderAgenda();
  }catch(err){toast(err.message);}
 });
}
addEventListener('lernzeit-data-changed',()=>{
 $('week-undo').hidden=!state.importUndo;
 $('week-recovery').hidden=!(migrationRecovery||state.recovery);
});
addEventListener('hashchange',()=>{if(location.hash==='#kalender')renderAgenda();});
addEventListener('storage',e=>{if(e.key!==KEY&&e.key!==null)return;if(weekDialog.open)weekDialog.close();if(ankiDialog.open)ankiDialog.close();refreshWeekControls();});
refreshWeekControls();
