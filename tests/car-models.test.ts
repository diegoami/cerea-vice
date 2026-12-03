import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildCar,carVariant,fitLength,CAR_BODIES,mergeByMaterial} from '../src/world/CarModels';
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

test('a traffic car merges to one mesh per material and is scaled to its 3.8 m footprint',()=>{
 for(const kind of CAR_BODIES){
  const group=new THREE.Group(),shell=new THREE.Group();shell.rotation.y=Math.PI/2;group.add(shell);
  const car=fitLength(buildCar(new THREE.Group(),kind,carModel.paints[1],shared),3.9);shell.add(car);const before=triangles(group);mergeByMaterial(car);
  assert.equal(triangles(group),before,'merging keeps every triangle');
  assert.ok(car.children.length<=8);
  const size=new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  assert.ok(size.z<=3.92&&size.x<=1.75,`${kind} turned along z: ${size.toArray().map(v=>v.toFixed(2))}`);
 }
});
