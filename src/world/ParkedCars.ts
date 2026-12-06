import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildCar,carDimensions,carVariant} from './CarModels';
import {material} from './builders';
import {carModel} from './palette';
import type {Point} from './district';

/**
 * Parked cars drawn in square cells (#153). Every cell starts as cheap stand-ins: three boxes per car in
 * its own body colour, all merged into one vertex-coloured mesh, so a cell costs one draw call. A cell
 * within `show` metres of the taxi swaps to full cartoon cars (about 1,100 triangles each) and swaps back
 * beyond `hide`, so only the cars around the taxi pay for detail, however full the streets are.
 */
export const PARKED_CAR_LOD={cell:64,show:40,hide:60};
export interface ParkedCar {x:number;z:number;angle:number;seed:string}
/** Converts a car's materials, e.g. to a tile's shared material cache. */
type Use=(material:THREE.Material)=>THREE.Material;

let standInMaterial:THREE.MeshLambertMaterial|undefined;
/** One shared, never-disposed material for every stand-in. */
function standIns(){
 if(!standInMaterial){standInMaterial=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true});standInMaterial.userData.shared=true;}
 return standInMaterial;
}
/** A stand-in: lower body, glasshouse and a dark band for the wheels, sized from the car's real body. */
function standInGeometry(car:ParkedCar){
 const v=carVariant(car.seed),d=carDimensions(v.kind),parts:THREE.BufferGeometry[]=[];
 const add=(length:number,height:number,width:number,x:number,y:number,colour:number)=>{
  const g=new THREE.BoxGeometry(length,height,width).toNonIndexed();g.deleteAttribute('uv');g.translate(x,y,0);
  const c=new THREE.Color(colour),colours=new Float32Array(g.getAttribute('position').count*3);for(let i=0;i<colours.length;i+=3){colours[i]=c.r;colours[i+1]=c.g;colours[i+2]=c.b;}
  g.setAttribute('color',new THREE.BufferAttribute(colours,3));parts.push(g);
 };
 add(d.length*.86,.3,d.width-.1,0,.15,carModel.tyre);
 add(d.length,d.belt-.3,d.width,0,.3+(d.belt-.3)/2,v.colour);
 add(d.cabinLength,d.roof-d.belt,d.width-.2,d.cabinCentre,(d.belt+d.roof)/2,carModel.glass);
 const merged=mergeGeometries(parts,false)!;for(const g of parts)g.dispose();
 merged.rotateY(car.angle);merged.translate(car.x,0,car.z);return merged;
}
/** Full cartoon cars for one cell, merged by material. */
function fullCars(cars:ParkedCar[],use:Use){
 const group=new THREE.Group();
 for(const car of cars){const v=carVariant(car.seed),one=new THREE.Group();one.position.set(car.x,0,car.z);one.rotation.y=car.angle;buildCar(one,v.kind,v.colour,colour=>use(material(colour)));group.add(one);}
 group.updateMatrixWorld(true);const batches=new Map<THREE.Material,THREE.BufferGeometry[]>(),meshes:THREE.Mesh[]=[];
 group.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material))meshes.push(o);});
 for(const mesh of meshes){
  const g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),expanded=g.index?g.toNonIndexed():g;if(expanded!==g)g.dispose();expanded.deleteAttribute('uv');
  const list=batches.get(mesh.material as THREE.Material)??[];list.push(expanded);batches.set(mesh.material as THREE.Material,list);mesh.geometry.dispose();
 }
 group.clear();
 for(const [mat,parts] of batches){group.add(new THREE.Mesh(mergeGeometries(parts,false)!,mat));for(const g of parts)g.dispose();}
 return group;
}

/**
 * Parked cars in a parent's local coordinates; `origin` is that frame's world position, so `update`
 * can take the taxi's world position.
 */
export function createParkedCars(cars:ParkedCar[],origin:Point={x:0,z:0},use:Use=m=>m){
 const group=new THREE.Group();group.name='parked-cars';
 const byCell=new Map<string,ParkedCar[]>();
 for(const car of cars){const key=`${Math.floor((car.x+origin.x)/PARKED_CAR_LOD.cell)},${Math.floor((car.z+origin.z)/PARKED_CAR_LOD.cell)}`;const list=byCell.get(key);if(list)list.push(car);else byCell.set(key,[car]);}
 const cells=[...byCell.values()].map(list=>{
  // Bounds in world coordinates, widened by half a car so a car straddling the cell edge counts.
  const xs=list.map(c=>c.x+origin.x),zs=list.map(c=>c.z+origin.z),pad=3;
  const parts=list.map(standInGeometry),far=new THREE.Mesh(mergeGeometries(parts,false)!,standIns());for(const g of parts)g.dispose();
  far.name='distant-parked-cars';group.add(far);
  return {cars:list,far,near:undefined as THREE.Group|undefined,bounds:{minX:Math.min(...xs)-pad,maxX:Math.max(...xs)+pad,minZ:Math.min(...zs)-pad,maxZ:Math.max(...zs)+pad}};
 });
 const free=(g:THREE.Object3D)=>g.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});
 return {group,
  /** How many cells currently draw full cars; for tests and profiling. */
  get detailedCells(){return cells.filter(c=>c.near).length;},
  update(near:Point){
   for(const cell of cells){
    const b=cell.bounds,distance=Math.hypot(Math.max(b.minX-near.x,0,near.x-b.maxX),Math.max(b.minZ-near.z,0,near.z-b.maxZ));
    if(!cell.near&&distance<=PARKED_CAR_LOD.show){cell.near=fullCars(cell.cars,use);cell.near.name='near-parked-cars';group.add(cell.near);cell.far.visible=false;}
    else if(cell.near&&distance>PARKED_CAR_LOD.hide){free(cell.near);cell.near.removeFromParent();cell.near=undefined;cell.far.visible=true;}
   }
  },
  dispose(){for(const cell of cells){if(cell.near)free(cell.near);cell.far.geometry.dispose();}group.clear();group.removeFromParent();}};
}
