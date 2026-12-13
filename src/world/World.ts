import {DayNight} from "./DayNight";
import { LocalFrame, translateDistrict } from "./LocalFrame";
import { SpatialGrid, rectBounds } from "./SpatialGrid";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { roadWidth, inRect, projectToSegment, pointInPolygon, type Point, type Rect } from "./district";
import { createScenery } from "./Scenery";
import { PARKED_CAR_LOD, type BuildBudget } from "./ParkedCars";
import { createHarborWorld } from "./HarborWorld";
import { box, sign, signpost, material, streetNamePlate } from "./builders";
import { signRows } from "./placeNames";
import { createStreetPlates } from "./streetPlates";
import { createSigns } from "./signs";
import {roadsideBoards} from './roadsideBoards';
import { District } from "./district";
import { ground, paving, features as mapped, facadeTrim, light, haze, skyGradient } from "./palette";
export function createWorld(logical:District){
const frame=new LocalFrame(logical.spawn);
// Legacy Harbor geometry/obstacles are authored around zero, not translated data.
if(logical.district.id==='harbor'&&(frame.anchor.x!==0||frame.anchor.z!==0))throw new Error('Harbor requires its authored coordinates (zero render anchor)');
const context=new District(translateDistrict(logical.district,-frame.anchor.x,-frame.anchor.z));
const {district,roads,nodeById,parkingZones,landmarks,isPaved}=context;
const {decorateBuildings,dressStreets,facadeColor}=createScenery(context);
const {HarborWorld}=createHarborWorld(context);
const {planStreetPlates}=createStreetPlates(context);
const {planJunctionSigns,planParkingSigns,planVittoriaNoEntrySign,planEdgeSigns}=createSigns(context);
function strip(parent: THREE.Object3D, a: Point, b: Point, width: number, y: number, height: number, color: number) {
  const mesh=box(parent,(a.x+b.x)/2,y,(a.z+b.z)/2,Math.hypot(b.x-a.x,b.z-a.z),height,width,color);
  mesh.rotation.y=Math.atan2(-(b.z-a.z),b.x-a.x);return mesh;
}
function footprint(parent:THREE.Object3D, points:Point[], height:number,color:number,holes:Point[][]=[]) {
  const shape=new THREE.Shape(points.map((p)=>new THREE.Vector2(p.x,-p.z)));
  shape.holes=holes.map(ring=>new THREE.Path(ring.map(p=>new THREE.Vector2(p.x,-p.z))));
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,steps:1});
  geometry.rotateX(-Math.PI/2);
  const mesh=new THREE.Mesh(geometry,material(color));parent.add(mesh);
}
class World {
  readonly frame=new LocalFrame(logical.spawn);
  private readonly content=new THREE.Group();
  readonly scene: THREE.Scene;
  readonly colliders: Rect[];
  readonly collisionIndex:SpatialGrid<Rect>;
  private readonly simpleBuildings=new THREE.Group();
  private readonly detail=new THREE.Group();
  private parked?:ReturnType<ReturnType<typeof createScenery>['dressStreets']>;
  private readonly parkedBudget:BuildBudget={remaining:PARKED_CAR_LOD.buildsPerUpdate};
  private sky?:THREE.CanvasTexture;
  private skyHour=-1;
  private cycle?:DayNight;
  private daylightSun?:THREE.DirectionalLight;
  private daylightAmbient?:THREE.HemisphereLight;
  constructor() {
    if(district.id==="harbor") { const legacy=new HarborWorld();this.scene=legacy.scene;this.colliders=legacy.colliders;this.collisionIndex=new SpatialGrid(this.colliders,rectBounds);this.installFrame();return; }
    this.scene=new THREE.Scene();this.colliders=[];
    const scene=this.scene,bounds=district.bounds;
    const width=bounds.maxX-bounds.minX,depth=bounds.maxZ-bounds.minZ;
    scene.background=new THREE.Color(haze.initial);scene.fog=new THREE.Fog(haze.initial,160,1100);
    this.daylightAmbient=new THREE.HemisphereLight(light.sky,light.bounce,2.3);scene.add(this.daylightAmbient);
    const sun=new THREE.DirectionalLight(light.sun,2);sun.position.set(-200,300,100);scene.add(sun);this.daylightSun=sun;
    box(scene,(bounds.minX+bounds.maxX)/2,-0.4,(bounds.minZ+bounds.maxZ)/2,width+100,0.7,depth+100,ground.town);
    // Rivers and lakes drawn as areas; their collision shape leaves every road, and so every bridge, open.
    for(const area of district.waterAreas??[]){
      const shape=new THREE.Shape(area.points.map((p)=>new THREE.Vector2(p.x,-p.z)));
      shape.holes=(area.holes??[]).map(ring=>new THREE.Path(ring.map(p=>new THREE.Vector2(p.x,-p.z))));
      const geometry=new THREE.ShapeGeometry(shape);geometry.rotateX(-Math.PI/2);
      const water=new THREE.Mesh(geometry,material(mapped.water));water.position.y=0.02;scene.add(water);
      this.colliders.push(...area.solid);
    }
    // Squares: paved open ground under the buildings and below the road surface.
    for(const area of district.pavedAreas??[]){
      const shape=new THREE.Shape(area.points.map((p)=>new THREE.Vector2(p.x,-p.z)));
      shape.holes=(area.holes??[]).map(ring=>new THREE.Path(ring.map(p=>new THREE.Vector2(p.x,-p.z))));
      const geometry=new THREE.ShapeGeometry(shape);geometry.rotateX(-Math.PI/2);
      const square=new THREE.Mesh(geometry,material(paving.square));square.position.y=0.03;scene.add(square);
    }
    for(const feature of district.features) {
      for(let i=0;i<feature.points.length-1;i++) {
        const a=feature.points[i],b=feature.points[i+1];
        if(feature.kind==="water") {
          strip(scene,a,b,feature.width+2,-0.06,0.1,mapped.bank);
          strip(scene,a,b,feature.width,0,0.05,mapped.water);
          const length=Math.hypot(b.x-a.x,b.z-a.z),steps=Math.ceil(length/6);
          const nx=-(b.z-a.z)/(length||1)*feature.width/2,nz=(b.x-a.x)/(length||1)*feature.width/2;
          for(let j=0;j<steps;j++) {
            const p={x:a.x+(b.x-a.x)*j/steps,z:a.z+(b.z-a.z)*j/steps};
            const q={x:a.x+(b.x-a.x)*(j+1)/steps,z:a.z+(b.z-a.z)*(j+1)/steps};
            if(isPaved({x:(p.x+q.x)/2,z:(p.z+q.z)/2})||context.inWaterArea({x:(p.x+q.x)/2,z:(p.z+q.z)/2}))continue;
            this.colliders.push({x:(p.x+q.x)/2,z:(p.z+q.z)/2,width:Math.abs(q.x-p.x)+feature.width,depth:Math.abs(q.z-p.z)+feature.width,points:[{x:p.x+nx,z:p.z+nz},{x:q.x+nx,z:q.z+nz},{x:q.x-nx,z:q.z-nz},{x:p.x-nx,z:p.z-nz}]});
          }
        } else {
          strip(scene,a,b,4,0.01,0.05,mapped.ballast);
          const length=Math.hypot(b.x-a.x,b.z-a.z),nx=-(b.z-a.z)/(length||1)*0.8,nz=(b.x-a.x)/(length||1)*0.8;
          for(const side of [-1,1])strip(scene,{x:a.x+nx*side,z:a.z+nz*side},{x:b.x+nx*side,z:b.z+nz*side},0.12,0.09,0.1,mapped.rail);
        }
      }
    }
    for(const road of roads) {
      const a=nodeById(road.a),b=nodeById(road.b),w=roadWidth(road);
      strip(scene,a,b,w+2.5,0.01,0.08,paving.verge);
    }
    for(const road of roads) {
      const a=nodeById(road.a),b=nodeById(road.b),w=roadWidth(road);
      strip(scene,a,b,w,0.075,0.06,paving.road);
      const cap=new THREE.Mesh(new THREE.CylinderGeometry(w/2,w/2,0.06,12),material(paving.road));cap.position.set(a.x,0.075,a.z);scene.add(cap);
      const length=Math.hypot(b.x-a.x,b.z-a.z);
      for(let t=10;t<length-8;t+=12) {
        const p={x:a.x+(b.x-a.x)*t/length,z:a.z+(b.z-a.z)*t/length};
        const q={x:a.x+(b.x-a.x)*(t+3)/length,z:a.z+(b.z-a.z)*(t+3)/length};
        strip(scene,p,q,0.15,0.12,0.025,paving.dash);
      }
      if(road.bridge) {
        const nx=-(b.z-a.z)/length*(w/2+0.5),nz=(b.x-a.x)/length*(w/2+0.5);
        for(const side of [-1,1])strip(scene,{x:a.x+nx*side,z:a.z+nz*side},{x:b.x+nx*side,z:b.z+nz*side},0.2,1,0.2,paving.bridgeRail);
      }
    }
    for(const building of district.buildings) {
      if(building.points)footprint(this.simpleBuildings,building.points,building.height,facadeColor(building.x,building.z),building.holes);
      else box(this.simpleBuildings,building.x,building.height/2,building.z,building.width,building.height,building.depth,facadeColor(building.x,building.z));
      this.colliders.push(building);
      if(building.points) {
        const walls=building.points.map((a,i)=>({a,b:building.points![(i+1)%building.points!.length]})).sort((a,b)=>Math.hypot(b.b.x-b.a.x,b.b.z-b.a.z)-Math.hypot(a.b.x-a.a.x,a.b.z-a.a.z)).slice(0,2);
        for(const wall of walls) {
          const length=Math.hypot(wall.b.x-wall.a.x,wall.b.z-wall.a.z);if(length<5)continue;
          let nx=-(wall.b.z-wall.a.z)/length,nz=(wall.b.x-wall.a.x)/length;
          const mid={x:(wall.a.x+wall.b.x)/2,z:(wall.a.z+wall.b.z)/2};
          if(pointInPolygon({x:mid.x+nx*0.1,z:mid.z+nz*0.1},building.points)){nx=-nx;nz=-nz;}
          for(const t of [0.25,0.5,0.75]) {
            const window=box(this.simpleBuildings,wall.a.x+(wall.b.x-wall.a.x)*t+nx*0.04,Math.min(3.5,building.height-1),wall.a.z+(wall.b.z-wall.a.z)*t+nz*0.04,1.4,1.5,0.06,facadeTrim.simpleWindow);
            window.rotation.y=Math.atan2(-(wall.b.z-wall.a.z),wall.b.x-wall.a.x);
          }
        }
      }
    }
    for(const place of landmarks) {
      if(place.kind==="church") {
        // A brick campanile and tiled church roof distinguish San Zeno from civic buildings.
        const candidates=[{x:place.x-place.width/2+3,z:place.z-place.depth/2+3},{x:place.x,z:place.z}];
        const tower=candidates.find(candidate=>[-3,0,3].every(dx=>[-3,0,3].every(dz=>inRect({x:candidate.x+dx,z:candidate.z+dz},place))));
        if(tower) {
          box(scene,tower.x,15,tower.z,5,30,5,0xb58c6e);
          const roof=new THREE.Mesh(new THREE.ConeGeometry(3,6,4),material(0x8f6351));roof.position.set(tower.x,33,tower.z);scene.add(roof);
        }
      }
      const h=Math.min((place.height??9)*0.5,4.5);
      const facade=(place.points??[{x:place.x-place.width/2,z:place.z-place.depth/2},{x:place.x+place.width/2,z:place.z-place.depth/2},{x:place.x+place.width/2,z:place.z+place.depth/2},{x:place.x-place.width/2,z:place.z+place.depth/2}]);
      const walls=facade.map((a,i)=>{
        const b=facade[(i+1)%facade.length],mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
        const nearest=roads.filter((road)=>road.name===place.road).map((road)=>projectToSegment(mid,nodeById(road.a),nodeById(road.b))).sort((a,b)=>Math.hypot(a.x-mid.x,a.z-mid.z)-Math.hypot(b.x-mid.x,b.z-mid.z))[0];
        return {a,b,mid,nearest,length:Math.hypot(b.x-a.x,b.z-a.z)};
      }).filter((wall)=>wall.length>7&&wall.nearest).sort((a,b)=>Math.hypot(a.nearest.x-a.mid.x,a.nearest.z-a.mid.z)-Math.hypot(b.nearest.x-b.mid.x,b.nearest.z-b.mid.z));
      const wall=walls[0];
      if(wall) {
        const dx=wall.nearest.x-wall.mid.x,dz=wall.nearest.z-wall.mid.z;
        let nx=-(wall.b.z-wall.a.z)/wall.length,nz=(wall.b.x-wall.a.x)/wall.length;
        if(nx*dx+nz*dz<0){nx=-nx;nz=-nz;}
        const text=signRows(place);
        sign(scene,wall.mid.x+nx*0.12,h,wall.mid.z+nz*0.12,text,Math.min(6.5,wall.length-1),Math.atan2(-(wall.b.z-wall.a.z),wall.b.x-wall.a.x),place.kind==="church"?"#774e3c":"#31594e");
      }
    }
    for(const zone of parkingZones) {
      box(scene,zone.x,0.14,zone.z,zone.width,0.08,zone.depth,paving.bay);
      for(const side of [-1,1]) {
        box(scene,zone.x+side*zone.width/2,0.2,zone.z,0.2,0.03,zone.depth,paving.bayLine);
        box(scene,zone.x,0.2,zone.z+side*zone.depth/2,zone.width,0.03,0.2,paving.bayLine);
      }
    }
    for(const plan of planParkingSigns()) {
      signpost(scene,plan.position.x,plan.position.z,["P",plan.label.toUpperCase()],plan.angle,"#31594e",plan.width,plan.height);
    }
    const streetPlates=planStreetPlates();
    if(streetPlates.missing.length)console.warn("Missing readable street-name plates",streetPlates.missing);
    for(const plate of streetPlates.plates)streetNamePlate(scene,plate);
    const plannedSigns=planJunctionSigns();
    if(plannedSigns.missing.length)console.warn("Missing clear junction sign positions",plannedSigns.missing);
    for(const plan of plannedSigns.signs) {
      const board=roadsideBoards(context)({...plan,color:'#31594e'});
      if(board)signpost(scene,board.position.x,board.position.z,board.rows,board.angle,board.color,board.width,board.height);
    }
    for(const board of roadsideBoards(context).additional(district.bounds))signpost(scene,board.position.x,board.position.z,board.rows,board.angle,board.color,board.width,board.height);
    const noEntry=planVittoriaNoEntrySign();
    if(noEntry)signpost(scene,noEntry.position.x,noEntry.position.z,["SENSO VIETATO","V.LE VITTORIA"],noEntry.angle,"#943f37",noEntry.width,noEntry.height);
    for(const plan of planEdgeSigns())signpost(scene,plan.position.x,plan.position.z,[plan.boundary?"FINE ZONA":"STRADA CHIUSA","TORNA INDIETRO"],plan.angle,"#755e46",plan.width,plan.height);
    decorateBuildings(this.detail);
    const signs=[...streetPlates.plates,...plannedSigns.signs,...planParkingSigns(),...planEdgeSigns(),...(noEntry?[noEntry]:[])];
    const parked=dressStreets(this.detail,signs,undefined,frame.anchor,undefined,this.parkedBudget);this.detail.remove(parked.group);this.parked=parked;
    const batch=(parent:THREE.Object3D)=>{
    parent.updateMatrixWorld(true);
    const batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
    const originals:THREE.Mesh[]=[];
    parent.traverse((object)=>{
      if(!(object instanceof THREE.Mesh)||!(object.material instanceof THREE.MeshLambertMaterial||object.material instanceof THREE.MeshBasicMaterial))return;
      const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);
      if(geometry.index) { const expanded=geometry.toNonIndexed();geometry.dispose();
        const group=batches.get(object.material)??[];group.push(expanded);batches.set(object.material,group);
      } else {const group=batches.get(object.material)??[];group.push(geometry);batches.set(object.material,group);}
      originals.push(object);
    });
    for(const [mat,geometries] of batches) {
      const merged=mergeGeometries(geometries,false);
      if(merged)parent.add(new THREE.Mesh(merged,mat));
      for(const geometry of geometries)geometry.dispose();
    }
    for(const mesh of originals){mesh.removeFromParent();mesh.geometry.dispose();}
    };
    batch(scene);batch(this.simpleBuildings);batch(this.detail);scene.add(this.simpleBuildings,this.detail);
    // Parked cars keep their own cells (ParkedCars.ts), outside the batch, and switch detail as the taxi moves.
    this.detail.add(parked.group);parked.update(logical.spawn);
    // Physics retains original world coordinates, independently of render rebases.
    for(let i=0;i<this.colliders.length;i++){
      const r=this.colliders[i],shift=(p:Point)=>({x:p.x+frame.anchor.x,z:p.z+frame.anchor.z});
      this.colliders[i]={...r,...shift(r),points:r.points?.map(shift),holes:r.holes?.map(hole=>hole.map(shift))};
    }
    this.collisionIndex=new SpatialGrid(this.colliders,rectBounds);
    const canvas=document.createElement('canvas');canvas.width=16;canvas.height=128;
    this.sky=new THREE.CanvasTexture(canvas);this.sky.colorSpace=THREE.SRGBColorSpace;
    scene.background=this.sky;
    this.installFrame();
    if(district.taxi?.endless){if(this.daylightSun)this.scene.remove(this.daylightSun);if(this.daylightAmbient)this.scene.remove(this.daylightAmbient);this.cycle=new DayNight(this.scene,district.latitude??45);}

  }
  private installFrame(){
    for(const child of [...this.scene.children])if(!(child instanceof THREE.Light))this.content.add(child);
    this.scene.add(this.content);
  }
  /** Refills the parked-car build budget: once per rendered frame, however often updateFrame runs in it (#160). */
  beginFrame(){this.parkedBudget.remaining=PARKED_CAR_LOD.buildsPerUpdate;}
  updateFrame(position:Point&{heading?:number}){this.frame.rebase(position);const offset=this.frame.contentOffset;this.content.position.set(offset.x,0,offset.z);this.cycle?.position(this.frame.toLocal(position),position.heading??0);this.parked?.update(position);}
  setDetail(enabled:boolean){this.detail.visible=enabled;this.simpleBuildings.visible=!enabled;}
  updateDaylight(hour:number) {
    if(this.cycle){this.cycle.update(hour);return;}
    if(!this.daylightSun||!this.daylightAmbient)return;
    const daylight=Math.max(0,Math.sin((hour-6)/12*Math.PI));
    const sky=new THREE.Color(haze.low).lerp(new THREE.Color(haze.high),daylight);
    this.scene.fog?.color.copy(sky);
    if(this.sky&&this.skyHour!==Math.floor(hour*60)){
      this.skyHour=Math.floor(hour*60);
      const canvas=this.sky.image as HTMLCanvasElement,c=canvas.getContext('2d')!;
      const gradient=c.createLinearGradient(0,0,0,128);
      gradient.addColorStop(0,skyGradient.zenith);gradient.addColorStop(.48,'#'+sky.getHexString());gradient.addColorStop(.58,skyGradient.glow);gradient.addColorStop(1,skyGradient.below);
      c.fillStyle=gradient;c.fillRect(0,0,16,128);this.sky.needsUpdate=true;
    }
    this.daylightSun.intensity=1.8+daylight*1.4;this.daylightAmbient.intensity=1.05+daylight*.45;
    const angle=(hour-6)/12*Math.PI;this.daylightSun.position.set(Math.cos(angle)*350,Math.max(70,Math.sin(angle)*350),100);
  }

  dispose(){this.cycle?.dispose();this.sky?.dispose();}
}
return {World};
}
export type World=InstanceType<ReturnType<typeof createWorld>["World"]>;
