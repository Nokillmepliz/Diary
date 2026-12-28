const {test,expect}=require("@playwright/test");
const {buildSync}=require("esbuild");
const Module=require("node:module");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const bundled=buildSync({stdin:{contents:'export * from "./summaryModel"; export * from "./backup"; export * from "./syncModel";',resolveDir:root},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const m=new Module(path.join(root,"summary-model-test.cjs"),module);
m.filename=path.join(root,"summary-model-test.cjs");m.paths=module.paths;m._compile(bundled,m.filename);
const {formatBackup,readBackup,restorePlan,summaryInput,makeDailySummary,emptyJournal,change,receive,materialize,readBatch}=m.exports;
const date="2026-12-20";
const book=()=>({start:date,initial:"130",target:"100",kcal:"2000",goal:"7000",names:[],plannedReps:{},days:{[date]:{food:[{id:"a",name:"Творог",g:100,v:[120,17,5,2],meal:"breakfast"}],note:"Отдельно",weight:"129",steps:"3000",names:[],reps:{}}}});
const settings={enabled:true,tone:"soft"};
const draft={good:"Записан творог",observations:"Остальное неизвестно",advice:"Уточнить порции",status:"limited"};

test("старые резервные копии остаются корректными, новые итоги и предпочтения сохраняются по датам",()=>{
 const old=book(), round=readBackup(formatBackup(old));expect(round).toEqual(old);expect(round.summarySettings).toBeUndefined();
 const report=makeDailySummary(draft,settings,summaryInput(old,date),new Date("2026-12-21T00:00:00Z"));
 const next={...old,summarySettings:settings,days:{[date]:{...old.days[date],dailySummary:report}}};
 expect(readBackup(formatBackup(next))).toEqual(next);
 expect(restorePlan(old,next).dates).toEqual([date]); // No silent overwrite on merge.
 expect(()=>readBackup(JSON.stringify({...next,summarySettings:{enabled:true,tone:"abuse"}}))).toThrow();
 expect(()=>readBackup(JSON.stringify({...next,days:{[date]:{...next.days[date],dailySummary:{...report,generatedAt:"invalid"}}}}))).toThrow();
 const noAdvice=makeDailySummary({...draft,observations:"",advice:""},settings,summaryInput(old,date));
 expect(noAdvice.advice).toBe("Дополнительных рекомендаций нет.");
 expect(noAdvice.good).toBe(draft.good);expect(noAdvice.observations).toBe("");
 expect(()=>makeDailySummary({...draft,good:"",observations:"",advice:""},settings,summaryInput(old,date))).toThrow();
 expect(()=>makeDailySummary(draft,settings,summaryInput(old,"2026-12-21"))).toThrow();
});
test("новые ключи журнала отдельны от прежних данных, синхронизация и конфликт не стирают еду или заметки",()=>{
 const old=book(), base=change(emptyJournal(),old,"pc");
 expect(base.ops.some(o=>/summarySettings|dailySummary/.test(o.key))).toBe(false);
 const enabled=change(base,{...old,summarySettings:settings},"pc");
 const report=makeDailySummary(draft,settings,summaryInput(old,date));
 const next={...enabled.book,days:{[date]:{...enabled.book.days[date],dailySummary:report}}};
 const pc=change(enabled,next,"pc");
 expect(pc.ops.slice(enabled.ops.length).map(o=>JSON.parse(o.key))).toEqual([["d",date,"dailySummary"]]);
 const other=change(enabled,{...enabled.book,days:{[date]:{...enabled.book.days[date],note:"Комментарий",dailySummary:{...report,good:"Другой итог"}}}},"phone");
 const combined=receive(pc,[{id:"other",batch:readBatch({format:1,id:"test",ops:other.ops.slice(enabled.ops.length)})}]);
 const result=materialize(combined.ops);
 expect(result.conflicts.map(c=>JSON.parse(c.key))).toEqual([["d",date,"dailySummary"]]);
 expect(result.book.days[date].note).toBe("Комментарий");expect(result.book.days[date].food).toEqual(old.days[date].food);
 expect(result.conflicts[0].options.map(x=>x.value.good).sort()).toEqual(["Другой итог","Записан творог"].sort());
 expect(()=>readBatch({format:1,id:"bad",ops:[{...pc.ops.at(-1),key:'["d","2026-12-20","unknown"]'}]})).toThrow();
});
test("неполное КБЖУ не считается нулевым; смена порции или группы меняет подпись, порядок не меняет",()=>{
 const b=book(),before=summaryInput(b,date);
 b.days[date].food.push({id:"b",name:"Неизвестно",g:100,v:[]});
 const partial=summaryInput(b,date);
 expect(partial.incomplete).toBe(1);expect(partial.count).toBe(2);expect(partial.signature).not.toBe(before.signature);
 expect(makeDailySummary({...draft,status:"ready"},settings,partial).status).toBe("limited");
 b.days[date].food.reverse();expect(summaryInput(b,date).signature).toBe(partial.signature);
 b.days[date].food[0].meal="lunch";expect(summaryInput(b,date).signature).not.toBe(partial.signature);
});
