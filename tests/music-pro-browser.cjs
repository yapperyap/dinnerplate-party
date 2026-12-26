// Run against the built local site: DINNERPLATE_QA_URL=http://localhost:8835/music-editor.html node tests/music-pro-browser.cjs
// Optional CHROMIUM_EXECUTABLE selects a local Chromium. Tests use a single synthetic MIDI QA note and fake mic, not user audio.
const {chromium}=require('playwright'), assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});try{const p=await b.newPage({viewport:{width:1366,height:900},acceptDownloads:true,permissions:['microphone']});let errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto(process.env.DINNERPLATE_QA_URL||'http://localhost:8835/music-editor.html');await p.waitForFunction(()=>!!window.DAWWorkspace);
await p.waitForTimeout(200);await p.evaluate(()=>{let a=DAWWorkspace;a.chooseClip(a.project.clips[0].id);a.edit(()=>{a.clip.notes.push({id:DAWCore.id(),pitch:60,start:0,duration:2,velocity:95});a.track.envelope={enabled:true,attack:.01,decay:.15,sustain:.7,release:.15};a.track.fx.midHz=400;a.track.automation.mid=[{beat:0,value:0},{beat:2,value:3}];},true)});
await p.locator('#dawMixer').click();
p.once('dialog',d=>d.accept('Drum test bus'));
await p.getByText('+ Bus',{exact:true}).click();
assert.equal(await p.locator('.daw-channel').count(),4);
await p.locator('.daw-channel').nth(0).getByLabel('Output',{exact:true}).selectOption({label:'Drum test bus'});
assert.equal(await p.evaluate(()=>DAWWorkspace.project.tracks[0].bus),await p.evaluate(()=>DAWWorkspace.project.buses[0].id));
await p.getByText('Play / pause',{exact:true}).click();await p.waitForFunction(()=>Number(document.querySelector('.daw-channel meter').value)>0,{},{timeout:4000});
console.log('meter positive');
await p.getByText('Play / pause',{exact:true}).click();
p.once('dialog',d=>d.accept());await p.locator('.daw-channel').first().getByText('Bounce to audio').click();await p.waitForFunction(()=>DAWWorkspace.project.tracks.some(t=>t.name.endsWith('bounced')));
assert.equal(await p.evaluate(()=>DAWWorkspace.project.tracks[0].muted),true);assert.equal(await p.evaluate(()=>DAWWorkspace.project.tracks.at(-1).type),'audio');await p.locator('.daw-mixer-dialog [data-close]').click();
await p.locator('#dawUndo').click();assert.equal(await p.evaluate(()=>DAWWorkspace.project.tracks.length),2);assert.equal(await p.evaluate(()=>DAWWorkspace.project.tracks[0].muted),false);
await p.locator('#dawSessionSettings').click();await p.locator('#dawCountIn').uncheck();await p.locator('#dawPunch').check();await p.locator('#dawNewTake').check();await p.locator('#dawLoopEnd').fill('2');await p.locator('#dawLoopEnd').dispatchEvent('change');await p.locator('#dawSetupDialog [data-close]').click();
await p.locator('#dawRecord').click();await p.waitForTimeout(2500);console.log('record status',await p.locator('#dawStatus').innerText());assert.equal(await p.evaluate(()=>DAWWorkspace.project.tracks.some(t=>t.type==='audio')),true);
console.log('pageerrors',errs);assert.deepEqual(errs,[]);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
