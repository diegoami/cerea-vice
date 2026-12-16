import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {DayNight,daylightAt} from '../src/world/DayNight';
// three.js's own light set-up, so the test reads the direction the renderer uploads (#165).
import {WebGLLights} from 'three/src/renderers/webgl/WebGLLights.js';
test('sun, moon, stars and illumination follow a repeating day and preserve east/west',()=>{
 const canvas=()=>({width:0,height:0,getContext:()=>new Proxy({}, {get:(_t,k)=>k==='createLinearGradient'?()=>({addColorStop(){}}):()=>{},set:()=>true})});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:canvas}});
 const scene=new THREE.Scene();scene.fog=new THREE.Fog(0,160,300);const cycle=new DayNight(scene);
 cycle.update(6);assert.ok(cycle.sun.position.x>900);cycle.update(18);assert.ok(cycle.sun.position.x< -900);
 cycle.update(12);assert.ok(cycle.sunDisc.visible);assert.equal(cycle.moonDisc.visible,false);assert.equal((cycle.stars.material as THREE.PointsMaterial).opacity,0);
 cycle.update(0);assert.equal(cycle.sunDisc.visible,false);assert.ok(cycle.moonDisc.visible);assert.ok((cycle.stars.material as THREE.PointsMaterial).opacity>.8);
 assert.equal(daylightAt(12),daylightAt(36));cycle.position({x:400,z:-200},0);assert.equal(cycle.group.position.x,400);cycle.dispose();assert.equal(cycle.group.parent,null);
 const south=new DayNight(scene,-34);south.update(12);assert.ok(south.sun.position.z<0);south.dispose();
});

test('the sky light comes from straight above wherever the taxi stands in the render frame (#151)',()=>{
 // three.js takes a hemisphere light's direction from its world position; following the taxi turned it sideways.
 // The assertion reads what WebGLLights uploads, so a change in how three.js derives it is caught too.
 const canvas=()=>({width:0,height:0,getContext:()=>new Proxy({}, {get:(_t,k)=>k==='createLinearGradient'?()=>({addColorStop(){}}):()=>{},set:()=>true})});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:canvas}});
 const scene=new THREE.Scene(),cycle=new DayNight(scene);
 for(const point of [{x:0,z:0},{x:-120,z:-59},{x:300,z:-280}]){
  cycle.position(point,.97);scene.updateMatrixWorld(true);
  // An identity view, so the uploaded view-space direction is the world direction.
  const lights:THREE.Light[]=[];scene.traverseVisible(o=>{if((o as THREE.Light).isLight)lights.push(o as THREE.Light);});
  const uploaded=new WebGLLights({has:()=>false} as unknown as ConstructorParameters<typeof WebGLLights>[0]),camera=new THREE.PerspectiveCamera();camera.updateMatrixWorld();
  uploaded.setup(lights);uploaded.setupView(lights,camera);
  assert.equal(uploaded.state.hemi.length,1,'one sky light');const up=(uploaded.state.hemi[0].direction as THREE.Vector3).clone();
  // A taxi camera turned to the taxi's heading and tilted down: the renderer must hand the shader world up
  // in that camera's view space (#167). With the identity view above, a missing transform would go unseen.
  const taxi=new THREE.PerspectiveCamera();taxi.position.set(point.x,1.3,point.z);taxi.rotation.set(-.2,-.97,0,'YXZ');taxi.updateMatrixWorld();
  uploaded.setupView(lights,taxi);
  const seen=uploaded.state.hemi[0].direction as THREE.Vector3,expected=new THREE.Vector3(0,1,0).transformDirection(taxi.matrixWorldInverse);
  assert.ok(seen.distanceTo(expected)<1e-6,`taxi view: sky light ${seen.toArray().map(v=>v.toFixed(2))}, expected ${expected.toArray().map(v=>v.toFixed(2))}`);
  assert.ok(Math.abs(expected.y-1)>.01,'the taxi camera really is turned, so this checks the transform');
  assert.ok(up.y>.999,`sky light from ${up.x.toFixed(2)},${up.y.toFixed(2)},${up.z.toFixed(2)} at ${point.x},${point.z}`);
 }
 cycle.dispose();assert.equal(cycle.ambient.parent,null,'removed with the cycle');
});
