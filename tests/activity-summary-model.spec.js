const {test,expect}=require("@playwright/test");
const {buildSync}=require("esbuild");
const Module=require("node:module");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const bundled=buildSync({stdin:{contents:'export * from "./activitySummaryModel"; export * from "./summaryModel"; export * from "./backup"; export * from "./syncModel";',resolveDir:root},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const m=new Module(path.join(root,"activity-model-test.cjs"),module);
m.filename=path.join(root,"activity-model-test.cjs");m.paths=module.paths;m._compile(bundled,m.filename);
const {activitySummaryInput,activitySummaryStale,sameActivitySource,makeActivitySummary,makeDailySummary,summaryInput,formatBackup,readBackup,restorePlan,emptyJournal,change,receive,materialize,readBatch}=m.exports;
const date="2026-12-20", day=()=>({food:[{id:"a",name:"Творог",g:100,v:[120,17,5,2],meal:"breakfast"}],note:"Отдельно",weight:"129",steps:"0",names:["Приседания","Отжимания"],reps:{"Приседания":"5","Отжимания":"10"},completed:["Приседания"]});
const book=()=>({start:"2026-12-14",initial:"130",target:"100",kcal:"2000",goal:"7000",names:["Приседания","Отжимания"],plannedReps:{"Приседания":"5","Отжимания":"10"},days:{[date]:day()}});
const settings={enabled:true},draft={assessment:"Записаны шаги и отмечено упражнение.",advice:"При желании попробовать лёгкий вариант.",trend:"",windowDays:0,status:"ready"};

test("активность: реальные шаги, явные отметки, пустые поля не равны нулю, план не считается выполнением",()=>{
 const b=book(),input=activitySummaryInput(b,date);
 expect(input.steps).toBe(0);expect(input.completed).toEqual([{name:"Приседания",reps:5}]);expect(input.count).toBe(2);expect(input.incomplete).toBe(false);
 const report=makeActivitySummary(draft,settings,input);
 b.days[date].food=[];b.days[date].note="новая заметка";b.days[date].weight="120";expect(activitySummaryStale(report,activitySummaryInput(b,date))).toBe(false);
 b.days[date].reps["Приседания"]="6";expect(activitySummaryStale(report,activitySummaryInput(b,date))).toBe(true);
 b.days[date].completed=[];b.days[date].steps="";const noEvidence=activitySummaryInput(b,date);expect(noEvidence.count).toBe(0);expect(noEvidence.steps).toBeNull();
 expect(()=>makeActivitySummary(draft,settings,noEvidence)).toThrow();
 b.days[date].steps="0";const limited=activitySummaryInput(b,date);expect(limited.count).toBe(1);expect(makeActivitySummary(draft,settings,limited).status).toBe("limited");
 b.days[date].completed=["Приседания"];b.days[date].reps["Приседания"]="";expect(activitySummaryInput(b,date).completed[0].reps).toBeNull();
 expect(makeActivitySummary(draft,settings,activitySummaryInput(b,date)).status).toBe("limited");
});

test("активность: окна 7–14 календарных дат, недостаточная история запрещает тренд, прошлые правки делают тренд устаревшим",()=>{
 const b=book();
 for(let n=15;n<=19;n++)b.days["2026-12-"+n]=day();
 const insufficient=activitySummaryInput(b,date);
 expect(insufficient.windows[7].recordedDays).toBe(6);expect(insufficient.windows[7].sufficient).toBe(false);
 const trend={...draft,windowDays:7,trend:"Отмеченные упражнения повторялись несколько дней."};
 expect(()=>makeActivitySummary(trend,settings,insufficient)).toThrow();
 b.days["2026-12-14"]=day();
 const input=activitySummaryInput(b,date);expect(input.windows[7].sufficient).toBe(true);
 expect(input.windows[7]).toMatchObject({from:"2026-12-14",to:date,recordedDays:7,stepDays:7,exerciseDays:7});
 expect(input.windows[14].sufficient).toBe(true);
 const report=makeActivitySummary(trend,settings,input);expect(report.windowDays).toBe(7);expect(report.trendSignature).toBe(input.windows[7].signature);
 expect(()=>makeActivitySummary({...trend,advice:""},settings,input)).toThrow();
 const daily=makeActivitySummary(draft,settings,input);
 b.days["2026-12-14"].steps="1500";const changed=activitySummaryInput(b,date);
 expect(activitySummaryStale(report,changed)).toBe(true);expect(activitySummaryStale(daily,changed)).toBe(false);
 expect(sameActivitySource(input,changed,7)).toBe(false);expect(sameActivitySource(input,changed,0)).toBe(true);
});

test("активность: резервная копия старой и новой книги, питание и его итог неизменны, конфликт отдельного ключа",()=>{
 const old=book(),nutritionSettings={enabled:true,tone:"soft"};
 old.summarySettings=nutritionSettings;
 old.days[date].dailySummary=makeDailySummary({good:"Еда",observations:"По записям",advice:"Уточнить порцию",status:"limited"},nutritionSettings,summaryInput(old,date));
 expect(readBackup(formatBackup(old))).toEqual(old);expect(old.activitySummarySettings).toBeUndefined();
 const report=makeActivitySummary(draft,settings,activitySummaryInput(old,date),new Date("2026-12-21T00:00:00Z"));
 const next={...old,activitySummarySettings:settings,days:{[date]:{...old.days[date],activitySummary:report}}};
 expect(readBackup(formatBackup(next))).toEqual(next);expect(restorePlan(old,next).dates).toEqual([date]);
 expect(()=>readBackup(JSON.stringify({...next,activitySummarySettings:{enabled:true,tone:"direct"}}))).toThrow();
 expect(()=>readBackup(JSON.stringify({...next,days:{[date]:{...next.days[date],activitySummary:{...report,windowDays:7}}}}))).toThrow();
 const base=change(emptyJournal(),old,"pc"),enabled=change(base,{...old,activitySummarySettings:settings},"pc");
 expect(base.ops.some(o=>/activitySummary/.test(o.key))).toBe(false);
 const pc=change(enabled,next,"pc");expect(pc.ops.slice(enabled.ops.length).map(o=>JSON.parse(o.key))).toEqual([["d",date,"activitySummary"]]);
 const other=change(enabled,{...enabled.book,days:{[date]:{...enabled.book.days[date],note:"Новая заметка",activitySummary:{...report,assessment:"Другой итог"}}}},"phone");
 const combined=receive(pc,[{id:"other",batch:readBatch({format:1,id:"test",ops:other.ops.slice(enabled.ops.length)})}]);
 const result=materialize(combined.ops);
 expect(result.conflicts.map(c=>JSON.parse(c.key))).toEqual([["d",date,"activitySummary"]]);
 expect(result.book.days[date].note).toBe("Новая заметка");expect(result.book.days[date].food).toEqual(old.days[date].food);
 expect(result.book.days[date].dailySummary).toEqual(old.days[date].dailySummary);
 expect(result.book.days[date].steps).toBe("0");
});

test("активность: цель, достижение и среднее только по записанным замерам; отсутствие записи не ноль",()=>{
 const b=book(),steps=["0","1000","7000","8000","","3000","7000"];
 for(let n=14;n<=20;n++)b.days["2026-12-"+n]={...day(),steps:steps[n-14]};
 const input=activitySummaryInput(b,date),w=input.windows[7];
 expect(w.goal).toBe(7000);expect(w.stepDays).toBe(6);expect(w.goalAttainedDays).toBe(3);
 expect(w.stepAverage).toBe(4333);expect(w.recordedDays).toBe(7);
 b.goal="";const noGoal=activitySummaryInput(b,date);expect(noGoal.goal).toBeNull();expect(noGoal.windows[7].goalAttainedDays).toBeNull();
});

test("активность: вес и питание только по отдельному разрешению и при использовании; контекст не требуется для отчёта",()=>{
 const b=book(),noConsent=activitySummaryInput(b,date);
 expect(noConsent.context).toBeNull();
 expect(()=>makeActivitySummary({...draft,contextUsed:true},settings,noConsent)).toThrow();
 b.activitySummarySettings={enabled:true,includeContext:true};
 b.days["2026-12-19"]={...day(),weight:"130"};
 const input=activitySummaryInput(b,date);
 expect(input.context[7]).toMatchObject({available:true,foodDays:2,weightDays:2});
 const plain=makeActivitySummary(draft,b.activitySummarySettings,input);
 expect(plain.contextSignature).toBeUndefined();expect(plain.contextUsed).toBeUndefined();
 const withContext=makeActivitySummary({...draft,contextUsed:true},b.activitySummarySettings,input);
 expect(withContext.contextSignature).toBe(input.context[7].signature);expect(withContext.contextUsed).toBe(true);
 b.days[date].activitySummary=withContext;b.days["2026-12-19"].weight="131";
 const changed=activitySummaryInput(b,date);
 expect(activitySummaryStale(withContext,changed)).toBe(true);expect(activitySummaryStale(plain,changed)).toBe(false);
 expect(sameActivitySource(input,changed,0,true)).toBe(false);expect(sameActivitySource(input,changed,0)).toBe(true);
 b.activitySummarySettings={enabled:true};
 expect(()=>makeActivitySummary({...draft,contextUsed:true},b.activitySummarySettings,changed)).toThrow();
 expect(makeActivitySummary(draft,b.activitySummarySettings,changed).contextUsed).toBeUndefined();
 expect(readBackup(formatBackup(b))).toEqual(b);
});

test("карточки упражнений: известные уникальные ID, разрешение, backup и отдельная операция",()=>{
 const b=book(),input=activitySummaryInput(b,date),visual={enabled:true,visualSuggestions:true};
 for(const ids of [[],["fake"],["chair-rise","chair-rise"],["chair-rise","wall-pushup","calf-rise","band-row"],["https://example.com"],{id:"chair-rise"}])
   expect(()=>makeActivitySummary({...draft,exerciseSuggestions:ids},visual,input)).toThrow();
 expect(()=>makeActivitySummary({...draft,exerciseSuggestions:["chair-rise"]},settings,input)).toThrow();
 const report=makeActivitySummary({...draft,exerciseSuggestions:["chair-rise","light-curl"]},visual,input);
 expect(report.exerciseSuggestions).toEqual(["chair-rise","light-curl"]);
 expect(makeActivitySummary(draft,visual,input).exerciseSuggestions).toBeUndefined();
 b.activitySummarySettings=visual;
 const next={...b,days:{[date]:{...b.days[date],activitySummary:report}}};
 expect(readBackup(formatBackup(next))).toEqual(next);
 const base=change(emptyJournal(),b,"pc"),changed=change(base,next,"pc");
 expect(changed.ops.slice(base.ops.length).map(op=>JSON.parse(op.key))).toEqual([["d",date,"activitySummary"]]);
 expect(()=>readBackup(JSON.stringify({...next,days:{[date]:{...next.days[date],activitySummary:{...report,exerciseSuggestions:["https://example.com"]}}}}))).toThrow();
});
