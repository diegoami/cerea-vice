import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {District,inRect,projectToSegment,roadWidth} from '../src/world/district';
import {isPedestrianStreet,planPedestrianStreets} from '../src/world/pedestrianStreets';
import {streamingColliders} from '../src/world/streaming/colliders';
import {createAtlas} from '../src/ui/Atlas';
import {mapSignature} from '../src/game/Save';
import cerea from '../public/maps/cerea.json';

const data=JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8')),context=new District(data);
const pedestrian=context.roads.map((r,i)=>isPedestrianStreet(r)?i:-1).filter(i=>i>=0);
const plan=planPedestrianStreets(context,pedestrian);
const gap=(p:{x:number;z:number},index:number)=>{const r=context.roads[index],q=projectToSegment(p,context.nodeById(r.a),context.nodeById(r.b));return Math.hypot(q.x-p.x,q.z-p.z);};

test('only OSM pedestrian and living streets are pedestrian; the map data and signature are untouched',()=>{
 assert.ok(pedestrian.length>600);
 assert.equal(isPedestrianStreet({roadClass:'residential'}),false);assert.equal(isPedestrianStreet({roadClass:'footway'}),false);
 assert.equal(isPedestrianStreet({roadClass:'living_street'}),true);
 assert.equal(mapSignature(context),mapSignature(new District(JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8')))));
 assert.deepEqual(planPedestrianStreets(new District(cerea),new District(cerea).roads.map((_,i)=>i)),[],'legacy maps have none');
});

test('furniture and people stand on the paving, clear of buildings, bays and car carriageways',()=>{
 const counts=Object.fromEntries(['bollard','planter','person'].map(k=>[k,plan.filter(i=>i.kind===k).length]));
 assert.ok(counts.bollard>100&&counts.planter>200&&counts.person>100,JSON.stringify(counts));
 for(const item of plan){
  const w=roadWidth(context.roads[item.road]),offset=gap(item,item.road);
  assert.ok(offset<=w/2,`${item.kind} on road ${item.road} stays on its paving`);
  assert.ok(offset>=(item.kind==='person'?w/2-1.4:w/2-.8),`${item.kind} keeps to the edge, leaving the middle drivable`);
  assert.ok(!context.district.buildings.some(b=>inRect(item,b,-.3)));
  assert.ok(!context.parkingZones.some(b=>inRect(item,b,-2)));
  assert.ok(!context.roadGrid.at(item,12).some(r=>!isPedestrianStreet(r)&&gap(item,context.roads.indexOf(r))<roadWidth(r)/2+1),'never on a car street');
  if(item.kind==='person')assert.ok(w>=7);
 }
 const people=plan.filter(i=>i.kind!=='bollard'),together=(a:typeof plan[number],b:typeof plan[number])=>a.group!==undefined&&a.group===b.group;
 assert.ok(people.every(a=>people.every(b=>a===b||together(a,b)||Math.hypot(a.x-b.x,a.z-b.z)>=5)),'spaced out, apart from people standing together');
});

test('bollards come in kerbside pairs where a car street meets a pedestrian one, never across it',()=>{
 const byRoad=new Map<number,typeof plan>();for(const b of plan.filter(i=>i.kind==='bollard'))byRoad.set(b.road,[...(byRoad.get(b.road)??[]),b]);
 for(const [index,bollards] of byRoad){
  const r=context.roads[index];
  assert.ok([r.a,r.b].some(n=>(context.adjacency.get(n)??[]).some(x=>!isPedestrianStreet(x))),'only at a junction with a car street');
  for(const b of bollards)assert.ok(Math.abs(gap(b,index)-(roadWidth(r)/2-.35))<.01,'at the kerb line');
 }
});

test('placement is deterministic, per tile, and keeps clear of street-name plates and boards',()=>{
 assert.deepEqual(planPedestrianStreets(context,[...pedestrian].reverse()),plan);
 const sign=plan.find(i=>i.kind==='planter')!;
 assert.ok(!planPedestrianStreets(context,pedestrian,[sign]).some(i=>Math.hypot(i.x-sign.x,i.z-sign.z)<6));
 const t=performance.now();for(const tile of context.district.streaming!.tiles.slice(0,200))planPedestrianStreets(context,pedestrian.filter(i=>{const r=context.roads[i],a=context.nodeById(r.a),b=context.nodeById(r.b),x=(a.x+b.x)/2,z=(a.z+b.z)/2;return x>=tile.bounds.minX&&x<tile.bounds.maxX&&z>=tile.bounds.minZ&&z<tile.bounds.maxZ;}));
 assert.ok(performance.now()-t<2000,'cheap enough to plan while streaming');
});

test('driving is unchanged: pedestrian dressing adds no colliders',()=>{
 const colliders=streamingColliders(context);
 assert.ok(plan.every(item=>!colliders.some(c=>inRect(item,c))||context.district.buildings.some(b=>inRect(item,b))));
 assert.equal(colliders.length,streamingColliders(new District(data)).length);
});

test('the town atlas draws pedestrian streets in stone with a dashed centre, and keys them',()=>{
 const atlas=createAtlas(context);
 const legnago=atlas.sheets.find(s=>s.name==='Legnago')!,cereaSheet=atlas.sheets.find(s=>/^Cerea/.test(s.name))!;
 atlas.setAtlasSheet(legnago.id);const markup=atlas.atlasMarkup('map');
 assert.match(markup,/data-road-kind="pedestrian"/);assert.match(markup,/stroke-dasharray/);
 assert.match(markup,/Pedestrian street \(drivable\)/);
 atlas.setAtlasSheet(cereaSheet.id);assert.doesNotMatch(atlas.atlasMarkup('map'),/data-road-kind="pedestrian"/,'Cerea has no pedestrian streets in the data');
 atlas.setAtlasSheet(undefined);assert.doesNotMatch(atlas.atlasMarkup('map'),/data-road-kind="pedestrian"/,'the regional map stays sparse');
});
