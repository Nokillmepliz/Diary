import React, { useEffect, useRef, useState } from "react";
import { Cloud, X } from "lucide-react";
import type { Book } from "./backup";
import driveConfig from "./drive-config.json";
import { clientSetting, hosted, loadGoogle, sameAccount, startGoogle, validClient } from "./googleDrive";
import { conflictTitle, type Op } from "./syncModel";
import type { Connection, DiarySync as Controller } from "./useDiarySync";

function configured() {
  try {
    return localStorage.getItem(clientSetting) ||
      driveConfig.clientId || "";
  } catch { return ""; }
}

type Props = { sync: Controller; book: Book | null; close: () => void; local: () => Book | null; auto: boolean; setAuto: (value: boolean) => void };
const countDays = (b: Book | null) => b && Object.keys(b.days).length || 0;

export function DiarySync({ sync, book, close, local, auto, setAuto }: Props) {
  const panel = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const [client,setClient] = useState(()=>sync.account?.client || configured());
  const [ready,setReady] = useState(false);
  const [pending,setPending] = useState(false);
  const [preview,setPreview] = useState<Connection | null>(null);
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
  const localCandidate=!sync.account ? book : null;
  const title=preview?.drive.account.email || "выбранный Google-аккаунт";

  function action(work:()=>void) {
    try { setError(""); work(); }
    catch (e) { setError(e instanceof Error ? e.message : "Не удалось выполнить действие."); }
  }

  function enable(includeLocal: boolean, connection = preview) {
    if (!connection) return;
    // Публичный идентификатор клиента, не секрет. Токен живёт только в памяти.
    localStorage.setItem(clientSetting,connection.drive.account.client);
    sync.activate(connection,includeLocal ? localCandidate : null);
    setPreview(null);
  }

  function connect() {
    if (pending || sync.busy) return;
    setError("");
    if (!ready) {
      void loadGoogle().then(()=>{ if(mounted.current) setReady(true); },
        (e)=>{ if(mounted.current) setError(e.message); });
      return;
    }
    setPending(true);
    // Вызов popup остаётся непосредственно в обработчике клика.
    void startGoogle(client,sync.account?.email).then(drive=>sync.prepare(drive)).then(connection=>{
      if (!mounted.current) return;
      if (sync.account && sameAccount(sync.account,connection.drive.account)) enable(false,connection);
      else setPreview(connection);
    }).catch((e)=>{ if(mounted.current) setError(e instanceof Error ? e.message : "Не удалось подключить Диск."); })
      .finally(()=>{ if(mounted.current) setPending(false); });
  }

  return <dialog ref={panel} className="backup-dialog" aria-labelledby="sync-title"
    onCancel={(event)=>{event.preventDefault();close();}}>
    <form className="backup-form" onSubmit={(event)=>event.preventDefault()}>
      <h2 id="sync-title"><Cloud /> Синхронизация
        <button type="button" aria-label="Закрыть синхронизацию" onClick={close}><X /></button>
      </h2>
      {!hosted ? <p>Google Диск подключается на сайте, а не в локальном HTML-файле. Перенесите историю на сайт через «Резервная копия».</p> : (
        <>
          {!sync.account && <p>Дневник работает без входа. Для общих записей на своих устройствах подключите один Google-аккаунт.</p>}
          {sync.account && <>
            <p>{sync.account.email || "Google Диск подключён"} · <span role="status">{sync.status}</span></p>
            {sync.pending > 0 && <p>Изменений в очереди: {sync.pending}</p>}
            <label>
              <input type="checkbox" checked={auto} onChange={(e)=>action(()=>setAuto(e.target.checked))} />
              Синхронизировать автоматически
            </label>
            {auto && <p>Изменения отправляются при открытом дневнике и действующем доступе Google.</p>}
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
              <button type="button" disabled={!validClient(client)||pending||sync.busy} onClick={connect}>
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
            {localCandidate && <p>Дней в локальном дневнике: {countDays(localCandidate)}. Подтвердите загрузку или оставьте локальную историю отдельно. При объединении отличающиеся варианты не удаляются.</p>}
            {sync.account && <p>Записи и очередь прежнего аккаунта останутся отдельно на устройстве.</p>}
            <div className="backup-actions">
              {localCandidate && <button className="primary" type="button"
                onClick={()=>action(()=>enable(true))}>{preview.cloud.book ? "Объединить и подключить" : "Загрузить локальный дневник"}</button>}
              <button type="button" onClick={()=>action(()=>enable(false))}>
                {localCandidate ? "Подключить без загрузки локальных записей" : "Использовать этот аккаунт"}
              </button>
              <button type="button" onClick={()=>setPreview(null)}>Отмена подключения</button>
            </div>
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
