(() => {
  "use strict";
  const K = StudioKit, $ = K.$, uuid=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  let project = { format: "dinnerplate-pdf", version: 1, name: "Untitled PDF", pages: [], sources: [] }, sources = /* @__PURE__ */ new Map(), active = 0, selected = /* @__PURE__ */ new Set(), past = [], future = [], library = null, busy = false, renderToken = 0, base = null, basePageId = null, gesture = null;
  let projectSelected=false,libraryReady=null;
  const canvas = $("pdfCanvas"),pageMetrics=new Map();
  function capture() {
    editing.commit();
    return { ...structuredClone(project), sources: [...sources].map(([id, s]) => ({ id, file: s.file })) };
  }
  async function restore(p) {
    editing.finish();pageMetrics.clear();
    if (p?.format !== "dinnerplate-pdf" || p.version !== 1 || !Array.isArray(p.pages) || p.pages.length > 500 || !Array.isArray(p.sources) || p.sources.length > 500 || p.sources.reduce((n, s) => n + (s.file?.size || 0), 0) > 104857600) throw Error("Choose a PDF Editor project.");
    const imageMarks=p.pages.flatMap(page=>page.marks||[]).filter(m=>m.kind==='image');if(imageMarks.length>32||imageMarks.reduce((n,m)=>n+(m.data?.length||0),0)>30000000)throw Error('Project images exceed the 30 MB / 32 image budget.');
    const sourceIds = new Set(p.sources.map((s) => s.id));
    for (const page of p.pages) {
      if (!sourceIds.has(page.source) || !Number.isInteger(page.index) || page.index < 0 || !Number.isInteger(page.rotation) || page.rotation % 90 !== 0 || !Array.isArray(page.marks) || page.marks.length > 2e3) throw Error("Invalid saved PDF page.");
      for (const m of page.marks) if (!["text", "highlight", "pen", "redact", "replace", "image"].includes(m.kind) || !Number.isFinite(m.size) || m.size < .001 || m.size > 60000 || m.kind === "pen" && (!Array.isArray(m.points) || m.points.length > 1e5)) throw Error("Invalid saved annotation.");
      for(const m of page.marks) PDFEditing.validate(m);
    }
    await PDFFonts.restore(p);
    for (const s of sources.values()) if (s.loaded) try {
      await (await s.loaded).loadingTask.destroy();
    } catch {
    }
    ;
    projectSelected=true;document.body.dataset.panel='';
    sources = new Map(p.sources.map((s) => [s.id, { file: s.file }]));
    for (const s of sources.values()) {
      let loaded;
      s.doc = () => loaded || (loaded = s.file.arrayBuffer().then(PDFCore.load));
      Object.defineProperty(s, "loaded", { get: () => loaded });
    }
    project = structuredClone(p);
    project.sources = [];
    active = 0;
    selected.clear();
    past = [];
    future = [];
    changed(false);
  }
  function checkpoint() {
    past.push(structuredClone(project));
    if (past.length > 25) past.shift();
    future = [];
  }
  function mutate(fn) {
    if (busy) return;
    checkpoint();
    fn();
    changed();
  }
  function changed(save = true) {
    $("projectName").value = project.name;
    updateWorkspace();
    viewer.refresh();
    search.refresh();
    if (save) library?.changed();
  }
  function updateWorkspace(){
    document.body.classList.toggle('pdf-project-open',projectSelected);
    $('pdfWelcome').hidden=projectSelected;
    for(const id of ['pdfSave','pdfMobileBackup','projectName'])$(id).disabled=!projectSelected;
    syncActions();
    for(const part of document.querySelectorAll('.pdf-tool-rail,.studio-properties,.studio-toolbar,.pdf-reading-bar'))if(!part.closest('dialog'))part.inert=!projectSelected;
    PDFFonts.options($('pdfFont'),project);
    if(pageDialog?.open)drawPageManager();syncProjects();
  }
  function syncActions(){
    const hasPages=project.pages.length>0;
    $('pdfUndo').disabled=busy||!past.length;
    $('pdfRedo').disabled=busy||!future.length;
    $('pdfAdd').disabled=busy;
    $('pdfOpenDocument').disabled=busy
    const drawerOpen=$('projects').querySelector('.dp-project-open-media');
    if(drawerOpen)drawerOpen.disabled=busy;
    $('pdfExport').disabled=busy||!hasPages;
    $('pdfFindOpen').disabled=!hasPages;
    $('pdfExtract').disabled=busy||!hasPages;
    $('pdfClearMarks').disabled=busy||!project.pages[active]?.marks.length;
    for(const id of ['pdfInsertAbove','pdfInsertBelow','pdfRotate','pdfDelete','pdfSplit'])$(id).disabled=busy||!hasPages;
    $('pdfNewPage').disabled=busy;
    if(pageDialog.open)reportPageSelection();
  }
  async function add(files,at=null) {
    if(busy||!files.length)return;
    editing.commit();
    busy=true;
    syncActions();
    K.status('Opening PDFs on this device…');
    const incoming = [];
    let committed = false;
    try {
      if ([...sources.values()].reduce((n, s) => n + s.file.size, 0) + files.reduce((n, f) => n + f.size, 0) > 104857600) throw Error("Use PDF batches up to 100 MB.");
      const next = [];
      for (const file of files) {
        const id = uuid();
        let loaded = null;
        const source = { file, doc: () => loaded || (loaded = file.arrayBuffer().then(PDFCore.load)), get loaded() {
          return loaded;
        } };
        const pdf = await source.doc();
        if (project.pages.length + next.length + pdf.numPages > 500) {
          await pdf.loadingTask.destroy();
          throw Error("Use up to 500 pages per workspace.");
        }
        incoming.push([id, source]);
        for (let i = 0; i < pdf.numPages; i++) next.push({ id: uuid(), source: id, index: i, rotation: 0, marks: [] });
      }
      if(!projectSelected){
        const projects=library||await libraryReady;
        if(!projects)throw Error('Project library is unavailable.');
        // The project library takes its own lock synchronously.
        busy=false;
        const creating=projects.create();
        busy=true;
        await creating;
        if(!projectSelected)throw Error('Finish opening the current project and try again.');
        const firstName=files[0].name.replace(/\.pdf$/i,'').trim();
        if(firstName)project.name=files.length===1?firstName.slice(0,150):firstName.slice(0,135)+' + '+(files.length-1)+' more';
      }
      at=at??project.pages.length;
      checkpoint();
      selected.clear();
      for (const [id, source] of incoming) sources.set(id, source);
      project.pages.splice(at,0,...next);
      active=at;
      committed = true;
      changed();
      viewer.navigate(active);
      K.status(next.length===1?'Added 1 page.':`Added ${next.length} pages.`);
    } finally {
      if (!committed) for (const [, source] of incoming) try {
        await (await source.doc()).loadingTask.destroy();
      } catch {
      }
      ;
      busy = false;
      syncActions();
      if(pageDialog.open)drawPageManager();
    }
  }
  const pageDialog=K.dialog('Manage pages',`
    <p class="hint">Select pages to rotate or delete. Use the arrows or drag a row to reorder.</p>
    <div class="toolbar pdf-page-actions">
      <button id="pdfNewPage">Add blank page</button>
      <button id="pdfInsertAbove">Insert above</button>
      <button id="pdfInsertBelow">Insert below</button>
      <button id="pdfRotate">Rotate</button>
      <button id="pdfDelete">Delete pages</button>
      <button id="pdfSplit">Split into files</button>
      <button id="pdfManageUndo" title="Undo" aria-label="Undo">↶</button>
      <button id="pdfManageRedo" title="Redo" aria-label="Redo">↷</button>
    </div>
    <p id="pdfPageSelection" class="hint" aria-live="polite"></p>
    <div id="pdfPageManager" class="pdf-page-manager"></div>`);
  const chosen = () => selected.size ? project.pages.filter((p) => selected.has(p.id)) : [project.pages[active]].filter(Boolean);
  $('pdfAdd').onclick=$('pdfOpenDocument').onclick=()=>$('pdfFiles').click();
  const pdfMain=$('mainContent');
  const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  pdfMain.addEventListener('dragover',e=>{if(!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect=busy?'none':'copy'});
  pdfMain.addEventListener('drop',K.safe(async e=>{
    if(!hasFiles(e))return;
    e.preventDefault();
    const files=Array.from(e.dataTransfer.files);
    if(files.some(file=>file.type!=='application/pdf'&&!/\.pdf$/i.test(file.name)))throw Error('Drop PDF files here.');
    await add(files);
  }));
  $("pdfFiles").onchange = K.safe(async(e) => {const files=[...e.target.files];e.target.value="";await add(files)});
  $("pdfUndo").onclick = () => {
    if (busy || !past.length) return;
    future.push(structuredClone(project));
    project = past.pop();
    active = Math.max(0,Math.min(active, project.pages.length - 1));
    selected.clear();
    changed();
  };
  $("pdfRedo").onclick = () => {
    if (busy || !future.length) return;
    past.push(structuredClone(project));
    project = future.pop();
    active=Math.max(0,Math.min(active,project.pages.length-1));
    selected.clear();
    changed();
  };
  $("pdfRotate").onclick = () => mutate(() => chosen().forEach((p) => {
    p.rotation = (p.rotation + 90) % 360;
    for (const m of p.marks) {
      if (m.kind === "pen") m.points = m.points.map(([x, y]) => [1 - y, x]);
      else {
        if(m.pageWidth&&m.pageHeight){const ratio=m.pageWidth/m.pageHeight;m.size*=ratio;if(m.boxW)m.boxW*=ratio;if(m.boxH)m.boxH*=ratio;[m.pageWidth,m.pageHeight]=[m.pageHeight,m.pageWidth]}
        if(m.kind==='text')m.angle=(m.angle||0)+Math.PI/2;
        if(m.kind==='image')m.angle=(m.angle||0)+Math.PI/2;
        if(m.kind==='replace'){const tx=m.tx;m.tx=1-m.ty;m.ty=tx;m.angle=(m.angle||0)+Math.PI/2;}
        const x = m.x, y = m.y, w = m.w || 0, h = m.h || 0;
        m.x = 1 - y - h;
        m.y = x;
        m.w = h;
        m.h = w;
      }
    }
  }));
  $("pdfDelete").onclick = () => mutate(() => {
    const ids = new Set(chosen().map((p) => p.id));
    project.pages = project.pages.filter((p) => !ids.has(p.id));
    active = Math.max(0, Math.min(active, project.pages.length - 1));
    selected.clear();
  });
  $("pdfClearMarks").onclick = () => mutate(() => {
    if (project.pages[active]) project.pages[active].marks = [];
  });
  async function output(pages = project.pages) {
    editing.commit();
    if (busy) return;
    if (!pages.length) throw Error("Add pages first.");
    busy = true;
    syncActions();
    try {
      K.status("Preparing PDF locally\u2026");
      const blob = await PDFCore.output(project, sources, pages, +$("pdfDPI").value);
      K.download(blob, K.name(project.name) + ".pdf");
      K.status(project.pages.some(page=>page.marks.some(mark=>mark.kind==='redact'))?'Redacted PDF downloaded. Original text and objects were removed from the output.':'PDF downloaded.');
    } finally {
      busy = false;
      syncActions();
      if(pageDialog.open)drawPageManager();
    }
  }
  $("pdfExport").onclick = K.safe(() => output());
  $("pdfExtract").onclick = K.safe(() => output(PDFCore.range($("pdfRange").value, project.pages.length).map((i) => project.pages[i])));
  $("pdfSplit").onclick = K.safe(async () => {
    if (busy || !project.pages.length) return;
    busy = true;
    syncActions();
    try {
      const entries = [];
      for (const [i, p] of project.pages.entries()) {
        K.status("Splitting page " + (i + 1));
        entries.push(["page-" + (i + 1) + ".pdf", await PDFCore.output(project, sources, [p], +$("pdfDPI").value)]);
      }
      K.download(await K.zip(entries), K.name(project.name) + "-pages.zip");
      K.status('Split pages downloaded.');
    } finally {
      busy = false;
      syncActions();
      if(pageDialog.open)drawPageManager();
    }
  });
  $("projectName").onchange = () => {
    project.name = $("projectName").value.slice(0, 150) || "Untitled PDF";
    library?.changed();
  };
  $("pdfSave").onclick = K.safe(async () => K.download(await K.pack(capture()), K.name(project.name) + ".dinnerpdf"));
  $('pdfMobileBackup').onclick=()=>$("pdfSave").click();
  $('pdfMobileWorkspace').onclick=()=>{document.body.dataset.panel='';syncProjects();window.DinnerWorkshop?.open('projects')};
  $("pdfProject").onchange = K.safe(async (e) => {
    const file=e.target.files[0];
    e.target.value='';
    if(!file)return;
    const p=K.unpack(await file.text());
    if(!library)await libraryReady;await library.import(p);
  });
  let fontTarget=null;
  function uploadFont(select){if(!projectSelected){K.status('Select or create a project first.');return}fontTarget=select;select.value=select.dataset.lastFont||([ ...select.querySelectorAll('option')].some(o=>o.value==='original')?'original':'sans-serif');$('pdfFontFile').click()}
  $('pdfFont').onchange=K.safe(async()=>{if($('pdfFont').value==='upload')uploadFont($('pdfFont'));else{await PDFFonts.ensure(project,$('pdfFont').value);$('pdfFont').dataset.lastFont=$('pdfFont').value;await editing.inline.applyStyle({font:$('pdfFont').value})}});
  $('pdfFontFile').onchange=K.safe(async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;const fonts=project.fonts||[];if(file.size>5000000||fonts.length>=12||fonts.reduce((n,f)=>n+f.file.size,0)+file.size>20000000)throw Error('Use up to 12 fonts / 20 MB; each font must be under 5 MB.');const target=fontTarget,owner=project,font={id:'pdf-font-'+uuid(),name:file.name.replace(/\.(ttf|otf|woff2?)$/i,''),file};await PDFFonts.ensure({fonts:[font]},font.id);if(owner!==project)return;mutate(()=>{(project.fonts||=([])).push(font)});PDFFonts.options(target,project,{original:target.id==='pdfEditFont'});target.value=font.id;target.dataset.lastFont=font.id;if(target.id==='pdfFont')await editing.inline.applyStyle({font:font.id});});
  function syncProjects(){const hidden=$('projects').classList.contains('collapsed'),mobile=window.matchMedia?.('(max-width:850px)').matches;document.body.classList.toggle('pdf-projects-hidden',hidden);if(hidden&&document.body.dataset.panel==='projects')document.body.dataset.panel='';const expanded=!hidden&&(!mobile||document.body.dataset.panel==='projects');$('pdfProjectsToggle').setAttribute('aria-expanded',String(expanded));const toggle=$('projects').querySelector('.project-collapse');if(toggle){toggle.textContent='×';toggle.title='Close project list';toggle.setAttribute('aria-label','Close project list')}}
  $('pdfProjectsToggle').onclick=()=>{const collapsed=$('projects').classList.contains('collapsed'),mobile=window.matchMedia?.('(max-width:850px)').matches;if(mobile&&document.body.dataset.panel!=='projects'){if(collapsed)$('projects').querySelector('.project-collapse')?.click();document.body.dataset.panel='projects';syncProjects();return}$('projects').querySelector('.project-collapse')?.click();syncProjects()};
  $('pdfSelectProject').onclick=()=>{if($('projects').classList.contains('collapsed'))$('pdfProjectsToggle').click();document.body.dataset.panel='projects';syncProjects();const projects=$('projects');(projects.querySelector('.project-search:not([hidden])')||projects.querySelector('.project-open')||projects.querySelector('.project-new'))?.focus();};
  $('pdfCreateProject').onclick=K.safe(async()=>{const l=library||await libraryReady;if(!l)throw Error('Project library is unavailable.');await l.create()});
  async function insertPage(at){if(!projectSelected||busy)return;let width=595.28,height=841.89;const current=project.pages[active];if(current){const p=await(await sources.get(current.source).doc()).getPage(current.index+1),v=p.getViewport({scale:1,rotation:(p.rotate+current.rotation)%360});width=v.width;height=v.height;}await add([await PDFCore.blank(width,height)],at);viewer.navigate(active);}
  function movePage(from,to){if(!Number.isInteger(from)||!Number.isInteger(to)||from===to||from<0||to<0||from>=project.pages.length||to>=project.pages.length)return;const id=project.pages[active]?.id;mutate(()=>{const [page]=project.pages.splice(from,1);project.pages.splice(to,0,page);active=Math.max(0,project.pages.findIndex(p=>p.id===id))});}
  function reportPageSelection(){
    $('pdfPageSelection').textContent=selected.size?`${selected.size} selected`:project.pages.length?`Actions apply to page ${active+1}.`:'No pages yet.';
    $('pdfManageUndo').disabled=$('pdfUndo').disabled;
    $('pdfManageRedo').disabled=$('pdfRedo').disabled;
  }
  function drawPageManager(){
    const host=$('pdfPageManager'),scroll=host.scrollTop;
    const focused=document.activeElement?.closest?.('.pdf-page-card');
    const pageId=focused?.dataset.pageId, action=document.activeElement?.dataset.pageAction;
    host.replaceChildren();
    for(const [index,page] of project.pages.entries()){
      const row=document.createElement('div');
      row.className='pdf-page-card';
      row.draggable=true;
      row.dataset.pageId=page.id;
      const check=document.createElement('input');
      check.type='checkbox';
      check.checked=selected.has(page.id);
      check.dataset.pageAction='select';
      check.setAttribute('aria-label','Select page '+(index+1));
      check.onchange=()=>{check.checked?selected.add(page.id):selected.delete(page.id);reportPageSelection()};
      const choose=document.createElement('button');
      choose.textContent='Page '+(index+1);
      choose.dataset.pageAction='open';
      choose.setAttribute('aria-pressed',String(index===active));
      choose.onclick=()=>{viewer.navigate(index);pageDialog.close()};
      row.append(check,choose);
      for(const [delta,icon,direction] of [[-1,'↑','earlier'],[1,'↓','later']]){
        const button=document.createElement('button');
        button.textContent=icon;
        button.dataset.pageAction=direction;
        button.setAttribute('aria-label','Move page '+(index+1)+' '+direction);
        button.disabled=busy||!project.pages[index+delta];
        button.onclick=()=>movePage(index,index+delta);
        row.append(button);
      }
      row.ondragstart=e=>e.dataTransfer.setData('application/x-pdf-page',String(index));
      row.ondragover=e=>{
        if(!Array.from(e.dataTransfer.types).includes('application/x-pdf-page'))return;
        e.preventDefault();
        const rect=row.getBoundingClientRect();
        row.dataset.drop=e.clientY<rect.top+rect.height/2?'before':'after';
      };
      row.ondragleave=()=>delete row.dataset.drop;
      row.ondragend=()=>host.querySelectorAll('[data-drop]').forEach(item=>delete item.dataset.drop);
      row.ondrop=e=>{
        const raw=e.dataTransfer.getData('application/x-pdf-page');
        if(raw==='')return;
        e.preventDefault();
        const from=Number(raw),to=index+(row.dataset.drop==='after'?1:0)-(from<index?1:0);
        delete row.dataset.drop;
        movePage(from,Math.max(0,Math.min(project.pages.length-1,to)));
      };
      host.append(row);
      if(page.id===pageId){
        const target=[...row.children].find(el=>el.dataset.pageAction===action&&!el.disabled)||choose;
        target.focus({preventScroll:true});
      }
    }
    host.scrollTop=scroll;
    reportPageSelection();
  }
  $('pdfNewPage').onclick=K.safe(()=>insertPage(project.pages.length));
  $('pdfManageUndo').onclick=()=>$('pdfUndo').click();
  $('pdfManageRedo').onclick=()=>$('pdfRedo').click();
  $('pdfMovePages').onclick=()=>{if(!projectSelected||busy)return;editing.finish();drawPageManager();pageDialog.showModal()};
  $('pdfInsertAbove').onclick=K.safe(()=>insertPage(Math.max(0,active)));
  $('pdfInsertBelow').onclick=K.safe(()=>insertPage(project.pages.length?active+1:0));
  const editing=PDFEditing.create({uploadFont,onSelectText:mark=>{$('pdfSize').value=mark.ptSize||mark.size*(mark.pageWidth||600)/600;$('pdfColor').value=mark.color;PDFFonts.options($('pdfFont'),project);$('pdfFont').value=mark.font||'sans-serif'},onDirty:()=>library?.changed(),project:()=>project,sources:()=>sources,active:()=>active,mutate,status:K.status,tool:()=>$('pdfTool').value,setTool(value){$('pdfTool').value=value;toolChanged()},canEdit:()=>!busy});
  $('pdfSize').oninput=K.safe(()=>editing.inline.applyStyle({ptSize:Math.max(.1,Math.min(1000,+$('pdfSize').value||18))}));$('pdfColor').oninput=K.safe(()=>editing.inline.applyStyle({color:$('pdfColor').value}));
  const viewer=PDFReading.create({root:document.querySelector('.pdf-view'),canvas,onFit:(i,c)=>editing.inline.render(i,c),onMetrics:(i,v)=>{const p=project.pages[i];if(p)pageMetrics.set(p.id+':'+p.rotation,{width:v.width,height:v.height})},displayMarks:i=>project.pages[i].marks.filter(m=>$('pdfTool').value!=='text'||m.kind!=='text'),onPaint:(i,c)=>{editing.render(i,c);search.paint(i,c)},project:()=>project,sources:()=>sources,active:()=>active,onActive(i){active=i;$('pdfClearMarks').disabled=busy||!project.pages[active]?.marks.length},canEdit:()=>!busy,tool:()=>$('pdfTool').value,markOptions:()=>({color:$('pdfColor').value,size:Math.max(.1,Math.min(1000,+$('pdfSize').value||18)),font:PDFFonts.validFont($('pdfFont').value)?$('pdfFont').value:'sans-serif',text:$('pdfText').value}),onMark:K.safe(async(i,mark)=>{const page=project.pages[i];if(!page)return;if(mark.kind==='text'){const insert=v=>{mark.id=uuid();if(mark.text==='Note')mark.text='';mark.boxW=180;mark.boxH=Math.max(36,mark.size*1.5);mark.ptSize=mark.size;mark.size*=600/v.width;mark.boxH*=600/v.width;mark.pageWidth=v.width;mark.pageHeight=v.height;if(!project.pages.includes(page))return;active=project.pages.indexOf(page);mutate(()=>page.marks.push(mark));editing.beginText(page,mark)};const cached=pageMetrics.get(page.id+':'+page.rotation);if(cached){insert(cached);return}await PDFFonts.ensure(project,mark.font);const pdf=await(await sources.get(page.source).doc()).getPage(page.index+1);insert(pdf.getViewport({scale:1,rotation:(pdf.rotate+page.rotation)%360}));return}if(!project.pages.includes(page))return;active=project.pages.indexOf(page);mutate(()=>page.marks.push(mark))}),status:K.status,mode:$('pdfViewMode'),input:$('pdfPageNumber'),total:$('pdfPageTotal'),previous:$('pdfPrevious'),next:$('pdfNext')});
  const search=PDFEditing.searchPDF({
    project:()=>project,active:()=>active,runs:editing.textRuns,style:editing.matchStyle,finish:editing.finish,
    async geometry(page,parts){
      const source=sources.get(page.source);
      const marks=parts.map(({mark})=>mark.inserted||{...mark,edited:page.marks.includes(mark)});
      const request={...page,marks};
      if(source)await PDFCore.prepareFonts(source,request);
      return source?PDFCore.resolved(source,request):marks;
    },
    mutate,canEdit:()=>!busy,status:K.status,navigate:(index,mark)=>viewer.navigate(index,mark)
  });
  const toolColors={highlight:'#ffff00'};let colorTool=$('pdfTool').value;
  function toolChanged(){editing.finish();const next=$('pdfTool').value;if(next!==colorTool){toolColors[colorTool]=$('pdfColor').value;$('pdfColor').value=toolColors[next]||'#000000';colorTool=next}document.querySelectorAll('[data-pdf-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pdfTool===$('pdfTool').value)));viewer.toolChanged();editing.refresh()}
  for(const b of document.querySelectorAll('[data-pdf-tool]'))b.onclick=()=>{$('pdfTool').value=b.dataset.pdfTool;toolChanged()};$('pdfTool').onchange=toolChanged;toolChanged();
  const scanDialog=K.dialog('Scan a document','<div id="pdfScanner"></div>');scanDialog.classList.add('pdf-scan-dialog');const scanner=DocumentScanner.create(scanDialog.querySelector('#pdfScanner'),{name:()=>project.name,status:K.status,onPDF:async file=>{await add([file]);scanDialog.close();scanner.suspend()}});scanDialog.addEventListener('close',()=>scanner.suspend());$('pdfWelcomeScan').onclick=$('pdfScan').onclick=K.safe(async()=>{await PDFRuntime.ensure();scanner.resume();scanDialog.showModal()});
  K.commands("pdfCommands", [["Find text",()=>$("pdfFindOpen").click()],["Create a Project",()=>$("pdfCreateProject").click()],["Select a Project",()=>$("pdfSelectProject").click()],["Move Pages",()=>$("pdfMovePages").click()],["Insert Page Above",()=>$("pdfInsertAbove").click()],["Insert Page Below",()=>$("pdfInsertBelow").click()],["Zoom in",()=>viewer.setZoom(viewer.zoom*1.25)],["Zoom out",()=>viewer.setZoom(viewer.zoom/1.25)],["Fit pages",()=>viewer.setZoom(1)],["Pan document",()=>editing.setTool("pan")],["Upload a Font",()=>uploadFont($("pdfFont"))],["Edit existing PDF text",()=>editing.setTool("edit")],["Add image",()=>$("pdfImage").click()],["Arrange images",()=>editing.setTool("image")],["Scan a document",()=>$("pdfScan").click()],["Continuous page view",()=>viewer.setMode("continuous")],["Single page view",()=>viewer.setMode("single")],["Book view",()=>viewer.setMode("book")],["Book view with cover offset",()=>viewer.setMode("book-offset")],["Add PDFs", () => $("pdfAdd").click()], ["Export PDF", () => $("pdfExport").click()], ["Split PDF into pages", () => $("pdfSplit").click()], ["Undo", () => $("pdfUndo").click()], ["Redo", () => $("pdfRedo").click()], ["Save Project", () => $("pdfSave").click()], ["Settings", () => window.KitSettings.open()], ["Download Local Version (HTML)", () => window.KitLocalDownload.download()]]);
  libraryReady=LocalProjects.mount({ host: $("projects"), app: "pdf", startUnselected:true, capture, restore, blank: () => ({ format: "dinnerplate-pdf", version: 1, name: "Untitled PDF", pages: [], sources: [] }), name: (p) => p.name, rename: (p, n) => p.name = n, blocked: () => busy, autosave: () => window.KitSettings?.get().autosave !== false, status: K.status }).then((l) => {library=l;const collapse=$("projects").querySelector(".project-collapse"),old=collapse.onclick;collapse.textContent='×';collapse.title='Close project list';collapse.setAttribute('aria-label','Close project list');collapse.onclick=()=>{old();syncProjects()};syncProjects();return l;}).catch((e) => K.status(e.message));
  document.addEventListener('keydown',event=>{
    if(!projectSelected||!(event.metaKey||event.ctrlKey)||event.altKey||event.key.toLowerCase()!=='z'||event.target.closest?.('input,textarea,select,[contenteditable=true]'))return;
    if(document.querySelector('dialog[open]')&&!pageDialog.open)return;
    event.preventDefault();
    $(event.shiftKey?'pdfRedo':'pdfUndo').click();
  });
  changed(false);
  window.PDFWorkspace = { capture, add, output,insertPage,movePage,viewer,scanner,editing, get project() {
    return project;
  } };
})();
