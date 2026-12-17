import {Traffic} from "../world/Traffic";
import {chooseStartPlace} from "./StartPlace";
import { DemoDriver, idleActions } from "./DemoDriver";
import { Opening } from "../ui/Opening";
import { StreamingWorld } from "../world/streaming/StreamingWorld";
import { SettingsPanel, readSettings, renderSize, isRetro } from "../presentation/Settings";
import { Sound, musicGain } from "../presentation/Sound";
import { Radio } from "../presentation/Radio";
import { BodyMotion } from "../presentation/Motion";
import { Retro } from "../presentation/Retro";
import { consumeOpeningRules, selectDistrict, type TownEntry } from "../world/load";
import { WebGLRenderer } from "three";
import { createCar } from "../driving/Car";
import { CockpitCamera } from "../driving/CockpitCamera";
import { Cockpit } from "../driving/Cockpit";
import { Input } from "../input/Input";
import { createNavigation } from "../navigation/Navigation";
import { createParking } from "../navigation/Parking";
import { createMission } from "../mission/Mission";
import { createWorld } from "../world/World";
import { createHud, type FareChoice, type Screen } from "../ui/Hud";
import { District, inRect } from "../world/district";
import {PassengerPresence} from '../world/People';
import {ControlsPanel} from '../input/ControlsPanel';
import {firstFarePilot,firstFareStart} from '../mission/FirstFare';
import {OpeningRecord,type OpeningMode} from './OpeningRecord';
import {decodeSave,mapDataVersion,mapSignature,MapVersionError,saveKey,SAVE_VERSION,type SaveData} from './Save';
export function createGame(context:District,towns:readonly Pick<TownEntry,"id"|"name"|"hidden">[]=[{id:context.district.id,name:context.district.name}]){
const {district}=context;
const visibleTowns=towns.filter(t=>!t.hidden);
const {Car}=createCar(context);
const {directionHint,locationHint}=createNavigation(context);
const {Parking}=createParking(context);
const {Mission}=createMission(context);
const makeWorld=()=>district.streaming?new StreamingWorld(context):new (createWorld(context).World)();
const {Hud}=createHud(context,visibleTowns);
/** A shift handed from one region to its neighbour across a gateway, read once by the next game (#112). */
const CROSSING_KEY='cerea-crossing';
class Game {
  private readonly timingPanel=context.profile.enabled?document.createElement("pre"):undefined;
  private timingRefresh=0;
  private readonly sound = new Sound();
  private readonly radio = new Radio();
  private readonly motion = new BodyMotion();
  private readonly settings = readSettings();
  private settingsPanel!: SettingsPanel;
  private readonly retro = new Retro();
  private readonly renderer = new WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  private readonly world = makeWorld();
  private readonly people = new PassengerPresence(context,this.world.scene,this.world.collisionIndex);
  private readonly streamStatus=document.createElement("div");
  private readonly car = new Car();
  private readonly traffic=district.taxi?.endless?new Traffic(context,this.world.scene,this.world.collisionIndex):undefined;
  private get collisionSource(){return this.traffic?.collisionSource??this.world.collisionIndex;}
  private readonly cockpit = new CockpitCamera(this.world.frame);
  private readonly interior = new Cockpit(this.world.scene);
  private readonly input = new Input();
  private controlsPanel!:ControlsPanel;
  private continueButton!:HTMLButtonElement;
  private focusWorldChoice=false;
  private saveButton!:HTMLButtonElement;
  private saveStatus!:HTMLElement;
  private mainScreenButton!:HTMLButtonElement;
  /** Leaving a shift for the main screen takes a second, confirming press (#85). */
  private leavePending=false;
  /** A gateway crossing arms only after the car has been clear of every gateway, so arriving cannot bounce back (#112). */
  private gatewayArmed=false;
  private savedThisPause=false;
  private hasStarted=false;
  private restButton?:HTMLButtonElement;
  private sleepUntil=0;
  private lastBotRestElapsed=-Infinity;
  private readonly restOverlay=document.createElement('div');
  private readonly parking = new Parking();
  private readonly mission = new Mission();
  private readonly hud: InstanceType<typeof Hud>;
  private screen: Screen = "briefing";
  private opening?:Opening;
  private demo?:DemoDriver;
  private nextDemoRelocation=3;
  private demoTown?:string;
  private previousTime = 0;
  private accumulator = 0;
  private atlasRendered=false;
  private districtSwitchReady = false;
  private ignorePauseUntil = 0;
  private missionRevision = -1;
  private waitForDrivingRelease = false;
  /** Fare list: selected identity, and whether its opening presses have been released. */
  private fareSelection = -1;
  private fareBoardReady = false;
  private fareMoveDelay = 0;
  private fareMoveDirection = 0;
  /** How the next fresh session begins: the normal opening or the optional first local fare (#135). */
  private startMode:OpeningMode='standard';
  /** Playtest timings for this fresh session's opening; none after loading a save. */
  private openingRecord?:OpeningRecord;
  private openingStatus!:HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.renderer.setPixelRatio(1);
    this.renderer.domElement.id = "viewport";
    this.renderer.domElement.tabIndex = -1;
    this.renderer.domElement.setAttribute(
      "aria-label",
      `First-person view of ${district.name}`,
    );
    root.append(this.renderer.domElement);
    this.restOverlay.id='rest-overlay';this.restOverlay.hidden=true;this.restOverlay.textContent='Resting · 8 hours';this.restOverlay.setAttribute('role','status');root.append(this.restOverlay);
    this.streamStatus.id="stream-status";this.streamStatus.hidden=true;this.streamStatus.setAttribute("role","status");root.append(this.streamStatus);
    if(this.timingPanel){this.timingPanel.id="performance-stats";this.timingPanel.setAttribute("aria-label","CPU profiling timings");root.append(this.timingPanel);}
    this.hud = new Hud(root, () => {if(this.screen==='briefing')this.startMode='standard';this.activate();}, () => this.requestInformation(),(choice,id)=>this.chooseFare(choice,id),()=>this.hasSavedGame(),()=>this.load(),()=>this.beginFirstFare());
    let heardVolume=this.settings.volume;
    this.settingsPanel=new SettingsPanel(this.settings,()=>{this.resize();this.world.setDetail(this.settings.detail);
      // Changing the volume plays a short check tone, even on the paused screens.
      if(this.settings.volume!==heardVolume){heardVolume=this.settings.volume;this.sound.preview(heardVolume);}},this.radio.available);
    this.controlsPanel=new ControlsPanel(this.input.bindings);
    if(this.radio.available){
      this.settingsPanel.addAction('Choose music folder…',()=>{void this.radio.choose().then(()=>{if(this.radio.playable)this.settingsPanel.apply({radio:true,radioSource:'folder'});});});
      this.settingsPanel.addAction('Previous track',()=>this.radio.previous());
      const radioStatus=document.createElement('p');radioStatus.setAttribute('role','status');radioStatus.className='save-status radio-status';
      this.settingsPanel.addAction('Next track',()=>this.radio.next()).after(radioStatus);
      this.radio.onChange=()=>{radioStatus.textContent=this.radio.message;};this.radio.onChange();
      void this.radio.load();
    }
    this.settingsPanel.addAction('Change controls',()=>this.controlsPanel.open());
    if(this.mission.endless)this.restButton=this.settingsPanel.addAction('Rest for 8 hours',()=>this.rest());
    this.saveButton=this.settingsPanel.addAction(this.mission.endless?'Save game':'Save shift',()=>this.save());
    this.continueButton=this.settingsPanel.addAction(this.mission.endless?'Continue saved game':'Continue saved shift',()=>this.load());
    this.mainScreenButton=this.settingsPanel.addAction('Main screen',()=>this.leaveForMainScreen());
    this.saveStatus=document.createElement('p');this.saveStatus.setAttribute('role','status');this.saveStatus.className='save-status';
    this.saveButton.parentElement!.append(this.saveStatus);
    this.openingStatus=document.createElement('p');this.openingStatus.className='opening-record';this.openingStatus.hidden=true;
    this.saveButton.parentElement!.append(this.openingStatus);
    this.world.setDetail(this.settings.detail);
    this.renderer.domElement.addEventListener("click", () => {
      if(this.opening||this.screen!=="running" || document.pointerLockElement===this.renderer.domElement)return;
      try { const result=this.renderer.domElement.requestPointerLock(); result?.catch(()=>this.hud.setHint("Mouse look could not capture the pointer. Click the windshield again to look around.")); }
      catch { this.hud.setHint("Click the windshield to look around with the mouse."); }
    });
    document.addEventListener("pointerlockchange", () => {
      const captured=document.pointerLockElement===this.renderer.domElement;
      if(captured&&this.screen!=="running") {this.releaseMouseLook();return;}
      this.input.setMouseCaptured(captured);
      if(!captured&&this.screen==="running") {this.pause();this.ignorePauseUntil=performance.now()+250;}
    });
    window.addEventListener("pointerdown",()=>this.sound.unlock());
    window.addEventListener("keydown",()=>this.sound.unlock());
    window.addEventListener("pagehide",()=>{this.openingRecord?.end();this.renderer.setAnimationLoop(null);this.traffic?.dispose();this.opening?.dispose();this.sound.dispose();this.world.dispose();},{once:true});
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.watchPixelRatio();
    window.addEventListener("blur", () => this.pause());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.pause();
    });
    this.renderer.domElement.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.pause();
      this.hud.setHint(
        "Graphics context interrupted. Restart the application to continue.",
      );
    });
    this.cockpit.update(1, this.car, 0);
    this.arriveFromCrossing();
    if(!this.hasStarted){
      const rules=consumeOpeningRules();
      if(district.taxi?.endless){const place=chooseStartPlace(context);this.car.reset(place);this.demoTown=place.townId;this.hud.forgetAtlasMarker(this.car);this.world.updateFrame(this.car);this.cockpit.update(1,this.car,0);}
      if(!rules)this.demo=new DemoDriver(context);
      this.opening=new Opening(root,context,this.input.bindings,rules);this.screen=rules?'briefing':'running';
    }
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  private resize() {
    this.atlasRendered=false;
    const width = window.innerWidth,
      height = window.innerHeight;
    const ratio=window.devicePixelRatio||1,gl=this.renderer.getContext();
    const limit=Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),this.renderer.capabilities.maxTextureSize,...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    const size=renderSize(width,height,this.pictureMode,ratio,limit);
    this.renderer.setSize(size.width,size.height,false);
    this.renderer.domElement.classList.toggle('pixel-picture',isRetro(this.pictureMode));this.renderedPicture=this.pictureMode;
    // Report what the browser actually allocated, which can be less than requested.
    this.settingsPanel.showPicture(gl.drawingBufferWidth,gl.drawingBufferHeight,Math.round(width*ratio),Math.round(height*ratio));
    this.cockpit.camera.aspect = width / height;
    this.cockpit.camera.updateProjectionMatrix();
  }

  private renderedPicture='';
  private get pictureMode(){return this.opening?.state==='demo'?'high':this.settings.resolution;}

  /** Moving between displays can change the pixel ratio without a window resize. */
  private watchPixelRatio(){
    matchMedia(`(resolution: ${window.devicePixelRatio||1}dppx)`).addEventListener("change",()=>{this.resize();this.watchPixelRatio();},{once:true});
  }

  private pause() {
    if(this.opening)return;
    if (this.screen === "running" || this.screen === "atlas" || this.screen==='fares') {
      this.screen = "paused";
      this.accumulator = 0;
      // The log matches the pause menu's record line from the moment it opens (#145).
      this.openingRecord?.store();
      this.releaseMouseLook();
    }
  }

  private releaseMouseLook() {
    this.input.setMouseCaptured(false);
    if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();
  }

  private activate() {
    if(this.opening){this.opening.activate();return;}
    if (this.screen === "running") return;
    if(this.screen === "atlas")this.waitForDrivingRelease=true;
    if (this.screen === "briefing" || this.screen === "result") {
      this.hasStarted=true;this.sleepUntil=0;if(this.restOverlay)this.restOverlay.hidden=true;this.traffic?.clear();
      const pilot=this.startMode==='first-fare'?firstFarePilot(context):undefined;
      this.startMode='standard';
      const startPlace=pilot?firstFareStart(context,pilot):district.taxi?.endless?chooseStartPlace(context):undefined;
      this.car.reset(startPlace);
      this.parking.reset();
      this.mission.reset();
      if(pilot)this.mission.beginFirstFare();
      else if(this.mission.taxiMode){
        try{
          const [pickupId,destinationId]=(localStorage.getItem(`cerea-last-opening-${district.id}`)??'').split('/');
          if(pickupId&&destinationId)this.mission.avoidOpening({passenger:'',pickupId,destinationId});
        }catch{/* Dispatch still works without persistent browser storage. */}
      }
      this.hud.resetAtlasNotes();
      if(startPlace){this.hud.forgetAtlasMarker(this.car);this.mission.notice=`Starting at ${startPlace.name}. ${this.mission.notice}`;}
      this.openingRecord?.end();
      this.openingRecord=this.mission.taxiMode?new OpeningRecord(pilot?'first-fare':'standard',district.id,this.mission):undefined;
      this.cockpit.reset();
      this.motion.reset();
      this.hud.setHint(this.mission.notice);
      this.cockpit.update(1, this.car, 0);
    }
    this.sound.unlock();
    this.screen = "running";
    this.waitForDrivingRelease=true;
    this.accumulator = 0;
    this.renderer.domElement.focus({ preventScroll: true });
  }

  /** Optional pilot opening from the briefing: same activation path as Begin game. */
  private beginFirstFare(){
    if(this.screen!=='briefing'||!this.mission.firstFareAvailable)return;
    this.startMode='first-fare';this.activate();
  }

  /** Deliberate stopped request: shows the waiting list, or issues one. Never automatic. */
  private requestFares(worldReady:boolean){
    if(!this.mission.taxiMode||this.mission.finished)return;
    if(this.mission.hasRide){this.hud.setHint(`You already have a fare: ${this.mission.objective}`);return;}
    if(!this.parking.stopped||this.car.speed!==0){this.hud.setHint('Come to a complete stop before requesting fares.');return;}
    if(!worldReady){this.hud.setHint('Scenery is still loading. Request fares once it is ready.');return;}
    if(!this.mission.requestFares(this.car))return;
    if(this.mission.fareBoard[0]?.id===0&&!this.mission.firstFareActive)try{const first=this.mission.fareBoard[0];localStorage.setItem(`cerea-last-opening-${district.id}`,`${first.pickupId}/${first.destinationId}`);}catch{/* Optional variety only. */}
    this.openFareBoard();
  }

  private openFareBoard(){
    this.screen='fares';this.fareSelection=this.mission.fareBoard[0]?.id??-1;this.fareBoardReady=false;this.fareMoveDelay=0;this.fareMoveDirection=0;
    this.accumulator=0;this.releaseMouseLook();this.hud.setFareSelection(this.fareSelection);this.hud.refresh();
  }

  private closeFareBoard(message:string){
    this.screen='running';this.waitForDrivingRelease=true;this.accumulator=0;this.hud.setHint(message);
    this.renderer.domElement.focus({preventScroll:true});
  }

  private chooseFare(choice:FareChoice,id=this.fareSelection){
    if(this.screen!=='fares')return;
    if(choice==='select'){if(this.mission.fareBoard.some(o=>o.id===id)){this.fareSelection=id;this.hud.setFareSelection(id);}return;}
    if(choice==='refresh'){this.mission.refreshFares(this.car);this.fareSelection=this.mission.fareBoard[0]?.id??-1;this.hud.setFareSelection(this.fareSelection);this.hud.refresh();return;}
    if(choice==='close'){this.closeFareBoard('Fare list closed; nothing accepted.');return;}
    if(this.mission.acceptFare(id))this.closeFareBoard(this.mission.notice);
  }

  private updateFareBoard(dt:number,actions:ReturnType<Input['poll']>){
    // Presses carried over from driving must be released before the list responds.
    if(!this.fareBoardReady){if(!this.input.menuHeld)this.fareBoardReady=true;if(actions.pause)this.pause();return;}
    if(actions.pause){this.pause();return;}
    if(actions.declineOffer){this.chooseFare('close');return;}
    if(actions.refreshFares){this.chooseFare('refresh');return;}
    if(actions.interact){this.chooseFare('accept');return;}
    this.fareMoveDelay=Math.max(0,this.fareMoveDelay-dt);
    const move=Math.abs(actions.atlasMoveY)>.5?Math.sign(actions.atlasMoveY):0;
    if(move!==this.fareMoveDirection)this.fareMoveDelay=0;
    this.fareMoveDirection=move;
    if(move&&this.fareMoveDelay===0){
      const ids=this.mission.fareBoard.map(o=>o.id),index=ids.indexOf(this.fareSelection);
      this.chooseFare('select',ids[Math.max(0,Math.min(ids.length-1,index+move))]);this.fareMoveDelay=.25;
    }
  }

  private save(){
    if(this.opening||!this.hasStarted||this.mission.finished)return;
    let text:string;
    try{
      const {x,z,heading,speed,gear,steering,collisions}=this.car;
      const value:SaveData={version:SAVE_VERSION,district:district.id,map:mapSignature(context),dataVersion:mapDataVersion(context),savedAt:new Date().toISOString(),
        car:{x,z,heading,speed,gear,steering,collisions},unsafeStops:this.parking.unsafeStops,mission:this.mission.snapshot(),atlas:this.hud.saveAtlas()};
      text=JSON.stringify(value);
      decodeSave(context,text);
    }catch{
      this.saveStatus.textContent='Save failed. The current game data could not be validated. The previous save has been kept.';
      return;
    }
    try{
      localStorage.setItem(saveKey(context),text);
      this.saveStatus.textContent=`Saved ${this.mission.clockText}. ${this.mission.endless?"A new game":"A new shift"} keeps this save until you save again.`;this.savedThisPause=true;
    }catch{this.saveStatus.textContent='Save failed. Storage is unavailable or full; the previous save has been kept.';}
  }

  private get sleeping(){return performance.now()<(this.sleepUntil??0);}
  private get demoRestPending(){return this.mission.endless&&this.opening?.state==='demo'&&!this.mission.hasRide&&this.mission.completedFares>=2&&(this.mission.clockHours>=22||this.mission.clockHours<5)&&this.mission.totalElapsed-this.lastBotRestElapsed>12*3600/district.taxi!.clockRate;}
  private rest(demo=false){
    if(!this.mission.endless||(!demo&&(!this.hasStarted||this.screen!=='paused'))||!this.parking.stopped||this.car.speed!==0||this.mission.hasRide||this.sleeping)return;
    if(!this.mission.rest(8))return;
    if(this.restOverlay)this.restOverlay.hidden=false;this.traffic?.clear();this.demo?.relocated();
    this.sleepUntil=performance.now()+1500;this.lastBotRestElapsed=this.mission.totalElapsed;this.accumulator=0;
    this.waitForDrivingRelease=!this.opening;this.savedThisPause=false;this.leavePending=false;
    if(this.mainScreenButton)this.mainScreenButton.textContent='Main screen';
    this.saveStatus.textContent=`Rested 8 hours. It is ${this.mission.clockText}.`;
  }

  private get demoJumpPending(){return new Set(district.taxi?.stops.map(s=>s.townId)??[]).size>1&&this.opening?.state==='demo'&&!this.mission.hasRide&&this.mission.boarding===0&&this.mission.completedFares>=this.nextDemoRelocation;}

  /** Demo-only showcase jump after three paid jobs; never moves a player's car or a booked passenger. */
  private relocateDemo(){
    if(!this.demoJumpPending||!this.demo||this.mission.departure)return;
    const currentStop=district.taxi!.stops.find(stop=>inRect(this.car,context.parkingZones.find(b=>b.id===stop.bayId)!,1.1));
    const place=chooseStartPlace(context,Math.random,currentStop?.townId??this.demoTown),collisions=this.car.collisions,unsafeStops=this.parking.unsafeStops;
    this.car.reset(place);this.car.collisions=collisions;this.parking.reset();this.parking.unsafeStops=unsafeStops;
    this.demoTown=place.townId;this.nextDemoRelocation=this.mission.completedFares+3;this.demo.relocated();
    this.cockpit.reset();this.motion.reset();this.world.updateFrame(this.car);this.cockpit.update(1,this.car,0);
    this.hud.setHint(`Demo moved to ${place.name}. Earnings and completed fares are retained.`);
  }

  /** Region gateways (#112): reaching one with no fare booked carries the shift into the neighbouring region. */
  private checkGateways(){
    if(this.opening)return;
    const gateways=district.gateways??[];if(!gateways.length)return;
    const near=gateways.map(gateway=>({gateway,distance:Math.hypot(this.car.x-context.nodeById(gateway.nodeId).x,this.car.z-context.nodeById(gateway.nodeId).z)})).sort((a,b)=>a.distance-b.distance)[0];
    if(!this.gatewayArmed){if(near.distance>40)this.gatewayArmed=true;return;}
    if(near.distance>7)return;
    const next=towns.find(town=>town.id===near.gateway.to);
    this.gatewayArmed=false;
    if(!next){this.hud.setHint('The road continues into a region this game does not have.');return;}
    if(this.mission.hasRide||this.mission.boarding>0){this.hud.setHint(`The road continues to ${next.name}. Finish the fare before leaving this region.`);return;}
    const m=this.mission.snapshot(),{x,z,heading,speed,gear}=this.car;
    try{localStorage.setItem(CROSSING_KEY,JSON.stringify({version:1,from:district.id,to:next.id,nodeId:near.gateway.nodeId,savedAt:Date.now(),car:{x,z,heading,speed,gear},
      mission:{elapsed:m.elapsed,totalElapsed:m.totalElapsed,earningsCents:m.earningsCents,bonusEarnedCents:m.bonusEarnedCents,receipts:m.receipts,directionRequests:m.directionRequests,randomState:m.randomState}}));}
    catch{this.hud.setHint(`The road continues to ${next.name}, but the shift cannot be carried there: storage is unavailable.`);return;}
    this.screen='paused';this.accumulator=0;
    selectDistrict(towns,next.id);
  }

  /** Arriving through a gateway: the shift's clock, earnings and receipts carry on; fares, the fare list and the marker start fresh. */
  private arriveFromCrossing(){
    let record:any;
    try{const text=localStorage.getItem(CROSSING_KEY);localStorage.removeItem(CROSSING_KEY);record=text?JSON.parse(text):undefined;}catch{return;}
    if(!record||record.version!==1||record.to!==district.id||record.from===district.id||!(Date.now()-record.savedAt<10*60*1000))return;
    const gateway=district.gateways?.find(entry=>entry.nodeId===record.nodeId);if(!gateway)return;
    try{
      this.mission.reset();
      // The notice is what the HUD shows for the shift, so the arrival message lives there.
      this.mission.restore({...this.mission.snapshot(),...record.mission,state:'active',
        notice:`Entered ${district.name}. Fares here start a new list, and the atlas has no marked position until you ask for information. Free driving. Stop and request fares.`});
    }catch{this.mission.reset();return;}
    const node=context.nodeById(gateway.nodeId),road=(context.adjacency.get(gateway.nodeId)??[])[0];
    const inner=context.nodeById(road.a===gateway.nodeId?road.b:road.a),length=Math.hypot(inner.x-node.x,inner.z-node.z)||1;
    const step=Math.min(8,length/2),car=record.car;
    this.car.reset();
    Object.assign(this.car,{x:node.x+(inner.x-node.x)/length*step,z:node.z+(inner.z-node.z)/length*step,
      heading:Number.isFinite(car?.heading)?car.heading:Math.atan2(inner.x-node.x,-(inner.z-node.z)),speed:Number.isFinite(car?.speed)?car.speed:0,gear:car?.gear==='R'?'R':'D'});
    this.parking.reset();this.parking.update(0,this.car,this.car.speed);
    this.hud.forgetAtlasMarker();this.world.updateFrame(this.car);
    this.cockpit.reset();this.motion.reset();this.cockpit.update(1,this.car,0);
    this.hasStarted=true;this.gatewayArmed=false;this.screen='running';this.accumulator=0;this.waitForDrivingRelease=true;
  }

  /** Back to the main screen to choose another district. The manual save is never touched; unsaved progress is lost after confirming. */
  private leaveForMainScreen(){
    if(this.screen!=='paused'||!this.hasStarted)return;
    if(!this.leavePending){
      this.leavePending=true;this.mainScreenButton.textContent=this.mission.endless?'Confirm: leave game':'Confirm: leave shift';
      this.saveStatus.textContent=`${this.savedThisPause||this.mission.finished?`Nothing is lost: your ${this.mission.endless?'game':'shift'} is saved.`:'Progress since your last save will be lost.'} Choose again to leave for the main screen, or resume to keep driving.`;
      return;
    }
    if(!visibleTowns.some(t=>t.id===district.id)){
      selectDistrict(visibleTowns,visibleTowns[0].id,true);
      return;
    }
    this.hasStarted=false;this.leavePending=false;this.savedThisPause=false;
    this.mainScreenButton.textContent='Main screen';this.saveStatus.textContent='';
    this.sleepUntil=0;this.traffic?.clear();
    this.mission.reset();this.parking.reset();this.openingRecord?.end();this.openingRecord=undefined;this.startMode='standard';
    this.hud.resetAtlasNotes();
    this.opening=new Opening(this.root,context,this.input.bindings,true);
    this.focusWorldChoice=true;
    this.screen='briefing';this.accumulator=0;
  }

  private hasSavedGame(){
    try{return localStorage.getItem(saveKey(context))!==null;}catch{return false;}
  }

  private load(){
    const status=this.screen==='briefing'?document.querySelector<HTMLElement>('.briefing-save-status')??this.saveStatus:this.saveStatus;
    try{
      const text=localStorage.getItem(saveKey(context));
      if(!text){status.textContent=this.mission.endless?'No saved game for this map yet.':'No saved shift for this district yet.';return;}
      const value=decodeSave(context,text);this.sleepUntil=0;if(this.restOverlay)this.restOverlay.hidden=true;this.traffic?.clear();
      if(this.opening){this.opening.dispose();this.opening=undefined;this.demo=undefined;}
      this.mission.restore(value.mission);Object.assign(this.car,value.car);this.openingRecord?.end();this.openingRecord=undefined;
      this.parking.reset();this.parking.unsafeStops=value.unsafeStops;this.parking.update(0,this.car,this.car.speed);
      this.hud.restoreAtlas(value.atlas);this.world.updateFrame(this.car);
      this.cockpit.reset();this.motion.reset();this.cockpit.update(1,this.car,0);
      this.hasStarted=true;this.screen='paused';this.accumulator=0;this.waitForDrivingRelease=true;this.releaseMouseLook();
      this.saveStatus.textContent=`Loaded ${this.mission.clockText}. Paused.`;this.savedThisPause=true;
    }catch(error){
      status.textContent=error instanceof MapVersionError
        ?`This save is for version ${error.saved} of the ${district.name} map; this game has version ${error.current}, so it cannot be loaded. The save and your current shift are kept.`
        :'Could not load this save: it is unavailable, damaged or belongs to an older map. Your current shift and stored save have been kept.';
    }
  }

  /** Dashboard sound state: level or mute, whether the platform is blocking audio, and the radio. */
  private soundStatus(folderRadio:boolean){
    const state=this.sound.state,volume=this.settings.volume;
    const sound=state==='unavailable'?'SOUND UNAVAILABLE':volume===0?'SOUND MUTED':state==='waiting'?'SOUND BLOCKED · CLICK OR PRESS A KEY':`SOUND ${Math.round(volume*100)}%`;
    const radio=!this.settings.radio?'RADIO OFF':folderRadio&&this.radio.playable?`RADIO ${this.radio.summary}`:'RADIO TUNE';
    return {text:`${sound} · ${radio}`,warn:state==='waiting'||state==='unavailable'};
  }

  private requestInformation() {
    if(this.opening)return;
    if (this.screen !== "running" && this.screen !== "atlas") return;
    if (this.mission.recordDirectionRequest(this.parking.stopped, this.parking.legal)) {
      const target=this.mission.target;
      const message = target ? directionHint(this.car, this.car.heading, target) : `${locationHint(this.car, this.car.heading)} No fare booked.`;
      this.hud.setHint(message);
      this.hud.confirmAtlasPosition(this.car, this.parking.zone);
      this.hud.setAtlasInformation(message);
      if(this.openingRecord?.help('information'))this.openingRecord.store();
    } else this.hud.setHint("Come to a complete stop first, then ask again.");
  }

  private frame(time: number) {
    const dt = this.previousTime
      ? Math.min((time - this.previousTime) / 1000, 0.1)
      : 0;
    this.previousTime = time;
    this.world.beginFrame();
    this.input.context=this.opening?'menu':this.screen==='atlas'?'atlas':this.screen==='running'?'driving':'menu';
    let actions = this.input.poll();
    if(this.opening){
      if(this.opening.update(dt,actions,this.input.allReleased)){
        this.opening.dispose();this.opening=undefined;this.demo=undefined;
        this.screen='briefing';this.activate();actions=idleActions();
      }else{
        this.screen=this.opening.state==='demo'?'running':'briefing';
        // Once Start is pressed, autonomous control has no remaining owner.
        if(this.opening.state!=='demo')this.demo=undefined;
        const ready=!(this.world instanceof StreamingWorld)||this.world.readyAt(this.car);
        if(this.opening.state==='demo'){
          if(this.demoJumpPending||this.demoRestPending){actions={...idleActions(),brake:1};this.demo!.activity='Waiting for passenger exit before a town jump';}
          else actions=ready&&!this.sleeping?this.demo!.update(dt,this.car,this.parking,this.mission,this.collisionSource):idleActions();
        }
        else if(this.opening.state==='waiting')actions=idleActions();
      }
    }
    if(this.sleeping)actions=idleActions();
    if(this.restOverlay)this.restOverlay.hidden=!this.sleeping;
    const menu=this.input.settingsInput;
    const editing=this.controlsPanel.visible;
    if(!this.sleeping)this.controlsPanel.update(dt,this.input.currentPad);
    if(editing){actions.interact=false;actions.pause=false;actions.atlasPage=0;}
    this.continueButton.hidden=this.screen==='briefing';
    const worldChoice=!editing&&this.opening?.state==='rules'&&this.opening.navigateRules(dt,actions,menu.move,menu.keyboardConfirm);
    if(worldChoice)actions.interact=false;
    if(this.settingsPanel.update(!this.sleeping&&!editing&&(this.screen==="briefing"||this.screen==="paused"),dt,worldChoice?0:menu.move,worldChoice?false:menu.confirm)&&!menu.keyboardConfirm)actions.interact=false;
    this.saveButton.disabled=!this.hasStarted||this.mission.finished||this.sleeping;
    if(this.restButton)this.restButton.disabled=!this.hasStarted||!this.parking.stopped||this.car.speed!==0||this.mission.hasRide||this.sleeping;
    this.mainScreenButton.disabled=this.screen!=='paused'||!this.hasStarted;
    if(this.screen!=='paused'){this.savedThisPause=false;if(this.leavePending){this.leavePending=false;this.mainScreenButton.textContent='Main screen';}}
    if(this.screen==='running'&&this.waitForDrivingRelease&&this.input.drivingReleased===false){
      actions.interact=false;actions.information=false;actions.atlas=false;actions.reminder=false;actions.requestFares=false;actions.radioNext=false;actions.shiftGear=false;actions.glance=0;actions.resetLook=false;
    }
    if (this.screen === "briefing" && actions.glance === 0) this.districtSwitchReady = true;
    if (this.screen === "briefing" && this.districtSwitchReady && actions.atlasPage) {
      this.districtSwitchReady = false;
      const index=visibleTowns.findIndex((map)=>map.id===district.id);
      if(visibleTowns.length>1)selectDistrict(visibleTowns,visibleTowns[(index+visibleTowns.length+Math.sign(actions.atlasPage))%visibleTowns.length].id,true);
      return;
    }
    if (!this.opening&&this.input.controllerDisconnected) {
      this.pause();
      this.hud.setHint("Controller disconnected. Reconnect it, or use the keyboard, and resume when ready.");
    }
    if (this.screen === "running" && !this.input.controllerDisconnected && !this.waitForDrivingRelease && actions.shiftGear) {
      if (this.mission.boarding>0) this.hud.setHint(`${this.mission.passenger} is getting in. Stay stopped.`);
      else if (this.parking.stopped && actions.throttle < .1 && this.car.shiftGear())
        this.hud.setHint(`${this.car.gear === "R" ? "Reverse" : "Forward"} selected. The accelerator drives in this direction; the brake only brakes.`);
      else this.hud.setHint('Stop fully and release the accelerator before switching forward / reverse.');
    }
    const readyForFares=!(this.world instanceof StreamingWorld)||this.world.readyAt(this.car);
    if(this.screen==='fares'){
      if(!this.input.controllerDisconnected)this.updateFareBoard(dt,actions);
    } else if (this.screen === "atlas") {
      if (actions.atlas || actions.back || actions.pause) this.activate();
      else {
        if (actions.atlasPage) this.hud.turnAtlasPage(actions.atlasPage);
      this.hud.controlAtlasView(dt,actions.atlasZoom,actions.atlasZoomStep,actions.atlasPanX,actions.atlasPanY,actions.resetLook,actions.atlasMoveY);
        this.hud.moveAtlasCursor(dt, actions.atlasMoveX, actions.atlasMoveY);
        if (actions.information) this.requestInformation();
        else if (actions.interact) this.hud.placeAtlasMarker();
        if (actions.clearMarker) this.hud.removeAtlasMarker();
      }
    } else if ((!this.opening||this.opening.state==='rules')&&!this.input.controllerDisconnected) {
      if (actions.pause && performance.now() >= this.ignorePauseUntil) {
        if (this.screen !== "running") this.activate();
        else this.pause();
      }
      if (actions.interact) {
        if(this.screen !== "running")this.activate();
        else if(this.mission.taxiMode) {
          const target=this.mission.target;
          if(this.mission.boarding>0)this.hud.setHint(`${this.mission.passenger} is getting in. Stay stopped.`);
          else if(!target)this.hud.setHint('No passenger booked. Stop and request fares to see what is available.');
          else if(!this.mission.serveAtStop(this.car,this.parking.stopped))this.hud.setHint(`Stop in ${target.bay.name} at ${target.name} to ${this.mission.taxiStage === "pickup" ? "collect" : "drop off"} ${this.mission.passenger}.`);
        }
      }
      if (actions.information) this.requestInformation();
      if (actions.requestFares && this.screen === "running") this.requestFares(readyForFares);
      // Track changes show on the dashboard only, so they never replace an information message.
      if (actions.radioNext && this.screen === "running" && this.settings.radio && this.settings.radioSource==='folder') this.radio.next();
      if (actions.reminder && this.screen === "running") {
        this.hud.remindMission(this.mission);
      }
      if (actions.atlas && this.screen === "running") {
        if (this.parking.stopped && this.car.speed === 0) {
          this.hud.prepareAtlas(this.car);
          if(this.openingRecord?.help('atlas'))this.openingRecord.store();
          this.screen = "atlas";
          this.accumulator = 0;
          this.releaseMouseLook();
        } else {
          this.hud.setHint('Come to a complete stop before opening the atlas.');
        }
      }
    }
    this.world.updateFrame(this.car);
    const worldReady=!(this.world instanceof StreamingWorld)||this.world.readyAt(this.car);
    this.streamStatus.hidden=worldReady||this.screen!=="running";
    this.streamStatus.textContent=this.world instanceof StreamingWorld&&this.world.stream.recovering?'Scenery load interrupted. Retrying automatically… time is paused. Restart the application if it persists.':'Loading scenery… simulation time is paused.';
    if(this.screen==="running"&&!worldReady)this.accumulator=0;
    if (this.screen === "running"&&worldReady&&!this.sleeping) {
      if(this.waitForDrivingRelease&&actions.throttle<.1&&actions.brake<.1&&(this.input.drivingReleased??true))this.waitForDrivingRelease=false;
      // The taxi stays put while a passenger walks to it and gets in.
      const driving=this.waitForDrivingRelease||this.mission.boarding>0?{...actions,throttle:0,brake:0,steer:0,handbrake:false}:actions;
      this.accumulator += dt;
      // Fixed 60 Hz simulation keeps handling consistent across render rates.
      while (this.accumulator >= 1 / 60) {
        const physicsStart=context.profile.start();
        this.car.unlimited=this.settings.unlimitedSpeed;
        this.traffic?.update(1 / 60,this.car);
        this.car.update(1 / 60, driving, this.collisionSource);
        this.parking.update(1 / 60, this.car, this.car.speed);
        this.mission.update(1 / 60, this.car, this.parking.stopped);
        context.profile.end("physics-step",physicsStart);
        this.accumulator -= 1 / 60;
        if (this.mission.finished&&!this.opening) {
          this.screen = "result";
          this.accumulator = 0;
          this.releaseMouseLook();
          break;
        }
      }
      this.world.updateFrame(this.car);
      this.cockpit.update(dt, this.car, actions.glance, actions);
      if(this.screen==='running'){this.checkGateways();if(this.demoRestPending&&!this.mission.departure)this.rest(true);else this.relocateDemo();}
    }
    if(this.openingRecord&&!this.opening&&this.hasStarted){
      if((this.screen==='running'||this.screen==='atlas'||this.screen==='fares')&&!this.sleeping)this.openingRecord.tick(dt);
      if(this.openingRecord.observe(this.mission))this.openingRecord.store();
    }
    if(this.openingStatus){
      this.openingStatus.hidden=!this.openingRecord||this.screen!=='paused';
      if(this.openingRecord&&this.screen==='paused'){const text=this.openingRecord.summary();if(this.openingStatus.textContent!==text)this.openingStatus.textContent=text;}
    }
    if(this.mission.revision!==this.missionRevision) {
      this.missionRevision=this.mission.revision;
      if(this.mission.taxiMode)this.hud.setTaxiMessage(this.mission.notice);
    }
    if(this.mission.taxiMode)this.world.updateDaylight(this.mission.clockHours);
    this.hud.show(this.opening?.state==='demo'?"running":this.screen, this.mission, this.car, this.parking);
    this.opening?.refreshButton();
    if(this.focusWorldChoice){
      this.focusWorldChoice=false;
      (document.querySelector<HTMLElement>('.district-switch [aria-pressed="true"]')??document.querySelector<HTMLElement>('.briefing-main > button'))?.focus({preventScroll:true});
    }
    if(this.opening?.state==='rules'){
      const content=document.querySelector<HTMLElement>('.opening-instructions');
      const bindings=JSON.stringify(this.input.bindings);
      if(!content){const side=document.querySelector<HTMLElement>('.briefing-side');if(side){const rules=document.createElement('div');rules.className='opening-instructions';rules.dataset.bindings=bindings;rules.innerHTML=this.opening.instructions();side.prepend(rules);}}
      else if(content.dataset.bindings!==bindings){content.dataset.bindings=bindings;content.innerHTML=this.opening.instructions();}
    }
    this.hud.update(
      this.car,
      this.mission,
      this.parking,
      this.input.device,
      this.input.gamepadBlocked,
      this.input.controllerStatus,
      {bindings:this.input.bindings,controller:this.input.hintDevice==='controller'},
    );
    const running=this.screen==='running'&&!this.sleeping,held=!running||this.waitForDrivingRelease||this.mission.boarding>0;
    const pedals=held?{throttle:0,brake:0,handbrake:false}:actions;
    const folderRadio=this.settings.radio&&this.settings.radioSource==='folder';
    this.sound.update(dt,running,this.car,pedals,this.settings,folderRadio&&!this.radio.playable);
    this.radio.update(running&&folderRadio,musicGain(this.settings,pedals.throttle));
    this.hud.setSound(this.soundStatus(folderRadio));
    if(this.screen==='running')this.motion.update(dt,this.car.speed,this.car.steering,this.settings.motion);
    this.traffic?.render(this.world.frame);
    this.people.update(this.mission,this.world.frame,this.car);
    this.interior.setPassenger(this.mission.seatedIdentity);
    this.interior.update({...this.car,...this.world.frame.toLocal(this.car)},this.motion.roll,this.motion.pitch,this.motion.wobble);
    if(this.renderedPicture!==this.pictureMode)this.resize();
    // The atlas freezes the scene. Keep its last background frame instead of
    // spending three 3D passes on it while the reader pans and zooms the paper.
    if(this.screen!=='atlas'||!this.atlasRendered){
      const renderStart=context.profile.start();
      this.interior.renderMirrors(this.renderer,this.world.scene,dt);
      if(isRetro(this.pictureMode))this.retro.render(this.renderer,this.world.scene,this.cockpit.camera);
      else this.renderer.render(this.world.scene, this.cockpit.camera);
      context.profile.end("render",renderStart);this.atlasRendered=this.screen==='atlas';
    }
    if(this.timingPanel&&time>=this.timingRefresh){this.timingRefresh=time+500;this.timingPanel.textContent=context.profile.text()+(this.world instanceof StreamingWorld?`\ntiles: ${this.world.stream.resident.size} resident · ${this.world.stream.stats.loads} loads / ${this.world.stream.stats.unloads} unloads`:"");}
  }
}
return {Game};
}
export type Game=InstanceType<ReturnType<typeof createGame>["Game"]>;
