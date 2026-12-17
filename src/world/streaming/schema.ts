import type { Bounds, DistrictDefinition, MapBuilding, Point } from '../schema';
import type { StreetPlatePlan } from '../streetPlates';
import type { PropPlan, Sightline } from '../Scenery';
import type { DirectionRow } from '../directions';
export interface Region {id:string;name:string;nodeIds:string[]}
export interface Portal {from:string;to:string;nodeId:string}
export interface TileSource {map:string;offsets:{roads:number;features:number;landmarks:number;bays:number};bytes:number}
export interface TileRef {sources?:TileSource[];id:string;file:string;bounds:Bounds;bytes:number}
export interface TileManifest {
 joinedGateways?:Point[];
 version:1;tileSize:number;fogDistance:number;loadRadius:number;retainRadius:number;
 tiles:TileRef[];regions:Region[];portals:Portal[];
 provenance:{source:string;licence:string;osmTimestamp:string;synthetic:string};
}
export interface RoadsideBoard {position:Point;angle:number;rows:(string|DirectionRow)[];width:number;height:number;color:string;mounted?:boolean;junctionId?:string;approachId?:string}
export interface TilePayload {
 version:1;id:string;provenance:TileManifest['provenance'];
 buildings:MapBuilding[];roads:number[];features:number[];landmarks:number[];bays:number[];
 plates:StreetPlatePlan[];boards:RoadsideBoard[];props:PropPlan[];
 /** Plates and boards of neighbouring tiles whose clearance reaches into this one (#147); omitted when none. */
 nearSigns?:Sightline[];
 /** The water areas clipped to this tile, for drawing; collision uses the district's resident water shapes. */
 water?:{points:Point[];holes?:Point[][]}[];
 /** The squares (paved open ground) clipped to this tile, for drawing. */
 paved?:{points:Point[];holes?:Point[][]}[];
 /** Ground for this tile: town paving colours or countryside fields. Defaults to the outskirts rule. */
 ground?:'town'|'rural';
}
export interface PrototypeDefinition extends DistrictDefinition {streaming:TileManifest}
