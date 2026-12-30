import type { Item } from "./food";
import { isDailySummary, isSummarySettings, type DailySummary, type SummarySettings } from "./summaryModel";
import { isActivitySummary, isActivitySummarySettings, type ActivitySummary, type ActivitySummarySettings } from "./activitySummaryModel";
import { cardId, productKey, type Product } from "./foodEditor";

export const diaryKey = "quiet-day-v1";
export const backupKey = "quiet-day-before-import";
export const backupFormat = "quiet-day-backup";
export const maxBackupBytes = 20 * 1024 * 1024;

export type Day = {
  food: Item[];
  dailySummary?: DailySummary;
  activitySummary?: ActivitySummary;
  note: string;
  weight: string;
  steps: string;
  reps: Record<string, string>;
  exerciseSets?: Record<string, number[]>;
  completed?: string[];
  names: string[];
};

export type Book = {
  products?: Product[];
  summarySettings?: SummarySettings;
  activitySummarySettings?: ActivitySummarySettings;
  start: string;
  initial: string;
  target: string;
  kcal: string;
  goal: string;
  names: string[];
  plannedReps?: Day["reps"];
  days: Record<string, Day>;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
const isMap = (v: unknown) => isObject(v) && Object.values(v).every(isText);
const isExerciseSets = (v: unknown) => isObject(v) && Object.values(v).every(sets =>
  Array.isArray(sets) && sets.length > 0 && sets.every(n => Number.isSafeInteger(n) && n > 0)
  && Number.isSafeInteger(sets.reduce((sum, n) => sum + n, 0)));
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isNutrition = (v: unknown) => Array.isArray(v) && (v.length === 0 || v.length === 4) && v.every(isNumber);
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const isDate = (v: unknown): v is string => {
  if (!isText(v) || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v))) return false;
  return new Date(v).toISOString().slice(0, 10) === v;
};

function isRecipe(v: unknown) {
  return isObject(v) && isNumber(v.cookedWeight) && v.cookedWeight >= 0.1 &&
    optional(v.weightMode, (mode) => mode === "auto" || mode === "manual") &&
    Array.isArray(v.ingredients) && v.ingredients.length > 0 && v.ingredients.every((p) =>
      isObject(p) && isText(p.name) && !!p.name.trim() && isNumber(p.g) && p.g >= 0.1 &&
      isNutrition(p.v) && (p.v as number[]).length === 4 &&
      (p.pieces === undefined ? p.pieceWeight === undefined :
        isNumber(p.pieces) && Number.isInteger(p.pieces) && p.pieces > 0 &&
        isNumber(p.pieceWeight) && p.pieceWeight > 0));
}

function isProduct(v: unknown) {
  return isObject(v) && isText(v.name) && !!v.name.trim() && isNutrition(v.v) &&
    optional(v.id, isText) && optional(v.pieceWeight, isNumber) && optional(v.recipe, isRecipe) && optional(v.hidden, (hidden) => hidden === true) &&
    (v.recipe === undefined || ((v.v as number[]).length === 4 && v.unit !== "pieces")) &&
    optional(v.unit, (unit) => unit === "grams" || unit === "pieces");
}

function isPortion(v: unknown) {
  return isObject(v) && isText(v.name) && !!v.name.trim() && isNutrition(v.v) && isNumber(v.g) &&
    optional(v.id, isText) && optional(v.productId, isText) && optional(v.original, isText) &&
    optional(v.estimated, (x) => typeof x === "boolean") &&
    optional(v.pieces, isNumber) && optional(v.pieceWeight, isNumber) &&
    optional(v.meal, (meal) => meal === "breakfast" || meal === "lunch" || meal === "dinner");
}

function isDay(v: unknown) {
  return isObject(v) && Array.isArray(v.food) && v.food.every(isPortion) &&
    isText(v.note) && isText(v.weight) && isText(v.steps) &&
    isList(v.names) && isMap(v.reps) && optional(v.exerciseSets, isExerciseSets) && optional(v.completed, isList) && optional(v.dailySummary, isDailySummary) && optional(v.activitySummary, isActivitySummary);
}

function isBook(v: unknown): v is Book {
  return isObject(v) && isDate(v.start) && isText(v.initial) && isText(v.target) &&
    isText(v.kcal) && isText(v.goal) && isList(v.names) && optional(v.plannedReps, isMap) &&
    optional(v.products, (p) => Array.isArray(p) && p.every(isProduct)) && optional(v.summarySettings, isSummarySettings) && optional(v.activitySummarySettings, isActivitySummarySettings) &&
    isObject(v.days) && Object.entries(v.days).every(([day, value]) => isDate(day) && isDay(value));
}

export function readBackup(source: string): Book {
  let payload: unknown;
  try {
    payload = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Не удалось прочитать JSON. Выберите файл резервной копии.");
  }
  if (isObject(payload) && Object.hasOwn(payload, "format")) {
    if (payload.format !== backupFormat) throw new Error("Это не файл «Тихого дня».");
    if (payload.version !== 1) throw new Error("Эта версия файла не поддерживается. Обновите дневник.");
    payload = payload.book;
  }
  if (!isBook(payload)) throw new Error("В файле повреждены или отсутствуют данные дневника.");
  return payload;
}

export function formatBackup(book: Book) {
  return JSON.stringify({ format: backupFormat, version: 1, exportedAt: new Date().toISOString(), book });
}

export function restorePlan(current: Book, incoming: Book) {
  const dates: string[] = [];
  const cards = new Set<string>();
  const days = { ...current.days };
  const products = [...(current.products ?? [])];
  let newDays = 0, newProducts = 0;
  for (const [date, day] of Object.entries(incoming.days)) {
    if (!Object.hasOwn(days, date)) {
      days[date] = day;
      newDays++;
    } else if (!same(days[date], day)) dates.push(date);
  }
  // Имя проверяется только на коллизию. Совпадающие порции не склеиваются.
  const byId = new Map<string, Product[]>();
  const byName = new Map<string, Product[]>();
  const register = (map: Map<string, Product[]>, key: string, p: Product) =>
    map.set(key, [...(map.get(key) ?? []), p]);
  const index = (p: Product) => {
    register(byId, cardId(p), p);
    register(byName, productKey(p.name), p);
  };
  products.forEach(index);
  for (const p of incoming.products ?? []) {
    const matches = new Set([...(byId.get(cardId(p)) ?? []), ...(byName.get(productKey(p.name)) ?? [])]);
    if (matches.size === 1 && same([...matches][0], p)) continue;
    if (matches.size) { cards.add(p.name); continue; }
    products.push(p);
    index(p);
    newProducts++;
  }
  return {
    dates: dates.sort(), cards: [...cards], newDays, newProducts,
    book: { ...current, days, ...(newProducts ? { products } : {}) },
  };
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}
