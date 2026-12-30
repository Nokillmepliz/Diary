import { useEffect, useRef, useState } from "react";
import type { Book } from "./backup";
import { activeAccountKey, clientSetting, configuredClient, forgetDriveSession, restoreDriveSession, Drive, DriveError, journalKey, readActive, sameAccount, type Account } from "./googleDrive";
import { change, emptyJournal, materialize, receive, resolveConflict, type Journal } from "./syncModel";
import {makeReviewRequest,applyReviewResponse,isReviewProbeResponse,type ManagedReviews} from "./reviewExchangeModel";
import type {ReviewFiles} from "./reviewExchangeDrive";
type ReviewPrefs={enabled:boolean;files?:ReviewFiles;managed:ManagedReviews;probe?:string;verified?:true};
function reviewKey(who:Account){return journalKey(who)+":review-exchange";}
function reviewPrefs(who:Account|null):ReviewPrefs{
  if(!who)return {enabled:false,managed:{}};
  try{
    const v=JSON.parse(localStorage.getItem(reviewKey(who))||"null");
    if(!v||v.enabled!==true)return {enabled:false,managed:{}};
    const valid=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,200}$/.test(x);
    const files=v.files&&valid(v.files.folder)&&valid(v.files.request)&&valid(v.files.response)?{folder:v.files.folder,request:v.files.request,response:v.files.response}:undefined;
    const managed:ManagedReviews=Object.fromEntries(Object.entries(v.managed??{}).filter(([k,h])=>/^\d{4}-\d{2}-\d{2}:(nutrition|activity)$/.test(k)&&typeof h==="string"&&/^[0-9a-f]{16}$/.test(h)).slice(0,1000)) as ManagedReviews;
    return {enabled:true,files,managed,...(files&&valid(v.probe)?{probe:v.probe}:{}),...(files&&v.verified===true?{verified:true as const}:{})};
  }catch{return {enabled:false,managed:{}}}
}
function localToday(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")}

export function loadJournal(account: Account): Journal {
  const raw = localStorage.getItem(journalKey(account));
  if (!raw) return emptyJournal();
  const j = JSON.parse(raw) as Journal;
  if (!j || !Array.isArray(j.ops) || !Array.isArray(j.pending) || !Array.isArray(j.files))
    throw new Error("Повреждён локальный журнал синхронизации.");
  return j;
}

function active() {
  try { return readActive(localStorage); }
  catch { return null; }
}

let deviceId: string | undefined;
function device() {
  if (!deviceId) {
    const k = "quiet-day-device";
    deviceId = localStorage.getItem(k) || crypto.randomUUID();
    localStorage.setItem(k,deviceId);
  }
  return deviceId;
}

export type Connection = { drive: Drive; cloud: Journal; diskRaw: string | null; localAccount: Account | null; knownHere: boolean };

export function useDiarySync(onBook: (book: Book | null) => void, auto = false) {
  const [account,setAccount] = useState(active);
  const a = useRef(account);
  const auth = useRef<Drive | undefined>(undefined);
  const run = useRef(false);
  const [revision,tick] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [online,setOnline] = useState(navigator.onLine);
  const observed = useRef<string | null>(null);
  const initialized = useRef(false);
  const changedAt = useRef(0);
  const reviewRun=useRef(false);
  const [reviewStatus,setReviewStatus]=useState("");
  const reviewEnabled=reviewPrefs(account).enabled;

  function transact(who: Account, modify: (j: Journal) => Journal) {
    if (!sameAccount(a.current,who) || !sameAccount(active(),who)) throw new Error("Аккаунт изменился. Откройте настройки снова.");
    const k = journalKey(who), old = localStorage.getItem(k);
    if (observed.current !== old) throw new Error("Записи изменились в другой вкладке. Повторите после обновления.");
    const j = loadJournal(who), next = modify(j);
    if (next === j) return j;
    const raw = JSON.stringify(next);
    localStorage.setItem(k,raw);
    observed.current = raw;
    tick(v=>v+1);
    return next;
  }

  let journal: Journal | null = null;
  let storageError = "";
  try {
    if (account) {
      journal = loadJournal(account);
      if (!initialized.current) observed.current = localStorage.getItem(journalKey(account));
    }
  } catch {
    storageError = "Локальный журнал не читается. Не очищайте данные браузера.";
  }
  initialized.current = true;

  function updateBook(update: (current: Book | null) => Book) {
    const who = a.current;
    if (!who) throw new Error("Нет подключённого аккаунта.");
    try {
      let requested: Book | undefined;
      const next = transact(who, (j) => {
        requested = update(j.book);
        return change(j, requested, device());
      });
      changedAt.current = Date.now();
      setError("");
      if (!next.book && !requested) throw new Error("Нет дневника для сохранения.");
      return next.book ?? requested!;
    } catch (e) {
      setError(e instanceof Error && e.name !== "QuotaExceededError" ? e.message : "Нет места для сохранения на устройстве.");
      throw e;
    }
  }

  const save = (book: Book) => updateBook(() => book);

  // Review generation/saving is intentionally stricter than normal offline
  // diary editing. Recheck the live OAuth session and journal at commit time,
  // even if the previous render showed a valid connection.
  function updateSyncedBook(update: (current: Book | null) => Book) {
    const who=a.current, drive=auth.current;
    if (!who || !drive?.valid || !sameAccount(drive.account,who) || configuredClient()!==who.client || !navigator.onLine || run.current)
      throw new Error("Сначала подключите и синхронизируйте Google Диск.");
    return updateBook(current=>{
      const journal=loadJournal(who);
      if (!journal.syncedAt || journal.pending.length || materialize(journal.ops).conflicts.length)
        throw new Error("Сначала завершите синхронизацию и разрешите конфликты.");
      return update(current);
    });
  }

  function enableReviewExchange(){
    const who=a.current,drive=auth.current;
    if(!who||!drive?.reviewAllowed||!sameAccount(drive.account,who)||!sameAccount(active(),who))throw new Error("Сначала отдельно разрешите обмен итогами для текущего аккаунта.");
    const prev=reviewPrefs(who);
    localStorage.setItem(reviewKey(who),JSON.stringify({...prev,enabled:true}));
    setReviewStatus("Обмен разрешён. После синхронизации будут созданы закрытые файлы.");
    tick(v=>v+1);
  }
  function disableReviewExchange(){
    const who=a.current,drive=auth.current;if(!who||!sameAccount(active(),who))throw new Error("Аккаунт изменился.");
    const files=reviewPrefs(who).files;
    localStorage.removeItem(reviewKey(who));setReviewStatus("Обмен остановлен. Файлы на Диске не удалены.");tick(v=>v+1);
    // Revocation is immediate locally. If still authorized, remove queued personal inputs
    // from the request file; never delete the user's files or alter the diary journal.
    const off=()=>sameAccount(a.current,who)&&sameAccount(active(),who)&&auth.current===drive&&!!drive?.reviewAllowed&&!reviewPrefs(who).enabled;
    if(files&&drive&&off())void drive.reviewExchange().writeRequest(files,{schema:1,kind:"quiet-day-review-request",account:who.id,items:[]},off).then(()=>{
      if(off())setReviewStatus("Обмен остановлен, очередь запросов очищена. Файлы сохранены.");
    }).catch(()=>{if(off())setReviewStatus("Обмен остановлен. Не удалось очистить прежний запрос на Диске.");});
  }
  async function exchangeReviews(){
    const who=a.current,drive=auth.current;
    if(reviewRun.current||run.current||!who||!drive?.reviewAllowed||!navigator.onLine||!reviewPrefs(who).enabled)return;
    const current=()=>sameAccount(a.current,who)&&sameAccount(active(),who)&&auth.current===drive&&drive.reviewAllowed&&
      configuredClient()===who.client&&navigator.onLine&&reviewPrefs(who).enabled;
    const fresh=()=>{if(!current()||run.current)return null;const j=loadJournal(who);return !j.syncedAt||j.pending.length||materialize(j.ops).conflicts.length?null:j.book;};
    reviewRun.current=true;
    let applied=0;
    try{
      // The forward exchange must never use an unsynced or conflicting diary.
      // An explicit exchange button may finish ordinary sync as part of this one action.
      if(!fresh()){
        const journal=loadJournal(who);
        if(materialize(journal.ops).conflicts.length){
          setReviewStatus("Сначала разрешите конфликты синхронизации.");return;
        }
        setReviewStatus("Синхронизируем дневник перед обменом итогами…");
        await sync();
        if(!current())return;
        if(!fresh()){setReviewStatus("Дневник ещё не синхронизирован. Обмен продолжится после сохранения.");return;}
      }
      const exchange=drive.reviewExchange();let prefs=reviewPrefs(who);
      const files=prefs.files??await exchange.ensureFiles();
      if(!current())return;
      if(!prefs.files){prefs={...prefs,files};localStorage.setItem(reviewKey(who),JSON.stringify(prefs));}
      const response=await exchange.read(files,"response");
      if(!current())return;
      // Preserve the original separate opt-in and harmless handshake.
      if(!prefs.verified){
        const nonce=prefs.probe??crypto.randomUUID();
        if(!prefs.probe){prefs={...prefs,probe:nonce};localStorage.setItem(reviewKey(who),JSON.stringify(prefs));}
        if(!isReviewProbeResponse(response,who.id,nonce)){
          await exchange.writeRequest(files,{schema:1,kind:"quiet-day-review-probe",account:who.id,nonce},()=>current()&&!run.current);
          if(current())setReviewStatus("Проверка канала: отправлен пустой тестовый запрос. Записи пока не передаются.");
          return;
        }
        prefs={...prefs,verified:true};localStorage.setItem(reviewKey(who),JSON.stringify(prefs));
      }
      const resultResponse=isReviewProbeResponse(response,who.id,prefs.probe??"")?
        {schema:1,kind:"quiet-day-review-response",account:who.id,items:[]}:response;
      const b=fresh();if(!b)return;
      const preview=applyReviewResponse(b,localToday(),who.id,resultResponse,prefs.managed);
      if(preview.applied.length){
        let result=preview;
        const saved=updateSyncedBook(latest=>{
          if(!latest||!current())throw new Error("Обмен или аккаунт изменился.");
          result=applyReviewResponse(latest,localToday(),who.id,resultResponse,prefs.managed);
          return result.book;
        });
        if(!current())return;
        applied=result.applied.length;
        prefs={...prefs,managed:result.managed};
        localStorage.setItem(reviewKey(who),JSON.stringify(prefs));
        onBook(saved);
        setReviewStatus("Получены итоги: "+applied+". Синхронизируем дневник…");
        // Do not return here: save received summaries to the ordinary journal,
        // then publish receipts AND any new completed-day requests in this same pass.
        await sync();
        if(!current())return;
        if(!fresh()){
          setReviewStatus("Итоги сохранены на устройстве. Обмен продолжится после синхронизации.");return;
        }
      }
      const latest=fresh();if(!latest)return;
      const request=makeReviewRequest(latest,localToday(),who.id,reviewPrefs(who).managed);
      if(!current())return;
      await exchange.writeRequest(files,request,()=>{
        const currentBook=fresh();
        return !!currentBook&&JSON.stringify(makeReviewRequest(currentBook,localToday(),who.id,reviewPrefs(who).managed))===JSON.stringify(request);
      });
      if(current())setReviewStatus((applied?"Получены и синхронизированы итоги: "+applied+". ":"")+
        (request.items.length?"Ожидают разбора: "+request.items.length+". ":"Нет ожидающих итогов. ")+
        (request.prepared?.length?"Данные для завтрашних итогов обновлены.":""));
    }catch(e){if(current())setReviewStatus((applied?"Итоги сохранены. ":"")+(e instanceof Error?e.message:"Не удалось завершить обмен итогами."));}
    finally{reviewRun.current=false}
  }

  async function prepare(drive: Drive): Promise<Connection> {
    const who = drive.account;
    const k = journalKey(who);
    const localAccount = a.current;
    const diskRaw = localStorage.getItem(k);
    const cached = loadJournal(who);
    const merged = receive(cached,await drive.list(cached.files));
    const cloud = merged.pending.length ? merged : { ...merged, syncedAt: Date.now() };
    return { drive, cloud, diskRaw, localAccount, knownHere: !!cached.book || cached.ops.length > 0 };
  }

  function activate(connection: Connection, local: Book | null) {
    const { drive, cloud, diskRaw, localAccount } = connection;
    const who = drive.account, k = journalKey(who);
    if (run.current || !sameAccount(a.current,localAccount) || !sameAccount(active(),localAccount) ||
        localStorage.getItem(k) !== diskRaw)
      throw new Error("Дневник изменился. Подключите аккаунт снова.");
    if (!drive.valid) throw new DriveError(401);
    if (local && (localAccount || connection.knownHere))
      throw new Error("Для сохранённого аккаунта откройте копию с Диска без повторного импорта.");
    const next = local ? change(cloud,local,device(),true) : cloud;
    const raw = JSON.stringify(next);
    localStorage.setItem(k,raw);
    localStorage.setItem(activeAccountKey,JSON.stringify(who));
    observed.current = raw;
    a.current = who;
    auth.current = drive;
    forgetDriveSession();
    drive.rememberSession();
    setAccount(who);
    setError("");
    onBook(next.book);
    tick(v=>v+1);
    // On reconnect the verified account/ref is already set. Do not rely on
    // a timer or on the settings dialog being opened a second time.
    if(auto&&reviewPrefs(who).enabled&&drive.reviewAllowed)void exchangeReviews();
  }

  function detach(localBook: Book | null) {
    if (run.current) throw new Error("Дождитесь окончания синхронизации.");
    if (!sameAccount(active(),a.current)) throw new Error("Аккаунт изменился в другой вкладке.");
    localStorage.removeItem(activeAccountKey);
    observed.current = null;
    a.current = null;
    auth.current?.invalidate();
    auth.current = undefined;
    forgetDriveSession();
    setAccount(null);
    setError("");
    onBook(localBook);
    tick(v=>v+1);
  }

  function resolve(key: string,id: string) {
    if (!a.current) throw new Error("Нет подключённого аккаунта.");
    const next = transact(a.current,j=>resolveConflict(j,key,id,device()));
    changedAt.current = Date.now();
    onBook(next.book);
  }

  async function sync() {
    const who = a.current, drive = auth.current;
    if (!who || !drive || !sameAccount(drive.account,who) || run.current) return;
    if (!drive.valid||configuredClient()!==who.client) { drive.invalidate();auth.current=undefined;setError("Подключить Google снова.");tick(v=>v+1);return; }
    if (!navigator.onLine) { setError("Нет сети. Изменения сохранены на устройстве."); return; }
    run.current = true;
    let syncCompleted=false;
    setBusy(true);
    setError("");
    try {
      const exchange = async () => {
        const known = loadJournal(who).files;
      const incoming = await drive.list(known);
      let j = transact(who,current=>receive(current,incoming));
      if (incoming.length) onBook(j.book);
      // Зарезервированный ID и содержимое сохраняются до отправки и переживают закрытие страницы.
      if (j.upload && !j.upload.batch.ops.some(o=>j.pending.includes(o.id)))
        j = transact(who,current=>({ ...current, upload:undefined }));
      if (!j.upload && j.pending.length) {
        const driveId = await drive.reserve();
        j = transact(who,current=>{
          const pending = new Set(current.pending);
          if (!pending.size) return current;
          return { ...current, upload:{driveId,batch:{format:1,id:crypto.randomUUID(),
            ops:current.ops.filter(o=>pending.has(o.id))}} };
        });
      }
      if (j.upload) {
        const upload = j.upload;
        await drive.put(upload.driveId,upload.batch);
        const ids = new Set(upload.batch.ops.map(o=>o.id));
        transact(who,current=>({ ...current, upload:undefined,
          pending:current.pending.filter(id=>!ids.has(id)),
          files:[...new Set([...current.files,upload.driveId])], syncedAt:Date.now() }));
      } else {
        transact(who,current=>({ ...current,syncedAt:Date.now() }));
      }
      syncCompleted=true;
      };
      if (navigator.locks) {
        await navigator.locks.request(journalKey(who),{ifAvailable:true},async lock=>{
          if (lock) await exchange();
        });
      } else {
        await exchange();
      }
    } catch (e) {
      if (sameAccount(a.current,who)) {
        if (e instanceof DriveError && (e.status === 401||e.status===403)) {drive.invalidate();auth.current=undefined;}
        setError(e instanceof Error && !["TimeoutError","TypeError"].includes(e.name)
          ? e.message : "Нет связи с Диском. Записи остались на устройстве.");
      }
    } finally { run.current = false; setBusy(false); tick(v=>v+1); }
    // Refresh the pending/prepared snapshot immediately after a successful
    // ordinary sync, including the last edit of a day. A review-triggered
    // sync already owns reviewRun and must not start a nested exchange.
    if(syncCompleted&&auto&&!reviewRun.current&&sameAccount(a.current,who)&&auth.current===drive)await exchangeReviews();
  }

  // Same-tab reload only, and the same verified account/config; never import
  // a local diary or silently choose a different account during restoration.
  useEffect(()=>{
    let cancelled=false;
    const who=a.current;
    if(!who){forgetDriveSession();return}
    const runRestore=async()=>{
      setBusy(true);
      try{
        const drive=await restoreDriveSession(who);
        if(!drive)return;
        if(cancelled||!sameAccount(active(),who)||!sameAccount(drive.account,who)||drive.account.client!==configuredClient()){drive.invalidate();return;}
        const connection=await prepare(drive);
        if(cancelled||!sameAccount(active(),who)||drive.account.client!==configuredClient()){drive.invalidate();return;}
        activate(connection,null);
      }catch{forgetDriveSession();}
      finally{if(!cancelled){setBusy(false);tick(v=>v+1)}}
    };
    void runRestore();
    return ()=>{cancelled=true};
  },[]);
  useEffect(()=>{
    function storage(e: StorageEvent) {
      if (e.key === activeAccountKey && !sameAccount(active(),a.current)) {
        // Не показываем прежний аккаунт в зависшей вкладке после смены.
        auth.current?.invalidate();forgetDriveSession();
        location.reload();
        return;
      }
      const who = a.current;
      if(e.key===clientSetting&&who&&configuredClient()!==who.client){auth.current?.invalidate();auth.current=undefined;forgetDriveSession();tick(v=>v+1);}
      if (who && e.key === journalKey(who)) {
        try {
          const latest = loadJournal(who);
          observed.current = localStorage.getItem(journalKey(who));
          onBook(latest.book);
          tick(v=>v+1);
        } catch { setError("Не удалось прочитать изменения другой вкладки."); }
      }
    }
    const online = () => { setOnline(true); if (auto) void sync(); };
    const offline = () => setOnline(false);
    const focus = () => { if (auto && document.visibilityState === "visible") void sync(); };
    window.addEventListener("storage",storage);
    window.addEventListener("online",online);
    window.addEventListener("offline",offline);
    window.addEventListener("focus",focus);
    document.addEventListener("visibilitychange",focus);
    const check = auto ? window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible" && auth.current?.valid)
        void sync();
    },30_000) : undefined;
    return ()=> {
      if (check !== undefined) window.clearInterval(check);
      window.removeEventListener("storage",storage);
      window.removeEventListener("online",online);
      window.removeEventListener("offline",offline);
      window.removeEventListener("focus",focus);
      document.removeEventListener("visibilitychange",focus);
    };
  },[auto]);

  // Автоотправка только с живым токеном и без агрессивного цикла повторов.
  useEffect(()=>{
    if (!auto || !account || !auth.current?.valid || !online || busy || error) return;
    if (!journal?.pending.length && journal?.syncedAt) return;
    const timer=setTimeout(()=>void sync(), Math.max(100, 800 - (Date.now()-changedAt.current)));
    return ()=>clearTimeout(timer);
  },[auto,account,revision,online,busy,error]);
  useEffect(()=>{
    const drive=auth.current;
    if(!account||!drive)return;
    const expire=()=>{
      if(auth.current===drive){drive.invalidate();auth.current=undefined;tick(v=>v+1);}
    };
    const timer=window.setTimeout(expire,Math.max(0,drive.expiresAt-Date.now()-10_000));
    const check=()=>{if(!drive.valid)expire()};
    window.addEventListener("focus",check);document.addEventListener("visibilitychange",check);
    return ()=>{window.clearTimeout(timer);window.removeEventListener("focus",check);document.removeEventListener("visibilitychange",check)};
  },[account,revision]);

  let conflicts: ReturnType<typeof materialize>["conflicts"] = [];
  try { if (journal) conflicts=materialize(journal.ops).conflicts; }
  catch { storageError="Локальный журнал не читается. Не очищайте данные браузера."; }
  const authorized = !!auth.current?.valid;
  const reviewAllowed=!!auth.current?.reviewAllowed;
  const reviewReady=!!journal?.syncedAt&&!journal.pending.length&&!conflicts.length&&!busy&&!error&&!storageError;
  useEffect(()=>{
    if(!auto||!reviewEnabled||!account||!reviewAllowed||!online||!reviewReady)return;
    const check=()=>{if(document.visibilityState==="visible"&&!run.current)void exchangeReviews()};
    // Re-enter immediately when the ordinary sync finishes, including a reconnect,
    // a reload or the upload of pending local edits. No dropped initial check.
    check();const timer=window.setInterval(check,30_000);
    window.addEventListener("focus",check);document.addEventListener("visibilitychange",check);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",check);document.removeEventListener("visibilitychange",check)};
  },[auto,reviewEnabled,account,reviewAllowed,online,reviewReady]);
  const status = !account ? "Google Диск не подключён в этом браузере" :
    busy ? "Отправляется…" :
    !online ? "Сохранено на устройстве · нет сети" :
    !authorized ? "Нужно снова войти в Google" :
    journal?.pending.length ? "Сохранено на устройстве · ждёт отправки" :
    error ? "Сохранено на устройстве · Диск недоступен" :
    journal?.syncedAt ? "Синхронизировано" : "Готово к синхронизации";
  const badge = !account ? "local" : busy ? "busy" : conflicts.length || storageError || error || !authorized ? "notice" :
    !online || journal?.pending.length ? "waiting" : journal?.syncedAt ? "synced" : "waiting";
  return { account, authorized, busy, error:storageError || error, status, conflicts, badge,
    syncedAt:journal?.syncedAt, pending:journal?.pending.length ?? 0, save, updateBook, updateSyncedBook, sync, prepare, activate, resolve, detach, reviewEnabled, reviewAllowed, reviewStatus, enableReviewExchange, disableReviewExchange, exchangeReviews };
}
export type DiarySync = ReturnType<typeof useDiarySync>;
