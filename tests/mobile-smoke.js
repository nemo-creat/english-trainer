'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium, devices } = require('playwright');
const base = 'http://127.0.0.1:8765/';
(async()=>{
  const server=spawn('python3',['-m','http.server','8765','--bind','127.0.0.1'],{stdio:'ignore'});
  let browser;
  try {
    for(let i=0;i<50;i++){
      try{if((await fetch(base)).ok)break;}catch{}
      if(i===49)throw Error('Local test server did not start');
      await new Promise(r=>setTimeout(r,200));
    }
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({...devices['Pixel 7'],locale:'ru-RU'});
    const page=await context.newPage();
    const exceptions=[];
    page.on('pageerror',e=>exceptions.push(e.message));
    await page.goto(base);
    await page.locator('[data-act="words"]').first().click();
    await page.getByText(/Семейства слов ·/).waitFor();
    await page.getByText(/Семейства слов ·/).click();
    await page.locator('[data-scope="family:get"]').click();
    assert.equal(await page.locator('[data-scope="family:get"]').getAttribute('aria-pressed'),'true');
    const start=page.locator('[data-act="word-learn"][data-mode="smart"]');
    assert.ok(await start.isEnabled());
    await start.click();
    await page.locator('[data-act="rate"][data-rating="good"]').waitFor();
    await page.locator('[data-act="rate"][data-rating="good"]').first().click();
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('et_progress_v1')||'{}'));
    assert.ok(Object.keys(saved.cards||{}).length>0,'Learning progress not stored');
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    await page.locator('[data-act="words"]').first().click();
    await page.getByText(/Семейства слов ·/).waitFor();
    const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('et_progress_v1')||'{}'));
    assert.deepEqual(persisted.cards,saved.cards,'Progress changed after offline reload');
    assert.deepEqual(exceptions,[]);
    console.log('Mobile Chromium: family selection, study, offline restart and progress passed');
  }finally{if(browser)await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
