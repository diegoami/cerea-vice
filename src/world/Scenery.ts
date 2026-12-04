import {createPerson} from './People';
import {buildCar,carVariant} from './CarModels';
import * as THREE from 'three';
import { roadWidth, inRect, pointInPolygon, projectToSegment, type Point } from "./district";
import { box, material } from './builders';
import { District } from "./district";
import { facades, shutters, facadeTrim as trim, props } from './palette';
export interface PropPlan extends Point {kind:'tree'|'lamp'|'car'|'person'|'bench'|'dog'|'cow'|'planter';angle:number;
 /** Identity for variants; a tile passes the world position, since its x/z are tile-local. */
 seed?:string;}
export interface Sightline {position:Point;viewpoint?:Point}
/** A parked car's footprint, bumpers and lamps included, and its gap from the carriageway edge. */
export const PARKED={length:4.3,width:1.75};
export const KERB_GAP=.15;
export function createScenery(context:District){
const {district,roads,nodeById,isPaved}=context;
// Façades vary by 65 m block; a "full" district varies them building by building (#24).
function facadeVariant(x:number,z:number){return district.preset==='full'||district.taxi?.endless?Math.abs(Math.round(x*7+z*13))%(district.taxi?.endless?8:4):Math.abs(Math.floor(x/65)*13+Math.floor(z/65)*7)%4;}
const lively=Boolean(district.taxi?.endless);
let lampGlow:THREE.MeshBasicMaterial|undefined;
const palette=lively?[...facades,0x9fb9c9,0xb8c5a1,0xe1b8ad,0xe6d59a]:facades;
function facadeColor(x:number,z:number){return palette[facadeVariant(x,z)];}
function paintedFacade(variant:number,ground=false){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const c=canvas.getContext('2d')!;
  c.fillStyle='#'+palette[variant].toString(16);c.fillRect(0,0,128,128);
  c.fillStyle=trim.plinth;c.fillRect(0,120,128,8);c.fillRect(0,1,128,3);
  for(const x of [20,82]){
    c.fillStyle=trim.frame;c.fillRect(x-3,22,35,64);
    c.fillStyle=trim.glass;c.fillRect(x,25,29,56);
    c.fillStyle=shutters[variant%shutters.length];
    for(const side of [-1,1]){const sx=x+(side<0?-13:29);c.fillRect(sx,23,12,61);c.strokeStyle=trim.slat;for(let y=28;y<80;y+=6){c.beginPath();c.moveTo(sx,y);c.lineTo(sx+12,y);c.stroke();}}
    c.fillStyle=trim.mullion;c.fillRect(x+13,25,2,56);c.fillRect(x,50,29,2);
  }
  // Every fourth frontage includes a little glazed shop door; never goal-dependent.
  if(ground&&variant===2){c.fillStyle='#463d35';c.fillRect(42,62,37,66);c.fillStyle=trim.doorGlass;c.fillRect(47,68,27,37);c.fillStyle='#e3c584';c.fillRect(68,110,3,3);c.fillStyle='#775a48';c.fillRect(34,54,53,9);}
  const texture=new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;
  texture.magFilter=THREE.NearestFilter;
  return new THREE.MeshLambertMaterial({map:texture});
}
function roofGeometry(points:Point[],holes:Point[][],height:number){
  const shape=new THREE.Shape(points.map(p=>new THREE.Vector2(p.x,-p.z)));
  shape.holes=holes.map(r=>new THREE.Path(r.map(p=>new THREE.Vector2(p.x,-p.z))));
  const flat=new THREE.ShapeGeometry(shape).toNonIndexed();
  const p=flat.getAttribute('position');const vertices:number[]=[];const uv:number[]=[];
  for(let i=0;i<p.count;i+=3){
    const a=new THREE.Vector3(p.getX(i),height,-p.getY(i));
    const b=new THREE.Vector3(p.getX(i+1),height,-p.getY(i+1));
    const c=new THREE.Vector3(p.getX(i+2),height,-p.getY(i+2));
    const center=a.clone().add(b).add(c).multiplyScalar(1/3);
    const area=b.clone().sub(a).cross(c.clone().sub(a)).length()/2;
    center.y+=Math.min(1.8,area/(a.distanceTo(b)+b.distanceTo(c)+c.distanceTo(a)));
    for(const pair of [[a,b],[b,c],[c,a]])for(const v of [pair[0],center,pair[1]]){vertices.push(v.x,v.y,v.z);uv.push(v.x/2,v.z/2);}
  }
  flat.dispose();const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();return geometry;
}
function createFacadeMaterials(){
  const mats=palette.map((_c,v)=>v).map(v=>paintedFacade(v));
  const groundMats=palette.map((_c,v)=>v).map(v=>paintedFacade(v,true));
  const tile=document.createElement('canvas');tile.width=32;tile.height=32;const c=tile.getContext('2d')!;
  c.fillStyle='#915b47';c.fillRect(0,0,32,32);c.strokeStyle='#bd8058';c.lineWidth=2;
  for(let x=0;x<=32;x+=8){c.beginPath();c.moveTo(x,0);c.lineTo(x,32);c.stroke();}
  for(let y=0;y<=32;y+=8){c.beginPath();c.moveTo(0,y);c.lineTo(32,y);c.stroke();}
  const map=new THREE.CanvasTexture(tile);map.wrapS=map.wrapT=THREE.RepeatWrapping;map.colorSpace=THREE.SRGBColorSpace;map.magFilter=THREE.NearestFilter;
  const roof=new THREE.MeshLambertMaterial({map,side:THREE.DoubleSide});
  for(const m of [...mats,...groundMats,roof])m.userData.shared=true;
  return {mats,groundMats,roof};
}
function decorateBuildings(parent:THREE.Group,buildings=district.buildings,surfaces=createFacadeMaterials(),paletteOrigin:Point={x:0,z:0}){
  const {mats,groundMats,roof}=surfaces;
  for(const building of buildings){
    const points=building.points??[{x:building.x-building.width/2,z:building.z-building.depth/2},{x:building.x+building.width/2,z:building.z-building.depth/2},{x:building.x+building.width/2,z:building.z+building.depth/2},{x:building.x-building.width/2,z:building.z+building.depth/2}];
    parent.add(new THREE.Mesh(roofGeometry(points,building.holes??[],building.height+.02),roof));
    for(const ring of [points,...(building.holes??[])])for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];const length=Math.hypot(b.x-a.x,b.z-a.z);if(length<.00001)continue;
      let nx=-(b.z-a.z)/length,nz=(b.x-a.x)/length;
      const mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};const probe={x:mid.x+nx*.1,z:mid.z+nz*.1};if(pointInPolygon(probe,points)&&!(building.holes??[]).some(hole=>pointInPolygon(probe,hole))){nx=-nx;nz=-nz;}
      const groundHeight=Math.min(3.2,building.height);
      for(const [bottom,h,mat] of [[0,groundHeight,groundMats[facadeVariant(building.x+paletteOrigin.x,building.z+paletteOrigin.z)]],[groundHeight,building.height-groundHeight,mats[facadeVariant(building.x+paletteOrigin.x,building.z+paletteOrigin.z)]]] as const){
        if(h<=0)continue;
        const geometry=new THREE.PlaneGeometry(length,h);
        const uv=geometry.getAttribute('uv');for(let j=0;j<uv.count;j++)uv.setXY(j,uv.getX(j)*length/4,uv.getY(j)*h/3.2);
        const mesh=new THREE.Mesh(geometry,mat);
        mesh.position.set(mid.x, bottom+h/2,mid.z);mesh.rotation.y=Math.atan2(nx,nz);parent.add(mesh);
      }
    }
  }
}
function planProps(signs:Sightline[]=[]):PropPlan[]{
 const result:PropPlan[]=[];
 if(district.preset==='sketch')return result; // A sketch has no trees, lamps, parked cars or bystanders.
 for(let i=0;i<roads.length;i+=3){const road=roads[i],a=nodeById(road.a),b=nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z);if(length<14)continue;
  const kind=(['tree','lamp','car','person'] as const)[i%4];
  const radius=kind==='tree'?2.3:kind==='car'?2.3:kind==='lamp'?1:.5;
  const ux=(b.x-a.x)/length,uz=(b.z-a.z)/length,mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
  // A parked car stands at the kerb on the traffic side, nose in the direction of travel; the rest stand back on the verge.
  const side=kind==='car'&&district.drivingSide==='left'?-1:1,nx=-uz*side,nz=ux*side;
  const offset=kind==='car'?roadWidth(road)/2+KERB_GAP+PARKED.width/2:roadWidth(road)/2+radius+1.8;
  const p={x:mid.x+nx*offset,z:mid.z+nz*offset};
  const bounds=district.bounds;if(p.x<bounds.minX+4||p.x>bounds.maxX-4||p.z<bounds.minZ+4||p.z>bounds.maxZ-4)continue;
  // A car's footprint is probed on a 5 × 3 grid: every corner, the middle of every edge and points between.
  const probes=kind==='car'
   ?[-1,-.5,0,.5,1].map(f=>f*PARKED.length/2).flatMap(along=>[-PARKED.width/2,0,PARKED.width/2].map(across=>({x:p.x+ux*along+nx*across,z:p.z+uz*along+nz*across})))
   :[-radius,0,radius].flatMap(dx=>[-radius,0,radius].map(dz=>({x:p.x+dx,z:p.z+dz})));
  const clearance=kind==='car'?.3:.5;
  if(probes.some(q=>isPaved(q)||context.inWaterArea(q)||context.buildings.at(q,clearance).some(r=>inRect(q,r,-clearance))||district.parkingZones.some(r=>inRect(q,r,-2))))continue;
  if(signs.some(sign=>Math.hypot(sign.position.x-p.x,sign.position.z-p.z)<5||(sign.viewpoint&&Math.hypot(projectToSegment(p,sign.position,sign.viewpoint).x-p.x,projectToSegment(p,sign.position,sign.viewpoint).z-p.z)<3)))continue;
  if(result.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<15))continue;
  result.push({...p,kind,angle:Math.atan2(-uz,ux)});
 }
 return result;
}
function planLife(bounds:{minX:number;maxX:number;minZ:number;maxZ:number},rural:boolean,signs:Sightline[]=[]):PropPlan[]{
 if(!lively||district.preset==='sketch')return [];
 const seed=Math.abs(Math.floor(bounds.minX)*31+Math.floor(bounds.minZ)*73),kinds=rural?['cow','tree','dog'] as const:['bench','person','planter','dog'] as const;
 for(let i=0;i<18;i++){
  const p={x:bounds.minX+8+((seed*17+i*67)%233),z:bounds.minZ+8+((seed*47+i*89)%233)};
  const nearby=context.roadGrid.at(p,rural?50:25);
  const near=nearby.map(r=>{const q=projectToSegment(p,nodeById(r.a),nodeById(r.b));return {distance:Math.hypot(q.x-p.x,q.z-p.z)};}).sort((a,b)=>a.distance-b.distance)[0];if(!near||near.distance<7||near.distance>(rural?45:22)||context.inWaterArea(p))continue;
  if([-2,0,2].some(dx=>[-2,0,2].some(dz=>isPaved({x:p.x+dx,z:p.z+dz})||(lively&&context.inWaterArea({x:p.x+dx,z:p.z+dz}))||context.buildings.at({x:p.x+dx,z:p.z+dz},1).some(b=>inRect({x:p.x+dx,z:p.z+dz},b,-1))||district.parkingZones.some(b=>inRect({x:p.x+dx,z:p.z+dz},b,-3)))))continue;
  if(signs.some(s=>Math.hypot(s.position.x-p.x,s.position.z-p.z)<6))continue;
  return [{...p,kind:kinds[(seed+i)%kinds.length],angle:(seed%628)/100}];
 }
 return [];
}
function dressStreets(parent:THREE.Group,signs:Sightline[]=[],planned=planProps(signs)){
 for(const p of planned){
  const group=new THREE.Group();group.position.set(p.x,0,p.z);group.rotation.y=p.angle;parent.add(group);
  if(p.kind==='tree'){box(group,0,1.5,0,.35,3,.35,props.trunk);const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(2,0),material(props.crown));crown.position.y=3.4;group.add(crown);}
  if(p.kind==='lamp'){box(group,0,2.7,0,.16,5.4,.16,props.post);const head=box(group,.4,5.4,0,1.2,.15,.4,props.lampHead);if(lively)(head as THREE.Mesh).material=lampGlow??=new THREE.MeshBasicMaterial({color:props.lampHead});}
  // Parked cars use the shared material cache so the tile batcher can merge them.
  if(p.kind==='car'){const v=carVariant(p.seed??`${p.x}/${p.z}`);buildCar(group,v.kind,v.colour,colour=>material(colour));}
  if(p.kind==='person')group.add(createPerson(p.seed??`${p.x}/${p.z}`));
  if(p.kind==='bench'){box(group,0,.5,0,1.9,.14,.6,props.trunk);box(group,0,.95,.25,1.9,.6,.12,props.trunk);for(const x of [-.7,.7])box(group,x,.23,0,.14,.45,.5,props.post);}
  if(p.kind==='planter'){box(group,0,.3,0,.8,.6,.8,0x9e6c53);box(group,0,.65,0,.7,.2,.7,props.crown);for(const x of [-.2,.2])box(group,x,.85,.1,.16,.15,.16,0xdfc08a);}
  if(p.kind==='dog'||p.kind==='cow'){
   const cow=p.kind==='cow',scale=cow?1.7:.75,colour=cow?0xd6d2bf:0x9a7554;
   box(group,0,.6*scale,0,1*scale,.5*scale,.45*scale,colour);box(group,-.65*scale,.78*scale,0,.42*scale,.35*scale,.35*scale,colour);
   for(const x of [-.33,.33])for(const z of [-.15,.15])box(group,x*scale,.22*scale,z*scale,.12*scale,.45*scale,.12*scale,props.tyre);
   box(group,.57*scale,.65*scale,0,.3*scale,.08*scale,.08*scale,props.trunk);
   if(cow)box(group,.1*scale,.85*scale,0,.35*scale,.02,.38*scale,props.tyre);
   else for(const z of [-.15,.15])box(group,-.65*scale,1.02*scale,z*scale,.12*scale,.22*scale,.08*scale,props.trunk);
  }
 }
}
return {facadeVariant,facadeColor,roofGeometry,createFacadeMaterials,decorateBuildings,planProps,planLife,dressStreets};
}
