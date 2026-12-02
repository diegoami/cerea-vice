import type {District} from '../world/district';
import type {TaxiFare} from '../world/schema';
import type {StartPlace} from '../game/StartPlace';
import {createNavigation} from '../navigation/Navigation';

/**
 * Optional "First local fare" opening pilot (#135).
 *
 * One hand-checked pair in one town. The player starts stopped at the first
 * passenger's bay in daylight. The first ride passes a distinctive landmark;
 * the second ride, offered after payment from the first destination, reaches
 * the same landmark from another street and direction. Nothing here names or
 * points at the landmark: recognising it is the player's own observation.
 */
export interface FirstFarePilot {
  districtId:string;
  townId:string;
  /** Passed by both rides. Used only by tests and the playtest notes, never shown in play. */
  landmarkId:string;
  /** Clock hour at the start: the pilot always begins in daylight. */
  hour:number;
  fares:readonly TaxiFare[];
}

/**
 * Cerea, Veronese world. Giulia rides from the Biblioteca west along Viale della
 * Vittoria, past San Zeno's north side, to Cinema Principe. Paolo then rides from
 * Principe by Via Venticinque Aprile and Via Paride, along Via Cordioli eastbound
 * past the church's south side, to Scuola Olga Visentini.
 */
export const FIRST_LOCAL_FARES:readonly FirstFarePilot[]=[{
  districtId:'veronese',townId:'cerea',landmarkId:'cerea:church',hour:10,
  fares:[
    {passenger:'Giulia',pickupId:'cerea:library',destinationId:'cerea:principe'},
    {passenger:'Paolo',pickupId:'cerea:principe',destinationId:'cerea:school'},
  ],
}];

/** The pilot for this map, if it has one whose stops and routes all exist. */
export function firstFarePilot(context:District):FirstFarePilot|undefined{
  const pilot=FIRST_LOCAL_FARES.find(p=>p.districtId===context.district.id);
  const taxi=context.district.taxi;
  if(!pilot||!taxi?.endless)return undefined;
  const stop=(id:string)=>taxi.stops.find(s=>s.id===id);
  const {shortestRoute}=createNavigation(context);
  const valid=pilot.fares.every(f=>{
    const a=stop(f.pickupId),b=stop(f.destinationId);
    return a&&b&&a.id!==b.id&&a.townId===pilot.townId&&b.townId===pilot.townId&&
      context.parkingZones.some(z=>z.id===a.bayId)&&context.parkingZones.some(z=>z.id===b.bayId)&&
      Number.isFinite(shortestRoute(a.nodeId,b.nodeId).cost);
  });
  return valid?pilot:undefined;
}

/** Stopped in the first pickup bay, facing along the first ride's opening road. */
export function firstFareStart(context:District,pilot:FirstFarePilot):StartPlace{
  const taxi=context.district.taxi!,fare=pilot.fares[0];
  const pickup=taxi.stops.find(s=>s.id===fare.pickupId)!,destination=taxi.stops.find(s=>s.id===fare.destinationId)!;
  const bay=context.parkingZones.find(b=>b.id===pickup.bayId)!;
  const {shortestRoute}=createNavigation(context);
  const road=context.nearestRoad(bay)!.edge,a=context.nodeById(road.a),b=context.nodeById(road.b);
  // Face whichever legal direction the ride starts in, so the first move is not a U-turn.
  const path=shortestRoute(pickup.nodeId,destination.nodeId).path;
  const ahead=context.nodeById(path.find(id=>{const n=context.nodeById(id);return Math.hypot(n.x-bay.x,n.z-bay.z)>15;})??path.at(-1)!);
  const forward=(b.x-a.x)*(ahead.x-bay.x)+(b.z-a.z)*(ahead.z-bay.z)>=0||road.oneWay;
  const dx=(b.x-a.x)*(forward?1:-1),dz=(b.z-a.z)*(forward?1:-1);
  return {x:bay.x,z:bay.z,heading:Math.atan2(dx,-dz),name:pickup.name,townId:pilot.townId,landmarkId:pickup.id};
}
