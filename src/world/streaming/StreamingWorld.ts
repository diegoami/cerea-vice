import {DayNight} from '../DayNight';
import {loadTile} from './loadTile';
import * as THREE from 'three';
import type {District} from '../district';
import type {Point} from '../schema';
import {SpatialGrid,rectBounds} from '../SpatialGrid';
import {LocalFrame} from '../LocalFrame';
import {createScenery} from '../Scenery';
import {TileMaterials} from './TileMaterials';
import {TileStream,distanceToBounds} from './TileStream';
import {renderTile,type RenderedTile} from './renderTile';
import {PARKED_CAR_LOD,type BuildBudget} from '../ParkedCars';
import {streamingColliders} from './colliders';
import {light,haze,skyGradient} from '../palette';
export class StreamingWorld {
 readonly scene=new THREE.Scene();readonly frame:LocalFrame;readonly colliders;readonly collisionIndex;
 readonly stream:TileStream<RenderedTile>;
 private readonly materials=new TileMaterials();
 private near:Point;
 /** Parked-car builds left this frame, shared by every tile and refilled in `updateFrame`. */
 private readonly parkedBudget:BuildBudget={remaining:PARKED_CAR_LOD.buildsPerUpdate};
 private surfaces;private detail=true;private sun=new THREE.DirectionalLight(light.sun,2);private ambient=new THREE.HemisphereLight(light.sky,light.bounce,1.5);
 private cycle?:DayNight;
 private sky:THREE.CanvasTexture;private skyHour=-1;
 constructor(readonly context:District){
  const m=context.district.streaming;if(!context.assetBase)throw new Error('Missing local tile asset directory');if(!m)throw new Error('Streaming world needs a manifest');
  this.near={...context.spawn};this.frame=new LocalFrame(context.spawn);this.colliders=streamingColliders(context);this.collisionIndex=new SpatialGrid(this.colliders,rectBounds);
  this.surfaces=createScenery(context).createFacadeMaterials();this.scene.fog=new THREE.Fog(haze.initial,160,m.fogDistance);this.scene.add(this.sun,this.ambient);
  const canvas=document.createElement('canvas');canvas.width=16;canvas.height=128;this.sky=new THREE.CanvasTexture(canvas);this.sky.colorSpace=THREE.SRGBColorSpace;this.scene.background=this.sky;
  this.stream=new TileStream(m,ref=>loadTile(context,ref),(payload,ref)=>{
   const resource=renderTile(context,payload,ref,this.surfaces,this.materials,this.parkedBudget);resource.setDetail(this.detail);this.scene.add(resource.group);this.position(resource);return resource;
  });
  if(context.district.taxi?.endless){this.scene.remove(this.sun,this.ambient);this.cycle=new DayNight(this.scene,context.district.latitude??45);}
  this.updateDaylight(7);this.updateFrame(context.spawn);
 }
 private position(tile:RenderedTile){tile.group.position.set(tile.anchor.x-this.frame.origin.x,0,tile.anchor.z-this.frame.origin.z);const distance=distanceToBounds(this.near,tile.bounds);tile.group.visible=distance<=this.context.district.streaming!.loadRadius-45;tile.updatePlates(distance,this.near);}
 /** Refills the parked-car build budget: once per rendered frame, however often updateFrame runs in it (#160). */
 beginFrame(){this.parkedBudget.remaining=PARKED_CAR_LOD.buildsPerUpdate;}
 updateFrame(point:Point&{heading?:number}){this.near={x:point.x,z:point.z};this.frame.rebase(point);this.cycle?.position(this.frame.toLocal(point),point.heading??0);
  // The nearest tiles spend the shared parked-car build budget first (#160).
  for(const tile of [...this.stream.resident.values()].sort((a,b)=>distanceToBounds(this.near,a.bounds)-distanceToBounds(this.near,b.bounds)))this.position(tile);this.stream.update(point);}
 readyAt(point:Point){return this.stream.readyAt(point);}
 setDetail(enabled:boolean){this.detail=enabled;for(const tile of this.stream.resident.values())tile.setDetail(enabled);}
 updateDaylight(hour:number){
  if(this.cycle){this.cycle.update(hour);return;}
  const daylight=Math.max(0,Math.sin((hour-6)/12*Math.PI)),sky=new THREE.Color(haze.low).lerp(new THREE.Color(haze.high),daylight);
  this.scene.fog!.color.copy(sky);this.sun.intensity=1.8+daylight*1.4;this.ambient.intensity=1.05+daylight*.45;
  const angle=(hour-6)/12*Math.PI;this.sun.position.set(Math.cos(angle)*350,Math.max(70,Math.sin(angle)*350),100);
  if(this.skyHour!==Math.floor(hour*60)){this.skyHour=Math.floor(hour*60);const canvas=this.sky.image as HTMLCanvasElement,c=canvas.getContext('2d')!,g=c.createLinearGradient(0,0,0,128);g.addColorStop(0,skyGradient.zenith);g.addColorStop(.48,'#'+sky.getHexString());g.addColorStop(.58,skyGradient.glow);g.addColorStop(1,skyGradient.below);c.fillStyle=g;c.fillRect(0,0,16,128);this.sky.needsUpdate=true;}
 }
 dispose(){this.cycle?.dispose();this.stream.dispose();this.materials.dispose();this.sky.dispose();for(const m of [...this.surfaces.mats,...this.surfaces.groundMats,this.surfaces.roof]){m.map?.dispose();m.dispose();}}
}
