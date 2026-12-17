import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {TileMaterials} from './TileMaterials';
import type {District} from '../district';
import {roadWidth} from '../district';
import {box,sign,signpost,streetNamePlate,releaseStreetNamePlate,material} from '../builders';
import {createScenery} from '../Scenery';
import type {Point,Rect,Bounds} from '../schema';
import type {TileRef,TilePayload} from './schema';
import {PLATE_RADIUS,PEOPLE_RADIUS} from './TileStream';
import type {BuildBudget} from '../ParkedCars';
import {ground,paving,pedestrianFurniture,props as propColours,features as feature} from '../palette';
import {BAND_SPACING,isPedestrianStreet,planPedestrianStreets} from '../pedestrianStreets';
import {createPerson,createDistantPerson} from '../PersonModels';
import {roadsideBoards} from '../roadsideBoards';
export type Surfaces=ReturnType<ReturnType<typeof createScenery>['createFacadeMaterials']>;
export interface RenderedTile {group:THREE.Group;anchor:Point;bounds:Bounds;setDetail(enabled:boolean):void;updatePlates(distance:number,near:Point):void;dispose():void}
/** Tile data is local and owner-assigned; all GPU vertices are relative to its centre. */
export function renderTile(context:District,payload:TilePayload,ref:TileRef,surfaces:Surfaces,materials:TileMaterials,budget?:BuildBudget):RenderedTile{
 const anchor={x:(ref.bounds.minX+ref.bounds.maxX)/2,z:(ref.bounds.minZ+ref.bounds.maxZ)/2};
 const local=(p:Point)=>({x:p.x-anchor.x,z:p.z-anchor.z});
 const localRect=<T extends Rect>(r:T):T=>({...r,...local(r),points:r.points?.map(local),holes:r.holes?.map(h=>h.map(local))});
 const owns=(p:Point)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&p.x>=ref.bounds.minX&&p.x<ref.bounds.maxX&&p.z>=ref.bounds.minZ&&p.z<ref.bounds.maxZ;
 for(const list of [payload.buildings,payload.props])if(!Array.isArray(list)||list.some(p=>!owns(p)))throw new Error('Invalid tile owner');
 for(const list of [payload.plates,payload.boards])if(!Array.isArray(list)||list.some(p=>!owns(p.position)))throw new Error('Invalid sign owner');
 const finite=(p:Point|undefined)=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
 if(payload.nearSigns!==undefined&&(!Array.isArray(payload.nearSigns)||payload.nearSigns.some(s=>!finite(s?.position)||(s.viewpoint!==undefined&&!finite(s.viewpoint)))))throw new Error('Invalid near signs');
 for(const [indices,items] of [[payload.roads,context.roads],[payload.features,context.district.features],[payload.landmarks,context.landmarks],[payload.bays,context.parkingZones]] as const)if(!Array.isArray(indices)||indices.some(i=>!Number.isSafeInteger(i)||i<0||i>=items.length))throw new Error('Invalid tile reference');
 const midpoint=(a:Point,b:Point)=>({x:(a.x+b.x)/2,z:(a.z+b.z)/2});
 for(const i of payload.roads){const r=context.roads[i];if(!owns(midpoint(context.nodeById(r.a),context.nodeById(r.b))))throw new Error('Invalid road owner');}
 for(const i of payload.features){const f=context.district.features[i];if(!owns(midpoint(f.points[0],f.points.at(-1)!)))throw new Error('Invalid feature owner');}
 for(const i of payload.landmarks)if(!owns(context.landmarks[i]))throw new Error('Invalid landmark owner');
 for(const i of payload.bays)if(!owns(context.parkingZones[i]))throw new Error('Invalid bay owner');
 const group=new THREE.Group(),detail=new THREE.Group(),simple=new THREE.Group(),scenery=createScenery(context);group.add(detail,simple);
 const strip=(parent:THREE.Object3D,a:Point,b:Point,width:number,y:number,h:number,color:number)=>{const m=box(parent,(a.x+b.x)/2,y,(a.z+b.z)/2,Math.hypot(b.x-a.x,b.z-a.z),h,width,color);m.rotation.y=Math.atan2(-(b.z-a.z),b.x-a.x);};
 const rural=payload.ground?payload.ground==='rural':anchor.z<-500;box(group,0,-.4,0,250,.7,250,rural?ground.meadow:ground.town);
 if(rural){box(group,-64,-.035,0,115,.02,235,ground.stubble);box(group,64,-.035,0,115,.02,235,ground.crop);}
 for(const piece of payload.water??[]){
  if(!Array.isArray(piece.points)||piece.points.length<3||piece.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.z)))throw new Error('Invalid tile water');
  const shape=new THREE.Shape(piece.points.map(p=>{const q=local(p);return new THREE.Vector2(q.x,-q.z);}));
  shape.holes=(piece.holes??[]).map(ring=>new THREE.Path(ring.map(p=>{const q=local(p);return new THREE.Vector2(q.x,-q.z);})));
  const geometry=new THREE.ShapeGeometry(shape);geometry.rotateX(-Math.PI/2);const mesh=new THREE.Mesh(geometry,material(feature.water));mesh.position.y=.02;group.add(mesh);
 }
 for(const piece of payload.paved??[]){
  if(!Array.isArray(piece.points)||piece.points.length<3||piece.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.z)))throw new Error('Invalid tile square');
  const shape=new THREE.Shape(piece.points.map(p=>{const q=local(p);return new THREE.Vector2(q.x,-q.z);}));
  shape.holes=(piece.holes??[]).map(ring=>new THREE.Path(ring.map(p=>{const q=local(p);return new THREE.Vector2(q.x,-q.z);})));
  const geometry=new THREE.ShapeGeometry(shape);geometry.rotateX(-Math.PI/2);const mesh=new THREE.Mesh(geometry,material(paving.square));mesh.position.y=.03;group.add(mesh);
 }
 for(const index of payload.features){const f=context.district.features[index];for(let i=0;i<f.points.length-1;i++){const a=local(f.points[i]),b=local(f.points[i+1]);strip(group,a,b,f.width,0,.05,f.kind==='water'?feature.water:feature.ballast);if(f.kind==='rail'){const length=Math.hypot(b.x-a.x,b.z-a.z)||1,nx=-(b.z-a.z)/length*.8,nz=(b.x-a.x)/length*.8;for(const side of [-1,1])strip(group,{x:a.x+side*nx,z:a.z+side*nz},{x:b.x+side*nx,z:b.z+side*nz},.12,.09,.1,feature.rail);}}}
 for(const index of payload.roads){const r=context.roads[index],a=local(context.nodeById(r.a)),b=local(context.nodeById(r.b)),w=roadWidth(r);strip(group,a,b,w+2.5,.01,.08,paving.verge);
  const length=Math.hypot(b.x-a.x,b.z-a.z);
  if(isPedestrianStreet(r)){
   // Stone paving sits just below asphalt, so a car street keeps its surface where the two meet.
   strip(group,a,b,w,.07,.06,paving.pedestrian);
   const cap=new THREE.Mesh(new THREE.CylinderGeometry(w/2,w/2,.06,12),material(paving.pedestrian));cap.position.set(a.x,.07,a.z);group.add(cap);
   for(let t=BAND_SPACING/2;t<length-.4;t+=BAND_SPACING)strip(group,{x:a.x+(b.x-a.x)*t/length,z:a.z+(b.z-a.z)*t/length},{x:a.x+(b.x-a.x)*(t+.4)/length,z:a.z+(b.z-a.z)*(t+.4)/length},w,.1,.02,paving.pedestrianBand);
   continue;
  }
  strip(group,a,b,w,.075,.06,paving.road);
  const cap=new THREE.Mesh(new THREE.CylinderGeometry(w/2,w/2,.06,12),material(paving.road));cap.position.set(a.x,.075,a.z);group.add(cap);
  for(let t=10;t<length-8;t+=12)strip(group,{x:a.x+(b.x-a.x)*t/length,z:a.z+(b.z-a.z)*t/length},{x:a.x+(b.x-a.x)*(t+3)/length,z:a.z+(b.z-a.z)*(t+3)/length},.15,.12,.025,paving.dash);
  if(r.bridge){const nx=-(b.z-a.z)/length*(w/2+.5),nz=(b.x-a.x)/length*(w/2+.5);for(const s of [-1,1])strip(group,{x:a.x+nx*s,z:a.z+nz*s},{x:b.x+nx*s,z:b.z+nz*s},.2,1,.2,paving.bridgeRail);}
 }
 const buildings=payload.buildings.map(localRect);
 scenery.decorateBuildings(detail,buildings,surfaces,anchor);
 for(const b of buildings){
  if(b.points){const shape=new THREE.Shape(b.points.map(p=>new THREE.Vector2(p.x,-p.z)));shape.holes=(b.holes??[]).map(h=>new THREE.Path(h.map(p=>new THREE.Vector2(p.x,-p.z))));const geometry=new THREE.ExtrudeGeometry(shape,{depth:b.height,bevelEnabled:false,steps:1});geometry.rotateX(-Math.PI/2);simple.add(new THREE.Mesh(geometry,material(scenery.facadeColor(b.x+anchor.x,b.z+anchor.z))));}
  else box(simple,b.x,b.height/2,b.z,b.width,b.height,b.depth,scenery.facadeColor(b.x+anchor.x,b.z+anchor.z));
 }
 for(const index of payload.landmarks){const p=context.landmarks[index],q=local(p);if(p.kind==='church'){box(group,q.x,15,q.z,5,30,5,0xb58c6e);const roof=new THREE.Mesh(new THREE.ConeGeometry(3,6,4),material(0x8f6351));roof.position.set(q.x,33,q.z);group.add(roof);}

 }
 for(const index of payload.bays){const b=localRect(context.parkingZones[index]);box(group,b.x,.14,b.z,b.width,.08,b.depth,paving.bay);
  for(const s of [-1,1]){box(group,b.x+s*b.width/2,.2,b.z,.2,.03,b.depth,paving.bayLine);box(group,b.x,.2,b.z+s*b.depth/2,b.width,.03,.2,paving.bayLine);}

 }
 const present=roadsideBoards(context);
 for(const p of [...payload.boards.flatMap(raw=>{const p=present(raw);return p?[p]:[];}),...present.additional(ref.bounds)]){const q=local(p.position);if(p.mounted)sign(group,q.x,p.height,q.z,p.rows,p.width,p.angle,p.color);else signpost(group,q.x,q.z,p.rows,p.angle,p.color,p.width,p.height);}
 // Pedestrian-street furniture is scenery only: bollards in both presets, planters and people with detail.
 const figures:{x:number;z:number;angle:number;identity:string}[]=[];
 for(const item of planPedestrianStreets(context,payload.roads,[...payload.plates,...payload.boards,...(payload.nearSigns??[])])){
  const q=local(item);
  if(item.kind==='bollard'){box(group,q.x,.45,q.z,.22,.9,.22,pedestrianFurniture.bollard);box(group,q.x,.93,q.z,.26,.08,.26,pedestrianFurniture.bollardCap);continue;}
  if(item.kind==='person'){figures.push({...q,angle:item.angle,identity:`pedestrian:${item.road}:${item.x.toFixed(1)}/${item.z.toFixed(1)}`});continue;}
  const piece=new THREE.Group();piece.position.set(q.x,0,q.z);piece.rotation.y=item.angle;detail.add(piece);
  box(piece,0,.35,0,1.4,.7,.7,pedestrianFurniture.planter);box(piece,0,.8,0,1.2,.35,.55,propColours.crown);
 }
 const life=scenery.planLife(ref.bounds,payload.ground==='rural',[...payload.plates,...payload.boards]);
 const props=[...payload.props,...life].map(p=>({...p,...local(p),seed:`${p.x}/${p.z}`}));
 for(const p of props)if(p.kind==='person')figures.push({x:p.x,z:p.z,angle:p.angle,identity:p.seed});
 const parked=scenery.dressStreets(detail,[],props.filter(p=>p.kind!=='person'),anchor,m=>materials.use(m),budget);
 // People: cheap figures by default, swapped for full cartoon figures on tiles near the taxi (PEOPLE_RADIUS).
 // The choice is per tile, by its nearest edge, so every figure on a tile changes together.
 const distantPeople=new THREE.Group(),nearPeople=new THREE.Group();distantPeople.name='distant-people';nearPeople.name='near-people';detail.add(distantPeople,nearPeople);
 const placeFigures=(parent:THREE.Group,make:(identity:string)=>THREE.Object3D)=>{for(const f of figures){const figure=make(f.identity);figure.position.set(f.x,0,f.z);figure.rotation.y=f.angle;parent.add(figure);}};
 placeFigures(distantPeople,createDistantPerson);
 group.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material))o.material=materials.use(o.material);});
 const batch=(parent:THREE.Group,exclude?:THREE.Object3D[])=>{
  // Bake each mesh into the parent's own space, not world space: the merged mesh goes back under the
  // parent, and once the tile is placed and drawn its world matrix holds the tile offset (#151).
  parent.updateWorldMatrix(true,true);const toParent=parent.matrixWorld.clone().invert(),groups=new Map<THREE.Material,THREE.BufferGeometry[]>(),originals:THREE.Mesh[]=[];
  parent.traverse(o=>{if(!(o instanceof THREE.Mesh)||Array.isArray(o.material)||exclude?.some(e=>{let p:THREE.Object3D|null=o;while(p){if(p===e)return true;p=p.parent;}return false;}))return;const g=o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toParent,o.matrixWorld)),expanded=g.index?g.toNonIndexed():g;if(expanded!==g)g.dispose();const list=groups.get(o.material)??[];list.push(expanded);groups.set(o.material,list);originals.push(o);});
  for(const [mat,geometries] of groups){const merged=mergeGeometries(geometries,false);if(!merged)throw new Error('Tile batch mismatch');parent.add(new THREE.Mesh(merged,mat));for(const g of geometries)g.dispose();}
  for(const m of originals){m.removeFromParent();m.geometry.dispose();}
 };
 batch(group,[detail,simple]);batch(detail,[nearPeople,distantPeople,parked.group]);batch(distantPeople);batch(simple);
 let disposed=false;const tileMaterials=materials;
 let nearShown=false;
 const showNear=(on:boolean)=>{
  if(on===nearShown||disposed||!figures.length)return;nearShown=on;distantPeople.visible=!on;
  if(on){placeFigures(nearPeople,identity=>createPerson(identity));nearPeople.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material))o.material=materials.use(o.material);});batch(nearPeople);return;}
  nearPeople.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});nearPeople.clear();
 };
 // Plates are built near the car and freed further away (PLATE_RADIUS); they are not batched.
 const plates=new THREE.Group();plates.name='street-plates';group.add(plates);let platesShown=false;
 const showPlates=(on:boolean)=>{
  if(on===platesShown||disposed)return;platesShown=on;
  if(on){for(const p of payload.plates)streetNamePlate(plates,{...p,position:local(p.position)});plates.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material))o.material=materials.use(o.material);});return;}
  for(const p of payload.plates){const face=releaseStreetNamePlate(p.name);if(face)tileMaterials.release(face);}
  plates.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});plates.clear();
 };
 return {group,anchor,bounds:ref.bounds,setDetail(enabled){detail.visible=enabled;simple.visible=!enabled;},
  updatePlates(distance,near){parked.update(near);if(distance<=PLATE_RADIUS.show)showPlates(true);else if(distance>PLATE_RADIUS.hide)showPlates(false);if(distance<=PEOPLE_RADIUS.show)showNear(true);else if(distance>PEOPLE_RADIUS.hide)showNear(false);},
  dispose(){if(disposed)return;showPlates(false);showNear(false);parked.dispose();disposed=true;group.removeFromParent();const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();group.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])if(!m.userData.shared){materials.add(m);const map=(m as THREE.MeshBasicMaterial).map;if(map)textures.add(map);}}});for(const g of geometries)g.dispose();for(const t of textures)t.dispose();for(const m of materials)m.dispose();group.clear();}};
}
