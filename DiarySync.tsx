import React, { useEffect, useRef, useState } from "react";
import { Cloud, X } from "lucide-react";
import type { Book } from "./backup";
import { clientSetting, configuredClient, hosted, loadGoogle, sameAccount, startGoogle, validClient } from "./googleDrive";
import { conflictTitle, type Op } from "./syncModel";
import { isDailySummary, isSummarySettings, summaryTones } from "./summaryModel";
import { isActivitySummary, isActivitySummarySettings } from "./activitySummaryModel";
import type { Connection, DiarySync as Controller } from "./useDiarySync";

type Props = { sync: Controller; book: Book | null; close: (connected: boolean) => void; local: () => Book | null; auto: boolean; setAuto: (value: boolean) => void };
const countDays = (b: Book | null) => b && Object.keys(b.days).length || 0;

export function DiarySync({ sync, book, close, local, auto, setAuto }: Props) {
  const panel = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const connectedHere = useRef(false);
  const closePanel = () => close(connectedHere.current);
  const [client,setClient] = useState(()=>sync.account?.client || configuredClient());
  const [ready,setReady] = useState(false);
  const [pending,setPending] = useState(false);
  const [closeAfterReconnect,setCloseAfterReconnect] = useState(false);
  const [preview,setPreview] = useState<Connection | null>(null);
  const [askMerge,setAskMerge] = useState(false);
  const [error,setError] = useState("");
  useEffect(()=>{
    mounted.current=true;
    panel.current?.showModal();
    return ()=>{ mounted.current=false; };
  },[]);
  useEffect(()=>{
    if (!hosted || !validClient(client)) return;
    let active=true;
    void loadGoogle().then(()=>{ if (active) setReady(true); },
      (e)=>{ if (active) setError(e.message); });
    return ()=>{ active=false; };
  },[client]);
  // Only a successful explicit reconnect can dismiss the dialog. Keep
  // warnings visible and never dismiss during unresolved or manual uploads.
  useEffect(()=>{
    if (!closeAfterReconnect || pending) return;
    if (error || sync.error || sync.conflicts.length || !sync.authorized || (!auto && sync.pending > 0)) {
      setCloseAfterReconnect(false);
      return;
    }
    if (sync.badge === "synced" && !sync.busy) {
      setCloseAfterReconnect(false);
      closePanel();
    }
  },[closeAfterReconnect,pending,error,sync.error,sync.conflicts.length,sync.authorized,sync.pending,sync.badge,sync.busy,auto]);
  const localCandidate=!sync.account ? book : null;
  const title=preview?.drive.account.email || "выбранный Google-аккаунт";

  function action(work:()=>void) {
    try { setError(""); work(); }
    catch (e) { setError(e instanceof Error ? e.message : "Не удалось выполнить действие."); }
  }

  function enable(includeLocal: boolean, connection = preview) {
    if (!connection) return;
    if (includeLocal && connection.knownHere) return;
    // Публичный идентификатор клиента, не секрет. Токен не записывается в localStorage.
    localStorage.setItem(clientSetting,connection.drive.account.client);
    sync.activate(connection,includeLocal ? localCandidate : null);
    connectedHere.current=true;
    setPreview(null);
    setAskMerge(false);
  }

  function connect(explicitReview=false) {
    if (pending || sync.busy) return;
    setError("");
    if (!ready) {
      void loadGoogle().then(()=>{ if(mounted.current) setReady(true); },
        (e)=>{ if(mounted.current) setError(e.message); });
      return;
    }
    setPending(true);
    // Вызов popup остаётся непосредственно в обработчике клика.
    const reconnect = !!sync.account && !sync.authorized && client === sync.account.client;
    const review = explicitReview || reconnect && sync.reviewEnabled;
    if(explicitReview&&(!sync.account||client!==sync.account.client)){setPending(false);setError("Сначала подключите текущий аккаунт дневника.");return;}
    void startGoogle(client,reconnect||explicitReview ? sync.account?.email : undefined,!(reconnect||explicitReview),review).then(drive=>{
      if ((reconnect||explicitReview) && !sameAccount(sync.account,drive.account))
        throw new Error("Выбран другой аккаунт. Повторите вход с сохранённым аккаунтом дневника.");
      if(explicitReview&&!drive.reviewAllowed)throw new Error("Google не выдал разрешение на обмен итогами; обычное подключение не изменено.");
      return sync.prepare(drive);
    }).then(connection=>{
      if (!mounted.current) return;
      if (sync.account && sameAccount(sync.account,connection.drive.account)) {
        enable(false,connection);
        if(explicitReview)sync.enableReviewExchange();
        else if (reconnect) setCloseAfterReconnect(true);
      }
      else { setAskMerge(false); setPreview(connection); }
    }).catch((e)=>{ if(mounted.current) setError(e instanceof Error ? e.message : "Не удалось подключить Диск."); })
      .finally(()=>{ if(mounted.current) setPending(false); });
  }

  return <dialog ref={panel} className="backup-dialog" aria-labelledby="sync-title"
    onCancel={(event)=>{event.preventDefault();closePanel();}}>
    <form className="backup-form" onSubmit={(event)=>event.preventDefault()}>
      <h2 id="sync-title"><Cloud /> Синхронизация
        <button type="button" aria-label="Закрыть синхронизацию" onClick={closePanel}><X /></button>
      </h2>
      {!hosted ? <p>Google Диск подключается на сайте, а не в локальном HTML-файле. Перенесите историю на сайт через «Резервная копия».</p> : (
        <>
          {!sync.account && <p>Google Диск не подключён в этом браузере. Если дневник уже есть на Диске, войдите в тот же аккаунт, чтобы открыть его без повторной загрузки.</p>}
          {sync.account && <>
            <p><strong className="sync-summary">{sync.authorized ? "Google Диск подключён" : "Аккаунт Google сохранён"}</strong>{sync.account.email && " · " + sync.account.email}</p>
            <p role="status">{sync.status}</p>
            {sync.syncedAt !== undefined && <p>Последняя синхронизация: {new Date(sync.syncedAt).toLocaleString("ru")}</p>}
            {!sync.authorized && <p>Копия сохранена. Повторный вход обновит доступ и подтянет изменения, не загружая локальный дневник заново.</p>}
            {sync.pending > 0 && <p>Изменений в очереди: {sync.pending}</p>}
            <label>
              <input type="checkbox" checked={auto} onChange={(e)=>action(()=>setAuto(e.target.checked))} />
              Синхронизировать автоматически
            </label>
            {auto && <p>Изменения отправляются при открытом дневнике и действующем доступе Google.</p>}
            <section className="backup-preview" aria-label="Обмен итогами с помощником">
              <h3>Обмен итогами с помощником</h3>
              <p>По отдельному разрешению создаются закрытые файлы на вашем Диске. Передаются только сведения для включённого разбора: продукты и порции за нужную дату (в том числе текущую для подготовки итога после полуночи), шаги и выполненные упражнения, вес и суммарная калорийность только при разрешённом контексте. Сначала отправляется пустой тестовый запрос и проверяется ответ. До успешной проверки сведения дневника не передаются. Заметки, весь дневник и пароли не передаются. Готовые итоги принимаются только при совпадении записей и аккаунта.</p>
              {sync.reviewEnabled?<><p role="status">{!sync.reviewAllowed?"Нужно снова разрешить Google доступ к файлам обмена.":sync.reviewStatus||"Обмен включён."}</p>
                <div className="backup-actions"><button type="button" disabled={pending||sync.busy||!sync.authorized||!sync.reviewAllowed} onClick={()=>void sync.exchangeReviews()}>Обменяться итогами сейчас</button>
                {!sync.reviewAllowed&&<button type="button" disabled={pending||sync.busy} onClick={()=>connect(true)}>Подключить обмен снова</button>}
                <button type="button" disabled={pending||sync.busy} onClick={()=>action(sync.disableReviewExchange)}>Отключить обмен</button></div>
                <p>При открытом дневнике и активной автоматической синхронизации данные для завтрашних итогов обновляются после записи изменений. После полуночи помощник сможет подготовить итоги даже при закрытом дневнике. При входе готовые итоги загружаются автоматически. Google может потребовать повторного входа после окончания сеанса. При отключении обмен прекращается, ожидающий запрос очищается при наличии доступа. Файлы остаются на вашем Диске.</p>
              </>:<>{sync.reviewStatus.startsWith("Обмен остановлен")&&<p role="status">{sync.reviewStatus}</p>}<button type="button" disabled={pending||sync.busy||!validClient(client)||!ready} onClick={()=>connect(true)}>Подключить обмен итогами</button></>}
            </section>
          </>}
          {!preview && <>
            <details open={!validClient(client) || undefined}>
              <summary>Настройка Google Диска</summary>
              <label className="backup-file">Идентификатор веб-клиента Google
                <input type="text" value={client} autoComplete="off" spellCheck={false}
                  onChange={e=>{setClient(e.target.value.trim());setError("");}} />
              </label>
              <p>Нужен публичный OAuth Client ID с разрешённым адресом этого сайта. Пароли и секреты сюда не вводите.</p>
            </details>
            <div className="backup-actions">
              <button type="button" disabled={!validClient(client)||pending||sync.busy} onClick={()=>connect(false)}>
                {pending ? "Подключаем…" : sync.account ? sync.authorized ? "Сменить аккаунт" : "Подключить Google снова" : "Подключить Google Диск"}
              </button>
              {sync.account && <>
                <button type="button" disabled={!sync.authorized||sync.busy||pending}
                  onClick={()=>void sync.sync()}>Синхронизировать сейчас</button>
                <button type="button" disabled={sync.busy||pending}
                  onClick={()=>action(()=>sync.detach(local()))}>Вернуться к локальному дневнику</button>
              </>}
            </div>
          </>}
          {preview && <section className="backup-preview" aria-label="Предпросмотр подключения">
            <h3>Подключить: {title}</h3>
            <p>Дней на Диске и в копии аккаунта на этом устройстве: {countDays(preview.cloud.book)}</p>
            {preview.knownHere && <p>Этот аккаунт уже использовался в этом браузере. Откроем сохранённый дневник и изменения с Диска. Повторно загружать локальные записи не нужно.</p>}
            {localCandidate && !preview.knownHere && <p>Дней в локальном дневнике этого браузера: {countDays(localCandidate)}. Локальная копия останется доступна отдельно.</p>}
            {sync.account && <p>Записи и очередь прежнего аккаунта останутся отдельно на устройстве.</p>}
            <div className="backup-actions">
              {!preview.cloud.book && localCandidate && !preview.knownHere &&
                <button className="primary" type="button" onClick={()=>action(()=>enable(true))}>Загрузить локальный дневник</button>}
              <button className={preview.cloud.book || !localCandidate ? "primary" : undefined}
                type="button" onClick={()=>action(()=>enable(false))}>
                {preview.knownHere ? "Продолжить с Диска" :
                  localCandidate ? "Подключить без загрузки локальных записей" : "Использовать этот аккаунт"}
              </button>
              {preview.cloud.book && localCandidate && !preview.knownHere && !askMerge &&
                <button type="button" onClick={()=>setAskMerge(true)}>Добавить записи этого браузера…</button>}
              <button type="button" onClick={()=>{setPreview(null);setAskMerge(false);}}>Отмена подключения</button>
            </div>
            {askMerge && localCandidate && preview.cloud.book && !preview.knownHere &&
              <div className="backup-preview">
                <p>Объединяйте только независимые записи. Если эта история уже есть на Диске, одинаковые порции без общих ID могут задвоиться. Безопаснее оставить её отдельно.</p>
                <div className="backup-actions">
                  <button type="button" onClick={()=>action(()=>enable(true))}>Объединить и подключить</button>
                  <button type="button" onClick={()=>setAskMerge(false)}>Не объединять</button>
                </div>
              </div>}
          </section>}
          {sync.conflicts.length > 0 && <section className="backup-preview" aria-label="Конфликты синхронизации">
            <h3>Не выбран вариант: {sync.conflicts.length}</h3>
            <p>Остальные записи уже доступны. До выбора показываем один из двух вариантов; другой не удалён.</p>
            {sync.conflicts.map(c=><fieldset key={c.key} className="sync-conflict">
              <legend>{conflictTitle(c.key)}</legend>
              {c.options.map(o=><div key={o.id} className="sync-option">
                <span>{describe(o)} <small>Устройство {o.device.slice(0,8)} · {new Date(o.at).toLocaleString("ru")}</small></span>
                <button type="button" onClick={()=>action(()=>sync.resolve(c.key,o.id))}>Оставить этот вариант</button>
              </div>)}
            </fieldset>)}
          </section>}
        </>
      )}
      {(error || sync.error) && <p role="alert">{error || sync.error}</p>}
    </form>
  </dialog>;
}

function describe(o: Op) {
  const v=o.value;
  if (v===null) return "Удалить запись";
  if (isDailySummary(v)) return [v.status==="limited"?"Ограниченный итог":"Итог", new Date(v.generatedAt).toLocaleString("ru"), v.good, v.observations, v.advice].filter(Boolean).join(" · ");
  if (isActivitySummary(v)) return [v.status==="limited"?"Ограниченный итог активности":"Итог активности", new Date(v.generatedAt).toLocaleString("ru"), v.assessment, v.trend, v.advice].filter(Boolean).join(" · ");
  if (isActivitySummarySettings(v)) return (v.enabled?"Итоги активности включены":"Итоги активности отключены")+(v.includeContext?" · с контекстом веса и питания":" · без контекста веса и питания");
  if (isSummarySettings(v)) return (v.enabled?"Включены":"Отключены") + " · " + summaryTones.find(([tone])=>tone===v.tone)?.[1];
  if (typeof v==="string") return v || "Пусто";
  if (Array.isArray(v)) return v.join(", ");
  if (v && typeof v==="object") {
    const x=v as { name?:string; g?: number; meal?:string; v?:number[]; pieceWeight?:number };
    const meals: Record<string,string>={breakfast:"завтрак",lunch:"обед",dinner:"ужин"};
    if (x.name) return [x.name, x.g===undefined ? "" : x.g+" г", x.meal ? meals[x.meal] : "",
      x.v?.length ? "КБЖУ "+x.v.join(" / ") : "", x.pieceWeight ? x.pieceWeight+" г/шт" : ""].filter(Boolean).join(" · ");
  }
  return JSON.stringify(v) || "Пусто";
}
