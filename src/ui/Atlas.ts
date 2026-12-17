import { roadWidth, type Point } from "../world/district";
import { District } from "../world/district";
import { atlasLabel } from "../world/placeNames";
import { createAtlasSheets, type AtlasSheet } from '../navigation/AtlasSheets';
import {drawTownAtlas} from './TownAtlasDrawing';
export type AtlasPage = "map" | "index";
interface AtlasPaper { minX:number;minZ:number;span:number;width?:number;depth?:number }
const MAJOR_ROADS=new Set(["primary","trunk","secondary","secondary_link","tertiary","tertiary_link","unclassified"]);
const STREET_ROADS=new Set(["residential","pedestrian","living_street"]);
/** Printed prominence: 1 prints at every scale, 2 (streets) from 2×, 3 (service roads, paths, anything unknown) from 4×. Authored districts without a class always print. */
export function roadTier(roadClass?:string){return !roadClass||MAJOR_ROADS.has(roadClass)?1:STREET_ROADS.has(roadClass)?2:3;}
/** Highest road tier the current atlas zoom reveals. A lookup focuses at 5×, so every tier is reachable. */
export function roadTiersVisible(zoom:number){return zoom<2?1:zoom<4?2:3;}
/** Paper-edge grid labels clamped into the visible box, so page references stay readable while zoomed (#86). */
export function pinnedGridLabels(frame:AtlasPaper,box:{x:number;z:number;width:number;height:number},inset:number){
  const cellX=(frame.width??frame.span)/4,cellZ=(frame.depth??frame.span)/4,letters:{index:number;x:number;y:number}[]=[],numbers:{index:number;x:number;y:number}[]=[];
  const clamp=(value:number,low:number,high:number)=>Math.min(Math.max(value,low),Math.max(low,high));
  for(let i=0;i<4;i++){
    if(frame.minX+i*cellX+cellX>box.x&&frame.minX+i*cellX<box.x+box.width)letters.push({index:i,x:clamp(frame.minX+(i+0.5)*cellX,box.x+inset,box.x+box.width-inset),y:Math.max(frame.minZ-inset,box.z+inset)});
    if(frame.minZ+i*cellZ+cellZ>box.z&&frame.minZ+i*cellZ<box.z+box.height)numbers.push({index:i,x:Math.max(frame.minX-inset,box.x+inset),y:clamp(frame.minZ+(i+0.5)*cellZ,box.z+inset,box.z+box.height-inset)});
  }
  return {letters,numbers};
}
export function createAtlas(context:District){
const {district,areaAt,landmarks,nodeById,parkingZones,roads}=context;
const {sheets,sheetAt,neighbour}=createAtlasSheets(context);
const townModes=Boolean(district.taxi?.endless);
let activeSheet:AtlasSheet|undefined;
let currentTown:string|undefined;
const setAtlasSheet=(id?:string)=>{activeSheet=sheets.find(sheet=>sheet.id===id);};
const setCurrentTown=(id?:string)=>{currentTown=id;};
/** The current journey's stop, named in the place index only (#87): never drawn on the map. */
let journey:{objective:string;bay:{id:string;x:number;z:number}}|undefined;
const setAtlasJourney=(value?:typeof journey)=>{journey=value;};
function atlasFrame(sheet=activeSheet) {
  if(sheet)return {...sheet,width:sheet.width??sheet.span,depth:sheet.depth??sheet.span,unit:sheet.span/240};
  const bounds=district.bounds;
  const span=Math.max(bounds.maxX-bounds.minX,bounds.maxZ-bounds.minZ);
  if(sheets.length)return {minX:bounds.minX,minZ:bounds.minZ,span,width:bounds.maxX-bounds.minX,depth:bounds.maxZ-bounds.minZ,unit:span/240};
  const cx=(bounds.minX+bounds.maxX)/2,cz=(bounds.minZ+bounds.maxZ)/2;
  return {minX:cx-span/2,minZ:cz-span/2,span,width:span,depth:span,unit:span/240};
}
function atlasReference(point: Point): string {
  const sheet=sheetAt(point);if(townModes&&!sheet)return 'Regional map';
  const frame=atlasFrame(sheet);
  const column=Math.max(0,Math.min(3,Math.floor((point.x-frame.minX)/frame.width*4)));
  const row=Math.max(0,Math.min(3,Math.floor((point.z-frame.minZ)/frame.depth*4)));
  return `${sheet?(townModes?sheet.name:sheet.id)+' · ':''}${"ABCD"[column]}${row+1}`;
}
const xml=(value:string)=>value.replace(/[&<>"']/g,(char)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]!));
function streetEntries(sheet?:AtlasSheet) {
  const grouped=new Map<string,{a:Point;b:Point;length:number;tier:number}>();
  for(const road of roads){
    let a:Point=nodeById(road.a),b:Point=nodeById(road.b);
    if(sheet){
      // Clip the candidate to the paper so a road continuing across a page gets its own label.
      const dx=b.x-a.x,dz=b.z-a.z;let start=0,end=1;
      for(const [p,q] of [[-dx,a.x-sheet.minX],[dx,sheet.minX+(sheet.width??sheet.span)-a.x],[-dz,a.z-sheet.minZ],[dz,sheet.minZ+(sheet.depth??sheet.span)-a.z]]){
        if(p===0){if(q<0){end=-1;break;}}else if(p<0)start=Math.max(start,q/p);else end=Math.min(end,q/p);
      }
      if(start>=end)continue;
      b={x:a.x+dx*end,z:a.z+dz*end};a={x:a.x+dx*start,z:a.z+dz*start};
    }
    const length=Math.hypot(b.x-a.x,b.z-a.z);
    if(!grouped.has(road.name)||grouped.get(road.name)!.length<length)grouped.set(road.name,{a,b,length,tier:roadTier(road.roadClass)});
  }
  return [...grouped].sort(([a],[b])=>a.localeCompare(b)).map(([name,{a,b,tier}])=>{
    const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
    let angle=Math.atan2(b.z-a.z,b.x-a.x)*180/Math.PI;if(angle>90)angle-=180;if(angle< -90)angle+=180;
    const frame=atlasFrame(sheet),column=Math.max(0,Math.min(3,Math.floor((x-frame.minX)/frame.width*4))),row=Math.max(0,Math.min(3,Math.floor((z-frame.minZ)/frame.depth*4)));
    return {name,key:sheet?`${sheet.id}|${name}`:name,sheet:sheet?.id,x,z,angle,tier,reference:`${sheet?(townModes?sheet.name:sheet.id)+' · ':''}${'ABCD'[column]}${row+1}`};
  });
}
let streetCache:ReturnType<typeof streetEntries>|undefined;
const townStreets=new Map<string,ReturnType<typeof streetEntries>>();
const streetsFor=(sheet:AtlasSheet)=>{let value=townStreets.get(sheet.id);if(!value){value=streetEntries(sheet);townStreets.set(sheet.id,value);}return value;};
function atlasStreetEntries(){
 if(townModes&&activeSheet)return streetsFor(activeSheet);
 return streetCache??=(sheets.length?sheets.flatMap(sheet=>townModes?streetsFor(sheet):streetEntries(sheet)):streetEntries()).sort((a,b)=>a.name.localeCompare(b.name)||a.reference.localeCompare(b.reference));
}
const drawings=new Map<string,string>();
function mapSvg() {
  if(townModes){
    const key=activeSheet?`town:${activeSheet.id}`:'region',cached=drawings.get(key);if(cached)return cached;
    const drawing=drawTownAtlas(context,activeSheet,sheets,activeSheet?streetsFor(activeSheet):[],atlasFrame(),roadTier);
    drawings.set(key,drawing);if(drawings.size>4)drawings.delete([...drawings.keys()].find(k=>k!=='region'&&k!==key)!);
    return drawing;
  }
  const {minX,minZ,span,unit:u}=atlasFrame();
  const overview=sheets.length>0&&!activeSheet;
  const width=overview?district.bounds.maxX-district.bounds.minX:span,height=overview?district.bounds.maxZ-district.bounds.minZ:span;
  const maxX=minX+width,maxZ=minZ+height;
  const points=(list:Point[])=>list.map((p)=>`${p.x},${p.z}`).join(" ");
  const grid=Array.from({length:5},(_,i)=>`<path d="M ${minX+i*span/4} ${minZ} V ${maxZ} M ${minX} ${minZ+i*span/4} H ${maxX}"/>`).join("");
  const labels=overview?'':atlasStreetEntries().filter(street=>street.sheet===activeSheet?.id).map(street=>`<text data-street="${xml(street.key)}" data-road-tier="${street.tier}" x="${street.x}" y="${street.z-1*u}" transform="rotate(${street.angle} ${street.x} ${street.z})" style="font-size:${4*u}px">${xml(street.name.toUpperCase())}</text>`).join("");
  const bays=parkingZones.map((zone)=>`<rect x="${zone.x-zone.width/2}" y="${zone.z-zone.depth/2}" width="${zone.width}" height="${zone.depth}" class="atlas-bay"/><text x="${zone.x}" y="${zone.z+2*u}" class="atlas-parking" data-map-label="parking" style="font-size:${6*u}px">P</text>`).join("");
  const places=landmarks.map((place)=>`<path d="${(place.points?[place.points,...(place.holes??[])]:[[{x:place.x-place.width/2,z:place.z-place.depth/2},{x:place.x+place.width/2,z:place.z-place.depth/2},{x:place.x+place.width/2,z:place.z+place.depth/2},{x:place.x-place.width/2,z:place.z+place.depth/2}]]).map(ring=>`M ${ring.map(p=>`${p.x} ${p.z}`).join(" L ")} Z`).join(" ")}" fill-rule="evenodd" class="atlas-building"/><text x="${place.x}" y="${place.z-place.depth/2-4*u}" class="atlas-place-label" data-map-label="place" style="font-size:${4.5*u}px">${xml(atlasLabel(place).toUpperCase())}</text>`).join("");
  const features=district.features.map((feature)=>`<polyline points="${points(feature.points)}" fill="none" stroke="${feature.kind==="water"?"#9cbfc1":"#756e5b"}" stroke-width="${feature.width}" ${feature.kind==="rail"?'stroke-dasharray="3 2"':""}/>`).join("");
  // Rivers and squares as areas (#25): water in the key's colour, squares in pale stone, under the buildings.
  const area=(rings:Point[][],fill:string)=>`<path d="${rings.map(ring=>`M ${ring.map(p=>`${p.x} ${p.z}`).join(" L ")} Z`).join(" ")}" fill-rule="evenodd" fill="${fill}"/>`;
  const areas=[...(district.waterAreas??[]).map(water=>area([water.points,...(water.holes??[])],"#9cbfc1")),...(district.pavedAreas??[]).map(square=>area([square.points,...(square.holes??[])],"#e9e0c9"))].join("");
  const buildings=district.buildings.map((building)=>building.points?`<path d="${[building.points,...(building.holes??[])].map(ring=>`M ${ring.map(p=>`${p.x} ${p.z}`).join(" L ")} Z`).join(" ")}" fill-rule="evenodd" fill="#cdc3a8" stroke="#b6ab8e" stroke-width="${0.2*u}"/>`:"").join("");
  return `<svg class="atlas-map" viewBox="${minX-14*u} ${minZ-17*u} ${span+28*u} ${span+28*u}" role="img" aria-labelledby="atlas-map-title atlas-map-description">
    <title id="atlas-map-title">${xml(district.name)} street atlas, north at the top</title>
    <desc id="atlas-map-description">Streets, landmarks, water, railway and stopping bays in ${xml(district.name)}. P marks game stopping bays. Asking for information updates the position marker; manual placement records your own estimate. No live tracking or route line.</desc>
    <defs><clipPath id="atlas-paper-clip"><rect x="${minX}" y="${minZ}" width="${width}" height="${height}"/></clipPath></defs>
    <rect x="${minX}" y="${minZ}" width="${width}" height="${height}" fill="#dedfc7"/>
    <g clip-path="url(#atlas-paper-clip)">
    ${areas}${buildings}${features}${overview?'':`<g class="atlas-grid">${grid}</g>`}
    ${[3,2,1].map(tier=>`<g data-road-tier="${tier}"><g fill="none" stroke="#8b8e76" stroke-linecap="round">${roads.filter(road=>roadTier(road.roadClass)===tier).map((road)=>{const a=nodeById(road.a),b=nodeById(road.b);return `<path d="M ${a.x} ${a.z} L ${b.x} ${b.z}" stroke-width="${roadWidth(road)+2}"/>`;}).join("")}</g><g fill="none" stroke="#f9f2df" stroke-linecap="round">${roads.filter(road=>roadTier(road.roadClass)===tier).map((road)=>{const a=nodeById(road.a),b=nodeById(road.b);return `<path d="M ${a.x} ${a.z} L ${b.x} ${b.z}" stroke-width="${roadWidth(road)}"/>`;}).join("")}</g></g>`).join('')}
    ${overview?'':bays+places}<g class="atlas-road-label">${labels}</g>
    ${overview?`<g class="atlas-quadrants">${sheets.map(sheet=>`<g data-atlas-sheet="${sheet.id}"><rect x="${sheet.minX+sheet.overlap/2}" y="${sheet.minZ+sheet.overlap/2}" width="${sheet.span-sheet.overlap}" height="${sheet.span-sheet.overlap}"/><text data-map-label="quadrant" x="${sheet.minX+sheet.overlap/2+50}" y="${sheet.minZ+sheet.overlap/2+150}">${sheet.id}</text></g>`).join('')}</g><g class="atlas-town-labels">${district.areas.map(area=>`<text data-map-label="town" x="${area.x}" y="${area.z}">${xml(area.name)}</text>`).join('')}</g>`:''}
    </g>
    ${overview?'':`<g class="atlas-grid-label" style="font-size:${5*u}px">${["A","B","C","D"].map((letter,i)=>`<text data-grid-letter="${i}" x="${minX+(i+0.5)*span/4}" y="${minZ-5*u}">${letter}</text>`).join("")}${[1,2,3,4].map((row,i)=>`<text data-grid-number="${i}" x="${minX-7*u}" y="${minZ+(i+0.5)*span/4}">${row}</text>`).join("")}</g>`}
    <g clip-path="url(#atlas-paper-clip)"><g class="atlas-pin" style="display:none" role="img" aria-label="Your marker"><circle r="${3.2*u}"/><path d="M ${-2*u} ${-2*u} L ${2*u} ${2*u} M ${-2*u} ${2*u} L ${2*u} ${-2*u}"/></g>
    <g class="atlas-cursor" aria-hidden="true" style="stroke-width:${0.7*u}px"><circle r="${5*u}"/><path d="M ${-8*u} 0 H ${-3*u} M ${3*u} 0 H ${8*u} M 0 ${-8*u} V ${-3*u} M 0 ${3*u} V ${8*u}"/></g></g>
    <g class="atlas-north" transform="translate(${maxX-9*u} ${minZ+8*u}) scale(${u})"><path d="M 0 1 V 16 M -4 6 L 0 0 L 4 6"/><text x="0" y="-5">N</text></g>
  </svg>`;
}
function indexMarkup() {
  const inScope=(p:Point)=>!townModes||!activeSheet||(p.x>=activeSheet.minX&&p.x<=activeSheet.minX+activeSheet.width!&&p.z>=activeSheet.minZ&&p.z<=activeSheet.minZ+activeSheet.depth!);
  const entries = [...landmarks.filter(inScope).map((place) => ({ id: place.id, name: place.name, road: place.road, area: areaAt(place), ref: atlasReference(place) })),
    ...parkingZones.filter(inScope).map((zone) => ({ id: zone.id, name: zone.name, road: "Legal stopping bay", area: areaAt(zone), ref: atlasReference(zone) }))]
    .sort((a, b) => a.name.localeCompare(b.name));
  // A stop's landmark and its bay share the stop's id.
  const destination=journey?`<section class="atlas-destination" aria-label="Current destination"><strong>CURRENT DESTINATION</strong><p>${xml(journey.objective)}</p><span class="atlas-ref">${atlasReference(journey.bay)}</span></section>`:'';
  return `<div class="atlas-index">${destination}<h2>Places and parking</h2><table><thead><tr><th scope="col">Place</th><th scope="col">Street / area</th><th scope="col">${sheets.length?'Page · grid':'Grid'}</th></tr></thead><tbody>${entries.map((entry) => {const target=entry.id===journey?.bay.id;return `<tr${target?' class="atlas-destination-row" aria-current="location"':''}><th scope="row">${xml(entry.name)}${target?'<small>Current destination</small>':''}</th><td>${xml(entry.road)}<small>${xml(entry.area)}</small></td><td class="atlas-ref">${xml(entry.ref)}</td></tr>`;}).join("")}</tbody></table><p>Grid letters run west to east; numbers run north to south.${sheets.length?' Page letters and numbers identify regional quadrants; the second reference is the local grid.':''}</p><h2>Street index</h2><table class="atlas-street-index"><thead><tr><th scope="col">Street</th><th scope="col">Grid</th></tr></thead><tbody>${atlasStreetEntries().map(street=>`<tr><th scope="row"><button type="button" class="atlas-street-link" data-atlas-street="${xml(street.key)}">${xml(street.name)}${sheets.length?`<small>${xml(sheets.find(sheet=>sheet.id===street.sheet)!.name)}</small>`:''}</button></th><td class="atlas-ref">${xml(street.reference)}</td></tr>`).join("")}</tbody></table></div>`;
}
function sheetNavigation(){
  if(!sheets.length)return '';
  if(townModes){
    const town=sheets.find(s=>s.id===currentTown);
    return `<nav class="atlas-mode-navigation" aria-label="Atlas scale"><button type="button" data-atlas-overview aria-pressed="${!activeSheet}">Regional map</button>${town?`<button type="button" data-atlas-sheet="${xml(town.id)}" aria-pressed="${activeSheet?.id===town.id}">${xml(town.name)} map</button>`:''}${activeSheet?'':'<strong>Towns and connecting roads</strong>'}</nav>`;
  }
  return `<nav class="atlas-sheet-navigation" aria-label="Atlas quadrants"><strong>${activeSheet?`${activeSheet.id} · ${xml(activeSheet.name)}`:'Region overview · select a quadrant'}</strong>${activeSheet?[[0,-1,'North'],[-1,0,'West'],[1,0,'East'],[0,1,'South']].map(([dx,dz,label])=>{const next=neighbour(activeSheet!,Number(dx),Number(dz));return `<button type="button" ${next?`data-atlas-sheet="${next.id}"`:'disabled'}>${label}${next?' · '+next.id:''}</button>`;}).join(''):'<span>Choose a quadrant to open its detail page</span>'}</nav>`;
}
function atlasMarkup(page: AtlasPage): string {
  // The key lists pedestrian streets only when this page draws one: a town sheet that holds one, never
  // the regional map, which draws none, and never a town without them (#147).
  const map=page==='map'?mapSvg():'',pedestrianKey=townModes&&!!activeSheet&&map.includes('data-road-kind="pedestrian"');
  return `<section class="atlas-book${sheets.length?' regional-atlas':''}" ${townModes?`data-atlas-mode="${activeSheet?'town':'regional'}"`:''} role="dialog" aria-modal="true" aria-labelledby="atlas-title">
    <header class="atlas-header"><div><span class="atlas-edition">${townModes?activeSheet?'TOWN ATLAS':'REGIONAL ATLAS':'STREET ATLAS'}${!townModes&&district.subtitle ? ` · ${xml(district.subtitle)}` : !townModes&&district.streaming ? " · FICTIONAL TEST LINK" : ""}</span><h1 id="atlas-title">${xml(townModes?activeSheet?.name??district.name:district.name)}</h1></div><span class="atlas-paused">TIMER PAUSED</span></header>
    <nav class="atlas-tabs" aria-label="Atlas pages"><button type="button" data-atlas-page="map" aria-pressed="${page === "map"}">01 · ${townModes?'Map':'District map'}</button><button type="button" data-atlas-page="index" aria-pressed="${page === "index"}">02 · Place index</button></nav>
    ${page === "index" ? `<section class="atlas-information" aria-label="Local information" hidden><strong>LAST INFORMATION RECEIVED</strong><p id="atlas-information-text" role="status"></p></section>` : ""}
    ${page==='map'?sheetNavigation():''}
    <div class="atlas-content">${page === "map" ? `<div class="atlas-sheet"><div class="atlas-zoom-controls" aria-label="Map zoom"><button type="button" data-atlas-zoom="-1" aria-label="Zoom out">−</button><output id="atlas-zoom-level" aria-label="Map zoom level">100%</output><button type="button" data-atlas-zoom="1" aria-label="Zoom in">+</button>${townModes?'':'<button type="button" data-atlas-overview>Overview</button>'}<output id="atlas-view-reference" aria-label="Printed page and grid under the view centre"></output></div>${map}</div><aside class="atlas-margin"><section class="atlas-information atlas-information-sidebar" aria-label="Local information" hidden><strong>LAST INFORMATION RECEIVED</strong><p id="atlas-information-text" role="status"></p></section><h3>Key</h3><ul><li><span class="atlas-key-road"></span> Road</li>${pedestrianKey?'<li><span class="atlas-key-pedestrian"></span> Pedestrian street (drivable)</li>':''}<li><b>P</b> Legal stopping bay</li><li><span class="atlas-key-building"></span> Landmark</li><li><span class="atlas-key-water"></span> Water</li></ul><p>${townModes?activeSheet?'Drag past the town edge to browse the region. The position marker changes only after information or your own estimate.':'Towns and connecting roads. Select a town for detailed streets.':sheets.length&&!activeSheet?'Select a quadrant for streets. Detail pages overlap at their edges.':'The marker moves only when you ask for information or mark your own estimate.'}</p></aside>` : indexMarkup()}</div>
    <div class="atlas-tools"><span id="atlas-marker-status" role="status">No position marked.</span><button type="button" data-atlas-information>Ask for information</button><button type="button" data-atlas-place>${sheets.length&&!activeSheet?townModes?'Open town':'Open quadrant':'Mark my position'}</button><button type="button" data-atlas-remove>Erase marker</button></div>
    <footer class="atlas-footer"><div class="atlas-attribution">${xml(district.attribution)}${district.id === "cerea" ? " · Modern street subset; simplified scenery and game stopping bays." : ""}</div><button type="button" data-atlas-close>Close atlas</button></footer>
  </section>`;
}
return {atlasFrame,atlasReference,atlasStreetEntries,atlasMarkup,sheets,sheetAt,setAtlasSheet,setAtlasJourney,townModes,setCurrentTown};
}
