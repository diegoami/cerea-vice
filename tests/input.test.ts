import { test } from "node:test";
import assert from "node:assert/strict";
import { Input } from "../src/input/Input";
import { buttonNames, commandHint, defaultBindings, shortButtonNames } from "../src/input/Bindings";

test("a preview that blocks gamepad access still accepts keyboard input", () => {
  const target = new EventTarget();
  Object.defineProperty(globalThis, "window", {
    value: target,
    configurable: true,
  });
  let attempts = 0;
  Object.defineProperty(globalThis, "navigator", {
    value: {
      getGamepads: () => {
        attempts++;
        throw new DOMException(
          "Gamepad access is disallowed by permissions policy",
          "SecurityError",
        );
      },
    },
    configurable: true,
  });
  const input = new Input();
  const key = new Event("keydown");
  Object.defineProperty(key, "code", { value: "KeyW" });
  target.dispatchEvent(key);
  assert.equal(input.poll().throttle, 1);
  assert.equal(input.gamepadBlocked, true);
  assert.equal(input.device, "Keyboard");
  assert.equal(input.poll().throttle, 1);
  assert.equal(attempts, 1, "Do not repeat a denied API call every frame");
});

test("keyboard and standard controller produce the same actions, with edge-triggered interaction and pause", () => {
  const target = new EventTarget();
  Object.defineProperty(globalThis, "window", {
    value: target,
    configurable: true,
  });
  let connected = false;
  const buttons = Array.from({ length: 17 }, () => ({
    value: 0,
    pressed: false,
    touched: false,
  }));
  const pad = {
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons,
  };
  Object.defineProperty(globalThis, "navigator", {
    value: { getGamepads: () => [connected ? pad : null] },
    configurable: true,
  });
  const key = (type: string, code: string) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, "code", { value: code });
    target.dispatchEvent(event);
  };
  const input = new Input();
  key("keydown", "KeyW");
  key("keydown", "KeyD");
  key("keydown", "Enter");
  const keyboard = input.poll();
  assert.equal(keyboard.throttle, 1);
  assert.equal(keyboard.steer, 1);
  assert.equal(keyboard.interact, true);
  assert.equal(input.poll().interact, false);
  target.dispatchEvent(new Event("blur"));
  assert.equal(input.poll().throttle, 0);
  connected = true;
  pad.axes[0] = 1;
  pad.axes[1] = -1;
  buttons[7].value = 1;
  buttons[0].value = 1;
  assert.deepEqual(input.poll(), {...keyboard, atlasZoom: 1});
  pad.axes[1] = 0;
  assert.equal(input.device, "Controller");
  assert.match(input.controllerStatus, /Controller connected/);
  assert.equal(input.controllerDisconnected, false);
  assert.equal(input.poll().interact, false);
  buttons[7].value = 0;
  buttons[0].value = 0;
  buttons[6].value = 0.6;
  buttons[2].value = 1;
  buttons[4].value = 1;
  buttons[9].value = 1;
  const brake = input.poll();
  assert.equal(brake.brake, 0.6);
  assert.equal(brake.handbrake, true);
  assert.equal(brake.glance, -1);
  assert.equal(brake.pause, true);
  assert.equal(input.poll().pause, false);
  buttons[4].value = 0;
  buttons[5].value = 1;
  pad.axes[0] = 0.1;
  assert.equal(input.poll().glance, 1);
  assert.equal(input.poll().steer, 0);
  connected = false;
  assert.equal(input.poll().brake, 0);
  assert.equal(input.controllerDisconnected, true);
  input.poll();
  assert.equal(input.controllerDisconnected, false, "Disconnect is reported once");
  assert.equal(input.device, "Keyboard");
  key("keydown", "Enter");
  key("keyup", "Enter");
  assert.equal(
    input.poll().interact,
    true,
    "A quick tap survives until the next frame",
  );
  assert.equal(input.poll().interact, false);
  key("keydown", "Tab");
  key("keyup", "Tab");
  assert.equal(input.poll().reminder, true);
  assert.equal(input.poll().reminder, false);
  key("keydown", "KeyM");
  assert.equal(input.poll().reminder, true);
  assert.equal(input.poll().reminder, false);
  key("keyup", "KeyM");
  input.poll();
  connected = true;
  buttons[12].value = 1;
  assert.equal(input.poll().reminder, true);
  assert.equal(input.poll().reminder, false);
  buttons[12].value = 0;
  assert.equal(input.poll().reminder, false);
});

test("atlas controls preserve quick taps and trigger once when held on keyboard and controller", () => {
  const target = new EventTarget();
  const pad = { connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0 })) };
  Object.defineProperty(globalThis, "window", { value: target, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [pad] }, configurable: true });
  const input = new Input();
  const key = (type: string, code: string) => {
    const event = new Event(type);
    Object.defineProperty(event, "code", { value: code });
    target.dispatchEvent(event);
  };
  key("keydown", "KeyT"); key("keyup", "KeyT");
  assert.equal(input.poll().atlas, true);
  assert.equal(input.poll().atlas, false);
  pad.buttons[3].value = 1;
  assert.equal(input.poll().atlas, true);
  assert.equal(input.poll().atlas, false);
  pad.buttons[3].value = 0; input.poll();
  pad.buttons[5].value = 1;
  assert.equal(input.poll().atlasPage, 1);
  assert.equal(input.poll().atlasPage, 0);
  pad.buttons[5].value = 0; input.poll();
  key("keydown", "KeyQ"); key("keyup", "KeyQ");
  assert.equal(input.poll().atlasPage, -1);
  assert.equal(input.poll().atlasPage, 0);
  pad.buttons[1].value = 1;
  assert.equal(input.poll().back, true);
  assert.equal(input.poll().back, false);
  pad.buttons[15].value = 1;
  const right = input.poll();
  assert.equal(right.atlasMoveX, 1);
  assert.equal(right.atlasPage, 0, "D-pad moves the cursor rather than changing pages");
  key("keydown", "Delete"); key("keyup", "Delete");
  assert.equal(input.poll().clearMarker, true);
  assert.equal(input.poll().clearMarker, false);
  target.dispatchEvent(new Event("blur"));
  pad.buttons[1].value = 0;
  key("keydown", "KeyT");
  target.dispatchEvent(new Event("blur"));
  assert.equal(input.poll().atlas, false, "Blur clears a queued atlas request");
});

test('atlas information has its own keyboard/controller edge and cannot place a manual estimate',()=>{
  const target=new EventTarget();
  const pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
  Object.defineProperty(globalThis,'window',{value:target,configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
  const input=new Input();
  const key=(type:string,code:string)=>{const event=new Event(type);Object.defineProperty(event,'code',{value:code});target.dispatchEvent(event);};
  key('keydown','KeyF');key('keyup','KeyF');
  const keyboardAsk=input.poll();assert.equal(keyboardAsk.information,true);assert.equal(keyboardAsk.interact,false);assert.equal(input.poll().information,false);
  pad.buttons[8].value=1;
  const ask=input.poll();assert.equal(ask.information,true);assert.equal(ask.interact,false);
  assert.equal(input.poll().information,false);
  pad.buttons[8].value=0;input.poll();
  pad.buttons[0].value=1;
  const mark=input.poll();assert.equal(mark.interact,true);assert.equal(mark.information,false);
  key('keydown','KeyF');target.dispatchEvent(new Event('blur'));
  assert.equal(input.poll().information,false);
});

test('right-stick axes and captured mouse movement control view independently of driving and information',()=>{
  const target=new EventTarget();
  const pad={connected:true,mapping:'standard',axes:[0,0,1,-.5],buttons:Array.from({length:17},()=>({value:0}))};
  Object.defineProperty(globalThis,'window',{value:target,configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
  const input=new Input();const look=input.poll();
  assert.equal(look.lookX,1);assert.ok(look.lookY<0);assert.equal(look.steer,0);assert.equal(look.throttle,0);
  pad.buttons[11].value=1;const centred=input.poll();assert.equal(centred.resetLook,true);assert.equal(centred.information,false);
  assert.equal(input.poll().resetLook,false);
  const move=()=>{const event=new Event('mousemove');Object.defineProperties(event,{movementX:{value:80},movementY:{value:-20}});target.dispatchEvent(event);};
  move();assert.equal(input.poll().mouseX,0);
  input.setMouseCaptured(true);move();const mouse=input.poll();assert.equal(mouse.mouseX,80);assert.equal(mouse.mouseY,-20);assert.equal(input.poll().mouseX,0);
  move();target.dispatchEvent(new Event('blur'));assert.equal(input.poll().mouseX,0);
});


test('gear selection is a separate edge from braking and information',()=>{
  const target=new EventTarget();const pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
  Object.defineProperty(globalThis,'window',{value:target,configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
  const input=new Input();pad.buttons[6].value=1;
  const brake=input.poll();assert.equal(brake.brake,1);assert.equal(brake.shiftGear,false);assert.equal(brake.information,false);
  pad.buttons[1].value=1;assert.equal(input.poll().shiftGear,true);assert.equal(input.poll().shiftGear,false);
  pad.buttons[1].value=0;input.poll();
  for(const type of ['keydown','keyup']){const event=new Event(type);Object.defineProperty(event,'code',{value:'KeyR'});target.dispatchEvent(event);}
  assert.equal(input.poll().shiftGear,true);assert.equal(input.poll().shiftGear,false);
});

test('atlas zoom and pan work independently of marker movement and information',()=>{
  const target=new EventTarget(),pad={connected:true,mapping:'standard',axes:[0,0,.8,-.6],buttons:Array.from({length:17},()=>({value:0}))};
  Object.defineProperty(globalThis,'window',{value:target,configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
  const input=new Input();pad.buttons[7].value=.8;pad.buttons[6].value=.2;
  const actions=input.poll();assert.ok(Math.abs(actions.atlasZoom-.6)<1e-8);assert.ok(actions.atlasPanX>0);assert.ok(actions.atlasPanY<0);assert.equal(actions.atlasMoveX,0);assert.equal(actions.information,false);
  for(const type of ['keydown','keyup']){const event=new Event(type);Object.defineProperty(event,'code',{value:'Equal'});target.dispatchEvent(event);}
  assert.equal(input.poll().atlasZoomStep,1);assert.equal(input.poll().atlasZoomStep,0);
});

test('settings distinguish controller navigation/A from keyboard movement/Enter',()=>{
 const target=new EventTarget();Object.defineProperty(globalThis,'window',{value:target,configurable:true});
 const pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
 Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
 const input=new Input();
 const key=(type:string,code:string)=>{const e=new Event(type);Object.defineProperty(e,'code',{value:code});target.dispatchEvent(e);};
 for(const code of ['KeyW','KeyS','ArrowUp','ArrowDown']){
  key('keydown',code);input.poll();assert.equal(input.settingsInput.move,0);key('keyup',code);
 }
 pad.buttons[13].value=1;input.poll();assert.equal(input.settingsInput.move,1);
 pad.buttons[13].value=0;pad.buttons[0].value=1;assert.equal(input.poll().interact,true);assert.equal(input.settingsInput.confirm,true);
 input.poll();assert.equal(input.settingsInput.confirm,false);
 key('keydown','Enter');assert.equal(input.poll().interact,true);assert.equal(input.settingsInput.keyboardConfirm,true);assert.equal(input.settingsInput.confirm,false);
});

test('opening release guard includes unrelated keys, all controller axes and Start',()=>{
 const target=new EventTarget();
 Object.defineProperty(globalThis,'window',{value:target,configurable:true});
 const pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0}))};
 Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});
 const input=new Input();
 const send=(type:string,code:string)=>{const e=new Event(type);Object.defineProperty(e,'code',{value:code});target.dispatchEvent(e);};
 input.poll();assert.equal(input.allReleased,true);
 send('keydown','KeyZ');input.poll();assert.equal(input.allReleased,false);
 send('keyup','KeyZ');pad.axes[2]=.8;input.poll();assert.equal(input.allReleased,false);
 pad.axes[2]=0;pad.buttons[9].value=1;input.poll();assert.equal(input.allReleased,false);
 pad.buttons[9].value=0;input.poll();assert.equal(input.allReleased,true);
});

test('a key held across a map reload cannot confirm or drive through orphan repeats',()=>{
 const target=new EventTarget();
 Object.defineProperty(globalThis,'window',{value:target,configurable:true});
 Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[]},configurable:true});
 const input=new Input();input.context='menu';
 const send=(type:string,code:string,repeat=false)=>{const e=new Event(type);Object.defineProperties(e,{code:{value:code},repeat:{value:repeat}});target.dispatchEvent(e);};
 for(let i=0;i<3;i++){
  send('keydown','Enter',true);assert.equal(input.poll().interact,false);
  assert.equal(input.settingsInput.keyboardConfirm,false);assert.equal(input.allReleased,false);
 }
 send('keyup','Enter');input.poll();assert.equal(input.allReleased,true);
 send('keydown','Enter');assert.equal(input.poll().interact,true,'A new deliberate press confirms');
 send('keyup','Enter');input.context='driving';
 send('keydown','KeyW',true);assert.equal(input.poll().throttle,0);
 send('keyup','KeyW');send('keydown','KeyW');assert.equal(input.poll().throttle,1);
});

test('quick menu and atlas arrow taps survive between render frames without steering the car',()=>{
 const target=new EventTarget();
 Object.defineProperty(globalThis,'window',{value:target,configurable:true});
 Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[]},configurable:true});
 const input=new Input();
 for(const context of ['menu','atlas'] as const){input.context=context;
 for(const [code,axis,expected] of [['ArrowDown','atlasMoveY',1],['ArrowUp','atlasMoveY',-1],['ArrowRight','atlasMoveX',1],['ArrowLeft','atlasMoveX',-1]] as const){
  for(const type of ['keydown','keyup']){const e=new Event(type);Object.defineProperty(e,'code',{value:code});target.dispatchEvent(e);}
  const tap=input.poll();assert.equal(tap[axis],expected);assert.equal(tap.steer,0);assert.equal(tap.throttle,0);
  assert.equal(input.poll()[axis],0,'A tap is consumed once');
 }
 }
});

test('command hints follow the last-used device, not a merely connected controller (#150)',()=>{
  const target=new EventTarget();
  Object.defineProperty(globalThis,'window',{value:target,configurable:true});
  const buttons=Array.from({length:17},()=>({value:0,pressed:false,touched:false}));
  const pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons};
  let connected=true,blocked=false;
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>{if(blocked)throw new DOMException('blocked','SecurityError');return [connected?pad:null];}},configurable:true});
  const event=(type:string,init:Record<string,unknown>={})=>{const e=new Event(type);for(const [k,v] of Object.entries(init))Object.defineProperty(e,k,{value:v});target.dispatchEvent(e);};
  const input=new Input();
  input.poll();
  assert.equal(input.device,'Controller');
  assert.equal(input.hintDevice,'keyboard','a connected but unused pad leaves keyboard caps');
  buttons[3].value=1;input.poll();
  assert.equal(input.hintDevice,'controller','a button press switches within the frame');
  event('keydown',{code:'KeyF',repeat:false});
  assert.equal(input.hintDevice,'keyboard','a key press switches back');
  input.poll();
  assert.equal(input.hintDevice,'keyboard','a button still held from before does not switch again');
  buttons[3].value=0;buttons[7].value=1;input.poll();
  assert.equal(input.hintDevice,'controller','a newly pressed trigger does');
  event('mousemove',{movementX:0,movementY:0});
  assert.equal(input.hintDevice,'controller','a mouse event without movement does not');
  event('mousemove',{movementX:3,movementY:0});
  assert.equal(input.hintDevice,'keyboard','moving the mouse does');
  buttons[7].value=0;input.poll();
  pad.axes[2]=.3;input.poll();
  assert.equal(input.hintDevice,'keyboard','a resting or slightly drifting stick does not');
  pad.axes[2]=.9;input.poll();
  assert.equal(input.hintDevice,'controller','a stick pushed well past rest does');
  connected=false;input.poll();
  assert.equal(input.hintDevice,'keyboard','a disconnected controller shows keyboard caps');
  connected=true;input.poll();assert.equal(input.hintDevice,'controller');
  blocked=true;input.poll();
  assert.equal(input.hintDevice,'keyboard','a blocked gamepad always shows keyboard caps');
});

test('command hints read the current, possibly rebound, mapping (#150)',()=>{
  const bindings=structuredClone(defaultBindings);
  assert.deepEqual((['interact','requestFares','information','atlas','shiftGear'] as const).map(a=>commandHint(bindings,a,false)),['Enter','O','F','T','R']);
  assert.deepEqual((['interact','requestFares','information','atlas','shiftGear'] as const).map(a=>commandHint(bindings,a,true)),['A','D↓','View','Y','B']);
  bindings.requestFares={keys:['KeyH'],button:14};
  assert.equal(commandHint(bindings,'requestFares',false),'H');
  assert.equal(commandHint(bindings,'requestFares',true),'D←');
  assert.equal(commandHint(bindings,'steerLeft',true),undefined,'an action without a button shows no glyph');
  assert.equal(shortButtonNames.length,buttonNames.length);
});
