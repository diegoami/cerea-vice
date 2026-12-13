import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildCar,carVariant,CAR_BODIES,TRAFFIC_BODIES,TRAFFIC_FOOTPRINT,trafficCarModel} from '../src/world/CarModels';
import {material} from '../src/world/builders';
import {carModel} from '../src/world/palette';

const triangles=(o:THREE.Object3D)=>{let n=0;o.traverse(m=>{if(m instanceof THREE.Mesh){const g=m.geometry;n+=(g.index?g.index.count:g.getAttribute('position').count)/3;}});return n;};
const shared=(c:number)=>material(c);

test('every car body is a small, readable model inside a modest triangle budget',()=>{
 for(const kind of CAR_BODIES){
  const car=buildCar(new THREE.Group(),kind,carModel.paints[0],shared),box=new THREE.Box3().setFromObject(car),size=box.getSize(new THREE.Vector3());
  assert.ok(triangles(car)<=1600,`${kind}: ${triangles(car)} triangles`);
  assert.ok(size.x>2.8&&size.x<4.4&&size.z<1.9&&size.y>1.3&&size.y<2.0,`${kind} size ${size.toArray().map(v=>v.toFixed(2))}`);
  assert.ok(box.min.y>=-.001,`${kind} sits on the ground`);
  const materials=new Set<THREE.Material>();car.traverse(m=>{if(m instanceof THREE.Mesh)materials.add(m.material as THREE.Material);});
  assert.ok(materials.size<=8,'few materials, so a tile batches each car into a handful of draws');
 }
});

test('variants are deterministic and spread over bodies and paints',()=>{
 assert.deepEqual(carVariant('12/34'),carVariant('12/34'));
 const seen=Array.from({length:200},(_,i)=>carVariant(`${i*7.5}/${i*3}`));
 assert.equal(new Set(seen.map(v=>v.kind)).size,CAR_BODIES.length);
 assert.ok(new Set(seen.map(v=>v.colour)).size>=6);
 assert.ok(['van'].every(k=>carVariant('x',[k as 'van']).kind===k),'a restricted list is honoured');
});

test('a traffic car fits its collision footprint, merges per material and faces the way it drives',()=>{
 const paints=new Map<number,THREE.Material>(),paint=(c:number)=>{if(!paints.has(c))paints.set(c,new THREE.MeshLambertMaterial({color:c}));return paints.get(c)!;};
 const kinds=new Set<string>();
 for(let i=0;i<40;i++){
  const identity=`traffic:${i}`;kinds.add(carVariant(identity,TRAFFIC_BODIES).kind);
  const group=trafficCarModel(identity,paint);group.updateMatrixWorld(true);
  const size=new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  assert.ok(size.x<=TRAFFIC_FOOTPRINT.width+.001&&size.z<=TRAFFIC_FOOTPRINT.length+.001,`${identity} within the footprint: ${size.toArray().map(v=>v.toFixed(3))}`);
  assert.ok(size.z>=TRAFFIC_FOOTPRINT.length-.05&&size.x>=TRAFFIC_FOOTPRINT.width-.12,`${identity} fills the footprint`);
  const meshes:THREE.Mesh[]=[];group.traverse(o=>{if(o instanceof THREE.Mesh)meshes.push(o);});
  assert.ok(meshes.length<=8&&new Set(meshes.map(m=>m.material)).size===meshes.length,'one mesh per material');
  // A Car at heading 0 drives towards -z, and Traffic.render sets rotation.y=-heading.
  const centre=(colour:number)=>new THREE.Box3().setFromObject(meshes.find(m=>m.material===paints.get(colour))!).getCenter(new THREE.Vector3());
  assert.ok(centre(carModel.headlamp).z<-1.5&&centre(carModel.taillamp).z>1.5,'headlamps lead, tail lamps trail');
 }
 assert.ok(!kinds.has('bubble')&&kinds.size===TRAFFIC_BODIES.length);
});

test('a parked car is varied by its world position, not its tile-local one',async()=>{
 const {createScenery}=await import('../src/world/Scenery');const {District}=await import('../src/world/district');
 const cerea=(await import('../public/maps/cerea.json')).default;const scenery=createScenery(new District(cerea as never));
 const paintOf=(seed:string)=>{const g=new THREE.Group();scenery.dressStreets(g,[],[{x:10,z:20,kind:'car',angle:0,seed}]).update({x:10,z:20});const colours=new Set<number>();g.traverse(o=>{if(o instanceof THREE.Mesh)colours.add((o.material as THREE.MeshLambertMaterial).color.getHex());});return [...colours].sort().join();};
 const [a,b]=['1000/2000','1250/2000'];assert.notDeepEqual(carVariant(a),carVariant(b));
 assert.notEqual(paintOf(a),paintOf(b),'two tiles with a car at the same local offset differ');
 assert.equal(paintOf(a),paintOf(a));
});
