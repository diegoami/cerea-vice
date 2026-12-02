/**
 * Playtest record for the first minutes of a fresh session (#135).
 *
 * It compares the normal opening with the optional first-local-fare pilot: time
 * to the first seated passenger and first payment, the return fare in the pilot,
 * and when the player asked for help. Time counts while driving or reading the
 * atlas or fare list, not while the pause menu is open. It never affects play,
 * fares or the atlas, and it is not part of a save.
 */
export type OpeningMode='standard'|'first-fare';
export type OpeningStage='before boarding'|'first ride'|'return trip';
export interface OpeningHelp {kind:'information'|'atlas';at:number;stage:OpeningStage}
export interface OpeningRecordData {
  mode:OpeningMode;started:string;district:string;
  boarded?:number;paid?:number;returnPaid?:number;
  /** The player chose normal dispatch instead of a waiting pilot passenger. */
  leftPilot?:'before first fare'|'before return fare';
  help:OpeningHelp[];
}
/** What the record needs from the mission, so it can be tested without a game. */
export interface OpeningProgress {seatedIdentity:string;completedFares:number;firstFareStep:number|null}
export const OPENING_LOG_KEY='cerea-opening-log';
const LOG_LIMIT=20,HELP_LIMIT=50;

export const clock=(seconds:number)=>{const s=Math.max(0,Math.floor(seconds));return `${Math.floor(s/60)}:${(s%60).toString().padStart(2,'0')}`;};

export class OpeningRecord {
  seconds=0;
  readonly data:OpeningRecordData;
  private step:number|null;
  private fares:number;
  constructor(mode:OpeningMode,district:string,progress:OpeningProgress,now=new Date()){
    this.data={mode,started:now.toISOString(),district,help:[]};
    this.step=progress.firstFareStep;this.fares=progress.completedFares;
  }
  /** Finished once the first fare is paid, or in the pilot once the return fare is paid or abandoned. */
  get done(){
    const d=this.data;
    if(d.paid===undefined)return false;
    return d.mode==='standard'||d.returnPaid!==undefined||d.leftPilot!==undefined;
  }
  get stage():OpeningStage{return this.data.boarded===undefined?'before boarding':this.data.paid===undefined?'first ride':'return trip';}
  tick(dt:number){if(!this.done&&Number.isFinite(dt)&&dt>0)this.seconds+=dt;}
  help(kind:OpeningHelp['kind']){
    if(this.done||this.data.help.length>=HELP_LIMIT)return false;
    this.data.help.push({kind,at:Math.round(this.seconds),stage:this.stage});return true;
  }
  /** Returns true when something new was recorded. */
  observe(progress:OpeningProgress){
    if(this.done)return false;
    const d=this.data,at=Math.round(this.seconds);let changed=false;
    if(d.boarded===undefined&&progress.seatedIdentity){d.boarded=at;changed=true;}
    const paid=progress.completedFares>this.fares;
    if(paid&&d.paid===undefined){d.paid=at;if(d.boarded===undefined)d.boarded=at;changed=true;}
    else if(paid&&this.step===1&&progress.firstFareStep===null){d.returnPaid=at;changed=true;}
    if(d.mode==='first-fare'&&this.step!==null&&progress.firstFareStep===null&&!paid&&d.leftPilot===undefined){
      d.leftPilot=this.step===0?'before first fare':'before return fare';changed=true;
    }
    this.step=progress.firstFareStep;this.fares=progress.completedFares;
    return changed;
  }
  summary(){
    const d=this.data,parts=[d.mode==='first-fare'?'First local fare':'Standard opening'];
    parts.push(d.boarded===undefined?`no passenger yet (${clock(this.seconds)})`:`boarded ${clock(d.boarded)}`);
    if(d.paid!==undefined)parts.push(`first fare paid ${clock(d.paid)}`);
    if(d.returnPaid!==undefined)parts.push(`return fare paid ${clock(d.returnPaid)}`);
    if(d.leftPilot)parts.push(`chose another job ${d.leftPilot}`);
    const count=(kind:OpeningHelp['kind'])=>d.help.filter(h=>h.kind===kind).length;
    const info=count('information'),atlas=count('atlas');
    parts.push(`${info} information request${info===1?'':'s'}, ${atlas} atlas look${atlas===1?'':'s'}`);
    return `Playtest record · ${parts.join(' · ')}.`;
  }
  /** Keeps the most recent records in browser storage for the playtest observer. */
  store(storage:Pick<Storage,'getItem'|'setItem'>|undefined=globalThis.localStorage){
    if(!storage)return;
    try{
      let log:unknown;try{log=JSON.parse(storage.getItem(OPENING_LOG_KEY)??'[]');}catch{log=[];}
      const entries=(Array.isArray(log)?log:[]).filter((e:any)=>e&&e.started!==this.data.started);
      entries.push({...this.data,seconds:Math.round(this.seconds)});
      storage.setItem(OPENING_LOG_KEY,JSON.stringify(entries.slice(-LOG_LIMIT)));
    }catch{/* The record is optional; play never depends on storage. */}
  }
}
