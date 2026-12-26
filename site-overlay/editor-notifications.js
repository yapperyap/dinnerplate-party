(()=>{'use strict';
  const DURATION=4000;
  const root=document.createElement('div');
  root.className='dp-editor-notice-host';
  const live=document.createElement('div');
  live.className='dp-editor-notice-live';
  live.setAttribute('role','status');
  live.setAttribute('aria-live','polite');
  live.setAttribute('aria-atomic','true');
  const card=document.createElement('div');
  card.className='dp-editor-notice';card.hidden=true;
  const icon=document.createElement('span');
  icon.className='dp-editor-notice-icon';icon.setAttribute('aria-hidden','true');icon.textContent='i';
  const message=document.createElement('div');
  message.className='dp-editor-notice-message';
  const close=document.createElement('button');
  close.type='button';close.className='dp-editor-notice-close';close.setAttribute('aria-label','Dismiss notification');close.textContent='×';
  const progress=document.createElement('div');
  progress.className='dp-editor-notice-progress';progress.setAttribute('aria-hidden','true');
  card.append(icon,message,close,progress);root.append(live,card);document.body.append(root);

  let timer=null,previousFocus=null,activeText='',activeError=false;
  const sources=new Map();
  function home(){
    const focused=document.activeElement?.closest('dialog[open]');
    const host=focused||[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;
    if(root.parentElement!==host)host.append(root);
  }
  function dismiss(){
    clearTimeout(timer);timer=null;
    const hadFocus=document.activeElement===close;
    card.hidden=true;progress.classList.remove('counting');activeText='';activeError=false;live.textContent='';
    if(hadFocus&&previousFocus?.isConnected&&!previousFocus.closest('[hidden]')&&typeof previousFocus.focus==='function')previousFocus.focus({preventScroll:true});
    previousFocus=null;
  }
  function show(text,error=false){
    text=String(text??'').trim();
    if(!text)return;
    home();
    // Repeated updates from the same ongoing operation must not flood the UI.
    if(!card.hidden&&activeText===text&&activeError===!!error)return;
    if(card.hidden)previousFocus=document.activeElement;
    activeText=text;activeError=!!error;
    card.dataset.kind=error?'warning':'info';
    icon.textContent=error?'!':'i';
    message.textContent=text;
    live.textContent=error?'Notice: '+text:text;
    card.hidden=false;
    clearTimeout(timer);
    progress.classList.remove('counting');
    // Restart the visual countdown even when another message replaces this one.
    void progress.offsetWidth;
    progress.classList.add('counting');
    timer=setTimeout(dismiss,DURATION);
  }
  close.addEventListener('click',dismiss);
  // Native dialogs live in the top layer. Keep notices in the active dialog
  // while it is open and return them to the workspace on close.
  document.addEventListener('close',()=>{if(!card.hidden)home();else if(root.parentElement!==document.body)document.body.append(root)},true);
  function watch(source){
    if(!source||sources.has(source))return;
    source.classList.add('dp-editor-notice-source');source.setAttribute('aria-hidden','true');
    const observer=new MutationObserver(()=>{if(source.textContent.trim())show(source.textContent,false)});
    observer.observe(source,{childList:true,characterData:true,subtree:true});sources.set(source,observer);
  }
  function report(source,text,error=false){
    if(source){watch(source);source.textContent=String(text??'');sources.get(source).takeRecords()}
    show(text,error);
  }
  document.querySelectorAll('[data-editor-notice-source]').forEach(watch);
  window.KitEditorNotice={show,report,dismiss};
})();
