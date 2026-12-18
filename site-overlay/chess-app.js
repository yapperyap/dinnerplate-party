import {pieceSVG} from './chess-pieces.js';
import {Chess} from './vendor/chess.mjs';
import {$,status,read,save,escapeHTML,download,wireDialogs} from './local-app-common.js';
import {PUZZLE_TYPES,checkMateMove} from './puzzle-engine.js';
$('app').innerHTML='<div class="toolbar"><label>Your side<select id="side"><option value="w">White</option><option value="b">Black</option></select></label><label>Bot strength<select id="strength"><option value="1">Easy</option><option value="2" selected>Medium</option><option value="3">Hard</option></select></label><button id="newGame" class="primary">New game</button><button id="undo">↶ Undo</button><button id="export">Export PGN</button></div><div class="split"><section class="panel"><div class="chess-mode-bar"><label>Mode <select id="mode"><option value="local">Two players</option><option value="bot">Play vs bot</option><option value="puzzle">Puzzles</option></select></label><label class="chess-flip-option"><input type="checkbox" id="flipBoard"> Flip board</label><button type="button" id="flip" aria-label="Switch board perspective">View as Black</button><label class="chess-puzzle-option" id="puzzleTypeWrap" hidden>Puzzle type<select id="puzzleType">'+PUZZLE_TYPES.map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select></label><label class="chess-auto-option" id="autoNextWrap" hidden><input type="checkbox" id="autoNext"> Auto next puzzle</label><button id="nextPuzzle" class="primary" hidden>Next puzzle</button></div><p id="gameState" role="status"></p><div class="chess-play-layout"><div class="chess-board-stack"><div class="chessboard" id="board" role="group" aria-label="Chess board"></div></div><aside class="chess-captures" aria-label="Captured pieces"><div class="chess-capture-row"><div id="chessCapturedBlack" class="chess-capture-list" aria-label="Captured white pieces"></div></div><div class="chess-capture-row"><div id="chessCapturedWhite" class="chess-capture-list" aria-label="Captured black pieces"></div></div></aside></div><p class="hint">Select a piece, then a marked square. Tab and Enter work too. Games save in this browser.</p></section><aside><section class="panel"><h2>Board & pieces</h2><label>Board scale <output id="boardScaleValue">100%</output><input id="boardScale" type="range" min="40" max="100" step="5" value="100"></label><label>Board theme<select id="theme"><option value="workshop">Workshop</option><option value="wood">Walnut</option><option value="ocean">Ocean</option><option value="mono">Monochrome</option><option value="custom">Custom colors</option></select></label><div class="toolbar"><label>Light squares<input id="light" type="color" value="#e8dbc4"></label><label>Dark squares<input id="dark" type="color" value="#79905c"></label></div><label>Piece theme<select id="pieces"><option value="classic">Classic symbols</option><option value="letters">Letters</option></select></label><label>Custom piece image sheet<input type="file" id="pieceFile" accept="image/png,image/webp,image/jpeg,image/svg+xml"></label><p class="hint">Optional 6 × 2 sprite sheet: K Q R B N P; white top, black bottom. Images stay in this browser (maximum 1 MB).</p><button id="clearPieces">Reset pieces</button></section><section class="panel"><h2>Moves</h2><div id="moves" class="move-list"></div><label>Import PGN<textarea id="pgn" aria-label="PGN to import"></textarea></label><button id="import">Import game</button></section></aside></div><dialog id="promotion"><h2>Promote pawn</h2><div class="toolbar"><button data-promotion="q">Queen</button><button data-promotion="r">Rook</button><button data-promotion="b">Bishop</button><button data-promotion="n">Knight</button></div></dialog><dialog id="confirmNew"><h2>Start a new game?</h2><p>Your current game will be replaced. Export PGN to keep it.</p><div class="toolbar"><button data-close>Cancel</button><button id="confirmStart">New game</button></div></dialog>';
let gameSide='w',botDepth=2;let puzzleInfo=null,puzzleSolved=false,puzzleBusy=false,puzzleSerial=0,autoTimer=0;let game=new Chess(), previousGame=null, puzzleMoves=null, puzzleMessage="", puzzleFeedback="";let selected=null,flipped=false,busy=false,worker=null,request=0,pending=null;const symbols={w:{k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'},b:{k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'}};
const saved=read('chess',null);try{if(saved?.pgn)game.loadPgn(saved.pgn)}catch{status('Saved game could not be restored.')}
let historyLine=game.history({verbose:true}),historyPGN=game.pgn(),historyCursor=historyLine.length;
const prefs=read('chess-appearance',{theme:'workshop',pieces:'classic',light:'#e8dbc4',dark:'#79905c',sheet:''});for(const id of ['theme','pieces','light','dark'])$(id).value=prefs[id];let sheet=prefs.sheet||'';
function persist(){historyLine=game.history({verbose:true});historyCursor=historyLine.length;historyPGN=game.pgn();window.dispatchEvent(new Event('chess-move')); save('chess',{pgn:game.pgn()})}function appearance(){const colors={workshop:['#e8dbc4','#79905c'],wood:['#eed6b0','#966445'],ocean:['#d8eff2','#448799'],mono:['#eee','#888']};const pair=colors[$('theme').value];if(pair){$('light').value=pair[0];$('dark').value=pair[1]}$('board').style.setProperty('--board-light',$('light').value);$('board').style.setProperty('--board-dark',$('dark').value);save('chess-appearance',{theme:$('theme').value,pieces:$('pieces').value,light:$('light').value,dark:$('dark').value,sheet});draw()}
function drawCaptures(){
 const first=$(flipped?'chessCapturedWhite':'chessCapturedBlack').parentElement;first.parentElement.prepend(first);
 const history=game.history({verbose:true}), names={q:'Queen',r:'Rook',b:'Bishop',n:'Knight',p:'Pawn'};
 for(const [color,id] of [['w','chessCapturedWhite'],['b','chessCapturedBlack']]){
  const counts={};for(const move of history)if(move.color===color&&move.captured)counts[move.captured]=(counts[move.captured]||0)+1;
  $(id).innerHTML=Object.keys(names).filter(type=>counts[type]).map(type=>{
   const count=counts[type], label=count+' '+(color==='w'?'Black ':'White ')+names[type]+(count>1?'s':'');
   return '<span class="chess-capture-piece" role="img" aria-label="'+label+'" title="'+label+'">'+pieceSVG(type,color==='w'?'b':'w')+(count>1?'<small aria-hidden="true">×'+count+'</small>':'')+'</span>';
  }).join('')||'<span class="chess-capture-empty">None yet</span>';
 }
}
function draw(){drawCaptures();const legal=selected?game.moves({square:selected,verbose:true}).map(m=>m.to):[];const last=game.history({verbose:true}).at(-1);let html='';for(let row=0;row<8;row++)for(let col=0;col<8;col++){const f=flipped?7-col:col,r=flipped?row+1:8-row,sq='abcdefgh'[f]+r,p=game.get(sq),dark=(f+r)%2===0;const label=p?(p.color==='w'?'White ':'Black ')+({k:'king',q:'queen',r:'rook',b:'bishop',n:'knight',p:'pawn'}[p.type]):'empty';const custom=p&&sheet;html+='<button class="square '+(dark?'dark ':'')+(selected===sq?'selected ':legal.includes(sq)?'legal ':'')+([last?.from,last?.to].includes(sq)?'last':'')+'" data-square="'+sq+'" data-color="'+(p?.color||'')+'" aria-label="'+sq+', '+label+(legal.includes(sq)?', legal destination':'')+'" aria-pressed="'+(selected===sq)+'">'+(custom?'<span class="custom-piece" data-piece="'+p.type+'" data-side="'+p.color+'" style="width:90%;height:90%;background-size:600% 200%;background-repeat:no-repeat"></span>':p?($('pieces').value==='letters'?p.type.toUpperCase():pieceSVG(p.type,p.color)):'')+(col===0||row===7?'<small>'+(col===0?r:'')+(row===7?'abcdefgh'[f]:'')+'</small>':'')+'</button>'}$('board').innerHTML=html;if(sheet)for(const el of $('board').querySelectorAll('.custom-piece')){el.style.backgroundImage='url('+JSON.stringify(sheet)+')';el.style.backgroundPosition=('kqrbnp'.indexOf(el.dataset.piece)*20)+'% '+(el.dataset.side==='w'?0:100)+'%'}let text=(game.turn()==='w'?'White':'Black')+' to move';if(game.isCheckmate())text='Checkmate · '+(game.turn()==='w'?'Black':'White')+' wins';else if(game.isStalemate())text='Draw · stalemate';else if(game.isThreefoldRepetition())text='Draw · threefold repetition';else if(game.isInsufficientMaterial())text='Draw · insufficient material';else if(game.isDraw())text='Draw · fifty-move rule';else if(game.isCheck())text+=' · check';if(busy)text+=' · bot thinking';$('gameState').textContent=isPuzzle()?puzzleMessage:text;$('gameState').dataset.feedback=isPuzzle()?puzzleFeedback:'';drawHistory();$('undo').disabled=!game.history().length;}
function stop(){request++;worker?.terminate();worker=null;busy=false}
function maybeBot(){if($('mode').value!=='bot'||game.turn()===gameSide||game.isGameOver())return;stop();busy=true;draw();const id=++request;worker=new Worker(new URL('./chess-bot.js',import.meta.url),{type:'module'});worker.onmessage=e=>{if(e.data.id!==request)return;busy=false;worker.terminate();worker=null;if(e.data.error){status('Bot failed: '+e.data.error);draw();return}if(e.data.move){game.move(e.data.move);persist()}draw()};worker.onerror=()=>{stop();status('Bot could not start. Try reloading this page.');draw()};worker.postMessage({id,fen:game.fen(),depth:botDepth})}
function isPuzzle(){return $('mode').value==='puzzle'}
function puzzleStatus(message, feedback=''){
 puzzleMessage=message;
 puzzleFeedback=feedback;
 $('gameState').textContent=message;
 $('gameState').dataset.feedback=feedback;
}
function puzzleSideName(){return game.turn()==='w'?'White':'Black'}
function scheduleAutoNext(){
 clearTimeout(autoTimer);
 if(!isPuzzle()||!puzzleSolved||!$('autoNext').checked)return;
 const serial=puzzleSerial;
 autoTimer=setTimeout(()=>{if(serial===puzzleSerial&&isPuzzle()&&puzzleSolved&&$('autoNext').checked)window.dispatchEvent(new Event('chess-puzzle-request'))},1000);
}
function puzzleMove(from,to,promotion){
 if(puzzleBusy||puzzleSolved||!puzzleInfo)return;
 const uci=from+to+(promotion||'');
 const verdict=puzzleInfo.mate?checkMateMove(game.fen(),uci,puzzleInfo.left):{ok:puzzleMoves.includes(uci),solved:true};
 if(!verdict.ok){puzzleStatus(puzzleInfo.mate?'Not the right move. Look for a forcing line to checkmate.':'Not the best move. Try another one.', 'wrong');return}
 try{game.move({from,to,promotion})}catch{status('That move is not legal.');return}
 selected=null;
 if(verdict.solved){
  puzzleSolved=true;
  puzzleStatus('Puzzle solved!'+($('autoNext').checked?' Next puzzle in a moment…':' Choose Next puzzle.'), 'correct');
  draw();
  if($('autoNext').checked)scheduleAutoNext();else $('nextPuzzle').focus();
  return;
 }
 const serial=puzzleSerial;puzzleBusy=true;
 puzzleStatus('Correct. The opponent replies…', 'correct');draw();
 setTimeout(()=>{
  if(serial!==puzzleSerial||!isPuzzle())return;
  game.move({from:verdict.reply.slice(0,2),to:verdict.reply.slice(2,4),promotion:verdict.reply[4]});
  puzzleInfo.left=verdict.left;puzzleBusy=false;
  puzzleStatus(puzzleSideName()+' to move · find checkmate in '+verdict.left+'.');draw();
 },650);
}
function move(from,to,promotion){
 if(isPuzzle()){puzzleMove(from,to,promotion);return}
 try{game.move({from,to,promotion})}catch{status('That move is not legal.');return}
 selected=null;
 persist();draw();maybeBot();
}
$('board').onclick=e=>{const sq=e.target.closest('[data-square]')?.dataset.square;if(!sq||busy||(isPuzzle()&&(!puzzleMoves||puzzleBusy||puzzleSolved))||game.isGameOver())return;if($('mode').value==='bot'&&game.turn()!==gameSide)return;const moves=selected?game.moves({square:selected,verbose:true}).filter(m=>m.to===sq):[];if(moves.length){if(moves.some(m=>m.promotion)){pending={from:selected,to:sq};$('promotion').showModal()}else move(selected,sq);return}if(isPuzzle()&&selected&&game.get(sq)?.color!==game.turn())puzzleStatus('Illegal move. Choose a marked square.', 'wrong');selected=game.get(sq)?.color===game.turn()?sq:null;draw();$('board').querySelector('[data-square="'+sq+'"]').focus()};for(const b of document.querySelectorAll('[data-promotion]'))b.onclick=()=>{const p=pending;pending=null;$('promotion').close();if(p)move(p.from,p.to,b.dataset.promotion)};
$('newGame').onclick=()=>{$('side').value=gameSide;$('strength').value=String(botDepth);$('confirmNew').showModal()};$('confirmStart').onclick=()=>{gameSide=$('side').value;botDepth=Number($('strength').value);stop();game.reset();window.dispatchEvent(new Event('chess-reset'));selected=null;persist();$('confirmNew').close();draw();maybeBot()};$('undo').onclick=()=>{stop();game.undo();if($('mode').value==='bot'&&game.turn()!==gameSide&&game.history().length)game.undo();selected=null;persist();draw()};$('flip').onclick=()=>setPerspective(!flipped);$('flipBoard').onchange=e=>setPerspective(e.target.checked);function setPerspective(black){flipped=black;$('flipBoard').checked=black;$('flip').textContent=black?'View as White':'View as Black';window.dispatchEvent(new CustomEvent('chess-flip',{detail:black}));draw()}$('export').onclick=()=>download(historyPGN,'dinnerplate-chess.pgn','application/x-chess-pgn');$('import').onclick=()=>{try{const test=new Chess();test.loadPgn($('pgn').value);stop();game.loadPgn(test.pgn());selected=null;persist();draw();maybeBot()}catch(e){status('Invalid PGN: '+e.message)}};
$('mode').onchange=()=>{
 stop();
 selected=null;
 const puzzle=isPuzzle();
 document.body.classList.toggle('chess-puzzle-mode',puzzle);
 $('nextPuzzle').hidden=!puzzle;
 $('puzzleTypeWrap').hidden=!puzzle;
 $('autoNextWrap').hidden=!puzzle;
 $('newGame').hidden=puzzle;
 puzzleSerial++;clearTimeout(autoTimer);puzzleSolved=false;puzzleBusy=false;
 if(puzzle){
  previousGame=game;
  game=new Chess();
  const controls=document.querySelector('[aria-label="Toggle controls"]');
  if(controls?.getAttribute('aria-expanded')==='true')controls.click();
 }else if(previousGame){
  game=previousGame;
  previousGame=null;
 }else{
  game.reset();
  persist();
 }
 window.dispatchEvent(new Event('chess-reset'));
 if(puzzle)$('nextPuzzle').click();
 else{window.dispatchEvent(new Event('chess-puzzle-exit'));draw();maybeBot()}
};
function navigateHistory(index){
 if(isPuzzle())return;stop();selected=null;historyCursor=Math.max(0,Math.min(historyLine.length,index));
 const root=historyLine[0]?.before;if(root){game=new Chess(root);for(const m of historyLine.slice(0,historyCursor))game.move({from:m.from,to:m.to,promotion:m.promotion})}window.dispatchEvent(new Event('chess-review'));draw();
}
function drawHistory(){
 const rows=[];for(let i=0;i<historyLine.length;i++){const m=historyLine[i],number=m.before.split(' ')[5];let row=rows.at(-1);if(!row||row.number!==number){row={number,w:'',b:''};rows.push(row)}row[m.color]='<button data-ply="'+(i+1)+'" aria-label="Move '+number+(m.color==='w'?', White: ':', Black: ')+escapeHTML(m.san)+'" aria-current="'+(historyCursor===i+1?'step':'false')+'">'+escapeHTML(m.san)+'</button>'}
 $('moves').innerHTML=rows.length?'<table class="chess-score"><thead><tr><th scope="col">Move</th><th scope="col">White</th><th scope="col">Black</th></tr></thead><tbody>'+rows.map(r=>'<tr><th scope="row">'+r.number+'.</th><td>'+r.w+'</td><td>'+r.b+'</td></tr>').join('')+'</tbody></table>':'<p>No moves yet.</p>';
 const browsing=historyCursor<historyLine.length;$('historyPosition').textContent=browsing?'Move '+historyCursor+' of '+historyLine.length+' · Play here to replace later moves':'Latest position · '+historyLine.length+' plies';
 for(const id of ['historyFirst','historyPrevious'])$(id).disabled=!historyCursor||isPuzzle();for(const id of ['historyNext','historyLast'])$(id).disabled=historyCursor===historyLine.length||isPuzzle();$('historyNavigation').hidden=isPuzzle();
}
const historyNav=document.createElement('div');historyNav.id='historyNavigation';historyNav.className='chess-history-navigation';historyNav.innerHTML='<div><button id="historyFirst" aria-label="Starting position">|‹</button><button id="historyPrevious" aria-label="Previous move">‹</button><button id="historyNext" aria-label="Next move">›</button><button id="historyLast" aria-label="Latest position">›|</button></div><span id="historyPosition" role="status"></span>';$('moves').after(historyNav);
$('moves').onclick=e=>{const b=e.target.closest('[data-ply]');if(b)navigateHistory(Number(b.dataset.ply))};
$('historyFirst').onclick=()=>navigateHistory(0);$('historyPrevious').onclick=()=>navigateHistory(historyCursor-1);$('historyNext').onclick=()=>navigateHistory(historyCursor+1);$('historyLast').onclick=()=>navigateHistory(historyLine.length);
for(const id of ['side','strength'])$('confirmNew').querySelector('.toolbar').before($(id).closest('label'));
document.addEventListener('DOMContentLoaded',()=>{const movesPanel=$('moves').closest('.panel');movesPanel.parentElement.prepend(movesPanel);const bar=document.querySelector('.chess-mode-bar');bar.append($('newGame'));document.querySelector('.app-header nav').prepend(bar)});
for(const id of ['theme','pieces'])$(id).onchange=appearance;for(const id of ['light','dark'])$(id).oninput=()=>{$('theme').value='custom';appearance()};$('pieceFile').onchange=()=>{const f=$('pieceFile').files[0];if(!f)return;if(f.size>1048576){status('Please choose an image smaller than 1 MB.');return}const r=new FileReader();r.onload=()=>{sheet=r.result;appearance()};r.readAsDataURL(f)};$('clearPieces').onclick=()=>{sheet='';appearance()};wireDialogs();appearance();

$('puzzleType').value=PUZZLE_TYPES.some(t=>t[0]===read('chess-puzzle-type','any'))?read('chess-puzzle-type','any'):'any';
$('autoNext').checked=read('chess-auto-next',false)===true;
$('puzzleType').onchange=()=>{save('chess-puzzle-type',$('puzzleType').value);if(isPuzzle())window.dispatchEvent(new Event('chess-puzzle-request'))};
$('autoNext').onchange=()=>{save('chess-auto-next',$('autoNext').checked);if($('autoNext').checked)scheduleAutoNext();else clearTimeout(autoTimer)};
window.DinnerChess={
 isPuzzle,
 preparePuzzle(){
  puzzleSerial++;clearTimeout(autoTimer);puzzleSolved=false;puzzleBusy=false;
  puzzleMoves=null;
  selected=null;
  const label=PUZZLE_TYPES.find(t=>t[0]===$('puzzleType').value)?.[1]||'';
  puzzleStatus($('puzzleType').value==='any'?'Finding a puzzle…':'Finding a puzzle: '+label+'…');
  draw();
 },
 puzzleType:()=>$('puzzleType').value,
 fen:()=>game.fen(),
 loadPuzzle(fen,moves,info={}){
  game.load(fen);
  puzzleMoves=moves;
  puzzleInfo={mate:info.mate||0,left:info.mate||0,label:info.label||'',hint:info.hint||''};
  puzzleSolved=false;puzzleBusy=false;
  const black=game.turn()==='b';
  if(flipped!==black)setPerspective(black);
  puzzleStatus(puzzleSideName()+' to move · '+(info.label?info.label+': ':'')+(info.hint||'find the best move.'));
  draw();
 },
 puzzleStatus,
 turn:()=>game.turn(),
 over:()=>game.isGameOver(),
 timeout(){stop();busy=true;status('Time expired. Start a new game to continue.')}
};
import './chess-clock.js';

import './chess-puzzles.js';

document.addEventListener('DOMContentLoaded',()=>{const input=$('boardScale'),output=$('boardScaleValue'),pane=document.querySelector('.workspace-primary'),panel=$('board').closest('.panel');const pref=Number(read('chess-board-scale',100));input.value=Math.max(40,Math.min(100,pref));function fit(){const available=Math.max(80,pane.clientHeight-(matchMedia('(max-width:700px)').matches?245:166)),width=Math.max(80,pane.clientWidth-(matchMedia('(max-width:700px)').matches?32:198));const size=Math.floor(Math.min(available,width)*Number(input.value)/100)+'px';$('board').style.width=size;panel.style.setProperty('--chess-board-width',size);output.textContent=input.value+'%';}input.oninput=()=>{save('chess-board-scale',Number(input.value));fit()};new ResizeObserver(fit).observe(pane);fit()});
document.addEventListener('DOMContentLoaded',()=>{const settings=$('appSettings'), toggle=document.querySelector('[aria-label="Toggle controls"]'), pane=document.querySelector('.workspace-secondary');pane.id='chessAppSettingsPane';settings.setAttribute('aria-controls',pane.id);const sync=()=>settings.setAttribute('aria-expanded',String(!pane.hidden));sync();new MutationObserver(sync).observe(pane,{attributes:true,attributeFilter:['hidden']});settings.onclick=()=>{toggle.click();if(!pane.hidden){$('boardScale').focus();$('boardScale').scrollIntoView({block:'nearest'})}}});
