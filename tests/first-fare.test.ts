import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {District,inRect} from '../src/world/district';
import {createMission} from '../src/mission/Mission';
import {createNavigation} from '../src/navigation/Navigation';
import {FIRST_LOCAL_FARES,firstFarePilot,firstFareStart} from '../src/mission/FirstFare';
import {OpeningRecord,OPENING_LOG_KEY} from '../src/game/OpeningRecord';
import {decodeSave,mapSignature,SAVE_VERSION} from '../src/game/Save';
import {createAtlasNotes} from '../src/navigation/AtlasNotes';
import {daylightAt} from '../src/world/DayNight';
import cerea from '../public/maps/cerea.json';

const data=JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8')),context=new District(data);
const pilot=firstFarePilot(context)!;
const {Mission}=createMission(context);
const {shortestRoute}=createNavigation(context);
const stop=(id:string)=>context.district.taxi!.stops.find(s=>s.id===id)!;
const bay=(id:string)=>context.parkingZones.find(b=>b.id===stop(id).bayId)!;

/** The closest pass of a route to a landmark's footprint: its gap, heading and street. */
function pass(fare:{pickupId:string;destinationId:string},landmarkId:string){
 const landmark=context.district.landmarks.find(l=>l.id===landmarkId)!,path=shortestRoute(stop(fare.pickupId).nodeId,stop(fare.destinationId).nodeId).path;
 let best={gap:Infinity,heading:0,street:''};
 for(let i=1;i<path.length;i++){
  const a=context.nodeById(path[i-1]),b=context.nodeById(path[i]),dx=b.x-a.x,dz=b.z-a.z,length=dx*dx+dz*dz||1;
  const t=Math.max(0,Math.min(1,((landmark.x-a.x)*dx+(landmark.z-a.z)*dz)/length));
  const gap=Math.hypot(landmark.x-a.x-t*dx,landmark.z-a.z-t*dz)-Math.max(landmark.width,landmark.depth)/2;
  const road=context.adjacency.get(path[i-1])!.find(r=>r.a===path[i]||r.b===path[i])!;
  if(gap<best.gap)best={gap,heading:(Math.atan2(dx,-dz)*180/Math.PI+360)%360,street:road.name};
 }
 return best;
}
const fresh=()=>{const m=new Mission({seed:7});assert.ok(m.beginFirstFare());return m;};
const deliver=(m:InstanceType<typeof Mission>)=>{
 assert.ok(m.serveAtStop(m.target!.bay,true));m.update(6,m.target!.bay,true);
 assert.ok(m.serveAtStop(m.target!.bay,true));
};

test('the hand-checked Cerea pair passes San Zeno twice, from different streets and directions',()=>{
 assert.equal(FIRST_LOCAL_FARES.length,1,'one hand-checked pair before authoring other towns');
 assert.equal(pilot.townId,'cerea');assert.equal(pilot.landmarkId,'cerea:church');
 const [first,second]=pilot.fares;
 assert.equal(second.pickupId,first.destinationId,'the return job waits where the first one ends');
 for(const fare of pilot.fares){
  assert.notEqual(fare.pickupId,pilot.landmarkId);assert.notEqual(fare.destinationId,pilot.landmarkId);
  const distance=shortestRoute(stop(fare.pickupId).nodeId,stop(fare.destinationId).nodeId).cost;
  assert.ok(distance>300&&distance<600,`${fare.pickupId} → ${fare.destinationId} is a short local ride (${Math.round(distance)} m)`);
  assert.ok(context.district.taxi!.fares.some(f=>f.passenger===fare.passenger),'pilot passengers come from the authored roster');
 }
 const a=pass(first,pilot.landmarkId),b=pass(second,pilot.landmarkId);
 assert.ok(a.gap<15&&b.gap<15,'both rides drive right beside the landmark');
 assert.equal(a.street,'Viale della Vittoria');assert.equal(b.street,'Via Cordioli');
 let turn=Math.abs(a.heading-b.heading);if(turn>180)turn=360-turn;
 assert.ok(turn>=90,`the return approaches from another direction (${Math.round(turn)}°)`);
 assert.ok(context.district.landmarks.filter(l=>l.id.startsWith('cerea:')).every(l=>(l.height??0)<=context.district.landmarks.find(x=>x.id===pilot.landmarkId)!.height!),'the tallest Cerea landmark');
 assert.ok(daylightAt(pilot.hour)>.8,'it starts in full daylight');
});

test('only the Veronese world offers the pilot',()=>{
 assert.equal(firstFarePilot(new District(cerea)),undefined);
 assert.equal(new (createMission(new District(cerea)).Mission)().firstFareAvailable,false);
 const other=structuredClone(data);other.id='elsewhere';assert.equal(firstFarePilot(new District(other)),undefined);
});

test('the pilot starts stopped inside the first passenger bay, facing the ride',()=>{
 const start=firstFareStart(context,pilot),first=pilot.fares[0];
 assert.ok(inRect(start,bay(first.pickupId)));assert.equal(start.townId,'cerea');
 // The ride leaves westward along Viale della Vittoria; start pointing that way, not into a U-turn.
 assert.ok(Math.sin(start.heading)<-.5,`heading ${start.heading}`);
});

test('the first list leads with the waiting passenger, keeps normal dispatch and quotes no collection',()=>{
 const m=fresh(),start=firstFareStart(context,pilot);
 assert.equal(m.clockText,'10:00');assert.equal(m.firstFareStep,0);assert.equal(m.fareBoard.length,0,'nothing is offered before a deliberate request');
 assert.match(m.notice,/Giulia is waiting at this stop/);assert.doesNotMatch(m.notice,/San Zeno|church/i,'the landmark is never named');
 assert.ok(m.requestFares(start));
 const [lead,...rest]=m.fareBoard;
 assert.deepEqual([lead.passenger,lead.pickupId,lead.destinationId,lead.approachDistance],['Giulia','cerea:library','cerea:principe',0]);
 assert.equal(m.fareBoard.length,4);assert.equal(new Set(m.fareBoard.map(o=>o.passenger)).size,4);
 assert.ok(rest.some(o=>m.isInterTown(o)),'inter-town dispatch is still offered');
 assert.ok(m.acceptFare(lead.id));assert.ok(m.canServe(start,true),'boarding is ordinary service at the bay the car stands in');
});

test('paying the first fare offers the return job from the same stop, then the pilot ends',()=>{
 const m=fresh();m.requestFares(firstFareStart(context,pilot));m.acceptFare(m.fareBoard[0].id);deliver(m);
 assert.equal(m.completedFares,1);assert.equal(m.firstFareStep,1);
 assert.match(m.notice,/Paolo is waiting at this stop too/);
 const here=bay('cerea:principe');m.requestFares(here);
 const lead=m.fareBoard[0];
 assert.deepEqual([lead.passenger,lead.pickupId,lead.destinationId,lead.approachDistance],['Paolo','cerea:principe','cerea:school',0]);
 m.acceptFare(lead.id);deliver(m);
 assert.equal(m.completedFares,2);assert.equal(m.firstFareStep,null);assert.equal(m.firstFareActive,false);
 assert.match(m.notice,/Free driving/);
 m.requestFares(bay('cerea:school'));assert.ok(!m.fareBoard.some(o=>o.passenger==='Paolo'&&o.pickupId==='cerea:principe'&&o.destinationId==='cerea:school'));
});

test('choosing any other job ends the pilot; the list away from Cerea is normal dispatch',()=>{
 const m=fresh();m.requestFares(firstFareStart(context,pilot));
 assert.ok(m.acceptFare(m.fareBoard[1].id));assert.equal(m.firstFareActive,false);
 const away=fresh();away.requestFares(bay('legnago:comune'));
 assert.ok(away.fareBoard.every(o=>o.passenger!=='Giulia'||o.pickupId!=='cerea:library'));assert.equal(away.firstFareStep,0,'still waiting for a return to Cerea');
 assert.ok(away.refreshFares(firstFareStart(context,pilot)));assert.equal(away.fareBoard[0].passenger,'Giulia');
});

test('a pilot save restores its step; outside the pilot nothing extra is saved',()=>{
 const m=fresh();m.requestFares(firstFareStart(context,pilot));m.acceptFare(m.fareBoard[0].id);deliver(m);
 const snapshot=m.snapshot(),{AtlasNotes}=createAtlasNotes(context);assert.equal(snapshot.pilotStep,1);
 const save={version:SAVE_VERSION,district:data.id,map:mapSignature(context),savedAt:new Date().toISOString(),car:{...bay('cerea:principe'),heading:0,speed:0,gear:'D',steering:0,collisions:0},unsafeStops:0,mission:snapshot,atlas:new AtlasNotes().snapshot()};
 const restored=new Mission();restored.restore(decodeSave(context,JSON.stringify(save)).mission);
 assert.equal(restored.firstFareStep,1);assert.deepEqual(restored.snapshot(),snapshot);
 restored.requestFares(bay('cerea:principe'));assert.equal(restored.fareBoard[0].passenger,'Paolo');
 assert.throws(()=>new Mission().restore({...snapshot,pilotStep:2}),/first fare/);
 assert.throws(()=>new (createMission(new District(cerea)).Mission)().restore({...new (createMission(new District(cerea)).Mission)().snapshot(),pilotStep:0}),/first fare/);
 const standard=new Mission({seed:7});assert.equal('pilotStep' in standard.snapshot(),false);
 assert.equal(standard.beginFirstFare(),true);
 const started=new Mission({seed:7});started.requestFares(context.spawn);assert.equal(started.beginFirstFare(),false,'only a fresh session can begin the pilot');
});

test('the opening record times boarding and payments, help by stage, and pilot exits',()=>{
 const m=fresh(),record=new OpeningRecord('first-fare','veronese',m,new Date('2026-12-02T10:00:00Z'));
 const storage=new Map<string,string>(),store={getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>void storage.set(k,v)};
 record.tick(20);assert.ok(record.help('information'));
 m.requestFares(firstFareStart(context,pilot));m.acceptFare(m.fareBoard[0].id);m.serveAtStop(m.target!.bay,true);
 record.tick(6);m.update(6,m.target!.bay,true);assert.ok(record.observe(m));assert.equal(record.data.boarded,26);
 record.tick(60);record.help('atlas');m.serveAtStop(m.target!.bay,true);assert.ok(record.observe(m));assert.equal(record.data.paid,86);
 assert.equal(record.done,false,'the pilot record waits for the return trip');
 record.tick(14);m.requestFares(m.target?.bay??bay('cerea:principe'));m.acceptFare(m.fareBoard[0].id);deliver(m);record.observe(m);
 assert.equal(record.data.returnPaid,100);assert.equal(record.done,true);
 record.tick(50);assert.equal(record.seconds,100,'time stops once the opening is recorded');assert.equal(record.help('atlas'),false);
 assert.deepEqual(record.data.help.map(h=>[h.kind,h.stage]),[['information','before boarding'],['atlas','first ride']]);
 assert.equal(record.summary(),'Playtest record · First local fare · boarded 0:26 · first fare paid 1:26 · return fare paid 1:40 · 1 information request, 1 atlas look.');
 record.store(store);record.store(store);const log=JSON.parse(storage.get(OPENING_LOG_KEY)!);
 assert.equal(log.length,1);assert.equal(log[0].mode,'first-fare');assert.equal(log[0].returnPaid,100);

 const left=fresh(),exit=new OpeningRecord('first-fare','veronese',left);
 left.requestFares(firstFareStart(context,pilot));left.acceptFare(left.fareBoard[1].id);exit.observe(left);
 assert.equal(exit.data.leftPilot,'before first fare');assert.equal(exit.done,false);

 const standard=new Mission({seed:3}),plain=new OpeningRecord('standard','veronese',standard);
 standard.requestFares(context.spawn);standard.acceptFare(standard.fareBoard[0].id);
 standard.serveAtStop(standard.target!.bay,true);standard.update(6,standard.target!.bay,true);standard.serveAtStop(standard.target!.bay,true);
 plain.observe(standard);assert.equal(plain.done,true);assert.match(plain.summary(),/^Playtest record · Standard opening · boarded 0:00 · first fare paid 0:00 · 0 information requests, 0 atlas looks\.$/);
});

test('the opening log tells complete, abandoned and in-progress openings apart, in whole seconds (#145)',()=>{
 const storage=new Map<string,string>(),store={getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>void storage.set(k,v)};
 const log=()=>JSON.parse(storage.get(OPENING_LOG_KEY)??'[]') as {started:string;seconds:number;ended:string}[];
 let minute=0;const at=()=>new Date(Date.UTC(2026,11,2,10,minute++));
 // Left at once: nothing to report, so nothing is kept, even when it is ended.
 const idle=new OpeningRecord('standard','veronese',new Mission({seed:3}),at());idle.store(store);idle.end(store);
 assert.deepEqual(log(),[],'a start with no time and no events is dropped');
 // Driving without a passenger yet, then paused: in progress, seconds as the pause line shows them.
 const m=new Mission({seed:3}),running=new OpeningRecord('standard','veronese',m,at());
 running.tick(83.7);running.store(store);
 assert.match(running.summary(),/no passenger yet \(1:23\)/);
 assert.deepEqual(log().map(e=>[e.seconds,e.ended]),[[83,'in progress']]);
 // More driving, then the session ends (main screen, a loaded save, a new start or closing the window).
 running.tick(12.9);running.end(store);
 assert.match(running.summary(),/no passenger yet \(1:36\)/);
 assert.deepEqual(log().map(e=>[e.seconds,e.ended]),[[96,'abandoned']],'the entry is rewritten, not duplicated, with the time at the end');
 running.tick(30);assert.ok(Math.abs(running.seconds-96.6)<1e-9,'an ended record stops counting');assert.equal(running.help('atlas'),false);
 // A pilot left for another job and never paid is abandoned too, at the moment it ended.
 const left=fresh(),exit=new OpeningRecord('first-fare','veronese',left,at());
 exit.tick(40);left.requestFares(firstFareStart(context,pilot));left.acceptFare(left.fareBoard[1].id);assert.ok(exit.observe(left));exit.store(store);
 exit.tick(25);exit.end(store);
 // A completed opening stays complete when the session ends afterwards.
 const s=new Mission({seed:3}),plain=new OpeningRecord('standard','veronese',s,at());
 s.requestFares(context.spawn);s.acceptFare(s.fareBoard[0].id);s.serveAtStop(s.target!.bay,true);s.update(6,s.target!.bay,true);s.serveAtStop(s.target!.bay,true);
 plain.tick(5);plain.observe(s);plain.store(store);plain.end(store);
 assert.deepEqual(log().map(e=>[e.seconds,e.ended]),[[96,'abandoned'],[65,'abandoned'],[5,'complete']]);
 // Twenty real records stay; empty starts never push them out.
 for(let i=0;i<25;i++){const r=new OpeningRecord('standard','veronese',new Mission({seed:3}),at());if(i<22)r.tick(1);r.end(store);}
 assert.equal(log().length,20);assert.ok(log().every(e=>e.seconds>=1));
});

test('the game ends the opening record when the session ends, and refreshes it on pause (#145)',async()=>{
 const {createGame}=await import('../src/game/Game');const {Game}=createGame(context);
 const calls:string[]=[],record={end:()=>calls.push('end'),store:()=>calls.push('store')};
 const game=Object.create(Game.prototype) as any;
 Object.assign(game,{screen:'running',openingRecord:record,releaseMouseLook:()=>{}});
 game.pause();assert.equal(game.screen,'paused');assert.deepEqual(calls,['store'],'pausing writes the current time');
 game.screen='atlas';game.pause();assert.deepEqual(calls,['store','store']);
 // A new start ends the previous session's record before it begins its own.
 const {createCar}=await import('../src/driving/Car');const {createParking}=await import('../src/navigation/Parking');const {BodyMotion}=await import('../src/presentation/Motion');
 const noop=()=>{};Object.assign(game,{screen:'result',startMode:'standard',car:new (createCar(context).Car)(),parking:new (createParking(context).Parking)(),mission:new Mission(),motion:new BodyMotion(),
  cockpit:{reset:noop,update:noop},sound:{unlock:noop},renderer:{domElement:{focus:noop}},restOverlay:{hidden:true},hud:{resetAtlasNotes:noop,forgetAtlasMarker:noop,setHint:noop}});
 game.activate();assert.deepEqual(calls,['store','store','end']);assert.notEqual(game.openingRecord,record);
});

test('the briefing pilot button starts a fresh session at the bay; Begin game keeps the normal opening',async()=>{
 const {createGame}=await import('../src/game/Game');const {createCar}=await import('../src/driving/Car');const {createParking}=await import('../src/navigation/Parking');const {BodyMotion}=await import('../src/presentation/Motion');
 const {Game}=createGame(context),noop=()=>{};
 const make=()=>{
  const game=Object.create(Game.prototype) as any;
  Object.assign(game,{screen:'briefing',startMode:'standard',car:new (createCar(context).Car)(),parking:new (createParking(context).Parking)(),mission:new Mission(),motion:new BodyMotion(),
   cockpit:{reset:noop,update:noop},sound:{unlock:noop},renderer:{domElement:{focus:noop}},restOverlay:{hidden:true},
   hud:{resetAtlasNotes:noop,forgetAtlasMarker:noop,setHint:noop}});
  return game;
 };
 const game=make();game.beginFirstFare();
 assert.equal(game.screen,'running');assert.equal(game.mission.firstFareStep,0);assert.equal(game.mission.clockText,'10:00');
 assert.ok(inRect(game.car,bay('cerea:library')));assert.equal(game.car.speed,0);
 assert.match(game.mission.notice,/^Starting at Biblioteca di Cerea \(Cerea Centro\)\. Giulia is waiting at this stop/);
 assert.equal(game.openingRecord.data.mode,'first-fare');assert.equal(game.startMode,'standard','the choice applies to one start only');
 const plain=make();plain.activate();
 assert.equal(plain.mission.firstFareActive,false);assert.equal(plain.mission.clockText,'07:00');assert.equal(plain.openingRecord.data.mode,'standard');
 const running=make();running.screen='running';running.beginFirstFare();assert.equal(running.mission.firstFareActive,false,'only from the briefing');
});

test('the demo driver completes both pilot rides on the real roads',async run=>{
 const {createCar}=await import('../src/driving/Car');const {createParking}=await import('../src/navigation/Parking');const {DemoDriver,idleActions}=await import('../src/game/DemoDriver');const {SpatialGrid,rectBounds}=await import('../src/world/SpatialGrid');const {streamingColliders}=await import('../src/world/streaming/colliders');
 const car=new (createCar(context).Car)(),parking=new (createParking(context).Parking)(),m=fresh(),bot=new DemoDriver(context),grid=new SpatialGrid(streamingColliders(context),rectBounds);
 car.reset(firstFareStart(context,pilot));parking.update(0,car,0);
 const seconds:number[]=[];let t=0;
 for(const expected of pilot.fares){
  m.requestFares(car);const offer=m.fareBoard[0];assert.equal(offer.passenger,expected.passenger);m.acceptFare(offer.id);
  const before=m.completedFares;
  for(let i=0;i<240*60&&m.completedFares===before;i++){const a=bot.update(1/60,car,parking,m,grid);car.update(1/60,a,grid);parking.update(1/60,car,car.speed);m.update(1/60,car,parking.stopped);t+=1/60;}
  assert.equal(m.completedFares,before+1,`${expected.passenger} reaches ${expected.destinationId}`);seconds.push(Math.round(t));
  // Settle before the next deliberate request.
  for(let i=0;i<5*60&&(m.departure||!parking.stopped);i++){const a={...idleActions(),brake:1};car.update(1/60,a,grid);parking.update(1/60,car,car.speed);m.update(1/60,car,parking.stopped);t+=1/60;}
 }
 run.diagnostic(`demo driver paid at ${seconds.join(' s and ')} s of simulated time`);
 assert.equal(m.firstFareActive,false);assert.ok(seconds[1]<300,`both rides inside five simulated minutes (${seconds.join(', ')} s)`);
});
