import type { Book, Day } from "./backup";
import {isCoachSuggestionIds} from "./coachLibrary";

// Personal activity reviews are stored separately from nutrition, measurements
// and the exercise plan. This module never generates advice or sends data.
export type ActivitySummarySettings={enabled:boolean;includeContext?:true;visualSuggestions?:true};
export const defaultActivitySummarySettings:ActivitySummarySettings={enabled:false};
export type ActivityWindow=0|7|14;
export type ActivityDraft={
  assessment:string; advice:string; trend:string; windowDays:ActivityWindow;
  status:"ready"|"limited";contextUsed?:boolean;exerciseSuggestions?:string[];
};
export type ActivitySummary=ActivityDraft & {generatedAt:string;sourceSignature:string;trendSignature?:string;contextSignature?:string};
export const activityTextLimit=1800;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown):v is string=>typeof v==="string"&&v.length<=activityTextLimit;
const signature=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{16}$/.test(v);
export function isActivitySummarySettings(v:unknown):v is ActivitySummarySettings {
  return record(v)&&typeof v.enabled==="boolean"&&(v.includeContext===undefined||v.includeContext===true)&&
    (v.visualSuggestions===undefined||v.visualSuggestions===true&&v.enabled===true)&&
    Object.keys(v).every(k=>k==="enabled"||k==="includeContext"||k==="visualSuggestions");
}
export function isActivitySummary(v:unknown):v is ActivitySummary {
  if(!record(v)||(v.status!=="ready"&&v.status!=="limited")||
    !text(v.assessment)||!v.assessment.trim()||!text(v.advice)||!text(v.trend)||
    typeof v.generatedAt!=="string"||!Number.isFinite(Date.parse(v.generatedAt))||
    new Date(v.generatedAt).toISOString()!==v.generatedAt||!signature(v.sourceSignature)||
    ![0,7,14].includes(v.windowDays as number))return false;
  if(v.windowDays===0?(!!v.trend.trim()||v.trendSignature!==undefined):
    (!v.trend.trim()||!v.advice.trim()||!signature(v.trendSignature)))return false;
  if(v.contextUsed===true?!signature(v.contextSignature):v.contextUsed!==undefined||v.contextSignature!==undefined)return false;
  if(v.exerciseSuggestions!==undefined&&!isCoachSuggestionIds(v.exerciseSuggestions))return false;
  return Object.keys(v).every(k=>["exerciseSuggestions","assessment","advice","trend","windowDays","status","generatedAt","sourceSignature","trendSignature","contextUsed","contextSignature"].includes(k));
}
const normalized=(name:string)=>name.trim().toLowerCase();
const countValue=(raw:unknown):number|null=>{
  if(typeof raw!=="string"||!/^\d+$/.test(raw.trim()))return null;
  const n=Number(raw.trim());return Number.isSafeInteger(n)&&n>=0?n:null;
};
function actualActivity(day:Day|undefined){
  const steps=countValue(day?.steps);
  const names=day?.names??[],marked=day?.completed??[],reps=day?.reps??{};
  const completed:{name:string;reps:number|null}[]=[];
  // A checkbox is evidence of recorded completion, not an inference from a
  // planned number. Case-insensitive legacy links must be unique.
  for(const name of names){
    const norm=normalized(name);
    if(!norm||names.filter(x=>normalized(x)===norm).length!==1||
      marked.filter(x=>normalized(x)===norm).length!==1)continue;
    const matches=Object.keys(reps).filter(x=>normalized(x)===norm);
    const count=Object.hasOwn(reps,name)?countValue(reps[name]):
      matches.length===1?countValue(reps[matches[0]]):null;
    completed.push({name,reps:count});
  }
  return {steps,completed,count:Number(steps!==null)+completed.length,
    incomplete:steps===null||!completed.length||completed.some(x=>x.reps===null||x.reps===0)};
}
function activityProjection(day:Day|undefined){
  // Changes to the recorded rows, numbers, checkboxes or steps invalidate a
  // saved interpretation. Food, notes, weight and their reports never do.
  return [day?.steps??"",[...(day?.names??[])].sort(),
    Object.entries(day?.reps??{}).sort(([a],[b])=>a<b?-1:a>b?1:0),[...(day?.completed??[])].sort()];
}
function fingerprint(value:string){
  let h=0xcbf29ce484222325n;
  for(let i=0;i<value.length;i++){h^=BigInt(value.charCodeAt(i));h=BigInt.asUintN(64,h*0x100000001b3n)}
  return h.toString(16).padStart(16,"0");
}
function previousDate(date:string,offset:number){return new Date(Date.parse(date)-offset*86400000).toISOString().slice(0,10)}
function stepGoal(book:Book){const n=countValue(book.goal);return n!==null&&n>0?n:null}
function recordedWeight(raw:unknown){
  if(typeof raw!=="string"||!/^\d+(?:[.,]\d+)?$/.test(raw.trim()))return null;
  const n=Number(raw.replace(",","."));return Number.isFinite(n)&&n>0?n:null;
}
function contextInput(book:Book,date:string,days:7|14){
  const dates=Array.from({length:days},(_,i)=>previousDate(date,days-i-1));
  const rows=dates.map(key=>{
    const d=book.days[key],weight=recordedWeight(d?.weight);
    const food=(d?.food??[]).map(x=>JSON.stringify([x.name,x.g,x.v??[],x.meal??"",!!x.estimated])).sort();
    return {key,weight,food};
  });
  const weightDays=rows.filter(x=>x.weight!==null).length,foodDays=rows.filter(x=>x.food.length>0).length;
  // Only an internal source fingerprint, never duplicate food/weight records in the report.
  const canonical=JSON.stringify([book.kcal,rows]);
  return {weightDays,foodDays,available:weightDays+foodDays>0,canonical,signature:fingerprint(canonical)};
}
function windowInput(book:Book,date:string,days:7|14){
  const dates=Array.from({length:days},(_,i)=>previousDate(date,days-i-1));
  const evidence=dates.map(key=>actualActivity(book.days[key]));
  const recordedDays=evidence.filter(x=>x.count>0).length,
    exerciseDays=evidence.filter(x=>x.completed.length>0).length,
    stepDays=evidence.filter(x=>x.steps!==null).length;
  // A trend must have meaningful observations, not merely a passage of time.
  // Seven step observations can support a step-only trend; movement-group
  // observations additionally require multiple recorded exercise days.
  const sufficient=recordedDays>=7&&(exerciseDays>=3||stepDays>=7);
  const goal=stepGoal(book),measured=evidence.flatMap(x=>x.steps===null?[]:[x.steps]);
  const goalAttainedDays=goal===null?null:measured.filter(n=>n>=goal).length;
  const stepAverage=measured.length?Math.round(measured.reduce((sum,n)=>sum+n,0)/measured.length):null;
  const canonical=JSON.stringify([book.goal,dates.map(key=>[key,activityProjection(book.days[key])])]);
  return {days,from:dates[0],to:date,recordedDays,exerciseDays,stepDays,sufficient,goal,goalAttainedDays,stepAverage,canonical,signature:fingerprint(canonical)};
}
export function activitySummaryInput(book:Book,date:string){
  const canonical=JSON.stringify([book.goal,activityProjection(book.days[date])]);
  const contextAllowed=book.activitySummarySettings?.enabled&&book.activitySummarySettings.includeContext===true;
  // An old report may continue to be marked stale after the person disables
  // contextual analysis; no new use is permitted without the setting.
  const reviewUsedContext=book.days[date]?.activitySummary?.contextUsed===true;
  const context=contextAllowed||reviewUsedContext?{7:contextInput(book,date,7),14:contextInput(book,date,14)}:null;
  return {...actualActivity(book.days[date]),goal:stepGoal(book),canonical,signature:fingerprint(canonical),context,
    windows:{7:windowInput(book,date,7),14:windowInput(book,date,14)}};
}
type Input=ReturnType<typeof activitySummaryInput>;
export function activitySummaryStale(report:ActivitySummary,input:Input){
  return report.sourceSignature!==input.signature||
    (report.windowDays!==0&&report.trendSignature!==input.windows[report.windowDays].signature)||
    (report.contextUsed===true&&report.contextSignature!==input.context?.[report.windowDays||7]?.signature);
}
export function sameActivitySource(snapshot:Input,input:Input,windowDays:ActivityWindow,contextUsed=false){
  return snapshot.canonical===input.canonical&&
    (windowDays===0||snapshot.windows[windowDays].canonical===input.windows[windowDays].canonical)&&
    (!contextUsed||!!snapshot.context&&!!input.context&&snapshot.context[windowDays||7].canonical===input.context[windowDays||7].canonical);
}
export function makeActivitySummary(draft:ActivityDraft,settings:ActivitySummarySettings,input:Input,now=new Date()):ActivitySummary {
  const window=draft.windowDays===7||draft.windowDays===14?input.windows[draft.windowDays]:null;
  if(![0,7,14].includes(draft.windowDays)||window&&!window.sufficient)
    throw new Error("Недостаточно записанных дат для выбранного периода.");
  const context=draft.contextUsed===true?input.context?.[draft.windowDays||7]:null;
  if(draft.contextUsed===true&&(!settings.includeContext||!context?.available))
    throw new Error("Для использования веса и питания нужно отдельное разрешение и фактические записи.");
  if(draft.exerciseSuggestions!==undefined&&(!settings.visualSuggestions||!isCoachSuggestionIds(draft.exerciseSuggestions)))
    throw new Error("Выберите до трёх известных вариантов упражнений с разрешением на карточки.");
  const value:ActivitySummary={
    assessment:draft.assessment.trim(),advice:draft.advice.trim(),trend:window?draft.trend.trim():"",
    windowDays:draft.windowDays,status:input.incomplete?"limited":draft.status,
    generatedAt:now.toISOString(),sourceSignature:input.signature,...(draft.exerciseSuggestions?{exerciseSuggestions:[...draft.exerciseSuggestions]}:{}),...(window?{trendSignature:window.signature}:{}),
    ...(context?{contextUsed:true as const,contextSignature:context.signature}:{}),
  };
  if(!settings.enabled||!input.count||!isActivitySummary(value))
    throw new Error("Заполните оценку записанной активности; для анализа периода нужны наблюдение и посильный совет.");
  return value;
}
