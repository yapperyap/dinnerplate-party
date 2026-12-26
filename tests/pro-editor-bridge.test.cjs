const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const sandbox={window:{},document:{},console};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../site-overlay/project-bridge.js'),'utf8'),sandbox);
const B=sandbox.window.ProjectBridge;
const entry={id:'daw:project-1',app:'daw',name:'My song',updated:42,data:{project:{tracks:[{id:'track-1',name:'Piano'}]}}};
test('saved music snapshot has a bounded local reference; imported backups do not',()=>{
 const s=B.musicSource(entry,'track-1');
 assert.equal(s.projectId,'daw:project-1');assert.equal(s.trackId,'track-1');assert.equal(s.updatedAt,42);
 assert.equal(B.validMusicSource(s),true);
 assert.equal(B.musicSource({...entry,id:undefined},''),null);
 assert.equal(B.musicSource({...entry,id:'https://example.com'},''),null);
 assert.equal(B.musicSource({...entry,id:'daw:active'},''),null);
 assert.equal(B.musicSource(entry,'no-track'),null);
 assert.equal(B.validMusicSource({...s,projectName:'x'.repeat(200)}),false);
});
test('refresh retains clip range and checks locked tracks and source length',()=>{
 const a={id:'a',assetId:'old',start:12,layer:2,in:1,duration:4,speed:1.5};
 const b={id:'b',assetId:'another',start:8,layer:3,in:0,duration:4,speed:1};
 assert.equal(B.musicRefreshRange([a,b],[{id:2,locked:false}], 'old',7)[0],a);
 assert.throws(()=>B.musicRefreshRange([a,b],[{id:2,locked:false}], 'old',6.9),/shorter/);
 assert.throws(()=>B.musicRefreshRange([a,b],[{id:2,locked:true}], 'old',10),/Unlock/);
 assert.equal(a.start,12);assert.equal(a.assetId,'old');
});
