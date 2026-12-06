import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {District,projectToSegment,roadWidth} from '../src/world/district';
import {createScenery,PARKED,KERB_GAP,type PropPlan} from '../src/world/Scenery';
import {isPedestrianStreet,planPedestrianStreets} from '../src/world/pedestrianStreets';

const load=(file:string)=>{const data=JSON.parse(readFileSync(file,'utf8'));delete data.streaming;return new District(data);};
/** The road a parked car belongs to: it stands exactly at the kerb distance from that road's centreline, beside its middle. */
function kerbRoad(context:District,car:PropPlan){
 const offset=(r:(typeof context.roads)[number])=>roadWidth(r)/2+KERB_GAP+PARKED.width/2;
 return context.roads.find(r=>{const a=context.nodeById(r.a),b=context.nodeById(r.b),mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};return Math.abs(Math.hypot(car.x-mid.x,car.z-mid.z)-offset(r))<1e-6;});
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
