/* Local named workspaces; media remains in IndexedDB, with an in-memory fallback. */
(()=>{'use strict';window.LocalProjects={async mount({host,app,capture,restore,blank,name,rename,startUnselected=false,blocked=()=>false,preferCurrent=()=>false,autosave=()=>true,requested=()=>globalThis.URLSearchParams?new URLSearchParams(globalThis.location?.search||"").get("project"):null,status=()=>{}}){let entries=[],active=null,db=null,timer,changing=false,dirty=false,editRevision=0,capturePending=false,chain=Promise.resolve();const clone=x=>structuredClone(x),id=()=>app+':'+(crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));host.classList.add('project-library');host.innerHTML='<div class="project-library-heading"><button class="project-collapse" aria-expanded="true" aria-label="Collapse projects" title="Collapse projects">☰</button><h2>Projects</h2></div><div class="project-library-content"><div class="project-library-toolbar"><button class="project-new primary">＋ New project</button></div><input class="project-search" type="search" name="projectSearch" autocomplete="off" placeholder="Search projects…" aria-label="Find project"><div class="project-rows"></div><small class="project-storage" role="status"></small></div>';const $=s=>host.querySelector(s),report=error=>{$('.project-storage').textContent=error||(!db?'Session only. Download a backup to keep your work.':'')},current=()=>entries.find(e=>e.id===active);function draw(){const search=$('.project-search'),list=$('.project-rows'),q=search.value.trim().toLowerCase();
 search.hidden=entries.length<7&&!q;
 const matches=entries.filter(e=>e.name.toLowerCase().includes(q)).sort((a,b)=>b.updated-a.updated);
 list.replaceChildren();
 if(!matches.length){const empty=document.createElement('p');empty.className='project-list-empty';empty.textContent=q?'No matching projects.':'No projects yet.';list.append(empty)}
 for(const entry of matches){const row=document.createElement('div');row.className='project-row dp-project-row'+(entry.id===active?' active':'');row.dataset.projectId=entry.id;const open=document.createElement('button');open.className='project-open dp-project-open';const title=document.createElement('b'),details=document.createElement('small');title.textContent=entry.name;const data=entry.data?.project?.audio||(app==='daw'?entry.data?.project:entry.data);details.textContent=(app==='cad'?(data?.objects?.length||0)+' objects':app==='office'?({document:'Document',slides:'Presentation',sheet:'Spreadsheet'}[data?.kind]||'Office project'):app==='soundboard'?(data?.pads?.length||0)+' sounds':app==='pdf'?(data?.pages?.length??entry.pageCount??0)+' pages':app==='recorder'?(data?.scenes?.length||0)+' scenes':(data?.tracks?.length||0)+' tracks · '+(data?.clips?.length||0)+' clips')+(db&&entry.stored!==true?' · Unsaved changes':'');open.append(title,details);open.title=entry.name;open.setAttribute('aria-pressed',String(entry.id===active));open.onclick=()=>guard(async()=>{await switchTo(entry.id);if(drawer?.open)drawer.close()});row.append(open);const trigger=document.createElement('button');trigger.type='button';trigger.className='dp-project-menu-trigger';trigger.textContent='⋯';trigger.setAttribute('aria-label','Actions for '+entry.name);trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false');
 const actions=document.createElement('div');actions.className='dp-project-actions';actions.setAttribute('popover','manual');actions.setAttribute('role','menu');actions.setAttribute('aria-label','Actions for '+entry.name);for(const[action,title]of[['rename','Rename project'],['clone','Clone project'],['save','Save Project'],['delete','Delete project']]){const button=document.createElement('button');button.dataset.projectAction=action;button.textContent=action==='save'?title:title.replace(' project','');button.title=title;button.setAttribute('aria-label',title+' '+entry.name);button.onclick=()=>guard(()=>act(action,entry.id));button.setAttribute('role','menuitem');button.tabIndex=-1;actions.append(button)}row.append(trigger,actions);$('.project-rows').append(row)}window.DinnerProjectOrder?.apply(list,app,entries.map(entry=>entry.id));report()}
async function transaction(fn){await window.DinnerProjectSafety?.ready;if(window.KitBackupRestoring||!db)return false;try{await new Promise((resolve,reject)=>{const tx=db.transaction('entries','readwrite');fn(tx.objectStore('entries'));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});return true}catch{window.KitStorage?.warn();db?.close();db=null;report('Storage failed · keep this tab open and download backups');status('Project library could not persist. Download a project backup.',true);return false}}function summary(e){return{id:app+':summary:'+e.id,projectId:e.id,app,meta:true,summary:true,name:e.name,updated:e.updated,pageCount:e.data?.pages?.length??e.pageCount??0}}async function hydrate(entry){if(!entry||entry.data!==undefined)return entry;if(!db)throw Error('Project data is unavailable. Import a downloaded backup.');const full=await new Promise((resolve,reject)=>{const r=db.transaction('entries').objectStore('entries').get(entry.id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});if(!full?.data)throw Error('Project could not be read.');Object.assign(entry,full,{stored:true});return entry}async function persist(entry,revision=editRevision){const written=await transaction(store=>{if(startUnselected&&entry)store.put(summary(entry));if(entry)store.put(entry);store.put({id:app+':active',app,meta:true,active})});if(entry)entry.stored=!!written&&revision===editRevision;if(written&&entry)window.WorkspaceManager?.saved({app,id:entry.id});return written}
async function captureEntry(entry){const revision=editRevision;capturePending=true;try{const data=clone(await capture());entry.data=data;entry.name=name(data)||'Untitled project';entry.updated=Date.now();dirty=revision!==editRevision;entry.stored=false;if(autosave())await persist(entry,revision);return revision}finally{capturePending=false}}
async function flush(){clearTimeout(timer);if(changing||!active)return;if(blocked()){timer=setTimeout(()=>queueFlush().catch(e=>report(e.message)),600);return}const entry=current();if(!entry)return;await captureEntry(entry);draw();if(dirty)timer=setTimeout(()=>queueFlush().catch(e=>report(e.message)),600)}function queueFlush(){chain=chain.then(flush,flush);return chain}function changed(){if(changing&&!capturePending)return;editRevision++;dirty=true;if(current())current().stored=false;clearTimeout(timer);timer=setTimeout(()=>queueFlush().catch(e=>report(e.message)),600)}async function guard(fn){if(changing||blocked())return;changing=true;try{await fn()}catch(e){status(e.message,true);report(e.message)}finally{changing=false}}
async function snapshot(){// Capture under the switch lock; edits arriving during capture remain dirty.
 clearTimeout(timer);await chain;const entry=current();if(entry){for(let retry=0;retry<3;retry++){await captureEntry(entry);if(!dirty)return}throw Error('Finish the current edits before switching projects.')}}
async function switchTo(next){if(next===active)return;await snapshot();const entry=entries.find(e=>e.id===next);if(!entry)return;await hydrate(entry);await restore(clone(entry.data));active=entry.id;draw();await persist();status('Opened '+entry.name)}async function create(supplied=null){await snapshot();const data=supplied||await blank();await restore(clone(data));const entry={id:id(),app,name:name(data)||'Untitled project',updated:Date.now(),data:clone(data)};entries.push(entry);active=entry.id;draw();await persist(entry);status('New project created')}
async function saveProject(target){
 const entry=entries.find(e=>e.id===target);
 if(!entry)return;
 if(target===active)await snapshot();
 await hydrate(entry);
 let data=entry.data,backup;
 const extension={audio:'dinneraudio',cad:'dinnercad',daw:'dinnerdaw',office:'dinneroffice',pdf:'dinnerpdf',recorder:'dinnerrecorder',soundboard:'dinnerboard'}[app];
 if(app==='audio')backup=await globalThis.DinnerBackup.pack(data.project,data.files,data.fonts||[]);
 else if(app==='office'||app==='cad')backup=JSON.stringify(data);
 else if(app==='daw'){
  const base64=buffer=>{
   const bytes=new Uint8Array(buffer),parts=[];
   for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
   return btoa(parts.join(''));
  };
  backup=JSON.stringify({...data,assets:data.assets.map(a=>a.wav?{id:a.id,name:a.name,data:base64(a.wav)}:a)});
 }else{
  if(app==='recorder'&&data.scenes.flatMap(scene=>scene.sources).reduce((total,source)=>total+(source.file?.size||0),0)>157286400)throw Error('Project backup exceeds 150 MB.');
  backup=await window.StudioKit.pack(data);
 }
 const filename=entry.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,150)+'.'+extension;
 const blob=backup instanceof Blob?backup:new Blob([backup],{type:'application/json'});
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download=filename;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
 status('Saved '+entry.name+'.');
}
async function act(action,target){if(action==='save'){await saveProject(target)}else if(action==='clone'){await snapshot();const source=await hydrate(entries.find(e=>e.id===target)),data=clone(source.data);rename(data,(source.name+' copy').slice(0,150));await restore(clone(data));const entry={id:id(),app,name:name(data),updated:Date.now(),data};entries.push(entry);active=entry.id;draw();await persist(entry)}else if(action==='rename'){const entry=await hydrate(entries.find(e=>e.id===target)),value=prompt('Project name',entry.name);if(!value?.trim())return;await snapshot();entry.name=value.trim().slice(0,150);rename(entry.data,entry.name);entry.updated=Date.now();if(target===active)await restore(clone(entry.data));draw();await persist(entry)}else{const entry=entries.find(e=>e.id===target);if(!confirm('Delete “'+entry.name+'” and its locally stored media? Downloaded backups are kept.'))return;await snapshot();if(target===active){const next=entries.find(e=>e.id!==target);if(next){await hydrate(next);await restore(clone(next.data));active=next.id}else{const data=await blank();await restore(clone(data));const fresh={id:id(),app,name:name(data),updated:Date.now(),data:clone(data)};entries.push(fresh);active=fresh.id;await persist(fresh)}}entries=entries.filter(e=>e.id!==target);await transaction(store=>{store.delete(target);if(startUnselected)store.delete(app+':summary:'+target);store.put({id:app+':active',app,meta:true,active})});if(startUnselected)await persist();draw();status('Project deleted')}}
window.addEventListener?.('beforeunload',e=>{if(active&&(dirty||capturePending||current()?.stored!==true||!db)){e.preventDefault();e.returnValue=''}});document.addEventListener('visibilitychange',()=>{if(document.hidden&&dirty&&autosave())queueFlush().catch(e=>report(e.message))});window.addEventListener?.('pagehide',()=>{if(dirty&&autosave())queueFlush().catch(()=>{})});$('.project-new').onclick=()=>guard(async()=>{await create();if(drawer?.open)drawer.close()});
$('.project-search').oninput=draw;
window.ProjectTransfer?.refresh();
const drawer=host.closest('dialog.dp-project-drawer');
if(drawer) $('.project-library-heading').hidden=true;
$('.project-collapse').onclick=()=>{
 const collapsed=host.classList.toggle('collapsed'),toggle=$('.project-collapse');
 toggle.setAttribute('aria-expanded',String(!collapsed));
 if(app!=='pdf'){
  const label=collapsed?'Expand projects':'Collapse projects';
  toggle.title=label;toggle.setAttribute('aria-label',label);
 }
 try{(window.KitPreferences||localStorage).setItem('dinnerplate:'+app+':project-collapse',String(collapsed))}catch{}
};
try{if(!drawer&&(window.KitPreferences||localStorage).getItem('dinnerplate:'+app+':project-collapse')==='true')$('.project-collapse').click()}catch{}
try{db=await new Promise((resolve,reject)=>{const r=indexedDB.open('dinnerplate-project-library',1);let settled=false;const timer=setTimeout(()=>{settled=true;reject(Error('Storage unavailable'))},4000);r.onupgradeneeded=()=>{if(settled){r.transaction?.abort();return}r.result.createObjectStore('entries',{keyPath:'id'})};r.onsuccess=()=>{clearTimeout(timer);if(settled){r.result.close();return}settled=true;resolve(r.result)};r.onerror=r.onblocked=()=>{clearTimeout(timer);settled=true;reject(Error('Storage unavailable'))}});db.onversionchange=()=>{db.close();db=null;for(const e of entries)e.stored=false;report()};let rows;if(startUnselected){const store=db.transaction('entries').objectStore('entries');const cached=await new Promise((resolve,reject)=>{const r=store.getAll(globalThis.IDBKeyRange?.bound(app+':summary:',app+':summary:\uffff'));r.onsuccess=()=>resolve(r.result.filter(e=>e.app===app&&e.summary));r.onerror=()=>reject(r.error)});const keys=await new Promise((resolve,reject)=>{const r=db.transaction('entries').objectStore('entries').getAllKeys(globalThis.IDBKeyRange?.bound(app+':',app+':\uffff'));r.onsuccess=()=>resolve(r.result.filter(k=>String(k).startsWith(app+':')&&!String(k).startsWith(app+':summary:')&&!['active','catalog'].includes(String(k).slice(app.length+1))));r.onerror=()=>reject(r.error)});const known=new Map(cached.map(e=>[e.projectId,e]));const missing=await Promise.all(keys.filter(k=>!known.has(k)).map(k=>new Promise((resolve,reject)=>{const r=db.transaction('entries').objectStore('entries').get(k);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})));await transaction(s=>missing.filter(e=>e&&!e.meta).forEach(e=>s.put(summary(e))));rows=keys.map(k=>{const cached=known.get(k),full=missing.find(e=>e?.id===k);return cached||(full?summary(full):null)}).filter(e=>e?.projectId).map(e=>({id:e.projectId,app:e.app,name:e.name,updated:e.updated,pageCount:e.pageCount}));}else rows=await new Promise((resolve,reject)=>{const r=db.transaction('entries').objectStore('entries').getAll(globalThis.IDBKeyRange?.bound(app+':',app+':\uffff'));r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});entries=rows.filter(e=>e.app===app&&!e.meta).map(e=>({...e,stored:true}));active=entries.some(e=>e.id===requested())?requested():rows.find(e=>e.id===app+':active')?.active;if(!current())active=entries[0]?.id;if(startUnselected&&!entries.some(e=>e.id===requested()))active=null;if(active&&!preferCurrent()){changing=true;try{await hydrate(current());await restore(clone(current().data))}finally{changing=false}}}catch{db?.close();db=null}
if(!active&&!startUnselected){const data=clone(await capture()),entry={id:id(),app,name:name(data)||'Untitled project',updated:Date.now(),data};entries.push(entry);active=entry.id;if(autosave())await persist(entry)}else if(preferCurrent())await flush();draw();window.addEventListener('kit-backup-flush',e=>e.detail.waitUntil((async()=>{if(changing||blocked())throw Error('Finish the current editor operation before backing up.');await queueFlush();if(active&&!dirty)await persist(current());if(dirty||!db)throw Error('Project storage is unavailable. Download a project backup first.');})()));return{changed,flush:queueFlush,create:()=>guard(()=>create()),import:data=>guard(()=>create(data)),get unsaved(){return !!active&&(dirty||capturePending||current()?.stored!==true||!db)},get active(){return active},get count(){return entries.length}}}}})();


/* Portable project files use the same readers as each editor's file picker. */
(() => {
  'use strict';
  const routes = [
    ['.cut-app','video','backupInput','.dinnerbackup,.dinnerplate,.localkit,.json,.dinnerboard'],
    ['.photo-app','photo','photoProjectFile','.dinnerphoto'],
    ['.audio-app','audio','audioProjectFile','.dinneraudio'],
    ['.daw-app','daw','dawProjectFile','.dinnerdaw,.json,.dinneraudio,.dinnerboard'],
    ['.cad-app','cad','cadProjectFile','.dinnercad,.json'],
    ['.pdf-app','pdf','pdfProject','.dinnerpdf,.json'],
    ['.office-app','office','appProjectFile','.dinneroffice,.json'],
    ['.soundboard-app','soundboard','appProjectFile','.dinnerboard,.json,.dinnerdaw,.dinneraudio'],
    ['.recorder-app','recorder','recorderProject','.dinnerrecorder,.json'],
    ['[data-app=emulator]','emulator','vmProjectFile','.dinnervm']
  ];
  const route = routes.find(([selector]) => document.body?.matches(selector));
  if (!route) return;
  const [, app, inputId, accept] = route;
  const extensions = accept.split(',');
  const matches = file => extensions.some(ext => file.name.toLowerCase().endsWith(ext));
  const button = (label, fn) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.onclick = fn;
    return node;
  };
  let reader, dropping = false;
  const input = () => document.getElementById(inputId);
  function showError(message) {
    let notice = document.getElementById('dpProjectTransferStatus');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'dpProjectTransferStatus';
      notice.setAttribute('role','alert');
      const text = document.createElement('span');
      notice.append(text, button('Dismiss', () => notice.remove()));
    }
    const host = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
    host.append(notice);
    notice.firstElementChild.textContent = message;
  }
  async function receive(file) {
    if (reader) return reader(file);
    const handler = input()?.onchange;
    if (!handler) throw Error('The project importer is still loading. Try again.');
    return handler({target:{files:[file],value:''}});
  }
  function decorate(toolbar, heading) {
    if (toolbar && !toolbar.querySelector('.dp-project-import')) {
      if(!toolbar.classList.contains('projects-content'))toolbar.classList.add('dp-project-toolbar');
      const create=toolbar.querySelector('.project-new,#newPhotoProject,#newTabProject,#blankVMProject');
      if(create)create.textContent='New Project';
      const upload = button('Import Project', () => input()?.click());
      upload.className = 'dp-project-import';
      if(toolbar.classList.contains('projects-content')){
        const actions=document.createElement('div');
        actions.className='dp-video-project-toolbar dp-project-toolbar';
        actions.append(document.getElementById('newTabProject'),upload);
        toolbar.prepend(actions);
      }else toolbar.append(upload);
      const mediaActions={
        pdf:['Open PDF','pdfOpenDocument'],
        photo:['Open Image','importPhoto'],
        audio:['Open Audio','audioImport'],
        video:['Open Video','videoProjectMedia']
      };
      const media=mediaActions[app];
      if(media){
        const [label,target]=media;
        const open=button(label,()=>document.getElementById(target)?.click());
        open.className='dp-project-open-media';
        const actionBar=upload.parentElement;
        actionBar.insertBefore(open,upload);
      }
    }
    if (heading && !heading.querySelector('.dp-project-workspace')) {
      heading.classList.add('dp-project-heading');
      const workspace = button('', () => {
        if (window.DinnerWorkshop) window.DinnerWorkshop.open('projects');
        else window.open('./?workshop=projects','_blank','noopener');
      });
      workspace.className = 'dp-project-workspace';
      workspace.innerHTML='<svg class="dp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 5h18v14H3zM3 9h18m-12 0v10"/></svg>';
      workspace.setAttribute('aria-label','Local workspace');
      workspace.title = 'Local workspace';
      heading.append(workspace);
      if(['video','daw'].includes(app)){
        const history=button('History',()=>{
          const parent=heading.closest('dialog[open]');
          if(parent)parent.close();
          if(window.DinnerWorkshop)window.DinnerWorkshop.open('recovery');
          else window.open('./?workshop=recovery','_blank','noopener');
        });
        history.className='dp-project-history';
        history.title='Open local version history and recovery checkpoints';
        history.setAttribute('aria-label','Open version history');
        heading.append(history);
      }
      heading.closest('dialog,.photo-project-rail,.projects-heading,.studio-sidebar,.workspace-projects,.vm-projects')?.classList.add('dp-project-surface');
      if(heading.classList.contains('projects-heading'))heading.parentElement.classList.add('dp-project-surface');
    }
  }
  function refresh() {
    const rules = [
      ['.dp-project-drawer .project-library-toolbar','.dp-project-drawer-heading'],
      ['.workspace-projects .project-library-toolbar','.workspace-projects .project-library-heading'],
      ['.pdf-app .project-library-toolbar','.pdf-app .project-library-heading'],
      ['.photo-project-toolbar','.photo-project-heading'],
      ['.projects-content','.projects-heading'],
      [null,'#mobileProjectDialog > h2'],
      ['.vm-project-toolbar','.vm-projects > .project-rail']
    ];
    for (const [toolbarSelector,headingSelector] of rules) {
      const title = document.querySelector(headingSelector);
      const toolbar = toolbarSelector && document.querySelector(toolbarSelector);
      let heading=title;
      if(title?.tagName==='H2'){
        heading=document.createElement('div');
        heading.className='dp-video-drawer-heading';
        title.before(heading);
        heading.append(title);
      }
      decorate(toolbar, heading);
    }
  }
  const nativeFiles = event => Array.from(event.dataTransfer?.types || []).includes('Files');
  if (app !== 'video') {
    window.addEventListener('dragover', event => {
      if (nativeFiles(event)) event.preventDefault();
    }, true);
    window.addEventListener('drop', async event => {
      const files = Array.from(event.dataTransfer?.files || []);
      const projects = files.filter(matches);
      if (!projects.length) {
        if (files.length) event.preventDefault();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (dropping) return;
      dropping = true;
      try {
        for (const file of projects) await receive(file);
      } catch (error) {
        showError(error.message);
      } finally {
        dropping = false;
      }
    }, true);
  }
  window.ProjectTransfer = {refresh, pick:()=>input()?.click(), setReader(fn){reader=fn}};
  refresh();
  window.addEventListener('load',refresh,{once:true});
})();

/* Menus belong to the browser top layer so the scrolling list cannot clip them. */
(() => {
  'use strict';
  let active;
  function close(restoreFocus = false) {
    if (!active) return;
    const {trigger, menu} = active;
    active = null;
    if (menu.matches(':popover-open')) menu.hidePopover();
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && trigger.isConnected) trigger.focus({preventScroll:true});
  }
  const items = menu => [...menu.querySelectorAll('[role=menuitem]:not(:disabled)')];
  function open(trigger, last = false) {
    const menu = trigger.nextElementSibling;
    if (!menu?.showPopover) return;
    if (active?.trigger === trigger && menu.matches(':popover-open')) {
      close(true);
      return;
    }
    close();
    menu.showPopover();
    const anchor = trigger.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const {clientWidth:width, clientHeight:height} = document.documentElement;
    const gutter = 8, gap = 6;
    const below = anchor.bottom + gap, above = anchor.top - box.height - gap;
    menu.style.left = Math.max(gutter, Math.min(anchor.right - box.width, width - box.width - gutter)) + 'px';
    menu.style.top = (below + box.height <= height - gutter ? below :
      Math.max(gutter, above >= gutter ? above : height - box.height - gutter)) + 'px';
    active = {trigger, menu};
    trigger.setAttribute('aria-expanded', 'true');
    menu.ontoggle = () => {
      if (active?.menu === menu && !menu.matches(':popover-open')) close();
    };
    const choices = items(menu);
    choices[last ? choices.length - 1 : 0]?.focus({preventScroll:true});
  }
  document.addEventListener('click', event => {
    const target = event.target;
    const trigger = target.closest?.('.dp-project-menu-trigger');
    if (trigger) {
      open(trigger);
      return;
    }
    const launch = target.closest?.('[data-open-projects]');
    if (launch) {
      const drawer = document.getElementById(launch.dataset.openProjects);
      if (drawer && !drawer.open) drawer.showModal();
    }
    const drawer = target.closest?.('[data-close-projects]')?.closest('dialog');
    if (drawer?.open) drawer.close();
  });
  document.addEventListener('pointerdown', event => {
    if (active && !active.menu.contains(event.target) && !active.trigger.contains(event.target)) close();
  }, true);
  document.addEventListener('close', event => {
    if (active && event.target.contains(active.menu)) close();
  }, true);
  document.addEventListener('click', event => {
    if (active?.menu.contains(event.target) && event.target.closest?.('[role=menuitem]')) close(true);
  }, true);
  document.addEventListener('keydown', event => {
    const trigger = event.target.closest?.('.dp-project-menu-trigger');
    const {key} = event;
    if (trigger && (key === 'ArrowDown' || key === 'ArrowUp')) {
      event.preventDefault();
      open(trigger, key === 'ArrowUp');
      return;
    }
    if (!active?.menu.contains(event.target)) return;
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (key === 'Tab') {
      close(true);
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault();
      const choices = items(active.menu);
      const index = choices.indexOf(document.activeElement);
      const next = key === 'Home' ? 0 : key === 'End' ? choices.length - 1 :
        (index + (key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
      choices[next]?.focus({preventScroll:true});
    }
  }, true);
  window.addEventListener?.('resize', () => close(true));
  document.addEventListener('scroll', event => {
    if (active && !active.menu.contains(event.target)) close(true);
  }, true);
})();

/* One left-edge trigger reuses the app's own open and close behavior. */
(() => {
  'use strict';
  const routes = [
    ['.cut-app', ['toggleProjects','mobileProjectMenu'], 'mobileProjectDialog', body =>
      body.classList.contains('mobile-ui') ? !!document.getElementById('mobileProjectDialog')?.open : !body.classList.contains('projects-collapsed')],
    ['.photo-app', ['photoProjectsButton','togglePhotoProjects'], null, body =>
      body.classList.contains('mobile-ui') ? body.dataset.photoPanel === 'projects' : !body.classList.contains('photo-projects-collapsed')],
    ['.pdf-app', ['pdfProjectsToggle'], null, () => document.getElementById('pdfProjectsToggle')?.getAttribute('aria-expanded') === 'true'],
    ['.office-app,.soundboard-app', ['appProjectsToggle'], null, body =>
      matchMedia('(max-width:850px)').matches ? body.classList.contains('projects-shown') : !body.classList.contains('projects-hidden')],
    ['[data-app=emulator]', ['toggleVMProjects'], null, () => document.getElementById('toggleVMProjects')?.getAttribute('aria-expanded') === 'true'],
    ['.audio-app', [], 'audioProjectDrawer'],
    ['.cad-app', [], 'cadProjectDrawer'],
    ['.daw-app', [], 'dawProjectDrawer'],
    ['.recorder-app', [], 'recorderProjectDrawer']
  ];
  const body = document.body;
  const route = routes.find(([selector]) => body?.matches(selector));
  if (!route) return;
  const [, ids, drawerId, expanded] = route;
  const controls = ids.map(id => document.getElementById(id));
  const drawer = drawerId && document.getElementById(drawerId);
  const modalOnly = drawer && !expanded;
  const toggle = body.querySelector(':scope > .dp-project-edge-toggle');
  if (!toggle) return;
  const isOpen = () => expanded ? expanded(body) : !!drawer?.open;
  function sync() {
    const open = isOpen();
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open ? 'Close Projects' : 'Open Projects');
    toggle.title = toggle.getAttribute('aria-label');
  }
  if (drawer) {
    toggle.setAttribute('aria-controls',drawer.id);
    toggle.setAttribute('aria-haspopup','dialog');
    drawer.classList.add('dp-project-edge-drawer');
    drawer.querySelector('[data-close-projects],:scope > .close')?.classList.add('dp-project-edge-toggle','dp-project-edge-close');
    drawer.addEventListener('close', () => {
      sync();
      if (!drawer.open) toggle.focus({preventScroll:true});
    });
  }
  function markOriginals() {
    for (const id of ids) document.getElementById(id)?.classList.add('dp-project-launch-original');
    if (drawerId) for (const button of document.querySelectorAll('[data-open-projects="'+drawerId+'"]')) button.classList.add('dp-project-launch-original');
    if (modalOnly) for (const button of document.querySelectorAll('.app-mobile-dock [data-panel=projects]')) button.classList.add('dp-project-launch-original');
  }
  toggle.onclick = () => {
    if (modalOnly || (drawer && body.classList.contains('mobile-ui'))) {
      if (drawer.open) drawer.close();
      else if (modalOnly) drawer.showModal();
      else controls[1]?.click();
    } else {
      document.getElementById(ids[0])?.click();
    }
    sync();
  };
  markOriginals();
  sync();
  if (typeof MutationObserver !== 'undefined') {
    const watch = new MutationObserver(sync);
    watch.observe(body,{attributes:true,attributeFilter:['class','data-panel','data-photo-panel']});
    if (drawer) watch.observe(drawer,{attributes:true,attributeFilter:['open']});
    for (const control of controls.filter(Boolean)) watch.observe(control,{attributes:true,attributeFilter:['aria-expanded']});
    if (ids[0] === 'toggleVMProjects' && !controls[0]) {
      const late = new MutationObserver(() => {
        const control = document.getElementById(ids[0]);
        if (!control) return;
        markOriginals();
        watch.observe(control,{attributes:true,attributeFilter:['aria-expanded']});
        sync();
        late.disconnect();
      });
      late.observe(body,{childList:true,subtree:true});
    }
  }
  window.addEventListener?.('load',markOriginals,{once:true});
  window.addEventListener?.('resize',sync);
})();

/* Keep ordering separate from autosave and the selected project. */
(() => {
  const wired=new WeakSet(), orders=new Map();
  const key=app=>'dinnerplate:project-order:'+app;
  const storage=()=>window.KitPreferences||localStorage;
  function ordered(app,ids){
    if(!orders.has(app)){
      let stored;
      try{stored=JSON.parse(storage().getItem(key(app))||'[]')}catch{}
      orders.set(app,Array.isArray(stored)?[...new Set(stored.filter(id=>typeof id==='string'))]:[]);
    }
    const existing=orders.get(app),known=new Set(existing);
    const next=[...existing,...ids.filter(id=>!known.has(id))];
    if(next.length!==existing.length)save(app,next);
    return next;
  }
  function save(app,ids){
    orders.set(app,ids);
    try{storage().setItem(key(app),JSON.stringify(ids))}catch{}
  }
  function wire(list,app){
    const rows=()=>[...list.children].filter(row=>row.dataset.orderId);
    function move(source,target,after){
      if(!target||source===target||!list.contains(source))return;
      const ids=orders.get(app).filter(id=>id!==source.dataset.orderId);
      const offset=ids.indexOf(target.dataset.orderId);
      if(offset<0)return;
      ids.splice(offset+(after?1:0),0,source.dataset.orderId);
      save(app,ids);
      if(after)target.after(source);else target.before(source);
    }
    let drag=null;
    function clear(){
      drag?.source.removeAttribute('data-project-dragging');
      drag?.target?.removeAttribute('data-project-drop');
      drag=null;
    }
    list.addEventListener('pointerdown',event=>{
      const grip=event.target.closest?.('.dp-project-grip');
      if(!grip||event.button!==0)return;
      clear();
      drag={id:event.pointerId,source:grip.parentElement,start:event.clientY};
      grip.setPointerCapture?.(event.pointerId);
    });
    list.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      if(!drag.started&&Math.abs(event.clientY-drag.start)<4)return;
      drag.started=true;
      drag.source.dataset.projectDragging='';
      const bounds=list.getBoundingClientRect();
      if(event.clientY<bounds.top+20)list.scrollTop-=12;
      else if(event.clientY>bounds.bottom-20)list.scrollTop+=12;
      drag.target?.removeAttribute('data-project-drop');
      drag.target=null;
      for(const row of rows()){
        const box=row.getBoundingClientRect();
        if(row===drag.source||event.clientY<box.top-4||event.clientY>box.bottom+4)continue;
        drag.target=row;
        drag.after=event.clientY>(box.top+box.bottom)/2;
        row.dataset.projectDrop=drag.after?'after':'before';
        break;
      }
    });
    list.addEventListener('pointerup',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      move(drag.source,drag.target,drag.after);
      clear();
    });
    for(const event of ['pointercancel','lostpointercapture'])list.addEventListener(event,clear);
    list.addEventListener('keydown',event=>{
      const grip=event.target.closest?.('.dp-project-grip');
      if(!grip||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      event.stopPropagation();
      const after=event.key==='ArrowDown',source=grip.parentElement,items=rows();
      move(source,items[items.indexOf(source)+(after?1:-1)],after);
      grip.focus();
    });
  }
  function apply(list,app,ids){
    if(!list)return;
    const rows=new Map();
    for(const row of list.children){
      if(!row.classList.contains('dp-project-row'))continue;
      const id=row.dataset.projectId||row.dataset.photoProject||row.dataset.videoProject;
      if(!id)continue;
      rows.set(id,row);
      row.dataset.orderId=id;
      if(row.querySelector('.dp-project-grip'))continue;
      const grip=document.createElement('button');
      grip.type='button';
      grip.className='dp-project-grip';
      grip.title='Drag to reorder, or use Up and Down';
      grip.setAttribute('aria-label','Reorder '+(row.querySelector('.dp-project-open')?.title||'project'));
      grip.innerHTML='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5 4h.01M11 4h.01M5 8h.01M11 8h.01M5 12h.01M11 12h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      row.prepend(grip);
    }
    for(const id of ordered(app,ids||[...rows.keys()])){
      const row=rows.get(id);
      if(row)list.append(row);
    }
    if(!wired.has(list)){wired.add(list);wire(list,app)}
  }
  window.DinnerProjectOrder={apply};
})();
