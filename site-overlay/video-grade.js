(() => {
'use strict';
// Local display-referred RGB grading and standard .cube 3D LUT interpolation.
// No network, original pixels and alpha preserved. RGB triplets are R-fastest.
const GRADE_DEFAULT=Object.freeze({lift:0,gamma:1,gain:1,temperature:0,lut:null});
const clamp=(x,min=0,max=1)=>Math.min(max,Math.max(min,x));
function parseCube(text){
 if(typeof text!=='string'||text.length>4000000)throw Error('Use a .cube file under 4 MB.');
 let size=0,min=[0,0,0],max=[1,1,1],data=[];
 for(let line of text.split(/\r?\n/)){
  line=line.split('#')[0].trim();if(!line||/^TITLE\s/i.test(line))continue;
  const [k,...fields]=line.split(/\s+/);
  if(k==='LUT_3D_SIZE'){if(size||fields.length!==1)throw Error('Invalid .cube size.');size=Number(fields[0]);if(!Number.isInteger(size)||size<2||size>33)throw Error('Supported 3D LUT sizes are 2–33.');}
  else if(k==='DOMAIN_MIN'||k==='DOMAIN_MAX'){let v=fields.map(Number);if(v.length!==3||v.some(x=>!Number.isFinite(x)))throw Error('Invalid LUT domain.');if(k==='DOMAIN_MIN')min=v;else max=v;}
  else{const values=[k,...fields].map(Number);if(!size||values.length!==3||values.some(x=>!Number.isFinite(x)||Math.abs(x)>16))throw Error('Unsupported LUT entry. Use a 3D .cube file.');data.push(...values);if(data.length>3*size**3)throw Error('Too many LUT entries.');}
 }
 const lut={size,min,max,data};validateLUT(lut);return lut;
}
function validateLUT(lut){
 if(!lut||!Number.isInteger(lut.size)||lut.size<2||lut.size>33||!Array.isArray(lut.data)||lut.data.length!==3*lut.size**3||lut.data.some(x=>!Number.isFinite(x)||Math.abs(x)>16)||!Array.isArray(lut.min)||!Array.isArray(lut.max)||lut.min.length!==3||lut.max.length!==3||lut.min.some((x,i)=>!Number.isFinite(x)||!Number.isFinite(lut.max[i])||lut.max[i]<=x))throw Error('Invalid 3D LUT.');
}
function validateGrade(g){
 if(!g||typeof g!=='object')throw Error('Invalid color grade.');
 for(const [key,min,max]of [['lift',-.25,.25],['gamma',.2,3],['gain',.25,3],['temperature',-1,1]])if(!Number.isFinite(g[key])||g[key]<min||g[key]>max)throw Error('Invalid grade '+key+'.');
 if(g.lut)validateLUT(g.lut);return g;
}
function gradeActive(g){return !!(g&&(g.lift||g.gamma!==1||g.gain!==1||g.temperature||g.lut));}
function applyGradePixels(data,grade){
 const {lift,gamma,gain,temperature,lut}=grade;const curves=[temperature*.12,0,-temperature*.12].map(warm=>Array.from({length:256},(_,v)=>Math.pow(clamp(v/255+lift+warm),1/gamma)*gain));
 const size=lut?.size,last=size-1,base=lut?.data;
 for(let i=0;i<data.length;i+=4){
  if(!data[i+3])continue;
  let r=curves[0][data[i]],g=curves[1][data[i+1]],b=curves[2][data[i+2]];
  if(lut){
   const x=clamp((r-lut.min[0])/(lut.max[0]-lut.min[0]))*last,y=clamp((g-lut.min[1])/(lut.max[1]-lut.min[1]))*last,z=clamp((b-lut.min[2])/(lut.max[2]-lut.min[2]))*last;
   const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z),fx=x-ix,fy=y-iy,fz=z-iz,dx=ix<last?1:0,dy=iy<last?size:0,dz=iz<last?size*size:0,p=ix+iy*size+iz*size*size;
   const out=(c)=>{const at=n=>base[3*n+c],a=at(p)*(1-fx)+at(p+dx)*fx,d=at(p+dy)*(1-fx)+at(p+dy+dx)*fx,e=at(p+dz)*(1-fx)+at(p+dz+dx)*fx,f=at(p+dz+dy)*(1-fx)+at(p+dz+dy+dx)*fx;return(a*(1-fy)+d*fy)*(1-fz)+(e*(1-fy)+f*fy)*fz;};
   r=out(0);g=out(1);b=out(2);
  }
  data[i]=clamp(r)*255;data[i+1]=clamp(g)*255;data[i+2]=clamp(b)*255;
 }
 return data;
}
let gradeCanvas,gradeContext;
function gradedVisual(raw,grade,maxDimensions=4096){
 if(!gradeActive(grade))return raw;
 const w=raw.videoWidth||raw.width,h=raw.videoHeight||raw.height;
 if(!w||!h)return raw;
 const scale=Math.min(1,maxDimensions/Math.max(w,h));if(!gradeCanvas){gradeCanvas=document.createElement('canvas');gradeContext=gradeCanvas.getContext('2d',{willReadFrequently:true});}
 const sw=Math.max(1,Math.round(w*scale)),sh=Math.max(1,Math.round(h*scale));
 if(gradeCanvas.width!==sw||gradeCanvas.height!==sh){gradeCanvas.width=sw;gradeCanvas.height=sh;}
 gradeContext.clearRect(0,0,sw,sh);gradeContext.drawImage(raw,0,0,sw,sh);
 const frame=gradeContext.getImageData(0,0,sw,sh);applyGradePixels(frame.data,grade);gradeContext.putImageData(frame,0,0);return gradeCanvas;
}

const api={GRADE_DEFAULT,parseCube,validateLUT,validateGrade,applyGradePixels,gradeActive,gradedVisual};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(typeof window!=='undefined')window.DinnerVideoGrade=api;
})();
