import React,{useRef,useState} from "react";
import {Activity,Check,Feather} from "lucide-react";
import {ExerciseCoach,CoachSuggestionEditor} from "./ExerciseCoach";
import {activitySummaryStale,activityTextLimit,defaultActivitySummarySettings,sameActivitySource,
  type ActivityDraft,type ActivitySummary as Report,type ActivitySummarySettings,type ActivityWindow,type activitySummaryInput} from "./activitySummaryModel";

export function ActivitySummaryPreferences({value}: {value?:ActivitySummarySettings}){
  const initial=useRef(value??defaultActivitySummarySettings).current;
  const [enabled,setEnabled]=useState(initial.enabled);
  const [includeContext,setIncludeContext]=useState(initial.includeContext===true);
  const [visual,setVisual]=useState(initial.visualSuggestions===true);
  return <fieldset className="daily-summary-preferences activity-summary-preferences">
    <legend>Итоги активности</legend>
    <input type="hidden" name="activitySummaryInitialEnabled" value={initial.enabled?"on":"off"} />
    <input type="hidden" name="activitySummaryInitialContext" value={initial.includeContext?"on":"off"} />
    <input type="hidden" name="activityCoachInitial" value={initial.visualSuggestions?"on":"off"} />
    <label className="summary-toggle"><input type="checkbox" name="activitySummaryEnabled" checked={enabled}
      onChange={e=>setEnabled(e.currentTarget.checked)} /> Разрешить ежедневный разбор активности</label>
    {enabled&&!initial.enabled&&<label className="summary-toggle">
      <input type="checkbox" name="activitySummaryDevicesUpdated" required /> Все устройства обновлены до версии с итогами активности
    </label>}
    {enabled&&<label className="summary-toggle"><input type="checkbox" name="activitySummaryContext" checked={includeContext}
      onChange={e=>setIncludeContext(e.currentTarget.checked)} /> Учитывать записанный вес и питание, если это уместно</label>}
    {enabled&&<label className="summary-toggle"><input type="checkbox" name="activityCoachEnabled" checked={visual} onChange={e=>setVisual(e.currentTarget.checked)} /> Показывать карточки вариантов упражнений</label>}
    {enabled&&visual&&!initial.visualSuggestions&&<label className="summary-toggle"><input type="checkbox" name="activityCoachDevicesUpdated" required /> Все устройства обновлены до версии с карточками упражнений</label>}
    <small>Всегда спокойный, поддерживающий тон. Разбор записанных шагов и отмеченных упражнений; через 7–14 дней при достаточности данных — текстовое наблюдение и посильная альтернатива.</small>
    <p>Перед включением обновите дневник на всех устройствах. Нужен подключённый Google Диск.
      План упражнений не меняется автоматически; сохранённые итоги остаются после отключения.</p>
  </fieldset>;
}

type Input=ReturnType<typeof activitySummaryInput>;
type Props={date:string;past:boolean;settings:ActivitySummarySettings;report?:Report;input:Input;reviewMode:boolean;canWrite:boolean;
  syncMessage:string;locallyPending:boolean;isCoachPlanned?:(id:string)=>boolean;onAddCoach?:(id:string)=>string|undefined;onSave:(draft:ActivityDraft,expected:Report|undefined,snapshot:Input)=>string|undefined};
const windowLabel=(w:Input["windows"][7])=>w.days+" дней: "+w.recordedDays+" дат с записями, "+w.stepDays+" с шагами, "+w.exerciseDays+" с отмеченными упражнениями";
export function ActivitySummary({date,past,settings,report,input,reviewMode,canWrite,syncMessage,locallyPending,isCoachPlanned,onAddCoach,onSave}:Props){
  const [editor,setEditor]=useState<{snapshot:Input;expected?:Report;draft:ActivityDraft}|null>(null);
  const [error,setError]=useState("");
  if(!settings.enabled&&!report)return null;
  const stale=!!report&&activitySummaryStale(report,input);
  const status=report?stale?"stale":report.status:!input.count?"empty":"pending";
  const label=report?stale?"Записи изменились":report.status==="limited"?"Ограниченный итог":"Готово":
    !past?"Сегодня ещё не закончилось":!input.count?"Нет записанной активности":"Итог пока не готов";
  const hasContent=!!report&&(!!report.advice.trim()||!!report.trend.trim()||!!report.exerciseSuggestions?.length);
  // Empty ready reports are retained for service mode, without an empty card in the ordinary diary.
  if(!reviewMode&&report&&!stale&&report.status==="ready"&&!hasContent)return null;
  const editingStale=!!editor&&(!sameActivitySource(editor.snapshot,input,editor.draft.windowDays,editor.draft.contextUsed===true)||JSON.stringify(editor.expected)!==JSON.stringify(report));
  function openEditor(){
    setError("");setEditor({snapshot:input,expected:report,draft:{assessment:"",advice:"",trend:"",windowDays:0,status:"limited"}});
  }
  function change(field:keyof ActivityDraft,value:string|ActivityWindow|boolean|string[]|undefined){
    setEditor(prev=>prev?{...prev,draft:{...prev.draft,[field]:value}}:prev);
  }
  const trendWindow=editor?.draft.windowDays?input.windows[editor.draft.windowDays]:null;
  const contextWindow=editor&&settings.includeContext?input.context?.[editor.draft.windowDays||7]:null;
  const contextInvalid=editor?.draft.contextUsed===true&&!contextWindow?.available;
  const metricsWindow=trendWindow??input.windows[7];
  return <section className="activity-summary" aria-labelledby={"activity-summary-title-"+date} data-activity-summary-status={status}>
    <h3 id={"activity-summary-title-"+date}><Activity aria-hidden="true" /> Итоги активности</h3>
    {reviewMode&&<div className="daily-summary-meta"><b>{label}</b><small>Спокойный тон</small></div>}
    {reviewMode&&!settings.enabled&&<p>Ежедневный разбор отключён. Сохранённый итог остаётся доступен.</p>}
    {report?<>
      {reviewMode&&<small>Сохранён {new Date(report.generatedAt).toLocaleString("ru")}</small>}
      {reviewMode&&locallyPending&&<p role="status">Изменения ещё не подтверждены на Диске.</p>}
      {stale&&<p role="status">Шаги, упражнения или записи периода изменились. Старый итог сохранён, его нужно проверить заново.</p>}
      {reviewMode&&<div><h4>Оценка активности</h4><p>{report.assessment}</p></div>}
      {report.windowDays>0&&<div><h4>Наблюдения за {report.windowDays} дней</h4><p>{report.trend}</p></div>}
      {reviewMode&&report.contextUsed&&<small>Учтён уместный контекст из записей веса и питания.</small>}
      {report.advice&&<div><h4>Посильный совет</h4><p>{report.advice}</p></div>}
      {!!report.exerciseSuggestions?.length&&<ExerciseCoach ids={report.exerciseSuggestions} plan={past&&!stale&&isCoachPlanned&&onAddCoach?{isPlanned:isCoachPlanned,onAdd:onAddCoach}:undefined}/>}
      {reviewMode&&report.status==="limited"&&<small>Данных недостаточно для полноценного вывода обо всей активности дня.</small>}
      {!reviewMode&&report.status==="limited"&&!hasContent&&!stale&&<p>Пока недостаточно записей для совета.</p>}
    </>:<p>{!past?"Итог появится не раньше следующего календарного дня.":
      !input.count?"Нет записанных шагов и отметок выполнения. Это не означает, что упражнений или движения не было.":
      reviewMode?"Пока нет сохранённого разбора. Он не создаётся автоматически в браузере.":"Итог активности пока не готов."}</p>}
    {reviewMode&&settings.enabled&&past&&input.count>0&&<>
      <p className="summary-basis">Шаги: {input.steps===null?"нет записи":input.steps}; отмечено упражнений: {input.completed.length}.
        {input.goal!==null&&" Цель: "+input.goal+" шагов."}
        Неотмеченные упражнения не считаются пропущенными. {input.incomplete&&"Доступен только ограниченный итог по записанным данным."}</p>
      {reviewMode&&!canWrite&&<small>{syncMessage}</small>}
      {reviewMode&&!editor&&(!report||stale)&&<button type="button" disabled={!canWrite} onClick={openEditor}>
        <Feather aria-hidden="true" /> {report?"Обновить итог активности":"Записать итог активности"}</button>}
      {reviewMode&&editor&&<form className="summary-editor" aria-label="Запись итога активности" onSubmit={e=>{
        e.preventDefault();
        if(!canWrite||editingStale){setError("Записи или подключение изменились. Откройте итог заново.");return}
        const message=onSave(editor.draft,editor.expected,editor.snapshot);
        if(message)setError(message);else{setEditor(null);setError("")}
      }}>
        <small>Дата: {date}. Это сохранение текста. Шаги, отметки, упражнения и их план не изменятся.</small>
        <label>Оценка активности<textarea required rows={2} autoComplete="off" maxLength={activityTextLimit}
          value={editor.draft.assessment} onChange={e=>change("assessment",e.currentTarget.value)} /></label>
        <label>Период наблюдения<select aria-label="Период наблюдения" value={editor.draft.windowDays}
          onChange={e=>change("windowDays",Number(e.currentTarget.value) as ActivityWindow)}>
          <option value={0}>Только выбранный день</option>
          {[7,14].map(days=>{const w=input.windows[days as 7|14];return <option key={days} value={days} disabled={!w.sufficient}>{windowLabel(w)}{!w.sufficient?" — недостаточно данных":""}</option>})}
        </select></label>
        <small>За {metricsWindow.days} дней записано замеров шагов: {metricsWindow.stepDays}.
          {metricsWindow.stepAverage!==null&&" Среднее по замерам: "+metricsWindow.stepAverage+"."}
          {metricsWindow.goal!==null?" Цель: "+metricsWindow.goal+(metricsWindow.stepDays?"; достижение цели: "+metricsWindow.goalAttainedDays+" из "+metricsWindow.stepDays+" записанных дней.":"; нет замеров для сравнения."):" Цель шагов не указана."}</small>
        {!!settings.includeContext&&contextWindow?.available&&<label className="summary-toggle">
          <input type="checkbox" checked={editor.draft.contextUsed===true}
            onChange={e=>change("contextUsed",e.currentTarget.checked)} /> В тексте учтён уместный контекст веса и питания
          <small>За последние {editor.draft.windowDays||7} дат: {contextWindow.weightDays} записей веса, {contextWindow.foodDays} дат с записанным питанием.</small>
        </label>}
        {contextInvalid&&<p role="alert">Контекст больше недоступен. Откройте итог заново.</p>}
        {trendWindow&&<>
          <small>{windowLabel(trendWindow)}. Даты: {trendWindow.from} — {trendWindow.to}. Анализируйте только то, что записано.
            {trendWindow.exerciseDays<3&&" Для групп движений недостаточно отметок: наблюдение может касаться только записанных шагов."}</small>
          <label>Наблюдения за период<textarea required rows={3} autoComplete="off" maxLength={activityTextLimit}
            value={editor.draft.trend} onChange={e=>change("trend",e.currentTarget.value)} /></label>
        </>}
        <label>Посильный совет<textarea rows={2} autoComplete="off" required={!!trendWindow} maxLength={activityTextLimit}
          value={editor.draft.advice} onChange={e=>change("advice",e.currentTarget.value)} /></label>
        {settings.visualSuggestions&&<CoachSuggestionEditor ids={editor.draft.exerciseSuggestions??[]} onChange={ids=>change("exerciseSuggestions",ids.length?ids:undefined)}/>}
        <label>Полнота активности<select aria-label="Полнота активности" value={editor.draft.status}
          disabled={input.incomplete} onChange={e=>change("status",e.currentTarget.value)}>
          <option value="ready">Разбор записанной активности</option><option value="limited">Ограниченный итог</option>
        </select></label>
        {editingStale&&<p role="alert">Записи изменились во время редактирования. Откройте итог заново.</p>}
        {error&&<p role="alert">{error}</p>}
        <div className="backup-actions">
          <button type="button" onClick={()=>{setEditor(null);setError("")}}>Отмена</button>
          <button type="submit" className="primary" disabled={!canWrite||editingStale||contextInvalid||!editor.draft.assessment.trim()||
            !!trendWindow&&(!trendWindow.sufficient||!editor.draft.trend.trim()||!editor.draft.advice.trim())}><Check /> Сохранить итог активности</button>
        </div>
      </form>}
    </>}
  </section>;
}
