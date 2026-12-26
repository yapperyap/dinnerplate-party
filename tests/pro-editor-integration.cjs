/* Run with DINNERPLATE_TEST_URL pointing to a localhost build of the verified
   release archive + site-overlay. CHROMIUM_PATH is optional. No network assets. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DINNERPLATE_TEST_URL||'http://127.0.0.1:8377';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 const context=await browser.newContext({viewport:{width:1440,height:920},acceptDownloads:true});
 const page=await context.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(base+'/music-editor.html');await page.locator('#dawName').fill('QA bridge source');await page.locator('#dawName').press('Tab');
  await page.getByRole('button',{name:'Beat pattern at beat 0'}).click();
  await page.getByRole('button',{name:'Snare, bar 1, step 5',exact:true}).click();
  await page.waitForTimeout(1800);
  await page.goto(base+'/video-editor.html');await page.waitForFunction(()=>Boolean(window.ProjectBridge));
  await page.locator('#importProject').click();await page.locator('#musicProjectBrowser').click();
  const source=page.locator('.project-bridge-grid article').filter({hasText:'QA bridge source'});
  await source.waitFor({timeout:10000});await source.getByRole('button',{name:'Import',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[data-music-refresh]'),{},{timeout:15000});
  await page.locator('.project-bridge-dialog[open] .close').click();
  const old=await page.locator('[data-music-refresh]').getAttribute('data-music-refresh');
  assert(old);await page.locator('#assetList [data-append]').first().click();
  await page.waitForTimeout(1200);
  const initialLabel=await page.locator('#tracks .clip.audio').getAttribute('aria-label');
  assert(initialLabel?.includes('QA bridge source'));
  const initialWidth=await page.locator('#tracks .clip.audio').getAttribute('style');
  await page.goto(base+'/music-editor.html');await page.locator('#dawTempo').fill('80');await page.locator('#dawTempo').press('Tab');await page.waitForTimeout(1800);
  await page.goto(base+'/video-editor.html');await page.waitForSelector('[data-music-refresh]');
  await page.locator('[data-music-refresh]').click();
  await page.waitForFunction(old=>document.querySelector('[data-music-refresh]')?.getAttribute('data-music-refresh')!==old,old,{timeout:15000});
  const next=await page.locator('[data-music-refresh]').getAttribute('data-music-refresh');
  assert(next&&next!==old,'refresh creates new asset id');
  assert.equal(await page.locator('#tracks .clip.audio').getAttribute('aria-label'),initialLabel);
  assert.equal(await page.locator('#tracks .clip.audio').getAttribute('style'),initialWidth);
  await page.locator('#undo').click();assert.equal(await page.locator('[data-music-refresh]').getAttribute('data-music-refresh'),old);
  console.log('PASS: local saved-song import, new asset on refresh, preserved timeline range, undo');
  await page.locator('#redo').click();
  await page.waitForTimeout(1000);
  await page.reload();await page.waitForSelector('[data-music-refresh]');
  assert.equal(await page.locator('[data-music-refresh]').getAttribute('data-music-refresh'),next);
  await page.evaluate(()=>window.KitSettings.open());
  const status=page.locator('[data-storage-health]');await status.waitFor({state:'attached'});
  assert((await status.textContent()).length>15);
  assert(await page.locator('[data-storage-persist]').count()===1);
  console.log('PASS: refreshed media link survives reload; storage-health controls exist');
  assert.deepEqual(errors,[],'no uncaught page errors');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
