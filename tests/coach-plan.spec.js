const {test,expect}=require("@playwright/test");
const {buildSync}=require("esbuild");
const Module=require("node:module"),path=require("node:path");
const root=path.resolve(__dirname,"..");
const bundled=buildSync({stdin:{contents:'export * from "./coachPlan";',resolveDir:root},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const m=new Module(path.join(root,"coach-plan-test.cjs"),module);
m.filename=path.join(root,"coach-plan-test.cjs");m.paths=module.paths;m._compile(bundled,m.filename);
const {addCoachToPlan,coachAlreadyPlanned}=m.exports;
const past="2026-12-28",today="2026-12-29";
const book=()=>({start:past,initial:"110",target:"90",kcal:"2000",goal:"7000",names:["Приседания"],plannedReps:{Приседания:"10"},days:{[past]:{food:[],note:"не трогать",steps:"3000",weight:"110",names:["Приседания"],reps:{Приседания:"10"},completed:["Приседания"],activitySummary:{exerciseSuggestions:["calf-rise","seated-chest"]}}}});
test("добавление из итога создаёт только план следующего открытого дня без отметки или повтора",()=>{
 const before=book(),next=addCoachToPlan(before,"calf-rise",past,today);
 expect(next.days[past]).toEqual(before.days[past]);expect(next.days[today].names).toEqual(["Приседания","Подъём на носки"]);
 expect(next.days[today].food).toEqual([]);expect(next.days[today].note).toBe("");expect(next.days[today].completed).toEqual([]);
 expect(next.days[today].reps).toEqual({Приседания:"10"});expect(coachAlreadyPlanned(next,"calf-rise",today)).toBe(true);
 expect(addCoachToPlan(next,"calf-rise",past,today)).toBe(next);
 expect(()=>addCoachToPlan(before,"wall-pushup",past,today)).toThrow();
 expect(()=>addCoachToPlan(before,"calf-rise",today,today)).toThrow();
});
test("существующий текущий день сохраняет всё, включая упражнения и отметки",()=>{
 const b=book();b.days[today]={food:[{name:"Тест",g:1}],note:"Текст",steps:"4321",weight:"99",names:["План","Подъем на носки"],reps:{План:"3"},completed:["План"]};
 expect(addCoachToPlan(b,"calf-rise",past,today)).toBe(b);
 const next=addCoachToPlan(b,"seated-chest",past,today);
 expect(next.days[today]).toEqual({...b.days[today],names:[...b.days[today].names,"Мягкое раскрытие грудной клетки"]});
 expect(next.days[past]).toEqual(b.days[past]);expect(next.plannedReps).toEqual(b.plannedReps);
});
