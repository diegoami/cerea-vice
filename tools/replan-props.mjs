// Re-plan the roadside props baked into a tiled map's tiles, and the neighbouring signs each tile must keep
// clear (nearSigns, #147), leaving everything else as it is.
//   node --import tsx tools/replan-props.mjs public/maps/<id> [--check]
// Props (trees, lamps, parked cars, bystanders) are scenery: they are not part of the map signature
// (src/game/Save.ts leaves the tile list out), so refreshing them keeps saves loading. The manifest is
// rewritten only for the new tile sizes. With --check nothing is written; it exits 1 if a tile would change.
// Composite maps (public/maps/veronese) reuse their sources' tiles: rerun tools/build-unified.ts after.
import fs from 'node:fs';
import path from 'node:path';
import {District} from '../src/world/district.ts';
import {createScenery} from '../src/world/Scenery.ts';
import {pedestrianSegments,signsNear} from '../src/world/streaming/nearSigns.ts';

const [dir,...flags]=process.argv.slice(2),check=flags.includes('--check');
if(!dir){console.error('usage: node --import tsx tools/replan-props.mjs <map dir> [--check]');process.exit(2);}
const manifestFile=path.join(dir,'manifest.json'),manifestText=fs.readFileSync(manifestFile,'utf8'),data=JSON.parse(manifestText);
const refs=data.streaming?.tiles;
if(!refs?.length)throw new Error('Not a tiled map');
if(JSON.stringify(data)+'\n'!==manifestText)throw new Error('Manifest does not round-trip; refusing to rewrite it');
if(refs.some(r=>r.sources))throw new Error('A composite map reuses its sources\' tiles; re-plan those and rerun tools/build-unified.ts');
// Plan exactly as tools/tile-district.mjs does: on the district without its tiles, clear of every plate and board.
const plain=structuredClone(data);delete plain.streaming;
const context=new District(plain);
const tiles=refs.map(ref=>({ref,file:path.join(dir,ref.file),text:fs.readFileSync(path.join(dir,ref.file),'utf8')})).map(t=>({...t,payload:JSON.parse(t.text)}));
const signs=tiles.flatMap(t=>[...t.payload.plates,...t.payload.boards]);
const props=createScenery(context).planProps(signs);
const owner=p=>tiles.find(({ref:{bounds:b}})=>p.x>=b.minX&&p.x<b.maxX&&p.z>=b.minZ&&p.z<b.maxZ);
for(const t of tiles)t.props=[];
let outside=0;for(const p of props){const t=owner(p);if(t)t.props.push(p);else outside++;}
let changed=0,before=0;
for(const t of tiles){
 before+=t.payload.props.length;
 const {nearSigns:_old,...rest}=t.payload,near=signsNear(t.ref.bounds,signs,pedestrianSegments(t.payload.roads.map(i=>context.roads[i]),id=>context.nodeById(id))),next={...rest,props:t.props};if(near.length)next.nearSigns=near;
 const text=JSON.stringify(next)+'\n';
 if(text===t.text)continue;
 changed++;if(check)continue;
 fs.writeFileSync(t.file,text);t.ref.bytes=Buffer.byteLength(text);
}
if(!check&&changed){
 const next=JSON.stringify(data)+'\n';
 fs.writeFileSync(manifestFile,next);
}
const count=kind=>props.filter(p=>p.kind===kind).length;
console.log(JSON.stringify({map:data.id,tiles:tiles.length,changed,propsBefore:before,props:props.length,outside,cars:count('car'),people:count('person'),trees:count('tree'),lamps:count('lamp')}));
if(check&&changed)process.exit(1);
