import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';
// The existing gameplay regressions enter through the new Start step on every navigation.
// Opening-specific guards and autonomous play are exercised in opening.test.mjs.
const _electron={async launch(options){
 if(!options.args?.some(arg=>arg.startsWith('--district=')))options={...options,args:[...options.args,'--district=cerea']};
 const app=await electron.launch(options),original=app.firstWindow.bind(app);let attached;
 app.firstWindow=async()=>{
  const page=await original();
  if(attached!==page){
   attached=page;let preparing;
   const rules=()=>preparing??=(async()=>{
    await page.waitForFunction(()=>document.querySelector('#opening:not([hidden]) button')||document.querySelector('.briefing-main > button')||document.querySelector('.fatal h1')?.textContent.startsWith('Unable'),null,{timeout:180000});
    if(await page.locator('#opening:not([hidden]) button').count())await page.getByRole('button',{name:'Start',exact:true}).click({timeout:180000});
   })().catch(error=>{if(!page.isClosed())throw error;}).finally(()=>preparing=undefined);
   page.on('domcontentloaded',()=>void rules());await rules();
  }
  return page;
 };
 return app;
}};
async function seedDispatch(page,seed=75){await page.addInitScript(seed=>{Math.random=()=>seed/4294967296;},seed);await page.reload();}
const frames=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const settled=page=>page.waitForFunction(()=>/STOP/.test(document.querySelector('#stop-state').textContent));
/** Wait for driving input to resume after a menu closes, then request the stopped fare list. */
async function requestFares(page,key='o'){
 await settled(page);
 await frames(page);
 await page.keyboard.press(key);
 await page.locator('.fare-board').waitFor();
 await frames(page);
}
async function takeFare(page,index=0){await requestFares(page);await page.locator('[data-fare-offer]').nth(index).click();await page.locator('[data-fare=accept]').click();await page.locator('#overlay').waitFor({state:'hidden'});}
const listed=page=>page.locator('[data-fare-offer]').allInnerTexts();
/** Supported window sizes, from the desktop minimum to full HD. */
const windowSizes=[[960,640],[1280,900],[1440,900],[1920,1080]];
/** Visible HUD text that leaves the window or is cut off inside its own box. The compass strip scrolls by design;
 * screen-reader-only text (a 1 px clipped box, such as the picture-mode announcement) is hidden by design. */
const clippedText=page=>page.evaluate(()=>{
  const bad=[];
  for(const el of document.querySelectorAll('#hud *')){
    if(el.closest('[hidden],svg,.compass-window'))continue;
    if(![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
    const style=getComputedStyle(el),r=el.getBoundingClientRect();
    if(style.display==='none'||style.visibility==='hidden'||!r.width||!r.height)continue;
    if(r.width<=1&&r.height<=1&&style.overflow==='hidden')continue;
    const name=`${el.tagName.toLowerCase()}${el.id?'#'+el.id:''}${el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\s+/).join('.'):''} “${el.textContent.trim().slice(0,40)}”`;
    if(r.left<-1||r.right>innerWidth+1)bad.push(`${name} leaves the window`);
    if(style.overflowX!=='visible'&&el.scrollWidth>el.clientWidth+1)bad.push(`${name} is clipped`);
  }
  return bad;
});
/** Gameplay screens omit bindings; opening rules, world-choice guidance and the stopped prompt's small key caps (#150) are deliberate exceptions. */
const mappingText=/\b[ABXY] \/ (Cross|Circle|Square|Triangle|Enter)\b|\b(LB|RB|RT|LT|R3|L3)\b|D-pad|(Left|Right) stick|\bEsc(ape)? \/|\/ START|ENTER TO|\bpress [A-Z0-9]\b(?! key)/i;
async function assertNoMappingText(page,where){
  for(const selector of ['#overlay','#prompt','#hint','#objective-title','.dashboard']){
    // Only the stopped prompt may carry .key-hint caps; on any other screen a cap still fails.
    const text=await page.locator(selector).first().evaluate((element,exempt)=>{if(element.offsetParent===null&&getComputedStyle(element).position!=='fixed')return '';const copy=element.cloneNode(true);copy.querySelectorAll(exempt).forEach(node=>node.remove());return copy.textContent;},selector==='#prompt'?'.opening-instructions,.world-choice,.key-hint':'.opening-instructions,.world-choice');
    assert.doesNotMatch(text,mappingText,`${where}: ${selector} names no bindings`);
  }
}
async function controlsPanelBinding(page,action,device){
  await page.getByRole('button',{name:'Change controls',exact:true}).click();
  const text=await page.locator(`[data-control=${action}][data-device=${device}]`).innerText();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  return text;
}
/** Resize through every supported window size, asserting no clipped text, with screenshots at both ends. */
async function checkTextFit(app,page,label){
  for(const [width,height] of windowSizes){
    await app.evaluate(({BrowserWindow},{width,height})=>BrowserWindow.getAllWindows()[0].setContentSize(width,height),{width,height});
    await page.waitForFunction(({width,height})=>innerWidth===width&&innerHeight===height,{width,height});await frames(page);
    assert.deepEqual(await clippedText(page),[],`${label} text fits at ${width}x${height}`);
    if(width===960||width===1920)await page.screenshot({path:`test-results/text-fit-${label}-${width}x${height}.png`});
  }
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));
}

/** Received directions stay readable on the atlas map page at common window sizes; the key is dropped only below 1050 px wide. */
async function checkAtlasInformation(app,page,text){
  for(const [width,height] of [[1440,900],[1366,720],[960,640]]){
    await app.evaluate(({BrowserWindow},{width,height})=>BrowserWindow.getAllWindows()[0].setContentSize(width,height),{width,height});
    await page.waitForFunction(({width,height})=>innerWidth===width&&innerHeight===height,{width,height});await frames(page);
    const information=page.locator('.atlas-information-sidebar');
    assert.equal(await information.isVisible(),true,`Received directions stay on the map page at ${width}x${height}`);
    assert.match(await information.innerText(),text);
    const box=await information.boundingBox();assert.ok(box&&box.width>100&&box.y>=0&&box.y+box.height<=height,`Directions are inside the window at ${width}x${height}`);
    assert.equal(await page.locator('.atlas-margin h3').filter({hasText:'Key'}).isVisible(),width>1050,`The key is shown only where it fits at ${width}x${height}`);
  }
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));
}

test('startup during held scenery loading withholds prices until the complete collection quote is ready', {timeout:90000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-startup-quote-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=cerea-outskirts',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 let release;const gate=new Promise(resolve=>release=resolve);let blocked=true;
 try{
  const page=await app.firstWindow();await page.getByRole('button',{name:'Begin game'}).waitFor();
  await page.route('**/tiles/*.json',async route=>{if(blocked)await gate;await route.continue();});
  await seedDispatch(page,683129967);await page.getByRole('button',{name:'Begin game'}).click();await page.locator('#stream-status').waitFor();
  assert.doesNotMatch(await page.locator('#hint').innerText(),/Guaranteed|€/);assert.match(await page.locator('#hint').innerText(),/Free driving/);
  assert.doesNotMatch(await page.locator('#objective-description').innerText(),/Guaranteed|€/);
  await page.keyboard.press('o');await frames(page);assert.equal(await page.locator('.fare-board').isVisible(),false,'No list while scenery loads');
  const clock=await page.locator('#timer').innerText();await page.waitForTimeout(900);assert.equal(await page.locator('#timer').innerText(),clock);
  blocked=false;release();await page.locator('#stream-status').waitFor({state:'hidden'});await page.waitForTimeout(1500);
  assert.equal(await page.locator('.fare-board').isVisible(),false,'Free driving never opens fares by itself');
  await requestFares(page);
  const quote=await page.locator('[data-fare-offer]').first().innerText();assert.match(quote,/Guaranteed €72.22/);assert.match(quote,/collection/);
  assert.doesNotMatch(await page.locator('#hint').innerText(),/Guaranteed/,'The radio never repeats a price');
 }finally{blocked=false;release();await app.close();await rm(profile,{recursive:true,force:true});}
});

test('review regressions: focused settings resume by keyboard and only advertised controls decline offers', {timeout:90000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-review-regressions-'));
 const app=await _electron.launch({args:[path.resolve('.'),`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();await seedDispatch(page);
  await page.getByRole('button',{name:'Begin game'}).click();await requestFares(page);
  const offers=await listed(page);assert.equal(offers.length,4);
  await page.evaluate(()=>{window.reviewPad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.reviewPad],configurable:true});});
  const button=async(index,value)=>{await page.evaluate(({index,value})=>window.reviewPad.buttons[index].value=value,{index,value});await frames(page);};
  await button(2,1);await button(2,0);assert.deepEqual(await listed(page),offers,'Handbrake cannot discard the list');
  await page.keyboard.press('Delete');await frames(page);assert.deepEqual(await listed(page),offers,'Atlas erase cannot discard the list');
  await page.keyboard.press('Backspace');await page.locator('#overlay').waitFor({state:'hidden'});
  assert.match(await page.locator('#hint').innerText(),/nothing accepted/);assert.match(await page.locator('#taxi-status').innerText(),/€0.00 earned · 0 fares/);
  await page.waitForTimeout(600);assert.equal(await page.locator('.fare-board').isVisible(),false,'A closed list does not reopen');
  await requestFares(page);assert.deepEqual(await listed(page),offers,'Reopening shows the same fares and quotes');
  await button(1,1);await button(1,0);await page.locator('#overlay').waitFor({state:'hidden'});assert.equal(await page.locator('#gear').innerText(),'D','B closes the list without shifting');
  await button(13,1);await page.locator('.fare-board').waitFor();assert.deepEqual(await listed(page),offers,'D-pad down shows the list');
  await button(0,1);await button(0,0);assert.equal(await page.locator('.fare-board').isVisible(),true,'A held from the request cannot accept');
  await button(13,0);await button(13,1);await button(13,0);
  await page.waitForFunction(()=>document.querySelector('[data-fare-offer][aria-pressed="true"]')?.dataset.fareOffer==='1');
  await button(3,1);await button(3,0);await page.waitForFunction(before=>document.querySelector('[data-fare-offer]').innerText!==before,offers[0]);
  const replaced=await listed(page);assert.notDeepEqual(replaced,offers,'Y explicitly asks for a new list');
  await button(13,1);await button(13,0);await button(0,1);await button(0,0);await page.locator('#overlay').waitFor({state:'hidden'});
  assert.equal(await page.locator('#objective-title').innerText(),replaced[1].split('\n').find(line=>line.startsWith('From ')).slice(5).split(', ')[0].replace(/\s*\([^)]+\)$/,''));
  await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  // Mouse save must return focus to the game rather than retaining an action trap.
  await page.getByRole('button',{name:'Save shift',exact:true}).click();await page.locator('.save-status').filter({hasText:/Saved/}).waitFor();
  await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});
  for(const name of ['Save shift','Continue saved shift','Change controls'])for(const key of ['Enter','Escape','p']){
   await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
   await page.getByRole('button',{name,exact:true}).focus();
   const saved=await page.evaluate(()=>localStorage.getItem('cerea-save-cerea'));
   await page.keyboard.press(key);await page.locator('#overlay').waitFor({state:'hidden'});
   assert.equal(await page.evaluate(()=>localStorage.getItem('cerea-save-cerea')),saved,`${key} resumes from ${name} without running that action`);
   assert.equal(await page.getByRole('dialog',{name:'Change controls'}).isVisible(),false);
  }
  // Space retains an accessible keyboard path to the action buttons.
  await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  const previousSave=await page.evaluate(()=>localStorage.getItem('cerea-save-cerea'));
  await page.getByRole('button',{name:'Save shift',exact:true}).focus();await page.keyboard.press('Space');
  await page.waitForFunction(before=>localStorage.getItem('cerea-save-cerea')!==before,previousSave);
  assert.equal(await page.getByRole('button',{name:'Back to the road'}).isVisible(),true);
  await page.getByRole('button',{name:'Change controls',exact:true}).focus();await page.keyboard.press('Space');await page.getByRole('dialog',{name:'Change controls'}).waitFor();
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Back to the road'}).waitFor();await page.keyboard.press('Enter');await page.locator('#overlay').waitFor({state:'hidden'});
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

// Two launches plus controls, boarding and atlas checks exceed two minutes on
// this software renderer; the isolated run passed all assertions in 141 seconds.
test('fare choices, remapping and saved passenger/atlas state survive a complete desktop relaunch', {timeout:180000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-save-controls-'));
 const launch=()=>_electron.launch({args:[path.resolve('.'),`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 let app=await launch();const errors=[];
 try{
  let page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));await seedDispatch(page);
  await page.getByRole('button',{name:'Change controls',exact:true}).click();
  const gearKey=page.locator('[data-control=shiftGear][data-device=key]');
  await gearKey.click();await page.keyboard.press('w');
  await page.getByRole('status').filter({hasText:/assigned to Accelerate/}).waitFor();
  await page.keyboard.press('g');await page.locator('[data-control=shiftGear][data-device=key]').filter({hasText:'G'}).waitFor();
  await page.evaluate(()=>{window.savePad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.savePad],configurable:true});});
  const padButton=async(index,value)=>{await page.evaluate(({index,value})=>window.savePad.buttons[index].value=value,{index,value});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  await page.locator('[data-control=shiftGear][data-device=pad]').click();await padButton(10,1);await padButton(10,0);
  await page.locator('[data-control=shiftGear][data-device=pad]').filter({hasText:'L3'}).waitFor();
  const faresKey=page.locator('[data-control=requestFares][data-device=key]');
  await faresKey.click();await page.keyboard.press('f');await page.getByRole('status').filter({hasText:/assigned to Information/}).waitFor();
  await page.keyboard.press('h');await page.locator('[data-control=requestFares][data-device=key]').filter({hasText:'H'}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await assertNoMappingText(page,'briefing');
  await page.getByRole('button',{name:'Change controls',exact:true}).click();
  const fixed=await page.locator('.fixed-controls').innerText();
  for(const row of [/Turn pages\s+LB \/ RB\s+Q \/ E/,/Close atlas\s+B \/ Circle · Y \/ Triangle\s+T \/ Esc/,/Accept selected\s+A \/ Cross\s+Enter/,/Change district\s+LB \/ RB\s+Q \/ E/,/Pause\s+Start\s+Esc \/ P/])assert.match(fixed,row,'Change controls lists the fixed controls the screens no longer show');
  await page.getByRole('button',{name:'Back',exact:true}).click();
  assert.equal(await controlsPanelBinding(page,'requestFares','key'),'H');assert.equal(await controlsPanelBinding(page,'requestFares','pad'),'D-pad down');
  await page.getByRole('button',{name:'Begin game'}).click();
  await settled(page);await page.keyboard.press('o');await frames(page);assert.equal(await page.locator('.fare-board').isVisible(),false,'The replaced default key does nothing');
  assert.match(await page.locator('#prompt').innerText(),/Request fares/);await assertNoMappingText(page,'stopped driving prompt');
  // Hints follow the last-used device and the remapped bindings (#150); R3 only re-centres the view.
  const hints=()=>page.locator('#prompt .key-hint').allInnerTexts();
  assert.deepEqual(await hints(),['H','F','T','G'],'keyboard caps from the remapped keys');
  await padButton(11,1);await padButton(11,0);
  assert.deepEqual(await hints(),['D↓','View','Y','L3'],'a controller press switches to button glyphs');
  assert.equal(await page.locator('#prompt .key-hint.pad').count(),4);
  await page.keyboard.press('c');await frames(page);
  assert.deepEqual(await hints(),['H','F','T','G'],'a key press switches back');
  // The longest stopped prompt (passenger, fare list, five caps, unsafe place) stays on one line at 1280 × 720.
  // The longest shipped passenger name has 16 characters; 20 leaves some margin.
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1280,720));
  await page.waitForFunction(()=>innerWidth===1280&&innerHeight===720);
  const lines=await page.locator('#prompt').evaluate(prompt=>{
   const cap=prompt.querySelector('.key-hint').outerHTML,copy=prompt.cloneNode(false);copy.removeAttribute('id');copy.hidden=false;
   copy.innerHTML=`${cap}Collect Benedetta Castellani · ${cap}Show fare list · ${cap}Ask for information · ${cap}Atlas · ${cap}Select reverse <span>· unsafe stopping place</span>`;
   prompt.after(copy);const height=copy.getBoundingClientRect().height;copy.innerHTML=cap+'Atlas';const line=copy.getBoundingClientRect().height;copy.remove();return height/line;
  });
  assert.ok(lines<1.5,`the longest stopped prompt takes ${lines.toFixed(2)} lines at 1280 × 720`);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));
  await page.waitForFunction(()=>innerWidth===1440&&innerHeight===900);
  await requestFares(page,'h');const offerClock=await page.locator('#timer').innerText();
  await assertNoMappingText(page,'fare list');
  const original=await listed(page);await page.waitForTimeout(900);assert.equal(await page.locator('#timer').innerText(),offerClock);
  await padButton(1,1);await padButton(1,0);await page.locator('#overlay').waitFor({state:'hidden'});
  assert.equal(await page.locator('#gear').innerText(),'D','B closes the list without changing the gear or earning');assert.match(await page.locator('#taxi-status').innerText(),/€0.00 earned/);
  await requestFares(page,'h');
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Save shift',exact:true}).click();
  await page.locator('.save-status').filter({hasText:/Saved/}).waitFor();
  const pending=await page.evaluate(()=>JSON.parse(localStorage.getItem('cerea-save-cerea')));
  assert.equal(pending.version,2);assert.equal(pending.mission.currentFare,null);assert.equal(pending.mission.fareBoard.length,4);
  // Return to the known Municipio fixture through the actual stored snapshot, keeping validation active.
  await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('cerea-save-cerea'));Object.assign(s.mission.fareBoard[0],{passenger:'Elena',pickupId:'municipio',destinationId:'post',quoted:true,approachDistance:0});localStorage.setItem('cerea-save-cerea',JSON.stringify(s));});
  await page.getByRole('button',{name:'Continue saved shift',exact:true}).click();await page.getByRole('button',{name:'Back to the road'}).click();
  await requestFares(page,'h');const restored=await listed(page);assert.match(restored[0],/Elena/);assert.deepEqual(restored.slice(1),original.slice(1),'Loading keeps the saved list rather than rerolling it');
  await page.locator('[data-fare=accept]').click();await page.locator('#overlay').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('#objective-stage').textContent.includes('PASSENGER BOARDING'));
  // Save while Elena walks over: loading resumes the same walk and seats her once.
  await page.keyboard.press('p');await page.getByRole('button',{name:'Save shift',exact:true}).click();await page.locator('.save-status').filter({hasText:/Saved/}).waitFor();
  const walking=await page.evaluate(()=>JSON.parse(localStorage.getItem('cerea-save-cerea')).mission);assert.ok(walking.boarding>0&&walking.boarding<5.5);assert.equal(walking.taxiStage,'dropoff');
  await page.getByRole('button',{name:'Continue saved shift',exact:true}).click();await page.locator('.save-status').filter({hasText:/Loaded/}).waitFor();
  assert.match(await page.locator('#objective-stage').innerText(),/PASSENGER BOARDING/);await page.getByRole('button',{name:'Back to the road'}).click();
  await page.waitForFunction(()=>document.querySelector('#objective-stage').textContent.includes('PASSENGER ABOARD'));assert.match(await page.locator('#hint').innerText(),/Elena boarded/);
  await padButton(10,1);await padButton(10,0);await page.waitForFunction(()=>document.querySelector('#gear').textContent==='R');
  await padButton(1,1);await padButton(1,0);assert.equal(await page.locator('#gear').innerText(),'R','B is free after selecting L3');
  await page.evaluate(()=>window.savePad.axes[2]=1);await page.waitForTimeout(750);
  await page.screenshot({path:'test-results/passenger-beside-driver.png'});await page.evaluate(()=>window.savePad.axes[2]=0);
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
  await page.keyboard.down('d');await page.waitForTimeout(250);await page.keyboard.up('d');await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#atlas-marker-status').textContent.includes('Your estimated position'));
  await page.locator('[data-atlas-page="index"]').click();
  assert.match(await page.locator('.atlas-destination').innerText(),/CURRENT DESTINATION[\s\S]*Take Elena to[\s\S]*[A-D][1-4]/,'The index names the fare\'s destination with its grid reference (#87)');
  assert.equal(await page.locator('.atlas-destination-row').count(),2,'Its place and stopping bay are marked in the list');
  await page.locator('[data-atlas-page="map"]').click();assert.equal(await page.locator('.atlas-destination, .atlas-destination-row').count(),0,'Nothing marks the destination on the map');
  const pin=await page.locator('.atlas-pin').getAttribute('transform');await padButton(1,1);await padButton(1,0);await page.locator('#overlay').waitFor({state:'hidden'});
  assert.equal(await page.locator('#gear').innerText(),'R','Atlas B never shifts the remapped gear');
  await page.keyboard.press('p');await page.getByRole('button',{name:'Save shift',exact:true}).click();
  const saved=await page.evaluate(()=>localStorage.getItem('cerea-save-cerea'));
  await app.close();app=await launch();page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Continue saved shift',exact:true}).click();await page.getByRole('button',{name:'Back to the road'}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('cerea-save-cerea')),saved);
  assert.equal(await page.locator('#gear').innerText(),'R');assert.match(await page.locator('#objective-stage').innerText(),/PASSENGER ABOARD/);
  const loadedClock=await page.locator('#timer').innerText();await page.waitForTimeout(700);assert.equal(await page.locator('#timer').innerText(),loadedClock);
  await assertNoMappingText(page,'pause');assert.equal(await controlsPanelBinding(page,'shiftGear','pad'),'L3','The remapped button survives a relaunch');
  await page.getByRole('button',{name:'Back to the road'}).click();await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
  assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),pin);assert.match(await page.locator('#atlas-marker-status').innerText(),/Your estimated position/);
  await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});await page.keyboard.press('p');
  await page.getByRole('button',{name:'Back to the road'}).waitFor();
  await page.evaluate(()=>localStorage.setItem('cerea-save-cerea','{damaged'));await page.getByRole('button',{name:'Continue saved shift',exact:true}).click();
  await page.locator('.save-status').filter({hasText:/Could not load/}).waitFor();assert.match(await page.locator('#objective-stage').innerText(),/PASSENGER ABOARD/);
  assert.deepEqual(errors,[]);
 }catch(error){const page=await app.firstWindow();await page.screenshot({path:'test-results/save-controls-failure.png'});console.log(await page.locator('body').innerText());throw error;}finally{await app.close();await rm(profile,{recursive:true,force:true});}
});


// On headless Linux use Xvfb with a window manager for the fullscreen check.
test('desktop runs offline and supports a controller-only drive, disconnect and resume', { timeout: 120000 }, async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'cerea-desktop-test-'));
  const errors = [];
  const electronApp = await _electron.launch({
    ...(process.env.CEREA_DESKTOP_EXECUTABLE ? { executablePath: process.env.CEREA_DESKTOP_EXECUTABLE } : {}),
    args: [
      ...(process.env.CEREA_DESKTOP_EXECUTABLE ? [] : [path.resolve('.')]),
      `--user-data-dir=${profile}`,
      // Software graphics and no sandbox are test-only flags for headless Linux.
      ...(process.platform === 'linux' ? ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : []),
    ],
  });
  try {
    const page = await electronApp.firstWindow();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.getByRole('button', { name: 'Begin game' }).waitFor();
    await page.goto('cerea://game/#district=harbor');await page.reload();
    await page.getByRole('button', { name: 'Begin game' }).waitFor();
    assert.equal(page.url(), 'cerea://game/#district=harbor');
    assert.equal(await page.evaluate(() => window.isSecureContext), true);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await page.evaluate(() => typeof navigator.getGamepads), 'function');
    assert.equal(await page.locator('#viewport').count(), 1);
    const preferences = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
    assert.equal(preferences.sandbox, true);
    assert.equal(preferences.contextIsolation, true);
    assert.equal(preferences.nodeIntegration, false);
    // Inject standard-mapped input at the OS/browser boundary, not into the game.
    await page.evaluate(() => {
      window.testController = { connected: true, mapping: 'standard', axes: [0,0,0,0], buttons: Array.from({length:17}, () => ({ value:0, pressed:false, touched:false })) };
      Object.defineProperty(navigator, 'getGamepads', { value: () => window.testController.connected ? [window.testController] : [] });
    });
    await page.waitForFunction(() => document.querySelector('#controller-status')?.textContent.includes('Controller connected'));
    const button = async (index, value) => {
      await page.evaluate(({index,value}) => { window.testController.buttons[index].value = value; }, {index,value});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    await button(9,1); // Start button can begin the drive without a keyboard.
    await button(9,0);
    await page.waitForFunction(() => document.querySelector('#overlay').hidden);
    // No click or key yet: the desktop shell still lets the engine sound start.
    await page.waitForFunction(() => /^SOUND 75% · RADIO OFF$/.test(document.querySelector('#sound-state').textContent));
    await page.waitForFunction(() => document.querySelector('#stop-state').textContent === 'P · LEGAL STOP');
    assert.equal(await page.locator('#gear').innerText(),'D');
    await button(1,1);
    await page.waitForFunction(()=>document.querySelector('#gear').textContent==='R');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#gear').innerText(),'R','Holding the gear button must not toggle repeatedly');
    await button(1,0);
    await button(7,.6);
    await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>3);
    await button(1,1); await button(1,0);
    assert.equal(await page.locator('#gear').innerText(),'R','Moving shifts are rejected');
    await button(7,0);await button(6,1);
    await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)===0);
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#gear').innerText(),'R');
    assert.equal(Number(await page.locator('#speed').innerText()),0,'Holding LT never drives in the opposite direction');
    await button(6,0);
    await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
    await button(1,1);await button(1,0);
    await page.waitForFunction(()=>document.querySelector('#gear').textContent==='D');
    const initialHint=await page.locator('#hint').innerText();
    await button(0,1); await button(0,0);
    assert.equal(await page.locator('#hint').innerText(),initialHint,'A no longer asks for information while driving');
    await button(8,1);
    await button(8,0);
    await page.waitForFunction(() => document.querySelector('#hint').textContent.includes('Harbor Road'));
    // A held atlas button must open once; driving inputs cannot move the car while reading.
    await button(3,1);
    await page.getByRole('dialog', {name:'Harbor District'}).waitFor();
    const atlasTimer = await page.locator('#timer').innerText();
    const atlasHeading = await page.locator('#heading').innerText();
    const map = await page.locator('.atlas-map').innerHTML();
    assert.match(map, /HARBOR ROAD/);
    assert.match(map, /BLUE HOTEL/);
    assert.equal(await page.locator('.atlas-parking').count(), 4);
    assert.match(await page.locator('#atlas-marker-status').innerText(), /Last information received: Harbor lay-by/);
    await button(7,1);
    await page.evaluate(() => { window.testController.axes[0] = 1; });
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('.atlas-book').count(), 1);
    assert.equal(await page.locator('#timer').innerText(), atlasTimer);
    assert.equal(await page.locator('#heading').innerText(), atlasHeading);
    assert.equal(Number(await page.locator('#speed').innerText()), 0);
    await button(7,0);
    await button(3,0);
    await page.evaluate(() => { window.testController.axes[0] = 0; });
    await page.getByRole('button',{name:'Overview',exact:true}).click();
    const beforeCursor = await page.locator('.atlas-cursor').getAttribute('transform');
    await button(15,1);
    await page.waitForFunction((before) => document.querySelector('.atlas-cursor').getAttribute('transform') !== before, beforeCursor);
    await button(15,0);
    await button(0,1); await button(0,0);
    assert.equal(await page.locator('.atlas-pin').isVisible(), true);
    assert.equal(await page.locator('.atlas-book').isVisible(), true, 'A places a marker without closing the atlas');
    const manualPin = await page.locator('.atlas-pin').getAttribute('transform');
    await button(5,1); await button(5,0);
    await page.getByRole('heading', {name:'Places and parking'}).waitFor();
    assert.equal(await page.getByRole('row', {name:/Blue Hotel Current destination East Quay Waterfront D2/}).count(), 1, 'The journey target is marked in the index (#87)');
    await button(4,1); await button(4,0);
    await page.locator('.atlas-map').waitFor();
    assert.equal(await page.locator('.atlas-pin').getAttribute('transform'), manualPin);
    await button(2,1); await button(2,0);
    assert.equal(await page.locator('.atlas-pin').isVisible(), false);
    const hotelPoint = await page.locator('.atlas-map').evaluate((map) => {
      const point = new DOMPoint(93,-44).matrixTransform(map.getScreenCTM());
      return {x:point.x, y:point.y};
    });
    await page.mouse.click(hotelPoint.x, hotelPoint.y);
    await page.waitForFunction(() => document.querySelector('#atlas-marker-status').textContent.includes('D2'));
    const clickedPin = await page.locator('.atlas-pin').getAttribute('transform');
    await mkdir('test-results', {recursive:true});
    await page.screenshot({path:'test-results/desktop-atlas.png'});
    await button(1,1); await button(1,0);
    await page.waitForFunction(() => document.querySelector('#overlay').hidden);
    assert.equal(await page.locator('#gear').innerText(),'D','Closing the atlas with B must not shift gear');
    await button(7,0.7);
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 8);
    await button(3,1); await button(3,0);
    assert.equal(await page.locator('.atlas-book').isVisible(), false, 'Atlas is unavailable while moving');
    assert.match(await page.locator('#hint').innerText(), /complete stop before opening the atlas/);
    await button(8,1); await button(8,0);
    assert.match(await page.locator('#hint').innerText(), /complete stop first/);
    await page.evaluate(() => { window.testController.axes[0] = -0.6; });
    await page.waitForFunction(() => !document.querySelector('#heading').textContent.includes('090°'));
    await button(7,0);
    await button(2,1);
    await page.waitForFunction(() => Number(document.querySelector('#speed').textContent) === 0);
    await button(2,0);
    // Keyboard and mouse page controls share the same atlas, without resuming on Escape.
    await page.waitForFunction(() => document.querySelector('#stop-state').textContent.includes('STOP'));
    await page.keyboard.press('t');
    await page.locator('.atlas-map').waitFor();
    await page.keyboard.press('e');
    await page.getByRole('heading', {name:'Places and parking'}).waitFor();
    await page.getByRole('button', {name:'01 · District map'}).click();
    await page.locator('.atlas-map').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden);
    // A hand-placed marker stays where it was left after driving and reopening.
    await page.keyboard.press('t');
    await page.locator('.atlas-map').waitFor();
    assert.equal(await page.locator('.atlas-pin').getAttribute('transform'), clickedPin, 'Parking and rejected moving requests leave the estimate unchanged');
    assert.match(await page.locator('#atlas-marker-status').innerText(), /Your estimated position/);
    const readingTimer=await page.locator('#timer').innerText();
    await button(8,1); await button(8,0);
    await page.locator('.atlas-information:not([hidden])').waitFor();
    assert.equal(await page.locator('.atlas-map').isVisible(),true,'Controller information request keeps the map open');
    assert.notEqual(await page.locator('.atlas-pin').getAttribute('transform'), clickedPin, 'Information replaces the estimate');
    assert.match(await page.locator('#atlas-marker-status').innerText(), /Last information received/);
    await page.waitForTimeout(1100);
    assert.equal(await page.locator('#timer').innerText(),readingTimer);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(150);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.atlas-book').isVisible(), true);
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => document.querySelector('.atlas-pin').style.display === 'none');
    await button(12,1);
    await button(12,0);
    assert.equal(await page.locator('.atlas-book').count(), 1);
    await page.evaluate(() => { window.testController.connected = false; });
    await page.getByRole('button', { name: 'Back to the road' }).waitFor();
    assert.match(await page.locator('#hint').innerText(), /Controller disconnected/);
    const timer = await page.locator('#timer').innerText();
    await page.waitForTimeout(1100);
    assert.equal(await page.locator('#timer').innerText(), timer);
    await page.evaluate(() => { window.testController.connected = true; });
    await page.waitForFunction(() => document.querySelector('#controller-status')?.textContent.includes('Controller connected'));
    assert.equal(await page.locator('#overlay').isVisible(), true);
    await button(0,1);
    await button(0,0);
    await page.waitForFunction(() => document.querySelector('#overlay').hidden);
    await button(12,1); await button(12,0);
    await page.waitForFunction(() => document.querySelector('#hint-label').textContent === 'MISSION REMINDER');
    await button(9,1);
    await button(9,0);
    await page.getByRole('button', { name: 'Back to the road' }).waitFor();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden);
    // Browser CDP key injection bypasses Electron's native shortcut event.
    await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.focus();
      const fullscreen = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Fullscreen did not activate')), 5000);
        win.once('enter-full-screen', () => { clearTimeout(timer); resolve(); });
      });
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F11' });
      await fullscreen;
    });
    assert.equal(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()), true);
    await mkdir('test-results', {recursive:true});
    await page.screenshot({ path: 'test-results/desktop-driving.png' });
    assert.deepEqual(errors, []);
  } finally {
    await electronApp.close();
    await rm(profile, {recursive:true, force:true});
  }
});

test('Cerea Centro runs offline with its real-place atlas, controller drive and information marker', {timeout:240000}, async()=>{
  const profile=await mkdtemp(path.join(tmpdir(),'cerea-centro-test-'));
  const errors=[];
  const electronApp=await _electron.launch({args:[path.resolve('.'),`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
  try {
    const page=await electronApp.firstWindow();
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
    await seedDispatch(page);
    await page.locator('#hud[data-district=cerea]').waitFor();
    await page.getByRole('heading',{name:/Taxi shift/}).waitFor();
    await mkdir('test-results',{recursive:true});
    await page.screenshot({path:'test-results/cerea-briefing.png'});
    assert.equal(await page.locator('[data-key=resolution]').inputValue(),'retro-fine');
    await page.getByRole('button',{name:'Begin game'}).click();
    await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
    assert.equal(await page.locator('#location').count(),0,'The dashboard must not reveal the current street without asking');
    assert.equal(await page.locator('.car-badge').count(),0,'No decorative badge in the HUD');
    assert.match(await page.locator('#objective-stage').innerText(),/FREE DRIVING/);assert.equal(await page.locator('.fare-board').count(),0);
    await page.keyboard.press('Enter');await page.waitForFunction(()=>/No passenger booked\. Stop and request fares/.test(document.querySelector('#hint').textContent));
    assert.match(await page.locator('#prompt').innerText(),/Request fares/);await assertNoMappingText(page,'Cerea stopped prompt');
    await requestFares(page);
    await page.screenshot({path:'test-results/cerea-fare-board.png'});
    await page.locator('[data-fare-offer]').first().click();await page.locator('[data-fare=accept]').click();await page.locator('#overlay').waitFor({state:'hidden'});
    assert.equal(await page.locator('#objective-title').innerText(),'Municipio di Cerea');
    assert.match(await page.locator('#taxi-status').innerText(),/€0.00 earned/);
    assert.match(await page.locator('#timer').innerText(),/^07:/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#objective-title').textContent.includes('Ufficio Postale'));
    assert.match(await page.locator('#hint').innerText(),/Elena is getting in/);
    await page.waitForTimeout(900);
    await page.evaluate(()=>{window.arrivalPad={connected:true,mapping:'standard',axes:[0,0,1,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.arrivalPad],configurable:true});});
    await page.waitForTimeout(750);await page.screenshot({path:'test-results/passenger-arriving.png'});
    await page.evaluate(()=>{window.arrivalPad.axes[2]=0;});
    await page.waitForFunction(()=>document.querySelector('#hint').textContent.includes('Elena boarded'));
    assert.match(await page.locator('#taxi-status').innerText(),/speed bonus/);
    const beforeLook=await page.locator('#viewport').screenshot({style:'#hud { visibility:hidden !important; }'});
    const carHeading=await page.locator('#heading').innerText();
    await page.evaluate(()=>{
      window.lookPad={connected:true,mapping:'standard',axes:[0,0,1,0],buttons:Array.from({length:17},()=>({value:0}))};
      Object.defineProperty(navigator,'getGamepads',{value:()=>[window.lookPad],configurable:true});
    });
    await page.waitForTimeout(600);
    await page.evaluate(()=>{window.lookPad.axes[2]=0;});
    assert.notDeepEqual(await page.locator('#viewport').screenshot({style:'#hud { visibility:hidden !important; }'}),beforeLook,'Right-stick input rotates the rendered view');
    assert.equal(await page.locator('#heading').innerText(),carHeading,'Looking does not steer the car');
    await page.keyboard.press('c');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.locator('#viewport').click({position:{x:500,y:250}});
    await page.waitForFunction(()=>document.pointerLockElement?.id==='viewport');
    const beforeMouse=await page.locator('#viewport').screenshot({style:'#hud { visibility:hidden !important; }'});
    await page.mouse.move(950,400);
    await page.waitForTimeout(200);
    assert.notDeepEqual(await page.locator('#viewport').screenshot({style:'#hud { visibility:hidden !important; }'}),beforeMouse,'Captured mouse movement rotates the rendered view');
    assert.equal(await page.locator('#heading').innerText(),carHeading);

    await page.keyboard.press('t');
    await page.getByRole('dialog',{name:'Cerea Centro'}).waitFor();
    assert.equal(await page.evaluate(()=>document.pointerLockElement===null),true,'Opening the atlas releases mouse capture without pausing out of the atlas');
    assert.match(await page.locator('#atlas-marker-status').innerText(),/Starting position: Sosta Municipio/);
    assert.match(await page.locator('.atlas-attribution').innerText(),/OpenStreetMap/);
    assert.match(await page.locator('.atlas-map').innerHTML(),/VIA PARIDE/);
    assert.equal(await page.locator('#viewport').evaluate(canvas=>canvas.height),540,'The main Cerea scenario exercises the chosen default');
    const readingTimer=await page.locator('#timer').innerText();
    await page.keyboard.press('f');
    await page.locator('.atlas-information:not([hidden])').waitFor();
    assert.equal(await page.locator('.atlas-map').isVisible(),true);
    assert.match(await page.locator('#atlas-information-text').innerText(),/Via Venticinque Aprile/);
    assert.match(await page.locator('#atlas-marker-status').innerText(),/Last information received/);
    await checkAtlasInformation(electronApp,page,/Via Venticinque Aprile/);
    const pinBeforeLookup=await page.locator('.atlas-pin').getAttribute('transform');
    await page.screenshot({path:'test-results/cerea-atlas.png'});
    const manualPoint=await page.locator('.atlas-map').evaluate(map=>{const p=new DOMPoint(220,250).matrixTransform(map.getScreenCTM());return {x:p.x,y:p.y};});
    await page.mouse.click(manualPoint.x,manualPoint.y);
    await page.waitForFunction(()=>document.querySelector('#atlas-marker-status').textContent.includes('Your estimated position'));
    await page.keyboard.press('e');
    await page.getByRole('row',{name:/Biblioteca di Cerea Viale della Vittoria/}).waitFor({state:'attached'});
    await page.keyboard.down('ArrowDown');
    await page.waitForFunction(()=>document.querySelector('.atlas-index').scrollTop>0);
    await page.keyboard.up('ArrowDown');
    await page.getByRole('button',{name:/Ask for information/}).click();
    await page.waitForFunction(()=>document.querySelector('#atlas-marker-status').textContent.includes('Last information received'));
    assert.equal(await page.getByRole('heading',{name:'Places and parking'}).isVisible(),true);
    assert.equal(await page.locator('#timer').innerText(),readingTimer);
    await page.evaluate(()=>{window.lookPad.axes[3]=.8;});
    await page.waitForFunction(()=>document.querySelector('[data-atlas-street][aria-pressed="true"]'));
    await page.evaluate(()=>{window.lookPad.axes[3]=0;window.lookPad.buttons[0].value=1;});
    await page.locator('.atlas-map').waitFor();
    await page.evaluate(()=>{window.lookPad.buttons[0].value=0;});
    assert.equal(await page.locator('#atlas-zoom-level').innerText(),'500%','Controller street lookup opens a detail view');
    assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),pinBeforeLookup,'Looking up a street does not move the position marker');
    await page.keyboard.press('e');
    await page.getByRole('button',{name:'Via Cordioli',exact:true}).click();
    await page.locator('.atlas-map').waitFor();
    assert.equal(await page.locator('#atlas-zoom-level').innerText(),'500%');
    const cordioli=page.locator('.atlas-map [data-street="Via Cordioli"]');
    assert.ok(await cordioli.evaluate(label=>parseFloat(getComputedStyle(label).fontSize)*label.ownerSVGElement.getScreenCTM().a>=16));
    const marker=await page.locator('.atlas-pin').getAttribute('transform');
    const beforeDrag=await page.locator('.atlas-map').getAttribute('viewBox');
    const mapBox=await page.locator('.atlas-map').boundingBox();
    await page.mouse.move(mapBox.x+mapBox.width/2,mapBox.y+mapBox.height/2);
    await page.mouse.down();await page.mouse.move(mapBox.x+mapBox.width/2+60,mapBox.y+mapBox.height/2+35,{steps:5});await page.mouse.up();
    assert.notEqual(await page.locator('.atlas-map').getAttribute('viewBox'),beforeDrag);
    assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),marker,'Dragging pans without placing a new marker');
    await page.screenshot({path:'test-results/atlas-cordioli-detail.png'});
    await page.getByRole('button',{name:'Overview',exact:true}).click();
    assert.equal(await page.locator('#atlas-zoom-level').innerText(),'100%');
    await page.mouse.move(mapBox.x+mapBox.width/2,mapBox.y+mapBox.height/2);
    await page.mouse.wheel(0,-500);
    await page.waitForFunction(()=>parseInt(document.querySelector('#atlas-zoom-level').textContent)>100);
    await page.keyboard.press('Home');
    await page.waitForFunction(()=>document.querySelector('#atlas-zoom-level').textContent==='100%');
    await page.keyboard.press('=');
    await page.waitForFunction(()=>document.querySelector('#atlas-zoom-level').textContent==='150%');
    const beforePan=await page.locator('.atlas-map').getAttribute('viewBox');
    await page.evaluate(()=>{window.lookPad.axes[2]=.8;window.lookPad.buttons[7].value=.6;});
    await page.waitForFunction(before=>document.querySelector('.atlas-map').getAttribute('viewBox')!==before,beforePan);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.querySelector('#overlay').hidden);
    await page.waitForTimeout(300);
    assert.equal(Number(await page.locator('#speed').innerText()),0,'Closing while holding atlas zoom does not accelerate the car');
    await page.evaluate(()=>{window.lookPad.axes[2]=0;window.lookPad.buttons[7].value=0;});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.locator('#viewport').click({position:{x:500,y:250}});
    await page.waitForFunction(()=>document.pointerLockElement?.id==='viewport');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Back to the road'}).waitFor();
    assert.equal(await page.evaluate(()=>document.pointerLockElement===null),true);
    await page.waitForTimeout(400);
    assert.equal(await page.getByRole('button',{name:'Back to the road'}).isVisible(),true,'Escape must leave the game paused');
    await page.getByRole('button',{name:'Back to the road'}).click();
    await page.waitForFunction(()=>document.querySelector('#overlay').hidden);
    await page.keyboard.down('w');
    await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>12);
    await page.keyboard.up('w');
    await page.keyboard.down('Space');
    await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)===0);
    await page.keyboard.up('Space');
    await page.screenshot({path:'test-results/cerea-driving.png'});
    assert.deepEqual(errors,[]);
  } finally {await electronApp.close();await rm(profile,{recursive:true,force:true});}
});

test('taxi shift ends at 17:00 with an earnings summary and can restart', {timeout:90000}, async()=>{
  const profile=await mkdtemp(path.join(tmpdir(),'cerea-shift-test-'));
  const electronApp=await _electron.launch({args:[path.resolve('.'),`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
  try{
    const page=await electronApp.firstWindow();
    // Start the test fixture just before 17:00; production still starts at 07:00.
    await page.route('**/maps/cerea.json',async route=>{
      const fs=await import('node:fs/promises');const data=JSON.parse(await fs.readFile('public/maps/cerea.json','utf8'));
      data.taxi.startHour=16.99;
      await route.fulfill({json:data});
    });
    await page.reload();
    await page.getByRole('button',{name:'Begin game'}).click();
    // Free driving uses the shift clock; no fare is needed for the day to end.
    await page.getByRole('heading',{name:'You earned €0.00.'}).waitFor();
    assert.equal(await page.locator('#timer').innerText(),'17:00');
    await page.screenshot({path:'test-results/taxi-shift-results.png'});
    await checkTextFit(electronApp,page,'shift-results');
    await page.getByRole('button',{name:'Start another shift'}).click();
    await page.waitForFunction(()=>document.querySelector('#overlay').hidden);
  }finally{await electronApp.close();await rm(profile,{recursive:true,force:true});}
});

test('shortened text fits every window size and picture mode, with accented street names', {timeout:360000}, async()=>{
  const profile=await mkdtemp(path.join(tmpdir(),'cerea-text-fit-test-'));
  const app=await _electron.launch({args:[path.resolve('.'),`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
  try{
    const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await seedDispatch(page);await mkdir('test-results',{recursive:true});
    await page.getByRole('button',{name:'Begin game'}).waitFor();
    for(const mode of ['retro-fine','sharp','retro']){
      await page.locator('[data-key=resolution]').selectOption(mode);
      await checkTextFit(app,page,`briefing-${mode}`);
    }
    await page.getByRole('button',{name:'Begin game'}).click();
    await requestFares(page);
    await checkTextFit(app,page,'fare-list');
    await page.keyboard.press('Backspace');await page.locator('#overlay').waitFor({state:'hidden'});
    // A long passenger request with accented Italian names in the radio panel (the objective line is redrawn every frame).
    await page.evaluate(()=>{document.querySelector('#hint').textContent='Elena boarded: “Please take me to San Zeno in Santa Maria Assunta, Via Fabrizio de Andrè.”';});
    await checkTextFit(app,page,'hud-notice');
    await settled(page);await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
    await checkTextFit(app,page,'atlas-map');
    await page.keyboard.press('e');await page.locator('.atlas-index').waitFor();
    await checkTextFit(app,page,'atlas-index');
    await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});
    await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
    for(const mode of ['retro-fine','sharp','retro']){
      await page.locator('[data-key=resolution]').selectOption(mode);
      await checkTextFit(app,page,`pause-${mode}`);
    }
    assert.deepEqual(errors,[]);
  }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('presentation modes preserve sharp UI, mirrors and controller settings without resuming', {timeout:90000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-picture-test-'));
 const app=await _electron.launch({args:[path.resolve('.'),`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  await page.locator('[data-key=detail]').selectOption('true');
  await page.locator('[data-key=resolution]').selectOption('retro');
  await page.locator('[data-key=volume]').selectOption('0');
  await page.locator('[data-key=motion]').selectOption('false');
  await page.getByRole('button',{name:'Begin game'}).click();
  await page.waitForFunction(()=>document.querySelector('#viewport').height===270);
  await page.locator('.presentation-settings').waitFor({state:'hidden'});
  await page.waitForTimeout(400);
  await page.screenshot({path:'test-results/cerea-retro-270p.png'});
  await page.keyboard.press('p');
  await page.getByRole('button',{name:'Back to the road'}).waitFor();
  const frozen=await page.locator('#timer').innerText();
  await page.evaluate(()=>{
   window.settingsPad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
   Object.defineProperty(navigator,'getGamepads',{value:()=>[window.settingsPad],configurable:true});
   window.settingsPad.buttons[13].value=1;
  });
  await page.waitForFunction(()=>document.querySelector('[data-key=detail]').classList.contains('controller-selected'));
  await page.evaluate(()=>{window.settingsPad.buttons[13].value=0;window.settingsPad.buttons[0].value=1;});
  await page.waitForFunction(()=>document.querySelector('[data-key=detail]').value==='false');
  await page.evaluate(()=>{window.settingsPad.buttons[0].value=0;});
  assert.equal(await page.locator('#timer').innerText(),frozen,'Changing settings cannot resume simulation');
  assert.equal(await page.getByRole('button',{name:'Back to the road'}).isVisible(),true);
  await page.locator('[data-key=resolution]').selectOption('sharp');
  await page.locator('[data-key=detail]').selectOption('true');
  await page.screenshot({path:'test-results/cerea-settings.png'});
  await page.evaluate(()=>{window.settingsPad.buttons[9].value=1;});
  await page.waitForFunction(()=>document.querySelector('#overlay').hidden);
  await page.evaluate(()=>{window.settingsPad.buttons[9].value=0;});
  assert.ok(await page.locator('#viewport').evaluate(canvas=>canvas.height>=innerHeight));
  await page.screenshot({path:'test-results/cerea-sharp-mirrors.png'});
  for(const [width,height] of [[960,640],[1280,900],[1440,900],[1920,1080]]){
   await app.evaluate(({BrowserWindow},{width,height})=>BrowserWindow.getAllWindows()[0].setContentSize(width,height),{width,height});
   await page.waitForFunction(({width,height})=>innerWidth===width&&innerHeight===height,{width,height});
   const overlaps=await page.evaluate(()=>{
    const credit=document.querySelector('.map-credit').getBoundingClientRect();
    return ['#prompt','.dash-detail','.dashboard-left','.dashboard-right','.navigation-message'].filter(selector=>{
     const other=document.querySelector(selector).getBoundingClientRect();
     return credit.left<other.right&&credit.right>other.left&&credit.top<other.bottom&&credit.bottom>other.top;
    });
   });
   assert.deepEqual(overlaps,[],`Attribution has clear space at ${width}x${height}`);
  }
  await page.screenshot({path:'test-results/cerea-credit-layout.png'});
  assert.deepEqual(errors,[]);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});


/** The internal size Settings.renderSize should give for this window (Sharp 1920 wide; High 3840×2160; ratio 2). */
const expectedPicture=page=>page.evaluate(()=>{
 const mode=document.querySelector('[data-key=resolution]').value,w=innerWidth,h=innerHeight,r=devicePixelRatio;
 const scale=mode==='sharp'?Math.min(r,2,1920/w):mode==='high'?Math.min(r,2,3840/w,2160/h):Math.min(1,(mode==='retro'?270:540)/h);
 const canvas=document.querySelector('#viewport'),box=canvas.getBoundingClientRect();
 return {mode,expected:[Math.round(w*scale),Math.round(h*scale)],buffer:[canvas.width,canvas.height],css:[box.width,box.height],window:[w,h],ratio:r,info:document.querySelector('.picture-info').textContent,
  hudFont:getComputedStyle(document.querySelector('#timer')).fontSize,pixelated:canvas.classList.contains('pixel-picture')};
});
test('picture quality is labelled, saved, keyboard/controller selectable and follows HiDPI and fullscreen', {timeout:120000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-picture-quality-'));
 const launch=()=>_electron.launch({args:[path.resolve('.'),'--force-device-scale-factor=2',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 let app=await launch();
 try{
  let page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.deepEqual(await page.locator('[data-key=resolution] option').allInnerTexts(),['Retro 270p','Retro 540p','Sharp','High (to 4K)']);
  let state=await expectedPicture(page);
  assert.equal(state.mode,'retro-fine','A fresh profile never starts in a costly mode');assert.equal(state.ratio,2);
  assert.deepEqual(state.buffer,state.expected);assert.match(state.info,/^Default\..*Drawing \d+×540 for a \d+×\d+ window\.$/);
  const font=state.hudFont,css=state.css;
  // Keyboard: Tab from the scenery choice, then an arrow key, as the panel advertises.
  await page.locator('[data-key=detail]').focus();await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.key),'resolution');
  await page.keyboard.press('ArrowDown');await page.waitForFunction(()=>document.querySelector('[data-key=resolution]').value==='sharp');
  state=await expectedPicture(page);assert.deepEqual(state.buffer,state.expected);assert.ok(state.buffer[0]>state.window[0],'Sharp uses the HiDPI ratio');
  assert.match(state.info,new RegExp(`street plates\\. Drawing ${state.buffer[0]}×${state.buffer[1]} for a ${state.window[0]*2}×${state.window[1]*2} window`));
  await page.locator('[data-key=resolution]').blur();
  // Controller: D-pad to the Picture row, A cycles to High.
  await page.evaluate(()=>{window.qualityPad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
   Object.defineProperty(navigator,'getGamepads',{value:()=>[window.qualityPad],configurable:true});});
  for(const key of ['detail','resolution']){
   await page.evaluate(()=>{window.qualityPad.buttons[13].value=1;});
   await page.waitForFunction(key=>document.activeElement===document.querySelector(`[data-key=${key}]`),key);
   await page.evaluate(()=>{window.qualityPad.buttons[13].value=0;});await frames(page);
  }
  await page.evaluate(()=>{window.qualityPad.buttons[0].value=1;});
  await page.waitForFunction(()=>document.querySelector('[data-key=resolution]').value==='high');
  await page.evaluate(()=>{window.qualityPad.buttons[0].value=0;});await frames(page);
  assert.equal(await page.getByRole('button',{name:'Begin game'}).isVisible(),true,'Changing quality does not start the shift');
  state=await expectedPicture(page);assert.deepEqual(state.buffer,state.expected);assert.match(state.info,/Most demanding/);
  assert.ok(state.buffer[0]>=state.window[0]*2||state.buffer[0]===3840||state.buffer[1]===2160,'High draws every device pixel up to its cap');
  for(const mode of ['retro','retro-fine','sharp','high']){
   await page.locator('[data-key=resolution]').selectOption(mode);state=await expectedPicture(page);
   assert.deepEqual(state.buffer,state.expected,mode);assert.deepEqual(state.css,css,`${mode} keeps the display-size canvas`);assert.equal(state.hudFont,font,`${mode} keeps HUD text at display resolution`);
   assert.equal(state.pixelated,mode.startsWith('retro'));
   assert.ok(Math.abs(state.buffer[0]/state.buffer[1]-state.window[0]/state.window[1])<.01,`${mode} keeps the aspect ratio`);
  }
  // Same knowledge and controls in every mode: an estimate placed in High stays put in Retro.
  await page.getByRole('button',{name:'Begin game'}).click();
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#atlas-marker-status')?.textContent.includes('Your estimated position'));
  const pin=await page.locator('.atlas-pin').getAttribute('transform');
  await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});
  await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  await page.locator('[data-key=resolution]').selectOption('retro');await page.locator('[data-key=resolution]').selectOption('high');
  await page.keyboard.press('Enter');await page.locator('#overlay').waitFor({state:'hidden'});await frames(page);
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
  assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),pin,'Picture quality never moves the atlas marker');
  await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});
  // Fullscreen and back recompute the picture for the new window.
  for(const full of [true,false]){
   await app.evaluate(async({BrowserWindow},full)=>{const win=BrowserWindow.getAllWindows()[0];if(win.isFullScreen()===full)return;
    await new Promise(resolve=>{win.once(full?'enter-full-screen':'leave-full-screen',resolve);win.setFullScreen(full);});},full);
   // The window manager may deliver the final size after the fullscreen event, and the game redraws on its resize
   // event. Wait until the window and the picture agree and stay agreeing across polls, then assert on that state.
   const agree=state=>state.mode==='high'&&JSON.stringify(state.buffer)===JSON.stringify(state.expected);
   const deadline=Date.now()+15000;let streak=0;
   while(Date.now()<deadline&&streak<3){state=await expectedPicture(page);streak=agree(state)?streak+1:0;await page.waitForTimeout(300);}
   assert.deepEqual(state.buffer,state.expected,`fullscreen ${full}`);
  }
  // Resizing redraws the size line silently; only the mode change was announced.
  assert.equal(await page.locator('.picture-info').getAttribute('role'),null);
  assert.match(await page.locator('.picture-announce').innerText(),/High|4K|resolution|sharp/i);
  assert.deepEqual(errors,[]);
  await app.close();
  // The explicit choice is saved; relaunching keeps it rather than silently changing it.
  app=await launch();page=await app.firstWindow();
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  state=await expectedPicture(page);assert.equal(state.mode,'high');assert.deepEqual(state.buffer,state.expected);
  await page.screenshot({path:'test-results/picture-quality-high-hidpi.png'});
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('restricted storage and keyboard settings preserve startup and resume controls', {timeout:90000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-settings-regression-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=harbor',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  await page.getByRole('button',{name:'Begin game'}).click();await page.locator('#overlay').waitFor({state:'hidden'});
  for(const key of ['ArrowDown','s','ArrowUp','w']){
   if(await page.locator('#overlay').isHidden()){
    await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
   }
   const scenery=await page.locator('[data-key=detail]').inputValue();
   await page.keyboard.down(key);await page.waitForTimeout(120);await page.keyboard.up(key);
   await page.keyboard.press('Enter');
   await page.locator('#overlay').waitFor({state:'hidden'});
   assert.equal(await page.locator('[data-key=detail]').inputValue(),scenery,'Movement keys cannot arm settings selection');
  }
  for(const resumeKey of ['Enter','Escape']){
   await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
   await page.locator('[data-key=radio]').selectOption('true');
   await page.locator('[data-key=radio]').focus();
   await page.keyboard.press(resumeKey);
   await page.locator('#overlay').waitFor({state:'hidden'});
  }
  // The property getter itself throws, before a getItem call can be made.
  await page.addInitScript(()=>{
   Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Blocked preview storage','SecurityError');}});
  });
  await page.reload();
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.equal(await page.locator('[data-key=resolution]').inputValue(),'retro-fine');
  await page.locator('[data-key=volume]').selectOption('0'); // Writes may fail too; keep settings in memory.
  await page.keyboard.press('Enter');await page.locator('#overlay').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  assert.equal(await page.locator('.fatal').count(),0);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('Cerea remains playable 25 km from origin with optional timings and a stable atlas marker', {timeout:90000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-local-frame-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--profile',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/maps/cerea.json',async route=>{
   const {readFile}=await import('node:fs/promises');const data=JSON.parse(await readFile('public/maps/cerea.json','utf8'));
   function shift(value){if(!value||typeof value!=='object')return;if(typeof value.x==='number'&&typeof value.z==='number'){value.x+=25000;value.z+=25000;}
    if(typeof value.minX==='number'){value.minX+=25000;value.maxX+=25000;value.minZ+=25000;value.maxZ+=25000;}
    for(const child of Object.values(value))if(typeof child==='object')shift(child);
   }
   shift(data);await route.fulfill({json:data});
  });
  await seedDispatch(page);await page.getByRole('button',{name:'Begin game'}).click();
  await takeFare(page);
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('#objective-title').textContent.includes('Ufficio Postale'));
  await page.keyboard.press('f');await page.waitForFunction(()=>document.querySelector('#hint').textContent.includes('Via Venticinque Aprile'));
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
  const pin=await page.locator('.atlas-pin').getAttribute('transform');assert.ok(Number(pin.match(/[\d.]+/)[0])>20000);
  await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});
  await page.keyboard.down('w');await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>10);await page.keyboard.up('w');
  await page.keyboard.down('Space');await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)===0);await page.keyboard.up('Space');
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent.includes('STOP'));
  await page.screenshot({path:'test-results/cerea-25km.png'});
  const timings=await page.locator('#performance-stats').innerText();assert.match(timings,/physics-step:/);assert.match(timings,/nearest-road:/);assert.match(timings,/route-search:/);assert.match(timings,/render:/);
  assert.doesNotMatch(timings,/Via |Cordioli|25000/,'Timing diagnostics reveal no location or route');
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),pin,'Local rendering never moves atlas knowledge');
  assert.deepEqual(errors,[]);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('offline outskirts prototype freezes while loading and supports city-to-hamlet taxi, atlas and a hamlet start', {timeout:120000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-outskirts-test-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=cerea-outskirts',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/THREE|shader/i.test(m.text()))errors.push(m.text());});
  let release;const gate=new Promise(resolve=>release=resolve);let blocked=true;
  await page.route('**/tiles/*.json',async route=>{if(blocked)await gate;await route.continue();});
  await seedDispatch(page,141);await page.getByRole('button',{name:'Begin game'}).click();
  await page.locator('#stream-status').waitFor();assert.match(await page.locator('.map-credit').innerText(),/OpenStreetMap/);
  const clock=await page.locator('#timer').innerText();await page.keyboard.down('w');await page.waitForTimeout(2500);await page.keyboard.up('w');
  assert.equal(await page.locator('#timer').innerText(),clock);assert.equal(Number(await page.locator('#speed').innerText()),0);
  blocked=false;release();await takeFare(page);await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('#objective-title').textContent.includes('Test Hamlet'));
  await page.evaluate(()=>{window.prototypePad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.prototypePad],configurable:true});window.prototypePad.buttons[8].value=1;});
  await page.waitForFunction(()=>document.querySelector('#hint').textContent.includes('Via Venticinque Aprile'));
  await page.evaluate(()=>{window.prototypePad.buttons[8].value=0;window.prototypePad.buttons[3].value=1;});await page.locator('.atlas-map').waitFor();
  await page.evaluate(()=>{window.prototypePad.buttons[3].value=0;window.prototypePad.axes[0]=1;});await page.waitForTimeout(250);
  const readingClock=await page.locator('#timer').innerText();
  await page.evaluate(()=>{window.prototypePad.axes[0]=0;window.prototypePad.buttons[0].value=1;});await page.waitForFunction(()=>document.querySelector('#atlas-marker-status').textContent.includes('Your estimated position'));
  await page.evaluate(()=>{window.prototypePad.buttons[0].value=0;window.prototypePad.buttons[8].value=1;});await page.waitForFunction(()=>document.querySelector('#atlas-marker-status').textContent.includes('Last information received'));
  await page.evaluate(()=>{window.prototypePad.buttons[8].value=0;});assert.equal(await page.locator('#timer').innerText(),readingClock);
  assert.match(await page.locator('.atlas-map').innerHTML(),/TEST LINK/);assert.match(await page.locator('.atlas-attribution').innerText(),/OpenStreetMap/);
  const pin=await page.locator('.atlas-pin').getAttribute('transform');await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});
  await page.screenshot({path:'test-results/C-prototype-city.png'});assert.equal(await page.evaluate(()=>window.tileLabResult===undefined),true,'Normal gameplay has no lab globals');
  // Separate fixture starts at the terminal, proving its offline assets and return fare.
  await page.route('**/cerea-outskirts/manifest.json',async route=>{
   const {readFile}=await import('node:fs/promises');const data=JSON.parse(await readFile('public/maps/cerea-outskirts/manifest.json','utf8'));
   const bay=data.parkingZones.find(p=>p.id==='test-hamlet');data.spawn={x:bay.x,z:bay.z,heading:0,name:bay.name};data.taxi.fares=[{passenger:'Return tester',pickupId:'test-hamlet',destinationId:'municipio'}];await route.fulfill({json:data});
  });
  await seedDispatch(page,1771);await page.getByRole('button',{name:'Begin game'}).click();await takeFare(page);await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('#objective-title').textContent.includes('Municipio'));
  await page.keyboard.press('f');await page.waitForFunction(()=>document.querySelector('#hint').textContent.includes('Turn around safely'));await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();const terminalPin=await page.locator('.atlas-pin').getAttribute('transform');assert.notEqual(terminalPin,pin);
  await page.keyboard.press('Escape');await page.locator('#overlay').waitFor({state:'hidden'});await page.keyboard.down('w');await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>3);await page.keyboard.up('w');
  await page.keyboard.down('Space');await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)===0);await page.keyboard.up('Space');await page.waitForFunction(()=>document.querySelector('#stop-state').textContent.includes('STOP'));
  await page.screenshot({path:'test-results/C-prototype-hamlet.png'});
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),terminalPin);
  assert.deepEqual(errors,[]);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('a transient local tile failure retries while paused and recovers without restart or lost progress', {timeout:90000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-tile-retry-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=cerea-outskirts',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 let release;
 const gate=new Promise(resolve=>release=resolve);
 try{
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  let attempts=0,signal;const retried=new Promise(resolve=>signal=resolve);
  await page.route('**/tiles/0_0.json',async route=>{
   attempts++;if(attempts===1){await route.abort('failed');return;}
   signal();await gate;await route.continue();
  });
  await page.reload();await page.getByRole('button',{name:'Begin game'}).click();await page.locator('#overlay').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#stream-status').textContent.includes('Retrying automatically'));
  assert.doesNotMatch(await page.locator('#stream-status').innerText(),/Pause and reload/);
  const clock=await page.locator('#timer').innerText();assert.equal(Number(await page.locator('#speed').innerText()),0);
  await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  await retried;await page.waitForTimeout(2200);assert.equal(await page.locator('#timer').innerText(),clock);assert.equal(attempts,2);
  const response=page.waitForResponse(r=>r.url().endsWith('/tiles/0_0.json')&&r.status()===200);release();await (await response).finished();
  await page.waitForTimeout(500);assert.equal(await page.getByRole('button',{name:'Back to the road'}).isVisible(),true,'Asset recovery must not resume a paused drive');
  await page.evaluate(()=>{window.retryPad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.retryPad],configurable:true});window.retryPad.buttons[9].value=1;});
  await page.locator('#overlay').waitFor({state:'hidden'});await page.evaluate(()=>{window.retryPad.buttons[9].value=0;});
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  await takeFare(page);
  assert.equal(await page.locator('#stream-status').isHidden(),true);assert.equal(attempts,2);assert.equal(await page.locator('#gear').innerText(),'D');
  await page.screenshot({path:'test-results/C-retry-recovered.png'});assert.deepEqual(errors,[]);
 }finally{release();await app.close();await rm(profile,{recursive:true,force:true});}
});

test('a hung local tile request times out into backoff and recovers without advancing the clock', {timeout:90000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-tile-timeout-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=cerea-outskirts',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 let release;const held=new Promise(resolve=>release=resolve);
 try{
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Begin game'}).waitFor();let attempts=0;
  await page.route('**/tiles/0_0.json',async route=>{
   attempts++;if(attempts===1){await held;try{await route.abort('failed');}catch{/* The client's deadline already cancelled this request. */}return;}
   await route.continue();
  });
  await page.reload();await page.getByRole('button',{name:'Begin game'}).click();await page.locator('#overlay').waitFor({state:'hidden'});const clock=await page.locator('#timer').innerText();
  await page.waitForFunction(()=>document.querySelector('#stream-status').textContent.includes('Retrying automatically'),{},{timeout:25000});
  assert.equal(await page.locator('#timer').innerText(),clock);assert.equal(Number(await page.locator('#speed').innerText()),0);
  await page.waitForFunction(()=>document.querySelector('#stop-state').textContent==='P · LEGAL STOP');
  assert.equal(attempts,2,'The still-held first request must be replaced by a successful retry');
  await takeFare(page);
  assert.equal(await page.locator('#stream-status').isHidden(),true);
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();assert.match(await page.locator('#atlas-marker-status').innerText(),/Starting position/);
  assert.deepEqual(errors,[]);
 }finally{release();await app.close();await rm(profile,{recursive:true,force:true});}
});

/** A tiny generated tone, written at test time only; no music is stored in the repository. */
function toneWav(seconds=1,rate=8000){
 const samples=Math.round(seconds*rate),data=Buffer.alloc(44+samples*2);
 data.write('RIFF',0);data.writeUInt32LE(36+samples*2,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
 data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(samples*2,40);
 for(let i=0;i<samples;i++)data.writeInt16LE(Math.round(Math.sin(i/rate*2*Math.PI*440)*3000),44+i*2);
 return data;
}
test('the radio plays a chosen local folder, skips a broken track, survives a relaunch and explains a missing folder', {timeout:120000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-radio-profile-'));
 const music=await mkdtemp(path.join(tmpdir(),'cerea-radio-music-'));
 const folder=path.basename(music);
 // Long enough not to end during the checks: on relaunch the title screen's demo drive plays the radio as driving does,
 // and a track that ends moves on to the broken one, whose skip notice replaces the library status (#142).
 await writeFile(path.join(music,'01 Tone.wav'),toneWav(30));
 await writeFile(path.join(music,'02 Broken.mp3'),Buffer.from('this is not audio'));
 await writeFile(path.join(music,'notes.txt'),'ignored');
 const launch=()=>_electron.launch({args:[path.resolve('.'),'--district=harbor',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 // Record the radio's media element without changing how it plays.
 const watch=page=>page.evaluate(()=>{const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.radioPlayer=this;return play.call(this);};});
 const status=page=>page.locator('.radio-status').innerText();
 let app=await launch();const errors=[];
 try{
  let page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>Object.keys(window.cereaMusic).sort()),['chooseFolder','library'],'Only the two radio calls cross the bridge');
  assert.equal(await page.evaluate(()=>typeof process+typeof require),'undefinedundefined');
  assert.equal(await page.locator('#sound-state').innerText(),'SOUND 75% · RADIO OFF');
  assert.match(await status(page),/No music folder chosen/);
  assert.equal(await controlsPanelBinding(page,'radioNext','key'),'V');assert.equal(await controlsPanelBinding(page,'radioNext','pad'),'D-pad right');
  // The native dialog is the only way to pick a folder; stand in for the player's choice.
  await app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[dir]});},music);
  await page.getByRole('button',{name:'Choose music folder…'}).click();
  await page.locator('.radio-status').filter({hasText:'2 tracks, 1 other file ignored'}).waitFor();
  assert.equal(await page.locator('[data-key=radio]').inputValue(),'true');assert.equal(await page.locator('[data-key=radioSource]').inputValue(),'folder');
  // Regression: cancelling the dialog must not rescan and strand the ids the player already holds.
  await app.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});});
  await page.getByRole('button',{name:'Choose music folder…'}).click();
  await page.locator('.radio-status').filter({hasText:'Kept'}).waitFor();
  // Ids are the only handle: a path or traversal request is refused.
  const refused=await page.evaluate(async()=>Promise.all(['cerea-music://track/../../etc/passwd','cerea-music://track/00000000-0000-4000-8000-000000000000','cerea-music://file/etc/passwd'].map(src=>new Promise(resolve=>{const a=new Audio();a.onerror=()=>resolve(true);a.oncanplay=()=>resolve(false);a.src=src;}))));
  assert.deepEqual(refused,[true,true,true]);
  await watch(page);
  await page.getByRole('button',{name:'Begin game'}).click();await settled(page);
  await page.waitForFunction(()=>window.radioPlayer&&!window.radioPlayer.paused&&window.radioPlayer.currentTime>0);
  assert.match(await page.evaluate(()=>window.radioPlayer.src),/^cerea-music:\/\/track\/[0-9a-f-]{36}$/);
  assert.match(await page.locator('#sound-state').innerText(),/^SOUND 75% · RADIO 1\/2 01 Tone$/);
  const clock=await page.locator('#timer').innerText();
  await page.keyboard.press('v'); // Next track: the broken file is skipped with a message, back to the tone.
  await page.locator('.radio-status').filter({hasText:'Skipped “02 Broken”'}).waitFor({state:'attached'});
  await page.waitForFunction(()=>/RADIO 1\/2 01 Tone/.test(document.querySelector('#sound-state').textContent)&&!window.radioPlayer.paused);
  assert.doesNotMatch(await page.locator('#hint').innerText(),/Tone|Broken|Radio/,'Track changes never replace a road message');
  await page.keyboard.press('p');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  await page.waitForFunction(()=>window.radioPlayer.paused);
  const paused=await page.locator('#timer').innerText();await page.waitForTimeout(600);
  assert.equal(await page.locator('#timer').innerText(),paused,'Pause still freezes the clock');
  await page.locator('[data-key=volume]').selectOption('0');
  await page.getByRole('button',{name:'Back to the road'}).click();await page.waitForTimeout(500);
  assert.equal(await page.evaluate(()=>window.radioPlayer.paused),true,'Mute silences the music too');
  assert.match(await page.locator('#sound-state').innerText(),/^SOUND MUTED/);
  await page.keyboard.press('p');await page.locator('[data-key=volume]').selectOption('0.5');
  await app.close();
  // Relaunch: the folder choice and sound settings return from the profile.
  app=await launch();page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await page.locator('.radio-status').filter({hasText:'2 tracks'}).waitFor();
  console.info({radioRelaunch:await page.evaluate(()=>({status:document.querySelector('.radio-status').textContent,sound:document.querySelector('#sound-state').textContent}))});
  assert.equal(await page.locator('[data-key=volume]').inputValue(),'0.5');assert.equal(await page.locator('[data-key=radioSource]').inputValue(),'folder');
  assert.match(await page.locator('#sound-state').innerText(),/^SOUND 50% · RADIO 1\/2 01 Tone$/);
  await app.close();
  // An unavailable folder (moved or unplugged) is explained, and the built-in tune stands in.
  await rm(music,{recursive:true,force:true});
  app=await launch();page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await page.locator('.radio-status').filter({hasText:'is not available'}).waitFor();
  assert.match(await status(page),new RegExp(`“${folder}” is not available`));
  assert.match(await page.locator('#sound-state').innerText(),/RADIO TUNE$/);
  await page.getByRole('button',{name:'Begin game'}).click();await settled(page);
  assert.equal(await page.locator('.fatal').count(),0);
  assert.deepEqual(errors,[]);
 }catch(error){const page=await app.firstWindow();await page.screenshot({path:'test-results/radio-failure.png'});console.log(await page.locator('body').innerText());throw error;}
 finally{await app.close().catch(()=>{});await rm(profile,{recursive:true,force:true});await rm(music,{recursive:true,force:true});}
});

test('the briefing lists every registered district, and a damaged map offers the others', {timeout:90000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-registry-test-'));
 const {towns}=JSON.parse(await readFile('public/maps/towns.json','utf8'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=harbor',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.equal(await page.locator('.district-switch').count(),1,'The chooser lists the new selectable maps, with legacy maps hidden');

  // A listed district whose map is missing does not lock the player out.
  await page.route('**/maps/harbor.json',route=>route.fulfill({status:404,body:'missing'}));
  await page.reload();
  await page.getByRole('heading',{name:'Unable to open Harbor District'}).waitFor();
  assert.deepEqual(await page.locator('.fatal [data-district]').allInnerTexts(),towns.filter(t=>t.id!=='harbor'&&!t.hidden).map(t=>t.name));
  await page.keyboard.press('Enter'); // The first other district has focus.
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.match(page.url(),/#district=veronese$/);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('the lower Veronese plain region streams, starts and drives offline across its six towns', {timeout:240000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-region-test-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=lower-verona',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const requests=[];page.on('request',r=>requests.push(r.url()));
  const started=Date.now();
  await page.getByRole('button',{name:'Begin game'}).waitFor({timeout:180000});
  const ready=Date.now()-started;
  assert.equal(await page.locator('.district-switch').count(),1,'The chooser contains only visible maps');
  await page.getByRole('button',{name:'Begin game'}).click();
  await settled(page);
  await page.keyboard.down('w');await page.waitForTimeout(2500);await page.keyboard.up('w');
  assert.ok(Number(await page.locator('#speed').innerText())>0,'The taxi moves');
  await page.screenshot({path:'test-results/region-cerea-start.png'});
  assert.ok(requests.every(url=>url.startsWith('cerea://')||url.startsWith('data:')||url.startsWith('devtools:')),'Offline: only local game assets are requested');
  assert.deepEqual(errors,[]);
  console.log(`region ready in ${ready} ms`);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('regional atlas has readable connected quadrants without moving knowledge or advancing time', {timeout:240000},async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-atlas-quadrants-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=lower-verona',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();await page.getByRole('button',{name:'Begin game'}).click();await settled(page);
  await page.keyboard.press('t');await page.locator('.atlas-quadrants').waitFor();
  const clock=await page.locator('#timer').innerText(),marker=await page.locator('.atlas-pin').getAttribute('transform');
  assert.equal(await page.locator('[data-street]').count(),0,'Overview carries towns and page references, not all street names');
  await page.screenshot({path:'test-results/region-atlas-overview.png'});
  const cerea=await page.locator('.atlas-town-labels text').filter({hasText:/^Centro di Cerea$/}).evaluate(label=>{const p=new DOMPoint(Number(label.getAttribute('x')),Number(label.getAttribute('y'))).matrixTransform(label.ownerSVGElement.getScreenCTM());return {x:p.x,y:p.y};});
  await page.mouse.move(cerea.x,cerea.y);
  for(let i=0;i<8&&await page.locator('.atlas-quadrants').count();i++){await page.mouse.wheel(0,-500);await frames(page);}
  assert.match(await page.locator('.atlas-sheet-navigation strong').innerText(),/^[A-Z]+\d+ · .*Cerea/,'Zooming into the overview over Cerea turns to its detail page');
  assert.equal(await page.locator('#atlas-zoom-level').innerText(),'200%','The page opens where streets and their names print');
  assert.ok(await page.locator('[data-road-tier="2"][data-street]').evaluateAll(labels=>labels.filter(label=>getComputedStyle(label).display!=='none').length)>0,'Street names print once zoomed in');
  assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),marker,'Zooming never moves the marker');
  await page.keyboard.press('Home');await page.locator('.atlas-quadrants').waitFor();
  await page.evaluate(()=>{window.atlasPad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.atlasPad],configurable:true});});
  const press=async index=>{await page.evaluate(index=>window.atlasPad.buttons[index].value=1,index);await frames(page);await page.evaluate(index=>window.atlasPad.buttons[index].value=0,index);await frames(page);};
  await press(0);await page.locator('.atlas-sheet-navigation strong').filter({hasText:/Cerea/}).waitFor();
  const initial=await page.locator('.atlas-sheet-navigation strong').innerText();
  assert.ok(await page.locator('[data-street]').count()>0);
  assert.ok(await page.locator('[data-street]').count()<150,'Only local street names are on the detail sheet');
  assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),marker,'Opening a quadrant is not marker placement');
  await press(5);assert.notEqual(await page.locator('.atlas-sheet-navigation strong').innerText(),initial,'RB turns a detail page');
  await press(4);assert.equal(await page.locator('.atlas-sheet-navigation strong').innerText(),initial,'LB returns to the same page');
  const east=await page.locator('button[data-atlas-sheet]').filter({hasText:/East/}).getAttribute('data-atlas-sheet');
  await page.locator('[data-atlas-zoom="1"]').click();await page.locator('[data-atlas-zoom="1"]').click();
  const zoomed=await page.locator('#atlas-zoom-level').innerText();assert.equal(zoomed,'225%');
  await page.locator('button[data-atlas-sheet]').filter({hasText:/East/}).click();
  assert.ok((await page.locator('.atlas-sheet-navigation strong').innerText()).startsWith(east+' ·'));
  assert.equal(await page.locator('#atlas-zoom-level').innerText(),zoomed,'Turning to a neighbouring page keeps the zoom (#104)');
  await page.locator('button[data-atlas-sheet]').filter({hasText:/West/}).click();
  assert.equal(await page.locator('.atlas-sheet-navigation strong').innerText(),initial);
  assert.equal(await page.locator('#atlas-zoom-level').innerText(),zoomed);
  await page.locator('[data-atlas-zoom="-1"]').click();await page.locator('[data-atlas-zoom="-1"]').click();
  assert.equal(await page.locator('#atlas-zoom-level').innerText(),'100%');
  await checkTextFit(app,page,'region-quadrant');
  const labels=await page.locator('.atlas-map').evaluate(map=>[...map.querySelectorAll('[data-street], [data-map-label="place"], [data-map-label="parking"]')].filter(label=>getComputedStyle(label).display!=='none').map(label=>{const r=label.getBoundingClientRect();return {name:label.textContent,left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
  for(let i=0;i<labels.length;i++)for(let j=i+1;j<labels.length;j++){
   const a=labels[i],b=labels[j];assert.ok(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top,`${a.name} and ${b.name} do not overlap`);
  }
  await press(11);await page.locator('.atlas-quadrants').waitFor();
  const legnago=await page.locator('.atlas-town-labels text').filter({hasText:/^Legnago$/}).evaluate(label=>{const p=new DOMPoint(Number(label.getAttribute('x')),Number(label.getAttribute('y'))).matrixTransform(label.ownerSVGElement.getScreenCTM());return {x:p.x,y:p.y};});
  await page.mouse.click(legnago.x,legnago.y);await page.locator('.atlas-sheet-navigation strong').filter({hasText:/Legnago/}).waitFor();
  await page.locator('[data-atlas-zoom="1"]').click();
  assert.notEqual(await page.locator('#atlas-zoom-level').innerText(),'100%');
  await page.locator('[data-atlas-page="index"]').click();
  const street=page.locator('[data-atlas-street]').filter({hasText:/Via Cordioli/}).first();const key=await street.getAttribute('data-atlas-street');
  await street.click();assert.equal(await page.locator('#atlas-zoom-level').innerText(),'500%');
  assert.equal(await page.locator(`[data-street="${key}"]`).isVisible(),true,'A lookup reveals the selected street on its detail page');
  assert.equal(await page.locator('.atlas-pin').getAttribute('transform'),marker,'Browsing towns, turning pages, zoom and lookup preserve the marker');
  assert.equal(await page.locator('#timer').innerText(),clock);
  await page.screenshot({path:'test-results/region-atlas-street-lookup.png'});
  await page.keyboard.press('f');await page.locator('#atlas-marker-status').filter({hasText:/Last information received/}).waitFor();
  await assertNoMappingText(page,'regional atlas');
  await checkAtlasInformation(app,page,/facing/);
  await checkTextFit(app,page,'region-information');
  await page.locator('[data-atlas-close]').click();assert.equal(await page.locator('#speed').innerText(),'00','Atlas inputs never accelerate the taxi');
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('Verona centro streams, starts by Palazzo Barbieri, drives offline and shows its squares in the atlas', {timeout:180000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-verona-test-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=verona',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const requests=[];page.on('request',r=>requests.push(r.url()));
  const started=Date.now();
  await page.getByRole('button',{name:'Begin game'}).waitFor({timeout:120000});
  const ready=Date.now()-started;
  assert.equal(await page.locator('.district-switch').count(),1,'The chooser contains only visible maps');
  await page.getByRole('button',{name:'Begin game'}).click();
  await settled(page);
  await page.screenshot({path:'test-results/verona-start.png'});
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
  assert.ok(await page.locator('.atlas-map path[fill="#e9e0c9"]').count()>=3,'Piazza Bra, Erbe and dei Signori are drawn');
  await page.locator('[data-atlas-close]').click();await page.locator('.atlas-map').waitFor({state:'hidden'});
  await page.keyboard.down('w');await page.waitForTimeout(2000);await page.keyboard.up('w');
  assert.ok(Number(await page.locator('#speed').innerText())>0,'The taxi moves');
  assert.ok(requests.every(url=>url.startsWith('cerea://')||url.startsWith('data:')||url.startsWith('devtools:')),'Offline: only local game assets are requested');
  assert.deepEqual(errors,[]);
  console.log(`verona ready in ${ready} ms`);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('pause offers the main screen, confirms before leaving and keeps the manual save (#85)', {timeout:120000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-main-screen-'));
 const app=await _electron.launch({args:[path.resolve('.'),'--district=harbor',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const mainScreen=page.locator('.presentation-settings button').filter({hasText:/Main screen|Confirm: leave shift/});
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.equal(await mainScreen.isDisabled(),true,'Nothing to leave before a shift starts');
  await page.getByRole('button',{name:'Begin game'}).click();await settled(page);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  await mainScreen.click();
  assert.equal(await mainScreen.innerText(),'Confirm: leave shift');
  assert.match(await page.locator('.save-status:not(.radio-status)').innerText(),/Progress since your last save will be lost/);
  await page.getByRole('button',{name:'Back to the road'}).click();await page.locator('#overlay').waitFor({state:'hidden'});
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Back to the road'}).waitFor();
  assert.equal(await mainScreen.innerText(),'Main screen','Resuming cancels the pending leave');
  await page.getByRole('button',{name:'Save shift',exact:true}).click();await page.locator('.save-status').filter({hasText:/Saved/}).waitFor();
  const saved=await page.evaluate(()=>localStorage.getItem('cerea-save-harbor'));assert.ok(saved);
  // Controller path: D-pad to the action, A twice.
  await page.evaluate(()=>{window.leavePad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};Object.defineProperty(navigator,'getGamepads',{value:()=>[window.leavePad],configurable:true});});
  const selected=()=>page.evaluate(()=>[...document.querySelectorAll('.presentation-settings .controller-selected')].map(e=>e.outerHTML).join());
  for(let i=0;i<30&&!await mainScreen.evaluate(button=>button.classList.contains('controller-selected'));i++){
   const before=await selected();await page.evaluate(()=>window.leavePad.buttons[13].value=1);
   await page.waitForFunction(before=>[...document.querySelectorAll('.presentation-settings .controller-selected')].map(e=>e.outerHTML).join()!==before,before);
   await page.evaluate(()=>window.leavePad.buttons[13].value=0);await frames(page);
  }
  assert.equal(await mainScreen.evaluate(button=>button.classList.contains('controller-selected')),true,'The D-pad reaches Main screen');
  await page.evaluate(()=>window.leavePad.buttons[0].value=1);
  await page.locator('.save-status:not(.radio-status)').filter({hasText:/Nothing is lost: your shift is saved/}).waitFor();
  await page.evaluate(()=>window.leavePad.buttons[0].value=0);await frames(page);await frames(page);
  assert.equal(await page.getByRole('button',{name:'Back to the road'}).isVisible(),true,'Confirming is a second press; the first leaves the pause screen in place');
  await page.evaluate(()=>window.leavePad.buttons[0].value=1);
  await page.waitForFunction(()=>document.querySelector('.briefing')!==null&&!document.querySelector('#overlay').hidden,null,{timeout:60000});
  await page.getByRole('button',{name:'Begin game'}).waitFor();
  assert.equal(await page.locator('.district-switch').count(),1,'The main screen offers visible maps');
  assert.equal(await page.evaluate(()=>localStorage.getItem('cerea-save-harbor')),saved,'Leaving never touches the manual save');
  assert.deepEqual(errors,[]);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});

test('driving to the end of the road north of Bovolone carries the shift into the region towards Verona (#112)', {timeout:240000}, async()=>{
 const profile=await mkdtemp(path.join(tmpdir(),'cerea-crossing-'));
 const plain=JSON.parse(await readFile('public/maps/lower-verona/manifest.json','utf8')),gateway=plain.gateways[0];
 const nodes=new Map(plain.nodes.map(n=>[n.id,n])),gate=nodes.get(gateway.nodeId);
 const road=plain.roads.find(r=>r.a===gateway.nodeId||r.b===gateway.nodeId),inner=nodes.get(road.a===gateway.nodeId?road.b:road.a);
 const app=await _electron.launch({args:[path.resolve('.'),'--district=lower-verona',`--user-data-dir=${profile}`,...(process.platform==='linux'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[])]});
 try{
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'Begin game'}).click();await settled(page);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Save shift',exact:true}).click();await page.locator('.save-status').filter({hasText:/Saved/}).waitFor();
  // Put the taxi on Via Quaiotto, facing the end of the plain's road.
  await page.evaluate(({inner,gate})=>{const s=JSON.parse(localStorage.getItem('cerea-save-lower-verona'));
   Object.assign(s.car,{x:inner.x,z:inner.z,heading:Math.atan2(gate.x-inner.x,-(gate.z-inner.z)),speed:0,gear:'D'});s.mission.totalElapsed=600;s.mission.elapsed=600;
   localStorage.setItem('cerea-save-lower-verona',JSON.stringify(s));},{inner,gate});
  await page.getByRole('button',{name:'Continue saved shift',exact:true}).click();await page.locator('.save-status').filter({hasText:/Loaded/}).waitFor();
  await page.getByRole('button',{name:'Back to the road'}).click();await page.locator('#overlay').waitFor({state:'hidden'});
  // A loaded shift ignores the accelerator until it has seen it released, so let frames pass before pressing W.
  await frames(page);await frames(page);
  // The edited save is 600 s into the shift: 07:00 plus 600 s at 30× is 12:00.
  await page.waitForFunction(()=>document.querySelector('#timer').textContent>='12:00');const clock=await page.locator('#timer').innerText();
  await page.keyboard.down('w');
  await page.waitForFunction(()=>location.hash==='#district=verona-plain'&&document.querySelector('#hint')?.textContent.includes('Entered Verona and the plain to Oppeano'),null,{timeout:120000});
  await page.keyboard.up('w');
  assert.equal(await page.locator('#hud').getAttribute('data-district'),'verona-plain');
  assert.equal(await page.evaluate(()=>localStorage.getItem('cerea-crossing')),null,'The hand-over is read once');
  const [h,m]=clock.split(':').map(Number),[h2,m2]=(await page.locator('#timer').innerText()).split(':').map(Number);
  // The clock runs 30× real time, so a slow software-rendered drive can add an hour; it must not restart at 07:00.
  assert.ok(h2*60+m2>=h*60+m&&h2*60+m2<=h*60+m+180,`The shift clock carries on (${clock} → ${h2}:${m2})`);
  await page.waitForFunction(()=>document.querySelector('#speed').textContent==='00',null,{timeout:60000});await settled(page);
  await page.keyboard.press('t');await page.locator('.atlas-map').waitFor();
  assert.match(await page.locator('#atlas-marker-status').innerText(),/No position marked/,'The new region starts with no marked position');
  assert.deepEqual(errors,[]);
 }finally{await app.close();await rm(profile,{recursive:true,force:true});}
});
