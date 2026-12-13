import {createPerson} from './People';
import {createParkedCars,type BuildBudget} from './ParkedCars';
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
/**
 * Kerbside parking (#153): which streets have it, how full they are and how the places are spaced.
 * `pitch` is a place's length (car plus gap); cars on neighbouring segments keep `carGap` between centres,
 * and `otherGap` from trees, lamps and bystanders. Junctions, dead ends, corners where the street name
 * changes and turns sharper than `bendDegrees` keep `junctionGap` clear; a gentle bend needs `throughGap`.
 */
export const KERB_CARS={classes:['residential','tertiary','unclassified','living_street'],shares:[0,.35,.6,.85],pitch:6.2,carGap:5.4,otherGap:3,junctionGap:9,throughGap:.4,bendDegrees:35};
/** Points bucketed into 32 m cells, for "anything within r of p" while a plan grows (r up to 32 m). */
function buckets(){
 const cells=new Map<string,PropPlan[]>(),key=(x:number,z:number)=>`${Math.floor(x/32)},${Math.floor(z/32)}`;
 return {add(p:PropPlan){const k=key(p.x,p.z);const list=cells.get(k);if(list)list.push(p);else cells.set(k,[p]);},
  near(p:Point,r:number){const cx=Math.floor(p.x/32),cz=Math.floor(p.z/32);for(let x=cx-1;x<=cx+1;x++)for(let z=cz-1;z<=cz+1;z++)for(const q of cells.get(`${x},${z}`)??[])if(Math.hypot(q.x-p.x,q.z-p.z)<r)return true;return false;}};
}
/** A small deterministic string hash (FNV-1a), so the same street is always as full. */
function hash(text:string){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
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
/** Whether a footprint probe touches anything a prop must keep off: paving, water, a building (with clearance) or a bay. */
function blocked(probes:Point[],clearance:number){
 return probes.some(q=>isPaved(q)||context.inWaterArea(q)||context.buildings.at(q,clearance).some(r=>inRect(q,r,-clearance))||district.parkingZones.some(r=>inRect(q,r,-2)));
}
function nearSign(p:Point,signs:Sightline[]){
 return signs.some(sign=>Math.hypot(sign.position.x-p.x,sign.position.z-p.z)<5||(sign.viewpoint&&Math.hypot(projectToSegment(p,sign.position,sign.viewpoint).x-p.x,projectToSegment(p,sign.position,sign.viewpoint).z-p.z)<3));
}
function planProps(signs:Sightline[]=[]):PropPlan[]{
 const result:PropPlan[]=[];
 if(district.preset==='sketch')return result; // A sketch has no trees, lamps, parked cars or bystanders.
 for(let i=0;i<roads.length;i+=3){const road=roads[i],a=nodeById(road.a),b=nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z);if(length<14)continue;
  // The 'car' slot stays empty: parked cars have their own kerbside pass below, so a car can never take
  // a bystander's place, and trees, lamps and bystanders stand where they did before kerbside parking (#153).
  const kind=(['tree','lamp','car','person'] as const)[i%4];if(kind==='car')continue;
  const radius=kind==='tree'?2.3:kind==='lamp'?1:.5;
  const ux=(b.x-a.x)/length,uz=(b.z-a.z)/length,mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
  // Trees, lamps and bystanders stand back on the verge, to the right of the road's drawing direction.
  const offset=roadWidth(road)/2+radius+1.8,p={x:mid.x-uz*offset,z:mid.z+ux*offset};
  const bounds=district.bounds;if(p.x<bounds.minX+4||p.x>bounds.maxX-4||p.z<bounds.minZ+4||p.z>bounds.maxZ-4)continue;
  const probes=[-radius,0,radius].flatMap(dx=>[-radius,0,radius].map(dz=>({x:p.x+dx,z:p.z+dz})));
  if(blocked(probes,.5)||nearSign(p,signs))continue;
  if(result.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<15))continue;
  result.push({...p,kind,angle:Math.atan2(-uz,ux)});
 }
 return [...result,...planKerbCars(result,signs)];
}
/**
 * Rows of parked cars along the kerb of ordinary streets (#153). Each street name gets a fixed share of
 * occupied places, so some streets are full, some half full and some empty, the same on every load.
 * Places start clear of junctions and dead ends; a car is kept only if its whole sampled footprint is
 * clear (the 5 × 3 probe grid of planProps) and it keeps its distance from the other props, which stay.
 */
function planKerbCars(others:PropPlan[],signs:Sightline[]):PropPlan[]{
 const cars:PropPlan[]=[],incident=new Map<string,typeof roads>();
 for(const r of roads)for(const id of [r.a,r.b]){const list=incident.get(id);if(list)list.push(r);else incident.set(id,[r]);}
 /** Away from node `id` along `road`, as a unit vector. */
 const leaving=(road:(typeof roads)[number],id:string)=>{const from=nodeById(id),to=nodeById(road.a===id?road.b:road.a),l=Math.hypot(to.x-from.x,to.z-from.z);return {x:(to.x-from.x)/l,z:(to.z-from.z)/l};};
 // Only a gentle bend in one street is a through node. A junction, a dead end, a corner where the
 // name changes or a sharp turn keeps the full gap (#160).
 const end=(id:string,road:(typeof roads)[number])=>{
  const at=incident.get(id)??[];if(at.length!==2)return KERB_CARS.junctionGap;
  const other=at[0]===road?at[1]:at[0];if(other.name!==road.name)return KERB_CARS.junctionGap;
  const u=leaving(road,id),v=leaving(other,id);
  // Straight on, the two roads leave the node in opposite directions (u·v = -1). Written so that a
  // zero-length road, whose direction is NaN, fails the test and keeps the junction gap (#162).
  return u.x*v.x+u.z*v.z<=-Math.cos(KERB_CARS.bendDegrees*Math.PI/180)?KERB_CARS.throughGap:KERB_CARS.junctionGap;
 };
 const nearOther=buckets(),nearCar=buckets();for(const o of others)nearOther.add(o);
 roads.forEach((road,index)=>{
  if(!KERB_CARS.classes.includes(road.roadClass??'')||road.bridge)return;
  const a=nodeById(road.a),b=nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z);
  const from=end(road.a,road)+PARKED.length/2,to=length-end(road.b,road)-PARKED.length/2;if(to<from)return;
  const share=KERB_CARS.shares[hash(road.name||`road ${index}`)%KERB_CARS.shares.length];if(!share)return;
  const ux=(b.x-a.x)/length,uz=(b.z-a.z)/length,side=district.drivingSide==='left'?-1:1,nx=-uz*side,nz=ux*side;
  const offset=roadWidth(road)/2+KERB_GAP+PARKED.width/2,count=Math.floor((to-from)/KERB_CARS.pitch)+1,start=from+(to-from-(count-1)*KERB_CARS.pitch)/2;
  for(let slot=0;slot<count;slot++){
   if(hash(`${index}:${slot}`)%100>=share*100)continue;
   const along=start+slot*KERB_CARS.pitch,p={x:a.x+ux*along+nx*offset,z:a.z+uz*along+nz*offset};
   const bounds=district.bounds;if(p.x<bounds.minX+4||p.x>bounds.maxX-4||p.z<bounds.minZ+4||p.z>bounds.maxZ-4)continue;
   // The footprint is probed on a 5 × 3 grid: every corner, every edge midpoint and the long edges' quarter points.
   const probes=[-1,-.5,0,.5,1].map(f=>f*PARKED.length/2).flatMap(l=>[-PARKED.width/2,0,PARKED.width/2].map(w=>({x:p.x+ux*l+nx*w,z:p.z+uz*l+nz*w})));
   if(blocked(probes,.3)||nearSign(p,signs))continue;
   if(nearOther.near(p,KERB_CARS.otherGap)||nearCar.near(p,KERB_CARS.carGap))continue;
   const car={...p,kind:'car' as const,angle:Math.atan2(-uz,ux)};cars.push(car);nearCar.add(car);
  }
 });
 return cars;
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
/**
 * Build the planned props into `parent`. Parked cars go into their own level-of-detail group (ParkedCars.ts),
 * returned so the caller can update it with the taxi's position; `origin` is `parent`'s world position.
 */
function dressStreets(parent:THREE.Group,signs:Sightline[]=[],planned=planProps(signs),origin:Point={x:0,z:0},use?:(m:THREE.Material)=>THREE.Material,budget?:BuildBudget){
 const parked=createParkedCars(planned.filter(p=>p.kind==='car').map(p=>({x:p.x,z:p.z,angle:p.angle,seed:p.seed??`${p.x}/${p.z}`})),origin,use,budget);parent.add(parked.group);
 for(const p of planned){
  if(p.kind==='car')continue;
  const group=new THREE.Group();group.position.set(p.x,0,p.z);group.rotation.y=p.angle;parent.add(group);
  if(p.kind==='tree'){box(group,0,1.5,0,.35,3,.35,props.trunk);const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(2,0),material(props.crown));crown.position.y=3.4;group.add(crown);}
  if(p.kind==='lamp'){box(group,0,2.7,0,.16,5.4,.16,props.post);const head=box(group,.4,5.4,0,1.2,.15,.4,props.lampHead);if(lively)(head as THREE.Mesh).material=lampGlow??=new THREE.MeshBasicMaterial({color:props.lampHead});}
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
 return parked;
}
return {facadeVariant,facadeColor,roofGeometry,createFacadeMaterials,decorateBuildings,planProps,planLife,dressStreets};
}
