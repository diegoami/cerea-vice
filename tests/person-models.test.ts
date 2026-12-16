import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createPerson,personLook,walkPose,SEATED_TOP,type Limbs} from '../src/world/PersonModels';
import {personModel} from '../src/world/palette';

const meshes=(o:THREE.Object3D)=>{const list:THREE.Mesh[]=[];o.traverse(m=>{if(m instanceof THREE.Mesh)list.push(m);});return list;};
const triangles=(o:THREE.Object3D)=>meshes(o).reduce((n,m)=>n+(m.geometry.index?m.geometry.index.count:m.geometry.getAttribute('position').count)/3,0);
const ids=Array.from({length:120},(_,i)=>`pedestrian:${i*17}:${i}/${i*3}`);

test('looks are deterministic per identity and spread over skins, clothes, hair, hats and bags',()=>{
 assert.deepEqual(personLook('Giulia'),personLook('Giulia'));
 const looks=ids.map(personLook),spread=(k:keyof ReturnType<typeof personLook>)=>new Set(looks.map(l=>l[k])).size;
 assert.equal(spread('skin'),personModel.skins.length);assert.ok(spread('top')>=7);
 assert.equal(spread('outfit'),4);assert.equal(spread('hairStyle'),4);assert.equal(spread('hat'),3);assert.equal(spread('bag'),2);
 assert.ok(looks.every(l=>l.outfit==='trousers'||l.outfit==='skirt'||l.bottom===l.top),'a dress or coat is one garment');
});

test('a standing figure is a cartoon person on the ground, facing -z, merged to one mesh per colour',()=>{
 for(const id of ids.slice(0,40)){
  const person=createPerson(id),box=new THREE.Box3().setFromObject(person),parts=meshes(person);
  assert.ok(Math.abs(box.min.y)<.02,`${id} stands on the ground (${box.min.y.toFixed(3)})`);
  assert.ok(box.max.y>1.55&&box.max.y<1.95,`${id} height ${box.max.y.toFixed(2)}`);
  assert.equal(new Set(parts.map(m=>m.material)).size,parts.length,'one mesh per colour');
  assert.ok(triangles(person)<=3000,`${id}: ${triangles(person)} triangles`);
  const pupils=parts.find(m=>(m.material as THREE.MeshLambertMaterial).color.getHex()===personModel.pupil)!;
  assert.ok(new THREE.Box3().setFromObject(pupils).getCenter(new THREE.Vector3()).z<-.15,'eyes look forward (-z)');
 }
});

test('the seated passenger fits under the cockpit roof',()=>{
 for(const id of ids){const top=new THREE.Box3().setFromObject(createPerson(id,true)).max.y;assert.ok(top<=SEATED_TOP+1e-6&&top>1.2,`${id} seated top ${top.toFixed(2)}`);}
});

test('capping the seated height keeps the passenger\'s width',()=>{
 // Only the height is capped. Relative to its build, a capped figure is exactly as wide as an uncapped one;
 // scaling every axis would make the capped ones up to 7% narrower.
 const ratios={capped:[] as number[],free:[] as number[]};
 for(const id of ids){
  const look=personLook(id),seated=new THREE.Box3().setFromObject(createPerson(id,true));
  (seated.max.y>SEATED_TOP-1e-6?ratios.capped:ratios.free).push((seated.max.x-seated.min.x)/(look.build*look.height));
 }
 assert.ok(ratios.capped.length>5&&ratios.free.length>5,`both kinds present (${ratios.capped.length} capped, ${ratios.free.length} not)`);
 const all=[...ratios.capped,...ratios.free];
 assert.ok(Math.max(...all)-Math.min(...all)<.005,`width per build ${Math.min(...all).toFixed(4)}–${Math.max(...all).toFixed(4)}`);
});

test('the walking passenger swings opposite legs and arms, and stands still at rest',()=>{
 const walker=createPerson('Giulia',false,true),limbs=walker.userData.limbs as Limbs;
 assert.ok(limbs&&limbs.legs.length===2&&limbs.arms.length===2);
 walkPose(walker,.25,1);
 assert.ok(limbs.legs[0].rotation.x>.4&&limbs.legs[1].rotation.x<-.4,'legs swing apart');
 assert.ok(Math.sign(limbs.arms[0].rotation.x)===-Math.sign(limbs.legs[0].rotation.x),'each arm swings against its leg');
 const box=new THREE.Box3().setFromObject(walker);assert.ok(box.min.y>-.05,'a stride never sinks into the ground');
 walkPose(walker,.25,0);assert.ok([...limbs.legs,...limbs.arms].every(l=>l.rotation.x===0||Object.is(l.rotation.x,-0)));
 assert.equal(createPerson('Giulia').userData.limbs,undefined,'roadside figures stay merged');
});

test('a distant stand-in matches the full figure in colours and size at a fraction of the cost',async()=>{
 const {createDistantPerson}=await import('../src/world/PersonModels');
 for(const id of ids.slice(0,40)){
  const full=new THREE.Box3().setFromObject(createPerson(id)),far=createDistantPerson(id),box=new THREE.Box3().setFromObject(far);
  assert.ok(Math.abs(box.min.y)<.01&&Math.abs(box.max.y-full.max.y)<.25,`${id}: ${box.max.y.toFixed(2)} vs ${full.max.y.toFixed(2)}`);
  assert.ok(triangles(far)>=96&&triangles(far)<=120&&meshes(far).length<=4,`${id}: ${triangles(far)} triangles, ${meshes(far).length} colours`);
  // The arms stand clear of the torso, so the figure still reads as a person with arms.
  const look0=personLook(id),w=look0.build*look0.height;
  assert.ok(box.max.x-box.min.x>=.84*w,`${id}: arms stand out (${((box.max.x-box.min.x)/w).toFixed(2)} × build)`);
  const look=personLook(id),colours=new Set(meshes(far).map(m=>(m.material as THREE.MeshLambertMaterial).color.getHex()));
  assert.ok(colours.has(look.skin)&&colours.has(look.top),'same skin and clothes');
 }
});

test('a tile draws cheap people until the taxi is near, then full figures, and back',async()=>{
 const {renderTile}=await import('../src/world/streaming/renderTile');const {TileMaterials}=await import('../src/world/streaming/TileMaterials');
 const {PEOPLE_RADIUS}=await import('../src/world/streaming/TileStream');const {District}=await import('../src/world/district');
 const {readFileSync}=await import('node:fs');
 const g=globalThis as {document?:unknown};const had=g.document;
 const context2d=new Proxy({},{get:(_t,k)=>k==='measureText'?()=>({width:10}):()=>{}, set:()=>true});
 g.document??={createElement:()=>({width:0,height:0,getContext:()=>context2d})};
 try{
  const context=new District(JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8'))),ref=context.district.streaming!.tiles[0];
  const flat=new THREE.MeshLambertMaterial(),surfaces={mats:[flat],groundMats:[flat],roof:flat};
  const spot=(i:number)=>({x:ref.bounds.minX+60+i*20,z:ref.bounds.minZ+60,kind:'person' as const,angle:0});
  const tile=renderTile(context,{version:1,id:ref.id,provenance:{} as never,buildings:[],roads:[],features:[],landmarks:[],bays:[],plates:[],boards:[],props:[0,1,2].map(spot)} as never,ref,surfaces as never,new TileMaterials());
  const named=(name:string)=>tile.group.getObjectByName(name)!;
  const count=(o:THREE.Object3D)=>triangles(o),far={x:1e6,z:1e6};
  assert.ok(count(named('distant-people'))>0&&count(named('near-people'))===0&&named('distant-people').visible,'far away: cheap figures only');
  tile.updatePlates(PEOPLE_RADIUS.show,far);
  assert.ok(count(named('near-people'))>3*1000&&!named('distant-people').visible,'near: full figures replace them');
  tile.updatePlates((PEOPLE_RADIUS.show+PEOPLE_RADIUS.hide)/2,far);assert.ok(count(named('near-people'))>0,'hysteresis keeps them');
  tile.updatePlates(PEOPLE_RADIUS.hide+1,far);
  assert.ok(count(named('near-people'))===0&&named('distant-people').visible,'leaving: full figures are freed');
  tile.dispose();
 }finally{if(had===undefined)delete g.document;}
});

test('full figures stand where the stand-ins stood on a tile already placed and drawn (#151)',async()=>{
 // The figures are built when the taxi comes near, after the tile has been positioned in the
 // render frame and drawn at least once, so its world matrix already holds the tile offset.
 const {renderTile}=await import('../src/world/streaming/renderTile');const {TileMaterials}=await import('../src/world/streaming/TileMaterials');
 const {PEOPLE_RADIUS}=await import('../src/world/streaming/TileStream');const {District}=await import('../src/world/district');
 const {readFileSync}=await import('node:fs');
 const g=globalThis as {document?:unknown};const had=g.document;
 const context2d=new Proxy({},{get:(_t,k)=>k==='measureText'?()=>({width:10}):()=>{}, set:()=>true});
 g.document??={createElement:()=>({width:0,height:0,getContext:()=>context2d})};
 try{
  const context=new District(JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8'))),ref=context.district.streaming!.tiles[0];
  const flat=new THREE.MeshLambertMaterial(),surfaces={mats:[flat],groundMats:[flat],roof:flat};
  const spot=(i:number)=>({x:ref.bounds.minX+60+i*20,z:ref.bounds.minZ+60,kind:'person' as const,angle:0});
  const tile=renderTile(context,{version:1,id:ref.id,provenance:{} as never,buildings:[],roads:[],features:[],landmarks:[],bays:[],plates:[],boards:[],props:[0,1,2].map(spot)} as never,ref,surfaces as never,new TileMaterials());
  const scene=new THREE.Scene();scene.add(tile.group);tile.group.position.set(-180,0,240);scene.updateMatrixWorld(true);
  const box=(name:string)=>new THREE.Box3().setFromObject(tile.group.getObjectByName(name)!);
  const stand=box('distant-people').getCenter(new THREE.Vector3());
  tile.updatePlates(PEOPLE_RADIUS.show,{x:1e6,z:1e6});
  const full=box('near-people').getCenter(new THREE.Vector3());
  assert.ok(full.distanceTo(stand)<1,`full figures at ${full.x.toFixed(1)},${full.z.toFixed(1)}, stand-ins at ${stand.x.toFixed(1)},${stand.z.toFixed(1)}`);
  tile.dispose();
 }finally{if(had===undefined)delete g.document;}
});

test('full figures stand where the stand-ins stand after the render frame is rebased (#165)',async()=>{
 // A rebase moves every tile group and calls updatePlates in the same tick, before anything is drawn,
 // so the tile's stored world matrix still holds the old offset when the figures are built.
 const {renderTile}=await import('../src/world/streaming/renderTile');const {TileMaterials}=await import('../src/world/streaming/TileMaterials');
 const {PEOPLE_RADIUS}=await import('../src/world/streaming/TileStream');const {District}=await import('../src/world/district');
 const {readFileSync}=await import('node:fs');
 const g=globalThis as {document?:unknown};const had=g.document;
 const context2d=new Proxy({},{get:(_t,k)=>k==='measureText'?()=>({width:10}):()=>{}, set:()=>true});
 g.document??={createElement:()=>({width:0,height:0,getContext:()=>context2d})};
 try{
  const context=new District(JSON.parse(readFileSync('public/maps/veronese/manifest.json','utf8'))),ref=context.district.streaming!.tiles[0];
  const flat=new THREE.MeshLambertMaterial(),surfaces={mats:[flat],groundMats:[flat],roof:flat};
  const spot=(i:number)=>({x:ref.bounds.minX+60+i*20,z:ref.bounds.minZ+60,kind:'person' as const,angle:0});
  const tile=renderTile(context,{version:1,id:ref.id,provenance:{} as never,buildings:[],roads:[],features:[],landmarks:[],bays:[],plates:[],boards:[],props:[0,1,2].map(spot)} as never,ref,surfaces as never,new TileMaterials());
  const scene=new THREE.Scene();scene.add(tile.group);tile.group.position.set(-180,0,240);scene.updateMatrixWorld(true);
  // The rebase: the group moves by 512 m, and the figures are built before the next draw.
  tile.group.position.set(-180+512,0,240-512);tile.updatePlates(PEOPLE_RADIUS.show,{x:1e6,z:1e6});
  scene.updateMatrixWorld(true);
  const box=(name:string)=>new THREE.Box3().setFromObject(tile.group.getObjectByName(name)!).getCenter(new THREE.Vector3());
  const full=box('near-people'),stand=box('distant-people');
  assert.ok(full.distanceTo(stand)<1,`full figures at ${full.x.toFixed(1)},${full.z.toFixed(1)}, stand-ins at ${stand.x.toFixed(1)},${stand.z.toFixed(1)}`);
  tile.dispose();
 }finally{if(had===undefined)delete g.document;}
});
