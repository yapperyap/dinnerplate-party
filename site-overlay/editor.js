import{uniqueId,assertLaneSpace,freeClipStart,clone,clamp,endOf,projectDuration,activeAt,createProject,makeClip,splitClip,removeClip,opacityAt,validateProject,EditHistory,snapTime,ensureLanes,addLane,cloneLane,removeLane,ANIMATED,captureValues,sampleClip,setKeyframe,trimKeyframes,laneRank,orderedLanes,reorderLane,insertAssetAt,clipAudioGain,TRANSITIONS,TEXT_STYLE,TEXT_MOTION,TITLE_ANIMATIONS,TEXT_PRESETS,previousClip,transitionLimit,applyTransition,transitionPairs,transitionPose,titleMotion,validateEffects,selectedClips,groupClips,ungroupClips,moveClipSelection,copyClipSelection,pasteClipSelection,removeClipSelection,snapPreviewRect,parseCaptions,serializeCaptions,captionClips,analyzePCM,MASK_DEFAULT,KEY_DEFAULT,chromaPixels,validateCompositing}from'./editor-model.js?v=20261020-library';
const {GRADE_DEFAULT,parseCube,validateGrade,gradedVisual}=window.DinnerVideoGrade;
const SEQUENCE_RATES=[24,25,30,50,60];
let videoWorkspaceMode='edit';
function focusVideoInspector(){
 if(videoWorkspaceMode==='edit')return;
 const inspector=$('inspector'),groups=[...inspector.querySelectorAll(':scope > details')];
 const preferred=groups.filter(group=>{
  const label=group.querySelector('summary')?.textContent||'';
  return videoWorkspaceMode==='color'?/COLOR|GRADE/.test(label):/AUDIO|FADES/.test(label);
 });
 if(!preferred.length)return;
 preferred.sort((a,b)=>Number(b.classList.contains('video-grade-controls'))-Number(a.classList.contains('video-grade-controls')));
 for(const group of preferred.reverse()){group.open=true;inspector.prepend(group)}
}

function normalizeSequenceRate(value){return SEQUENCE_RATES.includes(Number(value))?Number(value):30;}
function validateVideoProject(input){const rate=normalizeSequenceRate(input?.sequenceFPS);const next=validateProject(input);next.sequenceFPS=rate;let lutValues=0;for(const c of next.clips){if(c.preservePitch!==undefined&&typeof c.preservePitch!=='boolean')throw Error('Invalid pitch preservation value.');if(c.grade){validateGrade(c.grade);lutValues+=c.grade.lut?.data.length||0;if(lutValues>2000000)throw Error('Color LUT data exceeds the project limit.');}}return next;}
function exportRange(){
 const duration=projectDuration(project);
 if($('exportRangeMode').value!=='range')return{start:0,end:duration,duration};
 const start=Number($('exportFrom').value),end=Number($('exportTo').value);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+.00001||end<=start)throw Error('Choose an export range inside the timeline.');
 return{start,end,duration:end-start};
}
function videoClipAudioGain(c,lane,t){return project.lanes.some(x=>x.solo)&&!lane?.solo?0:clipAudioGain(c,lane,t);}
function gainToDb(gain){return gain>0?Math.round(Math.max(-60,20*Math.log10(gain))*100)/100:-60;}
function gainFromDb(db,max){return db<=-60?0:clamp(10**(db/20),0,max);}
const laneAnalysers=new Map();
function tapLaneMeter(m,lane){
 if(!m.gain||!audioContext)return;
 const id=lane?.kind==='audio'?lane.id:null;
 if(m.laneMeterId===id)return;
 if(m.laneMeterId!==undefined&&laneAnalysers.has(m.laneMeterId))try{m.gain.disconnect(laneAnalysers.get(m.laneMeterId).node)}catch{}
 m.laneMeterId=id;
 if(id===null)return;
 if(!laneAnalysers.has(id)){const node=audioContext.createAnalyser();node.fftSize=256;laneAnalysers.set(id,{node,scratch:new Float32Array(node.fftSize)});}
 m.gain.connect(laneAnalysers.get(id).node);
}
function tapClipMeter(m,wanted){
 if(!m.gain||!audioContext)return;
 if(wanted&&!m.peakTap){const node=audioContext.createAnalyser();node.fftSize=256;m.gain.connect(node);m.peakTap={node,scratch:new Float32Array(node.fftSize)};}
 else if(!wanted&&m.peakTap){try{m.gain.disconnect(m.peakTap.node)}catch{}m.peakTap=null;}
}
function peakLevel(tap){if(!tap)return 0;tap.node.getFloatTimeDomainData(tap.scratch);let peak=0;for(const v of tap.scratch)peak=Math.max(peak,Math.abs(v));return peak;}
function paintPeak(meter,output,peak){if(!meter)return;const db=peak?Math.max(-60,20*Math.log10(peak)):-60;meter.value=60+Math.min(0,db);meter.classList.toggle('clipping',peak>=1);if(output)output.textContent=peak?db.toFixed(1)+' dBFS':'−∞ dBFS';}
function exportBitrates(){
 const videoMbps=Number($('exportVideoBitrate').value),audio=Number($('exportAudioBitrate').value);
 if(!Number.isFinite(videoMbps)||videoMbps<0||videoMbps>.0&&videoMbps<.5||videoMbps>50)throw Error('Video bitrate must be 0 (automatic) or 0.5–50 Mb/s.');
 if(![96000,128000,192000,256000,320000].includes(audio))throw Error('Choose a supported AAC bitrate.');
 return{video:Math.round(videoMbps*1000000),audio};
}
function sequenceRate(){return normalizeSequenceRate(project.sequenceFPS);}
function frameTime(seconds){return Math.round(seconds*sequenceRate())/sequenceRate();}
function frameCode(seconds){const fps=sequenceRate(),n=Math.max(0,Math.round(seconds*fps)),parts=[Math.floor(n/fps/3600),Math.floor(n/fps/60)%60,Math.floor(n/fps)%60,n%fps];return parts.map(v=>String(v).padStart(2,'0')).join(':');}
function inputSensitivity(key){const value=Number(window.KitSettings?.get()?.[key]);return Number.isFinite(value)?Math.min(3,Math.max(.25,value/100)):1}
const $=id=>document.getElementById(id),escapeHTML=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const builtInTitleFonts=['Kit Sans','Kit Serif','Kit Mono','Liberation Sans','Liberation Serif','Liberation Mono','Noto Sans'];
let editRevision=0,pendingRecovery=null,keyframePreviewEnd=null;let selectionIds=new Set(),selectionLookup=new Set(),clipClipboard=null;
let captureRange=null;let cancellationReason='Export cancelled.',project=createProject(),selected=null,time=0,playing=false,exporting=false,px=60,history=new EditHistory(),clock=0,lastTime=0,saveTimer,closed=false,db,dbReady,audioContext,monitorGain,mixDestination,masterAnalyser,peakScratch,worker,recording,exportAbort=false,exportURL;
let settings=window.KitSettings?.get()||{previewQuality:.5,previewFPS:30,autosave:true,transparentCanvas:false};let mediaView;try{mediaView=(window.KitPreferences||localStorage).getItem('localkit:libraryView')==='grid'?'grid':'list'}catch{mediaView='list'}let activeLibraryDrag=null,activeLaneDrag=null;let timelineDragging=false,scrollPaint=0,cancelTimelineDrag=null,timelinePinch=null,timelineGestureConsumed=false;let selectedLane=0,autoKey=false,importing=false,libraryAssetId=null,visualClips=[],mediaClips=[],effectLookup=new Map(),lastFrameAt=0;const persistedAssets=new Set(),persistedFonts=new Set();let clearStoredMedia=false;
const assets=new Map(),clipMedia=new Map(),fontFiles=new Map(),objectURLs=new Set(),loadedFaces=new Map();
const canvas=$('preview'),ctx=canvas.getContext('2d',{alpha:true});
function status(s,error=false){
 const output=$('status');
 if(window.KitEditorNotice)window.KitEditorNotice.report(output,s,error);
 else output.textContent=s;
 // Long-running proxy operations retain their dedicated dialog progress.
 if($('proxySettingsDialog').open||proxyBusy){
  const proxy=$('proxyStatus');proxy.textContent=s;proxy.style.color=error?'#ff8aa9':'';
 }
}const safe=fn=>async(...a)=>{try{return await fn(...a)}catch(e){console.error(e);status(e.message||String(e),true)}};const click=(id,fn)=>$(id).addEventListener('click',safe(fn));
let projectId=uniqueId(),switchingProject=false,proxyEnabled=true,proxyBusy=false;
const workspace=new Map();
function projectFiles(){return [...assets.values()].map(a=>({id:a.id,file:a.file,proxy:a.proxy,editProxy:a.editProxy}))}
function projectFonts(){return [...fontFiles].map(([id,file])=>({id,file}))}
let lastThumbnailRevision=-1,lastThumbnailProject=null;
function projectThumbnail(){
 const previous=workspace.get(projectId)?.thumbnail||'';
 if(lastThumbnailProject===projectId&&lastThumbnailRevision===editRevision)return previous;
 lastThumbnailRevision=editRevision;
 lastThumbnailProject=projectId;
 const sourceClip=visualClips.find(clip=>activeAt(clip,time))||visualClips[0];
 if(!sourceClip)return '';
 const source=assets.get(sourceClip.assetId);
 if(sourceClip.type==='video'&&source?.projectThumbnail&&clipMedia.get(sourceClip.id)?.element.readyState<2)return source.projectThumbnail;
 if(sourceClip.type==='video'&&source?.projectThumbnail&&!clipMedia.has(sourceClip.id))return source.projectThumbnail;
 try{
  const thumbnail=document.createElement('canvas');
  thumbnail.width=128;
  thumbnail.height=80;
  const context=thumbnail.getContext('2d'),scale=Math.min(128/canvas.width,80/canvas.height);
  const width=canvas.width*scale,height=canvas.height*scale;
  context.drawImage(canvas,(128-width)/2,(80-height)/2,width,height);
  return thumbnail.toDataURL('image/png');
 }catch{return previous}
}
function rememberProject(){
 workspace.set(projectId,{project:clone(project),time,projectId,updated:Date.now(),files:projectFiles(),fonts:projectFonts(),history,thumbnail:projectThumbnail()});
 renderProjects();
}
function renderProjects(){
 const list=$('projectTabs');
 if(!list)return;
 list.innerHTML=[...workspace].map(([id,entry])=>{
  const name=escapeHTML(entry.project.name),key=escapeHTML(id);
  const thumb=/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(entry.thumbnail||'')?`<img class="dp-project-thumbnail" src="${entry.thumbnail}" alt="">`:'<span class="dp-project-thumbnail dp-project-thumbnail-empty" aria-hidden="true"></span>';
  const actions=[['rename','Rename'],['clone','Clone'],['save','Save Project'],['delete','Delete']].map(([key,label])=>`<button type="button" role="menuitem" tabindex="-1" data-video-project-action="${key}" data-project-action="${key}">${label}</button>`).join('');
  return `<div class="project-tab-row dp-project-row" data-video-project="${key}"><button class="dp-project-open" role="tab" aria-selected="${id===projectId}" data-project="${key}" title="${name}">${thumb}<span class="dp-project-label"><b>${name}</b><small>${entry.project.width} × ${entry.project.height}</small></span></button><button type="button" class="dp-project-menu-trigger" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${name}">⋯</button><div class="dp-project-actions" popover="manual" role="menu" aria-label="Actions for ${name}">${actions}</div></div>`;
 }).join('');
 window.DinnerProjectOrder?.apply(list,'video');
 list.querySelectorAll('[data-project]').forEach(button=>button.onclick=safe(()=>switchProject(button.dataset.project)));
 list.querySelectorAll('[data-video-project-action]').forEach(button=>button.onclick=safe(()=>videoProjectAction(button.dataset.videoProjectAction,button.closest('[data-video-project]').dataset.videoProject)));
}
async function videoProjectAction(action,id){
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 if(action==='delete')return deleteProject(id);
 if(action==='save')return backupProject(id);
 if(id===projectId)rememberProject();
 const entry=workspace.get(id);
 if(!entry)return;
 if(action==='clone'){
  const newId=uniqueId(),copy=clone(entry.project);
  copy.name=(copy.name+' copy').slice(0,150);
  workspace.set(newId,{...entry,project:copy,projectId:newId,updated:Date.now(),history:new EditHistory()});
  try{await switchProject(newId)}catch(error){
   if(projectId!==newId)workspace.delete(newId);
   throw error;
  }
  return;
 }
 const name=prompt('Project name',entry.project.name)?.trim().slice(0,150);
 if(!name||name===entry.project.name)return;
 if(id===projectId){checkpoint();project.name=name;changed();return}
 entry.project.name=name;
 await dbReady;
 if(db)await new Promise((resolve,reject)=>{
  const transaction=db.transaction('session','readwrite');
  transaction.objectStore('session').put({project:entry.project,time:entry.time,projectId:id,updated:Date.now(),thumbnail:entry.thumbnail},'project:'+id);
  transaction.oncomplete=resolve;
  transaction.onerror=transaction.onabort=()=>reject(transaction.error);
 });
 renderProjects();
}
async function deleteProject(id){if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');const entry=workspace.get(id);if(!entry||!confirm('Delete “'+entry.project.name+'” and its project-only media from this device? Download a media backup first if you want to keep it.'))return;await dbReady;switchingProject=true;$('editorShell').inert=true;try{await keepCurrentProject();workspace.delete(id);if(id===projectId){resetSession();const next=workspace.values().next().value;if(next){projectId=next.projectId;await restoreSaved(next,editRevision);history=next.history||new EditHistory()}else{projectId=uniqueId();project=createProject();rememberProject();refresh()}}if(db){const assetIds=new Set([...workspace.values()].flatMap(s=>s.project.assets.map(a=>a.id))),fontIds=new Set([...workspace.values()].flatMap(s=>s.project.fonts.map(f=>f.id)));await new Promise((resolve,reject)=>{const tx=db.transaction(['session','media','fonts'],'readwrite');tx.objectStore('session').delete('project:'+id);tx.objectStore('session').put({project:clone(project),time,projectId},'current');for(const a of entry.project.assets)if(!assetIds.has(a.id))tx.objectStore('media').delete(a.id);for(const f of entry.project.fonts)if(!fontIds.has(f.id))tx.objectStore('fonts').delete(f.id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});await persist()}renderProjects();status('Project deleted. Shared media used by other projects was kept.')}finally{switchingProject=false;$('editorShell').inert=false}}

async function keepCurrentProject(){rememberProject();if(db&&!pendingRecovery)try{await persist()}catch{status('Device storage is full. Projects remain available in this tab; download a backup.',true)}}
async function switchProject(id){if(id===projectId||switchingProject)return;if(exporting||importing||proxyBusy)throw Error('Wait for media processing to finish before switching projects.');switchingProject=true;$('editorShell').inert=true;try{await keepCurrentProject();const saved=workspace.get(id);if(!saved)return;resetSession();projectId=id;await restoreSaved(saved,editRevision);history=saved.history||new EditHistory();rememberProject();renderProjects();if(db)await persist()}finally{switchingProject=false;$('editorShell').inert=false}}
async function backupProject(id=projectId){
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish before backing up.');
 pause();
 const entry=id===projectId?{project:clone(project),files:projectFiles(),fonts:projectFonts(),time}:workspace.get(id);
 if(!entry)return;
 status('Preparing project backup…');
 await dbReady;
 const files=entry.files||(db?await dbRead('media'):[]),fonts=entry.fonts||(db?await dbRead('fonts'):[]);
 const blob=await DinnerBackup.pack(entry.project,files,fonts,entry.time);
 const name=entry.project.name.replace(/[^\p{L}\p{N}._ -]/gu,'-').slice(0,120);
 download(blob,(name||'project')+'.dinnerbackup');
 status('Project saved with its media and fonts.');
}
async function buildProxies(){if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for the current operation to finish.');const queue=[...assets.values()].filter(a=>a.type==='video'&&!a.editProxy);if(!queue.length)return status('All imported videos already have proxies, or no videos are loaded.');proxyBusy=true;pause();$('createProxies').disabled=true;$('cancelProxies').hidden=false;let done=0;try{for(const a of queue){status('Creating 540p preview proxy '+(done+1)+' / '+queue.length+' — '+a.file.name);const buffer=await(a.proxy||a.file).arrayBuffer();const out=await workerCall('proxy',{buffer},[buffer]);a.editProxy=new Blob([out.buffer],{type:'video/mp4'});a.editProxyURL=url(a.editProxy);persistedAssets.delete(a.id);done++;scheduleSave()}renderLibrary();syncMedia(true);draw();status(done+' preview proxies ready. Exports always use full-resolution sources.')}finally{proxyBusy=false;$('createProxies').disabled=false;$('cancelProxies').hidden=true;terminateWorker();rememberProject()}}
click('newTabProject',newVideoProject);click('createProxies',buildProxies);click('cancelProxies',()=>terminateWorker('Proxy creation cancelled. Completed proxies are kept.'));
$('useProxies').addEventListener('change',()=>{proxyEnabled=$('useProxies').checked;syncMedia(true);draw();status(proxyEnabled?'Proxy editing enabled for videos with generated proxies.':'Original-resolution preview enabled.')});
click('backupProject',()=>backupProject());click('restoreBackup',()=>$('backupInput').click());
async function restoreVideoBackup(file){
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 status('Reading project backup…');
 const saved=await DinnerBackup.unpack(file);
 validateVideoProject(saved.project);
 const assetIds=new Map(saved.project.assets.map(asset=>[asset.id,uniqueId()]));
 const fontIds=new Map(saved.project.fonts.map(font=>[font.id,uniqueId()]));
 for(const clip of saved.project.clips)if(assetIds.has(clip.assetId))clip.assetId=assetIds.get(clip.assetId);
 for(const asset of saved.project.assets)asset.id=assetIds.get(asset.id);
 for(const font of saved.project.fonts)font.id=fontIds.get(font.id);
 for(const file of saved.files)file.id=assetIds.get(file.id);
 for(const font of saved.fonts)font.id=fontIds.get(font.id);
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 switchingProject=true;
 $('editorShell').inert=true;
 try{
  await keepCurrentProject();
  resetSession();
  projectId=uniqueId();
  await restoreSaved(saved,editRevision);
  rememberProject();
  if(db)await persist();
 }finally{
  switchingProject=false;
  $('editorShell').inert=false;
 }
 const missing=project.assets.some(asset=>!assets.has(asset.id))||project.fonts.some(font=>!loadedFaces.has(font.id));
 status(missing?'Project imported. Some files could not be decoded.':'Project imported.',missing);
}
async function importVideoProjectFile(file){
 const name=file.name.toLowerCase();
 if(name.endsWith('.dinnerbackup'))return restoreVideoBackup(file);
 if(name.endsWith('.dinnerphoto')){
  const data=await DinnerBackup.unpack(file);
  return importFiles([await ProjectBridge.image({name:data.project.photo?.name||file.name,data})],true);
 }
 if(name.endsWith('.dinneraudio')){
  const data=await DinnerBackup.unpack(file);
  return importFiles([await ProjectBridge.audio({name:data.project.audio?.name||file.name,data})],true);
 }
 if(name.endsWith('.dinnerdaw')){
  if(file.size>210000000)throw Error('Music project exceeds 210 MB.');
  const data=JSON.parse(await file.text());
  return importFiles([await ProjectBridge.music({name:data.project?.name||file.name,data})],true);
 }
 if(name.endsWith('.dinnerboard')){
  const board=await ProjectBridge.boardFiles(file);
  return importFiles(board.files,true);
 }
 return openVideoInstructions(file);
}
const videoProjectFile=file=>/\.(dinnerbackup|dinnerplate|localkit|json|dinnerphoto|dinneraudio|dinnerdaw|dinnerboard)$/i.test(file.name);
window.ProjectTransfer?.setReader(importVideoProjectFile);
async function mergeVideoBackup(file){
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 status('Reading project to merge…');
 const saved=await DinnerBackup.unpack(file),src=validateVideoProject(clone(saved.project));
 if(project.clips.length+src.clips.length>2000||project.assets.length+src.assets.length>1000||project.lanes.length+src.lanes.length>100)throw Error('Merging these projects would exceed the size limits (2000 clips, 1000 media files, 100 lanes).');
 const assetIds=new Map(src.assets.map(a=>[a.id,uniqueId()])),fontIds=new Map(src.fonts.map(f=>[f.id,uniqueId()])),clipIds=new Map(src.clips.map(c=>[c.id,uniqueId()])),groupIds=new Map(),laneIds=new Map();
 const map=canvasMapper(src.width,src.height,project.width,project.height,resizeMode());
 importing=true;pause();$('mediaInput').disabled=true;
 try{
  checkpoint();
  for(const d of src.assets){d.id=assetIds.get(d.id)}
  for(const f of src.fonts){f.id=fontIds.get(f.id)}
  let failed=0;
  for(const f of saved.files){const d=src.assets.find(a=>a.id===assetIds.get(f.id));if(!d)continue;try{status('Loading '+d.name+'…');const a=await loadAsset(f.file,d.id,d,f.proxy,f.editProxy);d.id=a.id}catch(e){failed++}}
  project.assets.push(...src.assets);
  for(const f of saved.fonts||[]){const d=src.fonts.find(x=>x.id===fontIds.get(f.id));if(!d)continue;try{await loadFont(f.file,d.id,d.family)}catch{}}
  project.fonts.push(...src.fonts);
  /* video lanes grow upward and audio lanes downward, so walk each kind in the direction addLane stacks them */
  const lanes=[...src.lanes.filter(l=>l.kind!=='audio').sort((a,b)=>a.order-b.order),...src.lanes.filter(l=>l.kind==='audio').sort((a,b)=>b.order-a.order)];
  for(const l of lanes){const n=addLane(project,l.kind);Object.assign(n,{name:l.name,muted:!!l.muted,locked:!!l.locked,hidden:!!l.hidden,volume:l.volume??1});laneIds.set(l.id,n.id)}
  const added=[];
  for(const c of src.clips){const n=clone(c);n.id=clipIds.get(c.id);n.layer=laneIds.get(c.layer);if(n.assetId&&assetIds.has(n.assetId))n.assetId=assetIds.get(n.assetId);if(n.groupId){if(!groupIds.has(n.groupId))groupIds.set(n.groupId,uniqueId());n.groupId=groupIds.get(n.groupId)}if(n.transition&&clipIds.has(n.transition.fromId))n.transition.fromId=clipIds.get(n.transition.fromId);for(const[key,fn]of Object.entries(map)){if(typeof n[key]==='number')n[key]=fn(n[key]);for(const k of n.keyframes||[])if(typeof k.values[key]==='number')k.values[key]=fn(k.values[key])}added.push(n)}
  project.clips.push(...added);
  selectionIds=new Set(added.map(c=>c.id));selected=added[0]?.id||null;
  changed();
  const missing=src.assets.some(a=>!assets.has(a.id));
  status('Merged "'+src.name+'": '+added.length+' clip'+(added.length===1?'':'s')+' on '+lanes.length+' new lane'+(lanes.length===1?'':'s')+(src.width!==project.width||src.height!==project.height?', fitted to this canvas by the When resizing choice':'')+'. Undo removes it.'+(missing||failed?' Some media could not be decoded.':''),missing||!!failed);
 }finally{importing=false;$('mediaInput').disabled=false;terminateWorker()}
}
function importProjectInput(event){
 const file=event.target.files[0];
 event.target.value='';
 if(!file)return;
 return safe(/\.dinnerbackup$/i.test(file.name)?mergeVideoBackup:importVideoProjectFile)(file);
}
$('backupInput').addEventListener('change',importProjectInput);
click('toggleProjects',()=>{if(mobileEditor()){setMobilePanel('projects');return}document.body.classList.toggle('projects-collapsed');const collapsed=document.body.classList.contains('projects-collapsed');$('toggleProjects').setAttribute('aria-expanded',String(!collapsed));try{(window.KitPreferences||localStorage).setItem('dinnerplate:projectsCollapsed',String(collapsed))}catch{}requestAnimationFrame(fitStage)});
try{if((window.KitPreferences||localStorage).getItem('dinnerplate:projectsCollapsed')!=='false'){document.body.classList.add('projects-collapsed');$('toggleProjects').setAttribute('aria-expanded','false')}}catch{}

function url(blob){const u=URL.createObjectURL(blob);objectURLs.add(u);return u}function download(blob,name){const a=document.createElement('a');a.href=url(blob);a.download=name;a.click()}function filename(){return project.name.replace(/[^a-z0-9 _-]/gi,'').trim()||'local-cut'}function current(){return project.clips.find(c=>c.id===selected)}function activeSelection(){if(!selectionIds.has(selected))selectionIds=new Set(selected?[selected]:[]);return selectedClips(project,[...selectionIds])}function isSelected(id){return selectionLookup.has(id)}
function checkpoint(){editRevision++;history.push(project);$('redo').disabled=true}function changed(render=true){ensureLanes(project);rebuildClipCache();if(render)refresh();else draw();scheduleSave()}function formatTime(t){return String(Math.floor(t/60)).padStart(2,'0')+':'+(t%60).toFixed(2).padStart(5,'0')}function messageExport(s,progress){$('exportStatus').textContent=s;if(progress!==undefined)$('exportProgress').value=progress}
function sourceAsset(c){return assets.get(c.assetId)}
function openDB(){return new Promise((resolve,reject)=>{if(!globalThis.indexedDB)return reject(Error('Local storage unavailable.'));let finished=false;const req=indexedDB.open('localcut-projects',2);const timer=setTimeout(()=>fail(Error('Local storage did not respond. Editing is still available.')),5000);function fail(error){if(finished)return;finished=true;clearTimeout(timer);reject(error)}req.onblocked=()=>fail(Error('Saved storage is open in another tab. Close older Video Editor tabs and reload to restore it.'));req.onupgradeneeded=()=>{for(const name of ['session','media','fonts'])if(!req.result.objectStoreNames.contains(name))req.result.createObjectStore(name)};req.onsuccess=()=>{if(finished){req.result.close();return}finished=true;clearTimeout(timer);req.result.onversionchange=()=>{req.result.close();db=null;status('Saved application data changed in another tab. Reload to start a fresh storage session.')};resolve(req.result)};req.onerror=()=>fail(req.error)})}
function dbRead(store,key){return new Promise((resolve,reject)=>{const transaction=db.transaction(store),objectStore=transaction.objectStore(store),req=key===undefined?objectStore.getAll():objectStore.get(key);const timer=setTimeout(()=>{try{transaction.abort()}catch{}reject(Error('Saved data did not respond. Editing is still available.'))},5000);req.onsuccess=()=>{clearTimeout(timer);resolve(req.result)};req.onerror=()=>{clearTimeout(timer);reject(req.error)}})}
function dbGet(){return dbRead('session','current')}
async function persist(){await window.DinnerProjectSafety?.ready;if(window.KitBackupRestoring)return Promise.resolve();return new Promise((resolve,reject)=>{const tx=db.transaction(['session','media','fonts'],'readwrite'),media=tx.objectStore('media'),fonts=tx.objectStore('fonts');if(clearStoredMedia){persistedAssets.clear();persistedFonts.clear()}const added=[],addedFonts=[];for(const [id,a]of assets)if(!persistedAssets.has(id)){media.put({id,file:a.file,proxy:a.proxy,editProxy:a.editProxy},id);added.push(id)}for(const[id,file]of fontFiles)if(!persistedFonts.has(id)){fonts.put({id,file},id);addedFonts.push(id)}const saved={project:clone(project),time,projectId,updated:Date.now(),thumbnail:workspace.get(projectId)?.thumbnail};tx.objectStore('session').put(saved,'current');tx.objectStore('session').put(saved,'project:'+projectId);tx.oncomplete=()=>{added.forEach(id=>persistedAssets.add(id));addedFonts.forEach(id=>persistedFonts.add(id));clearStoredMedia=false;window.WorkspaceManager?.saved({app:"video",id:projectId});resolve()};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage quota exceeded.'))})}
function scheduleSave(){rememberProject();clearTimeout(saveTimer);if(pendingRecovery){$('saveState').textContent='● Recovery available';return;}if(!settings.autosave){$('saveState').textContent='● Autosave off';return}$('saveState').textContent='● Unsaved Changes';saveTimer=setTimeout(safe(async()=>{try{await dbReady;if(!db||pendingRecovery)return;await persist();$('saveState').textContent='● Saved on device'}catch{$('saveState').textContent='● Save project to keep edits';$('storageInfo').textContent='Autosave unavailable or storage full. Download your project.'}}),900)}
async function loadFont(file,id=uniqueId(),family){family=family||'Custom '+id;const face=new FontFace(family,await file.arrayBuffer());await face.load();document.fonts.add(face);loadedFaces.set(id,face);fontFiles.set(id,file);return{id,name:file.name,family}}
async function decodeHEIC(file){status('Decoding HEIC locally…');const w=new Worker('heic-worker.js');try{const buffer=await file.arrayBuffer();const data=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('HEIC decoding took too long.')),90000);w.onmessage=e=>{clearTimeout(timeout);e.data.error?reject(Error(e.data.error)):resolve(e.data)};w.onerror=e=>{clearTimeout(timeout);reject(Error(e.message))};w.postMessage(buffer,[buffer])});const bitmap=await createImageBitmap(new ImageData(new Uint8ClampedArray(data.buffer),data.width,data.height));const ca=document.createElement('canvas');ca.width=data.width;ca.height=data.height;ca.getContext('2d').drawImage(bitmap,0,0);bitmap.close();return await new Promise((resolve,reject)=>ca.toBlob(b=>b?resolve(b):reject(Error('HEIC conversion failed.')),'image/png'))}finally{w.terminate()}}
async function readMediaMetadata(media,file){return await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{clear();reject(Error(file.name+': cannot be played directly.'))},15000);function clear(){clearTimeout(timeout);media.onloadeddata=null;media.onerror=null}media.onloadeddata=()=>{clear();resolve()};media.onerror=()=>{clear();reject(Error(file.name+': unsupported browser codec.'))};media.load()})}
async function loadAsset(file,id=uniqueId(),descriptor,proxy,editProxy){const heic=/\.hei[cf]$/i.test(file.name)||/image\/hei[cf]/i.test(file.type),type=heic?'image':file.type.startsWith('image/')?'image':file.type.startsWith('audio/')?'audio':file.type.startsWith('video/')?'video':/\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)?'video':/\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name)?'audio':/\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i.test(file.name)?'image':null;if(!type)throw Error(file.name+': unsupported media type.');if(heic&&!proxy)proxy=await decodeHEIC(file);const asset={id,file,proxy,url:url(proxy||file),type};if(type==='image'){asset.image=await createImageBitmap(proxy||file);asset.width=asset.image.width;asset.height=asset.image.height;asset.duration=5}else{const media=document.createElement(type==='video'?'video':'audio');media.preload='auto';media.playsInline=true;media.muted=true;media.src=asset.url;try{await readMediaMetadata(media,file)}catch(error){if(type!=='video'||proxy)throw error;status('Converting '+file.name+' locally for browser playback…');const buffer=await file.arrayBuffer();const output=await workerCall('normalize',{buffer},[buffer]);proxy=new Blob([output.buffer],{type:'video/mp4'});asset.proxy=proxy;URL.revokeObjectURL(asset.url);objectURLs.delete(asset.url);asset.url=url(proxy);media.src=asset.url;await readMediaMetadata(media,file);terminateWorker();}if(!Number.isFinite(media.duration)||media.duration<=0)throw Error(file.name+': invalid duration.');asset.duration=media.duration;asset.width=media.videoWidth||0;asset.height=media.videoHeight||0;if(type==='video'&&media.readyState>=2){try{const thumb=document.createElement('canvas');thumb.width=192;thumb.height=Math.max(1,Math.round(192*asset.height/asset.width));thumb.getContext('2d').drawImage(media,0,0,thumb.width,thumb.height);const blob=await new Promise(resolve=>thumb.toBlob(resolve,'image/jpeg',.7));if(blob){asset.thumbnail=url(blob);asset.projectThumbnail=thumb.toDataURL('image/jpeg',.65)}}catch{}}media.removeAttribute('src');media.load()}asset.descriptor=descriptor||{id,name:file.name,size:file.size,lastModified:file.lastModified,type,duration:asset.duration,width:asset.width,height:asset.height};if(editProxy){asset.editProxy=editProxy;asset.editProxyURL=url(editProxy)}assets.set(id,asset);if(type==='audio'&&file.size<100000000)queueMicrotask(()=>analyzeAudioAsset(asset).catch(()=>{}));return asset}
async function importFiles(files,strict=false){if(exporting||importing||proxyBusy||switchingProject)return;importing=true;pause();const errors=[];let count=0;checkpoint();$('mediaInput').disabled=true;try{for(const file of files){try{status('Reading '+file.name+' locally…');const missing=project.assets.find(a=>!assets.has(a.id)&&a.name===file.name&&a.size===file.size);const a=await loadAsset(file,missing?.id,missing);if(!missing)project.assets.push(a.descriptor);count++}catch(e){errors.push(e.message)}}changed();status(`${count} file${count===1?'':'s'} loaded. ${errors.join(' ')}`,!!errors.length);if(strict&&(errors.length||count!==files.length))throw Error(errors.join(' ')||'Some files could not be imported.')}finally{importing=false;$('mediaInput').disabled=false;terminateWorker()}}
function releaseMedia(id){const m=clipMedia.get(id);if(!m)return;pauseMedia(m);m.element.removeAttribute('src');m.element.load();m.source?.disconnect();m.gain?.disconnect();clipMedia.delete(id)}
async function ensureAudio(){if(!audioContext){audioContext=new AudioContext();monitorGain=audioContext.createGain();monitorGain.gain.value=+$('monitor').value;monitorGain.connect(audioContext.destination);mixDestination=audioContext.createMediaStreamDestination();masterAnalyser=audioContext.createAnalyser();masterAnalyser.fftSize=512;peakScratch=new Float32Array(masterAnalyser.fftSize)}await audioContext.resume();for(const m of clipMedia.values())connectMedia(m)}
function connectMedia(m){if(!audioContext||m.source)return;m.source=audioContext.createMediaElementSource(m.element);m.gain=audioContext.createGain();m.gain.gain.value=0;m.source.connect(m.gain);m.gain.connect(monitorGain);m.gain.connect(mixDestination);m.gain.connect(masterAnalyser)}
function mediaFor(c){if(!['video','audio'].includes(c.type))return null;const a=sourceAsset(c);if(!a)return null;const playbackURL=!exporting&&proxyEnabled&&a.editProxyURL?a.editProxyURL:a.url;let m=clipMedia.get(c.id);if(m?.assetId===c.assetId&&m.url===playbackURL)return m;if(m)releaseMedia(c.id);const e=document.createElement(c.type==='video'?'video':'audio');e.preload='auto';e.playsInline=true;e.src=playbackURL;e.preservesPitch=false;e.addEventListener('loadeddata',()=>{if(!playing)draw()});e.addEventListener('seeked',()=>{if(!playing)draw()});e.onerror=()=>status('Playback failed for '+c.name+'. Relink a browser-supported file.',true);m={element:e,assetId:c.assetId,url:playbackURL};clipMedia.set(c.id,m);connectMedia(m);return m}
// Media play() resolves asynchronously and an expected cut, seek, stop or end
// may interrupt it. Scope each request to the current active playback interval.
function pauseMedia(m){
 const hadIntent=m.playWanted||m.playPending;
 if(hadIntent){m.playGeneration=(m.playGeneration||0)+1;m.playWanted=false;m.playPending=null;m.playRetries=0;}
 if(hadIntent||!m.element.paused)m.element.pause();
}
function requestMediaPlay(m,clipId){
 const e=m.element;
 if(!m.playWanted){m.playWanted=true;m.playRetries=0;}
 if(m.playPending||!e.paused||e.seeking||e.ended)return;
 const generation=m.playGeneration||0;
 let pending;
 try{pending=Promise.resolve(e.play());}catch(error){pending=Promise.reject(error);}
 m.playPending=pending;
 pending.then(()=>{
  if(m.playPending===pending){m.playPending=null;m.playRetries=0;}
 },error=>{
  if(m.playPending!==pending||m.playGeneration!==undefined&&m.playGeneration!==generation||!m.playWanted||!playing||clipMedia.get(clipId)!==m)return;
  m.playPending=null;
  const c=project.clips.find(x=>x.id===clipId);
  if(!c||!previewActiveAt(c,time)||project.lanes.find(l=>l.id===c.layer)?.hidden)return;
  // A seek can legitimately abort an active play request; retry on the next
  // eligible animation tick. Repeated genuine failures are still surfaced.
  if(error.name==='AbortError'&&++m.playRetries<=3)return;
  if(exporting)cancelExport('Browser playback failed for '+c.name+': '+error.message);
  else{pause();status('Playback failed for '+c.name+'. Press Play again or relink a supported media file.',true);}
 });
}
function syncMedia(force=false){
 for(const base of mediaClips){
  const c=sampleClip(base,time-base.start),lane=project.lanes.find(l=>l.id===c.layer);
  const active=previewActiveAt(c,time)&&!lane?.hidden,m=active?mediaFor(c):clipMedia.get(c.id);if(!m)continue;
  const e=m.element;
  if(active){
   const a=sourceAsset(c),target=Math.max(0,Math.min((a?.duration||Infinity)-.001,c.in+(time-c.start)*c.speed));
   e.playbackRate=c.speed;
   if('preservesPitch' in e)e.preservesPitch=base.preservePitch===true;
   else if('webkitPreservesPitch' in e)e.webkitPreservesPitch=base.preservePitch===true;
   if((force||Math.abs(e.currentTime-target)>.18)&&!e.seeking&&(!m.playPending||force)){
    try{e.currentTime=target}catch{}
   }
   if(m.gain){tapLaneMeter(m,lane);tapClipMeter(m,c.id===selected);m.gain.gain.value=videoClipAudioGain(c,lane,time)*transitionPose(c,time,effectLookup.get(c.id)||[],project.width,project.height).audio;}
   if(playing)requestMediaPlay(m,c.id);else pauseMedia(m);
  }else{pauseMedia(m);tapClipMeter(m,false);if(m.gain)m.gain.gain.value=0;}
 }
}
function previewActiveAt(c,t){if(!playing&&!exporting&&keyframePreviewEnd){const end=project.clips.find(x=>x.id===keyframePreviewEnd);if(end&&Math.abs(t-endOf(end))<.000001){if(c.id===end.id)return true;if(c.layer===end.layer)return false}}return activeAt(c,t)}
function pause(){const wasPlaying=playing;playing=false;$('play').textContent='▶';for(const m of clipMedia.values())pauseMedia(m);if(wasPlaying&&!exporting)paintClipPosters();}
async function play(){window.DinnerVideoFilmstrip?.stop();keyframePreviewEnd=null;if(!project.clips.length)return status('Add a clip to the timeline first.');await ensureAudio();if(time>=projectDuration(project)-.01)time=0;playing=true;clock=performance.now()-time*1000;$('play').textContent='Ⅱ';syncMedia(true)}
function seek(t,editingEnd=false){if(exporting)return;if(!editingEnd)keyframePreviewEnd=null;time=clamp(t,0,projectDuration(project));if(playing)clock=performance.now()-time*1000;syncMedia(true);draw();updatePlayhead();revealTime(time);if(!playing&&!$('inspector').contains(document.activeElement)){renderInspector()}}
const titleGlyphCache=new Map();
function revealedText(c,reveal){if(reveal>=1)return c.text;let cached=titleGlyphCache.get(c.id);if(cached?.text!==c.text){const glyphs=globalThis.Intl?.Segmenter?[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(c.text)].map(x=>x.segment):Array.from(c.text);cached={text:c.text,glyphs};titleGlyphCache.set(c.id,cached);if(titleGlyphCache.size>500)titleGlyphCache.delete(titleGlyphCache.keys().next().value)}return cached.glyphs.slice(0,Math.floor(cached.glyphs.length*reveal)).join('')}
const keySurfaces=new Map();let fastOutput=null;const exportFrameSources=new Map();
function keyedVisual(c,source){if(!c.chroma?.enabled)return source;let surface=keySurfaces.get('shared');if(!surface){const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl',{premultipliedAlpha:false,preserveDrawingBuffer:true});surface={canvas,gl,stamp:null};if(gl){function shader(type,code){const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 uv;void main(){uv=(p+1.0)*0.5;gl_Position=vec4(p,0,1);}'));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 uv;uniform sampler2D tex;uniform vec3 key;uniform float similarity;uniform float softness;uniform float spill;vec2 chroma(vec3 c){return vec2(dot(c,vec3(-0.168736,-0.331264,0.5)),dot(c,vec3(0.5,-0.418688,-0.081312)));}void main(){vec4 c=texture2D(tex,uv);float d=distance(chroma(c.rgb),chroma(key));float a=clamp((d-similarity)/max(0.001,softness),0.0,1.0);if(key.g>key.r&&key.g>key.b)c.g-=max(0.0,c.g-max(c.r,c.b))*spill*(1.0-a);gl_FragColor=vec4(c.rgb,c.a*a);}'));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Chroma shader failed.');gl.useProgram(program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);surface.program=program;surface.texture=texture;surface.buffer=buffer;surface.uniforms=Object.fromEntries(['key','similarity','softness','spill'].map(k=>[k,gl.getUniformLocation(program,k)]))}else surface.context=canvas.getContext('2d',{willReadFrequently:true});keySurfaces.set('shared',surface)}
 const a=sourceAsset(c),width=source.videoWidth||source.width||a.width,height=source.videoHeight||source.height||a.height,scale=exporting?1:Math.min(1,960/width),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale)),stamp=[c.assetId,c.id,source.currentTime??(exporting?time:'still'),w,h,JSON.stringify(c.chroma)].join(':');if(surface.stamp===stamp)return surface.canvas;surface.stamp=stamp;if(surface.canvas.width!==w||surface.canvas.height!==h){surface.canvas.width=w;surface.canvas.height=h}if(surface.gl){const gl=surface.gl;gl.viewport(0,0,w,h);gl.useProgram(surface.program);gl.bindTexture(gl.TEXTURE_2D,surface.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);const key=c.chroma;gl.uniform3f(surface.uniforms.key,...key.color.slice(1).match(/../g).map(s=>parseInt(s,16)/255));for(const name of ['similarity','softness','spill'])gl.uniform1f(surface.uniforms[name],key[name]);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}else{const x=surface.context;x.drawImage(source,0,0,w,h);const image=x.getImageData(0,0,w,h);chromaPixels(image.data,c.chroma);x.putImageData(image,0,0)}return surface.canvas}
function applyClipMask(ctx,c){if(!c.mask||c.mask.shape==='none')return;const m=c.mask,x=-c.w/2+c.w*m.x,y=-c.h/2+c.h*m.y,w=c.w*m.w,h=c.h*m.h;ctx.beginPath();if(m.invert)ctx.rect(-c.w/2,-c.h/2,c.w,c.h);if(m.shape==='ellipse'){ctx.moveTo(x+w,y+h/2);ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);}else if(m.shape==='diamond'){ctx.moveTo(x+w/2,y);ctx.lineTo(x+w,y+h/2);ctx.lineTo(x+w/2,y+h);ctx.lineTo(x,y+h/2);ctx.closePath()}else if(m.shape==='rounded'&&ctx.roundRect)ctx.roundRect(x,y,w,h,Math.min(w,h)*m.radius);else ctx.rect(x,y,w,h);ctx.clip(m.invert?'evenodd':'nonzero')}
const notoTitleFonts=new Map();
function loadNotoTitleFont(clip){
 if(clip.type!=='text'||clip.font!=='Noto Sans'||!document.fonts?.load)return;
 const font=`${clip.textStyle?.italic?'italic ':''}${clip.bold?'bold ':''}16px "Noto Sans"`;
 if(!notoTitleFonts.has(font)){
  const pending=document.fonts.load(font).then(()=>{if(!exporting)draw()});
  notoTitleFonts.set(font,pending);
  pending.catch(()=>notoTitleFonts.delete(font));
 }
 return notoTitleFonts.get(font);
}
async function prepareTitleFonts(){
 await Promise.all(project.clips.map(loadNotoTitleFont));
 await document.fonts.ready;
}
function drawClip(base,selection=false,target=ctx,frames=exportFrameSources){
 const ctx=target,c=sampleClip(base,time-base.start),asset=sourceAsset(c),fastFrame=frames.get(c.id),media=c.type==='video'&&frames===exportFrameSources&&!frames.has(c.id)?mediaFor(c)?.element:null;
 const transition=transitionPose(c,time,effectLookup.get(c.id)||[],project.width,project.height),motion=c.type==='text'?titleMotion(c,time):{alpha:1,dx:0,dy:0,scale:1,rotate:0,reveal:1};
 ctx.save();
 if(transition.reveal<1){ctx.beginPath();ctx.rect(transition.right?project.width*(1-transition.reveal):0,0,project.width*transition.reveal,project.height);ctx.clip()}
 ctx.translate(transition.dx+motion.dx+c.x+c.w/2,transition.dy+motion.dy+c.y+c.h/2);ctx.rotate((c.rotation+motion.rotate)*Math.PI/180);ctx.scale((c.flipX?-1:1)*transition.scale*motion.scale,(c.flipY?-1:1)*transition.scale*motion.scale);
 applyClipMask(ctx,c);ctx.globalAlpha=opacityAt(c,time)*transition.alpha*motion.alpha;ctx.filter=`brightness(${c.brightness}%) contrast(${c.contrast}%) saturate(${c.saturate}%) blur(${c.blur}px) hue-rotate(${c.hue}deg) grayscale(${c.grayscale}%) sepia(${c.sepia}%)`;
 if(c.shadow){ctx.shadowColor='#000a';ctx.shadowBlur=15;ctx.shadowOffsetY=6}
 if(c.type==='text'){
  loadNotoTitleFont(c);
  const style={...TEXT_STYLE,...c.textStyle},lines=revealedText(c,motion.reveal).split('\n'),lineHeight=c.fontSize*style.lineHeight,textHeight=lineHeight*c.text.split('\n').length;
  ctx.font=`${style.italic?'italic ':''}${c.bold?'bold ':''}${c.fontSize}px "${c.font.replaceAll('"','')}"`;ctx.textBaseline='middle';ctx.textAlign=c.align;
  const x=c.align==='left'?-c.w/2+14:c.align==='right'?c.w/2-14:0;
  if(c.textBg){ctx.fillStyle=c.textBackground;ctx.fillRect(-c.w/2,-c.h/2,c.w,c.h)}
  if(style.glow){ctx.shadowColor=style.glowColor;ctx.shadowBlur=style.glow;ctx.shadowOffsetY=0}
  ctx.fillStyle=c.color;ctx.strokeStyle=style.strokeColor;ctx.lineWidth=style.stroke;ctx.lineJoin='round';
  function titleLines(){lines.forEach((line,i)=>{const y=-textHeight/2+lineHeight*(i+.5);if(style.stroke)ctx.strokeText(line,x,y,Math.max(1,c.w-28));ctx.fillText(line,x,y,Math.max(1,c.w-28));if(style.underline||style.strike){const width=Math.min(ctx.measureText(line).width,Math.max(1,c.w-28)),left=c.align==='left'?x:c.align==='right'?x-width:x-width/2;ctx.save();ctx.strokeStyle=c.color;ctx.lineWidth=Math.max(1,c.fontSize*.055);for(const offset of [style.underline?c.fontSize*.45:null,style.strike?0:null].filter(v=>v!==null)){ctx.beginPath();ctx.moveTo(left,y+offset);ctx.lineTo(left+width,y+offset);ctx.stroke()}ctx.restore()}})}titleLines();if(style.reflection){ctx.save();ctx.globalAlpha*=.22;ctx.translate(0,textHeight+8);ctx.scale(1,-1);ctx.shadowColor='transparent';titleLines();ctx.restore()}
 }else if(asset&&(c.type==='image'||fastFrame||media?.readyState>=2)){
  const raw=c.type==='image'?asset.image:fastFrame||media,src=gradedVisual(keyedVisual(c,raw),c.grade,exporting?4096:Math.max(1280,ctx.canvas.width,ctx.canvas.height)),r=c.crop,sx=(src.videoWidth||src.width||asset.width)/asset.width,sy=(src.videoHeight||src.height||asset.height)/asset.height;ctx.drawImage(src,r.x*sx,r.y*sy,r.w*sx,r.h*sy,-c.w/2,-c.h/2,c.w,c.h);
 }else if(c.type!=='audio'){
  ctx.filter='none';ctx.fillStyle=asset?'#242621':'#49313d';ctx.fillRect(-c.w/2,-c.h/2,c.w,c.h);ctx.fillStyle=asset?'#a5a699':'#ff9ab4';ctx.font='24px sans-serif';ctx.textAlign='center';ctx.fillText(asset?'Loading frame…':'Relink: '+c.name,0,0,c.w-10);
 }
 ctx.restore();
 if(selection){ctx.save();ctx.translate(c.x+c.w/2,c.y+c.h/2);ctx.rotate(c.rotation*Math.PI/180);ctx.strokeStyle='#a6e22e';ctx.lineWidth=2*project.width/(canvas.getBoundingClientRect().width||project.width);ctx.strokeRect(-c.w/2,-c.h/2,c.w,c.h);const size=(mobileEditor()?20:11)*project.width/(canvas.getBoundingClientRect().width||project.width);ctx.fillStyle='#a6e22e';ctx.fillRect(c.w/2-size/2,c.h/2-size/2,size,size);ctx.restore()}
}
function rebuildClipCache(){effectLookup=new Map();for(const pair of transitionPairs(project))for(const c of [pair.from,pair.to]){if(!effectLookup.has(c.id))effectLookup.set(c.id,[]);effectLookup.get(c.id).push(pair)}visualClips=project.clips.filter(c=>c.type!=='audio').sort((a,b)=>laneRank(project,a.layer)-laneRank(project,b.layer)||a.start-b.start||(a.transition?.fromId===b.id?1:b.transition?.fromId===a.id?-1:0));mediaClips=project.clips.filter(c=>['video','audio'].includes(c.type));const ids=new Set(project.clips.map(c=>c.id));for(const id of clipMedia.keys())if(!ids.has(id))releaseMedia(id)}
let transitionCanvas;let previewGuides={x:null,y:null};
function draw(frameCanvas=null,frames=exportFrameSources,transparent=false){const target=frameCanvas||canvas,ctx=frameCanvas?target.getContext('2d'):canvas.getContext('2d'),clean=!!frameCanvas||exporting,quality=clean?1:mobileEditor()?Math.min(.25,Number(settings.previewQuality)||.25):Number(settings.previewQuality)||.5,w=Math.max(2,Math.round(project.width*quality)),h=Math.max(2,Math.round(project.height*quality));if(target.width!==w||target.height!==h){target.width=w;target.height=h}ctx.setTransform(w/project.width,0,0,h/project.height,0,0);ctx.clearRect(0,0,project.width,project.height);if(!transparent&&(clean||!settings.transparentCanvas)){ctx.fillStyle=project.background;ctx.fillRect(0,0,project.width,project.height)}const composited=new Set();for(const c of visualClips){if(composited.has(c.id)||!previewActiveAt(c,time)||project.lanes.find(l=>l.id===c.layer)?.hidden)continue;const pair=effectLookup.get(c.id)?.find(p=>p.from.id===c.id&&time>=p.start&&time<p.start+p.duration);if(pair){if(!transitionCanvas)transitionCanvas=document.createElement('canvas');if(transitionCanvas.width!==w||transitionCanvas.height!==h){transitionCanvas.width=w;transitionCanvas.height=h}const mix=transitionCanvas.getContext('2d');mix.setTransform(w/project.width,0,0,h/project.height,0,0);mix.clearRect(0,0,project.width,project.height);mix.globalCompositeOperation='source-over';drawClip(pair.from,!clean&&isSelected(pair.from.id),mix,frames);if(['dissolve','zoom'].includes(pair.type))mix.globalCompositeOperation='lighter';drawClip(pair.to,!clean&&isSelected(pair.to.id),mix,frames);mix.globalCompositeOperation='source-over';ctx.drawImage(transitionCanvas,0,0,project.width,project.height);composited.add(pair.to.id)}else drawClip(c,!clean&&isSelected(c.id),ctx,frames)}if(frameCanvas)return;drawPreviewGuides();$('previewEmpty').hidden=project.clips.length>0;updateRotationHandle()}
function revealTime(t){const scroll=$('timelineScroll');if(settings.followPlayhead===false||!scroll.clientWidth)return;const x=t*px+155;if(x-scroll.scrollLeft>scroll.clientWidth-25)scroll.scrollLeft=Math.max(0,x-scroll.clientWidth*.6);else if(x-scroll.scrollLeft<160)scroll.scrollLeft=Math.max(0,x-170)}
function updatePlayhead(){if(playing&&!exporting)revealTime(time);$('timecode').textContent=frameCode(time)+' / '+frameCode(projectDuration(project));$('timecode').title='Hours:minutes:seconds:frames · '+sequenceRate()+' fps';$('scrubber').step=String(1/sequenceRate());$('scrubber').max=Math.max(.1,projectDuration(project));$('scrubber').value=time;$('playhead').style.left=155+time*px+'px';updateKeyframeControls()}
function refresh(){updateSelectionBar();ensureLanes(project);rebuildClipCache();renderLibrary();renderTimeline();renderInspector();$('projectName').value=project.name;$('background').value=project.background;$('previewBadge').textContent=project.width+' × '+project.height;$('sequenceFPS').value=String(sequenceRate());fitStage();$('preset').value=[...$('preset').options].some(o=>o.value===project.width+'x'+project.height)?project.width+'x'+project.height:'custom';$('undo').disabled=!history.past.length;$('redo').disabled=!history.future.length;syncMedia(true);draw();updatePlayhead()}
function libraryActions(name,buttons){
 if(mediaView!=='grid')return `<div class="row asset-actions">${buttons}</div>`;
 return `<div class="asset-menu"><button type="button" class="dp-project-menu-trigger" aria-label="Actions for ${name}" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="dp-project-actions" popover="manual" role="menu" aria-label="Actions for ${name}">${buttons}</div></div>`;
}
function assetAction(id,key,title,icon,disabled=false,extra=''){
 const grid=mediaView==='grid';
 const attributes=grid?'role="menuitem" tabindex="-1"':`data-ui-icon="${icon}"`;
 return `<button type="button" data-${key}="${escapeHTML(id)}" ${extra} ${attributes} ${disabled?'disabled':''} title="${title}" aria-label="${title}">${grid?title:''}</button>`;
}
function renderLibrary(){
 $('assetCount').textContent=String(project.assets.length+project.fonts.length);
 const list=$('assetList');
 list.className='asset-list media-'+mediaView;
 $('mediaListView').setAttribute('aria-pressed',String(mediaView==='list'));
 $('mediaGridView').setAttribute('aria-pressed',String(mediaView==='grid'));
 const media=project.assets.map(asset=>{
  const loaded=assets.get(asset.id),name=escapeHTML(asset.name),id=escapeHTML(asset.id);
  const buttons=[
   assetAction(asset.id,'preview','Preview','play',!loaded),
   assetAction(asset.id,'append','Append to lane','add',!loaded),
   assetAction(asset.id,'insert','Insert at playhead','down',!loaded,'class="asset-insert"'),
   assetAction(asset.id,'overlay','Overlay at playhead','copy',!loaded),
   loaded?.type==='image'?assetAction(asset.id,'photo-edit','Edit in Photo Editor','pen'):'',
   window.ProjectBridge?.validMusicSource(asset.musicSource)?assetAction(asset.id,'music-open','Open source song','external'):'',
   window.ProjectBridge?.validMusicSource(asset.musicSource)?assetAction(asset.id,'music-refresh','Refresh music snapshot','rotate'):'',
   !loaded?assetAction(asset.id,'relink-media','Relink missing source','upload'):'',
   assetAction(asset.id,'remove-media','Delete media','trash',false,'data-project-action="delete"')
  ].join('');
  const thumb=loaded?.type==='image'||loaded?.thumbnail?`<img src="${loaded.thumbnail||loaded.url}" alt="" draggable="false">`:asset.type==='audio'?'♫':'▷';
  return `<div class="asset" draggable="${!!loaded}" data-asset-id="${id}" title="Drag to the timeline"><div class="asset-thumb">${thumb}</div><div class="asset-info"><div class="asset-name" title="${name}">${name}</div><small>${asset.type.toUpperCase()}${loaded?.editProxy?' · PROXY':''} · ${formatTime(asset.duration)}${!loaded?' · RELINK':''}</small>${libraryActions(name,buttons)}</div></div>`;
 }).join('');
 const fonts=project.fonts.map(font=>{
  const name=escapeHTML(font.name);
  const buttons=assetAction(font.id,'use-font','Use font','text')+assetAction(font.id,'remove-font','Delete font','trash',false,'data-project-action="delete"');
  return `<div class="asset font-asset"><div class="asset-thumb" aria-hidden="true">Tt</div><div class="asset-info"><div class="asset-name" title="${name}">${name}</div><small>FONT${!loadedFaces.has(font.id)?' · RELINK':''}</small>${libraryActions(name,buttons)}</div></div>`;
 }).join('');
 list.innerHTML=media+fonts;
 list.querySelectorAll('[data-relink-media]').forEach(button=>button.onclick=safe(()=>chooseMissingSource(button.dataset.relinkMedia)));
 list.querySelectorAll('[data-music-open]').forEach(button=>button.onclick=safe(()=>{
  const source=project.assets.find(a=>a.id===button.dataset.musicOpen)?.musicSource;
  if(!window.ProjectBridge?.validMusicSource(source))throw Error('Music source is unavailable.');
  window.open(new URL('daw.html?project='+encodeURIComponent(source.projectId),document.baseURI).href,'_blank','noopener');
 }));
 list.querySelectorAll('[data-music-refresh]').forEach(button=>button.onclick=safe(()=>refreshMusicSnapshot(button.dataset.musicRefresh)));
 list.querySelectorAll('[data-remove-media]').forEach(button=>button.onclick=safe(()=>removeLibraryAsset(button.dataset.removeMedia,false)));
 list.querySelectorAll('[data-remove-font]').forEach(button=>button.onclick=safe(()=>removeLibraryAsset(button.dataset.removeFont,true)));
$('assetList').querySelectorAll('[data-use-font]').forEach(b=>b.onclick=safe(()=>{const c=current(),font=project.fonts.find(f=>f.id===b.dataset.useFont);if(c?.type!=='text')throw Error('Select a text clip to use this font.');if(project.lanes.find(l=>l.id===c.layer)?.locked)throw Error('Unlock this lane first.');if(!loadedFaces.has(font.id)){$('fontInput').dataset.clipTarget=c.id;$('fontInput').click();return}checkpoint();c.font=font.family;changed()}));$('assetList').querySelectorAll('[data-append]').forEach(b=>b.onclick=()=>safe(()=>addClip(b.dataset.append,false))());$('assetList').querySelectorAll('[data-overlay]').forEach(b=>b.onclick=()=>safe(()=>addClip(b.dataset.overlay,true))());$('assetList').querySelectorAll('[data-insert]').forEach(b=>b.onclick=safe(()=>{const asset=project.assets.find(a=>a.id===b.dataset.insert),lane=laneFor(asset.type,false);checkpoint();const c=insertAssetAt(project,asset.id,lane.id,time);selected=c.id;selectedLane=lane.id;changed();if(mobileEditor())setMobilePanel('preview')}));$('assetList').querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>previewAsset(b.dataset.preview));renderLaneSelect()
}
// Resolve missing source media by an explicit file choice. New identifiers
// preserve other projects and undo history. Timing and relative crops stay intact.
function chooseMissingSource(id){
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 const descriptor=project.assets.find(a=>a.id===id);
 if(!descriptor||assets.has(id))throw Error('This source is already available.');
 if(project.clips.some(c=>c.assetId===id&&project.lanes.find(l=>l.id===c.layer)?.locked))throw Error('Unlock affected lanes before relinking media.');
 const owner=project,input=document.createElement('input');
 input.type='file';input.accept=descriptor.type+'/*';input.hidden=true;
 input.addEventListener('change',safe(async()=>{
  const file=input.files?.[0];input.remove();if(!file)return;
  if(project!==owner||importing||exporting||proxyBusy||switchingProject||assets.has(id))throw Error('Project changed. Choose the missing source again.');
  importing=true;pause();$('editorShell').inert=true;const revision=editRevision;let loaded,committed=false;
  try{
   status('Checking replacement source locally…');loaded=await loadAsset(file);
   if(project!==owner||editRevision!==revision)throw Error('Project changed during relink. Retry.');
   if(loaded.type!==descriptor.type)throw Error('Choose a replacement of the same media type.');
   const references=project.clips.filter(c=>c.assetId===id);
   if(references.some(c=>project.lanes.find(l=>l.id===c.layer)?.locked))throw Error('Unlock affected lanes before relinking media.');
   if(loaded.type!=='image'&&references.some(c=>c.in+c.duration*c.speed>loaded.duration+.001))throw Error('Replacement is too short for the existing source ranges. Choose a longer file or trim the clips.');
   const next=clone(project),rx=descriptor.width>0?loaded.width/descriptor.width:1,ry=descriptor.height>0?loaded.height/descriptor.height:1;
   next.assets=next.assets.map(a=>a.id===id?loaded.descriptor:a);
   for(const c of next.clips)if(c.assetId===id){
    c.assetId=loaded.id;
    if(loaded.type!=='audio'&&c.crop&&rx>0&&ry>0){
      const x=clamp(c.crop.x*rx,0,Math.max(0,loaded.width-1)),y=clamp(c.crop.y*ry,0,Math.max(0,loaded.height-1));
      c.crop={x,y,w:clamp(c.crop.w*rx,1,Math.max(1,loaded.width-x)),h:clamp(c.crop.h*ry,1,Math.max(1,loaded.height-y))};
    }
   }
   validateVideoProject(next);checkpoint();project=next;committed=true;changed();
   await dbReady;if(db)await persist();status('Relinked '+references.length+' timeline clip(s). Original edits retained.');
  }finally{
   if(loaded&&!committed){loaded.image?.close();assets.delete(loaded.id);for(const u of [loaded.url,loaded.thumbnail,loaded.editProxyURL].filter(Boolean)){URL.revokeObjectURL(u);objectURLs.delete(u)}}
   importing=false;$('editorShell').inert=false;
  }
 }));
 input.addEventListener('cancel',()=>input.remove(),{once:true});
 document.body.append(input);input.click();
}
function removeLibraryAsset(id,font){
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 const item=(font?project.fonts:project.assets).find(entry=>entry.id===id);
 if(!item)return;
 const clips=project.clips.filter(clip=>font?clip.type==='text'&&clip.font===item.family:clip.assetId===id);
 const description=clips.length?(font?'? '+clips.length+' titles will use Noto Sans.':' and '+clips.length+' timeline clips?'):'?';
 if(!confirm('Delete “'+item.name+'”'+description))return;
 if(clips.some(clip=>project.lanes.find(lane=>lane.id===clip.layer)?.locked))throw Error('Unlock the affected lanes first.');
 checkpoint();
 if(font){
  project.fonts=project.fonts.filter(entry=>entry.id!==id);
  for(const clip of clips){
   clip.font='Noto Sans';
   for(const key of clip.keyframes||[])if(key.values?.font===item.family)key.values.font='Noto Sans';
  }
 }else{
  project.assets=project.assets.filter(entry=>entry.id!==id);
  const removed=new Set(clips.map(clip=>clip.id));
  project.clips=project.clips.filter(clip=>!removed.has(clip.id));
  for(const clip of project.clips)if(removed.has(clip.transition?.fromId))delete clip.transition;
  if(removed.has(selected))selected=null;
  for(const clip of clips)selectionIds.delete(clip.id);
 }
 changed();
}
function renderLaneSelect(){if(!project.lanes.some(l=>l.id===selectedLane))selectedLane=project.lanes[0]?.id??0}
function laneFor(type,overlay=false){const kind=type==='audio'?'audio':'video';let lane=project.lanes.find(l=>l.id===selectedLane&&l.kind===kind&&!l.locked);if(!lane)lane=project.lanes.find(l=>l.kind===kind&&!l.locked);if(!lane)lane=addLane(project,kind);if(overlay&&kind==='video'&&project.clips.some(c=>c.layer===lane.id&&previewActiveAt(c,time)))lane=addLane(project,kind);return lane}
function addClip(id,overlay){pause();const a=project.assets.find(a=>a.id===id);if(!a)return;checkpoint();const lane=laneFor(a.type,overlay),start=overlay?time:project.clips.filter(c=>c.layer===lane.id).reduce((m,c)=>Math.max(m,endOf(c)),0),c=makeClip(a,project,start,lane.id);project.clips.push(c);selectedLane=lane.id;selected=c.id;time=c.start;changed();revealTime(time);status('Clip added to '+lane.name+'.');mediaFor(c);if(mobileEditor())setMobilePanel('preview')}
function renderTimeline(){updateSelectionBar();ensureLanes(project);const max=Math.max(12,projectDuration(project)+3),width=Math.max($('timelineScroll').clientWidth-155,max*px);$('timelineInner').style.width=width+155+'px';$('timelineInner').style.setProperty('--second-width',px+'px');let ruler='';const scroll=$('timelineScroll'),visibleStart=Math.max(0,scroll.scrollLeft/px-2),visibleEnd=Math.min(max,(scroll.scrollLeft+scroll.clientWidth)/px+2),step=px<30?5:px<70?2:1;for(let i=Math.max(0,Math.floor(visibleStart/step)*step);i<=visibleEnd;i+=step)ruler+=`<span style="left:${i*px}px">${formatTime(i)}</span>`;$('ruler').innerHTML=ruler+(project.markers||[]).filter(m=>m.time>=visibleStart&&m.time<=visibleEnd).map(m=>`<button class="beat-marker" data-marker="${escapeHTML(m.id)}" title="${escapeHTML(m.label)} · ${formatTime(m.time)} (Alt-click to remove)" style="left:${m.time*px}px"><span aria-hidden="true">◆</span>${m.type==='beat'?'':`<small>${escapeHTML(m.label)}</small>`}</button>`).join('');$('ruler').querySelectorAll('[data-marker]').forEach(b=>{b.onpointerdown=e=>e.stopPropagation();b.onclick=e=>{const marker=project.markers.find(m=>m.id===b.dataset.marker);if(e.altKey){checkpoint();project.markers=project.markers.filter(m=>m!==marker);changed()}else seek(marker.time)}});const lanes=orderedLanes(project);$('tracks').innerHTML=lanes.map(l=>`<div class="track ${l.kind==='audio'?'audio-track':''}" data-layer="${l.id}"><div class="track-label ${l.id===selectedLane?'active':''}" data-lane="${l.id}"><div class="lane-name"><span class="lane-grip" data-lane-drag="${l.id}" draggable="${!l.locked}" tabindex="0" role="button" aria-label="Reorder ${escapeHTML(l.name)}" title="Drag to reorder; Alt + Up/Down">⠿</span><span>${l.kind==='audio'?'♫':'▧'}</span><b title="Double-click to rename">${escapeHTML(l.name)}</b></div><div class="lane-actions"><button data-lane-action="mute" title="Mute lane" class="${l.muted?'on':''}">M</button>${l.kind==='audio'?`<button data-lane-action="solo" aria-pressed="${!!l.solo}" title="Solo audio lane" class="${l.solo?'on':''}">S</button>`: ''}<button data-lane-action="lock" data-ui-icon="${l.locked?'lock':'unlock'}" aria-pressed="${l.locked}" title="Lock lane" class="${l.locked?'on':''}">${l.locked?'●':'○'}</button>${l.kind==='video'?`<button data-lane-action="hide" data-ui-icon="${l.hidden?'invisible':'visible'}" aria-pressed="${l.hidden}" title="Hide lane" class="${l.hidden?'on':''}">◉</button>`:''}<button data-lane-action="clone" title="Clone lane and all clips">⧉</button><button data-lane-action="remove" title="Remove lane and its clips">×</button></div>${l.kind==='audio'?`<label class="lane-volume" title="Track master volume"><span>Vol</span><input type="range" data-lane-volume="${l.id}" aria-label="${escapeHTML(l.name)} master volume" aria-valuetext="${gainToDb(l.volume)} dB" min="-60" max="9.54" step="0.25" value="${gainToDb(l.volume)}" ${l.locked?'disabled':''}><output>${l.volume?gainToDb(l.volume).toFixed(1):'−∞'} dB</output></label><meter data-lane-peak="${l.id}" min="0" max="60" low="42" high="54" optimum="36" value="0" aria-label="${escapeHTML(l.name)} peak level"></meter>`:''}</div>${project.clips.filter(c=>c.layer===l.id&&endOf(c)>=visibleStart&&c.start<=visibleEnd).sort((a,b)=>a.start-b.start||(a.transition?.fromId===b.id?1:b.transition?.fromId===a.id?-1:0)).map(c=>`<div tabindex="0" role="button" aria-label="${escapeHTML(c.name)}, starts ${c.start.toFixed(2)} seconds" class="clip ${c.type} ${isSelected(c.id)?'selected':''} ${c.type!=='text'&&!sourceAsset(c)?'missing':''}" data-clip="${c.id}" style="left:${c.start*px}px;width:${Math.max(7,c.duration*px)}px"><div class="trim left" data-edge="left"></div><span>${escapeHTML(c.type==='audio'?'♫ '+c.name:c.type==='text'?'Tt '+c.text:c.name)}</span>${c.transition&&effectLookup.get(c.id)?.some(p=>p.to.id===c.id)?`<i class="transition-zone" title="${escapeHTML(TRANSITIONS[c.transition.type])} · ${c.transition.duration.toFixed(2)}s" style="width:${c.transition.duration*px}px">⋈</i>`:''}<div class="trim right" data-edge="right"></div></div>`).join('')}${project.clips.filter(c=>c.layer===l.id&&endOf(c)>=visibleStart&&c.start<=visibleEnd).flatMap(c=>(c.keyframes||[]).filter(k=>k.t<=c.duration&&c.start+k.t>=visibleStart&&c.start+k.t<=visibleEnd).map(k=>`<button class="timeline-key ${isSelected(c.id)?'selected-key':''}" data-timeline-key="${k.id}" data-key-clip="${c.id}" data-key-at="${c.start+k.t}" style="left:${(c.start+k.t)*px}px" title="${escapeHTML(c.name)} · key at ${k.t.toFixed(3)}s in clip · ${(c.start+k.t).toFixed(3)}s on timeline" aria-label="Edit keyframe at ${(c.start+k.t).toFixed(3)} seconds"><span aria-hidden="true">◆</span></button>`)).join('')}${boundaryButtons(l)}</div>`).join('');$('timelineInfo').textContent=`${project.clips.length} clips · ${lanes.length} lanes · ${formatTime(projectDuration(project))}`;$('tracks').querySelectorAll('[data-clip]').forEach(node=>{node.onpointerdown=e=>startTimelineDrag(e,node);node.onkeydown=e=>{if(e.key==='Enter')select(node.dataset.clip)}});$('tracks').querySelectorAll('[data-lane]').forEach(node=>{const id=+node.dataset.lane;node.onclick=e=>{if(e.target.closest('button,input,label,[data-lane-drag]'))return;selectedLane=id;renderLaneSelect();renderTimeline()};node.querySelector('.lane-name').ondblclick=()=>{const lane=project.lanes.find(l=>l.id===id),name=prompt('Lane name',lane.name);if(name?.trim()){checkpoint();lane.name=name.trim().slice(0,150);changed()}};const slider=node.querySelector('[data-lane-volume]');if(slider){let editing=false;slider.oninput=()=>{const lane=project.lanes.find(l=>l.id===id);if(!lane||lane.locked)return;if(!editing){checkpoint();editing=true}lane.volume=gainFromDb(Number(slider.value),3);slider.nextElementSibling.textContent=(lane.volume?gainToDb(lane.volume).toFixed(1):'−∞')+' dB';slider.setAttribute('aria-valuetext',gainToDb(lane.volume)+' dB');syncMedia();scheduleSave()};slider.onchange=()=>{editing=false};}node.querySelectorAll('[data-lane-action]').forEach(b=>b.onclick=()=>safe(()=>laneAction(id,b.dataset.laneAction))())});$('tracks').querySelectorAll('[data-timeline-key]').forEach(button=>{button.onpointerdown=e=>e.stopPropagation();button.onclick=e=>{e.stopPropagation();const c=project.clips.find(c=>c.id===button.dataset.keyClip),key=c?.keyframes.find(k=>k.id===button.dataset.timelineKey);if(c&&key){autoKey=true;selected=c.id;selectionIds=new Set([c.id]);selectedLane=c.layer;pause();seekClipKey(c,key.t);changedSelection()}}});$('tracks').querySelectorAll('[data-boundary]').forEach(b=>{b.onpointerdown=e=>e.stopPropagation();b.onclick=()=>openBoundaryTransition(b.dataset.boundary)});paintWaveforms();paintClipPosters();updatePlayhead()}
// Numeric trim tools for exact, reversible edits. Existing transition groups are
// deliberately rejected; the transition tool is the safe way to edit those edges.
function preciseEdit(mode,frames){
 if(!Number.isSafeInteger(frames)||!frames||Math.abs(frames)>sequenceRate()*3600)throw Error('Enter a non-zero whole number of frames (up to one hour).');
 const original=current();if(!original)throw Error('Select a clip first.');requireUnlocked(original);
 if(activeSelection().length!==1)throw Error('Select an ungrouped single clip for precision edits.');
 const draft=clone(project),c=draft.clips.find(x=>x.id===original.id),lane=draft.clips.filter(x=>x.layer===c.layer).sort((a,b)=>a.start-b.start),index=lane.findIndex(x=>x.id===c.id),before=lane[index-1],after=lane[index+1],delta=frames/sequenceRate(),affected=new Set();
 const touches=(a,b)=>a&&b&&Math.abs(endOf(a)-b.start)<1e-5;
 function edgeSafe(item){if(!item||item.transition||lane.some(x=>x.transition?.fromId===item.id)||selectedClips(draft,[item.id]).length!==1)throw Error('Remove transitions or ungroup clips before this edit.');}
 function retime(item,change){edgeSafe(item);const initial=clone(item);Object.assign(item,change);if(item.start<0||item.duration<Math.max(.05,1/sequenceRate())-1e-7)throw Error('Edit would create a negative start or make a clip too short.');if(['video','audio'].includes(item.type)){const asset=sourceAsset(item),max=asset?.duration;if(!asset||item.in< -1e-7||item.in+item.duration*item.speed>max+.001)throw Error('Not enough source media for '+item.name+'.');item.in=Math.max(0,item.in);}if(change.duration!==undefined)trimKeyframes(item,initial,item.start-initial.start,item.duration);affected.add(item);}
 if(mode==='slip'){
  if(!['video','audio'].includes(c.type))throw Error('Slip requires a video or audio source.');retime(c,{in:c.in+delta*c.speed});
 }else if(mode==='ripple'){
  retime(c,{duration:c.duration+delta});for(const item of lane.slice(index+1)){edgeSafe(item);item.start+=delta;if(item.start<0)throw Error('Edit moves a clip before the start.');affected.add(item);}
 }else if(mode==='roll'){
  if(!touches(c,after))throw Error('Roll requires a touching next clip.');
  retime(c,{duration:c.duration+delta});retime(after,{start:after.start+delta,duration:after.duration-delta,...(['video','audio'].includes(after.type)?{in:after.in+delta*after.speed}:{})});
 }else if(mode==='slide'){
  if(!touches(before,c)||!touches(c,after))throw Error('Slide requires touching previous and next clips.');
  retime(before,{duration:before.duration+delta});edgeSafe(c);c.start+=delta;affected.add(c);retime(after,{start:after.start+delta,duration:after.duration-delta,...(['video','audio'].includes(after.type)?{in:after.in+delta*after.speed}:{})});
 }else throw Error('Unknown precision edit.');
 assertLaneSpace(draft,[...affected]);validateVideoProject(draft);pause();checkpoint();project=draft;time=Math.min(time,projectDuration(project));changed();
}
$('sequenceFPS').onchange=safe(()=>{pause();checkpoint();project.sequenceFPS=normalizeSequenceRate($('sequenceFPS').value);changed();});
click('precisionEdit',()=>{if(!current())throw Error('Select a clip first.');$('precisionTarget').textContent=current().name+' · '+sequenceRate()+' fps';$('precisionFrames').value='1';$('precisionStatus').textContent='';$('precisionDialog').showModal();});
$('applyPrecisionEdit').onclick=()=>{try{preciseEdit($('precisionMode').value,Number($('precisionFrames').value));$('precisionStatus').textContent='Applied. Undo from the main toolbar.';}catch(error){$('precisionStatus').textContent=error.message;}};
function laneAction(id,action){pause();const lane=project.lanes.find(l=>l.id===id);if(!lane)return;if(action==='remove'&&project.clips.some(c=>c.layer===id)&&!confirm('Remove '+lane.name+' and all clips in it? You can undo this.'))return;checkpoint();if(action==='clone')selectedLane=cloneLane(project,id).id;else if(action==='remove'){removeLane(project,id);if(!current())selected=null}else lane[action==='mute'?'muted':action==='solo'?'solo':action==='lock'?'locked':'hidden']=!lane[action==='mute'?'muted':action==='solo'?'solo':action==='lock'?'locked':'hidden'];changed()}

function select(id,extend=false){const incoming=selectedClips(project,[id]);if(!extend)selectionIds.clear();const remove=extend&&selectionIds.has(id);for(const c of incoming)if(remove)selectionIds.delete(c.id);else selectionIds.add(c.id);selected=remove?[...selectionIds].at(-1)||null:id;selectedLane=current()?.layer??selectedLane;renderInspector();renderTimeline();draw();updateSelectionBar()}
function startTransitionDrag(e,node,pair,fromEnd=false){
 if(exporting||timelineDragging||timelineGestureConsumed||e.button!==0||project.lanes.find(l=>l.id===pair.to.layer)?.locked)return;
 e.preventDefault();pause();const clickedId=node.dataset.clip,wasSelected=isSelected(clickedId),initial=clone(project),startX=e.clientX,scroll=$('timelineScroll'),startScroll=scroll.scrollLeft,zoom=uiZoom(),initialDuration=pair.duration||pair.to.transition.duration;let next=null,moved=false,finished=false;const ghosts=[];
 // Select the clicked clip without replacing its captured timeline node.
 if(!wasSelected){selectionIds=new Set(selectedClips(project,[clickedId]).map(c=>c.id));selected=clickedId;selectedLane=pair.to.layer;renderInspector();updateSelectionBar();$('tracks').querySelectorAll('.clip').forEach(item=>item.classList.toggle('selected',isSelected(item.dataset.clip)));draw()}
 node.setPointerCapture(e.pointerId);timelineDragging=true;
 const cleanup=()=>{cancelTimelineDrag=null;for(const g of ghosts){g.origin?.classList.remove('clip-drag-origin');g.node.remove()}node.removeEventListener('pointermove',move);node.removeEventListener('pointerup',end);node.removeEventListener('pointercancel',cancel);node.removeEventListener('lostpointercapture',cancel);document.removeEventListener('keydown',escape);timelineDragging=false};
 const move=ev=>{if(ev.pointerId!==undefined&&ev.pointerId!==e.pointerId)return;const delta=(ev.clientX-startX)/(px*zoom)+(scroll.scrollLeft-startScroll)/px;if(Math.abs(delta*px)<2&&!moved)return;moved=true;const max=transitionLimit(initial,pair.from,pair.to),duration=clamp(initialDuration+(fromEnd?delta:-delta),.1,max),draft=clone(initial);applyTransition(draft,pair.to.id,pair.to.transition.type,ev.shiftKey?Math.round(duration*10)/10:duration);try{assertLaneSpace(draft,draft.clips.filter(c=>c.layer===pair.to.layer))}catch(error){status(error.message,true);next=null;return}next=draft;if(!ghosts.length)for(const clip of draft.clips.filter(c=>c.layer===pair.to.layer&&(c.id===pair.to.id||initial.clips.find(original=>original.id===c.id)?.start>=pair.to.start)&&c.id!==pair.from.id)){const origin=$('tracks').querySelector('[data-clip="'+clip.id+'"]');if(!origin)continue;const ghost=origin.cloneNode(true);ghost.removeAttribute('data-clip');ghost.classList.add('transition-drag-ghost');origin.classList.add('clip-drag-origin');origin.closest('.track').append(ghost);ghosts.push({id:clip.id,node:ghost,origin})}for(const g of ghosts){const c=draft.clips.find(c=>c.id===g.id);g.node.style.left=c.start*px+'px';const zone=g.node.querySelector('.transition-zone');if(zone&&c.transition)zone.style.width=c.transition.duration*px+'px'}status('Transition: '+draft.clips.find(c=>c.id===pair.to.id).transition.duration.toFixed(2)+' s · Shift rounds to 0.1 s · Esc cancels')};
 const end=ev=>{if(finished)return;finished=true;cleanup();if(next&&moved){checkpoint();project=next;selected=pair.to.id;selectionIds=new Set([selected]);changed()}else if(ev?.type==='pointerup'&&!moved&&wasSelected&&!e.target.closest?.('.transition-zone')&&!e.target.dataset.edge)select(clickedId,true);else renderTimeline()};
 const cancel=()=>{if(finished)return;finished=true;cleanup();renderTimeline();status('Transition timing unchanged.')};const escape=ev=>{if(ev.key==='Escape'){ev.preventDefault();cancel()}};
 cancelTimelineDrag=cancel;node.addEventListener('pointermove',move);node.addEventListener('pointerup',end);node.addEventListener('pointercancel',cancel);node.addEventListener('lostpointercapture',cancel);document.addEventListener('keydown',escape);
}

function startTimelineDrag(e,node){
 if(timelineDragging||timelineGestureConsumed)return;
 if(mobileEditor()&&e.pointerType==='touch'&&!mobileMoveMode){touchSelectClip(e,node);return}
 if(exporting||e.button!==0)return;e.preventDefault();pause();
 const c=project.clips.find(c=>c.id===node.dataset.clip);if(!c)return;const wasSelected=isSelected(c.id);
 if(project.lanes.find(l=>l.id===c.layer)?.locked){status('Unlock this lane to edit its clips.');return}
 if(!e.altKey&&!(mobileEditor()&&mobileMoveLinked)&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&(!isSelected(c.id)||activeSelection().length===1)){const pairs=transitionPairs(project),incoming=pairs.find(p=>p.to.id===c.id),outgoing=pairs.find(p=>p.from.id===c.id),edge=e.target.dataset.edge,zone=e.target.closest?.('.transition-zone');const pair=edge==='right'?outgoing:edge==='left'?incoming:incoming;if(pair&&(zone||edge||incoming)){startTransitionDrag(e,node,pair,edge==='right');return}}
 if(e.shiftKey||e.ctrlKey||e.metaKey||(mobileEditor()&&mobileMultiSelect)){select(c.id,true);return}if(!isSelected(c.id))selectionIds=new Set(selectedClips(project,[c.id]).map(c=>c.id));selectedLane=c.layer;selected=c.id;updateSelectionBar();renderInspector();$('tracks').querySelectorAll('.clip').forEach(n=>n.classList.toggle('selected',isSelected(n.dataset.clip)));draw();timelineDragging=true;
 const initial=clone(c),draft=clone(c),startY=e.clientY,startX=e.clientX,edge=e.target.dataset.edge,scroll=$('timelineScroll'),startScroll=scroll.scrollLeft;
 const moving=edge?[c]:activeSelection(),initialSelection=moving.map(clone);let movingDrafts=initialSelection;const otherGhosts=[];let moved=false,valid=true,ghost=null,marked=null,finished=false;
 node.setPointerCapture(e.pointerId);
 const clearTarget=()=>{marked?.classList.remove('clip-drop-target','clip-drop-invalid');marked=null};
 const move=ev=>{
  if(!moved&&Math.hypot(ev.clientX-startX,edge?0:ev.clientY-startY)<3)return;
  if(!moved){moved=true;ghost=node.cloneNode(true);ghost.removeAttribute('data-clip');ghost.removeAttribute('tabindex');ghost.removeAttribute('role');ghost.setAttribute('aria-hidden','true');ghost.classList.add('clip-drag-preview');node.classList.add('clip-drag-origin');if(!edge)for(const item of moving)if(item.id!==c.id){const original=$('tracks').querySelector('[data-clip="'+item.id+'"]');if(original){const copy=original.cloneNode(true);copy.removeAttribute('data-clip');copy.removeAttribute('tabindex');copy.classList.add('clip-drag-preview');original.classList.add('clip-drag-origin');otherGhosts.push({id:item.id,node:copy,original})}}}
  dragScroll(ev);
  const delta=(ev.clientX-startX)/(px*uiZoom())+(scroll.scrollLeft-startScroll)/px;
  const maxSource=['video','audio'].includes(c.type)?(sourceAsset(c)?.duration||Infinity):Infinity;
  clearTarget();valid=true;
  if(edge==='right'){
   const end=snapTime(endOf(initial)+delta,project,c.id,time,(window.KitSnap?.enabled($('snap').checked,ev)??($('snap').checked!==!!ev.altKey)),px*uiZoom());draft.duration=clamp(end-initial.start,.05,Math.min(86400,(maxSource-initial.in)/initial.speed));
  }else if(edge==='left'){
   const min=['video','audio'].includes(initial.type)?Math.max(0,initial.start-initial.in/initial.speed):0,next=clamp(snapTime(initial.start+delta,project,c.id,time,(window.KitSnap?.enabled($('snap').checked,ev)??($('snap').checked!==!!ev.altKey)),px*uiZoom()),min,endOf(initial)-.05);
   draft.start=next;draft.duration=endOf(initial)-next;draft.in=['video','audio'].includes(initial.type)?initial.in+(next-initial.start)*initial.speed:initial.in;
  }else{
   draft.start=snapTime(initial.start+delta,project,moving.map(x=>x.id),time,(window.KitSnap?.enabled($('snap').checked,ev)??($('snap').checked!==!!ev.altKey)),px*uiZoom());
   const target=document.elementFromPoint?.(ev.clientX,ev.clientY)?.closest('.track'),lane=target?project.lanes.find(l=>l.id===+target.dataset.layer):null;
   valid=!!lane&&!lane.locked&&lane.kind===(c.type==='audio'?'audio':'video');
   if(target){marked=target;target.classList.add(valid?'clip-drop-target':'clip-drop-invalid');target.append(ghost)}
   ghost.hidden=!target;ghost.classList.toggle('invalid',!valid);if(valid)draft.layer=lane.id;
  }
  if(edge){try{assertLaneSpace(project,[draft])}catch{valid=false;ghost.classList.add('invalid')}trimKeyframes(draft,initial,draft.start-initial.start,draft.duration);node.closest('.track').append(ghost)}
  ghost.style.left=draft.start*px+'px';ghost.style.width=Math.max(7,draft.duration*px)+'px';
  ghost.querySelector('span').textContent=c.name+' · '+formatTime(draft.start);
  if(!edge&&valid){try{movingDrafts=moveClipSelection(project,moving.map(x=>x.id),c.id,draft.layer,draft.start-initial.start);const anchor=movingDrafts.find(x=>x.id===c.id);Object.assign(draft,anchor);ghost.style.left=draft.start*px+'px';for(const item of otherGhosts){const next=movingDrafts.find(x=>x.id===item.id),track=$('tracks').querySelector('[data-layer="'+next.layer+'"]');track?.append(item.node);item.node.style.left=next.start*px+'px';item.node.style.width=next.duration*px+'px';item.node.hidden=false}}catch{valid=false;ghost.classList.add('invalid');marked?.classList.replace('clip-drop-target','clip-drop-invalid')}}
  if(!valid)for(const item of otherGhosts)item.node.hidden=true;
 };
 const end=ev=>{
  if(finished)return;finished=true;timelineDragging=false;cancelTimelineDrag=null;
  node.removeEventListener('pointermove',move);node.removeEventListener('pointerup',end);node.removeEventListener('pointercancel',cancel);node.removeEventListener('lostpointercapture',cancel);document.removeEventListener('keydown',escape);
  if(node.hasPointerCapture?.(e.pointerId))node.releasePointerCapture(e.pointerId);
  ghost?.remove();for(const item of otherGhosts){item.node.remove();item.original.classList.remove('clip-drag-origin')}clearTarget();node.classList.remove('clip-drag-origin');
  if(ev?.type!=='pointercancel'&&moved&&valid&&JSON.stringify(draft)!==JSON.stringify(initial)){checkpoint();if(edge)Object.assign(c,draft);else for(const next of movingDrafts)Object.assign(project.clips.find(x=>x.id===next.id),next);selectedLane=c.layer;changed()}else if(ev?.type==='pointerup'&&!moved&&wasSelected&&!edge)select(c.id,true);else renderTimeline();
 };
 const cancel=()=>end({type:'pointercancel'}),escape=ev=>{if(ev.key==='Escape'){ev.preventDefault();cancel()}};
 cancelTimelineDrag=cancel;node.addEventListener('pointermove',move);node.addEventListener('pointerup',end);node.addEventListener('pointercancel',cancel);node.addEventListener('lostpointercapture',cancel);document.addEventListener('keydown',escape);
}
function num(label,key,value,min,max,step=.1){return`<label>${label}<input data-prop="${key}" type="number" value="${Math.round(value*1000)/1000}" min="${min}" ${max==null?'':`max="${max}"`} step="${step}"></label>`}function check(label,key,value){return`<label><input type="checkbox" data-prop="${key}" ${value?'checked':''}>${label}</label>`}
function effectSelect(label,attr,key,value,options){return`<label>${label}<select ${attr}="${key}">${Object.entries(options).map(([v,n])=>`<option value="${v}" ${v===value?'selected':''}>${escapeHTML(n)}</option>`).join('')}</select></label>`}
function effectNumber(label,attr,key,value,min,max,step){return`<label>${label}<input type="number" ${attr}="${key}" value="${value}" min="${min}" ${max==null?'':`max="${max}"`} step="${step}"></label>`}
function savedTitleStyles(){try{const rows=JSON.parse((window.KitPreferences||localStorage).getItem('localkit:titleStyles')||'[]');return Array.isArray(rows)?rows.filter(p=>{try{const v=p.values;validateEffects(v);return typeof p.name==='string'&&p.name.length<=60&&typeof v.font==='string'&&v.font.length<200&&typeof v.bold==='boolean'&&typeof v.textBg==='boolean'&&typeof v.shadow==='boolean'&&/^#[0-9a-f]{6}$/i.test(v.color)&&/^#[0-9a-f]{6}$/i.test(v.textBackground)&&Number.isFinite(v.fontSize)&&v.fontSize>=4&&v.fontSize<=1000}catch{return false}}).slice(0,20):[]}catch{return[]}}
function textDesignPanel(c){const style={...TEXT_STYLE,...c.textStyle},motion={...TEXT_MOTION,...c.textMotion},saved=savedTitleStyles();return`<details open class="title-design"><summary>TEXT STYLES</summary><div class="title-preset-grid">${TEXT_PRESETS.map((p,i)=>`<button data-title-preset="${i}" title="Apply ${p.name} style"><strong style="color:${p.values.color};font-style:${p.values.textStyle.italic?'italic':'normal'};text-shadow:${p.values.textStyle.glow?'0 0 8px '+p.values.textStyle.glowColor:'none'}">Aa</strong><small>${p.name}</small></button>`).join('')}</div><div class="fields">${effectNumber('Outline (px)','data-text-style','stroke',style.stroke,0,20,1)}<label>Outline color<input type="color" data-text-style="strokeColor" value="${style.strokeColor}"></label>${effectNumber('Glow (px)','data-text-style','glow',style.glow,0,60,1)}<label>Glow color<input type="color" data-text-style="glowColor" value="${style.glowColor}"></label>${effectNumber('Line height','data-text-style','lineHeight',style.lineHeight,.8,2,.05)}<label class="effect-check"><input type="checkbox" data-text-style="italic" ${style.italic?'checked':''}> Italic</label>${[['underline','Underline'],['strike','Strikethrough'],['reflection','Reflection']].map(([key,label])=>`<label class="effect-check"><input type="checkbox" data-text-style="${key}" ${style[key]?'checked':''}> ${label}</label>`).join('')}</div><button id="saveTitleStyle">Save custom style + animation</button>${saved.length?'<div class="saved-title-styles">'+saved.map((p,i)=>`<div><button data-user-title="${i}">${escapeHTML(p.name)}</button><button data-delete-title="${i}" aria-label="Delete ${escapeHTML(p.name)} style">×</button></div>`).join('')+'</div>':''}<p class="hint">Saved styles include font, colors, outline, glow, and animation. Custom font files must be available in this project.</p></details><details open><summary>TEXT ANIMATION</summary><div class="fields">${effectSelect('Entrance','data-text-motion','in',motion.in,TITLE_ANIMATIONS)}${effectSelect('Exit','data-text-motion','out',motion.out,TITLE_ANIMATIONS)}${effectNumber('Entrance (s)','data-text-motion','inDuration',motion.inDuration,.1,5,.1)}${effectNumber('Exit (s)','data-text-motion','outDuration',motion.outDuration,.1,5,.1)}${effectSelect('Loop','data-text-motion','loop',motion.loop,{none:'None',pulse:'Pulse',float:'Float',shake:'Shake'})}${effectSelect('Easing','data-text-motion','ease',motion.ease,{linear:'Linear','ease-in':'Ease in','ease-out':'Ease out','ease-in-out':'Ease in/out'})}${effectNumber('Intensity (0–2)','data-text-motion','strength',motion.strength,0,2,.1)}</div><div class="row"><button id="previewTitleMotion">▶ Preview animation</button><button id="resetTitleMotion">Reset animation</button></div><p class="hint">Entrance/exit durations are capped at half the clip length. Animations combine with your transform keyframes.</p></details>`}
function transitionPanel(c){if(c.type==='audio')return'';const previous=previousClip(project,c),active=effectLookup.get(c.id)?.some(p=>p.to.id===c.id);return`<details open><summary>TRANSITION FROM PREVIOUS CLIP</summary><p class="hint">${previous?'From '+escapeHTML(previous.name):'Add a preceding clip on this lane first.'}${c.transition&&!active?' · Timing changed: reapply to reconnect.':''}</p><div class="fields">${effectSelect('Effect','data-transition','type',c.transition?.type||'dissolve',TRANSITIONS)}${effectNumber('Duration (s)','data-transition','duration',c.transition?.duration||.5,.1,null,.1)}</div><div class="row"><button id="applyTransition">Apply transition</button><button id="removeTransition" ${!c.transition?'disabled':''}>Remove effect</button><button id="previewTransition" ${!active?'disabled':''}>▶ Preview</button></div><p class="hint">Clips must touch or overlap. Apply overlaps this clip and shifts following clips on this lane earlier. No fixed duration cap; overlap can use the full available length of either clip. Adjacent transitions must fit without a third clip overlapping. Remove closes the overlap timing. Audio blends during the transition.</p></details>`}
function wireEffects(c){
 const applyValues=values=>{requireUnlocked(c);checkpoint();for(const key of ['font','fontSize','bold','color','textBg','textBackground','shadow','textStyle','textMotion'])if(values[key]!==undefined)c[key]=clone(values[key]);changed()};
 $('inspector').querySelectorAll('[data-title-preset]').forEach(b=>b.onclick=safe(()=>applyValues(TEXT_PRESETS[+b.dataset.titlePreset].values)));
 for(const [attr,prop,defaults]of [['data-text-style','textStyle',TEXT_STYLE],['data-text-motion','textMotion',TEXT_MOTION]])$('inspector').querySelectorAll('['+attr+']').forEach(input=>input.onchange=safe(()=>{requireUnlocked(c);const key=input.getAttribute(attr),value=input.type==='checkbox'?input.checked:input.type==='number'?+input.value:input.value,test={...c,[prop]:{...defaults,...c[prop],[key]:value}};validateEffects(test);checkpoint();c[prop]=test[prop];changed()}));
 if(c.type==='text'){
  click('previewTitleMotion',async()=>{pause();seek(c.start);await play()});click('resetTitleMotion',()=>{requireUnlocked(c);checkpoint();delete c.textMotion;changed()});
  click('saveTitleStyle',()=>{const name=prompt('Name this text style and animation preset');if(!name?.trim())return;const rows=savedTitleStyles(),values={};for(const key of ['font','fontSize','bold','color','textBg','textBackground','shadow'])values[key]=c[key];values.textStyle={...TEXT_STYLE,...c.textStyle};values.textMotion={...TEXT_MOTION,...c.textMotion};const preset={name:name.trim().slice(0,60),values},index=rows.findIndex(p=>p.name===preset.name);if(index>=0)rows[index]=preset;else{if(rows.length>=20)throw Error('Delete a saved style first (20 maximum).');rows.push(preset)}(window.KitPreferences||localStorage).setItem('localkit:titleStyles',JSON.stringify(rows));renderInspector();status('Text style and animation saved on this device. It is also kept on clips in saved projects.')});
  $('inspector').querySelectorAll('[data-user-title]').forEach(b=>b.onclick=safe(()=>{const values=savedTitleStyles()[+b.dataset.userTitle]?.values;if(!values)return;if(![...builtInTitleFonts,...project.fonts.map(f=>f.family)].includes(values.font))throw Error('Upload the font used by this preset first.');applyValues(values)}));
  $('inspector').querySelectorAll('[data-delete-title]').forEach(b=>b.onclick=()=>{const rows=savedTitleStyles();rows.splice(+b.dataset.deleteTitle,1);try{(window.KitPreferences||localStorage).setItem('localkit:titleStyles',JSON.stringify(rows));renderInspector()}catch{status('Could not save styles.',true)}});
 }
 if(c.type!=='audio'){
  click('applyTransition',()=>{requireUnlocked(c);const type=$('inspector').querySelector('[data-transition="type"]').value,duration=+$('inspector').querySelector('[data-transition="duration"]').value;const test=clone(project);applyTransition(test,c.id,type,duration);checkpoint();project=test;changed();status('Transition applied. Overlap timing is visible at the start of the clip.')});
  click('removeTransition',()=>{requireUnlocked(c);checkpoint();closeTransition(c);changed()});click('previewTransition',async()=>{pause();seek(c.start);await play()});
 }
}
function compositingPanel(c){if(c.type==='audio')return'';const mask={...MASK_DEFAULT,...c.mask},key={...KEY_DEFAULT,...c.chroma};return`<details><summary>MASKS & CHROMA KEY</summary><div class="fields">${effectSelect('Mask shape','data-mask','shape',mask.shape,{none:'None',rectangle:'Rectangle',ellipse:'Ellipse / circle',rounded:'Rounded rectangle',diamond:'Diamond'})}<label>Invert mask<input type="checkbox" data-mask="invert" ${mask.invert?'checked':''}></label>${effectNumber('Mask X (0–1)','data-mask','x',mask.x,0,.99,.01)}${effectNumber('Mask Y (0–1)','data-mask','y',mask.y,0,.99,.01)}${effectNumber('Mask width','data-mask','w',mask.w,.01,1,.01)}${effectNumber('Mask height','data-mask','h',mask.h,.01,1,.01)}${effectNumber('Corner radius','data-mask','radius',mask.radius,0,.5,.01)}</div><button id="resetMask">Reset mask</button>${c.type!=='text'?`<hr><label class="effect-check"><input type="checkbox" data-chroma="enabled" ${key.enabled?'checked':''}> Chroma key</label><div class="fields"><label>Key color<input type="color" data-chroma="color" value="${key.color}"></label>${effectNumber('Similarity','data-chroma','similarity',key.similarity,0,1,.01)}${effectNumber('Softness','data-chroma','softness',key.softness,.001,1,.01)}${effectNumber('Spill suppression','data-chroma','spill',key.spill,0,1,.01)}</div><button id="resetChroma">Reset chroma key</button><p class="hint">Green/blue screen removal supports custom key colors. GPU processing is used when available; preview uses a lower-resolution fallback on devices without WebGL.</p>`:''}</details>`}
function wireCompositing(c){for(const[attr,prop,defaults]of [['data-mask','mask',MASK_DEFAULT],['data-chroma','chroma',KEY_DEFAULT]])$('inspector').querySelectorAll('['+attr+']').forEach(input=>input.onchange=safe(()=>{requireUnlocked(c);const key=input.getAttribute(attr),value=input.type==='checkbox'?input.checked:input.type==='number'?+input.value:input.value,settings={...defaults,...c[prop],[key]:value};if(prop==='mask'){settings.w=Math.min(settings.w,1-settings.x);settings.h=Math.min(settings.h,1-settings.y)}const targets=activeSelection().filter(x=>x.type!=='audio'&&(prop!=='chroma'||x.type!=='text'));for(const item of targets){requireUnlocked(item);validateCompositing({...item,[prop]:settings})}checkpoint();targets.forEach(item=>item[prop]=clone(settings));changed()}));if(c.type!=='audio')click('resetMask',()=>{requireUnlocked(c);checkpoint();delete c.mask;changed()});if(!['text','audio'].includes(c.type))click('resetChroma',()=>{requireUnlocked(c);checkpoint();delete c.chroma;changed()})}
function renderInspector(){const c=current();const display=c?sampleClip(c,clamp(time-c.start,0,c.duration)):null;$('selectionType').textContent=c?c.type.toUpperCase():'NO SELECTION';if(!c){$('inspector').innerHTML='<div class="empty-inspector">Select a clip to adjust timing, framing, effects, and sound.</div>';return}const visual=c.type!=='audio',hasMedia=['video','audio'].includes(c.type);$('inspector').innerHTML=`<label>Clip name<input data-prop="name" value="${escapeHTML(c.name)}" maxlength="120"></label><div class="fields">${num('Timeline start (s)','start',c.start,0,86400,.01)}${num('Duration (s)','duration',c.duration,.05,86400,.01)}${hasMedia?num('Source in (s)','in',c.in,0,86400,.01)+num('Speed','speed',c.speed,.25,4,.05)+`<div class="full pitch-preservation" title="Keep the original audio pitch when changing speed. Compatibility export is used.">${check('Keep audio pitch','preservePitch',c.preservePitch===true)}</div>`:''}<label class="full">Lane<select data-prop="layer">${project.lanes.filter(l=>l.kind===(c.type==='audio'?'audio':'video')).map(l=>`<option value="${l.id}" ${l.id===c.layer?'selected':''}>${escapeHTML(l.name)}</option>`).join('')}</select></label></div>${c.type==='text'?`<label>Title text<textarea data-prop="text" maxlength="20000">${escapeHTML(c.text)}</textarea></label><div class="fields"><label class="full">Font<select data-prop="font">${[...builtInTitleFonts,...project.fonts.map(f=>f.family)].map(f=>`<option value="${escapeHTML(f)}" ${f===c.font?'selected':''}>${escapeHTML(project.fonts.find(x=>x.family===f)?.name||f.replace('Kit','DejaVu'))}</option>`).join('')}<option value="__upload_font__">Upload a font…</option></select></label>${num('Font size (px)','fontSize',display.fontSize,4,1000,1)}<label>Alignment<select data-prop="align">${['left','center','right'].map(x=>`<option ${c.align===x?'selected':''}>${x}</option>`).join('')}</select></label><label>Text color<input type="color" data-prop="color" value="${c.color}"></label><label>Box color<input type="color" data-prop="textBackground" value="${c.textBackground}"></label></div><div class="row checks">${check('Bold','bold',c.bold)}${check('Text box','textBg',c.textBg)}</div>${textDesignPanel(c)}`:''}${transitionPanel(c)}${compositingPanel(c)}${visual?`<details open><summary>TRANSFORM & FRAMING</summary><div class="row"><button id="fitClip">Fit</button><button id="fillClip">Fill</button><button id="centerClip">Center</button>${c.type!=='text'?'<button id="cropClip">Crop ↗</button>':''}</div><div class="fields">${num('X (px)','x',display.x,-20000,20000,1)}${num('Y (px)','y',display.y,-20000,20000,1)}${num('Width (px)','w',display.w,1,20000,1)}${num('Height (px)','h',display.h,1,20000,1)}${num('Rotate (°)','rotation',display.rotation,-3600,3600,1)}${num('Opacity (0–1)','opacity',display.opacity,0,1,.05)}</div><div class="row checks">${check('Flip X','flipX',c.flipX)}${check('Flip Y','flipY',c.flipY)}${check('Shadow','shadow',c.shadow)}</div><p class="hint">Drag in preview to move. Drag the green corner to scale proportionally.</p></details><details><summary>COLOR & EFFECTS</summary><div class="row"><button data-filter="original">Original</button><button data-filter="bw">B&W</button><button data-filter="vintage">Vintage</button><button data-filter="vivid">Vivid</button><button data-filter="cool">Dream</button></div><div class="fields">${num('Brightness (%)','brightness',display.brightness,0,300,1)}${num('Contrast (%)','contrast',display.contrast,0,300,1)}${num('Saturation (%)','saturate',display.saturate,0,300,1)}${num('Blur (px)','blur',display.blur,0,60,1)}${num('Hue shift (°)','hue',display.hue,-360,360,1)}${num('Grayscale (%)','grayscale',display.grayscale,0,100,1)}${num('Sepia (%)','sepia',display.sepia,0,100,1)}</div></details>`:''}<details open><summary>${hasMedia?'AUDIO & FADES':'FADES'}</summary><div class="fields">${num('Fade in (s)','fadeIn',c.fadeIn,0,c.duration,.1)}${num('Fade out (s)','fadeOut',c.fadeOut,0,c.duration,.1)}${hasMedia?`<label>Clip gain (dB)<input data-clip-db type="number" min="-60" max="12.04" step="0.1" value="${gainToDb(display.volume)}"></label>`:''}</div>${hasMedia?`<div class="row checks">${check('Mute clip','muted',c.muted)}</div><div class="clip-peak-meter"><meter id="videoClipPeak" min="0" max="60" low="42" high="54" optimum="36" value="0" aria-label="Selected clip peak"></meter><output id="videoClipPeakValue">−∞ dBFS</output></div><p class="hint">Above 1 boosts audio and may clip. Fades also affect audio.</p>`:''}</details>${keyframePanel(c)}<div class="row" style="margin-top:15px"><button id="layerUp">Layer ↑</button><button id="layerDown">Layer ↓</button></div>`;
if(visual&&c.type!=='text'){
 const grade={...GRADE_DEFAULT,...c.grade},box=document.createElement('details');box.className='video-grade-controls';
 box.innerHTML='<summary>PRO COLOR GRADE</summary><p>Local RGB controls · lift changes blacks, gamma midtones, gain highlights.</p>'+[['lift','Lift',-.25,.25,.01],['gamma','Gamma',.2,3,.01],['gain','Gain',.25,3,.01],['temperature','Warm / cool',-1,1,.01]].map(([key,label,min,max,step])=>`<label>${label}<input type="number" data-grade="${key}" value="${grade[key]}" min="${min}" max="${max}" step="${step}"></label>`).join('')+`<label>3D LUT (.cube)<input type="file" id="gradeLUT" accept=".cube"></label><p>${grade.lut?'LUT loaded · '+grade.lut.size+'³':'No LUT loaded.'}</p><button id="clearGrade">Reset grade</button>`;
 $('inspector').append(box);
 box.querySelectorAll('[data-grade]').forEach(input=>input.onchange=safe(()=>{requireUnlocked(c);const next={...GRADE_DEFAULT,...c.grade,[input.dataset.grade]:Number(input.value)};validateGrade(next);checkpoint();c.grade=next;changed(false);}));
 box.querySelector('#gradeLUT').onchange=safe(async e=>{requireUnlocked(c);const file=e.target.files[0];if(!file)return;const lut=parseCube(await file.text());if(current()?.id!==c.id||!project.clips.includes(c))throw Error('Selection changed; no LUT was applied.');const next={...GRADE_DEFAULT,...c.grade,lut};validateGrade(next);const count=project.clips.reduce((n,item)=>n+(item.id===c.id?lut.data.length:item.grade?.lut?.data.length||0),0);if(count>2000000)throw Error('Color LUT data exceeds the project limit.');checkpoint();c.grade=next;changed(false);box.querySelector('p:last-of-type').textContent='LUT loaded · '+lut.size+'³';});
 box.querySelector('#clearGrade').onclick=safe(()=>{requireUnlocked(c);checkpoint();delete c.grade;changed();});
}
$('inspector').querySelector('[data-clip-db]')?.addEventListener('change',safe(e=>{requireUnlocked(c);const db=Number(e.target.value);if(!Number.isFinite(db)||db< -60||db>12.04)throw Error('Use -60 to +12.04 dB.');checkpoint();applyAnimated(c,'volume',gainFromDb(db,4));changed();}));
$('inspector').querySelectorAll('[data-prop]').forEach(input=>input.addEventListener('change',safe(()=>{const key=input.dataset.prop;let value=input.type==='checkbox'?input.checked:input.type==='number'||key==='layer'?+input.value:input.value;if(key==='font'&&value==='__upload_font__'){input.value=c.font;if(project.lanes.find(l=>l.id===c.layer)?.locked)throw Error('Unlock this lane first.');$('fontInput').dataset.clipTarget=c.id;$('fontInput').click();return}if(project.lanes.find(l=>l.id===c.layer)?.locked)throw Error('Unlock this lane first.');if(input.type==='number'&&(!Number.isFinite(value)||value<+input.min||value>+input.max)){renderInspector();throw Error('Use a value within the shown range.')}if(key==='layer'&&project.lanes.find(l=>l.id===value)?.locked)throw Error('The destination lane is locked.');const test=clone(c);test[key]=value;const asset=sourceAsset(c);if(asset&&hasMedia){if(key==='speed')test.duration=Math.min(c.duration,(asset.duration-c.in)/value);if(test.in+test.duration*test.speed>asset.duration+.02){renderInspector();throw Error('The selected timing runs beyond the source. Shorten duration or source in.')}}if(['start','duration','layer','speed'].includes(key))try{assertLaneSpace(project,[test])}catch(error){renderInspector();throw error}checkpoint();if(ANIMATED.includes(key)){applyAnimated(c,key,value)}else Object.assign(c,test);if(['opacity','rotation','volume','muted','brightness','contrast','saturate','blur','hue','grayscale','sepia','bold','color','font','textBg','textBackground','shadow'].includes(key))for(const item of activeSelection())if(item.id!==c.id&&(c.type==='text'?item.type==='text':!['font','bold','color','textBg','textBackground'].includes(key))&&!project.lanes.find(l=>l.id===item.layer)?.locked){if(ANIMATED.includes(key))applyAnimated(item,key,value);else item[key]=value}changed();})));
if(visual){click('centerClip',()=>{checkpoint();const pose=sampleClip(c,time-c.start);applyAnimated(c,'x',(project.width-pose.w)/2);applyAnimated(c,'y',(project.height-pose.h)/2);changed()});function frame(fill){checkpoint();const pose=sampleClip(c,time-c.start),w=c.type==='text'?pose.w:c.crop.w,h=c.type==='text'?pose.h:c.crop.h,s=(fill?Math.max:Math.min)(project.width/w,project.height/h);for(const[key,value]of Object.entries({w:w*s,h:h*s,x:(project.width-w*s)/2,y:(project.height-h*s)/2}))applyAnimated(c,key,value);changed()}click('fitClip',()=>frame(false));click('fillClip',()=>frame(true));if(c.type!=='text')click('cropClip',openCrop);$('inspector').querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{checkpoint();const filter=Object.assign({brightness:100,contrast:100,saturate:100,blur:0,hue:0,grayscale:0,sepia:0},({bw:{grayscale:100,contrast:115},vintage:{sepia:55,saturate:75,contrast:90},vivid:{saturate:150,contrast:115},cool:{blur:2,brightness:110,contrast:90}})[b.dataset.filter]||{});for(const[key,value]of Object.entries(filter))applyAnimated(c,key,value);changed()})}wireCompositing(c);wireEffects(c);wireKeyframes(c);if(project.lanes.find(l=>l.id===c.layer)?.locked)$('inspector').querySelectorAll('[data-prop],[data-clip-db],[data-grade],#gradeLUT,[data-text-style],[data-text-motion],[data-transition],[data-mask],[data-chroma],[data-key-time],[data-key-ease],button').forEach(input=>input.disabled=true);function moveLane(direction){const lanes=project.lanes.filter(l=>l.kind===(c.type==='audio'?'audio':'video')).sort((a,b)=>laneRank(project,a.id)-laneRank(project,b.id)),index=lanes.findIndex(l=>l.id===c.layer),next=lanes[index+direction];if(next&&!next.locked){assertLaneSpace(project,[{...c,layer:next.id}]);checkpoint();c.layer=next.id;selectedLane=c.layer;changed()}}click('layerUp',()=>moveLane(1));click('layerDown',()=>moveLane(-1));focusVideoInspector()}
let previewHover=false,rotationDragging=false;
const rotateButton=$('previewRotate');$('previewResize')?.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const ev=new PointerEvent('pointerdown',{pointerId:e.pointerId,pointerType:e.pointerType,isPrimary:e.isPrimary,clientX:e.clientX,clientY:e.clientY,button:0,buttons:e.buttons,bubbles:true,cancelable:true});ev.dpResize=true;canvas.dispatchEvent(ev)});
function mobileEditor(){return window.KitMobile?.enabled??(window.innerWidth<=900)}
function touchControls(){return mobileEditor()||(globalThis.matchMedia?.('(hover: none)').matches&&window.innerWidth<1200)}
const resizeButton=$('previewResize');
/* The green corner square is drawn on the canvas, so it vanishes when the corner lies outside the video. Mirror it with a real button that is held inside the preview stage instead. */
function updateResizeHandle(){const b=resizeButton;if(!b)return;const c=current(),lane=c&&project.lanes.find(l=>l.id===c.layer);if(!c||c.type==='audio'||!previewActiveAt(c,time)||lane?.locked||lane?.hidden||exporting){b.hidden=true;return}const s=sampleClip(c,time-c.start),r=canvas.getBoundingClientRect(),stage=$('stage'),sr=stage.getBoundingClientRect();if(!r.width||!sr.width){b.hidden=true;return}const a=s.rotation*Math.PI/180,cx=s.x+s.w/2,cy=s.y+s.h/2,px=cx+Math.cos(a)*s.w/2-Math.sin(a)*s.h/2,py=cy+Math.sin(a)*s.w/2+Math.cos(a)*s.h/2;if(px>=0&&px<=project.width&&py>=0&&py<=project.height){b.hidden=true;return}const half=mobileEditor()?22:11,scaleX=(stage.clientWidth||sr.width)/sr.width,scaleY=(stage.clientHeight||sr.height)/sr.height,sx=r.left+px*r.width/project.width,sy=r.top+py*r.height/project.height;b.style.left=clamp((sx-sr.left)*scaleX,half,(stage.clientWidth||sr.width)-half)+'px';b.style.top=clamp((sy-sr.top)*scaleY,half,(stage.clientHeight||sr.height)-half)+'px';b.setAttribute('aria-label','Resize '+c.name);b.hidden=false}
function updateRotationHandle(){updateResizeHandle();const c=current(),lane=c&&project.lanes.find(l=>l.id===c.layer);if(!c||c.type==='audio'||!previewActiveAt(c,time)||lane?.locked||lane?.hidden||exporting||(!previewHover&&!rotationDragging&&!touchControls()&&document.activeElement!==rotateButton)){rotateButton.hidden=true;return}const s=sampleClip(c,time-c.start),r=canvas.getBoundingClientRect(),stage=$('stage'),sr=stage.getBoundingClientRect();if(!r.width||!sr.width){rotateButton.hidden=true;return}const a=s.rotation*Math.PI/180,cx=s.x+s.w/2,cy=s.y+s.h/2,screenX=r.left+(cx+Math.sin(a)*s.h/2)*r.width/project.width+Math.sin(a)*28,screenY=r.top+(cy-Math.cos(a)*s.h/2)*r.height/project.height-Math.cos(a)*28,scaleX=(stage.clientWidth||sr.width)/sr.width,scaleY=(stage.clientHeight||sr.height)/sr.height;rotateButton.style.left=clamp((screenX-sr.left)*scaleX,22,(stage.clientWidth||sr.width)-22)+'px';rotateButton.style.top=clamp((screenY-sr.top)*scaleY,22,(stage.clientHeight||sr.height)-22)+'px';rotateButton.setAttribute('aria-label','Rotate '+c.name+' · '+Math.round(s.rotation)+' degrees');rotateButton.hidden=false}
canvas.addEventListener('pointermove',e=>{if(rotationDragging)return;const c=current();if(!c||c.type==='audio')return;const p=point(e),s=sampleClip(c,time-c.start),a=-s.rotation*Math.PI/180,dx=p.x-s.x-s.w/2,dy=p.y-s.y-s.h/2;previewHover=Math.abs(dx*Math.cos(a)-dy*Math.sin(a))<=s.w/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a))<=s.h/2;updateRotationHandle()});
canvas.addEventListener('pointerleave',e=>{if(e.relatedTarget!==rotateButton&&!rotationDragging){previewHover=false;updateRotationHandle()}});rotateButton.addEventListener('pointerenter',()=>{previewHover=true;updateRotationHandle()});$('stage').addEventListener('pointerleave',()=>{if(!rotationDragging){previewHover=false;updateRotationHandle()}});rotateButton.addEventListener('focus',()=>updateRotationHandle());
rotateButton.addEventListener('pointerdown',e=>{if(e.button!==0||exporting||rotationDragging)return;const primary=current(),clips=activeSelection().filter(c=>c.type!=='audio');if(!primary||!clips.length||clips.some(c=>project.lanes.find(l=>l.id===c.layer)?.locked))return;e.preventDefault();e.stopPropagation();pause();const originals=new Map(clips.map(c=>[c.id,clone(c)])),samples=new Map(clips.map(c=>[c.id,clone(sampleClip(c,time-c.start))])),anchor=samples.get(primary.id),center={x:anchor.x+anchor.w/2,y:anchor.y+anchor.h/2},start=point(e),before=clone(project);let previous=Math.atan2(start.y-center.y,start.x-center.x),total=0,moved=false,finished=false;rotationDragging=true;rotateButton.setPointerCapture(e.pointerId);
 const move=ev=>{if(ev.pointerId!==e.pointerId)return;ev.preventDefault();const p=point(ev),angle=Math.atan2(p.y-center.y,p.x-center.x);let delta=angle-previous;while(delta>Math.PI)delta-=Math.PI*2;while(delta< -Math.PI)delta+=Math.PI*2;previous=angle;total+=delta;let degrees=total*180/Math.PI*inputSensitivity('previewRotateSensitivity');if((window.KitSnap?.enabled($('previewSnap').checked,ev)??($('previewSnap').checked!==!!ev.altKey)))degrees=Math.round((anchor.rotation+degrees)/30)*30-anchor.rotation;if(Math.abs(degrees)<.15&&!moved)return;moved=true;const rad=degrees*Math.PI/180;for(const c of clips){const s=samples.get(c.id),dx=s.x+s.w/2-center.x,dy=s.y+s.h/2-center.y;applyDrag(c,originals.get(c.id),{rotation:s.rotation+degrees,x:center.x+dx*Math.cos(rad)-dy*Math.sin(rad)-s.w/2,y:center.y+dx*Math.sin(rad)+dy*Math.cos(rad)-s.h/2})}draw();status('Rotation '+(anchor.rotation+degrees).toFixed(1)+'° · '+((window.KitSnap?.enabled($('previewSnap').checked,ev)??($('previewSnap').checked!==!!ev.altKey))?'30° snapping':'Free rotation'))};
 const finish=(cancel=false)=>{if(finished)return;finished=true;rotationDragging=false;rotateButton.removeEventListener('pointermove',move);rotateButton.removeEventListener('pointerup',up);rotateButton.removeEventListener('pointercancel',cancelDrag);rotateButton.removeEventListener('lostpointercapture',cancelDrag);document.removeEventListener('keydown',escape,true);if(rotateButton.hasPointerCapture?.(e.pointerId))rotateButton.releasePointerCapture(e.pointerId);if(cancel){for(const c of clips)Object.assign(c,originals.get(c.id));draw();renderInspector();status('Rotation cancelled.')}else if(moved){editRevision++;history.push(before);changed()}else updateRotationHandle()};const up=()=>finish(),cancelDrag=()=>finish(true),escape=ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();finish(true)}};rotateButton.addEventListener('pointermove',move);rotateButton.addEventListener('pointerup',up);rotateButton.addEventListener('pointercancel',cancelDrag);rotateButton.addEventListener('lostpointercapture',cancelDrag);document.addEventListener('keydown',escape,true);
});
function resetPreviewRotation(e){e.preventDefault();e.stopPropagation();const c=current();if(rotationDragging||exporting||!c||c.type==='audio'||!previewActiveAt(c,time)||project.lanes.find(l=>l.id===c.layer)?.locked)return;pause();if(Math.abs(sampleClip(c,time-c.start).rotation)<.000001)return;checkpoint();applyAnimated(c,'rotation',0);changed();status('Rotation reset to 0°')}
rotateButton.addEventListener('dblclick',safe(resetPreviewRotation));
rotateButton.addEventListener('keydown',safe(e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key)||rotationDragging)return;e.preventDefault();e.stopPropagation();const c=current();requireUnlocked(c);if(!c)return;checkpoint();const angle=sampleClip(c,time-c.start).rotation,direction=e.key==='ArrowRight'?1:-1,snap=(window.KitSnap?.enabled($('previewSnap').checked,e)??($('previewSnap').checked!==!!e.altKey));applyAnimated(c,'rotation',snap?(direction>0?Math.floor((angle+.000001)/30)+1:Math.ceil((angle-.000001)/30)-1)*30:angle+direction);changed()}));

function point(e,target=canvas){const r=target.getBoundingClientRect();return{x:(e.clientX-r.left)*(target===canvas?project.width:target.width)/r.width,y:(e.clientY-r.top)*(target===canvas?project.height:target.height)/r.height}}
let finishPreviewDrag=null,previewPinch=null,pinchConsumed=false;
const previewTouches=new Map();
function finishPreviewPinch(cancel=false){if(!previewPinch)return;const state=previewPinch;previewPinch=null;if(cancel){for(const c of state.clips)Object.assign(c,state.originals.get(c.id));draw();renderInspector()}else if(state.moved){editRevision++;history.push(state.before);changed()}else draw()}
canvas.addEventListener('pointermove',e=>{if(!previewTouches.has(e.pointerId))return;previewTouches.set(e.pointerId,point(e));if(!pinchConsumed)return;e.preventDefault();e.stopImmediatePropagation();if(!previewPinch)return;const state=previewPinch,[a,b]=[...previewTouches.values()];if(!a||!b)return;const distance=Math.hypot(a.x-b.x,a.y-b.y),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};let factor=clamp(distance/state.distance,state.minFactor,state.maxFactor);const angle=Math.atan2(b.y-a.y,b.x-a.x);let delta=angle-state.previousAngle;while(delta>Math.PI)delta-=Math.PI*2;while(delta< -Math.PI)delta+=Math.PI*2;state.previousAngle=angle;state.totalAngle+=delta;mid.x=state.mid.x+(mid.x-state.mid.x)*inputSensitivity('previewPanSensitivity');mid.y=state.mid.y+(mid.y-state.mid.y)*inputSensitivity('previewPanSensitivity');let degrees=state.totalAngle*180/Math.PI*inputSensitivity('previewRotateSensitivity');if((window.KitSnap?.enabled($('previewSnap').checked,e)??($('previewSnap').checked!==!!e.altKey)))degrees=Math.round((state.anchorRotation+degrees)/30)*30-state.anchorRotation;if(!state.moved&&Math.abs(factor-1)<.005&&Math.abs(degrees)<.15&&Math.hypot(mid.x-state.mid.x,mid.y-state.mid.y)<2)return;state.moved=true;const rad=degrees*Math.PI/180;for(const c of state.clips){const v=state.samples.get(c.id),dx=(v.x+v.w/2-state.mid.x)*factor,dy=(v.y+v.h/2-state.mid.y)*factor;applyDrag(c,state.originals.get(c.id),{x:mid.x+dx*Math.cos(rad)-dy*Math.sin(rad)-v.w*factor/2,y:mid.y+dx*Math.sin(rad)+dy*Math.cos(rad)-v.h*factor/2,w:v.w*factor,h:v.h*factor,rotation:v.rotation+degrees})}previewGuides={x:null,y:null};draw();status('Scale '+Math.round(factor*100)+'% · Rotation '+(state.anchorRotation+degrees).toFixed(1)+'°')});
function endPreviewTouch(e){if(!previewTouches.has(e.pointerId))return;previewTouches.delete(e.pointerId);if(pinchConsumed){e.preventDefault();e.stopImmediatePropagation();finishPreviewPinch(e.type==='pointercancel'||e.type==='lostpointercapture');if(!previewTouches.size)pinchConsumed=false}}
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,endPreviewTouch);
canvas.addEventListener('pointerdown',e=>{
 if(exporting||rotationDragging||e.button!==0)return;
 if(e.pointerType==='touch'){previewTouches.set(e.pointerId,point(e));canvas.setPointerCapture(e.pointerId);if(previewTouches.size>=2){e.preventDefault();if(pinchConsumed)return;finishPreviewDrag?.();const clips=activeSelection().filter(c=>c.type!=='audio'&&previewActiveAt(c,time));pinchConsumed=true;if(!clips.length||clips.some(c=>project.lanes.find(l=>l.id===c.layer)?.locked))return;pause();const [a,b]=[...previewTouches.values()],samples=new Map(clips.map(c=>[c.id,clone(sampleClip(c,time-c.start))]));previewPinch={clips,samples,originals:new Map(clips.map(c=>[c.id,clone(c)])),before:clone(project),mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),previousAngle:Math.atan2(b.y-a.y,b.x-a.x),totalAngle:0,anchorRotation:samples.get(current()?.id)?.rotation??samples.values().next().value.rotation,minFactor:Math.max(...[...samples.values()].map(v=>Math.max(1/v.w,1/v.h))),maxFactor:Math.min(...[...samples.values()].map(v=>Math.min(20000/v.w,20000/v.h))),moved:false};return}if(pinchConsumed)return;}
 if(exporting||rotationDragging||e.button!==0)return;e.preventDefault();pause();const p=point(e),candidates=visualClips.filter(c=>previewActiveAt(c,time)&&!project.lanes.find(l=>l.id===c.layer)?.locked&&!project.lanes.find(l=>l.id===c.layer)?.hidden).sort((a,b)=>laneRank(project,b.layer)-laneRank(project,a.layer)||b.start-a.start||(a.transition?.fromId===b.id?-1:b.transition?.fromId===a.id?1:0));
 function local(c){c=sampleClip(c,time-c.start);const a=-c.rotation*Math.PI/180,dx=p.x-c.x-c.w/2,dy=p.y-c.y-c.h/2;return{x:Math.cos(a)*dx-Math.sin(a)*dy,y:Math.sin(a)*dx+Math.cos(a)*dy}}
 let c=current(),v=c&&local(c),handle=(mobileEditor()?28:16)*project.width/canvas.getBoundingClientRect().width,resize=c&&!project.lanes.find(l=>l.id===c.layer)?.locked&&previewActiveAt(c,time)&&c.type!=='audio'&&(e.dpResize===true||Math.abs(v.x-sampleClip(c,time-c.start).w/2)<handle&&Math.abs(v.y-sampleClip(c,time-c.start).h/2)<handle);
 if(!resize)c=candidates.find(c=>{const l=local(c),s=sampleClip(c,time-c.start);return Math.abs(l.x)<=s.w/2&&Math.abs(l.y)<=s.h/2});
 if(!c){selected=null;selectionIds.clear();changedSelection();return}if(e.shiftKey||e.ctrlKey||e.metaKey||(mobileEditor()&&mobileMultiSelect)){select(c.id,true);return}const wasSelected=isSelected(c.id);if(!wasSelected)select(c.id);else{selected=c.id;renderInspector()}
 const clips=activeSelection().filter(c=>c.type!=='audio');if(clips.some(c=>project.lanes.find(l=>l.id===c.layer)?.locked))return;
 const originals=new Map(clips.map(c=>[c.id,clone(c)])),samples=new Map(clips.map(c=>[c.id,clone(sampleClip(c,time-c.start))])),anchor=samples.get(c.id),others=visualClips.filter(x=>!originals.has(x.id)&&previewActiveAt(x,time)&&!project.lanes.find(l=>l.id===x.layer)?.hidden).map(x=>sampleClip(x,time-x.start));let moved=false;const dragBounds=canvas.getBoundingClientRect(),unitsX=project.width/dragBounds.width,unitsY=project.height/dragBounds.height;canvas.setPointerCapture(e.pointerId);
 const move=ev=>{if(ev.pointerId!==e.pointerId)return;ev.preventDefault();const gain=resize?1:inputSensitivity('previewPanSensitivity'),dx=(ev.clientX-e.clientX)*unitsX*gain,dy=(ev.clientY-e.clientY)*unitsY*gain;if(Math.abs(dx)+Math.abs(dy)<2&&!moved)return;if(!moved){checkpoint();moved=true}previewGuides={x:null,y:null};const enabled=(window.KitSnap?.enabled($('previewSnap').checked,ev)??($('previewSnap').checked!==!!ev.altKey));
  if(resize){const angle=-anchor.rotation*Math.PI/180,delta=Math.cos(angle)*dx-Math.sin(angle)*dy;let factor=clamp((anchor.w+delta)/anchor.w,.02,20);if(enabled&&Math.abs(anchor.rotation%360)<.01){const raw={...anchor,w:anchor.w*factor,h:anchor.h*factor},snapped=snapPreviewRect(raw,project,others,8*project.width/canvas.getBoundingClientRect().width,true);if(snapped.guides.x!==null){factor=snapped.w/anchor.w;previewGuides.x=snapped.guides.x}else if(snapped.guides.y!==null){factor=snapped.h/anchor.h;previewGuides.y=snapped.guides.y}}factor=clamp(factor,.02,20);for(const item of clips){const s=samples.get(item.id);applyDrag(item,originals.get(item.id),{x:anchor.x+(s.x-anchor.x)*factor,y:anchor.y+(s.y-anchor.y)*factor,w:Math.min(20000,s.w*factor),h:Math.min(20000,s.h*factor)})}}
  else{let x=anchor.x+dx,y=anchor.y+dy;if(enabled){const snapped=snapPreviewRect({...anchor,x,y},project,others,8*project.width/canvas.getBoundingClientRect().width);x=snapped.x;y=snapped.y;previewGuides=snapped.guides}for(const item of clips){const s=samples.get(item.id);applyDrag(item,originals.get(item.id),{x:Math.round(s.x+x-anchor.x),y:Math.round(s.y+y-anchor.y)})}}draw()};
 const end=ev=>{if(ev&&ev.pointerId!==e.pointerId)return;finishPreviewDrag=null;canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',end);canvas.removeEventListener('pointercancel',end);previewGuides={x:null,y:null};if(ev?.type==='pointercancel')for(const item of clips)Object.assign(item,originals.get(item.id));if(moved)changed();else if(ev?.type==='pointerup'&&wasSelected&&!resize)select(c.id,true);else draw()};finishPreviewDrag=()=>end();canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',end);
});
let cropRect,cropAsset,cropClip;
function drawCrop(){if(!cropAsset)return;const ca=$('cropCanvas'),cx=ca.getContext('2d'),src=cropAsset.type==='image'?cropAsset.image:mediaFor(cropClip)?.element;if(!src||src.readyState<2&&cropAsset.type!=='image')return;cx.clearRect(0,0,ca.width,ca.height);cx.drawImage(src,0,0,ca.width,ca.height);const scale=ca.width/cropAsset.width,r=cropRect;cx.fillStyle='#0009';cx.fillRect(0,0,ca.width,r.y*scale);cx.fillRect(0,(r.y+r.h)*scale,ca.width,ca.height-(r.y+r.h)*scale);cx.fillRect(0,r.y*scale,r.x*scale,r.h*scale);cx.fillRect((r.x+r.w)*scale,r.y*scale,ca.width-(r.x+r.w)*scale,r.h*scale);cx.strokeStyle='#a6e22e';cx.lineWidth=2;cx.strokeRect(r.x*scale,r.y*scale,r.w*scale,r.h*scale);$('cropInfo').textContent=`${Math.round(r.w)} × ${Math.round(r.h)} at ${Math.round(r.x)}, ${Math.round(r.y)}`}
async function openCrop(){pause();cropClip=current();cropAsset=sourceAsset(cropClip);if(!cropAsset)throw Error('Relink the source file first.');if(cropAsset.type==='video'){const m=mediaFor(cropClip).element;await waitMedia(m);if(m.readyState<2)throw Error('Wait for the video to load.')}cropRect=clone(cropClip.crop);const ca=$('cropCanvas');ca.width=Math.min(1000,cropAsset.width);ca.height=Math.round(ca.width*cropAsset.height/cropAsset.width);$('cropDialog').showModal();drawCrop()}
$('cropCanvas').addEventListener('pointerdown',e=>{const ca=$('cropCanvas'),p=point(e,ca),scale=cropAsset.width/ca.width;ca.setPointerCapture(e.pointerId);const move=ev=>{const q=point(ev,ca);cropRect={x:clamp(Math.min(p.x,q.x)*scale,0,cropAsset.width-1),y:clamp(Math.min(p.y,q.y)*scale,0,cropAsset.height-1),w:1,h:1};cropRect.w=clamp(Math.abs(q.x-p.x)*scale,1,cropAsset.width-cropRect.x);cropRect.h=clamp(Math.abs(q.y-p.y)*scale,1,cropAsset.height-cropRect.y);drawCrop()};const end=()=>{ca.removeEventListener('pointermove',move);ca.removeEventListener('pointerup',end);ca.removeEventListener('pointercancel',end)};ca.addEventListener('pointermove',move);ca.addEventListener('pointerup',end);ca.addEventListener('pointercancel',end)});
click('applyCrop',()=>{checkpoint();cropClip.crop=Object.fromEntries(Object.entries(cropRect).map(([k,v])=>[k,Math.round(v)]));cropClip.crop.w=Math.max(1,Math.min(cropAsset.width-cropClip.crop.x,cropClip.crop.w));cropClip.crop.h=Math.max(1,Math.min(cropAsset.height-cropClip.crop.y,cropClip.crop.h));cropClip.h=cropClip.w*cropClip.crop.h/cropClip.crop.w;$('cropDialog').close();changed()});click('resetCrop',()=>{cropRect={x:0,y:0,w:cropAsset.width,h:cropAsset.height};drawCrop()});
function waitMedia(e){if(e.readyState>=2&&!e.seeking)return Promise.resolve();return new Promise((resolve,reject)=>{let timeout;function done(){if(e.readyState>=2&&!e.seeking){clear();resolve()}}function clear(){clearTimeout(timeout);e.removeEventListener('loadeddata',done);e.removeEventListener('seeked',done);e.removeEventListener('canplay',done);e.removeEventListener('error',fail)}function fail(){clear();reject(Error('Media could not be prepared. Use a browser-supported file.'))}timeout=setTimeout(fail,20000);e.addEventListener('loadeddata',done);e.addEventListener('seeked',done);e.addEventListener('canplay',done);e.addEventListener('error',fail)})}
click('play',()=>playing?pause():play());click('toStart',()=>seek(0));click('frameBack',()=>{pause();seek((Math.round(time*sequenceRate())-1)/sequenceRate())});click('frameForward',()=>{pause();seek((Math.round(time*sequenceRate())+1)/sequenceRate())});$('scrubber').oninput=e=>seek(+e.target.value);$('monitor').oninput=e=>{if(monitorGain)monitorGain.gain.value=+e.target.value};click('snapshot',async()=>{
 const button=$('snapshot');
 if(exporting||switchingProject||button.disabled)return;
 pause();
 const owner=project,at=time,frames=new Map(),videos=[];
 const name=filename()+'-frame.png';
 button.disabled=true;
 try{
  const clips=visualClips.filter(c=>c.type==='video'&&previewActiveAt(c,at)&&!owner.lanes.find(l=>l.id===c.layer)?.hidden);
  await Promise.all(clips.map(async base=>{
   const c=sampleClip(base,at-base.start),asset=sourceAsset(c);
   if(!asset)return;
   const video=document.createElement('video');
   videos.push(video);
   video.preload='auto';
   video.muted=true;
   video.src=asset.url;
   await waitMedia(video);
   video.currentTime=Math.max(0,Math.min(asset.duration-.001,c.in+(at-c.start)*c.speed));
   await waitMedia(video);
   frames.set(c.id,video);
  }));
  if(owner!==project||exporting||switchingProject)throw Error('The project changed. Save the frame again.');
  const frame=document.createElement('canvas'),previousTime=time;
  try{time=at;draw(frame,frames)}finally{time=previousTime}
  frame.toBlob(blob=>{if(blob)download(blob,name);else status('Could not save this frame.',true)},'image/png');
 }finally{
  for(const video of videos){video.removeAttribute('src');video.load()}
  button.disabled=false;
 }
});
click('proxySettings',()=>$('proxySettingsDialog').showModal());
click('undo',()=>{pause();project=history.undo(project);time=Math.min(time,projectDuration(project));changed()});click('redo',()=>{pause();project=history.redo(project);changed()});click('split',()=>{pause();requireUnlocked();if(!current())throw Error('Select a clip first.');if(time<=current().start+.03||time>=endOf(current())-.03)throw Error('Place the playhead inside the selected clip.');checkpoint();selected=splitClip(project,selected,$('snap').checked?frameTime(time):time);changed()});click('duplicate',()=>{if(activeSelection().length>1){const items=activeSelection(),next=clone(project),clips=pasteClipSelection(next,copyClipSelection(project,items.map(c=>c.id)),Math.max(...items.map(endOf)));checkpoint();project=next;selectionIds=new Set(clips.map(c=>c.id));selected=clips.at(-1).id;changed();return}const c=current();if(!c)return;requireUnlocked(c);checkpoint();const d=clone(c);d.id=uniqueId();d.start=endOf(c);d.name=c.name+' copy';delete d.transition;d.start=freeClipStart(project,d);project.clips.push(d);selected=d.id;time=d.start;changed();revealTime(time)});function erase(ripple){const clips=activeSelection();if(!clips.length)return;const test=clone(project),removed=removeClipSelection(test,clips.map(c=>c.id),ripple);pause();checkpoint();project=test;removed.forEach(releaseMedia);selected=null;selectionIds.clear();time=Math.min(time,projectDuration(project));changed()}click('delete',()=>erase(false));click('ripple',()=>erase(true));click('addText',()=>{pause();checkpoint();const lane=laneFor('text',true),c=makeClip(null,project,time,lane.id);selectedLane=lane.id;c.w=project.width*.8;c.h=project.height*.25;c.x=project.width*.1;c.y=project.height*.375;c.start=freeClipStart(project,c);project.clips.push(c);selected=c.id;changed()});
$('mediaInput').addEventListener('change',safe(async e=>{const input=e.target;try{await importVideoFiles(input.files)}finally{input.value=''}}));$('videoProjectMedia').addEventListener('change',safe(async e=>{
  const input=e.target;
  try{
    if(!input.files.length)return;
    if(mobileEditor()&&mobilePanel!=='media')setMobilePanel('media');
    await importVideoFiles(input.files);
  }finally{input.value=''}
}));
const isDeviceFileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
window.addEventListener('dragover',e=>{
 if(!isDeviceFileDrag(e))return;
 e.preventDefault();
 e.dataTransfer.dropEffect='copy';
 $('dropzone').classList.add('dragover');
},true);
window.addEventListener('dragleave',e=>{
 if(!e.relatedTarget)$('dropzone').classList.remove('dragover');
});
window.addEventListener('drop',safe(async e=>{
 const files=e.dataTransfer?.files;
 if(!files?.length&&!isDeviceFileDrag(e))return;
 e.preventDefault();
 e.stopPropagation();
 $('dropzone').classList.remove('dragover');
 if(!files?.length)return;
 const sources=[];
 for(const file of files){
  if(videoProjectFile(file)){
   if($('importProjectDialog').open)$('importProjectDialog').close();
   if($('mobileProjectDialog').open)$('mobileProjectDialog').close();
   await safe(importVideoProjectFile)(file);
  }else sources.push(file);
 }
 if(sources.length)await importVideoFiles(sources);
}),true);
const isFontFile=file=>/\.(ttf|otf|woff2?)$/i.test(file.name);
async function importVideoFiles(files,{applyFont=false,targetId,strict=false}={}){
 const media=Array.from(files).filter(file=>!isFontFile(file)),fonts=Array.from(files).filter(isFontFile);
 if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 if(media.length)await importFiles(media,strict);
 if(!fonts.length)return;
 importing=true;
 const owner=project;
 checkpoint();
 const errors=[];
 try{
  for(const file of fonts){
   try{
    const missing=project.fonts.find(font=>font.name===file.name&&!loadedFaces.has(font.id));
    const font=await loadFont(file,missing?.id,missing?.family);
    if(project!==owner)return;
    if(!missing)project.fonts.push(font);
    const target=applyFont&&project.clips.find(clip=>clip.id===targetId);
    if(target?.type==='text'&&!project.lanes.find(lane=>lane.id===target.layer)?.locked)target.font=font.family;
   }catch{errors.push(file.name)}
  }
  changed();
  status(errors.length?'Could not read fonts: '+errors.join(', '):'Custom fonts loaded.',!!errors.length);
 }finally{importing=false}
}
$('fontInput').addEventListener('cancel',()=>{delete $('fontInput').dataset.clipTarget});
$('fontInput').addEventListener('change',safe(async event=>{
 const input=event.target,files=Array.from(input.files),targetId=input.dataset.clipTarget||current()?.id;
 delete input.dataset.clipTarget;
 input.value='';
 await importVideoFiles(files,{applyFont:true,targetId});
}));
$('projectName').onchange=()=>{checkpoint();project.name=$('projectName').value.trim()||'Untitled film';changed(false)};$('background').onchange=()=>{checkpoint();project.background=$('background').value;changed(false)};$('preset').onchange=()=>{if($('preset').value==='custom'){openCanvasSize();return}const [w,h]=$('preset').value.split('x').map(Number);resizeCanvas(w,h)};
$('timelineScroll').addEventListener('scroll',()=>{if(!timelineDragging&&!scrollPaint)scrollPaint=requestAnimationFrame(()=>{scrollPaint=0;renderTimeline()})});function syncTimelineZoom(){const percent=Math.round(px/60*100);$('timelineZoomValue').textContent=percent+'%';$('zoom').setAttribute('aria-valuetext',percent+' percent')}syncTimelineZoom();$('zoom').oninput=()=>{const scroll=$('timelineScroll'),center=(scroll.scrollLeft+Math.max(0,scroll.clientWidth-155)/2)/px;px=+$('zoom').value;syncTimelineZoom();renderTimeline();scroll.scrollLeft=Math.max(0,center*px-Math.max(0,scroll.clientWidth-155)/2)};click('fitTimeline',()=>{px=clamp(($('timelineScroll').clientWidth-180)/Math.max(12,projectDuration(project)),15,160);$('zoom').value=px;syncTimelineZoom();renderTimeline()});
const timelineViewport=$('timelineScroll');
function timelineTouchGeometry(touches){const [a,b]=touches,r=timelineViewport.getBoundingClientRect(),scale=r.width/(timelineViewport.clientWidth||r.width||1);return{distance:Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),x:((a.clientX+b.clientX)/2-r.left)/(scale||1)}}
timelineViewport.addEventListener('touchstart',e=>{if(e.touches.length<2||exporting)return;e.preventDefault();if(timelinePinch)return;timelineGestureConsumed=true;cancelTimelineDrag?.();const g=timelineTouchGeometry(e.touches);timelinePinch={distance:g.distance,zoom:px,x:g.x,time:Math.max(0,(timelineViewport.scrollLeft+g.x-155)/px)}},{passive:false});
timelineViewport.addEventListener('touchmove',e=>{if(!timelinePinch||e.touches.length<2)return;e.preventDefault();const g=timelineTouchGeometry(e.touches);px=clamp(timelinePinch.zoom*g.distance/timelinePinch.distance,15,240);$('zoom').value=px;syncTimelineZoom();renderTimeline();timelineViewport.scrollLeft=Math.max(0,timelinePinch.time*px+155-(timelinePinch.x+(g.x-timelinePinch.x)*inputSensitivity('timelinePanSensitivity')))},{passive:false});
function endTimelinePinch(e){if(e.touches.length<2)timelinePinch=null;if(!e.touches.length)timelineGestureConsumed=false}
timelineViewport.addEventListener('touchend',endTimelinePinch);timelineViewport.addEventListener('touchcancel',endTimelinePinch);

// Native scrolling at 100%; controlled touch scrolling at customized sensitivity.
let timelinePanTouch=null;
function syncPanSensitivity(){timelineViewport.classList.toggle('sensitive-pan',inputSensitivity('timelinePanSensitivity')!==1)}
window.addEventListener('kit-settings',syncPanSensitivity);syncPanSensitivity();
timelineViewport.addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey||inputSensitivity('timelinePanSensitivity')===1||e.target.closest('input,select'))return;e.preventDefault();const unit=e.deltaMode===1?16:e.deltaMode===2?timelineViewport.clientWidth:1,gain=inputSensitivity('timelinePanSensitivity');timelineViewport.scrollLeft+=(e.shiftKey&&!e.deltaX?e.deltaY:e.deltaX)*unit*gain;if(!e.shiftKey)timelineViewport.scrollTop+=e.deltaY*unit*gain},{passive:false});
timelineViewport.addEventListener('touchstart',e=>{timelinePanTouch=null;if(e.touches.length!==1||exporting||inputSensitivity('timelinePanSensitivity')===1||e.target.closest('button,input,select,#ruler,[data-lane-drag]')||document.body.classList.contains('mobile-move-clips')&&e.target.closest('.clip'))return;const t=e.touches[0],r=timelineViewport.getBoundingClientRect();timelinePanTouch={id:t.identifier,x:t.clientX,y:t.clientY,left:timelineViewport.scrollLeft,top:timelineViewport.scrollTop,scale:r.width/(timelineViewport.clientWidth||r.width||1)}},{passive:true});
timelineViewport.addEventListener('touchmove',e=>{if(!timelinePanTouch||e.touches.length!==1||timelinePinch)return;const t=e.touches[0],g=timelinePanTouch;if(t.identifier!==g.id)return;e.preventDefault();const gain=inputSensitivity('timelinePanSensitivity')/(g.scale||1);timelineViewport.scrollLeft=Math.max(0,g.left+(g.x-t.clientX)*gain);timelineViewport.scrollTop=Math.max(0,g.top+(g.y-t.clientY)*gain)},{passive:false});
for(const type of ['touchend','touchcancel'])timelineViewport.addEventListener(type,()=>{timelinePanTouch=null});
timelineViewport.addEventListener('pointerdown',e=>{if(e.button!==1||exporting)return;e.preventDefault();const start={x:e.clientX,y:e.clientY,left:timelineViewport.scrollLeft,top:timelineViewport.scrollTop},r=timelineViewport.getBoundingClientRect(),scale=r.width/(timelineViewport.clientWidth||r.width||1);timelineViewport.setPointerCapture?.(e.pointerId);const move=ev=>{if(ev.pointerId!==e.pointerId)return;ev.preventDefault();const gain=inputSensitivity('timelinePanSensitivity')/(scale||1);timelineViewport.scrollLeft=Math.max(0,start.left+(start.x-ev.clientX)*gain);timelineViewport.scrollTop=Math.max(0,start.top+(start.y-ev.clientY)*gain)},end=ev=>{if(ev.pointerId!==e.pointerId)return;for(const type of ['pointerup','pointercancel','lostpointercapture'])timelineViewport.removeEventListener(type,end);timelineViewport.removeEventListener('pointermove',move)};timelineViewport.addEventListener('pointermove',move);for(const type of ['pointerup','pointercancel','lostpointercapture'])timelineViewport.addEventListener(type,end)});
$('ruler').onpointerdown=e=>{if(exporting||timelineGestureConsumed)return;e.preventDefault();seek(e.altKey||!$('snap').checked?(e.clientX-$('ruler').getBoundingClientRect().left)/(px*uiZoom()):frameTime((e.clientX-$('ruler').getBoundingClientRect().left)/(px*uiZoom())));const move=ev=>{if(ev.pointerId!==e.pointerId)return;seek(ev.altKey||!$('snap').checked?(ev.clientX-$('ruler').getBoundingClientRect().left)/(px*uiZoom()):frameTime((ev.clientX-$('ruler').getBoundingClientRect().left)/(px*uiZoom())))},end=()=>{cancelTimelineDrag=null;document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',end);document.removeEventListener('pointercancel',end)};cancelTimelineDrag=end;document.addEventListener('pointermove',move);document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end)};$('tracks').addEventListener('pointerdown',e=>{if(e.target.classList.contains('track'))seek((e.clientX-e.target.getBoundingClientRect().left)/(px*uiZoom()))});
function resetSession(){clearTimeout(saveTimer);stopSpeech();decodedAudioCache.clear();selectionIds.clear();clipClipboard=null;editRevision++;pendingRecovery=null;$('restoreSession').hidden=true;pause();$('downloadExport').hidden=true;$('exportPreview').pause();$('exportPreview').removeAttribute('src');exportURL=null;persistedAssets.clear();persistedFonts.clear();clearStoredMedia=true;for(const id of clipMedia.keys())releaseMedia(id);for(const a of assets.values())a.image?.close();assets.clear();objectURLs.forEach(u=>URL.revokeObjectURL(u));objectURLs.clear();for(const face of loadedFaces.values())document.fonts.delete(face);loadedFaces.clear();fontFiles.clear();selected=null;time=0;history=new EditHistory()}
async function newVideoProject(){if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');switchingProject=true;$('editorShell').inert=true;try{await keepCurrentProject();resetSession();projectId=uniqueId();project=createProject();changed();if(db)await persist();renderProjects();status('New project ready. Switch back using Projects on the left.')}finally{switchingProject=false;$('editorShell').inert=false}}click('saveProject',()=>{const data={...clone(project),note:'Media and fonts are not embedded. Re-add the original files to relink them. Browser autosave retains files on this device when available.'};download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),filename()+'.dinnerplate.json');status('Project instructions downloaded. Keep your original media and custom fonts for relinking.')});click('openProject',()=>$('projectInput').click());$('projectInput').addEventListener('change',importProjectInput);
async function openVideoInstructions(file){
  if(importing||exporting||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
  if(file.size>20000000)throw Error('Project instructions must be smaller than 20 MB.');
  const next=validateVideoProject(JSON.parse(await file.text()));
  switchingProject=true;$('editorShell').inert=true;
  try{
   await keepCurrentProject();const available=projectFiles(),availableFonts=projectFonts();
   resetSession();projectId=uniqueId();
   const files=next.assets.map(a=>{const match=available.find(x=>x.file.name===a.name&&x.file.size===a.size);return match?{...match,id:a.id}:null}).filter(Boolean);
   const fonts=next.fonts.map(f=>{const match=availableFonts.find(x=>x.file.name===f.name);return match?{...match,id:f.id}:null}).filter(Boolean);
   await restoreSaved({project:next,files,fonts,time:0},editRevision);changed();
   const missing=project.assets.filter(a=>!assets.has(a.id));status(missing.length?`${missing.length} media files need relinking. Add the original files in the media library; name and size must match.`:'Project opened in a new tab.');
  }finally{switchingProject=false;$('editorShell').inert=false}
}
for(const dialog of document.querySelectorAll('dialog')){dialog.querySelector('[data-close]').onclick=()=>{if(dialog.id==='exportDialog'&&exporting)return;dialog.close()};dialog.addEventListener('click',e=>{if(e.target===dialog&&!exporting)dialog.close()});dialog.addEventListener('cancel',e=>{if(exporting)e.preventDefault()})}click('helpBtn',()=>$('helpDialog').showModal());
document.addEventListener('keydown',e=>{if(exporting||switchingProject||rotationDragging||document.querySelector('dialog[open]')||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName))return;const mod=e.ctrlKey||e.metaKey;if(e.code==='Space'){e.preventDefault();safe(()=>playing?pause():play())()}else if(mod&&e.key.toLowerCase()==='a'){e.preventDefault();selectAllClips()}else if(mod&&['c','x','v'].includes(e.key.toLowerCase())){e.preventDefault();safe(()=>clipClipboardAction(e.key.toLowerCase(),e.shiftKey&&e.key.toLowerCase()==='v'))()}else if(mod&&e.key.toLowerCase()==='g'){e.preventDefault();safe(()=>setClipGroup(e.shiftKey))()}else if(mod&&e.key.toLowerCase()==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}else if(mod&&e.key.toLowerCase()==='d'){e.preventDefault();$('duplicate').click()}else if(mod&&e.key.toLowerCase()==='s'){e.preventDefault();$('saveProject').click()}else if(e.key.toLowerCase()==='s')$('split').click();else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();$('delete').click()}else if(e.key==='ArrowRight'){e.preventDefault();pause();seek(time+(e.shiftKey?1:1/30))}else if(e.key==='ArrowLeft'){e.preventDefault();pause();seek(time-(e.shiftKey?1:1/30))}});
const workerCalls=new Map();let requestId=0;
function startWorker(){if(worker)return;worker=new Worker('encoder-worker.js');worker.onmessage=e=>{const m=e.data;if(m.type==='phase'){if(exporting)messageExport(m.message,2);else status(m.message);return}if(m.type==='progress'){if(!exporting){status('Converting media locally… '+Math.round(clamp(m.progress||0,0,1)*100)+'%');return}messageExport('Encoding final file locally… '+Math.round(clamp(m.progress||0,0,1)*100)+'%',60+clamp(m.progress||0,0,1)*39);return}const task=workerCalls.get(m.id);if(task){workerCalls.delete(m.id);m.error?task.reject(Error(m.error)):task.resolve(m)}};worker.onerror=e=>{for(const task of workerCalls.values())task.reject(Error(e.message||'Local encoder failed to start.'));workerCalls.clear()}}
function workerCall(type,data,transfer=[]){startWorker();const id=++requestId;return new Promise((resolve,reject)=>{workerCalls.set(id,{resolve,reject});worker.postMessage({id,type,data},transfer)})}
function terminateWorker(reason='Export cancelled.'){worker?.terminate();worker=null;for(const task of workerCalls.values())task.reject(Error(reason));workerCalls.clear()}
function cancelExport(reason='Export cancelled. No files were uploaded.'){if(!exporting)return;cancellationReason=reason;exportAbort=true;pause();if(fastOutput)fastOutput.cancel().catch(()=>{});if(recording?.state==='recording')recording.stop();terminateWorker(reason);messageExport(reason,0)}
click('exportBtn',()=>{if(importing||proxyBusy||switchingProject)throw Error('Wait for local media processing to finish.');pause();$('exportFPS').value=String(sequenceRate());$('exportFrom').value='0';$('exportTo').value=String(projectDuration(project));$('exportDialog').showModal()});click('cancelExport',()=>cancelExport());
click('startExport',async()=>{if(exporting)return;if(importing||proxyBusy||switchingProject)throw Error('Wait for local media processing to finish.');if(!project.clips.length)throw Error('Add at least one clip before exporting.');const missing=project.clips.filter(c=>c.type!=='text'&&!assets.has(c.assetId));if(missing.length){messageExport('Relink missing media before export. Add the original files in the media library.');return}validateVideoProject(project);const missingFonts=project.fonts.filter(f=>project.clips.some(c=>c.type==='text'&&c.font===f.family)&&!loadedFaces.has(f.id));if(missingFonts.length){messageExport('Relink custom fonts before export: '+missingFonts.map(f=>f.name).join(', ')+'. Choose Upload a font in the text inspector or use ＋ Font in the media library.');return}let range,bitrates;try{range=exportRange();bitrates=exportBitrates()}catch(error){messageExport(error.message);return}if($('exportFormat').value==='png')return exportPNGSequence(range);if($('exportEngine').value!=='compat'){if(await acceleratedExport($('exportEngine').value==='auto',range,bitrates))return;}if(!window.MediaRecorder||!canvas.captureStream){messageExport('Your browser does not support canvas recording. Try a current desktop Chromium browser.');return}const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(m=>MediaRecorder.isTypeSupported(m));if(!mime){messageExport('This browser has no supported recording format.');return}window.DinnerVideoFilmstrip?.stop();const previousTime=time,format=$('exportFormat').value,fps=+$('exportFPS').value,quality=+$('exportQuality').value;let captureStream;captureRange=range;exportAbort=false;exporting=true;document.body.classList.add('exporting');$('startExport').disabled=true;$('cancelExport').disabled=false;$('downloadExport').hidden=true;$('exportPreview').hidden=true;$('exportPreview').pause();try{await ensureAudio();messageExport('Preparing local encoder…',1);await workerCall('load');if(exportAbort)throw Error('Export cancelled.');messageExport('Preparing source media…',5);pause();await prepareTitleFonts();await ensureAudio();for(const c of project.clips.filter(c=>['video','audio'].includes(c.type))){if(exportAbort)throw Error('Export cancelled.');const m=mediaFor(c);await waitMedia(m.element);if(Math.abs(m.element.currentTime-c.in)>.02){m.element.currentTime=c.in;await waitMedia(m.element)}}if(exportAbort)throw Error('Export cancelled.');time=range.start;syncMedia(true);for(const c of project.clips.filter(c=>['video','audio'].includes(c.type)&&activeAt(c,range.start)))await waitMedia(mediaFor(c).element);draw();captureStream=canvas.captureStream(fps);mixDestination.stream.getAudioTracks().forEach(t=>captureStream.addTrack(t.clone()));recording=new MediaRecorder(captureStream,{mimeType:mime,videoBitsPerSecond:Math.min(60000000,Math.max(3000000,bitrates.video*1.5,project.width*project.height*fps*.15)),audioBitsPerSecond:Math.max(192000,bitrates.audio)});const chunks=[];const captured=new Promise((resolve,reject)=>{recording.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recording.onerror=e=>reject(Error(e.error?.message||'Browser recording failed.'));recording.onstop=()=>resolve(new Blob(chunks,{type:mime}))});recording.start(500);playing=true;clock=performance.now()-range.start*1000;$('play').textContent='Ⅱ';syncMedia(true);messageExport('Capturing timeline locally in real time…',8);const intermediate=await captured;if(exportAbort)throw Error('Export cancelled.');captureStream.getTracks().forEach(t=>t.stop());if(!intermediate.size)throw Error('No video was captured.');messageExport('Encoding '+format.toUpperCase()+' locally. This may take several minutes…',60);const buffer=await intermediate.arrayBuffer();const output=await workerCall('encode',{buffer,format,fps,quality,duration:range.duration,videoBitrate:bitrates.video,audioBitrate:bitrates.audio},[buffer]);if(exportAbort)throw Error('Export cancelled.');if(exportURL)URL.revokeObjectURL(exportURL);exportURL=url(new Blob([output.buffer],{type:output.mime}));$('downloadExport').href=exportURL;$('downloadExport').download=filename()+'.'+format;$('downloadExport').hidden=false;if(format==='mp4'){$('exportPreview').src=exportURL;$('exportPreview').hidden=false}messageExport('Done. Your '+format.toUpperCase()+' is ready to download. '+(format==='mkv'?'Use a compatible player to preview MKV.':''),100)}catch(e){messageExport(exportAbort?cancellationReason:('Export failed: '+e.message+'. Try a shorter 720p project or a desktop Chromium browser.'),0)}finally{pause();if(recording?.state==='recording')recording.stop();recording=null;captureRange=null;captureStream?.getTracks().forEach(t=>t.stop());terminateWorker();exporting=false;document.body.classList.remove('exporting');$('startExport').disabled=false;$('cancelExport').disabled=true;time=Math.min(previousTime,projectDuration(project));syncMedia(true);draw();updatePlayhead();paintClipPosters()}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&exporting&&recording?.state==='recording')cancelExport('Capture stopped because the tab was hidden. Keep this tab visible during capture.');else if(document.hidden&&!exporting)pause()});
let lastPeakPaint=0;
function updateMasterMeter(now){if(!masterAnalyser||!peakScratch||now-lastPeakPaint<80)return;lastPeakPaint=now;
 paintPeak($('videoMasterMeter'),$('videoMasterPeak'),peakLevel({node:masterAnalyser,scratch:peakScratch}));
 for(const meter of $('tracks').querySelectorAll('[data-lane-peak]'))paintPeak(meter,null,peakLevel(laneAnalysers.get(Number(meter.dataset.lanePeak))));
 paintPeak($('videoClipPeak'),$('videoClipPeakValue'),peakLevel(clipMedia.get(selected)?.peakTap));
}
function loop(now){if(closed)return;const fps=exporting?+$('exportFPS').value:mobileEditor()?Math.min(24,Number(settings.previewFPS)||24):Number(settings.previewFPS)||30;if(now-lastFrameAt<1000/fps){requestAnimationFrame(loop);return}lastFrameAt=now;try{updateMasterMeter(now);if(playing){const duration=captureRange?.end??projectDuration(project);time=Math.min(duration,(now-clock)/1000);if(time>=duration){time=Math.max(0,duration-.001);syncMedia();draw();pause();if(exporting&&recording?.state==='recording')setTimeout(()=>{if(recording?.state==='recording')recording.stop()},80);else time=duration;updatePlayhead()}else{syncMedia();if(exporting&&recording?.state==='recording'&&now-lastTime>200){messageExport('Capturing timeline locally… '+Math.round((time-(captureRange?.start??0))/(captureRange?.duration??duration)*100)+'% · keep this tab visible',8+(time-(captureRange?.start??0))/(captureRange?.duration??duration)*50);lastTime=now}}}if(playing){draw();updatePlayhead()}}catch(e){status(e.message,true);if(exporting)cancelExport('Export stopped: '+e.message)}requestAnimationFrame(loop)}
function offerRecovery(saved){pendingRecovery=saved;$('restoreSession').hidden=false;$('saveState').textContent='● Recovery available';status('A saved project is available. Choose Restore saved project in the library to reopen it. Autosave is paused to protect that recovery.')}
async function restoreSaved(saved,revision){const next=validateVideoProject(clone(saved.project)),files=saved.files||await dbRead('media'),fonts=saved.fonts||await dbRead('fonts');if(editRevision!==revision){offerRecovery(saved);return}pause();projectId=saved.projectId||projectId;project=next;selected=null;time=Math.min(saved.time||0,projectDuration(project));pendingRecovery=null;$('restoreSession').hidden=true;refresh();for(const f of files){if(project!==next)return;const descriptor=next.assets.find(a=>a.id===f.id);if(!descriptor)continue;try{await loadAsset(f.file,f.id,descriptor,f.proxy,f.editProxy);if(!saved.files)persistedAssets.add(f.id)}catch(e){status(e.message,true)}}for(const f of fonts){if(project!==next)return;const descriptor=next.fonts.find(a=>a.id===f.id);if(!descriptor)continue;try{await loadFont(f.file,f.id,descriptor.family);if(!saved.fonts)persistedFonts.add(f.id)}catch{}}if(project!==next)return;refresh();rememberProject();$('saveState').textContent='● Restored from device';status('')}
async function init(){document.body.inert=false;document.body.classList.remove('exporting');try{refresh()}catch(e){status('Editor initialization: '+e.message,true)}requestAnimationFrame(loop);if(document.fonts?.load)Promise.allSettled(builtInTitleFonts.filter(font=>font!=='Noto Sans').map(font=>document.fonts.load('16px \"'+font+'\"'))).then(()=>draw());const revision=editRevision;dbReady=(async()=>{try{db=await openDB();const saved=await dbGet();if(saved?.project)await restoreSaved(saved,revision);const rows=await dbRead('session');for(const row of rows||[])if(row?.projectId&&row.project&&row.projectId!==projectId)workspace.set(row.projectId,row);rememberProject();const requested=new URLSearchParams(location.search).get("project");if(requested&&workspace.has(requested))await switchProject(requested)}catch(e){$('saveState').textContent='● Download project to save';window.KitStorage?.warn();$('storageInfo').textContent='Autosave unavailable. Download your project to keep edits.';status(e.message||'Local storage is unavailable.',true)}finally{document.body.inert=false}})()}
click('restoreSession',async()=>{if(!pendingRecovery)return;if(project.clips.length&&!confirm('Replace this editing session with the saved project?'))return;const saved=pendingRecovery;await restoreSaved(saved,editRevision)});
window.addEventListener('pagehide',()=>{closed=true;pause();terminateWorker();clearTimeout(saveTimer);if(db&&settings.autosave&&!pendingRecovery)persist().catch(()=>{});audioContext?.close();audioContext=null;monitorGain=null;mixDestination=null;masterAnalyser=null;peakScratch=null;laneAnalysers.clear();for(const id of clipMedia.keys())releaseMedia(id)});window.addEventListener('pageshow',e=>{if(e.persisted){closed=false;requestAnimationFrame(loop);syncMedia(true);draw()}});window.addEventListener('beforeunload',e=>{if(exporting){e.preventDefault();e.returnValue='An export is running.'}});

function seekClipKey(c,t){pause();keyframePreviewEnd=Math.abs(t-c.duration)<.000001?c.id:null;seek(c.start+clamp(t,0,c.duration),true);renderInspector();updateKeyframeControls()}
function addCurrentKey(){const c=current();requireUnlocked(c);if(!c)throw Error('Select a clip first.');if(time<c.start-.001||time>endOf(c)+.001)throw Error('Move the playhead inside the selected clip.');pause();checkpoint();setKeyframe(c,Math.abs(time-endOf(c))<.001?c.duration:clamp(time-c.start,0,c.duration),captureValues(sampleClip(c,time-c.start)));autoKey=true;changed();status('Keyframe ready. Change transform, effects, or audio to edit this pose; seek to another time to animate.')}
function navigateKey(direction){const c=current();if(!c)return;const t=time-c.start,keys=(c.keyframes||[]).filter(k=>k.t<=c.duration),key=direction>0?keys.find(k=>k.t>t+.015):keys.findLast(k=>k.t<t-.015);if(key){autoKey=true;seekClipKey(c,key.t)}}
function deleteCurrentKey(){const c=current();requireUnlocked(c);if(!c)return;const key=c.keyframes?.find(k=>Math.abs(c.start+k.t-time)<.015);if(!key)return;checkpoint();const values=captureValues(sampleClip(c,time-c.start));c.keyframes=c.keyframes.filter(k=>k!==key);if(!c.keyframes.length)Object.assign(c,values);changed()}
let lastKeyframePaint=0;
function updateKeyframeControls(){const c=current(),keys=c?.keyframes||[],t=c?time-c.start:0,locked=c&&project.lanes.find(l=>l.id===c.layer)?.locked,at=keys.find(k=>Math.abs(k.t-t)<.015);for(const id of ['timelineAddKey','addKey']){const b=$(id);if(b){b.disabled=!c||!!locked||time<c.start-.001||time>endOf(c)+.001;b.textContent=at?'◆ Update key':'＋ ◆ Key'}}for(const id of ['timelinePrevKey','prevKey'])if($(id))$(id).disabled=!keys.some(k=>k.t<t-.015);for(const id of ['timelineNextKey','nextKey'])if($(id))$(id).disabled=!keys.some(k=>k.t>t+.015&&k.t<=c.duration);if($('timelineDeleteKey'))$('timelineDeleteKey').disabled=!at||!!locked;if($('openKeyframes'))$('openKeyframes').disabled=!c;if(!playing||performance.now()-lastKeyframePaint>125){lastKeyframePaint=performance.now();for(const b of $('tracks').querySelectorAll('[data-timeline-key]')){b.classList.toggle('at-playhead',Math.abs(Number(b.dataset.keyAt)-time)<.015)}}}
// Graph uses the same sampled easing as the compositor, with keyboard-accessible
// numeric editing of exact key values and times.
let graphClipId=null,graphScale=null;
const GRAPH_PROPERTIES={x:['Position X',-20000,20000],y:['Position Y',-20000,20000],w:['Width',1,20000],h:['Height',1,20000],rotation:['Rotation',-36000,36000],opacity:['Opacity',0,1],volume:['Volume',0,4],brightness:['Brightness',0,300],contrast:['Contrast',0,300],saturate:['Saturation',0,400],blur:['Blur',0,100],hue:['Hue',-360,360],grayscale:['Grayscale',0,100],sepia:['Sepia',0,100],fontSize:['Font size',1,4000]};
function graphClip(){return project.clips.find(c=>c.id===graphClipId);}
function refreshGraph(){
 const c=graphClip();if(!c)return;const property=$('graphProperty').value,keys=c.keyframes||[],keyId=$('graphKey').value;
 $('graphKey').innerHTML=keys.map(k=>`<option value="${escapeHTML(k.id)}">${k.t.toFixed(3)}s</option>`).join('');
 if(keys.some(k=>k.id===keyId))$('graphKey').value=keyId;
 const key=keys.find(k=>k.id===$('graphKey').value);
 $('graphTime').max=String(c.duration);$('graphTime').value=key?String(key.t):'0';
 $('graphValue').value=key?String(key.values[property]??c[property]):String(c[property]);
 $('graphEase').value=key?.ease||'linear';const [,minAllowed,maxAllowed]=GRAPH_PROPERTIES[property];
 $('graphValue').min=minAllowed;$('graphValue').max=maxAllowed;$('graphApply').disabled=!key||!!project.lanes.find(l=>l.id===c.layer)?.locked;
 const ca=$('graphCanvas'),g=ca.getContext('2d'),w=ca.width,h=ca.height,L=60,R=w-15,T=14,B=h-26;
 const values=keys.map(k=>k.values[property]??c[property]);if(!values.length)values.push(c[property]);let min=Math.min(...values),max=Math.max(...values);const pad=Math.max(.01,(max-min)*.18,Math.abs(max)*.08);min-=pad;max+=pad;
 const sx=t=>L+t/Math.max(.001,c.duration)*(R-L),sy=v=>B-(v-min)/(max-min)*(B-T);
 graphScale={L,R,T,B,min,max,duration:c.duration,keys:keys.map(k=>({id:k.id,x:sx(k.t),y:sy(k.values[property]??c[property])}))};
 g.fillStyle='#161713';g.fillRect(0,0,w,h);g.font='10px monospace';g.textBaseline='middle';g.strokeStyle='#45483f';g.fillStyle='#d0d2c8';
 for(let n=0;n<=4;n++){const y=T+(B-T)*n/4,x=L+(R-L)*n/4;g.beginPath();g.moveTo(L,y);g.lineTo(R,y);g.moveTo(x,T);g.lineTo(x,B);g.stroke();g.fillText((max-(max-min)*n/4).toPrecision(3),3,y);g.fillText((c.duration*n/4).toFixed(2)+'s',x-8,B+12);}
 g.beginPath();g.strokeStyle='#a6e22e';g.lineWidth=2;for(let n=0;n<=200;n++){const t=c.duration*n/200,v=sampleClip(c,t)[property];n?g.lineTo(sx(t),sy(v)):g.moveTo(sx(t),sy(v));}g.stroke();
 for(const dot of graphScale.keys){g.beginPath();g.fillStyle=dot.id===key?.id?'#ffdd70':'#fff';g.arc(dot.x,dot.y,5,0,Math.PI*2);g.fill();}g.lineWidth=1;
 g.strokeStyle='#66d9ef';g.beginPath();const play=sx(clamp(time-c.start,0,c.duration));g.moveTo(play,T);g.lineTo(play,B);g.stroke();
}
click('openGraph',()=>{const c=current();if(!c)throw Error('Select a clip first.');pause();graphClipId=c.id;$('graphTitleDetail').textContent=c.name;$('graphProperty').innerHTML=Object.entries(GRAPH_PROPERTIES).filter(([k])=>ANIMATED.includes(k)&&(c.type!=='audio'||k==='volume')&&(k!=='fontSize'||c.type==='text')).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('');$('graphStatus').textContent='';refreshGraph();$('graphDialog').showModal();});
$('graphProperty').onchange=refreshGraph;$('graphKey').onchange=refreshGraph;
$('graphApply').onclick=safe(()=>{const c=graphClip();requireUnlocked(c);const key=c?.keyframes.find(k=>k.id===$('graphKey').value),property=$('graphProperty').value,t=Number($('graphTime').value),v=Number($('graphValue').value),[,min,max]=GRAPH_PROPERTIES[property];if(!key||!Number.isFinite(t)||t<0||t>c.duration||c.keyframes.some(k=>k!==key&&Math.abs(k.t-t)<.015)||!Number.isFinite(v)||v<min||v>max)throw Error('Use a unique time and a value inside the displayed limits.');
 checkpoint();key.t=t;key.values={...key.values,[property]:v};key.ease=$('graphEase').value;c.keyframes.sort((a,b)=>a.t-b.t);changed();seekClipKey(c,t);refreshGraph();$('graphStatus').textContent='Key updated. Undo from the main toolbar.';});
let graphDrag=null;
$('graphCanvas').onpointerdown=e=>{const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*e.currentTarget.width/r.width,y=(e.clientY-r.top)*e.currentTarget.height/r.height;if(!graphScale)return;const key=[...graphScale.keys].sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];if(!key||Math.hypot(key.x-x,key.y-y)>22)return;$('graphKey').value=key.id;refreshGraph();graphDrag={id:e.pointerId,x,y};e.currentTarget.setPointerCapture(e.pointerId);};
$('graphCanvas').onpointermove=e=>{if(graphDrag?.id!==e.pointerId||$('graphApply').disabled)return;const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*e.currentTarget.width/r.width,y=(e.clientY-r.top)*e.currentTarget.height/r.height;if(Math.hypot(x-graphDrag.x,y-graphDrag.y)<3)return;const s=graphScale,p=$('graphProperty').value,[,min,max]=GRAPH_PROPERTIES[p];$('graphTime').value=String(Math.round(clamp((x-s.L)/(s.R-s.L),0,1)*s.duration*1000)/1000);$('graphValue').value=String(Math.round(clamp(s.min+(s.B-y)/(s.B-s.T)*(s.max-s.min),min,max)*1000)/1000);$('graphStatus').textContent='Drag staged. Apply key edit to commit.';};
$('graphCanvas').onpointerup=$('graphCanvas').onpointercancel=()=>{graphDrag=null;};

function keyframePanel(c){const local=clamp(time-c.start,0,c.duration);return`<details id="keyframeSection" open><summary>KEYFRAMES & TWEENING</summary><div class="row checks"><label><input id="autoKey" type="checkbox" ${autoKey?'checked':''}> Animate edits (Auto key)</label><button id="addKey">＋ ◆ Key</button></div><div class="row keyframe-navigation"><button id="prevKey">← Previous</button><button id="nextKey">Next →</button></div><label class="keyframe-time-control">Time within clip (seconds)<span><input id="keyframeTime" type="number" min="0" max="${c.duration}" step="0.01" value="${local.toFixed(3)}"><button id="seekKeyTime">Go</button></span></label><p class="hint">${autoKey?'Edits create or update the pose at the playhead. Seek to another time and change a value to animate.':'Edits offset the entire animation. Add a key to start animating, or turn Animate edits on.'} Click a timeline diamond to edit its pose. Easing controls the movement from that key to the next.</p><div class="keyframe-list">${(c.keyframes||[]).map(k=>`<div class="keyframe-row ${Math.abs(k.t-local)<.015?'current-key':''}"><button data-key-go="${k.id}" title="Edit this keyframe" aria-label="Edit keyframe at ${k.t.toFixed(3)} seconds">◆</button><label>Time (s)<input type="number" data-key-time="${k.id}" value="${k.t.toFixed(3)}" min="0" max="${c.duration}" step="0.01" aria-label="Keyframe time"></label><label>To next key<select data-key-ease="${k.id}" aria-label="Tween easing">${['linear','ease-in','ease-out','ease-in-out','hold'].map(v=>`<option ${v===k.ease?'selected':''}>${v}</option>`).join('')}</select></label><button data-key-remove="${k.id}" title="Remove keyframe" aria-label="Remove keyframe at ${k.t.toFixed(3)} seconds">×</button></div>`).join('')}</div>${c.keyframes?.length?'<button id="clearKeys" class="quiet">Remove all keyframes</button>':''}</details>`}
function wireKeyframes(c){$('autoKey').onchange=()=>{autoKey=$('autoKey').checked;renderInspector();updateKeyframeControls()};click('addKey',addCurrentKey);click('prevKey',()=>navigateKey(-1));click('nextKey',()=>navigateKey(1));click('seekKeyTime',()=>{const t=+$('keyframeTime').value;if(!Number.isFinite(t)||t<0||t>c.duration)throw Error('Use a time within this clip.');seekClipKey(c,t)});$('inspector').querySelectorAll('[data-key-go]').forEach(b=>b.onclick=()=>{const k=c.keyframes.find(k=>k.id===b.dataset.keyGo);autoKey=true;seekClipKey(c,k.t)});$('inspector').querySelectorAll('[data-key-remove]').forEach(b=>b.onclick=safe(()=>{requireUnlocked(c);checkpoint();const values=captureValues(sampleClip(c,time-c.start));c.keyframes=c.keyframes.filter(k=>k.id!==b.dataset.keyRemove);if(!c.keyframes.length)Object.assign(c,values);changed()}));$('inspector').querySelectorAll('[data-key-ease]').forEach(input=>input.onchange=safe(()=>{requireUnlocked(c);checkpoint();c.keyframes.find(k=>k.id===input.dataset.keyEase).ease=input.value;changed()}));$('inspector').querySelectorAll('[data-key-time]').forEach(input=>input.onchange=safe(()=>{requireUnlocked(c);const t=+input.value,key=c.keyframes.find(k=>k.id===input.dataset.keyTime);if(!Number.isFinite(t)||t<0||t>c.duration||c.keyframes.some(k=>k.id!==key.id&&Math.abs(k.t-t)<.015)){renderInspector();throw Error('Use a unique key time within this clip.')}checkpoint();key.t=t;c.keyframes.sort((a,b)=>a.t-b.t);autoKey=true;seekClipKey(c,t);changed()}));if($('clearKeys'))click('clearKeys',()=>{requireUnlocked(c);checkpoint();Object.assign(c,captureValues(sampleClip(c,time-c.start)));c.keyframes=[];changed()});updateKeyframeControls()}
const animatedBounds={w:[1,20000],h:[1,20000],fontSize:[4,1000],opacity:[0,1],volume:[0,4],brightness:[0,300],contrast:[0,300],saturate:[0,300],blur:[0,60],hue:[-360,360],grayscale:[0,100],sepia:[0,100]};
function applyAnimated(c,key,value){requireUnlocked(c);const t=clamp(time-c.start,0,c.duration);if(autoKey){setKeyframe(c,t,{...captureValues(sampleClip(c,t)),[key]:value});return}const old=sampleClip(c,t)[key],delta=value-old,bounds=animatedBounds[key]||[-20000,20000];c[key]=clamp(c[key]+delta,...bounds);for(const k of c.keyframes||[])k.values[key]=clamp((k.values[key]??old)+delta,...bounds)}
function applyDrag(c,initial,updates){c.keyframes=clone(initial.keyframes||[]);for(const key of Object.keys(updates))c[key]=initial[key];for(const[key,value]of Object.entries(updates))applyAnimated(c,key,value)}
function requireUnlocked(c=current()){if(c&&project.lanes.find(l=>l.id===c.layer)?.locked)throw Error('Unlock this lane to edit its clips.')}
const RESIZE_MODE_KEY='dinnerplate:canvas-resize-mode';
/* scale: stretch everything to the new frame. crop: keep every clip at its size and centre it, so a smaller frame cuts the edges. cover: one even scale that fills the new frame, then centre it, so the overflow is cropped. */
function canvasMapper(W,H,w,h,mode){const sx=w/W,sy=h/H;if(mode==='scale')return{x:v=>v*sx,y:v=>v*sy,w:v=>v*sx,h:v=>v*sy,fontSize:v=>v*Math.min(sx,sy)};const k=mode==='cover'?Math.max(sx,sy):1,ox=(w-W*k)/2,oy=(h-H*k)/2;return{x:v=>v*k+ox,y:v=>v*k+oy,w:v=>v*k,h:v=>v*k,fontSize:v=>v*k}}
function resizeMode(){const v=$('canvasResizeMode')?.value;return ['scale','crop','cover'].includes(v)?v:'scale'}
function resizeCanvas(w,h,mode=resizeMode()){if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w>4096||h>4096||w%2||h%2)throw Error('Use even pixel dimensions from 2 through 4096.');checkpoint();const W=project.width,H=project.height;
const map=canvasMapper(W,H,w,h,mode);
for(const c of project.clips){for(const [key,fn]of Object.entries(map)){if(typeof c[key]==='number')c[key]=fn(c[key]);for(const k of c.keyframes||[])if(typeof k.values[key]==='number')k.values[key]=fn(k.values[key])}}project.width=w;project.height=h;changed();fitStage();status('Canvas set to '+w+' × '+h+' · '+({scale:'everything scaled to fit',crop:'clips kept at size and centred (edges cropped)',cover:'scaled to fill and cropped'})[mode]+'. Undo restores the old layout.')}
function openCanvasSize(){$('canvasWidth').value=project.width;$('canvasHeight').value=project.height;$('canvasDialog').showModal()}
{const m=$('canvasResizeMode');if(m){try{const v=(window.KitPreferences||localStorage).getItem(RESIZE_MODE_KEY);if(['scale','crop','cover'].includes(v))m.value=v}catch{}m.onchange=()=>{try{(window.KitPreferences||localStorage).setItem(RESIZE_MODE_KEY,m.value)}catch{}}}}
click('applyCanvas',()=>{resizeCanvas(+$('canvasWidth').value,+$('canvasHeight').value);$('canvasDialog').close()});
click('addVideoLane',()=>{checkpoint();selectedLane=addLane(project,'video',selectedLane).id;changed()});click('addAudioLane',()=>{checkpoint();selectedLane=addLane(project,'audio').id;changed()});click('mobileInspector',()=>mobileEditor()?setMobilePanel('inspector'):document.querySelector('.inspector').classList.toggle('mobile-open'));
function previewAsset(id){pause();const a=assets.get(id);if(!a)return;libraryAssetId=id;$('libraryPreviewName').textContent=a.file.name;const media=document.createElement(a.type==='image'?'img':a.type==='audio'?'audio':'video');media.src=a.url;media.alt=a.file.name;if(a.type!=='image'){media.controls=true;media.playsInline=true;media.preload='metadata'}$('libraryPreviewContent').replaceChildren(media);$('libraryPreview').showModal()}
$('libraryPreview').addEventListener('close',()=>{const media=$('libraryPreviewContent').querySelector('video,audio');if(media){media.pause();media.removeAttribute('src');media.load()}$('libraryPreviewContent').replaceChildren()});click('previewAppend',()=>{addClip(libraryAssetId,false);$('libraryPreview').close()});click('previewOverlay',()=>{addClip(libraryAssetId,true);$('libraryPreview').close()});
const layoutDefaults={library:280,inspector:270,timeline:350};let layout;try{layout={...layoutDefaults,...JSON.parse((window.KitPreferences||localStorage).getItem('localkit:layout')||'{}')}}catch{layout={...layoutDefaults}}function applyLayout(){if(mobileEditor()){document.body.style.setProperty('--mobile-timeline-height',clamp(Math.max(layout.timeline||250,window.innerHeight*.42),200,Math.max(200,window.innerHeight/uiZoom()*.52))+'px');fitStage();return}const zoom=uiZoom(),bodyWidth=(window.innerWidth-($('projectTabs')?.closest('.project-rail')?.getBoundingClientRect().width||0))/zoom,bodyHeight=window.innerHeight/zoom;layout.library=clamp(+layout.library||280,170,Math.max(170,bodyWidth*.38));layout.inspector=clamp(+layout.inspector||270,190,Math.max(190,bodyWidth*.38));layout.timeline=clamp(+layout.timeline||350,115,Math.max(115,bodyHeight-(document.querySelector('.app-header')?.offsetHeight||60)-175));document.body.style.setProperty('--library-width',layout.library+'px');document.body.style.setProperty('--inspector-width',layout.inspector+'px');document.body.style.setProperty('--timeline-height',layout.timeline+'px');fitStage()}
// A task-focused layout is optional. Users can always return to their editing
// layout; every inspector remains accessible and no project's media changes.
const videoModeLayouts={};
$('videoWorkspaceMode').onchange=safe(()=>{
 const mode=$('videoWorkspaceMode').value;
 if(mode==='deliver'){$('videoWorkspaceMode').value=videoWorkspaceMode;$('exportBtn').click();return}
 if(!['edit','color','audio'].includes(mode))return;
 if(exporting||importing||proxyBusy||switchingProject){$('videoWorkspaceMode').value=videoWorkspaceMode;throw Error('Wait for media processing to finish.');}
 videoModeLayouts[videoWorkspaceMode]={...layout};videoWorkspaceMode=mode;
 layout={...(videoModeLayouts[mode]|| (mode==='color'?{library:190,inspector:365,timeline:260}:mode==='audio'?{library:200,inspector:340,timeline:390}:layoutDefaults))};
 applyLayout();renderInspector();renderTimeline();if(mobileEditor()&&mode!=='edit')setMobilePanel('inspector');
 status(({edit:'Editing',color:'Color grading',audio:'Audio mixing'})[mode]+' workspace. All editing controls remain available.');
});
function saveLayout(){try{(window.KitPreferences||localStorage).setItem('localkit:layout',JSON.stringify(layout))}catch{}}
function fitStage(){const stage=$('stage'),padding=mobileEditor()?12:24,w=Math.max(30,stage.clientWidth-padding),h=Math.max(30,stage.clientHeight-padding),width=Math.min(w,h*project.width/project.height);canvas.style.width=width+'px';canvas.style.height=width*project.height/project.width+'px';const frame=$('previewFrame');if(frame){frame.style.width=width+'px';frame.style.height=width*project.height/project.width+'px'}}
for(const[id,key,sign,axis]of[['librarySplitter','library',1,'x'],['inspectorSplitter','inspector',-1,'x'],['timelineSplitter','timeline',-1,'y']]){const handle=$(id);handle.onpointerdown=e=>{if(exporting||e.button!==0)return;e.preventDefault();const start=axis==='x'?e.clientX:e.clientY,initial=layout[key],zoom=uiZoom();handle.setPointerCapture(e.pointerId);document.body.classList.add('resize-active');const move=ev=>{layout[key]=initial+sign*((axis==='x'?ev.clientX:ev.clientY)-start)/zoom;applyLayout()};const end=()=>{document.body.classList.remove('resize-active');handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end);saveLayout()};handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end)};handle.onkeydown=e=>{if(['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(e.key)){e.preventDefault();layout[key]+=sign*(e.key==='ArrowLeft'||e.key==='ArrowUp'?-20:20);applyLayout();saveLayout()}}}
window.addEventListener('kit-reset-layout',()=>{layout={...layoutDefaults};applyLayout();saveLayout()});window.addEventListener('kit-settings',e=>{settings=e.detail;applyLayout();renderTimeline();requestAnimationFrame(()=>{fitStage();draw()});if(settings.autosave)scheduleSave();else{clearTimeout(saveTimer);$('saveState').textContent='● Autosave off'}});window.addEventListener('resize',()=>{applyLayout();renderTimeline()});if(globalThis.ResizeObserver)new ResizeObserver(fitStage).observe($('stage'));applyLayout();
const shapeStudio=window.KitShapes?.install({canSave:()=>!exporting&&!importing&&!proxyBusy&&!switchingProject,onSave:async file=>{await importFiles([file]);if(mobileEditor()&&mobilePanel!=='media')setMobilePanel('media')}});
let commandIndex=0;const commands=[['Create shapes or draw','Add transparent artwork to media library',()=>shapeStudio?.open()],
['Back up project with media','Original media + fonts + proxies',()=>backupProject()],['Restore media-inclusive backup','Open in a new project',()=>$('backupInput').click()],['Create preview proxies','Local 540p video copies',()=>buildProxies()],['Toggle proxy editing','Preview only; full-quality export',()=>{$('useProxies').click()}],['Show / hide projects','Workspace',()=>$('toggleProjects').click()],['Show mobile Media panel','Touch layout',()=>setMobilePanel('media')],['Show mobile Inspector','Touch layout',()=>setMobilePanel('inspector')],['Import media','Video · image · MP3 · WAV',()=>$('mediaInput').click()],['Add text','Title',()=>$('addText').click()],['Add video lane','Timeline',()=>$('addVideoLane').click()],['Add audio lane','Timeline',()=>$('addAudioLane').click()],['Clone selected lane','Timeline',()=>laneAction(selectedLane,'clone')],['Remove selected lane','Timeline',()=>laneAction(selectedLane,'remove')],['Rename selected lane','Timeline',()=>{const lane=project.lanes.find(l=>l.id===selectedLane);if(!lane)return;const name=prompt('Lane name',lane.name);if(name?.trim()){checkpoint();lane.name=name.trim().slice(0,150);changed()}}],['Mute / unmute selected lane','Audio',()=>laneAction(selectedLane,'mute')],['Lock / unlock selected lane','Timeline',()=>laneAction(selectedLane,'lock')],['Play / pause','Space',()=>$('play').click()],['Go to start','Playback',()=>seek(0)],['Go to end','Playback',()=>seek(projectDuration(project))],['Split clip','S',()=>$('split').click()],['Duplicate clip','Ctrl / ⌘ D',()=>$('duplicate').click()],['Delete clip','Delete',()=>$('delete').click()],['Ripple delete','Close gap',()=>$('ripple').click()],['Add keyframe at playhead','Animation',()=>$('addKey')?.click()],['Toggle auto key','Animation',()=>{autoKey=!autoKey;renderInspector()}],['Previous keyframe','Animation',()=>jumpKey(-1)],['Next keyframe','Animation',()=>jumpKey(1)],['Undo','Ctrl / ⌘ Z',()=>$('undo').click()],['Redo','Ctrl / ⌘ Shift Z',()=>$('redo').click()],['Fit timeline','View',()=>$('fitTimeline').click()],['Custom canvas resolution','Canvas',openCanvasSize],['Canvas 4K UHD','3840 × 2160',()=>resizeCanvas(3840,2160)],['Canvas 1080p','1920 × 1080',()=>resizeCanvas(1920,1080)],['Save frame PNG','Full resolution',()=>$('snapshot').click()],['Clip transitions','Inspector',()=>{if(!current()||current().type==='audio')throw Error('Select a visual clip first.');$('applyTransition')?.scrollIntoView({block:'nearest'})}],['Text styles and animation','Inspector',()=>{if(current()?.type!=='text')throw Error('Select a text clip first.');$('saveTitleStyle')?.scrollIntoView({block:'nearest'})}],['Download Local Version (HTML)','Entire website · offline ZIP',()=>window.KitLocalDownload.download()],['Save project','Ctrl / ⌘ S',()=>$('saveProject').click()],['Open project','File',()=>$('openProject').click()],['New project','File',()=>$('newTabProject').click()],['Export MP4 / MKV','Render',()=>$('exportBtn').click()],['Settings','Theme · scale · preview',()=>window.KitSettings.open()],['Reset panel layout','View',()=>window.dispatchEvent(new Event('kit-reset-layout'))],['Show / hide inspector','View',()=>$('mobileInspector').click()],['Contact, credits & donate','Project',()=>window.open('about.html','_blank','noopener,noreferrer')],['Terms of Use','Legal',()=>window.open('terms.html','_blank','noopener,noreferrer')],['Privacy and clear local data','Legal',()=>window.open('privacy.html','_blank','noopener,noreferrer')],['Keyboard & editing guide','Help',()=>$('helpBtn').click()]];
function jumpKey(direction){const c=current();if(!c)return;const keys=(c.keyframes||[]).map(k=>c.start+k.t).sort((a,b)=>a-b),next=direction>0?keys.find(t=>t>time+.01):keys.findLast(t=>t<time-.01);if(next!==undefined){pause();seek(next);renderInspector()}}
function filteredCommands(){const q=$('commandInput').value.toLowerCase();return (window.KitCommandCatalog?.triples(commands)||commands).filter(c=>(c[0]+' '+c[1]).toLowerCase().includes(q))}
function renderCommands(){const filtered=filteredCommands();commandIndex=clamp(commandIndex,0,Math.max(0,filtered.length-1));$('commandResults').innerHTML=filtered.map((c,i)=>`<button role="option" aria-selected="${i===commandIndex}" class="command-item ${i===commandIndex?'active':''}" data-command="${i}"><span>${escapeHTML(c[0])}</span><small>${escapeHTML(c[1])}</small></button>`).join('')||'<p class="hint" style="padding:15px">No matching commands.</p>';$('commandResults').querySelectorAll('[data-command]').forEach(b=>b.onclick=()=>runCommand(+b.dataset.command))}
function openCommands(){if(exporting||importing)return;$('commandInput').value='';commandIndex=0;renderCommands();$('commandDialog').showModal();$('commandInput').focus()}
function runCommand(index){const c=filteredCommands()[index];if(!c)return;$('commandDialog').close();safe(c[2])()}
click('commandBtn',openCommands);$('commandInput').oninput=()=>{commandIndex=0;renderCommands()};$('commandInput').onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();commandIndex+=e.key==='ArrowDown'?1:-1;renderCommands();$('commandResults').querySelector('.active')?.scrollIntoView({block:'nearest'})}if(e.key==='Enter'){e.preventDefault();runCommand(commandIndex)}};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='k'||e.shiftKey&&e.code==='Space')){e.preventDefault();e.stopImmediatePropagation();if($('commandDialog').open)$('commandDialog').close();else if(!document.querySelector('dialog[open]'))openCommands()}},true);

function uiZoom(){return(mobileEditor()?1:1.2)*(Number(settings.scale)||100)/100}
function setMediaView(view){mediaView=view==='grid'?'grid':'list';try{(window.KitPreferences||localStorage).setItem('localkit:libraryView',mediaView)}catch{}renderLibrary()}
click('mediaListView',()=>setMediaView('list'));click('mediaGridView',()=>setMediaView('grid'));
window.addEventListener('kit-import-preferences',e=>{layout={...layoutDefaults,...e.detail.layout};applyLayout();saveLayout();setMediaView(e.detail.libraryView);librarySize=e.detail.librarySize||100;applyLibrarySize()});
function clearDragIndicators(){for(const node of $('tracks').querySelectorAll('.asset-drop-target,.asset-drop-invalid,.lane-drop-before,.lane-drop-after,.lane-drag-source'))node.classList.remove('asset-drop-target','asset-drop-invalid','lane-drop-before','lane-drop-after','lane-drag-source');$('timelineScroll').classList.remove('timeline-drop-create');$('tracks').querySelector('.asset-drop-marker')?.remove()}
function finishLibraryDrag(){activeLibraryDrag=null;activeLaneDrag=null;timelineDragging=false;clearDragIndicators();$('assetList').querySelector('.drag-source')?.classList.remove('drag-source');renderTimeline()}
$('assetList').addEventListener('dragstart',e=>{const card=e.target.closest('[data-asset-id]');if(!card||exporting||importing||!assets.has(card.dataset.assetId)){e.preventDefault();return}activeLibraryDrag=card.dataset.assetId;activeLaneDrag=null;timelineDragging=true;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-localcut-asset',activeLibraryDrag);e.dataTransfer.setData('text/plain',activeLibraryDrag);card.classList.add('drag-source')});
$('tracks').addEventListener('dragstart',e=>{const grip=e.target.closest('[data-lane-drag]');if(!grip)return;const id=+grip.dataset.laneDrag,lane=project.lanes.find(l=>l.id===id);if(!lane||lane.locked||exporting){e.preventDefault();return}activeLaneDrag=id;activeLibraryDrag=null;timelineDragging=true;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-localcut-lane',String(id));grip.closest('.track').classList.add('lane-drag-source')});
function dragScroll(e){const scroll=$('timelineScroll'),r=scroll.getBoundingClientRect();if(e.clientX>r.right-32)scroll.scrollLeft+=12*inputSensitivity('timelinePanSensitivity');else if(e.clientX<r.left+175*uiZoom())scroll.scrollLeft=Math.max(0,scroll.scrollLeft-12*inputSensitivity('timelinePanSensitivity'));if(e.clientY>r.bottom-25)scroll.scrollTop+=10*inputSensitivity('timelinePanSensitivity');else if(e.clientY<r.top+35)scroll.scrollTop=Math.max(0,scroll.scrollTop-10*inputSensitivity('timelinePanSensitivity'))}
function libraryDropTime(e){return snapTime(Math.max(0,(e.clientX-$('ruler').getBoundingClientRect().left)/(px*uiZoom())),project,null,time,(window.KitSnap?.enabled($('snap').checked,e)??($('snap').checked!==!!e.altKey)),px*uiZoom())}
$('timelineScroll').addEventListener('dragover',e=>{if(exporting)return;const track=e.target.closest('.track');if(activeLaneDrag!==null){if(!track||+track.dataset.layer===activeLaneDrag)return;e.preventDefault();e.dataTransfer.dropEffect='move';clearDragIndicators();const r=track.getBoundingClientRect();track.classList.add(e.clientY<r.top+r.height/2?'lane-drop-before':'lane-drop-after');dragScroll(e);return}if(!activeLibraryDrag)return;const asset=project.assets.find(a=>a.id===activeLibraryDrag);if(!asset)return;e.preventDefault();clearDragIndicators();const lane=project.lanes.find(l=>l.id===+track?.dataset.layer);if(lane&&(lane.locked||lane.kind!==(asset.type==='audio'?'audio':'video'))){e.dataTransfer.dropEffect='none';track.classList.add('asset-drop-invalid');return}e.dataTransfer.dropEffect='copy';if(track&&lane){track.classList.add('asset-drop-target');const marker=document.createElement('div');marker.className='asset-drop-marker';marker.style.left=freeClipStart(project,{id:null,type:asset.type,layer:lane.id,duration:asset.duration},libraryDropTime(e))*px+'px';marker.style.width=Math.max(10,asset.duration*px)+'px';track.append(marker)}else $('timelineScroll').classList.add('timeline-drop-create');dragScroll(e)});
$('timelineScroll').addEventListener('drop',safe(e=>{if(activeLibraryDrag===null&&activeLaneDrag===null)return;e.preventDefault();const track=e.target.closest('.track');try{pause();if(activeLaneDrag!==null){if(!track||activeLaneDrag===+track.dataset.layer)return;const r=track.getBoundingClientRect(),id=activeLaneDrag;checkpoint();reorderLane(project,id,+track.dataset.layer,e.clientY<r.top+r.height/2);selectedLane=id;changed();status('Lane order updated. Higher video lanes render above lower ones.');return}const asset=project.assets.find(a=>a.id===activeLibraryDrag);if(!asset||!assets.has(asset.id))throw Error('Relink that source file first.');let lane=project.lanes.find(l=>l.id===+track?.dataset.layer);if(lane&&(lane.locked||lane.kind!==(asset.type==='audio'?'audio':'video')))throw Error(lane.locked?'Unlock this lane first.':asset.type==='audio'?'Drop audio into an audio lane.':'Drop videos or images into a video lane.');const start=libraryDropTime(e);checkpoint();if(!lane)lane=addLane(project,asset.type==='audio'?'audio':'video');const clip=insertAssetAt(project,asset.id,lane.id,start);selected=clip.id;selectedLane=lane.id;time=clip.start;changed();mediaFor(clip);revealTime(time);status('Added '+asset.name+' to '+lane.name+' at '+formatTime(clip.start)+'.')}finally{finishLibraryDrag()}}));
$('timelineScroll').addEventListener('dragleave',e=>{if(!$('timelineScroll').contains(e.relatedTarget))clearDragIndicators()});document.addEventListener('dragend',()=>{if(activeLibraryDrag!==null||activeLaneDrag!==null)finishLibraryDrag()},true);document.addEventListener('drop',()=>{if(activeLibraryDrag!==null||activeLaneDrag!==null)finishLibraryDrag()});
// Touch/pen lane reordering uses pointer capture rather than native HTML drag-and-drop.
$('tracks').addEventListener('pointerdown',e=>{
 const grip=e.target.closest('[data-lane-drag]');
 if(!grip||e.pointerType==='mouse'||exporting||importing||timelineDragging)return;
 const id=+grip.dataset.laneDrag,lane=project.lanes.find(l=>l.id===id);
 if(!lane||lane.locked)return;
 e.preventDefault();e.stopPropagation();pause();
 const viewport=$('timelineScroll'),startY=e.clientY;let moved=false,target=null,before=false;
 timelineDragging=true;grip.setPointerCapture(e.pointerId);
 const move=ev=>{
  if(ev.pointerId!==e.pointerId)return;
  ev.preventDefault();if(!moved&&Math.abs(ev.clientY-startY)<6)return;moved=true;
  clearDragIndicators();grip.closest('.track')?.classList.add('lane-drag-source');
  const bounds=viewport.getBoundingClientRect();
  if(ev.clientY<bounds.top+32)viewport.scrollTop-=12;
  else if(ev.clientY>bounds.bottom-32)viewport.scrollTop+=12;
  const rows=[...$('tracks').querySelectorAll('.track')];
  const row=rows.find(n=>{const r=n.getBoundingClientRect();return ev.clientY>=r.top&&ev.clientY<=r.bottom});
  target=row&&+row.dataset.layer!==id?+row.dataset.layer:null;
  if(target!==null){const r=row.getBoundingClientRect();before=ev.clientY<r.top+r.height/2;row.classList.add(before?'lane-drop-before':'lane-drop-after')}
 };
 const end=ev=>{
  if(ev.pointerId!==e.pointerId)return;
  grip.removeEventListener('pointermove',move);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])grip.removeEventListener(type,end);
  if(grip.hasPointerCapture(e.pointerId))grip.releasePointerCapture(e.pointerId);
  clearDragIndicators();timelineDragging=false;
  if(ev.type==='pointerup'&&moved&&target!==null){checkpoint();reorderLane(project,id,target,before);selectedLane=id;changed();mobileLaneOptions();status('Lane order updated.')}
 };
 grip.addEventListener('pointermove',move);
 for(const type of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(type,end);
});
$('tracks').addEventListener('keydown',safe(e=>{const grip=e.target.closest('[data-lane-drag]');if(!grip||!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();const id=+grip.dataset.laneDrag,lanes=orderedLanes(project),index=lanes.findIndex(l=>l.id===id),target=lanes[index+(e.key==='ArrowUp'?-1:1)];if(!target||project.lanes.find(l=>l.id===id)?.locked)return;checkpoint();reorderLane(project,id,target.id,e.key==='ArrowUp');selectedLane=id;changed();$('tracks').querySelector(`[data-lane-drag="${id}"]`)?.focus()}));

let mobilePanel='preview',mobileMoveMode=false,mobileMultiSelect=false,mobileMoveLinked=false;
function touchSelectClip(e,node){const start={x:e.clientX,y:e.clientY};let moved=false;const move=ev=>{if(Math.hypot(ev.clientX-start.x,ev.clientY-start.y)>8)moved=true},end=ev=>{cleanup();if(!moved&&!timelineGestureConsumed&&ev.type!=='pointercancel')select(node.dataset.clip,mobileMultiSelect||isSelected(node.dataset.clip))},cleanup=()=>{node.removeEventListener('pointermove',move);node.removeEventListener('pointerup',end);node.removeEventListener('pointercancel',end)};node.addEventListener('pointermove',move);node.addEventListener('pointerup',end);node.addEventListener('pointercancel',end)}
function setMobilePanel(panel){mobilePanel=panel===mobilePanel&&panel!=='preview'?'preview':panel;document.body.dataset.mobilePanel=mobilePanel;const open=mobileEditor()&&mobilePanel!=='preview';$('mobilePanelShade').hidden=!open;document.querySelectorAll('[data-mobile-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mobilePanel===mobilePanel)));for(const [name,el]of[['media',document.querySelector('.library')],['inspector',document.querySelector('.inspector')],['projects',document.querySelector('.project-rail')]]){if(mobileEditor()){el.setAttribute('role','dialog');el.setAttribute('aria-label',name+' panel');el.setAttribute('aria-modal',String(open&&mobilePanel===name))}else{el.removeAttribute('role');el.removeAttribute('aria-modal')}}if(open){const target=mobilePanel==='projects'?document.querySelector('.project-rail'):document.querySelector(mobilePanel==='media'?'.library':'.inspector');target?.querySelector('button')?.focus()}requestAnimationFrame(()=>{fitStage();updateRotationHandle()})}
const canvasControls=document.querySelector('.header-canvas'),canvasHome=document.createElement('span'),timelineControls=document.querySelector('.timeline-toolbar'),timelineHome=document.createElement('span');canvasHome.hidden=true;timelineHome.hidden=true;canvasControls.before(canvasHome);timelineControls.before(timelineHome);
function mobileLaneOptions(){const select=$('mobileLaneSelect');if(!select)return;select.innerHTML=orderedLanes(project).map(l=>'<option value="'+l.id+'" '+(l.id===selectedLane?'selected':'')+'>'+escapeHTML(l.name)+'</option>').join('')}
const projectControls=document.querySelector('.projects-content'),projectControlsHome=document.createElement('span');projectControlsHome.hidden=true;projectControls.before(projectControlsHome);
function syncMobileEditor(){const enabled=mobileEditor();document.body.classList.toggle('mobile-ui',enabled);if(enabled){$('mobileProjectsHost').append(projectControls);$('mobileCanvasControls').append(canvasControls);$('mobileTimelineControls').append(timelineControls)}else{projectControlsHome.after(projectControls);if($('mobileProjectDialog').open)$('mobileProjectDialog').close();if($('mobileVideoOptions')?.open)$('mobileVideoOptions').close();canvasHome.after(canvasControls);timelineHome.after(timelineControls);mobilePanel='preview';setMobilePanel('preview')}document.body.style.setProperty('--mobile-timeline-height',clamp(Math.max(layout.timeline||260,window.innerHeight*.42),200,Math.max(200,window.innerHeight/uiZoom()*.52))+'px');mobileLaneOptions();applyLayout();requestAnimationFrame(()=>{fitStage();draw()})}
for(const b of document.querySelectorAll('[data-mobile-panel]'))b.addEventListener('click',()=>setMobilePanel(b.dataset.mobilePanel));for(const b of document.querySelectorAll('[data-close-mobile]'))b.addEventListener('click',()=>setMobilePanel('preview'));click('mobilePanelShade',()=>setMobilePanel('preview'));
click('mobileAddMedia',()=>{if($('mediaInput').disabled)return;setMobilePanel('media');$('mediaInput').click()});
click('mobileVideoOptionsButton',()=>{$('mobileProjectDialog').close();$('mobileVideoOptions').showModal()});
click('mobileProjectMenu',()=>{$('mobileProjectName').value=project.name;$('mobileProjectDialog').showModal()});$('mobileProjectName').onchange=()=>{$('projectName').value=$('mobileProjectName').value;$('projectName').dispatchEvent(new Event('change'))};
for(const b of document.querySelectorAll('[data-mobile-action]'))b.addEventListener('click',()=>{b.closest('dialog')?.close();setMobilePanel('preview');$(b.dataset.mobileAction).click()});click('mobileVideoWorkspace',()=>{$('mobileVideoOptions').close();window.DinnerWorkshop?.open('projects')});
click('mobileEditOpen',()=>{mobileLaneOptions();$('mobileEditDialog').showModal()});
$('mobileLaneSelect').onchange=()=>{selectedLane=+$('mobileLaneSelect').value;renderTimeline()};function mobileReorderLane(delta){const rows=orderedLanes(project),index=rows.findIndex(l=>l.id===selectedLane),target=rows[index+delta];if(!target)return;if(rows[index].locked)throw Error('Unlock the lane first.');checkpoint();reorderLane(project,selectedLane,target.id,delta<0);changed();mobileLaneOptions()}
for(const b of document.querySelectorAll('[data-mobile-lane-action]'))b.addEventListener('click',safe(()=>{laneAction(selectedLane,b.dataset.mobileLaneAction);mobileLaneOptions()}));click('mobileLaneUp',()=>mobileReorderLane(-1));click('mobileLaneDown',()=>mobileReorderLane(1));click('mobileLaneRename',()=>{const l=project.lanes.find(l=>l.id===selectedLane),name=prompt('Lane name',l?.name);if(l&&name?.trim()){checkpoint();l.name=name.trim().slice(0,150);changed();mobileLaneOptions()}});
click('mobileMoveLinked',()=>{mobileMoveLinked=!mobileMoveLinked;$('mobileMoveLinked').setAttribute('aria-pressed',String(mobileMoveLinked));status(mobileMoveLinked?'Linked clips move normally. Turn off to drag transition duration.':'Dragging a linked incoming clip changes transition duration.')});
click('mobileTimelineMode',()=>{mobileMoveMode=!mobileMoveMode;document.body.classList.toggle('mobile-move-clips',mobileMoveMode);$('mobileTimelineMode').textContent=mobileMoveMode?'✥ Move':'☝ Scroll';$('mobileTimelineMode').setAttribute('aria-pressed',String(mobileMoveMode));status(mobileMoveMode?'Drag clips to move; drag edges to trim. Switch to Scroll to swipe the timeline.':'Swipe the timeline to scroll. Tap a clip to select it.')});
click('mobileMultiSelect',()=>{mobileMultiSelect=!mobileMultiSelect;$('mobileMultiSelect').setAttribute('aria-pressed',String(mobileMultiSelect))});click('mobileTimelineFit',()=>$('fitTimeline').click());click('mobileAddLane',()=>$('mobileLaneDialog').showModal());
window.addEventListener('kit-mobile',syncMobileEditor);window.addEventListener('resize',()=>{if(mobileEditor()){requestAnimationFrame(()=>{fitStage();updateRotationHandle()})}});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mobilePanel!=='preview')setMobilePanel('preview')});
syncMobileEditor();

const videoBox=window.KitBoxSelect?.dom({host:timelineViewport,button:$('videoBoxSelect'),selector:'.clip:not(.drag-ghost)',id:n=>n.dataset.clip,exclude:'button,input,select,.track-label,.lane-head,#ruler,[data-lane-drag]',eligible:id=>!project.lanes.find(l=>l.id===project.clips.find(c=>c.id===id)?.layer)?.locked,mobile:()=>document.body.classList.contains('mobile-editor')||!!window.KitMobile?.enabled,blocked:()=>exporting||timelineDragging||timelinePinch,canStart:e=>(!!e.target.closest('.track,#tracks,#timelineInner,#timelineScroll')),getSelection:()=>activeSelection().map(c=>c.id),setSelection:ids=>{selectionIds=new Set(selectedClips(project,[...ids]).map(c=>c.id));selected=[...selectionIds].at(-1)||null;if(current())selectedLane=current().layer;changedSelection();status(ids.size+' clips selected.');},panGain:()=>inputSensitivity('timelinePanSensitivity'),click:e=>{const lane=document.elementFromPoint?.(e.x,e.y)?.closest('.track');if(lane)seek((e.x-lane.getBoundingClientRect().left)/(px*uiZoom()));}});
init();

function selectAllClips(){selectionIds=new Set(project.clips.filter(c=>!project.lanes.find(l=>l.id===c.layer)?.locked).map(c=>c.id));selected=[...selectionIds].at(-1)||null;changedSelection()}
function changedSelection(){renderInspector();renderTimeline();draw();updateSelectionBar()}
function updateSelectionBar(){const clips=activeSelection();selectionLookup=new Set(clips.map(c=>c.id));if($('selectionCount'))$('selectionCount').textContent=clips.length+' selected';if($('clipboardSelection'))$('clipboardSelection').textContent=clips.length+' selected';for(const id of ['copyClips','cutClips'])if($(id))$(id).disabled=!clips.length||(id==='cutClips'&&clips.some(c=>project.lanes.find(l=>l.id===c.layer)?.locked));if($('pasteClips'))$('pasteClips').disabled=!clipClipboard?.clips.length}
function clipClipboardAction(action,newLane=false){if(action==='c'||action==='x'){if(!activeSelection().length)throw Error('Select one or more clips first.');clipClipboard=copyClipSelection(project,activeSelection().map(c=>c.id));if(action==='x')erase(false);status((action==='x'?'Cut ':'Copied ')+clipClipboard.clips.length+' clips. Paste into the selected lane with Ctrl/⌘ V, or a new lane with Ctrl/⌘ Shift V.');updateSelectionBar()}else{if(!clipClipboard)throw Error('Copy or cut clips first.');const test=clone(project),clips=pasteClipSelection(test,clipClipboard,time,{targetLaneId:selectedLane,newLane});checkpoint();project=test;selectionIds=new Set(clips.map(c=>c.id));selected=clips.at(-1).id;selectedLane=clips.at(-1).layer;changed();status('Pasted '+clips.length+' clips at the playhead.')}}
function setClipGroup(remove=false){const test=clone(project),ids=activeSelection().map(c=>c.id);if(remove)ungroupClips(test,ids);else groupClips(test,ids);checkpoint();project=test;changed();status(remove?'Selection ungrouped.':'Clips grouped. Selecting one selects the group.')}
for(const [id,fn]of [['selectAllClips',selectAllClips],['copyClips',()=>clipClipboardAction('c')],['cutClips',()=>clipClipboardAction('x')],['pasteClips',()=>clipClipboardAction('v')],['groupClips',()=>setClipGroup()],['ungroupClips',()=>setClipGroup(true)]])click(id,fn);
click('timelineAddKey',addCurrentKey);click('timelineDeleteKey',deleteCurrentKey);click('timelinePrevKey',()=>navigateKey(-1));click('timelineNextKey',()=>navigateKey(1));click('openKeyframes',()=>{if(mobileEditor()&&mobilePanel!=='inspector')setMobilePanel('inspector');$('keyframeSection')?.scrollIntoView?.({block:'nearest'})});
let librarySize;try{librarySize=clamp(Number((window.KitPreferences||localStorage).getItem('localkit:librarySize'))||100,60,180)}catch{librarySize=100}
function applyLibrarySize(){document.body.style.setProperty('--library-size',librarySize/100);$('librarySize').value=librarySize;$('librarySizeValue').textContent=librarySize+'%'}
$('librarySize').oninput=e=>{librarySize=clamp(+e.target.value,60,180);applyLibrarySize();try{(window.KitPreferences||localStorage).setItem('localkit:librarySize',librarySize)}catch{}};applyLibrarySize();
commands.push(['Select all clips','Ctrl / ⌘ A',selectAllClips],['Copy clips','Ctrl / ⌘ C',()=>clipClipboardAction('c')],['Cut clips','Ctrl / ⌘ X',()=>clipClipboardAction('x')],['Paste clips at playhead','Ctrl / ⌘ V · selected lane',()=>clipClipboardAction('v')],['Paste clips into new lane','Ctrl / ⌘ Shift V',()=>clipClipboardAction('v',true)],['Group clips','Ctrl / ⌘ G',()=>setClipGroup()],['Ungroup clips','Ctrl / ⌘ Shift G',()=>setClipGroup(true)]);

function drawPreviewGuides(){if(previewGuides.x===null&&previewGuides.y===null)return;ctx.save();ctx.strokeStyle='#66d9ef';ctx.lineWidth=1.5*project.width/(canvas.getBoundingClientRect().width||project.width);ctx.setLineDash([8,6]);ctx.beginPath();if(previewGuides.x!==null){ctx.moveTo(previewGuides.x,0);ctx.lineTo(previewGuides.x,project.height)}if(previewGuides.y!==null){ctx.moveTo(0,previewGuides.y);ctx.lineTo(project.width,previewGuides.y)}ctx.stroke();ctx.restore()}
function applySnapSettings(){ $('previewSnap').checked=settings.previewSnap!==false;$('snap').checked=settings.timelineSnap!==false }
$('previewSnap').onchange=e=>window.KitSettings.update({previewSnap:e.target.checked});$('snap').onchange=e=>window.KitSettings.update({timelineSnap:e.target.checked});window.addEventListener('kit-settings',applySnapSettings);applySnapSettings();
let boundaryClipId=null;
function boundaryButtons(lane){if(lane.kind==='audio'||lane.locked)return'';const clips=project.clips.filter(c=>c.layer===lane.id).sort((a,b)=>a.start-b.start||(a.transition?.fromId===b.id?1:b.transition?.fromId===a.id?-1:0));return clips.slice(1).map((c,i)=>{const previous=clips[i],touch=Math.abs(endOf(previous)-c.start)<.05,connected=c.transition&&effectLookup.get(c.id)?.some(p=>p.to.id===c.id);return touch||connected?`<button class="boundary-transition" data-boundary="${c.id}" style="left:${(connected?c.start+c.transition.duration/2:c.start)*px}px" title="${connected?'Edit':'Add'} transition between ${escapeHTML(previous.name)} and ${escapeHTML(c.name)}" aria-label="${connected?'Edit':'Add'} transition">${connected?'⋈':'＋'}</button>`:''}).join('')}
function openBoundaryTransition(id){boundaryClipId=id;const c=project.clips.find(c=>c.id===id);if(!c)return;selected=c.id;selectionIds=new Set([c.id]);const before=previousClip(project,c);$('boundaryTitle').textContent=(before?.name||'Previous clip')+' → '+c.name;$('boundaryEffect').innerHTML=Object.entries(TRANSITIONS).map(([key,label])=>`<option value="${key}" ${key===(c.transition?.type||'dissolve')?'selected':''}>${label}</option>`).join('');$('boundaryDuration').value=c.transition?.duration||.5;$('boundaryStatus').textContent='';$('boundaryRemove').disabled=!c.transition;$('boundaryDialog').showModal()}
click('boundaryApply',()=>{try{const next=clone(project);applyTransition(next,boundaryClipId,$('boundaryEffect').value,+$('boundaryDuration').value);checkpoint();project=next;changed();$('boundaryDialog').close()}catch(e){$('boundaryStatus').textContent=e.message}});click('boundaryRemove',()=>{const c=project.clips.find(c=>c.id===boundaryClipId);if(!c)return;requireUnlocked(c);checkpoint();closeTransition(c);changed();$('boundaryDialog').close()});

const decodedAudioCache=new Map();
async function decodedAudio(asset){if(decodedAudioCache.has(asset.id))return decodedAudioCache.get(asset.id);const task=(async()=>{const context=new AudioContext();try{try{return await context.decodeAudioData(await(asset.proxy||asset.file).arrayBuffer())}catch(error){if(!window.DinnerMedia)throw error;const m=window.DinnerMedia,input=new m.Input({source:new m.BlobSource(asset.proxy||asset.file),formats:m.ALL_FORMATS});try{const track=await input.getPrimaryAudioTrack();if(!track)throw Error('This file has no audio track.');const sink=new m.AudioBufferSink(track),chunks=[];let length=0,rate=48000,channels=1;for await(const chunk of sink.buffers()){chunks.push(chunk);rate=chunk.buffer.sampleRate;channels=chunk.buffer.numberOfChannels;length=Math.max(length,Math.round(chunk.timestamp*rate)+chunk.buffer.length)}if(!length)throw Error('No audio samples could be decoded.');const result=context.createBuffer(channels,length,rate);for(const chunk of chunks)for(let ch=0;ch<channels;ch++)result.getChannelData(ch).set(chunk.buffer.getChannelData(ch),Math.round(chunk.timestamp*rate));return result}finally{input.dispose()}}}finally{await context.close()}})();decodedAudioCache.set(asset.id,task);if(decodedAudioCache.size>2)decodedAudioCache.delete(decodedAudioCache.keys().next().value);try{return await task}catch(e){decodedAudioCache.delete(asset.id);throw e}}
async function analyzeAudioAsset(asset){const audio=await decodedAudio(asset),channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));let data;if(typeof Worker==='function'){const worker=window.KitOfflineWorkers?.create?window.KitOfflineWorkers.create('analysis'):new Worker('analysis-worker.js');try{const copies=channels.map(c=>c.slice());data=await new Promise((resolve,reject)=>{worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data);worker.onerror=e=>reject(Error(e.message||'Audio analysis failed.'));worker.postMessage({channels:copies,sampleRate:audio.sampleRate},copies.map(c=>c.buffer))})}finally{worker.terminate()}}else data=analyzePCM(channels,audio.sampleRate);Object.assign(asset.descriptor,{waveform:data.waveform,beats:data.beats});if(project.assets.some(a=>a.id===asset.id)){renderTimeline();scheduleSave()}return data}
function paintClipPosters(){const rows=[];for(const node of $('tracks').querySelectorAll('.clip.video,.clip.image')){const c=project.clips.find(x=>x.id===node.dataset.clip),a=c&&sourceAsset(c);if(a&&node.offsetWidth>=45)rows.push({node,c,a});}window.DinnerVideoFilmstrip?.paint(rows,()=>playing||exporting||proxyBusy||switchingProject);}
function paintWaveforms(){const clips=new Map(project.clips.map(c=>[c.id,c])),metadata=new Map(project.assets.map(a=>[a.id,a]));for(const node of $('tracks').querySelectorAll('[data-clip]')){const c=clips.get(node.dataset.clip),a=metadata.get(c?.assetId);if(c?.groupId)node.classList.add('grouped');if(!a?.waveform?.length)continue;const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 256 40');svg.setAttribute('preserveAspectRatio','none');svg.classList.add('timeline-waveform');let path='';for(let i=0;i<128;i++){const t=c.in+(i/128)*c.duration*c.speed,index=Math.floor(t/a.duration*a.waveform.length),v=(a.waveform[index]||0)*18;path+=`M${i*2} ${20-v}v${v*2} `}const line=document.createElementNS('http://www.w3.org/2000/svg','path');line.setAttribute('d',path);line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','1.4');svg.append(line);node.prepend(svg);if(c.groupId)node.classList.add('grouped')}}
function addProjectMarkers(rows){project.markers??=[];if(project.markers.length+rows.length>10000)throw Error('Maximum 10,000 markers.');project.markers.push(...rows.map(row=>({id:uniqueId(),...row})));project.markers.sort((a,b)=>a.time-b.time)}
click('audioAnalyze',()=>{$('beatOffset').value=current()?.start||time;$('audioAnalysisDialog').showModal()});
click('detectBeats',async()=>{const c=current(),asset=c&&sourceAsset(c);if(!asset||!['video','audio'].includes(c.type))throw Error('Select an audio or video clip first.');$('detectBeats').disabled=true;const owner=project;$('audioAnalysisStatus').textContent='Decoding and analyzing audio locally…';try{const data=await analyzeAudioAsset(asset);if(project!==owner)return;const rows=data.beats.filter(t=>t>=c.in&&t<c.in+c.duration*c.speed).map(t=>({time:c.start+(t-c.in)/c.speed,label:'Detected beat',type:'beat'}));checkpoint();addProjectMarkers(rows);changed();$('audioAnalysisStatus').textContent=rows.length+' beat markers added. Alt-click a marker to remove it.'}catch(e){$('audioAnalysisStatus').textContent=e.message}finally{$('detectBeats').disabled=false}});
click('addMarker',()=>{checkpoint();addProjectMarkers([{time,label:($('markerLabel').value.trim()||'Marker').slice(0,80),type:'marker'}]);changed()});click('clearBeatMarkers',()=>{checkpoint();project.markers=(project.markers||[]).filter(m=>m.type!=='beat');changed()});click('addBeatGrid',()=>{const bpm=+$('beatBPM').value,start=+$('beatOffset').value,end=current()?endOf(current()):projectDuration(project);if(!Number.isFinite(bpm)||bpm<20||bpm>300||!Number.isFinite(start)||start<0||start>=end)throw Error('Use 20–300 BPM and a start before the clip ends.');const rows=[];for(let t=start;t<end;t+=60/bpm)rows.push({time:t,label:bpm+' BPM',type:'beat'});checkpoint();addProjectMarkers(rows);changed();$('audioAnalysisStatus').textContent=rows.length+' beat markers added.'});
click('captionBtn',()=>$('captionsDialog').showModal());
function importCaptionCues(cues,offset=0){const next=clone(project),clips=captionClips(next,cues,offset);checkpoint();project=next;selectionIds=new Set(clips.map(c=>c.id));selected=clips[0]?.id||null;changed();return clips}
$('captionInput').onchange=safe(async e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>2000000)throw Error('Use caption files smaller than 2 MB.');const offset=+$('captionOffset').value;if(!Number.isFinite(offset)||offset<0)throw Error('Use a nonnegative offset.');try{const clips=importCaptionCues(parseCaptions(await file.text()),offset);$('captionStatus').textContent=clips.length+' editable captions imported.'}catch(e){$('captionStatus').textContent=e.message}finally{$('captionInput').value=''}});
for(const format of ['srt','vtt'])click(format==='srt'?'exportSRT':'exportVTT',()=>{let clips=project.clips.filter(c=>c.caption);if(!clips.length)clips=activeSelection().filter(c=>c.type==='text');if(!clips.length)throw Error('Import captions or select text clips to export.');const cues=clips.sort((a,b)=>a.start-b.start).map(c=>({start:c.start,end:endOf(c),text:c.text}));download(new Blob([serializeCaptions(cues,format)],{type:format==='vtt'?'text/vtt':'text/plain'}),filename()+'.'+format)});
commands.push(['Captions','Import SRT / VTT · local speech',()=>$('captionsDialog').showModal()],['Audio waveforms and beats','Timeline',()=>$('audioAnalysisDialog').showModal()],['Preview snapping','Toggle',()=>window.KitSettings.update({previewSnap:!$('previewSnap').checked})],['Timeline snapping','Toggle',()=>window.KitSettings.update({timelineSnap:!$('snap').checked})]);

let speechWorker=null,speechFiles=[],captionOwner=null;
$('speechModelFolder').onchange=async e=>{speechFiles=Array.from(e.target.files||[]);$('speechModelState').textContent=speechFiles.length?speechFiles.length+' local model files selected. Include config/tokenizer files and onnx/encoder_model_quantized.onnx + decoder_model_merged_quantized.onnx.':'No model folder selected.'};
function stopSpeech(){speechWorker?.terminate();speechWorker=null;$('autoCaption').disabled=false;$('cancelAutoCaption').disabled=true;captionOwner=null}
click('cancelAutoCaption',()=>{stopSpeech();$('captionStatus').textContent='Recognition canceled. No captions were added.'});
click('autoCaption',async()=>{const c=current(),asset=c&&sourceAsset(c);if(!asset||!['audio','video'].includes(c.type))throw Error('Select an audio/video clip first.');if(c.duration>900)throw Error('Trim or split the source into clips of 15 minutes or less.');const allow=$('allowSpeechDownload').checked;if(!allow&&!speechFiles.length)throw Error('Choose a downloaded model folder or explicitly enable the optional model download.');$('autoCaption').disabled=true;$('cancelAutoCaption').disabled=false;$('captionStatus').textContent='Decoding selected clip audio locally…';captionOwner=project;const owner=project,clip=clone(c);try{const audio=await decodedAudio(asset);if(captionOwner!==owner)return;const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i)),pcm=new Float32Array(Math.ceil(clip.duration*16000));for(let i=0;i<pcm.length;i++){const at=(clip.in+i/16000*clip.speed)*audio.sampleRate,left=Math.floor(at),fraction=at-left;let value=0;for(let ch=0;ch<audio.numberOfChannels;ch++){const data=channels[ch];value+=(data[left]||0)*(1-fraction)+(data[left+1]||0)*fraction}pcm[i]=value/audio.numberOfChannels}const files=[];for(const file of speechFiles){const path=(file.webkitRelativePath||file.name).split('/');if(path.length>1)path.shift();files.push([path.join('/'),await file.arrayBuffer()])}if(captionOwner!==owner)return;speechWorker=window.KitOfflineWorkers?.create?window.KitOfflineWorkers.create('speech'):new Worker('speech-worker.js');speechWorker.onmessage=e=>{const data=e.data;if(data.type==='status')$('captionStatus').textContent=data.message;if(data.type==='error'){$('captionStatus').textContent='Recognition failed: '+data.message;stopSpeech()}if(data.type==='result'){try{if(project!==owner)throw Error('Project changed during recognition; no captions were added.');const chunks=data.result.chunks||[],cues=chunks.map(x=>({start:Math.max(0,x.timestamp?.[0]||0),end:Math.min(clip.duration,x.timestamp?.[1]??clip.duration),text:x.text.trim()})).filter(x=>x.text&&x.end>x.start);if(!cues.length)throw Error('No speech was detected.');importCaptionCues(cues,clip.start);$('captionStatus').textContent=cues.length+' editable captions generated locally.'}catch(e){$('captionStatus').textContent=e.message}finally{stopSpeech()}}};speechWorker.onerror=e=>{$('captionStatus').textContent='Speech runtime failed: '+(e.message||'unsupported browser');stopSpeech()};speechWorker.postMessage({type:'transcribe',audio:pcm.buffer,allowDownload:allow,files},[pcm.buffer,...files.map(x=>x[1])])}catch(e){$('captionStatus').textContent=e.message;stopSpeech()}});
window.addEventListener('pagehide',stopSpeech);

async function exportPNGSequence(range){
 const fps=Number($('exportFPS').value),total=Math.ceil(range.duration*fps),previousTime=time;
 if(!window.JSZip){messageExport('Local ZIP library is missing. Restore the full offline package.');return;}
 if(total>300||project.width*project.height*total>800000000){messageExport('PNG sequence is limited to 300 frames and 800 million output pixels per ZIP. Choose a shorter range or lower resolution.');return;}
 pause();window.DinnerVideoFilmstrip?.stop();exporting=true;exportAbort=false;document.body.classList.add('exporting');$('startExport').disabled=true;$('cancelExport').disabled=false;$('downloadExport').hidden=true;$('exportPreview').hidden=true;$('exportPreview').pause();messageExport('Preparing transparent PNG sequence…',1);
 const zip=new window.JSZip(),renderCanvas=document.createElement('canvas');let bytes=0;
 try{
  await prepareTitleFonts();
  for(let frame=0;frame<total;frame++){
   if(exportAbort)throw Error('Export cancelled.');time=range.start+frame/fps;
   for(const base of visualClips){
    if(base.type!=='video'||!previewActiveAt(base,time)||project.lanes.find(l=>l.id===base.layer)?.hidden)continue;
    const c=sampleClip(base,time-base.start),m=mediaFor(c);if(!m)throw Error('Relink '+c.name+' before export.');
    pauseMedia(m);await waitMedia(m.element);const a=sourceAsset(c),target=Math.max(0,Math.min((a.duration||Infinity)-.001,c.in+(time-c.start)*c.speed));
    if(Math.abs(m.element.currentTime-target)>.001){m.element.currentTime=target;await waitMedia(m.element);}
   }
   if(exportAbort)throw Error('Export cancelled.');
   draw(renderCanvas,exportFrameSources,true);
   const png=await new Promise((resolve,reject)=>renderCanvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG frame could not be encoded.')),'image/png'));
   bytes+=png.size;if(bytes>128*1024*1024)throw Error('PNG sequence exceeds 128 MiB. Export a shorter range.');zip.file('frame_'+String(frame+1).padStart(5,'0')+'.png',png);
   messageExport('Rendering transparent PNG frames · '+(frame+1)+' / '+total,5+frame/total*85);
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  zip.file('sequence.json',JSON.stringify({fps,width:project.width,height:project.height,frames:total,startSeconds:range.start,alpha:true,audio:false},null,2));
  const blob=await zip.generateAsync({type:'blob',compression:'STORE'},progress=>{if(exportAbort)throw Error('Export cancelled.');messageExport('Packing PNG frames locally…',90+progress.percent/10);});
  if(exportAbort)throw Error('Export cancelled.');if(exportURL)URL.revokeObjectURL(exportURL);exportURL=url(blob);$('downloadExport').href=exportURL;$('downloadExport').download=filename()+'-frames.zip';$('downloadExport').hidden=false;messageExport('Done. '+total+' transparent PNG frames are ready to download. Audio is not included.',100);
 }catch(e){messageExport(exportAbort?'Export cancelled.':e.message,0);}
 finally{exporting=false;document.body.classList.remove('exporting');$('startExport').disabled=false;$('cancelExport').disabled=true;time=Math.min(previousTime,projectDuration(project));syncMedia(true);draw();updatePlayhead();paintClipPosters();}
}

async function acceleratedExport(fallback,range,bitrates){
 const m=window.DinnerMedia,format=$('exportFormat').value,fps=+$('exportFPS').value,duration=range.duration,quality=+$('exportQuality').value,previousTime=time;
 if(!m||!globalThis.VideoEncoder){if(fallback)return false;messageExport('WebCodecs is unavailable in this browser. Choose Compatibility export.');return true}
 if(mediaClips.some(c=>c.preservePitch&&Math.abs(c.speed-1)>.0001&&!c.muted&&!project.lanes.find(l=>l.id===c.layer)?.muted&&endOf(c)>range.start&&c.start<range.end)){
  if(fallback)return false;
  messageExport('Pitch-preserving clips require real-time Compatibility export. Select Auto or Compatibility.');return true;
 }
 const bitrate=bitrates.video||Math.min(50000000,Math.max(2500000,project.width*project.height*fps*(quality===18?.18:quality===28?.06:.1))),audioClips=mediaClips.filter(c=>!c.muted&&!project.lanes.find(l=>l.id===c.layer)?.muted&&!project.lanes.find(l=>l.id===c.layer)?.hidden),inputs=new Map(),iterators=new Map(),decoded=new Map();let audioSource,videoSource,success=false,canceled=false;
 if(!await m.canEncodeVideo('avc',{width:project.width,height:project.height,frameRate:fps,bitrate})||audioClips.length&&!await m.canEncodeAudio('aac',{numberOfChannels:2,sampleRate:48000,bitrate:bitrates.audio})){if(fallback)return false;messageExport('H.264/AAC WebCodecs encoding is unsupported for this resolution. Choose Compatibility export.');return true}
 pause();window.DinnerVideoFilmstrip?.stop();exporting=true;exportAbort=false;document.body.classList.add('exporting');$('startExport').disabled=true;$('cancelExport').disabled=false;$('downloadExport').hidden=true;$('exportPreview').hidden=true;messageExport('Preparing frame-by-frame WebCodecs export…',1);
 try{
  await prepareTitleFonts();
  for(const c of visualClips.filter(c=>c.type==='video'&&!project.lanes.find(l=>l.id===c.layer)?.hidden)){
   if(exportAbort)throw Error('Export canceled.');let input=inputs.get(c.assetId);if(!input){const asset=sourceAsset(c);input=new m.Input({source:new m.BlobSource(asset.proxy||asset.file),formats:m.ALL_FORMATS});inputs.set(c.assetId,input)}const track=await input.getPrimaryVideoTrack();if(!track||!await track.canDecode())throw Error('WebCodecs cannot decode '+c.name+'.');const sink=new m.CanvasSink(track,{poolSize:2}),start=Math.max(0,Math.ceil((c.start-range.start)*fps)),end=Math.min(Math.ceil(duration*fps),Math.ceil((endOf(c)-range.start)*fps)),stamps={*[Symbol.iterator](){for(let f=start;f<end;f++)yield c.in+(range.start+f/fps-c.start)*c.speed}};iterators.set(c.id,sink.canvasesAtTimestamps(stamps));
  }
  for(const c of audioClips){if(exportAbort)throw Error('Export canceled.');if(decoded.has(c.assetId))continue;const asset=sourceAsset(c);try{decoded.set(c.assetId,await decodedAudio(asset))}catch(error){if(c.type==='audio')throw error;const input=inputs.get(c.assetId),track=input&&await input.getPrimaryAudioTrack();if(track)throw error;decoded.set(c.assetId,null)}}
  fastOutput=new m.Output({format:format==='mp4'?new m.Mp4OutputFormat({fastStart:'in-memory'}):new m.MkvOutputFormat(),target:new m.BufferTarget()});
  const hardware=await m.canEncodeVideo('avc',{width:project.width,height:project.height,frameRate:fps,bitrate,hardwareAcceleration:'prefer-hardware'});
  // Set the full canvas size before CanvasSource captures its dimensions.
  time=range.start;draw();videoSource=new m.CanvasSource(canvas,{codec:'avc',bitrate,hardwareAcceleration:hardware?'prefer-hardware':'no-preference'});fastOutput.addVideoTrack(videoSource,{frameRate:fps});
  const audible=audioClips.filter(c=>decoded.get(c.assetId));if(audible.length){audioSource=new m.AudioBufferSource({codec:'aac',bitrate:bitrates.audio});fastOutput.addAudioTrack(audioSource)}await fastOutput.start();
  const sampleRate=48000,total=Math.ceil(duration*fps);
  for(let frame=0;frame<total;frame++){
   if(exportAbort)throw Error('Export canceled.');time=range.start+frame/fps;
   for(const c of visualClips)if(c.type==='video'&&previewActiveAt(c,time)&&iterators.has(c.id)){const result=await iterators.get(c.id).next();if(!result.value)throw Error('No video frame was decoded for '+c.name+'.');exportFrameSources.set(c.id,result.value.canvas)}
   if(audioSource&&frame%fps===0){const length=Math.min(sampleRate,Math.ceil((duration-frame/fps)*sampleRate)),buffer=new AudioBuffer({length,numberOfChannels:2,sampleRate});for(const c of audible){if(c.start>=time+length/sampleRate||endOf(c)<=time)continue;const source=decoded.get(c.assetId),lane=project.lanes.find(l=>l.id===c.layer),start=Math.max(0,Math.ceil((c.start-time)*sampleRate)),end=Math.min(length,Math.ceil((endOf(c)-time)*sampleRate));for(let block=start;block<end;block+=128){const endBlock=Math.min(end,block+128),at=time+block/sampleRate,sampled=sampleClip(c,at-c.start),gain=videoClipAudioGain(sampled,lane,at)*transitionPose(c,at,effectLookup.get(c.id)||[],project.width,project.height).audio;for(let ch=0;ch<2;ch++){const input=source.getChannelData(Math.min(ch,source.numberOfChannels-1)),output=buffer.getChannelData(ch);for(let i=block;i<endBlock;i++){const sourceTime=(c.in+(time+i/sampleRate-c.start)*c.speed)*source.sampleRate,index=Math.floor(sourceTime),fraction=sourceTime-index;output[i]+=((input[index]||0)*(1-fraction)+(input[index+1]||0)*fraction)*gain}}}}await audioSource.add(buffer)}
   draw();await videoSource.add(frame/fps,Math.min(1/fps,duration-frame/fps));if(frame%4===0){messageExport('WebCodecs '+(hardware?'hardware-assisted':'native')+' export · '+Math.round(frame/total*100)+'%',5+frame/total*90);await new Promise(resolve=>setTimeout(resolve,0))}
  }
  videoSource.close();audioSource?.close();await fastOutput.finalize();if(exportAbort)throw Error('Export canceled.');const blob=new Blob([fastOutput.target.buffer],{type:format==='mp4'?'video/mp4':'video/x-matroska'});if(exportURL)URL.revokeObjectURL(exportURL);exportURL=url(blob);$('downloadExport').href=exportURL;$('downloadExport').download=filename()+'.'+format;$('downloadExport').hidden=false;if(format==='mp4'){$('exportPreview').src=exportURL;$('exportPreview').hidden=false}messageExport('Done. '+format.toUpperCase()+' encoded locally with WebCodecs.',100);success=true;
 }catch(error){canceled=exportAbort;try{await fastOutput?.cancel()}catch{}if(canceled)messageExport('Export canceled.');else if(!fallback)messageExport('WebCodecs export failed: '+error.message+' Choose Compatibility export.');else messageExport('WebCodecs unavailable for this project. Switching to compatibility export…');}
 finally{for(const iterator of iterators.values())try{await iterator.return()}catch{}for(const input of inputs.values())input.dispose();exportFrameSources.clear();fastOutput=null;exporting=false;document.body.classList.remove('exporting');$('startExport').disabled=false;$('cancelExport').disabled=true;time=Math.min(previousTime,projectDuration(project));draw();updatePlayhead();paintClipPosters()}
 return success||canceled||!fallback;
}

function closeTransition(c){if(!c.transition)return;const before=project.clips.find(x=>x.id===c.transition.fromId),shift=before&&before.layer===c.layer?Math.max(0,endOf(before)-c.start):0;for(const item of project.clips)if(item.layer===c.layer&&item.start>=c.start&&item.id!==before?.id)item.start+=shift;delete c.transition}



// Refresh is explicit, undoable, and uses a new asset id so other projects and
// history keep their original audio. Locked lanes and shorter source ranges fail safely.
async function importMusicSnapshot(file,source){
 if(exporting||importing||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 if(!window.ProjectBridge?.validMusicSource(source))return importFiles([file],true);
 importing=true;pause();const owner=project;
 try{status('Loading music snapshot locally…');const loaded=await loadAsset(file);
 if(project!==owner)throw Error('Project changed before import.');
 if(loaded.type!=='audio')throw Error('Music snapshot must be audio.');
 loaded.descriptor.musicSource=source;
 checkpoint();project.assets.push(loaded.descriptor);changed();status('Imported linked music snapshot. Refresh from its media actions.');
 }finally{importing=false}
}
async function refreshMusicSnapshot(assetId){
 if(exporting||importing||proxyBusy||switchingProject)throw Error('Wait for media processing to finish.');
 const descriptor=project.assets.find(a=>a.id===assetId),source=descriptor?.musicSource;
 if(!window.ProjectBridge?.validMusicSource(source))throw Error('This media has no saved music source.');
 const owner=project,revision=editRevision;
 importing=true;pause();$('editorShell').inert=true;let loaded,committed=false;
 try{
  status('Rendering updated music locally…');
  const fresh=await window.ProjectBridge.refreshMusic(source);
  if(project!==owner||editRevision!==revision)throw Error('Project changed during refresh. Retry.');
  loaded=await loadAsset(fresh.file);
  if(project!==owner||editRevision!==revision)throw Error('Project changed during refresh. Retry.');
  if(loaded.type!=='audio')throw Error('Music snapshot must be audio.');
  const references=window.ProjectBridge.musicRefreshRange(project.clips,project.lanes,assetId,loaded.duration);
  loaded.descriptor.musicSource=fresh.source;
  const next=clone(project);
  next.assets=next.assets.map(a=>a.id===assetId?loaded.descriptor:a);
  for(const c of next.clips)if(c.assetId===assetId)c.assetId=loaded.id;
  validateVideoProject(next);checkpoint();project=next;committed=true;changed();
  await dbReady;if(db)await persist();
  status('Music refreshed; '+references.length+' timeline clip(s) kept their original edits.');
 }finally{
  if(loaded&&!committed){assets.delete(loaded.id);if(loaded.url){URL.revokeObjectURL(loaded.url);objectURLs.delete(loaded.url)}}
  importing=false;$('editorShell').inert=false;
 }
}
const importProjectDialog=$('importProjectDialog');
click('importProject',()=>importProjectDialog.showModal());
click('importProjectFile',()=>{importProjectDialog.close();$('backupInput').click()});
const projectTypeList=importProjectDialog.querySelector('.project-import-options');
for(const kind of ['photo','audio','music']){
 window.ProjectBridge?.install({kind,host:projectTypeList,owner:()=>project,canImport:()=>!exporting&&!importing&&!proxyBusy&&!switchingProject,onImport:(file,source)=>kind==='music'&&source?importMusicSnapshot(file,source):importFiles([file],true),status});
 const choice=$(kind+'ProjectBrowser');
 if(!choice)continue;
 const open=choice.onclick;
 choice.textContent=choice.textContent.replace(' projects',' project');
 choice.onclick=()=>{importProjectDialog.close();open()};
}

const laneControls=document.createElement('button');laneControls.textContent='Lane order';laneControls.id='laneOrderControls';$('addVideoLane').parentElement.append(laneControls);laneControls.onclick=()=>{const d=document.createElement('dialog');d.setAttribute('aria-label','Lane order');const title=document.createElement('h2');title.textContent='Lane order';d.append(title);function rows(){d.querySelectorAll('[data-lane-order]').forEach(n=>n.remove());const lanes=orderedLanes(project);for(const lane of lanes){const row=document.createElement('div');row.dataset.laneOrder='';row.textContent=lane.name+' ';for(const [text,step]of [['Move up',-1],['Move down',1]]){const b=document.createElement('button');b.textContent=text;b.setAttribute('aria-label',text+' '+lane.name);const index=lanes.findIndex(l=>l.id===lane.id),other=lanes[index+step];b.disabled=!other;b.onclick=()=>{checkpoint();reorderLane(project,lane.id,other.id,step<0);changed();rows()};row.append(b)}d.append(row)}}const close=document.createElement('button');close.type='button';close.textContent='\u00d7';close.setAttribute('aria-label','Close');close.title='Close';close.style.cssText='position:absolute;top:8px;right:8px;width:32px;height:32px;padding:0;font-size:20px;line-height:1;min-width:0';close.onclick=()=>d.close();d.append(close);rows();document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal()};
window.ImageHandoff?.installVideo({canEdit:()=>!exporting&&!importing&&!proxyBusy&&!switchingProject,projectId:()=>projectId,asset:id=>assets.get(id),persist:async()=>{await dbReady;if(!db)throw Error('Browser storage is required for an image handoff.');await persist()},status,replace:async row=>{if(projectId!==row.projectId)throw Error('Open the original video project first.');const references=project.clips.filter(c=>c.assetId===row.assetId);if(!project.assets.some(a=>a.id===row.assetId))throw Error('This source is no longer in the media library.');if(references.some(c=>project.lanes.find(l=>l.id===c.layer)?.locked))throw Error('Unlock the affected lanes before replacing this image.');importing=true;$('editorShell').inert=true;try{const asset=await loadAsset(row.result);if(projectId!==row.projectId||references.some(c=>!project.clips.includes(c)))throw Error('The project changed during replacement. Review it and try again.');checkpoint();project.assets=project.assets.map(a=>a.id===row.assetId?asset.descriptor:a);const previous=assets.get(row.assetId),rx=asset.width/previous.width,ry=asset.height/previous.height;for(const c of references){c.assetId=asset.id;c.crop={x:c.crop.x*rx,y:c.crop.y*ry,w:c.crop.w*rx,h:c.crop.h*ry}}changed();await persist();}finally{importing=false;$('editorShell').inert=false}}});
window.DinnerLearning?.install({app:'video',ready:dbReady,start:async()=>{await newVideoProject();checkpoint();project.name='Title sequence';project.lanes.push({id:2,name:'Subtitle',kind:'video',muted:false,locked:false,hidden:false});const title=makeClip(null,project,0,0);title.text='Your story starts here';title.fontSize=64;title.duration=6;title.fadeIn=.5;title.fadeOut=.5;const subtitle=makeClip(null,project,1,2);subtitle.text='Edit this subtitle';subtitle.fontSize=32;subtitle.y+=100;subtitle.duration=5;project.clips.push(title,subtitle);changed();if(db)await persist()},status});
window.DinnerWorkshop?.register({app:"video",ready:dbReady,canImport:()=>!exporting&&!importing&&!proxyBusy&&!switchingProject,importFiles:files=>importFiles(files,true),status,publish:async()=>{pause();draw();const blob=await new Promise(r=>canvas.toBlob(r,"image/png"));if(!blob)throw Error("Could not render current frame.");return new File([blob],filename()+"-frame.png",{type:"image/png"})}});

window.addEventListener('kit-backup-flush',e=>e.detail.waitUntil((async()=>{if(!db||importing||exporting||switchingProject||proxyBusy)throw Error('Wait for video storage and media processing before backing up.');await persist()})()));
