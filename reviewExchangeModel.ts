import type {Book} from "./backup";
import {summaryInput,isDailySummary,makeDailySummary,type DailySummary} from "./summaryModel";
import {activitySummaryInput,activitySummaryStale,isActivitySummary,makeActivitySummary,type ActivitySummary} from "./activitySummaryModel";

export const reviewExchangeMaxBytes=256*1024;
export const reviewExchangeKind="quiet-day-review-exchange-v1";
export type ManagedReviews=Record<string,string>;
type Kind="nutrition"|"activity";
type Signature = {source:string;trend?:string;context?:string;window?:0|7|14};
type Item={id:string;date:string;kind:Kind;signature:Signature;prior:string|null;data:unknown};
export type ReviewRequest={schema:1;kind:"quiet-day-review-request";account:string;items:Item[];prepared?:Item[];receipts?:{date:string;kind:Kind;fingerprint:string}[]};
export type ReviewProbe={schema:1;kind:"quiet-day-review-probe";account:string;nonce:string};
export function isReviewProbeResponse(value:unknown,account:string,nonce:string){
  return plain(value)&&Object.keys(value).length===4&&keys(value,["schema","kind","account","nonce"])&&value.schema===1&&value.kind==="quiet-day-review-probe-response"&&value.account===account&&value.nonce===nonce&&validId(nonce);
}
export type ReviewResponse={schema:1;kind:"quiet-day-review-response";account:string;items:{id:string;date:string;kind:Kind;report:DailySummary|ActivitySummary}[]};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k));
const validDate=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[a-zA-Z0-9:_-]{1,200}$/.test(v);
function fingerprint(v:unknown){const s=JSON.stringify(v);let h=0xcbf29ce484222325n;for(let i=0;i<s.length;i++){h^=BigInt(s.charCodeAt(i));h=BigInt.asUintN(64,h*0x100000001b3n)}return h.toString(16).padStart(16,"0")}
const key=(date:string,kind:Kind)=>date+":"+kind;
export function reportFingerprint(report:DailySummary|ActivitySummary){return fingerprint(report)}
const itemId=(date:string,kind:Kind,signature:Signature,prior:string|null,settings:unknown)=>date+":"+kind+":"+fingerprint([signature,prior,settings]);
const readableWeight=(x:unknown)=>typeof x==="string"&&/^\d+(?:[.,]\d+)?$/.test(x)?Number(x.replace(",",".")):null;
const bounded=(n:number)=>Math.round(n*10)/10;
const foodFacts=(book:Book,date:string)=>(book.days[date]?.food??[]).map(x=>({name:x.name,grams:x.g,nutrition:x.v??[],meal:x.meal??"",estimated:!!x.estimated}));
function contextFacts(book:Book,date:string,days:7|14){
  return Array.from({length:days},(_,n)=>new Date(Date.parse(date)-(days-n-1)*86400000).toISOString().slice(0,10)).map(d=>{
    const row=book.days[d];const food=row?.food??[];
    return {date:d,weight:readableWeight(row?.weight),energy:food.length?bounded(food.reduce((s,x)=>s+((x.v?.[0]??0)*x.g/100),0)):null};
  });
}
function candidate(book:Book,date:string,kind:Kind,managed:ManagedReviews):Item|null{
  if(!validDate(date)||!Object.hasOwn(book.days,date))return null;
  const day=book.days[date],stored=kind==="nutrition"?day.dailySummary:day.activitySummary;
  const prior=stored?reportFingerprint(stored):null;
  // Never replace a manually authored/external report; only our previously applied report
  // is eligible for a review of changed inputs, and only in the same explicitly enabled exchange.
  if(stored&&managed[key(date,kind)]!==prior)return null;
  if(kind==="nutrition"){
    const settings=book.summarySettings,input=summaryInput(book,date);
    if(!settings?.enabled||!input.count||stored&&"tone" in stored&&stored.sourceSignature===input.signature)return null;
    const signature:Signature={source:input.signature};
    return {id:itemId(date,kind,signature,prior,settings.tone),date,kind,signature,prior,data:{tone:settings.tone,goalKcal:book.kcal,portions:foodFacts(book,date),incomplete:input.incomplete}};
  }
  const settings=book.activitySummarySettings,input=activitySummaryInput(book,date);
  if(!settings?.enabled||!input.count||stored&&"windowDays" in stored&&!activitySummaryStale(stored,input))return null;
  const window= input.windows[7].sufficient?7:0;
  const context=!!settings.includeContext&&!!input.context?.[7]?.available;
  const signature:Signature={source:input.signature,window,...(window?{trend:input.windows[window].signature}:{}),...(context?{context:input.context![7].signature}:{})};
  const data={steps:input.steps,completed:input.completed,goal:input.goal,incomplete:input.incomplete,window,
    ...(window?{trend:{recordedDays:input.windows[window].recordedDays,exerciseDays:input.windows[window].exerciseDays,stepDays:input.windows[window].stepDays,stepAverage:input.windows[window].stepAverage,goalAttainedDays:input.windows[window].goalAttainedDays}}:{}),
    ...(context?{context:contextFacts(book,date,7)}:{}),visualSuggestions:settings.visualSuggestions===true};
  return {id:itemId(date,kind,signature,prior,[window,context,settings.visualSuggestions===true]),date,kind,signature,prior,data};
}
export function makeReviewRequest(book:Book,today:string,account:string,managed:ManagedReviews={}):ReviewRequest{
  if(!validDate(today)||!validId(account))throw new Error("Неверная дата или аккаунт обмена.");
  const items:Item[]=[];
  const receipts:NonNullable<ReviewRequest["receipts"]>=[];
  for(const date of Object.keys(book.days).filter(x=>validDate(x)&&x<today).sort().reverse()){
    for(const kind of ["nutrition","activity"] as const){
      const report=kind==="nutrition"?book.days[date].dailySummary:book.days[date].activitySummary;
      if(report&&managed[key(date,kind)]===reportFingerprint(report)&& receipts.length<28)receipts.push({date,kind,fingerprint:reportFingerprint(report)});
    }
  }
  // A future request contains exactly the same minimal facts and ID as the
  // eventual closed-day request. It is never applied before the date closes.
  const prepared=(["nutrition","activity"] as const).map(kind=>candidate(book,today,kind,managed)).filter((item):item is Item=>item!==null);
  const request:ReviewRequest={schema:1,kind:"quiet-day-review-request",account,items,...(receipts.length?{receipts}:{}),...(prepared.length?{prepared}:{})};
  for(const date of Object.keys(book.days).filter(x=>validDate(x)&&x<today).sort()){
    for(const kind of ["nutrition","activity"] as const){
      const item=candidate(book,date,kind,managed);if(item)items.push(item);
      if(items.length>=28)return request;
    }
  }
  return request;
}
export function validateReviewResponse(value:unknown,account:string):ReviewResponse{
  if(!plain(value)||!keys(value,["schema","kind","account","items"])||value.schema!==1||value.kind!=="quiet-day-review-response"||value.account!==account||!Array.isArray(value.items)||value.items.length>28)throw new Error("Файл итогов имеет неверный формат или относится к другому аккаунту.");
  const seen=new Set<string>();
  for(const row of value.items){
    if(!plain(row)||!keys(row,["id","date","kind","report"])||!validId(row.id)||!validDate(row.date)||(row.kind!=="nutrition"&&row.kind!=="activity")||seen.has(key(row.date,row.kind))||!(row.kind==="nutrition"?isDailySummary(row.report):isActivitySummary(row.report)))throw new Error("В файле итогов обнаружена неверная или повторная запись.");
    seen.add(key(row.date,row.kind));
  }
  return value as unknown as ReviewResponse;
}
export function applyReviewResponse(book:Book,today:string,account:string,value:unknown,managed:ManagedReviews={}){
  const response=validateReviewResponse(value,account);
  // Only current opt-in, current exact source signatures, current account, and a
  // regenerated request ID can authorize a write. No fields besides summaries are touched.
  const next={...book,days:{...book.days}};const nextManaged={...managed};const applied:string[]=[];const skipped:string[]=[];
  const request=makeReviewRequest(book,today,account,managed);const pending=new Map(request.items.map(x=>[x.id,x]));
  for(const row of response.items){
    const req=pending.get(row.id);
    if(!req||req.date!==row.date||req.kind!==row.kind){skipped.push(row.id);continue;}
    const r=row.report,day=next.days[row.date];
    if(r.sourceSignature!==req.signature.source){skipped.push(row.id);continue;}
    try{
      if(row.kind==="nutrition"&&isDailySummary(r)){
        const settings=book.summarySettings!,input=summaryInput(book,row.date);
        if(r.tone!==settings.tone)throw Error();
        const report=makeDailySummary(r,settings,input,new Date(r.generatedAt));
        next.days[row.date]={...day,dailySummary:report};nextManaged[key(row.date,row.kind)]=reportFingerprint(report);
      }else if(row.kind==="activity"&&isActivitySummary(r)){
        const settings=book.activitySummarySettings!,input=activitySummaryInput(book,row.date);
        if(r.windowDays!==req.signature.window||r.trendSignature!==req.signature.trend||r.contextSignature!==req.signature.context||activitySummaryStale(r,input))throw Error();
        const report=makeActivitySummary(r,settings,input,new Date(r.generatedAt));
        next.days[row.date]={...day,activitySummary:report};nextManaged[key(row.date,row.kind)]=reportFingerprint(report);
      }else throw Error();
      applied.push(row.id);
    }catch{skipped.push(row.id)}
  }
  return {book:applied.length?next:book,managed:nextManaged,applied,skipped};
}
