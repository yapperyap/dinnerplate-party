/* Local source thumbnails, bounded to four 104x58 samples per visible clip.
   Single decoder, in-memory LRU cache, cancellation on removal or playback. */
(() => {
 'use strict';
 const cache=new Map(),MAX_CACHE=80,MAX_QUEUE=24,COUNT=4;
 let visible=new Map(),active=null,timer,blocked=()=>false;
 const sample=document.createElement('canvas');sample.width=104;sample.height=58;
 const ctx=sample.getContext('2d');
 function cachePut(key,value){cache.delete(key);cache.set(key,value);while(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value);}
 function keyFor(c,a){return [a.id,a.url,c.in.toFixed(3),c.duration.toFixed(3),c.speed].join('|');}
 function drawPoster(node,urls){
  if(!node.isConnected||!urls.length)return;
  let strip=node.querySelector('.timeline-filmstrip');if(!strip){strip=document.createElement('span');strip.className='timeline-filmstrip';strip.setAttribute('aria-hidden','true');node.prepend(strip);}
  if(strip.dataset.rendered===urls.join('|'))return;
  strip.dataset.rendered=urls.join('|');strip.replaceChildren(...urls.map(url=>{const img=document.createElement('img');img.src=url;img.alt='';img.draggable=false;return img;}));strip.title=urls.length>1?'Sampled source frames':'Source preview';
 }
 function update(key,urls){const entries=visible.get(key)||[];for(const entry of entries)drawPoster(entry.node,urls);}
 function wait(video,event,ready,signal){
  if(ready())return Promise.resolve();return new Promise((resolve,reject)=>{
   let timeout;const cleanup=()=>{clearTimeout(timeout);video.removeEventListener(event,onEvent);video.removeEventListener('error',onError);signal.removeEventListener('abort',onAbort);};
   function onEvent(){if(ready()){cleanup();resolve();}}
   function onError(){cleanup();reject(Error('Source frame unavailable.'));}
   function onAbort(){cleanup();reject(Error('Cancelled.'));}
   video.addEventListener(event,onEvent);video.addEventListener('error',onError);signal.addEventListener('abort',onAbort,{once:true});timeout=setTimeout(onError,4500);
   if(signal.aborted)onAbort();
  });
 }
 async function decode(entry,signal){
  const video=document.createElement('video');video.preload='auto';video.muted=true;video.playsInline=true;video.src=entry.a.url;
  try{
   await wait(video,'loadeddata',()=>video.readyState>=2,signal);const urls=[];
   for(let i=0;i<COUNT;i++){
    if(signal.aborted||blocked())throw Error('Cancelled.');
    const t=entry.c.in+entry.c.duration*entry.c.speed*(i+.5)/COUNT;
    const target=Math.max(0,Math.min(video.duration-.01,t));
    if(Math.abs(video.currentTime-target)>.005){video.currentTime=target;await wait(video,'seeked',()=>!video.seeking&&video.readyState>=2,signal);}
    ctx.fillStyle='#161713';ctx.fillRect(0,0,sample.width,sample.height);const scale=Math.max(sample.width/video.videoWidth,sample.height/video.videoHeight),w=video.videoWidth*scale,h=video.videoHeight*scale;ctx.drawImage(video,(sample.width-w)/2,(sample.height-h)/2,w,h);
    urls.push(sample.toDataURL('image/jpeg',.68));await new Promise(r=>setTimeout(r,25));
   }return urls;
  }finally{video.pause();video.removeAttribute('src');video.load();}
 }
 function schedule(delay=120){clearTimeout(timer);timer=setTimeout(run,delay);}
 async function run(){
  if(active)return;if(blocked()){if([...visible.keys()].some(k=>!cache.has(k)))schedule(500);return;}
  const first=[...visible.entries()].slice(0,MAX_QUEUE).find(([key])=>!cache.has(key));
  if(!first)return;const [key,entries]=first,abort=new AbortController();active={key,abort};
  try{const urls=await decode(entries[0],abort.signal);if(!abort.signal.aborted){cachePut(key,urls);update(key,urls);}}
  catch(error){if(!abort.signal.aborted&&!blocked()&&error.message!=='Cancelled.')cachePut(key,[]);}
  finally{active=null;if([...visible.keys()].slice(0,MAX_QUEUE).some(k=>!cache.has(k)))schedule(100);}
 }
 function paint(rows,busy){
  blocked=busy;const next=new Map();
  for(const entry of rows){
   const {node,c,a}=entry;const poster=a.thumbnail||(a.type==='image'?a.url:null);
   if(a.type==='image'||node.offsetWidth<110){if(poster)drawPoster(node,[poster]);continue;}
   const key=keyFor(c,a);if(!next.has(key))next.set(key,[]);next.get(key).push(entry);
   if(cache.has(key)){const frames=cache.get(key);cachePut(key,frames);if(frames.length)drawPoster(node,frames);else if(poster)drawPoster(node,[poster]);}
   else if(poster)drawPoster(node,[poster]);
  }
  visible=next;if(active&&!visible.has(active.key))active.abort.abort();if(!active)schedule();
 }
 function stop(){clearTimeout(timer);visible.clear();active?.abort.abort();}
 window.DinnerVideoFilmstrip={paint,stop};
 window.addEventListener('pagehide',stop);
})();
