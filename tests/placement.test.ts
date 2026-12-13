import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {District,projectToSegment,roadWidth} from '../src/world/district';
import {createScenery,PARKED,KERB_GAP,KERB_CARS,type PropPlan} from '../src/world/Scenery';
import {isPedestrianStreet,planPedestrianStreets} from '../src/world/pedestrianStreets';

const load=(file:string)=>{const data=JSON.parse(readFileSync(file,'utf8'));delete data.streaming;return new District(data);};
/** The road a parked car belongs to: parallel to it, exactly at the kerb distance from its centreline, beside it. */
function kerbRoad(context:District,car:PropPlan){
 const offset=(r:(typeof context.roads)[number])=>roadWidth(r)/2+KERB_GAP+PARKED.width/2;
 return context.roads.find(r=>{
  const a=context.nodeById(r.a),b=context.nodeById(r.b),length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
  const along=(car.x-a.x)*ux+(car.z-a.z)*uz,across=Math.abs((car.x-a.x)*-uz+(car.z-a.z)*ux);
  return along>0&&along<length&&Math.abs(across-offset(r))<1e-6&&Math.abs(Math.cos(car.angle)-ux)<1e-9&&Math.abs(-Math.sin(car.angle)-uz)<1e-9;
 });
}
/**
 * Cars standing too close to a corner (#160, #162). Only a gentle bend within one street (same name, turning
 * by at most 35°) may have cars close to its node; a junction, dead end, name change or sharp turn keeps
 * the car's nearer end junctionGap away. The 35° is fixed here, not read from the planner, so loosening
 * KERB_CARS.bendDegrees fails. Roads are found through a grid, so this scales to the largest maps.
 */
function cornerViolations(context:District,cars:{x:number;z:number;angle:number}[]){
 type Road=(typeof context.roads)[number];
 const incident=new Map<string,Road[]>();for(const r of context.roads)for(const id of [r.a,r.b])incident.set(id,[...(incident.get(id)??[]),r]);
 const cell=50,grid=new Map<string,Road[]>();
 for(const r of context.roads){
  const a=context.nodeById(r.a),b=context.nodeById(r.b),pad=roadWidth(r)/2+KERB_GAP+PARKED.width;
  for(let i=Math.floor((Math.min(a.x,b.x)-pad)/cell);i<=Math.floor((Math.max(a.x,b.x)+pad)/cell);i++)
   for(let j=Math.floor((Math.min(a.z,b.z)-pad)/cell);j<=Math.floor((Math.max(a.z,b.z)+pad)/cell);j++)grid.set(`${i},${j}`,[...(grid.get(`${i},${j}`)??[]),r]);
 }
 const away=(id:string,r:Road)=>{const n=context.nodeById(id),m=context.nodeById(r.a===id?r.b:r.a),l=Math.hypot(m.x-n.x,m.z-n.z);return {x:(m.x-n.x)/l,z:(m.z-n.z)/l};};
 const gentleBend=(id:string,road:Road)=>{
  const at=incident.get(id)!;if(at.length!==2)return false;const other=at[0]===road?at[1]:at[0];if(other.name!==road.name)return false;
  const u=away(id,road),v=away(id,other);return u.x*v.x+u.z*v.z<=-Math.cos(35*Math.PI/180);
 };
 const problems:string[]=[];
 for(const car of cars){
  const candidates=grid.get(`${Math.floor(car.x/cell)},${Math.floor(car.z/cell)}`)??[];
  const road=candidates.find(r=>{
   const a=context.nodeById(r.a),b=context.nodeById(r.b),length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
   const along=(car.x-a.x)*ux+(car.z-a.z)*uz,across=Math.abs((car.x-a.x)*-uz+(car.z-a.z)*ux);
   return along>0&&along<length&&Math.abs(across-(roadWidth(r)/2+KERB_GAP+PARKED.width/2))<1e-6&&Math.abs(Math.cos(car.angle)-ux)<1e-9&&Math.abs(-Math.sin(car.angle)-uz)<1e-9;
  });
  if(!road){problems.push(`car at ${car.x.toFixed(1)},${car.z.toFixed(1)} stands at no kerb`);continue;}
  const a=context.nodeById(road.a),b=context.nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z),along=((car.x-a.x)*(b.x-a.x)+(car.z-a.z)*(b.z-a.z))/length;
  for(const [id,distance] of [[road.a,along],[road.b,length-along]] as const)
   if(!gentleBend(id,road)&&distance<KERB_CARS.junctionGap+PARKED.length/2-1e-6)problems.push(`car ${distance.toFixed(1)} m from a corner of ${road.name}`);
 }
 return problems;
}
function checkKerbside(context:District,side:1|-1){
 const cars=createScenery(context).planProps().filter(p=>p.kind==='car');
 assert.ok(cars.length>=5,`${cars.length} parked cars`);
 for(const car of cars){
  const road=kerbRoad(context,car);assert.ok(road,`car at ${car.x.toFixed(1)},${car.z.toFixed(1)} stands at a kerb`);
  const a=context.nodeById(road.a),b=context.nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
  // Aligned with the road, nose in the direction of travel: the model's +x turned by the angle is the road direction.
  assert.ok(Math.abs(Math.cos(car.angle)-ux)<1e-9&&Math.abs(-Math.sin(car.angle)-uz)<1e-9,'aligned with the road');
  // On the traffic side: to the right of the direction of travel where traffic keeps right, to the left in London.
  const q=projectToSegment(car,a,b),across=(car.x-q.x)*-uz+(car.z-q.z)*ux;
  assert.ok(Math.sign(across)===side,`parked on the ${side>0?'right':'left'}`);
  // Its whole footprint is off the carriageway and every paved area.
  for(const along of [-1,1])for(const out of [-1,1]){
   const corner={x:car.x+ux*along*PARKED.length/2+(-uz*side)*out*PARKED.width/2,z:car.z+uz*along*PARKED.length/2+(ux*side)*out*PARKED.width/2};
   assert.ok(!context.isPaved(corner),'footprint clear of the carriageway');
   assert.ok(!context.inWaterArea(corner),'footprint clear of water, on every map');
  }
 }
}

test('parked cars stand at the kerb, aligned with the road, on the traffic side',()=>{
 checkKerbside(new District(JSON.parse(readFileSync('public/maps/cerea.json','utf8'))),1);
 checkKerbside(load('public/maps/verona/manifest.json'),1);
 checkKerbside(load('public/maps/lower-verona/manifest.json'),1);
});

test('in London, where traffic keeps left, parked cars stand at the left kerb',()=>{
 const context=load('public/maps/london-westminster/manifest.json');
 assert.equal(context.district.drivingSide,'left');checkKerbside(context,-1);
});

test('the baked tiles hold exactly the props the planner places today',{timeout:120000},()=>{
 // Props are baked into tile files; tools/replan-props.mjs refreshes them without touching the map signature.
 for(const map of ['cerea-outskirts','london-westminster','lower-verona','verona-plain','verona-south','verona'])
  execFileSync(process.execPath,['--import','tsx','tools/replan-props.mjs',`public/maps/${map}`,'--check'],{stdio:'pipe'});
});

test('the baked cars of every tiled map, and of the veronese composite, keep clear of corners (#162)',{timeout:120000},()=>{
 // The planner is checked above on verona and cerea; this reads what actually ships, on every streamed map.
 for(const map of ['cerea-outskirts','london-westminster','lower-verona','verona-plain','verona-south','verona','veronese']){
  const manifest=JSON.parse(readFileSync(`public/maps/${map}/manifest.json`,'utf8'));
  const cars=(manifest.streaming.tiles as {file:string;sources?:{map:string}[]}[]).flatMap(tile=>
   // A composite tile is the source maps' tiles at the same coordinates.
   (tile.sources?.map(source=>`public/maps/${source.map}/${tile.file}`)??[`public/maps/${map}/${tile.file}`])
    .flatMap(file=>(JSON.parse(readFileSync(file,'utf8')).props as PropPlan[]).filter(p=>p.kind==='car')));
  assert.ok(cars.length>100,`${map}: ${cars.length} parked cars`);
  assert.deepEqual(cornerViolations(load(`public/maps/${map}/manifest.json`),cars).slice(0,5),[],`${map}: parked cars clear of corners`);
 }
});

test('people on pedestrian streets stand in small groups, facing each other',()=>{
 const context=new District(JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8')));
 const plan=planPedestrianStreets(context,context.roads.map((r,i)=>isPedestrianStreet(r)?i:-1).filter(i=>i>=0));
 const groups=new Map<number,typeof plan>();
 for(const p of plan.filter(i=>i.kind==='person')){assert.ok(p.group!==undefined,'every person belongs to a group');groups.set(p.group!,[...(groups.get(p.group!)??[]),p]);}
 const sizes=[...groups.values()].map(g=>g.length);
 // A floor, not a target: veronese plans 69 groups (one slot in three). Thinning the groups further needs a new floor.
 assert.ok(groups.size>50,`${groups.size} groups`);
 assert.ok(sizes.every(n=>n===2||n===3)&&sizes.includes(2)&&sizes.includes(3),'twos and threes');
 for(const members of groups.values()){
  const centre={x:members.reduce((s,p)=>s+p.x,0)/members.length,z:members.reduce((s,p)=>s+p.z,0)/members.length};
  for(const p of members){
   // A figure at rotation 0 faces -z, so it faces (-sin, -cos) of its angle.
   const facing={x:-Math.sin(p.angle),z:-Math.cos(p.angle)},to={x:centre.x-p.x,z:centre.z-p.z},d=Math.hypot(to.x,to.z);
   assert.ok((facing.x*to.x+facing.z*to.z)/d>.999,'faces the group');
   assert.ok(members.every(q=>q===p||Math.hypot(q.x-p.x,q.z-p.z)>.8&&Math.hypot(q.x-p.x,q.z-p.z)<1.6),'close but not overlapping');
  }
 }
});

test('a parked car is refused when only a quarter point of its footprint edge touches water or a building',()=>{
 // The 5 × 3 probe grid adds points a quarter of the way along each long edge; a 3 × 3 grid (corners and midpoints) would miss these.
 const data=JSON.parse(readFileSync('public/maps/cerea.json','utf8'));
 const context=new District(structuredClone(data)),car=createScenery(context).planProps().find(p=>p.kind==='car')!;
 const road=kerbRoad(context,car)!,a=context.nodeById(road.a),b=context.nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
 const out=Math.sign((car.x-(a.x+b.x)/2)*-uz+(car.z-(a.z+b.z)/2)*ux); // the side away from the carriageway
 const quarter={x:car.x+ux*PARKED.length/4+-uz*out*PARKED.width/2,z:car.z+uz*PARKED.length/4+ux*out*PARKED.width/2};
 const square=(half:number)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([dx,dz])=>({x:quarter.x+dx*half,z:quarter.z+dz*half}));
 const planned=(district:unknown)=>createScenery(new District(district as typeof data)).planProps().some(p=>p.kind==='car'&&Math.hypot(p.x-car.x,p.z-car.z)<.01);
 assert.ok(planned(structuredClone(data)),'the car stands there without the obstacle');
 assert.equal(planned({...structuredClone(data),waterAreas:[...(data.waterAreas??[]),{name:'Test pond',points:square(.2),solid:[]}]}),false,'refused for water at a quarter point');
 const building={x:quarter.x,z:quarter.z,width:.2,depth:.2,points:square(.1),height:3,color:0};
 assert.equal(planned({...structuredClone(data),buildings:[...data.buildings,building]}),false,'refused for a building at a quarter point');
});

test('ordinary streets get rows of parked cars, some full and some empty, clear of junctions and corners (#153, #160)',()=>{
 for(const [file,tiled] of [['public/maps/verona/manifest.json',true],['public/maps/cerea.json',false]] as const){
  const context=tiled?load(file):new District(JSON.parse(readFileSync(file,'utf8')));
  const plan=createScenery(context).planProps(),cars=plan.filter(p=>p.kind==='car');
  assert.deepEqual(createScenery(context).planProps(),plan,'the same plan on every load');
  assert.deepEqual(cornerViolations(context,cars),[],'clear of junctions and corners (#160)');
  const perStreet=new Map<string,number>();
  for(const car of cars){
   const road=kerbRoad(context,car)!;assert.ok(KERB_CARS.classes.includes(road.roadClass!),`${road.roadClass} streets have no kerbside parking`);
   perStreet.set(road.name,(perStreet.get(road.name)??0)+1);
   for(const other of cars)if(other!==car)assert.ok(Math.hypot(other.x-car.x,other.z-car.z)>=KERB_CARS.carGap,'cars never overlap');
   for(const other of plan)if(other.kind!=='car')assert.ok(Math.hypot(other.x-car.x,other.z-car.z)>=KERB_CARS.otherGap,'cars keep clear of the other props');
  }
  const eligible=new Set(context.roads.filter(r=>KERB_CARS.classes.includes(r.roadClass??'')).map(r=>r.name));
  const counts=[...perStreet.values()];
  assert.ok(Math.max(...counts)>=8,`a full street has a row of cars (${Math.max(...counts)})`);
  assert.ok([...eligible].some(name=>!perStreet.has(name)),'some streets have no parked cars');
  assert.ok(cars.length>10*33/2,`${cars.length} parked cars`);
 }
});

test('the kerbside pass leaves trees, lamps and bystanders where they were (#153 R5)',()=>{
 const context=load('public/maps/lower-verona/manifest.json'),plan=createScenery(context).planProps();
 // A car used to take this bystander's place; now cars are placed after the other props and avoid them.
 assert.ok(plan.some(p=>p.kind==='person'&&Math.hypot(p.x-4351,p.z-482)<1),'the bystander near 4351, 482 stands again');
 const verge=plan.filter(p=>p.kind!=='car'),cars=plan.filter(p=>p.kind==='car');
 assert.deepEqual(plan.slice(0,verge.length),verge,'verge props are planned first, independent of cars');
 assert.ok(cars.length>verge.length,'far more parked cars than other props');
});

test('a zero-length road keeps the junction gap, not the through gap of a straight street (#162)',()=>{
 // A straight street A-B beyond Cerea's buildings (named so that its row is nearly full), carried on past B by a second road of the same name. The
 // control carries it straight on, so cars may stand close to B; a zero-length second road (C on top of B)
 // has no direction and must count as a corner, not as a bend.
 const base=JSON.parse(readFileSync('public/maps/cerea.json','utf8')),x0=base.bounds.maxX+2000,z0=base.bounds.maxZ+2000;
 const nearestToB=(c:{x:number;z:number})=>{
  const data=structuredClone(base);data.bounds.maxX=x0+500;data.bounds.maxZ=z0+100; // the planner only dresses roads inside the bounds
  data.nodes.push(...[{id:'test-A',x:x0,z:z0},{id:'test-B',x:x0+200,z:z0},{id:'test-C',x:x0+c.x,z:z0+c.z}].map(n=>({...n,label:'Via del Test'})));
  data.roads.push(...[['test-A','test-B'],['test-B','test-C']].map(([a,b])=>({a,b,name:'Via del Test',width:8,roadClass:'residential',oneWay:false,bridge:false})));
  const cars=createScenery(new District(data)).planProps().filter(p=>p.kind==='car'&&Math.abs(p.z-z0)<10&&p.x>x0&&p.x<x0+200);
  assert.ok(cars.length>5,`${cars.length} cars along A-B`);
  return Math.min(...cars.map(p=>x0+200-p.x-PARKED.length/2));
 };
 assert.ok(nearestToB({x:400,z:0})<KERB_CARS.junctionGap,'control: a straight continuation lets the row run up to B');
 assert.ok(nearestToB({x:200,z:0})>=KERB_CARS.junctionGap-1e-6,'a zero-length continuation keeps B clear');
});
