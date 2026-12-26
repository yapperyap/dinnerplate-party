/* On-device preview scopes. Samples the displayed composite, not source media. */
(() => {
  'use strict';
  const source=document.getElementById('preview'), dialog=document.getElementById('videoScopesDialog');
  const launcher=document.getElementById('videoScopes'), output=document.getElementById('videoScopeCanvas');
  if(!source||!dialog||!launcher||!output)return;
  const sample=document.createElement('canvas');sample.width=192;sample.height=108;
  const read=sample.getContext('2d',{willReadFrequently:true}),ctx=output.getContext('2d');
  const labels={histogram:'RGB histogram',waveform:'Luma waveform · 0–100%',vectorscope:'Approximate chroma vectorscope'};
  let timer;
  function render(){
    if(!dialog.open)return;
    const mode=document.getElementById('videoScopeMode').value,w=output.width,h=output.height;
    ctx.fillStyle='#161713';ctx.fillRect(0,0,w,h);
    read.clearRect(0,0,sample.width,sample.height);read.drawImage(source,0,0,sample.width,sample.height);
    const pixels=read.getImageData(0,0,sample.width,sample.height).data;
    ctx.strokeStyle='#50524b';ctx.lineWidth=1;ctx.font='12px monospace';ctx.fillStyle='#d5d6d0';
    for(let i=0;i<=4;i++){let y=12+i*(h-24)/4;ctx.beginPath();ctx.moveTo(20,y);ctx.lineTo(w-12,y);ctx.stroke();if(mode==='waveform')ctx.fillText(String(100-i*25),0,y+4);}
    if(mode==='histogram'){
      const hist=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)];
      for(let i=0;i<pixels.length;i+=4)if(pixels[i+3])for(let c=0;c<3;c++)hist[c][pixels[i+c]]++;
      const max=Math.max(1,...hist.map(a=>Math.max(...a)));
      ['#ff7777','#7ee787','#84b8ff'].forEach((color,c)=>{ctx.strokeStyle=color;ctx.beginPath();hist[c].forEach((count,i)=>{const x=20+i*(w-32)/255,y=h-12-(h-24)*Math.log1p(count)/Math.log1p(max);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.stroke()});
    }else if(mode==='waveform'){
      ctx.fillStyle='#a6e22e25';for(let y=0;y<sample.height;y++)for(let x=0;x<sample.width;x++){const i=(y*sample.width+x)*4;if(!pixels[i+3])continue;const l=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;ctx.fillRect(20+x*(w-32)/sample.width,h-12-l*(h-24),2,2)}
    }else{
      const cx=w/2,cy=h/2,r=Math.min(w,h)*.43;
      ctx.strokeStyle='#858a7a';ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.moveTo(cx-r,cy);ctx.lineTo(cx+r,cy);ctx.moveTo(cx,cy-r);ctx.lineTo(cx,cy+r);ctx.stroke();
      for(let i=0;i<pixels.length;i+=4){if(!pixels[i+3])continue;const R=pixels[i]/255,G=pixels[i+1]/255,B=pixels[i+2]/255,l=.2126*R+.7152*G+.0722*B,u=(B-l)/1.8556,v=(R-l)/1.5748;ctx.fillStyle='rgba('+pixels[i]+','+pixels[i+1]+','+pixels[i+2]+',0.25)';ctx.fillRect(cx+2*r*u,cy-2*r*v,2,2)}
    }
    output.setAttribute('aria-label',labels[mode]+' of current preview');
  }
  function update(){try{render()}catch(err){document.getElementById('videoScopeStatus').textContent='Preview sampling unavailable: '+err.message}}
  launcher.addEventListener('click',()=>{dialog.showModal();update();clearInterval(timer);timer=setInterval(update,250)});
  dialog.addEventListener('close',()=>clearInterval(timer));
  document.getElementById('videoScopeMode').addEventListener('change',update);
})();
