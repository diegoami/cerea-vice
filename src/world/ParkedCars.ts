import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildCar,carDimensions,carVariant} from './CarModels';
import {material} from './builders';
import {carModel} from './palette';
import type {Point} from './district';

/**
 * Parked cars (#153). Every car starts as a cheap stand-in: three boxes in its own body colour, and
 * all stand-ins of a square cell are merged into one vertex-coloured mesh (one draw call a cell).
 * Detail is per car: a car within `show` metres of the taxi is drawn in full, and goes back to its
 * stand-in beyond `hide`, so no full car is ever further than `hide` from the taxi. A cell's full cars
 * are merged by material, and a promoted car's stand-in is hidden by collapsing its triangles.
 * At most `buildsPerUpdate` full cars are built per update, nearest first; the rest keep their
 * stand-ins until their turn, so driving into a full street spreads the work over several frames.
 * A streamed world passes one shared `BuildBudget` to all its tiles and refills it once a frame, so the
 * cap holds for the whole world, not per tile (#160).
 */
export const PARKED_CAR_LOD={cell:64,show:40,hide:60,buildsPerUpdate:3};
export interface ParkedCar {x:number;z:number;angle:number;seed:string}
/** Full-car builds still allowed this frame, shared by every caller that holds the same object. */
export interface BuildBudget {remaining:number}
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
/** One full cartoon car, placed, as non-indexed geometry per material, ready to merge with its neighbours. */
function fullCar(car:ParkedCar,use:Use){
 const v=carVariant(car.seed),one=new THREE.Group();one.position.set(car.x,0,car.z);one.rotation.y=car.angle;
 buildCar(one,v.kind,v.colour,colour=>use(material(colour)));one.updateMatrixWorld(true);
 const parts=new Map<THREE.Material,THREE.BufferGeometry[]>();
 for(const mesh of [...one.children])if(mesh instanceof THREE.Mesh&&!Array.isArray(mesh.material)){
  const g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),expanded=g.index?g.toNonIndexed():g;if(expanded!==g)g.dispose();expanded.deleteAttribute('uv');
  const list=parts.get(mesh.material)??[];list.push(expanded);parts.set(mesh.material,list);mesh.geometry.dispose();
 }
 return parts;
}

/**
 * Parked cars in a parent's local coordinates; `origin` is that frame's world position, so `update`
 * can take the taxi's world position.
 */
export function createParkedCars(cars:ParkedCar[],origin:Point={x:0,z:0},use:Use=m=>m,budget?:BuildBudget){
 const group=new THREE.Group();group.name='parked-cars';
 const byCell=new Map<string,ParkedCar[]>();
 for(const car of cars){const key=`${Math.floor((car.x+origin.x)/PARKED_CAR_LOD.cell)},${Math.floor((car.z+origin.z)/PARKED_CAR_LOD.cell)}`;const list=byCell.get(key);if(list)list.push(car);else byCell.set(key,[car]);}
 const cells=[...byCell.values()].map(list=>{
  const xs=list.map(c=>c.x+origin.x),zs=list.map(c=>c.z+origin.z),pad=3;
  const parts=list.map(standInGeometry),ranges:number[]=[];let start=0;for(const g of parts){ranges.push(start);start+=g.getAttribute('position').count;}ranges.push(start);
  const far=new THREE.Mesh(mergeGeometries(parts,false)!,standIns());for(const g of parts)g.dispose();
  far.name='distant-parked-cars';group.add(far);
  const position=far.geometry.getAttribute('position') as THREE.BufferAttribute;
  return {cars:list,far,ranges,original:Float32Array.from(position.array as Float32Array),
   built:new Map<number,Map<THREE.Material,THREE.BufferGeometry[]>>(),near:undefined as THREE.Group|undefined,
   bounds:{minX:Math.min(...xs)-pad,maxX:Math.max(...xs)+pad,minZ:Math.min(...zs)-pad,maxZ:Math.max(...zs)+pad}};
 });
 type Cell=typeof cells[number];
 const freeParts=(parts:Map<THREE.Material,THREE.BufferGeometry[]>)=>{for(const list of parts.values())for(const g of list)g.dispose();};
 const freeNear=(cell:Cell)=>{if(!cell.near)return;cell.near.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});cell.near.removeFromParent();cell.near=undefined;};
 /** Rebuild a cell's merged full cars and collapse exactly their stand-ins. */
 const refresh=(cell:Cell)=>{
  freeNear(cell);
  const batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
  for(const parts of cell.built.values())for(const [mat,list] of parts){const all=batches.get(mat)??[];all.push(...list);batches.set(mat,all);}
  if(batches.size){cell.near=new THREE.Group();cell.near.name='near-parked-cars';for(const [mat,list] of batches)cell.near.add(new THREE.Mesh(mergeGeometries(list,false)!,mat));group.add(cell.near);}
  const position=cell.far.geometry.getAttribute('position') as THREE.BufferAttribute,array=position.array as Float32Array;
  cell.cars.forEach((_car,i)=>{const from=cell.ranges[i]*3,to=cell.ranges[i+1]*3;if(cell.built.has(i))array.fill(0,from,to);else array.set(cell.original.subarray(from,to),from);});
  position.needsUpdate=true;
  cell.far.visible=cell.built.size<cell.cars.length;
 };
 const distanceTo=(b:{minX:number;maxX:number;minZ:number;maxZ:number},p:Point)=>Math.hypot(Math.max(b.minX-p.x,0,p.x-b.maxX),Math.max(b.minZ-p.z,0,p.z-b.maxZ));
 return {group,
  /** How many cells currently draw any full cars; for tests and profiling. */
  get detailedCells(){return cells.filter(c=>c.built.size).length;},
  /** World positions of the cars currently drawn in full; for tests and profiling. */
  get detailedCars(){return cells.flatMap(c=>[...c.built.keys()].map(i=>({x:c.cars[i].x+origin.x,z:c.cars[i].z+origin.z})));},
  update(near:Point){
   const changed=new Set<Cell>(),wanted:{cell:Cell;index:number;distance:number}[]=[];
   for(const cell of cells){
    // A cell wholly beyond `hide` draws no full cars at all.
    if(distanceTo(cell.bounds,near)>PARKED_CAR_LOD.hide){if(cell.built.size){for(const parts of cell.built.values())freeParts(parts);cell.built.clear();changed.add(cell);}continue;}
    cell.cars.forEach((car,index)=>{
     const distance=Math.hypot(car.x+origin.x-near.x,car.z+origin.z-near.z),shown=cell.built.has(index);
     if(shown&&distance>PARKED_CAR_LOD.hide){freeParts(cell.built.get(index)!);cell.built.delete(index);changed.add(cell);}
     else if(!shown&&distance<=PARKED_CAR_LOD.show)wanted.push({cell,index,distance});
    });
   }
   // Build the nearest few now; the others keep their stand-ins until a later update.
   const allowance=Math.max(0,budget?budget.remaining:PARKED_CAR_LOD.buildsPerUpdate),build=wanted.sort((a,b)=>a.distance-b.distance).slice(0,allowance);
   if(budget)budget.remaining-=build.length;
   for(const w of build){w.cell.built.set(w.index,fullCar(w.cell.cars[w.index],use));changed.add(w.cell);}
   for(const cell of changed)refresh(cell);
  },
  dispose(){for(const cell of cells){freeNear(cell);for(const parts of cell.built.values())freeParts(parts);cell.built.clear();cell.far.geometry.dispose();}group.clear();group.removeFromParent();}};
}
