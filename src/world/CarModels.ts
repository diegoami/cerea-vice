import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {carModel} from './palette';

/**
 * Chunky, slightly cartoonish 1980s-style cars built entirely in code (#94):
 * rounded extruded bodies, a glasshouse, big wheels with hubcaps, round
 * headlamps and bumpers. Generic shapes only; no real model is copied and no
 * file is loaded. Cars are built along +x (front) with y up and z across.
 */
export type CarBodyKind='hatchback'|'saloon'|'estate'|'van'|'bubble';
export const CAR_BODIES:readonly CarBodyKind[]=['hatchback','saloon','estate','van','bubble'];
/** Paint is a hook so traffic can keep its own disposable materials. */
export type Paint=(colour:number,glow?:boolean)=>THREE.Material;

interface Spec {
 length:number;width:number;
 /** Top of the lower body (bonnet/boot line). */
 belt:number;
 /** Cabin profile: rear-bottom, rear-top, front-top and front-bottom x, and the roof height. */
 cabin:[number,number,number,number];roof:number;
 wheel:number;wheelbase:number;
}
const SPECS:Record<CarBodyKind,Spec>={
 hatchback:{length:3.6,width:1.6,belt:.92,cabin:[-1.72,-1.55,.15,.85],roof:1.45,wheel:.34,wheelbase:2.3},
 saloon:{length:3.9,width:1.62,belt:.9,cabin:[-1.05,-.75,.35,1.0],roof:1.43,wheel:.34,wheelbase:2.45},
 estate:{length:3.9,width:1.62,belt:.9,cabin:[-1.88,-1.82,.35,1.0],roof:1.46,wheel:.34,wheelbase:2.45},
 van:{length:3.9,width:1.62,belt:.95,cabin:[-1.88,-1.86,1.05,1.6],roof:1.85,wheel:.33,wheelbase:2.35},
 bubble:{length:3.0,width:1.5,belt:.85,cabin:[-1.3,-1.0,.2,.7],roof:1.42,wheel:.3,wheelbase:1.95},
};

/** Extrude a side profile across the car, centred on z, with soft rounded edges. */
function slab(points:[number,number][],width:number,round:number){
 const shape=new THREE.Shape();points.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));shape.closePath();
 const geometry=new THREE.ExtrudeGeometry(shape,{depth:Math.max(.01,width-2*round),bevelEnabled:round>0,bevelThickness:round,bevelSize:round,bevelSegments:2,curveSegments:4});
 geometry.translate(0,0,-(width-2*round)/2);return geometry;
}
/** Lower body with two wheel arches cut into its sill, as one rounded slab. */
function lowerBody(s:Spec){
 const half=s.length/2,sill=.3,arch=s.wheel+.07,r=.12,shape=new THREE.Shape();
 shape.moveTo(-half+r,sill);
 for(const cx of [-s.wheelbase/2,s.wheelbase/2]){shape.lineTo(cx-arch,sill);shape.absarc(cx,sill,arch,Math.PI,0,true);}
 shape.lineTo(half-r,sill);shape.quadraticCurveTo(half,sill,half,sill+r);
 shape.lineTo(half,s.belt-.18);shape.quadraticCurveTo(half,s.belt,half-.25,s.belt);
 shape.lineTo(-half+.2,s.belt);shape.quadraticCurveTo(-half,s.belt,-half,s.belt-.2);
 shape.lineTo(-half,sill+r);shape.quadraticCurveTo(-half,sill,-half+r,sill);
 const round=.07,geometry=new THREE.ExtrudeGeometry(shape,{depth:s.width-2*round,bevelEnabled:true,bevelThickness:round,bevelSize:round,bevelSegments:2,curveSegments:5});
 geometry.translate(0,0,-(s.width-2*round)/2);return geometry;
}

/** A body's overall size, for cheap stand-ins: length, width, belt and roof heights, and the cabin's length and centre. */
export function carDimensions(kind:CarBodyKind){
 const s=SPECS[kind],[rb,rt,ft,fb]=s.cabin,back=Math.min(rb,rt),front=Math.max(ft,fb);
 return {length:s.length,width:s.width,belt:s.belt,roof:s.roof,cabinLength:front-back,cabinCentre:(front+back)/2};
}
/** Deterministic body style and colour from any identity string. */
export function carVariant(identity:string,kinds:readonly CarBodyKind[]=CAR_BODIES){
 let hash=2166136261;for(const c of identity)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
 return {kind:kinds[hash%kinds.length],colour:carModel.paints[(hash>>>8)%carModel.paints.length]};
}

/**
 * Build a car into `parent`, front towards +x. Every part is its own mesh so a
 * tile can batch them by material; `mergeByMaterial` packs a single car.
 */
export function buildCar<T extends THREE.Object3D>(parent:T,kind:CarBodyKind,colour:number,paint:Paint){
 const s=SPECS[kind],body=paint(colour),add=(geometry:THREE.BufferGeometry,mat:THREE.Material,x=0,y=0,z=0)=>{const m=new THREE.Mesh(geometry,mat);m.position.set(x,y,z);parent.add(m);return m;};
 add(lowerBody(s),body);
 const [rb,rt,ft,fb]=s.cabin,cw=s.width-.2,belt=s.belt-.02;
 add(slab([[rb,belt],[rt,s.roof],[ft,s.roof],[fb,belt]],cw,.08),body);
 // Glass: the windscreen and back window sit just proud of the cabin slopes; side windows just proud of its flanks.
 const glass=paint(carModel.glass),lift=.07,top=s.roof-.1,slope=(a:number,b:number,y:number)=>a+(b-a)*(y-belt)/(s.roof-belt);
 // The cabin's rounded edge adds .08 m, so the glass stands .12 m proud.
 add(slab([[slope(rb,rt,belt+lift)-.12,belt+lift],[slope(rb,rt,top)-.12,top],[slope(fb,ft,top)+.12,top],[slope(fb,ft,belt+lift)+.12,belt+lift]],cw-.3,0),glass);
 const pillar=.16,sideTop=top-.02;
 add(slab([[slope(rb,rt,belt+lift)+pillar,belt+lift],[slope(rb,rt,sideTop)+pillar,sideTop],[slope(fb,ft,sideTop)-pillar,sideTop],[slope(fb,ft,belt+lift)-pillar,belt+lift]],cw+.2,0),glass);
 // A body-coloured door pillar splits the side glass.
 const pillarX=(slope(rb,rt,belt)+slope(fb,ft,belt))/2+(kind==='van'?.45:.1);
 add(new THREE.BoxGeometry(.12,s.roof-belt-.08,cw+.24),body,pillarX,(s.roof+belt)/2-.04);
 // Bumpers, wheels with bright hubcaps, round headlamps and square tail lamps.
 const trim=paint(carModel.trim),half=s.length/2;
 for(const end of [-1,1])add(new THREE.BoxGeometry(.18,.16,s.width+.04),trim,end*(half+.06),.38);
 const tyre=paint(carModel.tyre),hub=paint(carModel.hub);
 for(const x of [-s.wheelbase/2,s.wheelbase/2])for(const side of [-1,1]){
  const wheel=add(new THREE.CylinderGeometry(s.wheel,s.wheel,.24,12),tyre,x,s.wheel,side*(s.width/2-.1));wheel.rotation.x=Math.PI/2;
  const cap=add(new THREE.CylinderGeometry(s.wheel*.5,s.wheel*.5,.05,8),hub,x,s.wheel,side*(s.width/2+.03));cap.rotation.x=Math.PI/2;
 }
 const head=paint(carModel.headlamp,true),tail=paint(carModel.taillamp,true);
 for(const side of [-1,1]){
  const lamp=add(new THREE.CylinderGeometry(.12,.12,.08,10),head,half+.09,s.belt-.24,side*(s.width/2-.3));lamp.rotation.z=Math.PI/2;
  add(new THREE.BoxGeometry(.06,.14,.24),tail,-half-.09,s.belt-.24,side*(s.width/2-.25));
 }
 return parent;
}

/** Squeeze a built car (front +x) so its full length and width, lamps and hubcaps included, fit the given box. */
export function fitFootprint<T extends THREE.Object3D>(group:T,length:number,width:number):T{
 group.scale.set(1,1,1);group.updateMatrixWorld(true);const size=new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
 group.scale.set(Math.min(1,length/size.x),1,Math.min(1,width/size.z));return group;
}
/** The traffic car's collision footprint (`carFootprint` in Traffic.ts). */
export const TRAFFIC_FOOTPRINT={width:1.55,length:3.8};
/** Bodies long enough to fill the traffic footprint; the bubble car would leave half a metre of it empty. */
export const TRAFFIC_BODIES=CAR_BODIES.filter(k=>k!=='bubble');
/**
 * A traffic car: front faces -z (the direction a `Car` drives at heading 0),
 * fitted to its collision footprint and merged to one mesh per material.
 */
export function trafficCarModel(identity:string,paint:Paint){
 const group=new THREE.Group(),shell=new THREE.Group();shell.rotation.y=Math.PI/2;group.add(shell);
 const v=carVariant(identity,TRAFFIC_BODIES),car=fitFootprint(buildCar(new THREE.Group(),v.kind,v.colour,paint),TRAFFIC_FOOTPRINT.length,TRAFFIC_FOOTPRINT.width);
 shell.add(car);mergeByMaterial(car);return group;
}
/** Merge one model's meshes by material, for a car drawn on its own (traffic). */
export function mergeByMaterial(group:THREE.Object3D){
 group.updateMatrixWorld(true);const inverse=group.matrixWorld.clone().invert(),batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
 for(const child of [...group.children])if(child instanceof THREE.Mesh&&!Array.isArray(child.material)){
  const geometry=child.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,child.matrixWorld)),expanded=geometry.index?geometry.toNonIndexed():geometry;if(expanded!==geometry)geometry.dispose();
  expanded.deleteAttribute('uv');const list=batches.get(child.material)??[];list.push(expanded);batches.set(child.material,list);child.geometry.dispose();child.removeFromParent();
 }
 for(const [mat,parts] of batches){group.add(new THREE.Mesh(mergeGeometries(parts,false)!,mat));for(const g of parts)g.dispose();}
 return group;
}
