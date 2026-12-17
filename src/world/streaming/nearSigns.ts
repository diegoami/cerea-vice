import type {Bounds,Point,Road} from '../schema';
import type {Sightline} from '../Scenery';
import {projectToSegment,roadWidth} from '../district';
import {isPedestrianStreet} from '../pedestrianStreets';
import {distanceToBounds} from './TileStream';

/** How far a sign's own clearance reaches: the radius around it, and the corridor along its sightline. */
export const NEAR_SIGN_REACH={radius:6,sightline:3};

export interface Segment {a:Point;b:Point;halfWidth:number}
/** The pedestrian streets a tile dresses, as paved strips: their paving can run past the tile's edge. */
export function pedestrianSegments(roads:readonly Road[],node:(id:string)=>Point):Segment[]{
 return roads.filter(isPedestrianStreet).map(r=>({a:node(r.a),b:node(r.b),halfWidth:roadWidth(r)/2}));
}

/**
 * The plates and boards other tiles own whose clearance reaches what this tile dresses (#147): the
 * tile's `bounds`, and its pedestrian `streets`, which are assigned by midpoint and so can run past
 * its edge. A sign reaches them when it stands within `radius`, or is read from a spot whose
 * sightline passes within `sightline`. A tile plans its pedestrian-street dressing at run time and
 * cannot see its neighbours' signs, so the tile tools bake these into each tile as `nearSigns`. The
 * result is sorted, so the files are stable.
 */
export function signsNear(bounds:Bounds,signs:readonly Sightline[],streets:readonly Segment[]=[]):Sightline[]{
 const owns=(p:Point)=>p.x>=bounds.minX&&p.x<bounds.maxX&&p.z>=bounds.minZ&&p.z<bounds.maxZ;
 const gap=(p:Point)=>Math.min(distanceToBounds(p,bounds),...streets.map(s=>{const q=projectToSegment(p,s.a,s.b);return Math.max(0,Math.hypot(q.x-p.x,q.z-p.z)-s.halfWidth);}));
 const reaches=(s:Sightline)=>{
  if(gap(s.position)<NEAR_SIGN_REACH.radius)return true;
  if(!s.viewpoint)return false;
  const length=Math.hypot(s.viewpoint.x-s.position.x,s.viewpoint.z-s.position.z),steps=Math.max(1,Math.ceil(length/.5));
  for(let i=0;i<=steps;i++){const t=i/steps;if(gap({x:s.position.x+(s.viewpoint.x-s.position.x)*t,z:s.position.z+(s.viewpoint.z-s.position.z)*t})<NEAR_SIGN_REACH.sightline)return true;}
  return false;
 };
 return signs.filter(s=>!owns(s.position)&&reaches(s))
  .map(s=>s.viewpoint?{position:{x:s.position.x,z:s.position.z},viewpoint:{x:s.viewpoint.x,z:s.viewpoint.z}}:{position:{x:s.position.x,z:s.position.z}})
  .sort((a,b)=>a.position.x-b.position.x||a.position.z-b.position.z);
}
