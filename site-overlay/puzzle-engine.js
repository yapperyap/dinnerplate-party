// Chess puzzle engine: themed puzzle generation plus the move checks the board needs.
// Used by puzzle-generator.js (worker) and chess-app.js (checking mate-in-N lines).
import {Chess} from './vendor/chess.mjs';

export const PUZZLE_TYPES=[
 ['any','Any (mixed)'],['mate1','Mate in 1'],['mate2','Mate in 2'],['mate3','Mate in 3'],
 ['fork','Fork'],['pin','Pin or skewer'],['hanging','Hanging piece'],['endgame','Endgame'],['promotion','Promotion']
];
const CONCRETE=PUZZLE_TYPES.map(t=>t[0]).filter(t=>t!=='any');
const VAL={p:1,n:3,b:3,r:5,q:9,k:100};
const rand=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n;
const pick=list=>list[rand(list.length)];
const uci=m=>m.from+m.to+(m.promotion||'');
const isMate=m=>m.san.endsWith('#');

/* ---------- fast move helpers (chess.js internals: no SAN or FEN per move) ---------- */
const alg=n=>'abcdefgh'[n&15]+(8-(n>>4));
const uciOf=m=>alg(m.from)+alg(m.to)+(m.promotion||'');
const legal=g=>g._moves();
const play=(g,m)=>g._makeMove(m);
const undo=g=>g._undoMove();
function givesCheck(g,m){play(g,m);const c=g.isCheck();undo(g);return c}
function givesMate(g,m){play(g,m);const c=g.isCheck()&&g._moves().length===0;undo(g);return c}
const findMove=(g,u)=>legal(g).find(m=>uciOf(m)===u);

/* ---------- forced mate ---------- */
let abortAt=Infinity;
export function setAbortTime(t){abortAt=t}
const tick=()=>{if(Date.now()>abortAt)throw Error('timeout')};
// Side to move can force checkmate within k of its own moves.
export function existsMate(g,k){
 tick();
 const moves=legal(g),checks=[],quiet=[];
 for(const m of moves){play(g,m);const c=g.isCheck();if(c&&g._moves().length===0){undo(g);return true}undo(g);(c?checks:quiet).push(m)}
 if(k<=1)return false;
 for(const m of checks.concat(quiet)){play(g,m);const ok=allRepliesMate(g,k-1);undo(g);if(ok)return true}
 return false;
}
// Opponent to move; every reply must still allow mate within k.
export function allRepliesMate(g,k){
 const replies=legal(g);
 if(!replies.length)return false;
 if(k>1)replies.sort((a,b)=>(b.captured?2:b.piece==='k'?1:0)-(a.captured?2:a.piece==='k'?1:0));
 for(const r of replies){play(g,r);const ok=existsMate(g,k);undo(g);if(!ok)return false}
 return true;
}
// Cheap pre-filter: forced mate where every attacking move is a check.
function existsCheckMate(g,k){
 tick();
 const moves=legal(g),checks=[];
 for(const m of moves){play(g,m);const c=g.isCheck();if(c&&g._moves().length===0){undo(g);return true}undo(g);if(c)checks.push(m)}
 if(k<=1)return false;
 for(const m of checks){
  play(g,m);
  const replies=legal(g);let all=replies.length>0;
  for(const r of replies){play(g,r);const ok=existsCheckMate(g,k-1);undo(g);if(!ok){all=false;break}}
  undo(g);if(all)return true;
 }
 return false;
}
export function mateDistance(g,max){for(let k=1;k<=max;k++)if(existsMate(g,k))return k;return Infinity}
// Is playing `move` (uci) now a correct step toward mate in k? Returns {ok,solved,reply,left}.
export function checkMateMove(fen,move,k){
 const g=new Chess(fen),m=findMove(g,move);
 if(!m)return{ok:false};
 if(givesMate(g,m)){return{ok:true,solved:true}}
 if(k<=1)return{ok:false};
 play(g,m);
 if(!allRepliesMate(g,k-1))return{ok:false};
 let best=[],bestD=-1;
 for(const r of legal(g)){play(g,r);const d=mateDistance(g,k-1);undo(g);if(d>bestD){bestD=d;best=[r]}else if(d===bestD)best.push(r)}
 return{ok:true,solved:false,reply:uciOf(pick(best)),left:k-1};
}
export function mateMoves(fen,k){
 const g=new Chess(fen),out=[];
 for(const m of legal(g)){
  if(givesMate(g,m)){out.push(uciOf(m));continue}
  if(k>1){play(g,m);if(allRepliesMate(g,k-1))out.push(uciOf(m));undo(g)}
 }
 return out;
}

/* ---------- material search (themes) ---------- */
function material(g,us){let s=0;for(const row of g.board())for(const p of row)if(p&&p.type!=='k')s+=(p.color===us?1:-1)*VAL[p.type];return s}
const weight=m=>(m.captured?VAL[m.captured]*10-VAL[m.piece]:0)+(m.promotion?50:0);
function order(moves){return moves.sort((a,b)=>weight(b)-weight(a))}
// Material score from the side to move's point of view.
function nega(g,depth,alpha,beta,qdepth=4){
 tick();
 const us=g.turn();
 let moves=legal(g);
 if(!moves.length)return g.isCheck()?-1000:0;
 const stand=material(g,us);
 if(depth<=0){
  if(qdepth<=0||stand>=beta)return stand;
  if(stand>alpha)alpha=stand;
  moves=order(moves.filter(m=>m.captured||m.promotion));
  let best=stand;
  for(const m of moves){play(g,m);const v=-nega(g,0,-beta,-alpha,qdepth-1);undo(g);if(v>best){best=v;if(v>alpha)alpha=v}if(alpha>=beta)break}
  return best;
 }
 let best=-Infinity;
 for(const m of order(moves)){play(g,m);const v=-nega(g,depth-1,-beta,-alpha,qdepth);undo(g);if(v>best){best=v;if(v>alpha)alpha=v}if(alpha>=beta)break}
 return best;
}
// Net material the mover gains by playing `m` (uci), after the opponent's best reply and follow-ups.
function gain(g,u,depth){
 const us=g.turn(),before=material(g,us),m=findMove(g,u);
 play(g,m);const v=-nega(g,depth,-Infinity,Infinity);undo(g);
 return v-before;
}

/* ---------- theme predicates ---------- */
const DIRS={b:[[1,1],[1,-1],[-1,1],[-1,-1]],r:[[1,0],[-1,0],[0,1],[0,-1]],q:[[1,1],[1,-1],[-1,1],[-1,-1],[1,0],[-1,0],[0,1],[0,-1]]};
const sq=(f,r)=>'abcdefgh'[f]+(r+1);
function pieceAt(g,f,r){return f<0||f>7||r<0||r>7?undefined:g.get(sq(f,r))}
// After `m` (already played on g), does the moved piece fork two or more opposing pieces?
function isFork(g,m){
 const us=m.color,them=us==='w'?'b':'w',mover=VAL[m.piece];if(m.piece==='k')return false;
 let n=0,valuable=false;
 for(const row of g.board())for(const p of row){
  if(!p||p.color!==them)continue;
  if(!g.attackers(p.square,us).includes(m.to))continue;
  const undefended=g.attackers(p.square,them).length===0;
  if(p.type==='k'||VAL[p.type]>mover||undefended&&VAL[p.type]>=3){n++;if(p.type==='k'||VAL[p.type]>=3)valuable=true}
 }
 return n>=2&&valuable;
}
// After `m`, is a pin or skewer set up along a line from the moved piece?
function isPinOrSkewer(g,m){
 const us=m.color,them=us==='w'?'b':'w';if(!DIRS[m.piece])return false;
 const f0=m.to.charCodeAt(0)-97,r0=+m.to[1]-1;
 for(const [df,dr] of DIRS[m.piece]){
  let f=f0+df,r=r0+dr,a=null;
  while(f>=0&&f<8&&r>=0&&r<8){
   const p=pieceAt(g,f,r);
   if(p){
    if(p.color===us)break;
    if(!a){a=p}else{
     const va=VAL[a.type],vb=VAL[p.type];
     if(vb>va&&vb>=5)return 'pin';
     if(va>vb&&vb>=3&&va>=5)return 'skewer';
     break;
    }
   }
   f+=df;r+=dr;
  }
 }
 return false;
}

/* ---------- positions ---------- */
function toFen(board,turn){
 const rows=[];
 for(let r=0;r<8;r++){let row='',empty=0;for(let c=0;c<8;c++){const p=board[r*8+c];if(!p){empty++;continue}if(empty){row+=empty;empty=0}row+=p}if(empty)row+=empty;rows.push(row)}
 return rows.join('/')+' '+turn+' - - 0 1';
}
function mirror(fen){
 const [place]=fen.split(' ');
 const flipped=place.split('/').reverse().map(row=>[...row].map(c=>/[a-z]/.test(c)?c.toUpperCase():/[A-Z]/.test(c)?c.toLowerCase():c).join('')).join('/');
 return flipped+' b - - 0 1';
}
// White to move. `white`/`black` are lists of extra piece letters. Returns a Chess instance or null.
function layout(white,black,{pawnFree=true,promotionPawn=false}={}){
 const board=Array(64).fill(null),used=new Set();
 const put=(piece,filter=()=>true)=>{let n,t=0;do{n=rand(64);if(++t>200)return -1}while(used.has(n)||!filter(n));used.add(n);board[n]=piece;return n};
 const wk=put('K'),bk=put('k',n=>Math.max(Math.abs(wk%8-n%8),Math.abs((wk/8|0)-(n/8|0)))>=2);
 if(wk<0||bk<0)return null;
 if(promotionPawn&&put('P',n=>n>=8&&n<16)<0)return null; // board row 1 = rank 7
 for(const p of white)if(put(p,p==='P'?n=>n>=8&&n<56:()=>true)<0)return null;
 for(const p of black)if(put(p,p==='p'?n=>n>=8&&n<56:()=>true)<0)return null;
 try{
  const blackToMove=new Chess(toFen(board,'b'));if(blackToMove.isCheck())return null;
  const g=new Chess(toFen(board,'w'));if(g.isCheck()||g.isGameOver())return null;
  return g;
 }catch{return null}
}
const manyOf=(letters,min,max)=>Array.from({length:min+rand(max-min+1)},()=>pick(letters));

/* ---------- generators ---------- */
const info={
 mate1:{mate:1,label:'Mate in 1',hint:'find checkmate in one move.'},
 mate2:{mate:2,label:'Mate in 2',hint:'find a forced checkmate in two moves.'},
 mate3:{mate:3,label:'Mate in 3',hint:'find a forced checkmate in three moves.'},
 endgame:{mate:0,label:'Endgame',hint:'win this endgame by force.'},
 fork:{mate:0,label:'Fork',hint:'find the fork that wins material.'},
 pin:{mate:0,label:'Pin or skewer',hint:'use a pin or skewer to win material.'},
 hanging:{mate:0,label:'Hanging piece',hint:'win the piece that is left undefended.'},
 promotion:{mate:0,label:'Promotion',hint:'promote the pawn and come out ahead.'}
};

function tryMate(n,endgame){
 const white=endgame?[pick(['R','Q','R']),...manyOf(['P','P','R'],0,1)]:n===1?[pick(['Q','R']),...manyOf(['Q','R','B','N','P'],0,2)]:n===2?[pick(['Q','R','R','B']),...manyOf(['Q','R','B','N','P'],1,2)]:pick([['Q','R'],['R','R'],['Q','B'],['Q','N'],['R','B','N']]);
 const black=endgame?manyOf(['p','p','r'],0,1):n===3?manyOf(['p','p'],0,1):manyOf(['p','p','n','b','r'],0,n===1?3:2);
 const g=layout(white,black);if(!g)return null;
 if(n>1&&!endgame){ // cornered kings give forced mates; skip open positions early
  const bk=g.board().flat().find(p=>p&&p.type==='k'&&p.color==='b').square;if(!/^[ah]|[18]$/.test(bk))return null;
 }
 const target=endgame?(rand(3)?2:3):n;
 if(target===3&&(!existsCheckMate(g,3)||existsCheckMate(g,2)))return null;
 if(target>1&&existsMate(g,target-1))return null;
 if(!existsMate(g,target))return null;
 return{g,mate:target};
}
function trySingle(type){
 let white,black,opts={};
 if(type==='fork'){white=['N',...manyOf(['N','B','R','P','P'],0,2)];black=['q','r',...manyOf(['r','b','n','p','p'],0,3)]}
 else if(type==='pin'){white=[pick(['B','R','Q']),...manyOf(['R','B','N','P'],0,2)];black=[pick(['q','r','r']),pick(['n','b','r','p']),...manyOf(['p','n','b'],0,2)]}
 else if(type==='hanging'){white=[pick(['Q','R','B','N']),...manyOf(['R','B','N','P'],0,2)];black=[pick(['q','r','b','n']),...manyOf(['r','b','n','p','p'],1,3)]}
 else{white=manyOf(['R','B','N','P'],0,2);black=manyOf(['r','b','n','p','p'],1,3);opts.promotionPawn=true}
 const g=layout(white,black,opts);if(!g)return null;
 const moves=g.moves({verbose:true});
 if(moves.some(isMate))return null;
 // moves that satisfy the theme, scored by deep material outcome
 const themed=[];
 for(const m of moves){
  let ok=false,sub='';
  if(type==='promotion')ok=!!m.promotion;
  else if(type==='hanging'){if(m.captured&&VAL[m.captured]>=3){g.move(m);ok=g.attackers(m.to,'b').length===0;g.undo()}}
  else if(type==='fork'){if(!m.promotion&&m.piece!=='k'){g.move(m);ok=isFork(g,m);g.undo()}}
  else if(type==='pin'){g.move(m);sub=isPinOrSkewer(g,m);ok=!!sub;g.undo()}
  if(ok)themed.push({m,sub});
 }
 if(!themed.length)return null;
 let best=-Infinity;
 for(const t of themed){t.gain=gain(g,uci(t.m),2);if(t.gain>best)best=t.gain}
 const need=type==='promotion'?6:2.5;
 if(best<need)return null;
 const accepted=themed.filter(t=>t.gain>=best-.5);
 // reject if a move outside the theme does as well (the puzzle would not teach the theme)
 const acceptedKeys=new Set(accepted.map(t=>uci(t.m)));
 for(const m of moves){
  if(acceptedKeys.has(uci(m)))continue;
  if(themed.some(t=>uci(t.m)===uci(m)))continue; // themed but weaker: fine
  if(gain(g,uci(m),1)>=best-.5)return null;
 }
 // the theme has to be unique to the quality moves; a sample pin/skewer label for the hint
 return{g,moves:[...acceptedKeys],sub:accepted[0].sub};
}

export function generate(type,{deadline=Date.now()+12000}={}){
 const kind=type==='endgame'?'endgame':type;
 setAbortTime(deadline);
 while(Date.now()<deadline){
  let result=null;
  try{
  if(kind==='mate1'||kind==='mate2'||kind==='mate3'||kind==='endgame'){
   const n=kind==='endgame'?0:+kind.slice(4);
   const r=tryMate(n||2,kind==='endgame');if(!r)continue;
   result={g:r.g,mate:r.mate,type:kind,moves:null};
  }else{
   const r=trySingle(kind);if(!r)continue;
   result={g:r.g,mate:0,type:kind,moves:r.moves,sub:r.sub};
  }
  }catch(e){if(e.message==='timeout')break;throw e}
  let fen=result.g.fen();
  const blackSide=rand(2)===1;
  if(blackSide)fen=mirror(fen);
  let moves;try{moves=result.mate?mateMoves(fen,result.mate):mirrorMoves(result.moves,blackSide)}catch(e){if(e.message==='timeout')break;throw e}
  if(!moves.length)continue;
  const base=info[kind];
  return{fen,moves,type:kind,mate:result.mate,side:blackSide?'b':'w',label:base.label,hint:kind==='pin'&&result.sub?(result.sub==='pin'?'use a pin to win material.':'use a skewer to win material.'):kind==='endgame'?'win with a forced mate in '+result.mate+'.':base.hint};
 }
 return null;
}
function mirrorMoves(moves,black){
 if(!black)return moves;
 const flip=s=>s[0]+(9-+s[1]);
 return moves.map(m=>flip(m.slice(0,2))+flip(m.slice(2,4))+(m[4]||''));
}
export function pickType(type){return type==='any'||!CONCRETE.includes(type)?pick(CONCRETE):type}
