import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';

test('the optional first local fare starts stopped at the waiting passenger and records the opening',{timeout:180000},async()=>{
 const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4177','--strictPort'],{stdio:'ignore'});let browser;
 try{
  let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch('http://127.0.0.1:4177')).ok;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,100));}assert.ok(ready);
  browser=await chromium.launch({...(process.env.CEREA_BROWSER_EXECUTABLE?{executablePath:process.env.CEREA_BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:4177');
  await page.getByRole('button',{name:'Start',exact:true}).click();
  const pilot=page.getByRole('button',{name:'First local fare',exact:true});await pilot.waitFor();
  await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/first-fare-briefing-browser.png'});
  await pilot.click();await page.locator('#overlay').waitFor({state:'hidden'});await page.locator('#stream-status').waitFor({state:'hidden'});
  await page.waitForFunction(()=>/STOP/.test(document.querySelector('#stop-state').textContent));
  assert.match(await page.locator('#timer').innerText(),/^10:0/,'the pilot starts in daylight');
  assert.equal(await page.locator('#speed').innerText(),'00');
  assert.match(await page.locator('#hint').innerText(),/Giulia is waiting at this stop/);
  // Nothing is offered until the ordinary deliberate request.
  await page.keyboard.press('o');await page.locator('.fare-board').waitFor();
  assert.equal(await page.locator('[data-fare-offer]').count(),4);
  assert.match(await page.locator('[data-fare-offer]').first().innerText(),/Giulia[\s\S]*Cinema Principe/);
  await page.locator('[data-fare=accept]').click();await page.locator('#overlay').waitFor({state:'hidden'});
  assert.equal(await page.locator('#goal-caption').textContent(),'PICKUP');
  await page.keyboard.press('Enter');await page.waitForFunction(()=>/getting in/.test(document.querySelector('#hint').textContent));
  await page.screenshot({path:'test-results/first-fare-boarding-browser.png'});
  await page.keyboard.press('p');const record=page.locator('.opening-record');await record.waitFor();
  assert.match(await record.innerText(),/^Playtest record · First local fare · /);
  const log=await page.evaluate(()=>JSON.parse(localStorage.getItem('cerea-opening-log')));
  assert.equal(log.at(-1).mode,'first-fare');assert.equal(log.at(-1).district,'veronese');assert.equal(log.at(-1).ended,'in progress','pausing writes the running record');
  await page.getByRole('button',{name:'Save game',exact:true}).click();await page.locator('.save-status').filter({hasText:/Saved/}).waitFor();
  const save=await page.evaluate(()=>JSON.parse(localStorage.getItem('cerea-save-veronese')));
  assert.equal(save.mission.pilotStep,0);assert.equal(save.mission.currentFare.passenger,'Giulia');
  // Leaving for the main screen ends the session: the entry says so, at the time it ended (#145).
  const main=page.getByRole('button',{name:'Main screen',exact:true});await main.click();
  await page.getByRole('button',{name:'Confirm: leave game',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('cerea-opening-log')).at(-1).ended==='abandoned');
  const ended=await page.evaluate(()=>JSON.parse(localStorage.getItem('cerea-opening-log')));
  assert.equal(ended.length,log.length,'the same entry is rewritten');assert.ok(ended.at(-1).seconds>=log.at(-1).seconds);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();server.kill();}
});
