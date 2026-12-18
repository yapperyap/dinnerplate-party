import {generate,pickType} from './puzzle-engine.js';
// Finds a themed puzzle. "Any" picks a theme at random and moves on if one takes too long.
onmessage=({data})=>{
 const wanted=data?.type||'any';
 const stopAt=Date.now()+20000;
 let result=null;
 for(let round=0;round<3&&!result&&Date.now()<stopAt;round++){
  const type=pickType(wanted);
  result=generate(type,{deadline:Math.min(stopAt,Date.now()+(wanted==='any'?6000:20000))});
 }
 postMessage(result||{error:'No puzzle found in this batch. Try again.'});
};
