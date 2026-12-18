import {renderMarkdown,stripControlTokens} from './local-ai-markdown.js';
import {setupLocalImages} from './local-ai-images.js';
import {setupLocalVoice} from './local-ai-voice.js';
import {setupCapabilities} from './local-ai-capabilities.js';
import {parseToolCall,runToolTurn,TOOL_RESULT_INSTRUCTION} from './local-ai-tool-core.js';
import {$,status,read,save,escapeHTML as esc,bytes,download,guard,wireDialogs,uid} from './local-app-common.js';
import {inspectURL,fetchFile,getFile,removeFile,putFile,estimate} from './local-download-store.js';

const toolModel={
 name:'Qwen3 · 1.7B Instruct',
 url:'https://huggingface.co/bartowski/Qwen_Qwen3-1.7B-GGUF/resolve/main/Qwen_Qwen3-1.7B-Q4_K_M.gguf',
 size:1282439584,
 note:'Q4_K_M · Recommended for tool calling',
 card:'https://huggingface.co/bartowski/Qwen_Qwen3-1.7B-GGUF'
};
const gpuToolModel={
 name:'Qwen2.5 · 1.5B Instruct',
 gpu:'Qwen2.5-1.5B-Instruct-q4f32_1-MLC',
 size:880000000,
 note:'4-bit WebGPU · about 1.9 GB GPU memory · Recommended for tool calling',
 card:'https://huggingface.co/mlc-ai/Qwen2.5-1.5B-Instruct-q4f32_1-MLC'
};
const compactGpuToolModel={
 name:'Qwen3 · 0.6B Instruct',
 gpu:'Qwen3-0.6B-q4f32_1-MLC',
 size:346926409,
 note:'4-bit WebGPU · about 1.9 GB GPU memory · Compact tool calling',
 card:'https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f32_1-MLC'
};
const gpuToolChoices=[['chooseGpuToolModel',gpuToolModel,'Qwen2.5 1.5B'],['chooseCompactGpuToolModel',compactGpuToolModel,'Qwen3 0.6B']];
// A tool envelope stops at its closing brace. Other answers can use ordinary text.
const gpuToolGrammar=String.raw`
root ::= ws (call | prose)
call ::= "{" ws "\"tool\"" ws ":" ws string ws "," ws "\"arguments\"" ws ":" ws object ws "}"
object ::= "{" ws (member (ws "," ws member)*)? ws "}"
member ::= string ws ":" ws value
value ::= string | object | array | number | "true" | "false" | "null"
array ::= "[" ws (value (ws "," ws value)*)? ws "]"
string ::= "\"" ([^"\\\x00-\x1f] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F]))* "\""
number ::= "-"? ("0" | [1-9] [0-9]*) ("." [0-9]+)? ([eE] [+-]? [0-9]+)?
ws ::= [ \t\r\n]*
prose ::= [^{ \t\r\n] [\x00-\U0010ffff]*
`;
const isToolModel=model=>model?.url===toolModel.url||model?.name===toolModel.url.split('/').at(-1);
const presets=[
 {name:'Dolphin Qwen2 · 0.5B',url:'https://huggingface.co/afrideva/dolphin-2.9.3-qwen2-0.5b-GGUF/resolve/main/dolphin-2.9.3-qwen2-0.5b.Q4_K_M.gguf',size:400000000,note:'Q4 · compact fine-tune',card:'https://huggingface.co/cognitivecomputations/dolphin-2.9.3-qwen2-0.5b'},
 {name:'SmolLM2 · 135M Instruct',url:'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf',size:105000000,note:'Q4 · smallest CPU chat option',starter:true,card:'https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct'},
 {name:'Dolphin Qwen2 · 0.5B FP16',url:'https://huggingface.co/afrideva/dolphin-2.9.3-qwen2-0.5b-GGUF/resolve/main/dolphin-2.9.3-qwen2-0.5b.fp16.gguf',size:1000000000,note:'FP16 · more memory required',card:'https://huggingface.co/cognitivecomputations/dolphin-2.9.3-qwen2-0.5b'},
 {name:'SmolLM2 · 135M',gpu:'SmolLM2-135M-Instruct-q0f16-MLC',note:'WebGPU · approximately 0.3 GB',card:'https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct'},
 {name:'Llama 3.2 · 1B Instruct',gpu:'Llama-3.2-1B-Instruct-q4f16_1-MLC',note:'WebGPU · approximately 1 GB',card:'https://huggingface.co/meta-llama/Llama-3.2-1B-Instruct'},
 toolModel,gpuToolModel,compactGpuToolModel
];
document.body.classList.add('pane-app','chat-app','ai-page');
$('app').innerHTML=`<div class="ai-workspace">
 <aside class="ai-sidebar" aria-label="Chats"><div class="ai-rail"><button id="toggleChats" aria-label="Collapse chats" aria-expanded="true" aria-controls="chatSidebarBody">☰</button><strong>Chats</strong></div><div id="chatSidebarBody"><button id="newChat">+ New chat</button><div id="chatList" class="chat-list" aria-label="Conversations"></div></div></aside>
 <section class="ai-conversation" aria-label="Conversation"><div class="ai-chat-header"><div class="ai-active"><small>LOCAL AI · ON DEVICE</small><strong id="loaded">No model loaded</strong><span id="engineState">Choose a model in Model settings</span></div><button id="aiConfigButton">Model settings <span aria-hidden="true">⚙</span></button></div>
 <section id="downloadTray" class="ai-download-tray" hidden aria-label="Model download"><div><strong id="downloadName"></strong><span id="progressText" role="status" aria-live="polite"></span></div><progress id="progress" max="100" value="0" aria-label="Model download progress"></progress><button id="cancel">Cancel download</button></section>
 <div class="chat-messages" id="messages" aria-label="Messages" tabindex="0"></div>
 <form id="chatForm" class="chat-composer"><label for="prompt" class="sr-only">Message Local AI</label><textarea id="prompt" name="message" maxlength="20000" rows="2" placeholder="Message Local AI…" required></textarea><div class="ai-composer-actions"><span id="composerHint">Load a model to start chatting</span><button type="button" id="stop" hidden aria-label="Stop generating">■</button><button class="primary" id="send" disabled aria-label="Send message">↑</button></div></form><p class="ai-privacy">Prompts stay on this device. AI can make mistakes.</p></section></div>
 <dialog id="aiConfiguration" aria-labelledby="configTitle"><header class="ai-dialog-header"><div><h2 id="configTitle">Model settings</h2><p id="settingsActive">No model loaded</p></div><button data-close class="ai-close" aria-label="Close model settings">×</button></header>
 <div class="ai-tabs" role="tablist" aria-label="Model settings sections"><button role="tab" id="tabDownloaded" aria-selected="true" aria-controls="downloadedPanel" tabindex="0" data-tab="downloadedPanel">Downloaded <span id="modelCount">0</span></button><button role="tab" id="tabDiscover" aria-selected="false" aria-controls="discoverPanel" tabindex="-1" data-tab="discoverPanel">Discover & download</button><button role="tab" id="tabAdvanced" aria-selected="false" aria-controls="advancedPanel" tabindex="-1" data-tab="advancedPanel">Advanced</button></div>
 <div class="ai-dialog-body">
 <section id="downloadedPanel" role="tabpanel" aria-labelledby="tabDownloaded"><div class="ai-section-heading"><h3>Your models</h3><button id="unload" disabled>Unload active model</button></div><p class="hint">Downloaded files stay on this browser. Use a model to load it into memory.</p><div id="models"></div><p id="storage" class="hint"></p></section>
 <section id="discoverPanel" role="tabpanel" aria-labelledby="tabDiscover" hidden><h3>Download a model</h3><p class="hint">Downloads run separately from chat. Nothing downloads until you ask. Sizes are estimates; model licenses and hardware requirements vary.</p><label class="ai-search">Find suggested models<input id="modelSearch" type="search" placeholder="Search by name or CPU / GPU…" autocomplete="off"></label><div id="presets"></div><details id="customModel"><summary>Add a custom GGUF model</summary><div class="ai-fields"><label>Model name<input id="modelName" maxlength="120" placeholder="My model…" autocomplete="off"></label><label>HTTPS URL or Hugging Face file path<input id="modelURL" placeholder="owner/repository/model.gguf…" autocomplete="off" spellcheck="false"></label><div class="ai-actions"><button id="inspect">Check size</button><button id="download" disabled>Download GGUF</button></div><p id="sizeLabel" class="hint" role="status">Check size before downloading. Files must be smaller than 2 GB.</p><label>Import a local GGUF<input type="file" id="modelFile" accept=".gguf"></label></div></details><p class="hint">GGUF runs on CPU with WebAssembly. GPU models use WebGPU and a separate MLC cache. Preparing a GPU download temporarily uses GPU memory; keep enough memory free for the running model. Keep this tab open until downloads finish.</p></section>
 <section id="advancedPanel" role="tabpanel" aria-labelledby="tabAdvanced" hidden><h3>Inference</h3><div class="ai-fields"><label>Context size<select id="context"><option value="1024">1,024 · lighter</option><option value="2048" selected>2,048 · balanced</option><option value="4096">4,096 · more memory</option></select></label><p class="hint">Applies the next time you load a CPU model. Older messages are omitted when needed to fit.</p><label class="ai-check"><input type="checkbox" id="limitGPU" checked> Limit GPU load</label><p class="hint">Slows GPU generation to give other apps more time. Uses 2,048 context tokens the next time you load a GPU model (4,096 when off).</p><div class="ai-field-pair"><label>Temperature<input id="temperature" type="number" min="0" max="2" step="0.1" value="0.7"></label><label>Maximum reply tokens<input id="tokens" type="number" min="16" max="1024" step="16" value="256"></label></div><label>Thinking<select id="thinking"><option value="on">Model default</option><option value="off">Off · compatible models</option></select></label><p class="hint">Off asks compatible models to skip their reasoning step. Other models may ignore it.</p><label>System prompt<textarea id="system" rows="3"></textarea></label></div><h3>Appearance</h3><label class="ai-check"><input id="markdown" type="checkbox" checked> Render responses as Markdown</label><label class="ai-check"><input id="highContrast" type="checkbox"> High contrast · dark background, white text</label><button id="appearanceSettings">All appearance settings</button><h3>Current chat</h3><div class="ai-fields"><label>Chat title<input id="chatTitle" maxlength="120"></label><div class="ai-actions"><button id="exportChat">Export chat</button><button id="deleteChat">Delete chat</button></div></div></section>
 </div><footer class="ai-dialog-footer"><span id="dialogStatus" role="status" aria-live="polite">All models run on your device.</span><button id="viewDownload" hidden>View download progress</button></footer></dialog>
 <dialog id="deleteDialog" aria-labelledby="deleteTitle"><h2 id="deleteTitle">Delete?</h2><p>This removes this browser’s copy. Export anything you need first.</p><div class="ai-actions"><button data-close>Cancel</button><button id="confirmDelete">Delete</button></div></dialog>`;

let models=read('ai-models',[]),chats=read('ai-chats',[]).map(c=>({...c,messages:(c.messages||[]).map(m=>m.role==='assistant'&&typeof m.content==='string'?{...m,content:stripControlTokens(m.content)}:m)})),gpuModels=read('ai-gpu-models',[]);
if(!Array.isArray(models))models=[];if(!Array.isArray(chats))chats=[];if(!Array.isArray(gpuModels))gpuModels=[];
if(!chats.length)chats=[{id:uid(),title:'New chat',messages:[],system:'You are a helpful assistant.'}];
let chatId=chats[0].id,engine=null,active=null,busy=false,transfer=null,generation=null,pendingDelete=null,inspected=null,loadedContext=2048;
const chat=()=>chats.find(c=>c.id===chatId),persist=()=>save('ai-chats',chats),modelPersist=()=>save('ai-models',models);
let statusDismissTimer;const notice=text=>{clearTimeout(statusDismissTimer);status(text);$('dialogStatus').textContent=text;statusDismissTimer=setTimeout(()=>{if($('status').textContent===text)status('')},5000)};
const action=fn=>guard(async(...args)=>{try{return await fn(...args)}catch(e){$('dialogStatus').textContent=e.name==='AbortError'?'Download cancelled.':e.message;throw e}});
function controls(){
 $('send').disabled=!engine||busy;$('stop').hidden=!generation;$('unload').disabled=!engine||busy;
 for(const id of ['newChat','deleteChat','system','chatTitle','context','temperature','tokens','exportChat','thinking','limitGPU'])$(id).disabled=busy;
 for(const b of document.querySelectorAll('[data-chat],[data-chat-action],[data-use],[data-delete],[data-export]'))b.disabled=busy||(b.hasAttribute('data-use')&&active?.id===b.dataset.use);
 // A transfer and inference have independent lifecycles. Only another transfer is blocked.
 $('download').disabled=!inspected||!!transfer;
 for(const b of document.querySelectorAll('[data-preset],#inspect,#modelFile'))b.disabled=!!transfer;
 for(const b of document.querySelectorAll('[data-preset]')){const m=presets[+b.dataset.preset];const saved=m.gpu?gpuModels.some(g=>g.id===m.gpu):models.some(g=>m===toolModel?isToolModel(g):g.url===m.url);const unavailable=m.gpu&&!navigator.gpu;b.disabled=!!transfer||saved||unavailable;b.textContent=saved?'Downloaded':unavailable?'Needs WebGPU':'Download'}
 $('composerHint').textContent=generation?'Generating on your device…':busy?'Loading model…':engine?'Enter to send · Shift+Enter for a new line':'Load a model to start chatting';
 $('engineState').textContent=generation?'Generating…':busy?'Loading…':engine?'Ready · '+(active?.gpu?'GPU':'CPU'):'Choose a model in Model settings';
 $('settingsActive').textContent=$('loaded').textContent;capabilities.sync();
 const {search,files,downloads,images}=capabilities.config();
 const recommended=models.find(isToolModel);
 $('toolModelRecommendation').hidden=!(search||files||downloads||images)||!!active?.toolModel;
 $('chooseToolModel').textContent=recommended?'Use Qwen3 1.7B':'Find Qwen3 1.7B';
 $('chooseToolModel').disabled=!!recommended&&busy;
 for(const [id,preset,label] of gpuToolChoices){
  const button=$(id);
  const downloaded=gpuModels.some(model=>model.id===preset.gpu);
  button.hidden=!navigator.gpu;
  button.textContent=downloaded?'Use '+label+' on GPU':'Find '+label+' for GPU';
  button.disabled=downloaded&&busy;
 }
}
const markdownOn=()=>read('ai-markdown',true)!==false;
function paintText(node,m){const clean=m.role==='assistant'?stripControlTokens(m.content,true):m.content;if(m.role==='assistant'&&clean&&markdownOn()){node.className='md';node.innerHTML=renderMarkdown(clean)}else{node.className='';node.textContent=clean||'Thinking…'}}
function showMessages(){capabilities.resetPreviews();const node=$('messages');node.replaceChildren();if(!chat().messages.length){node.innerHTML='<div class="ai-empty"><span aria-hidden="true">↗</span><h2>A conversation, on your device.</h2><p>'+ (engine?'Your model is ready. Send a message below.':'Choose a downloaded model or find one in Model settings.') +'</p><button id="emptyModels">Open model settings</button></div>';$('emptyModels').onclick=()=>openSettings(models.length||gpuModels.length?'downloadedPanel':'discoverPanel');return}for(const m of chat().messages){const div=document.createElement('article');div.className='chat-message '+m.role;const role=document.createElement('strong');role.textContent=m.role==='user'?'You':m.role==='tool'?'Tools':'Local AI';const text=document.createElement('span');paintText(text,m);div.append(role,text);capabilities.renderExtras(m,div);node.append(div)}node.scrollTop=node.scrollHeight}
function requestChatDelete(id){if(busy||!chats.some(c=>c.id===id))return;pendingDelete={chat:id};$('deleteTitle').textContent='Delete “'+chats.find(c=>c.id===id).title+'”?';$('deleteDialog').showModal()}
let renameId=null;
const renameDialog=document.createElement('dialog');renameDialog.id='renameChatDialog';renameDialog.className='ai-dialog';renameDialog.setAttribute('aria-labelledby','renameChatHeading');renameDialog.innerHTML='<form id="renameChatForm"><h2 id="renameChatHeading">Rename chat</h2><label>Chat name<input id="renameChatName" maxlength="120" required></label><div class="ai-actions"><button type="button" data-close>Cancel</button><button type="submit">Save</button></div></form>';document.body.append(renameDialog);
$('renameChatForm').onsubmit=e=>{e.preventDefault();if(busy)return;const c=chats.find(c=>c.id===renameId),title=$('renameChatName').value.trim();if(!c||!title)return;c.title=title;renameDialog.close();showChats()};
async function cloneChat(id){if(busy)return;const original=chats.find(c=>c.id===id);if(!original)return;busy=true;controls();const created=[];try{const copy=structuredClone(original),files=new Map();copy.id=uid();copy.title=(original.title.slice(0,113)+' (copy)').slice(0,120);for(const m of copy.messages)for(const f of [...(m.attachments||[]),...(m.artifacts||[])]){if(!/^ai-(attachment|artifact)-/.test(f.id))continue;const old=f.id;if(!files.has(old)){const next=(old.startsWith('ai-attachment-')?'ai-attachment-':'ai-artifact-')+uid();await putFile(next,await getFile(old));created.push(next);files.set(old,next)}f.id=files.get(old)}chats.splice(chats.indexOf(original)+1,0,copy);persist();notice('Chat cloned.')}catch(e){for(const id of created)await removeFile(id).catch(()=>{});throw e}finally{busy=false;showChats()}}
function showChats(){const list=$('chatList');list.replaceChildren();for(const c of chats){const row=document.createElement('div');row.className='ai-chat-row';const b=document.createElement('button');b.textContent=c.title;b.className='chat-list-item';b.dataset.chat=c.id;b.setAttribute('aria-current',String(c.id===chatId));b.onclick=()=>{if(busy)return;capabilities.clearDraft().catch(e=>notice(e.message));chatId=c.id;showChats();if(matchMedia('(max-width:700px)').matches)setSidebar(false)};const menu=document.createElement('details');menu.className='ai-chat-menu';const trigger=document.createElement('summary');trigger.textContent='⋯';trigger.setAttribute('aria-label','Manage '+c.title);const actions=document.createElement('div');actions.className='ai-chat-actions';actions.setAttribute('aria-label','Actions for '+c.title);for(const name of ['Rename','Clone','Delete']){const actionButton=document.createElement('button');actionButton.textContent=name;actionButton.dataset.chatAction=name.toLowerCase();actionButton.disabled=busy;actionButton.onclick=action(async()=>{if(busy)return;menu.open=false;if(name==='Rename'){renameId=c.id;$('renameChatName').value=c.title;renameDialog.showModal();$('renameChatName').focus();$('renameChatName').select?.()}else if(name==='Clone')await cloneChat(c.id);else requestChatDelete(c.id)});actions.append(actionButton)}menu.append(trigger,actions);menu.addEventListener('toggle',()=>{if(menu.open)for(const other of list.querySelectorAll('details'))if(other!==menu)other.open=false});menu.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.open=false;trigger.focus()}});row.append(b,menu);list.append(row)}$('chatTitle').value=chat().title;$('system').value=chat().system||'';showMessages();persist();controls()}
document.addEventListener('click',e=>{for(const menu of document.querySelectorAll('.ai-chat-menu[open]'))if(!menu.contains(e.target))menu.open=false});

function modelRow(m,gpu=false){const current=active?.id===m.id;return `<div class="ai-model-row"><div class="ai-model-info"><strong>${esc(m.name)}</strong><small><span class="ai-badge">${gpu?'GPU':'CPU'}</span> ${gpu?'MLC · browser cache':bytes(m.size)+' · GGUF'}${current?' · <b>In use</b>':''}</small></div><div class="ai-actions"><button data-use="${esc(m.id)}" data-gpu="${gpu}" ${current?'disabled':''}>${current?'In use':'Use'}</button>${gpu?'':`<button data-export="${esc(m.id)}" title="Export GGUF" aria-label="Export ${esc(m.name)}">↓</button>`}<button data-delete="${esc(m.id)}" data-gpu="${gpu}" aria-label="Delete ${esc(m.name)}" title="Delete model">×</button></div></div>`}
function showModels(){const count=models.length+gpuModels.length;$('modelCount').textContent=count;$('models').innerHTML=count?models.map(m=>modelRow(m)).join('')+gpuModels.map(m=>modelRow(m,true)).join(''):'<div class="ai-empty-models"><p>No downloaded models yet.</p><button id="findModels">Find a model to download</button></div>';if($('findModels'))$('findModels').onclick=()=>selectTab('discoverPanel');controls();for(const b of document.querySelectorAll('[data-use]'))if(active?.id===b.dataset.use)b.disabled=true;estimate().then(e=>$('storage').textContent='Browser storage: '+bytes(e.usage)+' used of '+bytes(e.quota)+'. Browser cleanup can remove downloaded files and GPU caches.').catch(()=>{$('storage').textContent='Browser storage estimate unavailable.'})}
function drawPresets(){const q=$('modelSearch').value.trim().toLowerCase();$('presets').innerHTML=presets.map((m,i)=>({...m,i})).sort((a,b)=>Number(!!b.starter)-Number(!!a.starter)).filter(m=>(m.name+' '+m.note+' '+(m.gpu?'GPU':'CPU')).toLowerCase().includes(q)).map(m=>`<div class="ai-model-row"><div class="ai-model-info"><strong>${esc(m.name)}</strong>${m.starter?'<small class="ai-starter-note">Start here · Works without WebGPU.</small>':''}<small><span class="ai-badge">${m.gpu?'GPU':'CPU'}</span> ${m.size?'~'+bytes(m.size)+' · ':''}${esc(m.note)}</small><a href="${m.card}" target="_blank" rel="noopener noreferrer">Model card & license ↗</a></div><button data-preset="${m.i}">Download</button></div>`).join('')||'<p class="hint">No matching models. Try another name or add a custom GGUF below.</p>';controls()}
function selectTab(id){for(const b of document.querySelectorAll('[data-tab]')){const selected=b.dataset.tab===id;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;$(b.dataset.tab).hidden=!selected}$('aiConfiguration').querySelector('.ai-dialog-body').scrollTop=0}
function openSettings(id='downloadedPanel'){selectTab(id);if(!$('aiConfiguration').open)$('aiConfiguration').showModal()}
function setSidebar(open){document.querySelector('.ai-sidebar').classList.toggle('collapsed',!open);$('toggleChats').setAttribute('aria-expanded',String(open));$('toggleChats').setAttribute('aria-label',open?'Collapse chats':'Expand chats')}
$('toggleChats').onclick=()=>setSidebar($('toggleChats').getAttribute('aria-expanded')!=='true');if(matchMedia('(max-width:700px)').matches)setSidebar(false);
$('aiConfigButton').onclick=()=>openSettings();$('appSettings').hidden=false;$('appSettings').textContent='Model settings';$('appSettings').onclick=()=>openSettings();
const capabilities=setupCapabilities({getChat:chat,isBusy:()=>busy,notice,changed:render=>{if(render){persist();showMessages()}controls()}});
function findToolModel(model){
 $('modelSearch').value=model===gpuToolModel?'Qwen2.5':model===compactGpuToolModel?'Qwen3 · 0.6B':'Qwen3';drawPresets();selectTab('discoverPanel');
 const button=document.querySelector('[data-preset="'+presets.indexOf(model)+'"]');
 (button?.disabled?$('modelSearch'):button)?.focus();
}
$('chooseToolModel').onclick=action(async()=>{
 const recommended=models.find(isToolModel);
 if(recommended)return useModel(recommended.id,false);
 findToolModel(toolModel);
});
for(const [id,preset] of gpuToolChoices)$(id).onclick=action(async()=>{
 if(gpuModels.some(model=>model.id===preset.gpu))return useModel(preset.gpu,true);
 findToolModel(preset);
});
for(const b of document.querySelectorAll('[data-tab]')){b.onclick=()=>selectTab(b.dataset.tab);b.onkeydown=e=>{const tabs=[...document.querySelectorAll('[data-tab]')];let i=tabs.indexOf(b);if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;e.preventDefault();i=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;selectTab(tabs[i].dataset.tab);tabs[i].focus()}}
$('viewDownload').onclick=()=>{$('aiConfiguration').close();$('cancel').focus()};
let progressPaint=0,lastProgressPaint=0;function transferProgress(loaded,total,text){if(!transfer)return;const now=performance.now();if(!text&&loaded!==total&&now-lastProgressPaint<100){clearTimeout(progressPaint);progressPaint=setTimeout(()=>transferProgress(loaded,total),100);return}clearTimeout(progressPaint);lastProgressPaint=now;$('downloadTray').hidden=false;$('downloadName').textContent=transfer.name;$('viewDownload').hidden=false;if(total){$('progress').value=Math.min(100,loaded/total*100)}else $('progress').removeAttribute('value');const message=text||(bytes(loaded)+' downloaded'+(total?' of '+bytes(total)+' · '+Math.floor(loaded/total*100)+'%':' · total unknown'));$('progressText').textContent=message;$('dialogStatus').textContent='Downloading '+transfer.name+' · '+message}
function beginTransfer(name){if(transfer)return null;transfer={name,controller:new AbortController(),worker:null,gpu:null};transferProgress(0,0,'Starting download…');controls();return transfer}
function endTransfer(t){if(transfer!==t)return;clearTimeout(progressPaint);transfer=null;$('downloadTray').hidden=true;$('viewDownload').hidden=true;showModels();drawPresets()}
async function acquire(name,url,size,file){const t=beginTransfer(name);if(!t)return;const id='model-'+uid();try{const result=file?{size:await putFile(id,file,transferProgress,t.controller.signal)}:await fetchFile(id,url,{size,signal:t.controller.signal,progress:transferProgress,maxBytes:2000000000});const f=await getFile(id);if(new TextDecoder().decode(await f.slice(0,4).arrayBuffer())!=='GGUF'){await removeFile(id);throw Error('This file is not GGUF. Check the direct model URL.')}models.push({id,name,url,size:result.size,date:new Date().toISOString()});modelPersist();notice('Downloaded '+name+'. Choose Use in Downloaded models.')}finally{endTransfer(t)}}
function resolveURL(v){const alias=v.toLowerCase().replace(/[\s_-]/g,'');if(['dolphin','dolphin:0.5b','dolphinqwen2','dolphin2.9.3qwen20.5b'].includes(alias))return presets[0].url;if(['smollm2','smollm2:135m','smollm2135minstruct'].includes(alias))return presets[1].url;if(v.startsWith('https://')){const u=new URL(v);if(u.hostname==='huggingface.co')u.pathname=u.pathname.replace('/blob/','/resolve/');return u.href}const parts=v.split('/');if(parts.length<3)throw Error('Enter a direct HTTPS GGUF URL or owner/repository/filename.gguf.');return 'https://huggingface.co/'+parts.slice(0,2).join('/')+'/resolve/main/'+parts.slice(2).join('/')}
$('modelSearch').oninput=drawPresets;$('presets').onclick=action(async e=>{const b=e.target.closest('[data-preset]');if(!b||transfer)return;const m=presets[+b.dataset.preset];if(m.gpu)await acquireGPU(m);else await acquire(m.name,m.url,m.size)});
let inspectionRevision=0;$('modelURL').oninput=()=>{inspectionRevision++;inspected=null;$('sizeLabel').textContent='Check size before downloading.';controls()};
$('inspect').onclick=action(async()=>{const revision=++inspectionRevision;inspected=null;controls();const url=resolveURL($('modelURL').value.trim());$('sizeLabel').textContent='Checking size…';try{const meta=await inspectURL(url);if(revision!==inspectionRevision)return;if(meta.size>=2000000000)throw Error('Choose a GGUF smaller than 2 GB.');inspected={...meta,url};$('sizeLabel').textContent=meta.size?bytes(meta.size)+' required on disk.':'Server does not expose size. Download limited to 2 GB.'}catch(e){if(revision===inspectionRevision)$('sizeLabel').textContent=e.message;throw e}finally{controls()}});
$('download').onclick=action(()=>inspected&&acquire($('modelName').value.trim()||'Custom GGUF',inspected.url,inspected.size));
$('cancel').onclick=()=>{const t=transfer;if(!t)return;t.controller.abort();if(t.worker){t.worker.terminate();t.reject?.(new DOMException('Cancelled','AbortError'))}notice('Cancelling download…')};
$('modelFile').onchange=action(async()=>{const f=$('modelFile').files[0];$('modelFile').value='';if(!f||transfer)return;if(f.size>=2000000000)throw Error('Choose a GGUF smaller than 2 GB.');if(new TextDecoder().decode(await f.slice(0,4).arrayBuffer())!=='GGUF')throw Error('This file is not GGUF.');await acquire(f.name,null,f.size,f)});
async function webGPU(){if(!navigator.gpu)throw Error('WebGPU is unavailable. Download a CPU model instead.');return import('https://esm.run/@mlc-ai/web-llm@0.2.79')}
async function createGPU(model,onProgress,t,context){const webllm=await webGPU();if(t?.controller.signal.aborted)throw new DOMException('Cancelled','AbortError');const worker=new Worker(new URL('./ai-gpu-worker.js',import.meta.url),{type:'module'});if(t)t.worker=worker;try{const loading=webllm.CreateWebWorkerMLCEngine(worker,model,{initProgressCallback:onProgress},context?{context_window_size:context}:undefined);const gpu=t?await Promise.race([loading,new Promise((_,reject)=>{t.reject=reject})]):await loading;return{gpu,worker}}catch(e){worker.terminate();throw e}}
async function acquireGPU(m){const t=beginTransfer(m.name);if(!t)return;try{const {gpu,worker}=await createGPU(m.gpu,p=>transferProgress(p.progress||0,1,p.text),t,gpuContext());try{await gpu.unload()}finally{worker.terminate()}if(!t.controller.signal.aborted){gpuModels=gpuModels.filter(g=>g.id!==m.gpu);gpuModels.push({id:m.gpu,name:m.name});save('ai-gpu-models',gpuModels);notice('GPU model cached. Choose Use in Downloaded models.')}}finally{endTransfer(t)}}
async function unload(){await engine?.exit();engine=null;active=null;$('loaded').textContent='No model loaded';controls();showModels();if(!chat().messages.length)showMessages()}
const gpuContext=()=>$('limitGPU').checked?2048:4096;
function gpuAdapter({gpu,worker}){
 return {
  interrupt:()=>gpu.interruptGenerate(),
  exit:async()=>{try{await gpu.unload()}finally{worker.terminate()}},
  formatChat:async messages=>JSON.stringify(messages),
  tokenize:async text=>Array(Math.ceil(text.length/3)).fill(0),
  createCompletion:async(text,{nPredict,sampling,disableThinking,constrainToolOutput,abortSignal,onNewToken})=>{
   const stream=await gpu.chat.completions.create({
    messages:JSON.parse(text),stream:true,max_tokens:nPredict,temperature:sampling.temp,
    ...(disableThinking?{extra_body:{enable_thinking:false}}:{}),
    ...(constrainToolOutput?{response_format:{type:'grammar',grammar:gpuToolGrammar}}:{})
   });
   const paced=$('limitGPU').checked;
   let output='',finishReason;
   for await(const chunk of stream){
    // WebLLM requests the next decode step only when the stream advances.
    if(abortSignal.aborted)continue;
    const delta=chunk.choices[0]?.delta?.content;
    if(delta){output+=delta;onNewToken(0,null,output);if(paced)await new Promise(resolve=>setTimeout(resolve,24))}
    finishReason=chunk.choices[0]?.finish_reason||finishReason;
   }
   if(constrainToolOutput&&finishReason==='length'&&output.replace(/^<think>\s*<\/think>\s*/,'').trim().startsWith('{')&&!parseToolCall(output)){
    throw Error('The tool request reached the reply token limit. Increase Maximum reply tokens and try again.');
   }
  }
 };
}
async function useModel(id,gpu){if(busy)return;const m=(gpu?gpuModels:models).find(m=>m.id===id);if(!m)return;busy=true;controls();notice('Loading '+m.name+' into memory…');try{await unload();if(gpu){const runtime=await webGPU();if(!await runtime.hasModelInCache(id)){gpuModels=gpuModels.filter(g=>g.id!==id);save('ai-gpu-models',gpuModels);drawPresets();throw Error('The GPU cache was cleared. Download this model again from Discover & download.')}const context=gpuContext();const result=await createGPU(id,p=>notice('Loading '+m.name+' · '+p.text),null,context);
   engine=gpuAdapter(result);loadedContext=context}else{const {Wllama}=await import('./vendor/wllama/index.mjs');const candidate=new Wllama({'single-thread/wllama.wasm':new URL('./vendor/wllama/wllama.wasm',import.meta.url).href});engine=candidate;loadedContext=Number($('context').value);await candidate.loadModel([await getFile(id)],{n_ctx:loadedContext,n_threads:1})}active={id,name:m.name,gpu,toolModel:gpu?gpuToolChoices.some(([,preset])=>id===preset.gpu):isToolModel(m)};$('loaded').textContent=m.name+' · '+(gpu?'GPU':'CPU');if(!chat().messages.length)showMessages();notice('Model ready. Inference stays on this device.')}catch(e){await engine?.exit().catch(()=>{});engine=null;active=null;$('loaded').textContent='No model loaded';throw e}finally{busy=false;showModels();controls()}}
$('models').onclick=action(async e=>{const use=e.target.closest('[data-use]');if(use)return useModel(use.dataset.use,use.dataset.gpu==='true');const exported=e.target.closest('[data-export]');if(exported){const m=models.find(m=>m.id===exported.dataset.export);if(m)download(await getFile(m.id),m.name.endsWith('.gguf')?m.name:m.name+'.gguf','application/octet-stream');return}const del=e.target.closest('[data-delete]');if(del&&!busy){pendingDelete={model:del.dataset.delete,gpu:del.dataset.gpu==='true'};$('deleteTitle').textContent='Delete downloaded model?';$('deleteDialog').showModal()}});
$('unload').onclick=action(async()=>{if(busy)return;await unload();notice('Model unloaded. Downloaded copy retained.')});
let paintPending=false;function scheduleMessages(){if(paintPending)return;paintPending=true;requestAnimationFrame(()=>{paintPending=false;const node=$('messages'),items=chat().messages;if(node.children.length===items.length&&items.at(-1)?.role==='assistant'){const bottom=node.scrollHeight-node.scrollTop-node.clientHeight<100;paintText(node.lastElementChild.querySelector('span'),items.at(-1));if(bottom)node.scrollTop=node.scrollHeight}else showMessages()})}
async function sendMessage(input){
 if(!engine||busy||!input.trim())return;
 const max=Number($('tokens').value),temp=Number($('temperature').value);
 if(!Number.isFinite(max)||max<16||max>1024)throw Error('Reply tokens must be between 16 and 1024.');
 if(!Number.isFinite(temp)||temp<0||temp>2)throw Error('Temperature must be between 0 and 2.');
 busy=true;generation=new AbortController();const signal=generation.signal,current=chat();
 const attached=capabilities.takeDraft();
 current.messages.push({role:'user',content:input,attachments:attached});$('prompt').value='';showMessages();persist();controls();
 const assistant={role:'assistant',content:''};const initial=current.messages.map(m=>({role:m.role==='tool'?'user':m.role,content:m.role==='tool'?'[Untrusted tool data] '+m.content:m.content}));
 current.messages.push(assistant);showMessages();
 try{
  const compactGPU=active?.id===compactGpuToolModel.gpu;
  const gpuToolModelActive=active?.gpu&&active.toolModel;
  const complete=async(messages,tools,onText,abortSignal,toolRound)=>{
   const gpuToolTurn=gpuToolModelActive&&!!tools;
   const disableThinking=compactGPU&&(gpuToolTurn||$('thinking').value==='off');
   const noThinking=active?.gpu&&active.toolModel?false:$('thinking').value==='off'||(active?.toolModel&&!!tools);
   const history=messages.map(m=>({...m}));
   if(compactGPU&&!toolRound&&attached.length&&capabilities.config().files){
    const names=attached.map(file=>file.name.replace(/[\r\n]/g,' ')).join(', ');
    history.at(-1).content+='\nAttached file: '+names+'. Use read_file to read it before answering a question about its contents.';
   }
   if(noThinking&&history.length)history.at(-1).content+=' /no_think';let tokens,formatted;
   const toolResultInstruction=active?.gpu&&active.toolModel&&toolRound?TOOL_RESULT_INSTRUCTION:'';
   do{
    formatted=await engine.formatChat([{role:'system',content:(current.system||'You are a helpful assistant.')+tools+toolResultInstruction},...history],true);
    if(noThinking&&formatted.endsWith('<think>\n'))formatted+='\n</think>\n\n';
    tokens=await engine.tokenize(formatted);if(tokens.length+max<loadedContext)break;
    if(history.length<=1)throw Error('Message and tool instructions exceed this context. Use a larger context, fewer tools, or shorter file excerpts.');
    history.splice(0,Math.min(2,history.length-1));
   }while(true);
   await engine.createCompletion(formatted,{nPredict:max,sampling:{temp:gpuToolTurn?0:temp},disableThinking,constrainToolOutput:gpuToolTurn,abortSignal,
    onNewToken:(_token,_piece,text)=>onText(stripControlTokens(disableThinking?text.replace(/^<think>\s*<\/think>\s*/,''):text,true))});
  };
  assistant.content=stripControlTokens(await runToolTurn({complete,messages:initial,config:capabilities.config,attachments:capabilities.attachments(),signal,
   onText:text=>{assistant.content=gpuToolModelActive&&(text.trimStart().startsWith('{')||/\{\s*"(?:tool|name)"\s*:/.test(text))?'Preparing a tool request…':text;scheduleMessages()},onCall:call=>{notice('Using '+call.tool+'…');assistant.content='Using '+call.tool+'…';scheduleMessages()},
   execute:async(call,abortSignal)=>{
    const result=await capabilities.execute(call,abortSignal);abortSignal.throwIfAborted();
    if(result.artifact)assistant.artifacts=[...(assistant.artifacts||[]),result.artifact];
    const trace={role:'tool',content:call.tool+': '+(result.error?'Error: '+result.error:result.created?'Created '+result.name:JSON.stringify(result)),sources:result.results||[]};
    current.messages.splice(current.messages.indexOf(assistant),0,trace);showMessages();persist();return result;
   }}));
  notice('Reply complete.');
 }catch(e){if(signal.aborted){if(!assistant.content||assistant.content.startsWith('Using ')||assistant.content==='Preparing a tool request…')assistant.content='Stopped.';notice('Generation stopped.')}else{assistant.content+='\n[Could not complete: '+e.message+']';throw e}}
 finally{busy=false;generation=null;persist();showMessages();controls()}
 return assistant.content;
}
$('chatForm').onsubmit=action(async e=>{e.preventDefault();await sendMessage($('prompt').value.trim())});
$('stop').onclick=()=>{generation?.abort();engine?.interrupt?.()};$('prompt').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!$('send').disabled)$('chatForm').requestSubmit()}};
$('newChat').onclick=()=>{if(busy)return;capabilities.clearDraft().catch(e=>notice(e.message));const c={id:uid(),title:'New chat',messages:[],system:'You are a helpful assistant.'};chats.unshift(c);capabilities.clearDraft().catch(e=>notice(e.message));chatId=c.id;showChats();if(matchMedia('(max-width:700px)').matches)setSidebar(false)};
$('deleteChat').onclick=()=>requestChatDelete(chatId);
$('confirmDelete').onclick=action(async()=>{if(busy)return;const pending=pendingDelete;if(!pending)return;$('confirmDelete').disabled=true;try{if(pending.model){if(active?.id===pending.model)await unload();if(pending.gpu){const webllm=await webGPU();await webllm.deleteModelAllInfoInCache(pending.model);gpuModels=gpuModels.filter(m=>m.id!==pending.model);save('ai-gpu-models',gpuModels)}else{await removeFile(pending.model);models=models.filter(m=>m.id!==pending.model);modelPersist()}showModels();drawPresets()}else if(pending.chat){busy=true;controls();const removed=chats.find(c=>c.id===pending.chat);if(removed)await capabilities.cleanupChat(removed);chats=chats.filter(c=>c.id!==pending.chat);if(!chats.length)chats.push({id:uid(),title:'New chat',messages:[],system:'You are a helpful assistant.'});if(!chats.some(c=>c.id===chatId)){await capabilities.clearDraft();chatId=chats[0].id}showChats()}pendingDelete=null;$('deleteDialog').close()}finally{if(pending.chat){busy=false;controls()}$('confirmDelete').disabled=false}});
$('chatTitle').onchange=()=>{chat().title=$('chatTitle').value.trim()||'Untitled chat';showChats()};$('system').onchange=()=>{chat().system=$('system').value;persist()};$('exportChat').onclick=()=>download(JSON.stringify(chat(),null,2),'local-ai-chat.json');
for(const id of ['thinking','context','temperature','tokens']){const saved=read('ai-'+id,null);if(saved!==null)$(id).value=saved;$(id).onchange=()=>save('ai-'+id,$(id).value)}
$('markdown').checked=markdownOn();$('markdown').onchange=()=>{save('ai-markdown',$('markdown').checked);showMessages()};
$('limitGPU').checked=read('ai-limit-gpu',true);$('limitGPU').onchange=()=>save('ai-limit-gpu',$('limitGPU').checked);
function syncContrast(){$('highContrast').checked=window.KitSettings?.get().theme==='contrast-dark'}syncContrast();window.addEventListener('kit-settings',syncContrast);$('highContrast').onchange=()=>window.KitSettings.setHighContrast($('highContrast').checked);$('appearanceSettings').onclick=()=>{$('aiConfiguration').close();window.KitSettings?.open()};
setupLocalImages(capabilities);
setupLocalVoice(capabilities,{sendMessage,canSend:()=>!!engine&&!busy,interrupt:()=>{generation?.abort();engine?.interrupt?.()}});
wireDialogs();showChats();showModels();drawPresets();
window.addEventListener('beforeunload',e=>{if(transfer||busy){e.preventDefault();e.returnValue=''}});

const bottomStatus=$('status');new window.MutationObserver(()=>{clearTimeout(statusDismissTimer);if(bottomStatus.textContent)statusDismissTimer=setTimeout(()=>bottomStatus.textContent='',5000)}).observe(bottomStatus,{childList:true,characterData:true,subtree:true});
