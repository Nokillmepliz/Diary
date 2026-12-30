import { readBackup, type Book, type Day } from "./backup";
import type { Item } from "./food";
import { cardId, type Product } from "./foodEditor";

const settings = ["start", "initial", "target", "kcal", "goal", "names", "plannedReps", "summarySettings", "activitySummarySettings"] as const;
const fields = ["note", "weight", "steps", "reps", "exerciseSets", "completed", "names", "dailySummary", "activitySummary"] as const;
type Path = ["s", typeof settings[number]] | ["p", string] |
  ["d", string, typeof fields[number]] | ["f", string, string] | ["o", string];
export type Op = { id: string; key: string; parents: string[]; value: unknown; at: number; device: string };
export type Batch = { format: 1; id: string; ops: Op[] };
export type Conflict = { key: string; options: Op[] };
export type Journal = { book: Book | null; ops: Op[]; pending: string[]; files: string[];
  upload?: { driveId: string; batch: Batch }; syncedAt?: number };

export const emptyJournal = (): Journal => ({ book: null, ops: [], pending: [], files: [] });
const keyOf = (path: Path): string => JSON.stringify(path);
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const date = (x: unknown): x is string => text(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);
function parsePath(raw: string): Path {
  const x: unknown = JSON.parse(raw);
  if (!Array.isArray(x) || !x.every(text)) throw new Error("Повреждён ключ изменения.");
  if ((x[0] === "s" && x.length === 2 && settings.includes(x[1] as never)) ||
      (x[0] === "p" && x.length === 2) ||
      (x[0] === "d" && x.length === 3 && date(x[1]) && fields.includes(x[2] as never)) ||
      (x[0] === "f" && x.length === 3 && date(x[1])) ||
      (x[0] === "o" && x.length === 2 && date(x[1]))) return x as Path;
  throw new Error("Неизвестный тип изменения.");
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => same(v,b[i]));
  if (!object(a) || !object(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && same(a[k],b[k]));
}

export function prepareBook(book: Book): Book {
  return { ...book, days: Object.fromEntries(Object.entries(book.days).map(([date, d]) => {
    const ids = new Set<string>();
    const food = d.food.map(item => {
      const id = item.id && !ids.has(item.id) ? item.id : crypto.randomUUID();
      ids.add(id);
      return item.id === id ? item : { ...item, id };
    });
    return [date, { ...d, food }];
  })) };
}

function flatten(book: Book | null) {
  const out = new Map<string, unknown>();
  if (!book) return out;
  for (const f of settings) if (book[f] !== undefined) out.set(keyOf(["s",f]),book[f]);
  for (const p of book.products ?? []) out.set(keyOf(["p",cardId(p)]),p);
  for (const [date,d] of Object.entries(book.days)) {
    for (const f of fields) if (d[f] !== undefined) out.set(keyOf(["d",date,f]),d[f]);
    for (const item of d.food) out.set(keyOf(["f",date,item.id!]),item);
    if (d.food.length) out.set(keyOf(["o",date]),d.food.map(x => x.id));
  }
  return out;
}

function orderNeedsEdit(before: string[], after: string[]) {
  const old = new Set(before), next = new Set(after);
  const added = after.filter(id => !old.has(id));
  return !before.length ? false :
    !same([...before.filter(id => next.has(id)), ...added], after);
}

function heads(ops: Op[]) {
  const byId = new Map(ops.map(o => [o.id,o]));
  const dead = new Set<string>();
  for (const o of ops) for (const p of o.parents) {
    const parent = byId.get(p);
    if (!parent || parent.key !== o.key || p === o.id) throw new Error("Неполная история изменений.");
    dead.add(p);
  }
  const out = new Map<string, Op[]>();
  const allKeys = new Set(ops.map(o => o.key));
  for (const o of ops) if (!dead.has(o.id)) {
    let list = out.get(o.key);
    if (!list) out.set(o.key, list = []);
    list.push(o);
  }
  if (out.size !== allKeys.size) throw new Error("Повреждена история изменений.");
  return out;
}

const compare = (a: Op,b: Op) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function materialize(ops: Op[]): { book: Book | null; conflicts: Conflict[] } {
  if (!ops.length) return { book: null, conflicts: [] };
  const b: Record<string, unknown> = {};
  const days = new Map<string, Day>();
  const products: Product[] = [];
  const order = new Map<string, string[]>();
  const food = new Map<string, { item: Item; first: Op }[]>();
  const conflicts: Conflict[] = [];
  const first = new Map<string, Op>();
  for (const op of ops) if (op.value !== null && (!first.has(op.key) || compare(op,first.get(op.key)!) < 0)) first.set(op.key,op);

  const getDay = (date: string) => {
    let d = days.get(date);
    if (!d) days.set(date, d = { food: [], note: "", weight: "", steps: "", reps: {}, names: [] });
    return d;
  };
  for (const [key, active] of heads(ops)) {
    const paths = parsePath(key);
    active.sort(compare);
    const distinct = active.filter((x,i) => !active.slice(0,i).some(y => same(x.value,y.value)));
    if (distinct.length > 1) conflicts.push({ key, options: distinct });
    // Разные варианты сохраняются; до решения обе копии показывают одинаковый временный вариант.
    const chosen = active.findLast(o => o.value !== null) ?? active.at(-1)!;
    const value = chosen.value;
    if (value === null) continue;
    if (paths[0] === "s") b[paths[1]] = value;
    if (paths[0] === "p") products.push(value as Product);
    if (paths[0] === "d") Object.assign(getDay(paths[1]), { [paths[2]]: value });
    if (paths[0] === "o") {
      if (!Array.isArray(value) || !value.every(text)) throw new Error("Повреждён порядок порций.");
      order.set(paths[1], value);
    }
    if (paths[0] === "f") {
      if (!object(value) || value.id !== paths[2]) throw new Error("Повреждена порция.");
      getDay(paths[1]);
      let list = food.get(paths[1]);
      if (!list) food.set(paths[1],list = []);
      list.push({ item: value as Item, first: first.get(key)! });
    }
  }
  products.sort((a,b) => cardId(a) < cardId(b) ? -1 : cardId(a) > cardId(b) ? 1 : 0);
  for (const [date,d] of days) {
    const ranks = new Map((order.get(date) ?? []).map((id,i) => [id,i]));
    d.food = (food.get(date) ?? []).sort((a,b) =>
      (ranks.get(a.item.id!) ?? Infinity) - (ranks.get(b.item.id!) ?? Infinity) ||
      compare(a.first,b.first)).map(x => x.item);
  }
  b.days = Object.fromEntries(days);
  if (products.length) b.products = products;
  const book = readBackup(JSON.stringify(b));
  return { book, conflicts: conflicts.sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0) };
}

let lastStamp = 0;
function revision(key: string,value: unknown, parents: Op[],device: string): Op {
  return { key, value, id: crypto.randomUUID(), parents: parents.map(x => x.id), at: lastStamp = Math.max(lastStamp + 1, Date.now()), device };
}

export function change(j: Journal, book: Book, device: string, initialImport = false): Journal {
  const next = prepareBook(book);
  // При первом объединении отсутствие записи в этом экземпляре не означает удаление.
  const before = flatten(initialImport ? null : j.book), after = flatten(next);
  const active = heads(j.ops);
  const ops: Op[] = [];
  for (const key of new Set([...before.keys(),...after.keys()])) {
    const old = before.get(key) ?? null, value = after.get(key) ?? null;
    if (same(old,value)) continue;
    if (key.startsWith('["o",') && !initialImport && !orderNeedsEdit((old ?? []) as string[], (value ?? []) as string[]) &&
        (j.ops.some(o => o.key === key) || old === null)) {
      // Добавление в конец и удаление строки не конфликтуют с добавлением на другом устройстве.
      if (value === null && active.has(key)) ops.push(revision(key,null,active.get(key)!,device));
      continue;
    }
    if (initialImport && key.startsWith('["o",') && active.has(key)) continue;
    const variants = active.get(key) ?? [];
    if (!initialImport && variants.some(o => !same(o.value,variants[0].value)))
      throw new Error("Сначала выберите вариант записи в настройках синхронизации.");
    ops.push(revision(key,value,initialImport ? [] : variants,device));
  }
  if (!ops.length) return j;
  const merged = [...j.ops,...ops];
  return { ...j, book: materialize(merged).book, ops: merged, pending: [...j.pending,...ops.map(o => o.id)] };
}

export function resolveConflict(j: Journal, key: string, id: string, device: string): Journal {
  const current = heads(j.ops).get(key);
  const chosen = current?.find(o => o.id === id);
  if (!current || !chosen || current.every(o => same(o.value,chosen.value))) throw new Error("Варианты изменились. Откройте конфликт снова.");
  const op = revision(key,chosen.value,current,device);
  const ops = [...j.ops,op];
  return { ...j, ops, book: materialize(ops).book, pending: [...j.pending,op.id] };
}

export function readBatch(x: unknown): Batch {
  if (!object(x) || x.format !== 1 || !text(x.id) || !Array.isArray(x.ops) || !x.ops.length) throw new Error("Неподдерживаемый файл изменений.");
  for (const o of x.ops) {
    if (!object(o) || !text(o.id) || !text(o.key) || !Number.isFinite(o.at) || !text(o.device) ||
        !Array.isArray(o.parents) || !o.parents.every(text) || !Object.hasOwn(o,"value")) throw new Error("Повреждён файл изменений.");
    if (keyOf(parsePath(o.key)) !== o.key) throw new Error("Неверный ключ изменения.");
  }
  return x as unknown as Batch;
}

export function receive(j: Journal, incoming: { id: string; batch: Batch }[]): Journal {
  if (!incoming.length) return j;
  const all = new Map(j.ops.map(o => [o.id,o]));
  const seen = new Set<string>();
  for (const f of incoming) for (const o of f.batch.ops) {
    const previous = all.get(o.id);
    if (previous && !same(previous,o)) throw new Error("Два разных изменения имеют одинаковый ID.");
    all.set(o.id,o);
    seen.add(o.id);
  }
  const ops = [...all.values()];
  return { ...j, ops, book: materialize(ops).book, pending: j.pending.filter(id => !seen.has(id)),
    files: [...new Set([...j.files,...incoming.map(f => f.id)])] };
}

export function conflictTitle(key: string) {
  const p = parsePath(key);
  if (p[0] === "s") return "Настройки: " + ({start:"начало",initial:"начальный вес",target:"цель веса",kcal:"калории",goal:"цель шагов",names:"упражнения",plannedReps:"план повторов",summarySettings:"итоги дня",activitySummarySettings:"итоги активности"}[p[1]]);
  if (p[0] === "p") return "Карточка продукта";
  if (p[0] === "o") return p[1] + " · порядок еды";
  if (p[0] === "f") return p[1] + " · порция";
  return p[1] + " · " + ({note:"заметка",weight:"вес",steps:"шаги",reps:"повторы",exerciseSets:"подходы",names:"упражнения",completed:"отметки",dailySummary:"итог дня",activitySummary:"итог активности"}[p[2]]);
}
