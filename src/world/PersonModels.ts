import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {material} from './builders';
import {personModel as colours} from './palette';

/**
 * Chunky, slightly cartoonish people built in code (#94, phase 3): a big round
 * head with white eyes and dark pupils, rounded capsule limbs and body, and
 * per-identity hair, outfit, hat, bag, height and build. No files are loaded.
 * Figures face -z with their feet on y=0.
 */
export type Outfit='trousers'|'skirt'|'dress'|'coat';
export type Hair='short'|'long'|'bun'|'bald';
export type Hat='none'|'cap'|'beret';
export interface Look {
 skin:number;hair:number;top:number;bottom:number;shoes:number;
 outfit:Outfit;hairStyle:Hair;hat:Hat;hatColour:number;bag:boolean;bagColour:number;
 height:number;build:number;
}
const pick=<T>(list:readonly T[],n:number)=>list[n%list.length];
/** Deterministic look for an identity; the same passenger always looks the same. */
export function personLook(identity:string):Look{
 let hash=2166136261;for(const c of identity)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
 const bits=(shift:number,mod:number)=>Math.floor(hash/2**shift)%mod,n=(i:number)=>Math.imul(hash^(i*0x9e3779b9),0x85ebca6b)>>>0;
 const outfit=pick(['trousers','trousers','skirt','dress','coat'] as const,n(1)),top=pick(colours.tops,n(2));
 return {
  skin:pick(colours.skins,n(3)),hair:pick(colours.hair,n(4)),top,
  bottom:outfit==='dress'||outfit==='coat'?top:pick(colours.bottoms,n(5)),shoes:pick(colours.shoes,n(6)),
  outfit,hairStyle:pick(['short','short','long','bun','bald'] as const,n(7)),
  hat:pick(['none','none','none','cap','beret'] as const,n(8)),hatColour:pick(colours.hats,n(9)),
  bag:bits(3,4)===0,bagColour:pick(colours.bags,n(10)),
  height:.77+bits(5,9)*.0125,build:.94+bits(9,7)*.02,
 };
}

/** Highest point of a seated passenger above the seat origin (the old figure's head top). */
export const SEATED_TOP=1.42;
type Part=(geometry:THREE.BufferGeometry,colour:number,x:number,y:number,z:number,rx?:number,rz?:number)=>THREE.Mesh;
const capsule=(radius:number,length:number)=>new THREE.CapsuleGeometry(radius,length,3,8);
const ball=(radius:number,w=10,h=8)=>new THREE.SphereGeometry(radius,w,h);

/** Limb pivots for the walking passenger; static figures have none. */
export interface Limbs {legs:[THREE.Object3D,THREE.Object3D];arms:[THREE.Object3D,THREE.Object3D]}

/**
 * Build a person. `seated` folds the legs forward for the cockpit seat.
 * `animated` keeps hip and shoulder pivots (in `userData.limbs`) for a walk
 * cycle; otherwise the figure is merged into one mesh per colour.
 */
export function createPerson(identity:string,seated=false,animated=false){
 const look=personLook(identity),group=new THREE.Group();group.name=seated?'Seated passenger':'Waiting person';
 const body=new THREE.Group();body.scale.set(look.build*look.height,look.height,look.build*look.height);group.add(body);
 const partIn=(parent:THREE.Object3D):Part=>(geometry,colour,x,y,z,rx=0,rz=0)=>{const m=new THREE.Mesh(geometry,material(colour));m.position.set(x,y,z);m.rotation.set(rx,0,rz);parent.add(m);return m;};
 const part=partIn(body);
 const hip=seated?.42:.84,waist=hip+.08,shoulder=waist+.6,neck=shoulder+.1,head=neck+.24;
 const legColour=look.outfit==='trousers'?look.bottom:look.skin;
 // Legs, each hanging from a hip pivot so the walker can swing them.
 const legs:THREE.Object3D[]=[];
 for(const side of [-1,1]){
  const pivot=new THREE.Group();pivot.position.set(side*.11,hip,0);body.add(pivot);legs.push(pivot);const leg=partIn(pivot);
  if(seated){
   leg(capsule(.09,.3),legColour,0,0,-.2,Math.PI/2);
   leg(capsule(.085,.26),legColour,0,-.24,-.4);
   leg(new THREE.BoxGeometry(.17,.1,.27),look.shoes,0,-.42,-.45);
  }else{
   leg(capsule(.09,.56),legColour,0,-.37,0);
   leg(new THREE.BoxGeometry(.17,.1,.27),look.shoes,0,-hip+.05,-.05);
  }
 }
 // Torso: a rounded body, with a flared skirt or coat hem where the outfit has one.
 part(capsule(.22,.36),look.top,0,waist+.3,0).scale.set(1,1,.78);
 if(!seated&&look.outfit!=='trousers'){
  const hem=look.outfit==='coat'?.45:look.outfit==='dress'?.42:.36;
  part(new THREE.CylinderGeometry(.21,.3,hem,10),look.outfit==='skirt'?look.bottom:look.top,0,waist+.02-hem/2+.06,0).scale.set(1,1,.82);
 }else if(seated&&look.outfit!=='trousers')part(new THREE.BoxGeometry(.42,.12,.42),look.outfit==='skirt'?look.bottom:look.top,0,hip+.02,-.17);
 // Arms from shoulder pivots, with round hands; a bag hangs from one hand.
 const arms:THREE.Object3D[]=[];
 for(const side of [-1,1]){
  const pivot=new THREE.Group();pivot.position.set(side*.29,shoulder,0);pivot.rotation.z=side*.1;body.add(pivot);arms.push(pivot);const arm=partIn(pivot);
  if(seated){arm(capsule(.075,.22),look.top,0,-.17,0);arm(capsule(.07,.2),look.top,0,-.36,-.12,-1.1);arm(ball(.08,8,6),look.skin,0,-.44,-.28);}
  else{
   arm(capsule(.075,.46),look.top,0,-.3,0);arm(ball(.08,8,6),look.skin,0,-.62,0);
   if(look.bag&&side===1){arm(new THREE.BoxGeometry(.08,.03,.03),colours.strap,0,-.68,0);arm(new THREE.BoxGeometry(.1,.26,.34),look.bagColour,.04,-.84,0);}
  }
 }
 // Head: big and round, with cartoon eyes, a nose and the hair or hat on top.
 part(capsule(.07,.06),look.skin,0,neck,0);
 part(ball(.25,12,10),look.skin,0,head,0);
 for(const side of [-1,1]){part(ball(.06,8,6),colours.eyeWhite,side*.09,head+.04,-.205);part(ball(.032,6,5),colours.pupil,side*.09,head+.04,-.255);}
 part(ball(.045,6,5),look.skin,0,head-.04,-.25);
 part(new THREE.BoxGeometry(.1,.025,.02),colours.mouth,0,head-.12,-.225);
 const cap=(r:number)=>new THREE.SphereGeometry(r,12,6,0,Math.PI*2,0,Math.PI/2);
 if(look.hairStyle!=='bald')part(cap(.265),look.hair,0,head+.02,.02,-.25);
 if(look.hairStyle==='long')part(capsule(.17,.24),look.hair,0,head-.12,.13).scale.set(1.3,1,.6);
 if(look.hairStyle==='bun'&&look.hat==='none')part(ball(.11,8,6),look.hair,0,head+.24,.12);
 if(look.hat==='cap'){part(new THREE.SphereGeometry(.27,12,5,0,Math.PI*2,0,Math.PI/2.4),look.hatColour,0,head+.06,.01);part(new THREE.CylinderGeometry(.16,.16,.025,10,1,false,Math.PI/2,Math.PI),look.hatColour,0,head+.1,-.22);}
 if(look.hat==='beret')part(new THREE.CylinderGeometry(.27,.25,.08,12),look.hatColour,0,head+.2,.02,0,.18);
 // The seated passenger must fit under the cockpit roof, like the figure it replaces.
 if(seated){const top=new THREE.Box3().setFromObject(group).max.y;if(top>SEATED_TOP)body.scale.y*=SEATED_TOP/top;}
 if(animated){group.userData.limbs={legs,arms} as Limbs;return group;}
 return mergeByColour(group);
}

/**
 * The cheap stand-in for a person far from the taxi: eight to ten boxes in the
 * same colours, height and build as the full figure, so the swap is a change of
 * detail, not of who stands there. The arms stand clear of the torso and end in
 * hands, so they still read as arms. 96 to 120 triangles in at most four colours.
 */
export function createDistantPerson(identity:string){
 const look=personLook(identity),group=new THREE.Group();group.name='Distant person';
 const s=look.height,w=look.build*look.height,add=(x:number,y:number,z:number,bw:number,bh:number,bd:number,colour:number)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(bw*w,bh*s,bd*w),material(colour));m.position.set(x*w,y*s,z*w);group.add(m);};
 const legColour=look.outfit==='trousers'?look.bottom:look.skin;
 for(const side of [-1,1]){add(side*.11,.42,0,.17,.84,.18,legColour);add(side*.36,1.24,0,.13,.56,.2,look.top);add(side*.36,.9,0,.12,.12,.12,look.skin);}
 add(0,1.24,0,.46,.66,.32,look.top);
 if(look.outfit!=='trousers')add(0,.8,0,.5,look.outfit==='coat'?.42:.34,.4,look.outfit==='skirt'?look.bottom:look.top);
 add(0,1.8,0,.46,.46,.44,look.skin);
 if(look.hat!=='none')add(0,2.06,0,.5,.12,.48,look.hatColour);
 else if(look.hairStyle!=='bald')add(0,2.04,.04,.5,.14,.48,look.hair);
 return mergeByColour(group);
}

/** One draw call per colour, rather than one per body part. */
function mergeByColour(group:THREE.Group){
 group.updateMatrixWorld(true);const batches=new Map<THREE.Material,THREE.BufferGeometry[]>(),meshes:THREE.Mesh[]=[];
 group.traverse(o=>{if(o instanceof THREE.Mesh)meshes.push(o);});
 for(const mesh of meshes){
  const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),expanded=geometry.index?geometry.toNonIndexed():geometry;if(expanded!==geometry)geometry.dispose();
  const list=batches.get(mesh.material as THREE.Material)??[];list.push(expanded);batches.set(mesh.material as THREE.Material,list);mesh.geometry.dispose();
 }
 group.clear();
 for(const [mat,parts] of batches){group.add(new THREE.Mesh(mergeGeometries(parts,false)!,mat));for(const g of parts)g.dispose();}
 return group;
}

/** Swing an animated figure's limbs; `phase` advances one stride per unit. */
export function walkPose(figure:THREE.Object3D,phase:number,stride=1){
 const limbs=figure.userData.limbs as Limbs|undefined;if(!limbs)return;
 const swing=Math.sin(phase*Math.PI*2)*.55*stride;
 limbs.legs[0].rotation.x=swing;limbs.legs[1].rotation.x=-swing;
 limbs.arms[0].rotation.x=-swing*.8;limbs.arms[1].rotation.x=swing*.8;
}
