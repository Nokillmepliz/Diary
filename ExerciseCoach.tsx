import React,{useState} from "react";
import {coachById,coachLibrary} from "./coachLibrary";
import {CoachDiagram} from "./CoachDiagram";

type PlanActions={isPlanned:(id:string)=>boolean;onAdd:(id:string)=>string|undefined};
function ExerciseCard({id,plan}:{id:string;plan?:PlanActions}){
 const item=coachById(id);
 const [show,setShow]=useState(false);
 const [planError,setPlanError]=useState("");
 if(!item)return null;
 return <details className="coach-card" onToggle={e=>{if(!e.currentTarget.open)setShow(false)}}>
  <summary>{item.title}<small>{item.equipment}</small></summary>
  <CoachDiagram id={id}/>
  <ol>{item.steps.map(step=><li key={step}>{step}</li>)}</ol>
  {plan&&<><button className="coach-add-plan" type="button" disabled={plan.isPlanned(id)}
   onClick={()=>setPlanError(plan.onAdd(id)||"")}>{plan.isPlanned(id)?"✓ Уже в плане на сегодня":"Добавить в план на сегодня"}</button>
   {planError&&<small role="alert">{planError}</small>}</>}
  <a href={item.source} target="_blank" rel="noopener noreferrer">Источник техники: {item.publisher}</a>
  {item.video&&<div className="coach-video">
   <button type="button" onClick={()=>setShow(!show)}>{show?"Скрыть видео":"Показать видео · на английском"}</button>
   {show&&<><small>{item.video.publisher}. Видео загружается с YouTube; доступность зависит от региона.</small>
    <iframe title={item.title+" — "+item.video.publisher} src={"https://www.youtube-nocookie.com/embed/"+item.video.id+"?autoplay=0&rel=0"} allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="lazy" />
    <a href={"https://www.youtube.com/watch?v="+item.video.id} target="_blank" rel="noopener noreferrer">Открыть на YouTube</a></>}
  </div>}
 </details>;
}
export function ExerciseCoach({ids,plan}:{ids:string[];plan?:PlanActions}){
 return <section className="exercise-coach" aria-label="Варианты упражнений">
  <h4>Варианты упражнений</h4><small>Выберите удобный вариант. Это не обязательный план, упражнения не добавляются автоматически.</small>
  {ids.map(id=><ExerciseCard key={id} id={id} plan={plan}/>)}
  <small>Двигайтесь в комфортном диапазоне и не задерживайте дыхание. При боли, головокружении или необычной одышке остановитесь. Если сомневаетесь, обсудите нагрузку с врачом.</small>
 </section>;
}
export function CoachSuggestionEditor({ids,onChange}:{ids:string[];onChange:(ids:string[])=>void}){
 return <details className="coach-card coach-editor"><summary>Предложить варианты упражнений (необязательно)</summary>
  <small>Выберите до трёх подходящих вариантов из проверенного списка. Если инвентарь неизвестен, отдайте предпочтение простым вариантам без спортивного инвентаря.</small>
  {coachLibrary.map(item=><label key={item.id} className="summary-toggle"><input type="checkbox" checked={ids.includes(item.id)} disabled={ids.length>=3&&!ids.includes(item.id)}
   onChange={e=>onChange(e.currentTarget.checked?[...ids,item.id]:ids.filter(id=>id!==item.id))}/>{item.title}<small>{item.equipment}</small></label>)}
 </details>;
}
