const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../site-overlay/editor.js'), 'utf8');
const lifecycle = source.slice(source.indexOf('function pauseMedia(m)'), source.indexOf('function syncMedia(force=false)'));
function harness(){
 let fail=[], reject, plays=0, pauses=0;
 const element={paused:true,seeking:false,ended:false,play(){plays++;this.paused=false;return new Promise((resolve,r)=>{reject=r});},pause(){pauses++;this.paused=true;}};
 const m={element},clip={id:'clip',layer:0,name:'Sample',start:0,duration:1};
 const context=vm.createContext({playing:true,exporting:true,clipMedia:new Map([['clip',m]]),project:{clips:[clip],lanes:[{id:0}]},time:0,previewActiveAt:()=>true,cancelExport:s=>fail.push(s),pause(){},status(){}});
 vm.runInContext(lifecycle,context);
 return{m,element,context,fail,plays:()=>plays,pauses:()=>pauses,reject:error=>{element.paused=true;reject(error);}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('expected pause cancels older play promise without failing export',async()=>{
 const h=harness();h.context.requestMediaPlay(h.m,'clip');h.context.pauseMedia(h.m);h.reject({name:'AbortError',message:'interrupted by pause'});await tick();assert.equal(h.fail.length,0);assert.equal(h.pauses(),1);
});
test('pending play requests are deduplicated and transient active abort is retried',async()=>{
 const h=harness();h.context.requestMediaPlay(h.m,'clip');h.context.requestMediaPlay(h.m,'clip');assert.equal(h.plays(),1);h.reject({name:'AbortError',message:'seek'});await tick();assert.equal(h.fail.length,0);h.context.requestMediaPlay(h.m,'clip');assert.equal(h.plays(),2);
});
test('genuine unsupported active playback error still cancels export',async()=>{
 const h=harness();h.context.requestMediaPlay(h.m,'clip');h.reject({name:'NotSupportedError',message:'codec unavailable'});await tick();assert.match(h.fail[0],/Sample: codec unavailable/);
});
test('gain dB controls preserve unity, floor and bounded positive gain',()=>{
 const helpers=source.slice(source.indexOf('function gainToDb('),source.indexOf('const laneAnalysers'));
 const c=vm.createContext({clamp:(n,min,max)=>Math.min(max,Math.max(min,n))});vm.runInContext(helpers,c);
 assert.equal(c.gainToDb(1),0);assert.equal(c.gainToDb(0),-60);assert.equal(c.gainFromDb(-60,4),0);assert.equal(c.gainFromDb(0,4),1);assert.ok(Math.abs(c.gainFromDb(-6.02,4)-.5)<.001);assert.equal(c.gainFromDb(24,4),4);
});
test('custom delivery bitrates reject invalid or unbounded inputs',()=>{
 const helpers=source.slice(source.indexOf('function exportBitrates('),source.indexOf('function sequenceRate('));
 let video=2.5,audio=128000;const c=vm.createContext({$:id=>({value:id==='exportVideoBitrate'?video:audio})});vm.runInContext(helpers,c);
 assert.equal(c.exportBitrates().video,2500000);assert.equal(c.exportBitrates().audio,128000);
 video=.2;assert.throws(()=>c.exportBitrates());video=100;assert.throws(()=>c.exportBitrates());video=0;assert.equal(c.exportBitrates().video,0);audio=1024;assert.throws(()=>c.exportBitrates());
});
