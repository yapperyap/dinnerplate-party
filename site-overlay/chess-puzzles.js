document.addEventListener('DOMContentLoaded',()=>{
 const next=document.getElementById('nextPuzzle');
 const chess=window.DinnerChess;
 let worker;
 function stop(){
  worker?.terminate();
  worker=null;
  next.disabled=false;
 }
 function request(){
  if(!chess.isPuzzle())return;
  stop();
  chess.preparePuzzle();
  next.disabled=true;
  function fail(){
   stop();
   chess.puzzleStatus('Could not generate a puzzle. Choose Next puzzle to retry.', 'wrong');
  }
  try{
   worker=new Worker(new URL('./puzzle-generator.js',import.meta.url),{type:'module'});
   const current=worker;
   current.onmessage=({data})=>{
    if(worker!==current)return;
    if(data.error){fail();return}
    stop();
    chess.loadPuzzle(data.fen,data.moves,data);
   };
   current.onerror=()=>{if(worker===current)fail()};
   current.postMessage({type:chess.puzzleType()});
  }catch{fail()}
 }
 window.addEventListener('chess-puzzle-exit',stop);
 window.addEventListener('chess-puzzle-request',request);
 next.onclick=request;
});
