/* Local-browser regression. Use DINNERPLATE_TEST_URL for a served build;
   QA_MEDIA_DIR directory must contain two arbitrary PNGs named qa-image.png
   (640×360) and qa-image-replacement.png (1280×720). No real projects are used. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1440,height:920}});
 const root=process.env.DINNERPLATE_TEST_URL||'http://127.0.0.1:8377',files=process.env.QA_MEDIA_DIR;
 assert(files,'Set QA_MEDIA_DIR');
 const media=filename=>path.join(files,filename),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const current=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const r=indexedDB.open('localcut-projects');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,q=db.transaction('session').objectStore('session').get('current');q.onsuccess=()=>{db.close();resolve(q.result.project)};q.onerror=()=>{db.close();reject(q.error)}};
 }));
 try{
  await page.goto(root+'/video-editor.html');await page.locator('#mediaInput').setInputFiles(media('qa-image.png'));
  await page.waitForSelector('#assetList [data-append]');await page.locator('#assetList [data-append]').click();await page.waitForTimeout(1500);
  const old=await current();assert.equal(old.clips.length,1);assert.equal(old.assets.length,1);
  // Simulate a missing local media blob in this temporary test profile.
  await page.evaluate(id=>new Promise((resolve,reject)=>{
   const request=indexedDB.open('localcut-projects');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,t=db.transaction('media','readwrite');t.objectStore('media').delete(id);t.oncomplete=()=>{db.close();resolve()};t.onerror=()=>{db.close();reject(t.error)}};
  }),old.assets[0].id);
  await page.reload();await page.waitForSelector('[data-relink-media]');
  const chooserPromise=page.waitForEvent('filechooser');await page.locator('[data-relink-media]').click();const chooser=await chooserPromise;
  await chooser.setFiles(media('qa-image-replacement.png'));await page.waitForFunction(()=>!document.querySelector('[data-relink-media]'));
  await page.waitForTimeout(1500);const next=await current();
  assert.notEqual(next.assets[0].id,old.assets[0].id);
  assert.equal(next.clips[0].start,old.clips[0].start);assert.equal(next.clips[0].duration,old.clips[0].duration);
  assert.equal(next.clips[0].crop.w,old.clips[0].crop.w*2);
  assert.equal(next.clips[0].crop.h,old.clips[0].crop.h*2);
  assert.equal(next.clips[0].w,old.clips[0].w);assert.equal(next.clips[0].h,old.clips[0].h);
  await page.locator('#undo').click();assert(await page.locator('[data-relink-media]').count());
  await page.locator('#redo').click();assert.equal(await page.locator('[data-relink-media]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS: missing-source relink creates independent id, preserves edit timing/framing, scales crop, undo/redo');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
