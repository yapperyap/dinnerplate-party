// Run against the complete Dinnerplate distribution; CHROMIUM_PATH is optional.
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const BASE=process.env.DINNERPLATE_TEST_URL||'http://127.0.0.1:8377';
const evidence=process.env.QA_OUTPUT||'/tmp/dinnerplate-notifications-evidence';
fs.mkdirSync(evidence,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  for(const width of [1440,768,375]){
   const page=await browser.newPage({viewport:{width,height:900},isMobile:width===375,hasTouch:width===375});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(BASE+'/video-editor');await page.waitForFunction(()=>!!window.KitEditorNotice);
   const toast=page.locator('.dp-editor-notice'),msg=page.locator('.dp-editor-notice-message'),bar=page.locator('.dp-editor-notice-progress'),close=page.getByRole('button',{name:'Dismiss notification'});
   const layout=()=>page.evaluate(()=>{const rect=id=>{const r=document.querySelector(id).getBoundingClientRect();return [r.x,r.y,r.width,r.height]};return[rect('#preview'),rect('#scrubber'),rect('#timelineScroll')]});
   await page.evaluate(()=>window.KitSettings.update({theme:'dark'}));await page.waitForTimeout(400);
   const before=await layout();
   await page.locator('#openGraph').click();
   await toast.waitFor({state:'visible'});assert.match(await msg.innerText(),/Select a clip first/);
   assert.deepEqual(await layout(),before,'notice must not shift editor controls');
   assert.equal(await toast.getAttribute('data-kind'),'warning');
   const dimensions=await toast.boundingBox();assert(dimensions.x>=0&&dimensions.x+dimensions.width<=width+1&&dimensions.y+dimensions.height<=901);
   assert((await page.locator('#status').boundingBox())===null);if(width<=900)assert(dimensions.y+dimensions.height<=842,'mobile dock must remain clear');
   await page.screenshot({path:path.join(evidence,`video-${width}-warning.png`)});
   if(width===1440){
    const transform=async()=>bar.evaluate(e=>new DOMMatrixReadOnly(getComputedStyle(e).transform).a);
    const start=await transform();await page.waitForTimeout(850);const after=await transform();assert(start>after&&after>0,'countdown must decrease');
    await page.waitForTimeout(4000);assert(!await toast.isVisible(),'auto-dismiss after four seconds');assert.deepEqual(await layout(),before);
    await page.locator('#openGraph').click();await close.click();assert(!await toast.isVisible(),'manual dismiss');
    await page.locator('#openGraph').click();await page.waitForTimeout(2100);assert(await toast.isVisible());await page.waitForTimeout(2100);assert(!await toast.isVisible());
    await page.evaluate(()=>window.KitSettings.update({theme:'light'}));await page.locator('#openGraph').click();await page.waitForTimeout(220);await page.screenshot({path:path.join(evidence,'video-light.png')});await close.click();
    await page.evaluate(()=>window.KitEditorNotice.show('<long> '+('This is a long message with no unsafe HTML. '.repeat(20)),false));assert.equal(await msg.locator('long').count(),0);await page.waitForTimeout(220);await page.screenshot({path:path.join(evidence,'video-long.png')});await close.click();
    // The status observer also picks up notices from existing external writers.
    await page.locator('#status').evaluate(e=>e.textContent='Download started.');await toast.waitFor({state:'visible'});assert.match(await msg.innerText(),/Download started/);await close.click();
    // Native dialog messages must appear above the dialog backdrop.
    await page.locator('#proxySettings').click();await page.evaluate(()=>window.KitEditorNotice.show('Proxy settings test'));assert(await page.locator('#proxySettingsDialog .dp-editor-notice').isVisible());await page.waitForTimeout(220);await page.screenshot({path:path.join(evidence,'video-dialog.png')});await close.click();
   }else{await close.click();assert(!await toast.isVisible())}
   assert.deepEqual(errors,[]);console.log('PASS video',width,'layout, warning, dismiss, bounds');await page.close();
  }
  const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto(BASE+'/music-editor');await page.waitForFunction(()=>!!window.KitEditorNotice);
  const footer=page.locator('footer'),before=await footer.boundingBox();
  await page.evaluate(()=>window.KitEditorNotice.report(document.querySelector('#dawStatus'),'Select a clip first.',true));
  const toast=page.locator('.dp-editor-notice');assert(await toast.isVisible());assert.deepEqual(await footer.boundingBox(),before);await page.waitForTimeout(220);await page.screenshot({path:path.join(evidence,'music-warning.png')});
  await page.getByRole('button',{name:'Dismiss notification'}).click();assert(!await toast.isVisible());console.log('PASS music footer stable and dismissible');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
