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
