import React, { useRef, useState } from "react";
import { Check, ClipboardList, Feather } from "lucide-react";
import { defaultSummarySettings, summaryTextLimit, summaryTones, hasSummaryAdvice, type DailySummary as Report,
  type SummaryDraft, type SummarySettings, type summaryInput } from "./summaryModel";

export function SummaryPreferences({ value }: { value?: SummarySettings }) {
  const initial=useRef(value ?? defaultSummarySettings).current;
  const [enabled,setEnabled]=useState(initial.enabled);
  const [tone,setTone]=useState(initial.tone);
  return <fieldset className="daily-summary-preferences">
    <legend>Итоги дня</legend>
    <input type="hidden" name="summaryInitialEnabled" value={initial.enabled?"on":"off"} />
    <input type="hidden" name="summaryInitialTone" value={initial.tone} />
    <label className="summary-toggle"><input type="checkbox" name="summaryEnabled" checked={enabled}
      onChange={e=>setEnabled(e.currentTarget.checked)} /> Разрешить ежедневный разбор питания</label>
    {enabled && !initial.enabled && <label className="summary-toggle">
      <input type="checkbox" name="summaryDevicesUpdated" required /> Дневник обновлён на всех моих устройствах
    </label>}
    <label className="line">Тон советов
      <select name="summaryTone" disabled={!enabled} value={tone} onChange={e=>setTone(e.currentTarget.value as SummarySettings["tone"])}>
        {summaryTones.map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <small>{summaryTones.find(([id])=>id===tone)?.[2]}</small>
    <details className="summary-tone-examples">
      <summary>Примеры четырёх тонов на одном вымышленном дне</summary>
      <small>Пример, не ваши записи: в дневнике два записанных приёма пищи, овощей немного. Неизвестно, что ещё человек ел.</small>
      <dl>
        <dt>Мягкий</dt><dd>Хорошо, что ты записал еду. Овощей в записях немного; завтра можно понемногу добавить любимый овощ к одной порции.</dd>
        <dt>Сбалансированный</dt><dd>Два приёма пищи подробно записаны. Овощей по записям немного. Попробуй добавить одну порцию овощей к привычной еде.</dd>
        <dt>Прямой</dt><dd>Записи есть, овощей в них мало. Завтра добавь овощ к одному из привычных приёмов пищи.</dd>
        <dt>Без прикрас</dt><dd>Записи на месте, а овощи будто взяли выходной. Завтра пригласи хотя бы один привычный овощ к столу.</dd>
      </dl>
    </details>
    <p>Итоги доступны после прошедшего дня. Включайте только после обновления дневника на всех устройствах.
      Для разбора нужен подключённый Google Диск. Сайт не отправляет записи сторонним ИИ-сервисам; старые итоги сохраняются при отключении.</p>
  </fieldset>;
}

type Input = ReturnType<typeof summaryInput>;
type Props = { date:string; past:boolean; settings:SummarySettings; report?:Report; input:Input; reviewMode:boolean;canWrite:boolean;
  syncMessage:string; locallyPending:boolean; onSave:(draft:SummaryDraft, expected:Report|undefined, snapshot:Input)=>string|undefined };
export function DailySummary({ date,past,settings,report,input,reviewMode,canWrite,syncMessage,locallyPending,onSave }: Props) {
  const [editor,setEditor]=useState<{ snapshot:Input; expected?:Report; draft:SummaryDraft }|null>(null);
  const [error,setError]=useState("");
  if (!settings.enabled && !report) return null;
  const stale=!!report && report.sourceSignature!==input.signature;
  const status=report ? stale?"stale":report.status : !input.count?"empty":"pending";
  const label=report ? stale?"Записи изменились":report.status==="limited"?"Ограниченный итог":"Готово" :
    !past?"Сегодня ещё не закончилось":!input.count?"Нет записей о питании":"Итог пока не готов";
  const tone=summaryTones.find(([id])=>id===(report?.tone ?? settings.tone))?.[1];
  function openEditor() {
    setError("");
    setEditor({snapshot:input,expected:report,
      draft:{good:"",observations:"",advice:"",status:"limited"}});
  }
  function change(field:keyof SummaryDraft,value:string) {
    setEditor(prev=>prev ? {...prev,draft:{...prev.draft,[field]:value}} : prev);
  }
  const editingStale=!!editor && (editor.snapshot.canonical!==input.canonical || JSON.stringify(editor.expected)!==JSON.stringify(report));
  return <section className="daily-summary" aria-labelledby={reviewMode?"daily-summary-title-"+date:undefined} aria-label={reviewMode?undefined:"Итоги дня"} data-summary-status={status}>
    {reviewMode&&<h3 id={"daily-summary-title-"+date}><ClipboardList aria-hidden="true" /> Итоги дня</h3>}
    {reviewMode&&<div className="daily-summary-meta"><b>{label}</b><small>Тон: {tone}</small></div>}
    {reviewMode&&!settings.enabled && <p>Ежедневный разбор отключён. Сохранённый итог остаётся доступен.</p>}
    {report ? <>
      {reviewMode&&<small>Сохранён {new Date(report.generatedAt).toLocaleString("ru")}</small>}
      {reviewMode && locallyPending && <p role="status">Изменения ещё не подтверждены на Диске.</p>}
      {stale && <p role="status">Этот итог относится к предыдущим записям. После изменения питания его нужно проверить заново.</p>}
      {report.good && <div><h4>Что хорошо</h4><p>{report.good}</p></div>}
      {report.observations && <div><h4>На что обратить внимание</h4><p>{report.observations}</p></div>}
      {(reviewMode||hasSummaryAdvice(report.advice))&&<div><h4>Один совет</h4><p>{report.advice}</p></div>}
      {reviewMode && report.status==="limited" && <small>Данных недостаточно для полноценного вывода обо всём дне.</small>}
    </> : <p>{!past ? "Итог появится не раньше следующего календарного дня." :
      !input.count ? "Нет данных для разбора. Это не означает, что приёмы пищи были пропущены." :
      reviewMode?"Пока нет сохранённого разбора. Он не создаётся автоматически в браузере.":"Итог питания пока не готов."}</p>}
    {reviewMode && settings.enabled && past && input.count>0 && <>
      <p className="summary-basis">Только по записанным порциям ({input.count}). Отсутствие записи не означает пропущенный приём пищи.
        {input.incomplete>0 && " У части порций нет полных данных КБЖУ; возможен только ограниченный итог."}
        {input.approximate>0 && " Есть приблизительные значения."}</p>
      {reviewMode && !canWrite && <small>{syncMessage}</small>}
      {reviewMode && !editor && (!report || stale) && <button type="button" disabled={!canWrite} onClick={openEditor}>
        <Feather aria-hidden="true" /> {report ? "Обновить итог" : "Записать итог"}</button>}
      {reviewMode && editor && <form className="summary-editor" aria-label="Запись итога дня" onSubmit={e=> {
        e.preventDefault();
        if (!canWrite || editingStale) {setError("Записи или подключение изменились. Откройте итог заново.");return;}
        const message=onSave(editor.draft,editor.expected,editor.snapshot);
        if (message) setError(message);
        else {setEditor(null);setError("");}
      }}>
        <small>Дата: {date}. Это сохранение текста, а не запрос к ИИ. Существующие порции, вес и заметка не изменятся.</small>
        <label>Что хорошо<textarea rows={2} autoComplete="off" maxLength={summaryTextLimit}
          value={editor.draft.good} onChange={e=>change("good",e.currentTarget.value)} /></label>
        <label>На что обратить внимание<textarea rows={2} autoComplete="off" maxLength={summaryTextLimit}
          value={editor.draft.observations} onChange={e=>change("observations",e.currentTarget.value)} /></label>
        <label>Один совет<textarea rows={2} autoComplete="off" maxLength={summaryTextLimit}
          value={editor.draft.advice} onChange={e=>change("advice",e.currentTarget.value)} /></label>
        <label>Полнота данных<select aria-label="Полнота данных" value={editor.draft.status}
          disabled={input.incomplete>0} onChange={e=>change("status",e.currentTarget.value)}>
          <option value="ready">Разбор записанного питания</option><option value="limited">Ограниченный итог</option>
        </select></label>
        {editingStale && <p role="alert">Записи изменились во время редактирования. Откройте итог заново.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="backup-actions">
          <button type="button" onClick={()=>{setEditor(null);setError("");}}>Отмена</button>
          <button type="submit" className="primary" disabled={!canWrite||editingStale||
            ![editor.draft.good,editor.draft.observations].some(v=>v.trim())}><Check /> Сохранить итог</button>
        </div>
      </form>}
    </>}
  </section>;
}
