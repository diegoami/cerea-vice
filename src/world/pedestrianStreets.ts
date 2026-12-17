import type {District} from './district';
import {inRect,projectToSegment,roadWidth} from './district';
import type {Point,Road} from './schema';
import type {Sightline} from './Scenery';

/**
 * Pedestrian streets (#95) stay drivable exactly as before. This module only
 * decides how they look: stone paving instead of asphalt, a pair of kerbside
 * bollards where one meets a car street, planters along the sides and small
 * groups of two or three people chatting near the edges. Nothing here is a collider, a traffic rule
 * or a hint toward any destination; it never moves the car or the atlas marker.
 */
export const isPedestrianStreet=(road:Pick<Road,'roadClass'>)=>road.roadClass==='pedestrian'||road.roadClass==='living_street';

export type PedestrianKind='bollard'|'planter'|'person';
export interface PedestrianItem extends Point {kind:PedestrianKind;angle:number;road:number;
 /** People standing together share a group number; every other item stands alone. */
 group?:number}

/** Paving cross-bands, metres apart along the street. */
export const BAND_SPACING=3;
const FIRST_SLOT=9,SLOT_SPACING=18,ENTRANCE_SETBACK=6;
/** People only where they can stand clear of a car driving the middle of the street. */
const PERSON_MIN_WIDTH=7;
/** Minimum spacing between planters and people, and from street-name plates and boards. */
const ITEM_GAP=5,SIGN_GAP=6;
/** Nothing stands within this of the line from a plate to the spot it is read from, as for roadside props (#147). */
export const SIGHTLINE_GAP=3;
/** A street drawn twice in OpenStreetMap (two ways on the same pair of nodes) is dressed once (#147). */
const firstOfPair=new WeakMap<District,Map<string,number>>();
function dressedIndex(context:District,road:Road){
 let pairs=firstOfPair.get(context);
 if(!pairs){pairs=new Map();context.roads.forEach((r,i)=>{if(!isPedestrianStreet(r))return;const key=[r.a,r.b].sort().join('|');if(!pairs!.has(key))pairs!.set(key,i);});firstOfPair.set(context,pairs);}
 return pairs.get([road.a,road.b].sort().join('|'));
}

/**
 * Deterministic dressing for the given road indices (a tile's own roads).
 * `signs` are the plates and boards whose places and sightlines must stay clear: a tile's own and,
 * baked as `nearSigns`, those of neighbouring tiles that reach into it (#147).
 */
export function planPedestrianStreets(context:District,roadIndices:readonly number[],signs:readonly Sightline[]=[]):PedestrianItem[]{
 const result:PedestrianItem[]=[];
 const carRoadAt=(p:Point)=>context.roadGrid.at(p,12).some(r=>{
  if(isPedestrianStreet(r))return false;
  const q=projectToSegment(p,context.nodeById(r.a),context.nodeById(r.b));
  return Math.hypot(q.x-p.x,q.z-p.z)<roadWidth(r)/2+1;
 });
 const blocked=(p:Point,kind:PedestrianKind)=>
  context.buildings.at(p,1).some(b=>inRect(p,b,-.3))||
  context.parkingZones.some(b=>inRect(p,b,-2))||
  context.inWaterArea(p)||carRoadAt(p)||
  signs.some(s=>{
   if(Math.hypot(s.position.x-p.x,s.position.z-p.z)<SIGN_GAP)return true;
   if(!s.viewpoint)return false;const q=projectToSegment(p,s.position,s.viewpoint);return Math.hypot(q.x-p.x,q.z-p.z)<SIGHTLINE_GAP;
  })||
  (kind!=='bollard'&&result.some(q=>q.kind!=='bollard'&&Math.hypot(q.x-p.x,q.z-p.z)<ITEM_GAP));
 const add=(item:PedestrianItem)=>{if(!blocked(item,item.kind))result.push(item);};
 // A group stands or is left out as a whole, so nobody is left chatting to no one.
 const addGroup=(members:PedestrianItem[])=>{if(!members.some(m=>blocked(m,m.kind)))result.push(...members);};
 let groups=0;
 for(const index of [...roadIndices].sort((a,b)=>a-b)){
  const road=context.roads[index];if(!road||!isPedestrianStreet(road)||dressedIndex(context,road)!==index)continue;
  const a=context.nodeById(road.a),b=context.nodeById(road.b),length=Math.hypot(b.x-a.x,b.z-a.z);if(length<1)continue;
  const ux=(b.x-a.x)/length,uz=(b.z-a.z)/length,nx=-uz,nz=ux,w=roadWidth(road),angle=Math.atan2(-uz,ux);
  const at=(t:number,side:number)=>({x:a.x+ux*t+nx*side,z:a.z+uz*t+nz*side});
  // Two people face each other along the street; a third joins them from the kerb side. All keep to the edge.
  const chatting=(t:number,side:number,size:number,group:number):PedestrianItem[]=>{
   const spots=[[-.55,1.15],[.55,1.15],[0,.45]].slice(0,size).map(([along,inset])=>at(t+along,side*(w/2-inset)));
   const centre={x:spots.reduce((s,p)=>s+p.x,0)/size,z:spots.reduce((s,p)=>s+p.z,0)/size};
   return spots.map(p=>({...p,kind:'person',angle:Math.atan2(-(centre.x-p.x),-(centre.z-p.z)),road:index,group}));
  };
  // Bollards mark where a car street gives way to the pedestrian one; they stand at the kerbs, never across it.
  // Set back far enough to clear the crossing carriageway; a short segment gets them at whichever end it can.
  if(length>=ENTRANCE_SETBACK+1)for(const [node,t] of [[road.a,ENTRANCE_SETBACK],[road.b,length-ENTRANCE_SETBACK]] as const){
   if(!(context.adjacency.get(node)??[]).some(r=>!isPedestrianStreet(r)))continue;
   for(const side of [-1,1])add({...at(t,side*(w/2-.35)),kind:'bollard',angle,road:index});
  }
  // One slot in three gathers a group, so a street holds about as many people as when they stood alone in two of three.
  for(let t=FIRST_SLOT,slot=0;t<=length-6;t+=SLOT_SPACING,slot++){
   const side=(index+slot)%2?1:-1;
   add({...at(t,side*(w/2-.7)),kind:'planter',angle,road:index});
   if(w>=PERSON_MIN_WIDTH&&t+SLOT_SPACING/2<=length-3&&(index*7+slot)%3===0)addGroup(chatting(t+SLOT_SPACING/2,-side,(index*37+slot*91)%5===0?3:2,groups++));
  }
 }
 return result;
}
