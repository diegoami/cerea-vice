import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {District,inRect,projectToSegment,roadWidth} from '../src/world/district';
import {isPedestrianStreet,planPedestrianStreets} from '../src/world/pedestrianStreets';
import {streamingColliders} from '../src/world/streaming/colliders';
import {signsNear} from '../src/world/streaming/nearSigns';
import type {Sightline} from '../src/world/Scenery';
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
 assert.ok(!planPedestrianStreets(context,pedestrian,[{position:{x:sign.x,z:sign.z}}]).some(i=>Math.hypot(i.x-sign.x,i.z-sign.z)<6));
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
 // The key follows the page (#147): it lists pedestrian streets only where the sheet draws them.
 atlas.setAtlasSheet(cereaSheet.id);const cereaMap=atlas.atlasMarkup('map');
 assert.doesNotMatch(cereaMap,/data-road-kind="pedestrian"/,'Cerea has no pedestrian streets in the data');assert.doesNotMatch(cereaMap,/Pedestrian street/);
 atlas.setAtlasSheet(undefined);const region=atlas.atlasMarkup('map');
 assert.doesNotMatch(region,/data-road-kind="pedestrian"/,'the regional map stays sparse');assert.doesNotMatch(region,/Pedestrian street/);
 atlas.setAtlasSheet(legnago.id);assert.match(atlas.atlasMarkup('map'),/Pedestrian street \(drivable\)/,'and returns with the sheet');
});

test('a street drawn twice in OpenStreetMap is dressed once (#147)',()=>{
 // Piazza Giuseppe Garibaldi in Legnago is two ways over the same pair of nodes.
 const pair=(r:{a:string;b:string})=>[r.a,r.b].sort().join('|');
 const first=context.roads.map((r,i)=>({r,i})).filter(({r})=>r.osmId===137434431),second=context.roads.map((r,i)=>({r,i})).filter(({r})=>r.osmId===377751963);
 const twins=first.flatMap(f=>second.filter(s=>pair(s.r)===pair(f.r)).map(s=>[f,s])).find(([f])=>planPedestrianStreets(context,[f.i]).length>0)!;
 assert.ok(twins,'the two ways share a segment');
 const both=planPedestrianStreets(context,twins.map(t=>t.i));
 assert.ok(both.length>0);
 assert.deepEqual(new Set(both.map(i=>i.road)).size,1,'only one of the twins is dressed');
 assert.deepEqual(planPedestrianStreets(context,[twins[1].i]),twins[1].i>twins[0].i?[]:both,'the other one stays bare on its own');
 // Across the whole map no two items stand on top of each other.
 const seen=new Set<string>();for(const item of plan){const key=`${item.kind}@${item.x.toFixed(2)},${item.z.toFixed(2)}`;assert.ok(!seen.has(key),key);seen.add(key);}
});

test('dressing keeps clear of the line from a plate to where it is read (#147)',()=>{
 const planter=plan.find(i=>i.kind==='planter')!,road=context.roads[planter.road],a=context.nodeById(road.a),b=context.nodeById(road.b);
 const length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
 // A plate 20 m up the street, read from 20 m down it: the line runs past the planter, far from both ends.
 const sign={position:{x:planter.x+ux*20,z:planter.z+uz*20},viewpoint:{x:planter.x-ux*20,z:planter.z-uz*20}};
 const without=planPedestrianStreets(context,[planter.road]),withSign=planPedestrianStreets(context,[planter.road],[sign]);
 assert.ok(without.some(i=>i.x===planter.x&&i.z===planter.z));
 for(const item of withSign){const q=projectToSegment(item,sign.position,sign.viewpoint);assert.ok(Math.hypot(q.x-item.x,q.z-item.z)>=3,`${item.kind} off the sightline`);}
 assert.ok(!withSign.some(i=>i.x===planter.x&&i.z===planter.z));
});

test('a tile is baked with the neighbouring signs that reach what it dresses, past its edge too (#147)',()=>{
 const bounds={minX:0,maxX:100,minZ:0,maxZ:100};
 const own={position:{x:50,z:50}},near={position:{x:103,z:50}},far={position:{x:120,z:50}},
  seen={position:{x:150,z:50},viewpoint:{x:98,z:50}},street={position:{x:140,z:10}};
 assert.deepEqual(signsNear(bounds,[own,near,far,seen,street]),[near,seen],'within reach of the tile, or by sightline');
 // The tile's pedestrian street runs on past its edge (roads belong to the tile of their midpoint).
 const streets=[{a:{x:90,z:10},b:{x:136,z:10},halfWidth:3}];
 assert.deepEqual(signsNear(bounds,[own,near,far,seen,street],streets),[near,street,seen]);
});

test('on every shipped map, each tile planned on its own keeps clear of every plate and board (#147)',{timeout:120000},()=>{
 for(const map of ['veronese','verona','verona-south','london-westminster']){
  const dir=`public/maps/${map}`,manifest=JSON.parse(readFileSync(`${dir}/manifest.json`,'utf8')),district=new District(manifest);
  type Part={payload:{roads:number[];plates:Sightline[];boards:Sightline[];nearSigns?:Sightline[]};offset:number};
  const tiles=(manifest.streaming.tiles as {file:string;sources?:{map:string;offsets:{roads:number}}[]}[]).map(ref=>
   (ref.sources?.map(s=>({payload:JSON.parse(readFileSync(`public/maps/${s.map}/${ref.file}`,'utf8')),offset:s.offsets.roads}))
    ??[{payload:JSON.parse(readFileSync(`${dir}/${ref.file}`,'utf8')),offset:0}]) as Part[]);
  const all=tiles.flatMap(parts=>parts.flatMap(p=>[...p.payload.plates,...p.payload.boards]));
  let items=0;
  for(const parts of tiles){
   const roads=parts.flatMap(p=>p.payload.roads.map(i=>i+p.offset)),signs=parts.flatMap(p=>[...p.payload.plates,...p.payload.boards,...(p.payload.nearSigns??[])]);
   for(const item of planPedestrianStreets(district,roads,signs)){
    items++;
    for(const s of all){
     assert.ok(Math.hypot(s.position.x-item.x,s.position.z-item.z)>=6,`${map}: ${item.kind} at ${item.x.toFixed(1)},${item.z.toFixed(1)} clear of a sign`);
     if(s.viewpoint){const q=projectToSegment(item,s.position,s.viewpoint);assert.ok(Math.hypot(q.x-item.x,q.z-item.z)>=3,`${map}: ${item.kind} at ${item.x.toFixed(1)},${item.z.toFixed(1)} off a sightline`);}
    }
   }
  }
  assert.ok(items>100,`${map}: ${items} items`);
 }
});
