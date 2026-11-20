export type TimeEntry={id:string;incidentId:string;entryDate:string|null;creationDate:string|null;seconds:number|null};
export function completionDay(value:string){const d=new Date(value);return Number.isNaN(d.getTime())?null:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);}
export function summarizeEntries<T extends TimeEntry>(items:T[],start:string,end:string){
 const days=new Map<string,{day:string;minutes:number;missing:number;items:T[]}>();const seen=new Set<string>();let undated=0;
 for(const i of items){if(seen.has(i.id))continue;seen.add(i.id);const day=i.entryDate?completionDay(i.entryDate):null;if(!day){undated++;continue;}if(day<start||day>end)continue;const d=days.get(day)||{day,minutes:0,missing:0,items:[]};const valid=typeof i.seconds==='number'&&Number.isFinite(i.seconds);d.minutes+=valid?i.seconds!/60:0;d.missing+=valid?0:1;d.items.push(i);days.set(day,d);}
 const groups=[...days.values()].sort((a,b)=>b.day.localeCompare(a.day));return {groups,minutes:groups.reduce((s,d)=>s+d.minutes,0),missing:groups.reduce((s,d)=>s+d.missing,0),count:groups.reduce((s,d)=>s+d.items.length,0),undated};
}
export function formatMinutes(minutes:number){const seconds=Math.round(Math.abs(minutes)*60);const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;return `${minutes<0?'−':''}${h}h ${String(m).padStart(2,'0')}min${s?' '+s+'s':''}`;}
