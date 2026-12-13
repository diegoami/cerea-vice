import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createParkedCars,PARKED_CAR_LOD} from '../src/world/ParkedCars';
import {carVariant} from '../src/world/CarModels';

const named=(o:THREE.Object3D,name:string)=>{const found:THREE.Object3D[]=[];o.traverse(m=>{if(m.name===name)found.push(m);});return found;};

/** Triangles that actually draw: collapsed stand-in triangles have zero area. */
const drawn=(o:THREE.Object3D)=>{let n=0;const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();o.traverse(m=>{if(!(m instanceof THREE.Mesh)||!m.visible)return;const p=m.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);if(b.sub(a).cross(c.sub(a)).lengthSq()>1e-12)n++;}});return n;};
const settle=(parked:ReturnType<typeof createParkedCars>,near:{x:number;z:number})=>{for(let i=0;i<20;i++)parked.update(near);};
const within=(parked:ReturnType<typeof createParkedCars>,near:{x:number;z:number},limit:number)=>parked.detailedCars.every(c=>Math.hypot(c.x-near.x,c.z-near.z)<=limit+1e-9);

test('parked cars are cheap stand-ins, and only cars near the taxi are drawn in full (#153)',()=>{
 // Two rows of ten cars, 400 m apart, each inside one 64 m cell, in a frame whose origin is 1024 m east.
 const origin={x:1024,z:0},cars=[0,400].flatMap(z=>Array.from({length:10},(_,i)=>({x:4+i*6.2,z:z+10,angle:0,seed:`${i}/${z}`})));
 const parked=createParkedCars(cars,origin);
 const far=drawn(parked.group);
 assert.equal(parked.detailedCells,0);
 assert.ok(far<=cars.length*36,`stand-ins are at most 36 triangles a car (${far/cars.length})`);
 assert.equal(named(parked.group,'distant-parked-cars').length,2,'one draw call per cell');
 assert.ok(named(parked.group,'distant-parked-cars').every(m=>((m as THREE.Mesh).material as THREE.Material).userData.shared),'stand-ins share one material');
 // The taxi 10 m beside the first car, in world coordinates: cars within 40 m become full, the rest stay stand-ins.
 const taxi={x:1024+4,z:0};settle(parked,taxi);
 const expected=cars.filter(c=>Math.hypot(c.x+origin.x-taxi.x,c.z-taxi.z)<=PARKED_CAR_LOD.show).length;
 assert.ok(expected>0&&expected<10);
 assert.equal(parked.detailedCars.length,expected,'exactly the cars within show are full');
 assert.equal(parked.detailedCells,1);
 assert.ok(drawn(parked.group)-far>expected*900,'full cars replace their stand-ins');
 // Moving away by 15 m: cars still within hide stay full (hysteresis), and none is ever beyond hide.
 const moved={x:taxi.x-15,z:0};parked.update(moved);
 assert.ok(parked.detailedCars.length>0&&within(parked,moved,PARKED_CAR_LOD.hide));
 parked.update({x:taxi.x,z:-500});
 assert.equal(parked.detailedCars.length,0,'leaving frees the full cars');
 assert.equal(drawn(parked.group),far,'and restores every stand-in');
 parked.dispose();assert.equal(parked.group.children.length,0);
});

test('a full car is never further than hide from the taxi, even across one cell (#159 review)',()=>{
 // Opposite corners of one 64 m cell, about 87 m apart.
 const parked=createParkedCars([{x:1,z:1,angle:0,seed:'a'},{x:62,z:62,angle:0,seed:'b'}]);
 const path=Array.from({length:60},(_,i)=>({x:-30+i*3,z:-30+i*3}));
 for(const taxi of path){parked.update(taxi);assert.ok(within(parked,taxi,PARKED_CAR_LOD.hide),`full car beyond ${PARKED_CAR_LOD.hide} m at ${taxi.x},${taxi.z}`);}
 parked.update({x:-20,z:1});assert.deepEqual(parked.detailedCars,[{x:1,z:1}],'the near corner is full, the far corner a stand-in');
 parked.dispose();
});

test('driving into a full street builds at most a few full cars per update, nearest first (#159 review)',()=>{
 const cars=Array.from({length:12},(_,i)=>({x:i*6.2,z:0,angle:0,seed:`row${i}`})),parked=createParkedCars(cars);
 parked.update({x:30,z:5});
 assert.equal(parked.detailedCars.length,PARKED_CAR_LOD.buildsPerUpdate,'one update builds only its budget');
 const first=parked.detailedCars.map(c=>Math.hypot(c.x-30,c.z-5)),rest=cars.map(c=>Math.hypot(c.x-30,c.z-5)).sort((a,b)=>a-b);
 assert.deepEqual(first.sort((a,b)=>a-b),rest.slice(0,PARKED_CAR_LOD.buildsPerUpdate),'the nearest go first');
 settle(parked,{x:30,z:5});
 assert.equal(parked.detailedCars.length,cars.filter(c=>Math.hypot(c.x-30,c.z-5)<=PARKED_CAR_LOD.show).length,'the rest follow on later updates');
 parked.dispose();
});

test('a stand-in is painted in its car\'s own body colour, so the swap keeps the street\'s colours',()=>{
 const seeds=['a','b','c'],parked=createParkedCars(seeds.map((seed,i)=>({x:i*7,z:0,angle:0,seed})));
 const colour=(named(parked.group,'distant-parked-cars')[0] as THREE.Mesh).geometry.getAttribute('color'),found=new Set<string>();
 for(let i=0;i<colour.count;i++)found.add([colour.getX(i),colour.getY(i),colour.getZ(i)].map(v=>v.toFixed(4)).join());
 for(const seed of seeds){const c=new THREE.Color(carVariant(seed).colour);assert.ok(found.has([c.r,c.g,c.b].map(v=>v.toFixed(4)).join()),`${seed}'s body colour`);}
 parked.dispose();
});

test('tiles sharing one build budget build at most that many cars between them in a frame (#160)',()=>{
 // Two tiles' worth of cars either side of x = 0, the taxi on the boundary: both are in range.
 const row=(x0:number,tag:string)=>Array.from({length:6},(_,i)=>({x:x0+i*6.2,z:0,angle:0,seed:`${tag}${i}`}));
 const budget={remaining:PARKED_CAR_LOD.buildsPerUpdate},left=createParkedCars(row(-34,'l'),undefined,undefined,budget),right=createParkedCars(row(3,'r'),undefined,undefined,budget);
 const taxi={x:0,z:4};left.update(taxi);right.update(taxi);
 assert.equal(left.detailedCars.length+right.detailedCars.length,PARKED_CAR_LOD.buildsPerUpdate,'one shared cap, not one per tile');
 assert.equal(budget.remaining,0);
 // Next frame: refilled, the build continues until every car within show is full.
 for(let i=0;i<10;i++){budget.remaining=PARKED_CAR_LOD.buildsPerUpdate;left.update(taxi);right.update(taxi);}
 const inRange=[...row(-34,'l'),...row(3,'r')].filter(c=>Math.hypot(c.x-taxi.x,c.z-taxi.z)<=PARKED_CAR_LOD.show).length;
 assert.equal(left.detailedCars.length+right.detailedCars.length,inRange);
 left.dispose();right.dispose();
});

test('a rendered frame builds at most the budget even when the world updates twice in it (#160)',async()=>{
 // Game.frame() calls updateFrame before and after physics; the budget is refilled by beginFrame, once.
 const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({width:0,height:0,getContext:()=>new Proxy({}, {get(target,key){if(key==='measureText')return (text:string)=>({width:text.length*12});if(key==='createLinearGradient')return ()=>({addColorStop(){}});return Reflect.get(target,key)??(()=>{});}})})}});
 try{
  const [{createWorld},{District},{default:cerea}]=await Promise.all([import('../src/world/World'),import('../src/world/district'),import('../public/maps/cerea.json')]);
  const context=new District(cerea),world=new (createWorld(context).World)(),parked=(world as unknown as {parked:{detailedCars:{x:number;z:number}[]}}).parked;
  // One frame at each street node of the map, so some frames start beside a row of unbuilt cars.
  const deltas:number[]=[];
  for(const node of cerea.nodes){
   const before=new Set(parked.detailedCars.map(c=>`${c.x},${c.z}`));
   world.beginFrame();world.updateFrame(node);world.updateFrame(node);
   deltas.push(parked.detailedCars.filter(c=>!before.has(`${c.x},${c.z}`)).length);
  }
  assert.ok(deltas.every(d=>d<=PARKED_CAR_LOD.buildsPerUpdate),`at most ${PARKED_CAR_LOD.buildsPerUpdate} new full cars a frame, got ${Math.max(...deltas)}`);
  assert.ok(deltas.includes(PARKED_CAR_LOD.buildsPerUpdate),'some frames have more cars waiting than the budget');
 }finally{if(previous)Object.defineProperty(globalThis,'document',previous);else Reflect.deleteProperty(globalThis,'document');}
});
