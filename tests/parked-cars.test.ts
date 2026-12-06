import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createParkedCars,PARKED_CAR_LOD} from '../src/world/ParkedCars';
import {carVariant} from '../src/world/CarModels';

const triangles=(o:THREE.Object3D)=>{let n=0;o.traverse(m=>{if(m instanceof THREE.Mesh&&m.visible&&m.parent?.visible!==false)n+=(m.geometry.index?.count??m.geometry.getAttribute('position').count)/3;});return n;};
const named=(o:THREE.Object3D,name:string)=>{const found:THREE.Object3D[]=[];o.traverse(m=>{if(m.name===name)found.push(m);});return found;};

test('parked cars are cheap stand-ins until the taxi comes near their cell (#153)',()=>{
 // Two rows of ten cars, 400 m apart, each inside one 64 m cell, in a frame whose origin is 1024 m east.
 const origin={x:1024,z:0},cars=[0,400].flatMap(z=>Array.from({length:10},(_,i)=>({x:4+i*6.2,z:z+10,angle:0,seed:`${i}/${z}`})));
 const parked=createParkedCars(cars,origin);
 const far=triangles(parked.group);
 assert.equal(parked.detailedCells,0);
 assert.ok(far<=cars.length*36,`stand-ins are at most 36 triangles a car (${far/cars.length})`);
 assert.equal(named(parked.group,'distant-parked-cars').length,2,'one draw call per cell');
 assert.ok(named(parked.group,'distant-parked-cars').every(m=>((m as THREE.Mesh).material as THREE.Material).userData.shared),'stand-ins share one material');
 // The taxi beside the first row, in world coordinates.
 parked.update({x:1024+30,z:-20});
 assert.equal(parked.detailedCells,1,'only the near cell is detailed');
 const near=triangles(parked.group);
 assert.ok(near-far>10*900,`ten full cars replace their stand-ins (${near-far} more triangles)`);
 parked.update({x:1024+30,z:-(PARKED_CAR_LOD.show+PARKED_CAR_LOD.hide)/2});
 assert.equal(parked.detailedCells,1,'hysteresis keeps them between show and hide');
 parked.update({x:1024+30,z:-PARKED_CAR_LOD.hide-10});
 assert.equal(parked.detailedCells,0,'leaving frees the full cars');
 assert.equal(triangles(parked.group),far);
 parked.dispose();assert.equal(parked.group.children.length,0);
});

test('a stand-in is painted in its car\'s own body colour, so the swap keeps the street\'s colours',()=>{
 const seeds=['a','b','c'],parked=createParkedCars(seeds.map((seed,i)=>({x:i*7,z:0,angle:0,seed})));
 const colour=(named(parked.group,'distant-parked-cars')[0] as THREE.Mesh).geometry.getAttribute('color'),found=new Set<string>();
 for(let i=0;i<colour.count;i++)found.add([colour.getX(i),colour.getY(i),colour.getZ(i)].map(v=>v.toFixed(4)).join());
 for(const seed of seeds){const c=new THREE.Color(carVariant(seed).colour);assert.ok(found.has([c.r,c.g,c.b].map(v=>v.toFixed(4)).join()),`${seed}'s body colour`);}
 parked.dispose();
});
