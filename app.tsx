import React, { useRef, useState as state } from "react";
import { themeKey } from "./theme.mjs";
import { createRoot } from "react-dom/client";
import { version } from "./package.json";
import {
  Sprout, Sun, Moon,
  ChevronLeft,
  ChevronRight,
  Settings2,
  Utensils,
  Footprints,
  Feather,
  Plus,
  X,
  CalendarDays,
  Scale,
  Check,
  Activity,
  History, Undo2,
  Cloud, CloudCheck, CloudOff, CloudAlert, CloudUpload, LoaderCircle,
} from "lucide-react";
import { entryId, newFoodEntry, total, type Item } from "./food";
import { ProductSuggestions } from "./ProductSuggestions";
import { RecipeCard } from "./RecipeCard";
import { foodUndoLabels, foodUndoLimit, makeFoodUndo, sameFood, undoFood, type FoodAction, type FoodUndo } from "./foodUndo";
import { RepeatFood } from "./RepeatFood";
import { productHistory, productLookup } from "./productHistory";
import {
  cardId, catalog, changeCount, completeNutrition, configurePortion, editFood, editNutrition, refreshDraftProduct,
  foodParts, instrumentalKeys, matchingKeys, productKey, removeDraftProduct, saveFood, upsertProduct,
  type FoodDraft, type Product,
} from "./foodEditor";
import { FoodPortion, NutritionFields, PortionEditor, ProductCard, ProductEditor, UnitFields } from "./ProductCard";
import { NutritionList } from "./NutritionList";
import { normalizeWeight, WeightInput } from "./WeightInput";
import { ExerciseList } from "./ExerciseList";
import { HiddenCards } from "./HiddenCards";
import { DiaryBackup } from "./DiaryBackup";
import { DiarySync } from "./DiarySync";
import { DailySummary, SummaryPreferences } from "./DailySummary";
import { ActivitySummary, ActivitySummaryPreferences } from "./ActivitySummary";
import {addCoachToPlan,coachAlreadyPlanned} from "./coachPlan";
import { defaultActivitySummarySettings, makeActivitySummary, sameActivitySource, activitySummaryInput, type ActivitySummary as ActivityReport, type ActivityDraft } from "./activitySummaryModel";
import { defaultSummarySettings, isSummaryTone, makeDailySummary, summaryInput, type DailySummary as Report, type SummaryDraft } from "./summaryModel";
import { same } from "./syncModel";
import { hosted, journalKey, readActive } from "./googleDrive";
import { loadJournal, useDiarySync } from "./useDiarySync";
if (hosted && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register(new URL("./sw.js", location.href)).catch(() => {
    // Offline opening is unavailable when the browser blocks service workers.
  });
}
const autoKey = "quiet-day-drive-auto";
import { backupKey, diaryKey as key, formatBackup, type Book, type Day } from "./backup";
const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
function repsFor(names: string[], reps: Day["reps"]) {
  return Object.fromEntries(
    names.filter((name) => Object.hasOwn(reps, name)).map((name) => [name, reps[name]]),
  );
}

function withLegacyPlan(book: Book | null): Book | null {
  // Старый формат хранится как есть, а план вычисляется только для интерфейса.
  if (!book?.names?.length || book.plannedReps) return book;
  const current = today();
  const last = Object.keys(book.days).reduce(
    (latest, day) => day <= current && day > latest ? day : latest, "",
  );
  return { ...book, plannedReps: repsFor(book.names, book.days[last]?.reps ?? {}) };
}

function completedReps(day: Day, name: string, lowerName: string) {
  const matches = (variant: string) => variant.toLowerCase() === lowerName;
  const marked = day.completed?.filter(matches);
  if (!marked?.length) return;

  const keys = Object.keys(day.reps ?? {}).filter(matches);
  // Связываем отметку и число разного регистра лишь у единственной строки.
  const unique =
    marked.length === 1 && keys.length === 1 && (day.names ?? []).filter(matches).length <= 1;
  const alternatives: string[] = [];
  for (const variant of keys) {
    if (!unique && !marked.includes(variant)) continue;
    const count = String(day.reps[variant] ?? "").trim();
    if (!count || !Number.isInteger(+count) || +count < 0) continue;
    if (variant === name) return count;
    alternatives.push(count);
  }
  if (alternatives.length === 1) return alternatives[0];
}

function previousReps(days: Book["days"], date: string, names: string[]) {
  const result = new Map<string, string>();
  for (const name of names) {
    const lowerName = name.toLowerCase();
    // Дни можно заполнить задним числом, поэтому порядок ключей не задаёт хронологию.
    let latest = "";
    for (const day in days) {
      if (day >= date || day <= latest) continue;
      const count = completedReps(days[day], name, lowerName);
      if (count === undefined) continue;
      latest = day;
      result.set(name, count);
    }
  }
  return result;
}

// A blank, invalid or zero reading is not a recorded weighing.
function weightInTenths(raw: string): number | undefined {
  const number = normalizeWeight(raw);
  if (!/^\d+(?:\.\d+)?$/.test(number)) return;
  const value = Number(number);
  const tenths = Math.round(value * 10);
  if (!Number.isFinite(tenths) || tenths <= 0) return;
  return tenths;
}

function previousWeighing(days: Book["days"], date: string) {
  // History may be edited retrospectively: choose by date, not insertion order.
  let previous: { date: string; tenths: number } | undefined;
  for (const [day, value] of Object.entries(days)) {
    if (day >= date || (previous && day <= previous.date)) continue;
    const tenths = weightInTenths(value.weight);
    if (tenths !== undefined) previous = { date: day, tenths };
  }
  return previous;
}

const formatKilograms = (tenths: number) => (Math.abs(tenths) / 10).toLocaleString("ru-RU") + " кг";
function WeightComparison({ days, date, current }: {
  days: Book["days"];
  date: string;
  current: string;
}) {
  const previous = previousWeighing(days, date);
  const measured = weightInTenths(current);
  const delta = previous && measured !== undefined ? measured - previous.tenths : undefined;
  const yesterday = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  const priorLabel = previous?.date === yesterday ? "Вчера" : "Предыдущий вес";
  const priorDate = previous && previous.date !== yesterday
    ? new Date(previous.date + "T12:00").toLocaleDateString("ru-RU")
    : "";
  const direction = delta === undefined ? "missing" : delta < 0 ? "down" : delta > 0 ? "up" : "same";
  return (
    <div className="weight-comparison">
      <span className="previous-weight">
        {priorLabel}{priorDate && <> <span className="previous-weight-date">({priorDate})</span></>}:{" "}
        <b>{previous ? formatKilograms(previous.tenths) : "—"}</b>
      </span>
      <span className="weight-change">
        Изменение: <b className="weight-delta" data-direction={direction}>
          {delta === undefined ? "—" : (delta < 0 ? "−" : delta > 0 ? "+" : "") + formatKilograms(delta)}
        </b>
      </span>
    </div>
  );
}

function StartDateField({ start, earliest }: { start: string; earliest: string }) {
  const [value, setValue] = state(start);
  const max = today();
  const future = value > max;
  return (
    <div className="start-date">
      <label className="line">
        Дата начала ведения дневника
        <input
          type="date"
          name="start"
          required
          max={max}
          defaultValue={start}
          aria-describedby="start-hint"
          onChange={(e) => setValue(e.currentTarget.value)}
        />
      </label>
      <small id="start-hint" aria-live="polite">
        {future
          ? "Выберите сегодняшнюю или более раннюю дату."
          : value > earliest
            ? "Более ранние записи останутся доступны в календаре с пометкой «До старта»."
            : "Выбранная дата станет первым днём дневника."}
      </small>
    </div>
  );
}

type Theme = "light" | "dark";
const addFoodMeals = [
  ["breakfast", "Завтрак"], ["lunch", "Обед"], ["dinner", "Ужин"],
] as const satisfies readonly (readonly [NonNullable<Item["meal"]>, string])[];

function App() {
  // A tab-local UI preference, not authentication or a capability token.
  const reviewMode = new URLSearchParams(location.search).get("review") === "1";
  const [theme, setTheme] = state<Theme>(() => document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  function chooseTheme(next: Theme) {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem(themeKey, next); }
    catch { /* При запрете хранения переключение работает до обновления страницы. */ }
  }
  const savedRaw = useRef<string | null | undefined>(undefined);
  const [book, set] = state<Book | null>(() => {
      try {
        const account = readActive(localStorage);
        if (account) return withLegacyPlan(loadJournal(account).book);
        savedRaw.current = localStorage.getItem(key);
        return withLegacyPlan(JSON.parse(savedRaw.current!));
      } catch {
        return null;
      }
    }),
    [date, go] = state(today),
    [modal, show] = state(""),
    [error, fail] = state(false),
    [product, configure] = state<Product | null | undefined>(undefined),
    [creatingRecipe, createRecipe] = state(false),
    [editingPortion, editPortion] = state<string | null>(null),
    [items, list] = state<FoodDraft[]>([]),
    [addFoodMeal, chooseAddFoodMeal] = state<Item["meal"]>(),
    [undoHistory, rememberUndo] = state<{ scope: string; days: Record<string, FoodUndo[]> }>({ scope: "", days: {} }),
    [undoNotice, setUndoNotice] = state<{ scope: string; date: string; text: string } | null>(null);
  const syncFromSettings = useRef(false);
  function openSync(fromSettings: boolean) {
    syncFromSettings.current = fromSettings;
    show("sync");
  }
  const [automaticDrive,setAutomaticDrive] = state(() => {
    try { return localStorage.getItem(autoKey) !== "off"; }
    catch { return true; }
  });
  const sync = useDiarySync((next) => {
    set(withLegacyPlan(next));
    fail(false);
  }, automaticDrive);
  function localBook() {
    savedRaw.current = localStorage.getItem(key);
    return withLegacyPlan(JSON.parse(savedRaw.current!));
  }
  const undoScope = sync.account ? journalKey(sync.account) : key;
  const recoveryKey = sync.account ? undoScope + ":backup" : backupKey;
  React.useEffect(() => {
    rememberUndo({ scope: undoScope, days: {} });
    setUndoNotice(null);
  }, [undoScope]);
  function persist(b: Book) {
    try {
      if (sync.account) {
        const updated = sync.save(b);
        fail(false);
        return updated;
      }
      const raw = JSON.stringify(b);
      localStorage.setItem(key, raw);
      savedRaw.current = raw;
      fail(false);
      return b;
    } catch {
      fail(true);
      return false;
    }
  }
  function save(b: Book, retainUnsaved = true) {
    const saved = persist(b);
    if (saved) set(saved);
    else if (!sync.account && retainUnsaved) set(b);
    return !!saved;
  }
  function restore(next: Book) {
    try {
      if (sync.account) {
        if (book) localStorage.setItem(recoveryKey, formatBackup(book));
        const updated = sync.save(next);
        set(withLegacyPlan(updated));
        rememberUndo({ scope: undoScope, days: {} });
        setUndoNotice(null);
        fail(false);
        go(today());
        show("");
        return;
      }
      const current = localStorage.getItem(key);
      if (current !== savedRaw.current)
        return "Дневник изменился в другой вкладке. Обновите страницу и повторите импорт.";
      const raw = JSON.stringify(next);
      if (book || current !== null) {
        localStorage.setItem(recoveryKey, book ? formatBackup(book) : current!);
      }
      localStorage.setItem(key, raw);
      savedRaw.current = raw;
    } catch {
      return "Не удалось сохранить импорт. Исходный дневник не изменён. Проверьте свободное место в браузере.";
    }
    set(withLegacyPlan(next));
    rememberUndo({ scope: undoScope, days: {} });
    setUndoNotice(null);
    fail(false);
    go(today());
    show("");
  }
  function recoveryCopy() {
    try { return localStorage.getItem(recoveryKey); }
    catch { return null; }
  }
  const b =
    book ||
    ({
      start: date,
      days: {},
      names: [],
      initial: "",
      target: "",
      kcal: "",
      goal: "",
    } as Book);
  // Дата старта задаёт нумерацию, но не закрывает доступ к сохранённым дням.
  const earliest = Object.keys(b.days).reduce((min, day) => day < min ? day : min, today());
  const firstDate = b.start < earliest ? b.start : earliest;
  const d: Day = b.days[date] || {
    food: [],
    note: "",
    steps: "",
    weight: "",
    names: [...b.names],
    reps: date === today() ? { ...b.plannedReps } : {},
  };
  const summarySettings = b.summarySettings ?? defaultSummarySettings;
  const summarySource = summaryInput(b,date);
  const summaryCanWrite = reviewMode && !!book && !!sync.account && sync.authorized && sync.badge === "synced" &&
    !sync.busy && !sync.error && !sync.conflicts.length && !sync.pending &&
    summarySettings.enabled && date < today() && summarySource.count > 0;
  function saveDailySummary(draft:SummaryDraft, expected:Report|undefined, snapshot:ReturnType<typeof summaryInput>) {
    if (!summaryCanWrite) return "Сначала подключите и синхронизируйте Google Диск.";
    try {
      const updated=sync.updateSyncedBook(latest=>{
        if (!latest || !latest.summarySettings?.enabled || date >= today() ||
            latest.summarySettings.tone !== summarySettings.tone || !latest.days[date] ||
            !same(latest.days[date].dailySummary,expected))
          throw new Error("Настройки или итог изменились. Откройте день заново.");
        const input=summaryInput(latest,date);
        if (input.canonical!==snapshot.canonical)
          throw new Error("Питание за эту дату изменилось. Нужен новый разбор.");
        const report=makeDailySummary(draft, latest.summarySettings, input);
        return {...latest, days:{...latest.days,[date]:{...latest.days[date],dailySummary:report}}};
      });
      set(withLegacyPlan(updated));
      fail(false);
    } catch (e) { return e instanceof Error ? e.message : "Не удалось сохранить итог."; }
  }
  const activitySummarySettings=b.activitySummarySettings??defaultActivitySummarySettings;
  const activitySource=activitySummaryInput(b,date);
  const activityCanWrite=reviewMode&&!!book&&!!sync.account&&sync.authorized&&sync.badge==="synced"&&
    !sync.busy&&!sync.error&&!sync.conflicts.length&&!sync.pending&&
    activitySummarySettings.enabled&&date<today()&&activitySource.count>0;
  function saveActivitySummary(draft:ActivityDraft,expected:ActivityReport|undefined,snapshot:ReturnType<typeof activitySummaryInput>){
    if(!activityCanWrite)return "Сначала подключите и синхронизируйте Google Диск.";
    try{
      const updated=sync.updateSyncedBook(latest=>{
        if(!latest||!latest.activitySummarySettings?.enabled||date>=today()||!latest.days[date]||
          !same(latest.days[date].activitySummary,expected))
          throw new Error("Настройки или итог активности изменились. Откройте день заново.");
        const input=activitySummaryInput(latest,date);
        if(!sameActivitySource(snapshot,input,draft.windowDays,draft.contextUsed===true))
          throw new Error("Записи активности изменились. Нужен новый разбор.");
        const report=makeActivitySummary(draft,latest.activitySummarySettings,input);
        return {...latest,days:{...latest.days,[date]:{...latest.days[date],activitySummary:report}}};
      });
      set(withLegacyPlan(updated));fail(false);
    }catch(e){return e instanceof Error?e.message:"Не удалось сохранить итог активности."}
  }
  function addSuggestedExercise(id:string){
    try{
      const day=today();
      if(date>=day)return "Добавлять рекомендации можно только из итога прошедшего дня.";
      if(sync.account){
        const saved=sync.updateBook(latest=>{
          if(!latest)throw new Error("Дневник не найден.");
          return addCoachToPlan(withLegacyPlan(latest)!,id,date,day);
        });
        set(withLegacyPlan(saved));fail(false);
      }else{
        const latest=withLegacyPlan(book);
        if(!latest)return "Дневник не найден.";
        const next=addCoachToPlan(latest,id,date,day);
        const saved=persist(next);
        if(!saved)return "Не удалось сохранить упражнение.";
        set(saved);
      }
    }catch(e){return e instanceof Error?e.message:"Не удалось добавить упражнение."}
  }
  function update(p: Partial<Day>, names = b.names, products = b.products, retainUnsaved = true) {
    const day = { ...d, ...p };
    const next = { ...b, names, products, days: { ...b.days, [date]: day } };
    if (date === today() && (p.names || p.reps))
      next.plannedReps = repsFor(day.names, day.reps);
    return save(next, retainUnsaved);
  }
  function updateExercises(names: string[]) {
    const completed = d.completed?.filter((name) => names.includes(name));
    update({ names, completed }, date === today() ? names : b.names);
  }
  function updateExerciseSets(name: string, values: number[]) {
    if (values.some(n => !Number.isSafeInteger(n) || n <= 0)) return false;
    const sum = values.reduce((total, n) => total + n, 0);
    if (!Number.isSafeInteger(sum)) return false;
    const sets = { ...d.exerciseSets };
    if (values.length) Object.defineProperty(sets, name, { value: values, writable: true, enumerable: true, configurable: true });
    else delete sets[name];
    return update({
      reps: { ...d.reps, [name]: values.length ? String(sum) : "" },
      exerciseSets: Object.keys(sets).length ? sets : undefined,
    }, b.names, b.products, false);
  }
  function toggleExercise(name: string) {
    const completed = d.completed ?? [];
    update({
      completed: completed.includes(name)
        ? completed.filter((entry) => entry !== name)
        : [...completed, name],
    });
  }
  const editableIndex = editingPortion == null ? -1 :
    d.food.findIndex((item) => entryId(item) === editingPortion);
  const stepsBack = undoHistory.scope === undoScope ? undoHistory.days[date] ?? [] : [];
  const previousFoodAction = stepsBack.at(-1);
  const notice = undoNotice?.scope === undoScope && undoNotice.date === date ? undoNotice.text : "";
  function reportUndo(text: string) { setUndoNotice({ scope: undoScope, date, text }); }
  function saveFoodAction(kind: FoodAction, food: Item[], target?: string, products = b.products) {
    if (sameFood(d.food, food)) return true;
    const next = { ...b, products, days: { ...b.days, [date]: { ...d, food } } };
    const saved = persist(next);
    if (!saved) return false;
    set(saved);
    setUndoNotice(null);
    const action = makeFoodUndo(kind, d.food, saved.days[date]?.food ?? food, target);
    if (action) rememberUndo((previous) => {
      const days = previous.scope === undoScope ? previous.days : {};
      return { scope: undoScope, days: { ...days,
        [date]: [...(days[date] ?? []), action].slice(-foodUndoLimit) } };
    });
    return true;
  }
  function appendFood(portions: Item[], products = b.products, meal?: Item["meal"]) {
    const lookup = productLookup(products);
    const entries = portions.map((item) => {
      const entry = newFoodEntry({ ...item, productId: lookup.identify(item) });
      return meal ? { ...entry, meal } : entry;
    });
    return saveFoodAction("add", d.food.concat(entries), undefined, products);
  }
  function removeFood(index: number) {
    const item = d.food[index];
    if (item) saveFoodAction("remove", d.food.filter((_, j) => j !== index), entryId(item));
  }
  function moveFood(food: Item[], id: string) { return saveFoodAction("move", food, id); }
  function savePortion(portion: Item) {
    if (editableIndex < 0 || !editingPortion) return false;
    return saveFoodAction("portion",
      d.food.map((entry, index) => index === editableIndex ? { ...portion, id: editingPortion } : entry),
      editingPortion);
  }
  function forgetFoodStep(action: FoodUndo) {
    rememberUndo((h) => h.scope === undoScope && h.days[date]?.at(-1) === action ?
      { ...h, days: { ...h.days, [date]: h.days[date].slice(0, -1) } } : h);
  }
  function stepBack() {
    const action = previousFoodAction;
    if (!action) return;
    const food = undoFood(action, d.food);
    if (!food) {
      forgetFoodStep(action);
      reportUndo("Порция уже изменилась. Этот шаг пропущен.");
      return;
    }
    const replaceFood = (latest: Book) => ({
      ...latest, days: { ...latest.days, [date]: { ...(latest.days[date] ?? d), food } },
    });
    try {
      if (sync.account) {
        const saved = sync.updateBook((latest) => {
          if (!latest || !sameFood(latest.days[date]?.food ?? [], d.food))
            throw new Error("Список еды изменился. Попробуйте ещё раз.");
          return replaceFood(latest);
        });
        set(withLegacyPlan(saved));
        fail(false);
      } else {
        if (localStorage.getItem(key) !== savedRaw.current) {
          reportUndo("Записи изменились в другой вкладке. Обновите страницу.");
          return;
        }
        const saved = persist(replaceFood(b));
        if (!saved) throw new Error("Не удалось сохранить отмену. Попробуйте ещё раз.");
        set(saved);
      }
    } catch (e) {
      reportUndo(e instanceof Error && e.name !== "QuotaExceededError" ?
        e.message : "Не удалось сохранить отмену. Попробуйте ещё раз.");
      return;
    }
    forgetFoodStep(action);
    setUndoNotice(null);
  }
  function editProduct(item: Item | Product, fromFoodDraft = false) {
    const history = productHistory(b.days, b.products, item);
    if (!history) return;
    const { product, count, correctedDays } = history;
    const personal = b.products?.find((card) => cardId(card) === cardId(product));
    return {
      product, count, products: b.products, addProduct: saveIngredientProduct,
      setHidden: personal ? (hidden: boolean) => {
        if (!changeCardVisibility(personal, hidden)) return false;
        if (hidden && fromFoodDraft) list((draft) => removeDraftProduct(draft, personal));
        return true;
      } : undefined,
      save(card: Product) {
        const next = {
          ...b, products: upsertProduct(b.products, card),
          days: correctedDays(card),
        };
        // Карточку и историю записываем одним вызовом. При ошибке оставляем черновик.
        const saved = persist(next);
        if (!saved) return false;
        set(saved);
        return true;
      },
    };
  }
  function changeCardVisibility(card: Product, hidden: boolean) {
    const id = cardId(card);
    function change(latest: Book) {
      const current = latest.products?.find((p) => cardId(p) === id);
      if (!current) throw new Error("Карточка больше не существует.");
      const next = { ...current };
      if (hidden) next.hidden = true;
      else delete next.hidden;
      return { ...latest, products: upsertProduct(latest.products, next) };
    }
    try {
      if (sync.account) {
        const saved = sync.updateBook((latest) => {
          if (!latest) throw new Error("Дневник не найден.");
          return change(latest);
        });
        set(withLegacyPlan(saved));
        fail(false);
        return true;
      }
      if (localStorage.getItem(key) !== savedRaw.current) return false;
      const saved = persist(change(b));
      if (!saved) return false;
      set(saved);
      return true;
    } catch { return false; }
  }
  function saveIngredientProduct(card: Product) {
    const saved = persist({ ...b, products: upsertProduct(b.products, card) });
    if (!saved) return false;
    set(saved);
    return true;
  }
  function createProduct(card: Product) {
    const products = upsertProduct(b.products, card);
    save({ ...b, products });
    list(editFood(card.name, [], catalog(products), { index: 0, product: card }));
    configure(undefined);
  }
  function saveRecipe(card: Product) {
    const products = upsertProduct(b.products, card);
    const saved = persist({ ...b, products });
    if (!saved) return false;
    set(saved);
    list(editFood(card.name, [], catalog(products), { index: 0, product: card }));
    return true;
  }
  const [k, p, f, c] = total(d.food),
    left = +b.kcal - k;
  const shift = (n: number) =>
    go(new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10));
  const settings = !book || modal === "settings";
  return (
    <main>
      <header>
        <strong>
          <Sprout /> Тихий день
        </strong>
        <small>
          {error
            ? sync.error || "Не удалось сохранить — проверьте хранилище браузера"
            : book
              ? "✓ Сохранено на устройстве"
              : ""}
        </small>
        {hosted && (book || sync.account) && <button className="sync-badge" data-status={sync.badge}
          aria-label="Статус синхронизации" title={sync.status} aria-describedby="sync-badge-state"
          onClick={() => openSync(false)}>
          {sync.badge === "synced" ? <CloudCheck /> : sync.badge === "notice" ? <CloudAlert /> :
            sync.badge === "waiting" ? <CloudUpload /> : sync.badge === "busy" ? <LoaderCircle /> :
            sync.account ? <Cloud /> : <CloudOff />}
          <span id="sync-badge-state" className="sync-badge-description">{sync.status}</span>
          {!!sync.conflicts.length && <span>{sync.conflicts.length}</span>}
        </button>}
        <button aria-label="Настройки" onClick={() => show("settings")}>
          <Settings2 />
        </button>
      </header>
      <section className="hero">
        <svg
          viewBox="0 0 760 180"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <circle className="hero-day" cx="488" cy="68" r="44" fill="#efbc7c" />
          <g className="hero-night" fill="#c6d5e0">
            <mask id="hero-crescent" maskUnits="userSpaceOnUse" x="462" y="12" width="80" height="76">
              <rect x="462" y="12" width="80" height="76" fill="white" />
              <circle cx="518" cy="39" r="26" fill="black" />
            </mask>
            <circle cx="501" cy="49" r="28" fill="#d5dddf" mask="url(#hero-crescent)" />
            <circle cx="415" cy="42" r="1.7" opacity=".58" />
            <circle cx="575" cy="39" r="1.6" opacity=".60" />
            <path d="M624 17l1.2 4.1 4.1 1.2-4.1 1.2-1.2 4.1-1.2-4.1-4.1-1.2 4.1-1.2z" opacity=".72" />
            <circle cx="695" cy="36" r="1.7" opacity=".65" />
          </g>
          <path fill="var(--hill-back)" d="M0 180Q220 100 300 110T540 75T760 42V180" />
          <path fill="var(--hill-middle)" d="M120 180Q320 69 466 125T760 66V180" />
          <path fill="var(--hill-near)" d="M280 180Q410 149 520 132T760 75V180" />
          <path fill="var(--hill-front)" d="M430 180Q650 99 760 130V180" />
          {[560, 590, 610, 675, 710, 735].map((x, i) => (
            <path
              key={x}
              transform={
                "translate(" +
                x +
                " " +
                (157 - i * 4) +
                ") scale(" +
                ((i % 3) + 2) * 0.34 +
                ")"
              }
              fill="var(--hero-tree)"
              d="M0 -88L-13 -50H-8L-19 -25H-12L-24 0H24L12 -25H19L8 -50H13Z"
            />
          ))}
          <path
            className="hero-day"
            stroke="#527567"
            strokeWidth="2"
            fill="none"
            d="M350 50q8 -1 12 6q3 -8 12 -9M389 34q6 0 9 5q3 -7 9 -7"
          />
        </svg>
        <div className="hero-date">
          <div className="row">
            <button aria-label="Предыдущий день" disabled={date <= firstDate} onClick={() => shift(-1)}>
              <ChevronLeft />
            </button>
            <h1>
              {date < b.start ? "До старта" : "День " + (1 + (Date.parse(date) - Date.parse(b.start)) / 86400000)}
            </h1>
            <button aria-label="Следующий день" disabled={date >= today()} onClick={() => shift(1)}>
              <ChevronRight />
            </button>
          </div>
          <div className="row">
            <label className="date">
              <CalendarDays />
              {new Date(date + "T12:00").toLocaleDateString("ru", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              <input
                type="date"
                min={firstDate}
                max={today()}
                value={date}
                onChange={(e) => {
                  let v = e.target.value;
                  if (v >= firstDate && v <= today()) go(v);
                }}
              />
            </label>
            {date !== today() && (
              <button onClick={() => go(today())}>Сегодня</button>
            )}
          </div>
        </div>
        <div className="hero-weight">
          <label className="weight-entry">
            <span className="weight-title" role="heading" aria-level={2}>
              <Scale /> Утренний вес
            </span>
            <span className="weight-target">
              Старт {b.initial.replace(".", ",")} · Цель {b.target.replace(".", ",")} кг
            </span>
            <WeightInput
              key={date}
              value={d.weight}
              onSave={(weight) => update({ weight })}
            />
            <span className="weight-unit">кг</span>
          </label>
          <WeightComparison days={b.days} date={date} current={d.weight} />
          <WeightProgress
            start={b.initial}
            goal={b.target}
            weight={d.weight}
          />
        </div>
      </section>
      <div className="grid">
        <section className="nutrition">
          <h2>
            <Utensils /> Питание
            <button className="undo-food" type="button" disabled={!previousFoodAction}
              aria-describedby={previousFoodAction ? "food-undo-next" : undefined} onClick={stepBack}>
              <Undo2 /> Отменить
            </button>
            <button className="repeat-trigger" aria-haspopup="dialog" onClick={() => show("repeat")}>
              <History /> Повторить еду
            </button>
            <button
              className="primary"
              onClick={() => {
                list([]);
                chooseAddFoodMeal(undefined);
                show("food");
              }}
            >
              <Plus /> Добавить
            </button>
          </h2>
          <small id="food-undo-next" className="food-undo-next" aria-live="polite" aria-atomic="true">
            {previousFoodAction && foodUndoLabels[previousFoodAction.kind]}
          </small>
          {notice && <small className="food-undo-notice" role="alert">{notice}</small>}
          <div className="row">
            <b>≈ {k} ккал</b>
            <small>из {b.kcal}</small>
            <span className="end">
              {left >= 0 ? "Осталось " : "Сверх цели "}
              {Math.abs(left)} ккал
            </span>
          </div>
          <progress max={+b.kcal || 1} value={k} />
          <NutritionList key={date} food={d.food} products={b.products} values={[p, f, c]}
            onEdit={(index) => { const item = d.food[index]; if (item) editPortion(entryId(item)); }}
            onSaveCopy={(food) => saveFoodAction("add", food)}
            onReorder={moveFood} onRemove={removeFood} />
          {k > 400 && c * 4 > k * 0.65 && p * 4 < k * 0.12 && (
            <p>Хочется добавить белка? Можно взять творог или яйцо.</p>
          )}
          <DailySummary key={undoScope+":"+date} date={date} past={date<today()}
            settings={summarySettings} report={d.dailySummary} input={summarySource}
            reviewMode={reviewMode} canWrite={summaryCanWrite} syncMessage={!sync.authorized ? "Для записи итога подключите Google Диск." :
              "Для записи итога завершите синхронизацию и разрешите конфликты."}
            locallyPending={!!sync.account && sync.pending>0} onSave={saveDailySummary} />
        </section>
        <section className="activity">
          <h2>
            <Activity /> Активность
            <button onClick={() => show("exercise")}>
              <Plus /> Упражнение
            </button>
          </h2>
          <label className="line">
            <Footprints /> Шаги
            <input
              type="number"
              placeholder="—"
              min="0"
              value={d.steps}
              onChange={(e) =>
                e.target.validity.valid && update({ steps: e.target.value })
              }
            />
            {b.goal && " из " + b.goal}
          </label>
          <ExerciseList
            key={date}
            names={d.names}
            reps={d.reps}
            sets={d.exerciseSets}
            onSets={updateExerciseSets}
            completed={d.completed}
            previous={previousReps(b.days, date, d.names)}
            onToggle={toggleExercise}
            onNames={updateExercises}
            onReps={(name, value) =>
              update({ reps: { ...d.reps, [name]: value } })
            }
          />
          <ActivitySummary key={undoScope+":"+date} date={date} past={date<today()}
            settings={activitySummarySettings} report={d.activitySummary} input={activitySource}
            reviewMode={reviewMode} canWrite={activityCanWrite} syncMessage={!sync.authorized?"Для записи итога активности подключите Google Диск.":
              "Для записи итога активности завершите синхронизацию и разрешите конфликты."}
            locallyPending={!!sync.account&&sync.pending>0} onSave={saveActivitySummary}
            isCoachPlanned={id=>coachAlreadyPlanned(b,id,today())} onAddCoach={addSuggestedExercise}/>
        </section>
        <section className="notes">
          <h2>
            <Feather /> Мои заметки
          </h2>
          <div key={date} id={"diary-note-field-" + date}>
            <textarea
              id={"diary-note-" + date}
              name={"diary-note-" + date}
              autoComplete="off"
              rows={4}
              placeholder="Что запомнилось сегодня?"
              value={d.note}
              onChange={(e) => {
                // Firefox session restore может вернуть значение и отправить
                // обычное событие input. Не превращаем его в запись дневника.
                const input = e.nativeEvent;
                if (!(input instanceof InputEvent) || !input.isTrusted || !input.inputType) {
                  e.currentTarget.value = d.note;
                  return;
                }
                update({ note: e.currentTarget.value });
              }}
            />
          </div>
        </section>
      </div>
      <footer>Тихий день · v{version}</footer>
      {editableIndex >= 0 && (
        <PortionEditor item={d.food[editableIndex]} onClose={() => editPortion(null)}
          onEditProduct={() => editProduct(d.food[editableIndex])} onSave={savePortion} />
      )}
      {modal === "sync" ? (
        <DiarySync sync={sync} book={book} local={localBook} auto={automaticDrive} setAuto={(auto) => {
          localStorage.setItem(autoKey, auto ? "on" : "off");
          setAutomaticDrive(auto);
        }} close={(connected) => show(!connected && syncFromSettings.current && book ? "settings" : "")} />
      ) : modal === "backup" ? (
        <DiaryBackup current={book} hasSavedData={!!book || (!sync.account && savedRaw.current != null)}
          recovery={recoveryCopy()} close={() => show(book ? "settings" : "")} apply={restore} />
      ) : modal === "hidden-cards" ? (
        <HiddenCards products={b.products} onClose={() => show("settings")}
          restore={(card) => changeCardVisibility(card, false)} />
      ) : modal === "repeat" ? (
        <RepeatFood destination={date} days={b.days} onConfirm={appendFood} onClose={() => show("")} />
      ) : creatingRecipe ? (
        <div className="shade">
          <RecipeCard products={b.products} onClose={() => createRecipe(false)} onSave={saveRecipe}
            ProductForm={ProductCard} onAddProduct={saveIngredientProduct} />
        </div>
      ) : product !== undefined ? (
        <div className="shade">
          {product ? (
            <ProductEditor edit={editProduct(product, true)} fallback={product}
              onClose={() => configure(undefined)} onSaved={(card) => list(refreshDraftProduct(items, card))} />
          ) : (
            <ProductCard product={null} products={b.products}
              onClose={() => configure(undefined)} onSave={createProduct} />
          )}
        </div>
      ) : (modal || !book) && (
        <div className="shade">
          <form
            key={modal}
            onSubmit={(e) => {
              e.preventDefault();
              const data = Object.fromEntries(
                new FormData(e.currentTarget),
              ) as Record<string, string>;
              if (settings) {
                if (!data.start || data.start > today()) return;
                for (const name of ["initial", "target"])
                  data[name] = normalizeWeight(data[name]);
                const days = book ? b.days : { [data.start]: { ...d, weight: data.initial } };
                const enabled=data.summaryEnabled==="on";
                const initialEnabled=data.summaryInitialEnabled==="on";
                const initialTone=isSummaryTone(data.summaryInitialTone)?data.summaryInitialTone:summarySettings.tone;
                const tone=isSummaryTone(data.summaryTone)?data.summaryTone:initialTone;
                const changedPreference=!!book && (enabled!==initialEnabled || tone!==initialTone);
                if (changedPreference && (summarySettings.enabled!==initialEnabled || summarySettings.tone!==initialTone)) {
                  const input=e.currentTarget.elements.namedItem("summaryEnabled") as HTMLInputElement|null;
                  if(input) {
                    input.setCustomValidity("Настройки итогов изменились на другом устройстве. Откройте настройки заново.");
                    input.reportValidity();
                  }
                  return;
                }
                if (changedPreference && enabled && !initialEnabled && data.summaryDevicesUpdated!=="on") return;
                const activityEnabled=data.activitySummaryEnabled==="on";
                const initialActivityEnabled=data.activitySummaryInitialEnabled==="on";
                const initialActivityContext=data.activitySummaryInitialContext==="on";
                const activityContext=activityEnabled&&data.activitySummaryContext==="on";
                const initialCoach=data.activityCoachInitial==="on";
                const coachEnabled=activityEnabled&&data.activityCoachEnabled==="on";
                const changedActivityPreference=!!book&&(activityEnabled!==initialActivityEnabled||activityContext!==initialActivityContext||coachEnabled!==initialCoach);
                if(changedActivityPreference&&(activitySummarySettings.enabled!==initialActivityEnabled||
                    !!activitySummarySettings.includeContext!==initialActivityContext||!!activitySummarySettings.visualSuggestions!==initialCoach)){
                  const input=e.currentTarget.elements.namedItem("activitySummaryEnabled") as HTMLInputElement|null;
                  if(input){input.setCustomValidity("Настройки итогов активности изменились на другом устройстве. Откройте настройки заново.");input.reportValidity()}
                  return;
                }
                if(changedActivityPreference&&activityEnabled&&!initialActivityEnabled&&data.activitySummaryDevicesUpdated!=="on")return;
                if(changedActivityPreference&&coachEnabled&&!initialCoach&&data.activityCoachDevicesUpdated!=="on")return;
                delete data.activityCoachInitial;
                delete data.activityCoachEnabled;
                delete data.activityCoachDevicesUpdated;
                delete data.activitySummaryEnabled;
                delete data.activitySummaryInitialEnabled;
                delete data.activitySummaryInitialContext;
                delete data.activitySummaryContext;
                delete data.activitySummaryDevicesUpdated;
                delete data.summaryEnabled;
                delete data.summaryTone;
                delete data.summaryDevicesUpdated;
                delete data.summaryInitialEnabled;
                delete data.summaryInitialTone;
                // No new keys until the person actually opts in; an unrelated
                // settings save cannot revert a preference changed remotely.
                const next={...b,...data,days};
                if (changedPreference) next.summarySettings={enabled,tone};
                if(changedActivityPreference)next.activitySummarySettings={enabled:activityEnabled,...(activityContext?{includeContext:true as const}:{}),...(coachEnabled?{visualSuggestions:true as const}:{})};
                save(next);
                // За пределами нового диапазона может оказаться только пустой день.
                if (date < data.start && date < earliest) go(data.start);
              } else if (modal === "food") {
                if (!items.length || items.some((item) => item.mode === "pending" || item.mode === "hidden" ||
                  (item.card?.recipe && (!Number.isFinite(item.g) || item.g < 0.1)) ||
                  (item.mode === "custom" && !completeNutrition(item.v)) ||
                  (item.unit === "pieces" && !item.pieceWeight))) return;
                const { food, products } = saveFood(items, b.products);
                if (!appendFood(food, products, addFoodMeal)) return;
              } else {
                let x = data.exercise.trim();
                if (!x || d.names.includes(x)) return;
                updateExercises([...d.names, x]);
              }
              show("");
            }}
          >
            <h2>
              <Sprout />
              {settings
                ? book
                  ? "Мои цели"
                  : "Начнём дневник"
                : modal === "food"
                  ? "Добавить еду"
                  : "Новое упражнение"}
              {book && (
                <button type="button" onClick={() => show("")}>
                  <X />
                </button>
              )}
            </h2>
            {settings ? (
              <>
                {book && <div className="theme-setting">
                  <span id="theme-label">Тема</span>
                  <div className="theme-options" role="group" aria-labelledby="theme-label">
                    <button type="button" aria-pressed={theme === "light"} onClick={() => chooseTheme("light")}><Sun aria-hidden="true" /> Светлая</button>
                    <button type="button" aria-pressed={theme === "dark"} onClick={() => chooseTheme("dark")}><Moon aria-hidden="true" /> Тёмная</button>
                  </div>
                </div>}
                <StartDateField start={b.start} earliest={earliest} />
                {(["initial", "target", "kcal", "goal"] as const).map(
                  (name, i) => (
                    <label className="line" key={name}>
                      {
                        [
                          "Начальный вес, кг",
                          "Желаемый вес, кг",
                          "Цель в день, ккал",
                          "Шаги, по желанию",
                        ][i]
                      }
                      {name === "initial" || name === "target" ? (
                        <WeightInput name={name} value={b[name]} />
                      ) : (
                        <input
                          name={name}
                          defaultValue={b[name]}
                          type="number"
                          min="1"
                          required={name === "kcal"}
                        />
                      )}
                    </label>
                  ),
                )}
                {book && <SummaryPreferences value={b.summarySettings} />}
                {book && <ActivitySummaryPreferences value={b.activitySummarySettings} />}
                <p>
                  Записи хранятся только в этом браузере. Цели можно изменить в
                  настройках.
                </p>
                <div className="backup-actions">
                  <button type="button" onClick={() => show("backup")}>Резервная копия</button>
                  <button type="button" onClick={() => openSync(true)}>Синхронизация</button>
                  <button type="button" onClick={() => show("hidden-cards")}>Скрытые карточки</button>
                </div>
              </>
            ) : modal === "food" ? (
              <>
                <FoodInput days={b.days} custom={b.products} items={items} change={list} />
                <div className="unit-switch add-food-meal" role="group" aria-label="Приём пищи">
                  {addFoodMeals.map(([meal, label]) => (
                    <button key={meal} type="button" aria-pressed={addFoodMeal === meal}
                      onClick={() => chooseAddFoodMeal((previous) => previous === meal ? undefined : meal)}>
                      {label}
                    </button>
                  ))}
                </div>
                {!items.length && (
                  <>
                    <p>Разделяйте продукты запятыми. Вес примерный, для круп и макарон — в готовом виде.</p>
                    <div className="recipe-actions">
                      <button type="button" onClick={() => configure(null)}>
                        <Plus /> Новый продукт
                      </button>
                      <button type="button" onClick={() => createRecipe(true)}>
                        <Plus /> Новое блюдо
                      </button>
                    </div>
                  </>
                )}
                {items.map((a, i) => a.mode === "hidden" ? (
                  <div className="food-portion" key={i}>
                    <span>{a.title}</span>
                    <p>Карточка скрыта. Вернуть её можно в «Настройки → Скрытые карточки».</p>
                  </div>
                ) : (
                  <div className="food-portion" key={i}>
                    <FoodPortion item={a} title={a.card?.name || a.title || a.name}
                      onSettings={a.card && (() => configure(a.card))}
                      onCount={(count) => list(changeCount(items, i, count))}
                      onGrams={(g) => list(items.map((x, j) =>
                        i === j ? { ...x, estimated: false, g } : x))}
                    />
                    {a.card?.recipe && <small>Моё блюдо</small>}
                    {(a.mode === "custom" || (a.pieces != null && !a.card?.pieceWeight)) && (
                      <UnitFields name={a.title} unit={a.unit ?? "grams"} weight={a.pieceWeight}
                        onChange={(unit, weight) => list(configurePortion(items, a.title, unit, weight))} />
                    )}
                    {a.mode === "pending" && (
                      <p>Выберите продукт из подсказок.</p>
                    )}
                    {a.mode === "custom" && (
                      <>
                        <p>Нет в справочнике, укажите КБЖУ на 100 грамм</p>
                        <NutritionFields
                          item={a}
                          onEdit={(field, raw) => list(editNutrition(items, i, field, raw))}
                        />
                      </>
                    )}
                  </div>
                ))}
                <b>≈ {total(items)[0]} ккал</b>
              </>
            ) : (
              <input
                name="exercise"
                autoFocus
                required
                placeholder="Например, приседания"
              />
            )}
            <button
              className="primary submit"
              disabled={modal === "food" && (!items.length || items.some((x) => x.mode === "pending" || x.mode === "hidden" || (x.card?.recipe && x.g < 0.1)))}
            >
              <Check />
              {!book ? "Открыть дневник" : modal === "food" && items.some((x) => x.pieces != null)
                ? "Добавить в дневник" : "Сохранить"}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}

function FoodInput({
  days,
  custom,
  items,
  change,
}: {
  days: Book["days"];
  custom?: Product[];
  items: FoodDraft[];
  change: (a: FoodDraft[]) => void;
}) {
  const [typed, write] = state(""),
    [index, select] = state(0),
    [caret, setCaret] = state<number | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const selection = React.useRef<number | null>(null);
  React.useLayoutEffect(() => {
    if (selection.current === null) return;
    input.current?.setSelectionRange(selection.current, selection.current);
    selection.current = null;
  });
  const cleared = React.useRef<FoodDraft[]>([]);
  const products = React.useMemo(() => catalog(custom), [custom]);
  const counts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const day of Object.values(days))
      for (const item of day.food) {
        const name = productKey(foodParts(item.name, products)[0]?.title ?? item.name);
        map.set(name, (map.get(name) || 0) + 1);
      }
    return map;
  }, [days, products]);
  const frequent = React.useMemo(() => {
    const lookup = productLookup(custom);
    const available = new Map([...products.values()].filter((p) => !p.hidden).map((p) => [cardId(p), p]));
    const usage = new Map<string, { count: number; latest: string }>();
    for (const [date, day] of Object.entries(days)) {
      for (const item of day.food) {
        const id = lookup.identify(item);
        if (!id || !available.has(id)) continue;
        const stat = usage.get(id);
        usage.set(id, { count: (stat?.count ?? 0) + 1, latest: stat && stat.latest > date ? stat.latest : date });
      }
    }
    return [...usage].sort(([idA, a], [idB, b]) => b.count - a.count ||
      b.latest.localeCompare(a.latest) || available.get(idA)!.name.localeCompare(available.get(idB)!.name, "ru"))
      .slice(0, 5).map(([id]) => available.get(id)!);
  }, [custom, days, products]);
  const value = items[0]?.original ?? typed;
  const parts = foodParts(value, products);
  const active = parts.findIndex((part) =>
    caret !== null && caret >= part.start && caret <= part.end,
  );
  const part = parts[active];
  const query = productKey(part?.title ?? "");
  const showFrequent = caret !== null && !value.trim() && !items.length;
  const matches = showFrequent ? frequent : items[active]?.mode !== "selected" &&
    !(part?.measure.kind && items[active]?.card)
    ? matchingKeys(products, query)
        .sort((a, b) => Number(b === query) - Number(a === query) ||
          (counts.get(b) || 0) - (counts.get(a) || 0))
        .slice(0, 5)
        .map((key) => products.get(key)!)
    : [];
  const activeOption = Math.min(index, Math.max(0, matches.length - 1));

  function search(position: number | null) {
    setCaret(position);
    select(0);
  }
  function update(next: string, position: number | null) {
    // Полное удаление названия при замене текста не должно обнулять вес.
    if (!next.trim() && items.length === 1)
      cleared.current = [{ ...items[0], text: "", v: [] }];
    change(editFood(next, items.length ? items : cleared.current, products, undefined, position ?? next.length));
    if (next.trim()) cleared.current = [];
    write(next);
    search(position);
  }
  function choose(product: Product) {
    if (showFrequent) {
      change(editFood(product.name, [], products, { index: 0, product }));
      write(product.name);
      search(null);
      input.current?.focus();
      selection.current = product.name.length;
      return;
    }
    // Сохраняем введённую форму слова («с сыром»), а в записи — название карточки.
    const keepForm = !products.has(query) && instrumentalKeys(query).includes(productKey(product.name));
    const title = keepForm ? part.title : product.name;
    const next = value.slice(0, part.at) + title +
      value.slice(part.at + part.title.length);
    change(editFood(next, items, products, { index: active, product }));
    write(next);
    search(null);
    input.current?.focus();
    selection.current = part.at + title.length;
  }
  return (
    <>
      <input
        ref={input}
        value={value}
        role="combobox"
        aria-label="Продукты"
        aria-autocomplete="list"
        aria-expanded={!!matches.length}
        aria-controls="food-list"
        aria-activedescendant={matches.length ? "food-list-" + activeOption : undefined}
        autoComplete="off"
        autoFocus
        required
        placeholder="Например, яблоко, 150 г макарон"
        onBlur={(e) => {
          // Не сдвигаем кнопку формы между нажатием и отпусканием мыши.
          if (!(e.relatedTarget instanceof HTMLButtonElement)) search(null);
        }}
        onClick={(e) => search(e.currentTarget.selectionStart)}
        onFocus={(e) => search(e.currentTarget.selectionStart)}
        onChange={(e) => update(e.target.value, e.target.selectionStart)}
        onKeyUp={(e) => {
          if (["Home", "End", "ArrowLeft", "ArrowRight"].includes(e.key))
            search(e.currentTarget.selectionStart);
        }}
        onKeyDown={(e) => {
          if (!matches.length || e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            choose(matches[activeOption]);
          } else if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            select(
              (activeOption + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
                matches.length,
            );
          } else if (e.key === "Escape") search(null);
        }}
      />
      <ProductSuggestions id="food-list" matches={matches} active={activeOption} onPick={choose}
        label={showFrequent ? "Часто добавляете" : undefined} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

function WeightProgress({
  start,
  goal,
  weight,
}: {
  start: string;
  goal: string;
  weight: string;
}) {
  if (!(+weight > 0)) return null;
  const delta = Math.round(+weight * 10) - Math.round(+start * 10);
  const target = Math.round(+goal * 10) - Math.round(+start * 10);
  const kg = (n: number) => (Math.abs(n) / 10).toLocaleString("ru-RU") + " кг";
  const reached = target !== 0 && delta / target >= 1;
  const message = !delta
    ? "Вес на старте"
    : delta < 0
      ? "На " + kg(delta) + " меньше, чем на старте"
      : "На " + kg(delta) + " больше, чем на старте";
  return (
    <div className="weight-progress">
      <div>{delta === 0 ? "Стартовый вес" : message}</div>
      {target !== 0 && (
        <>
          <span>
            {reached ? "Цель достигнута!" : "До цели " + kg(target - delta)}
          </span>
          <progress
            aria-label="Прогресс к цели по весу"
            value={Math.max(0, Math.min(1, delta / target))}
            max={1}
          />
        </>
      )}
    </div>
  );
}
