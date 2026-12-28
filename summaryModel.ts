import type { Book } from "./backup";
import type { Item } from "./food";

// Stored in the existing personal diary. No AI or network request is performed here.
export const summaryTones = [
  ["soft", "Мягкий", "Поддержка и бережные формулировки."],
  ["balanced", "Сбалансированный", "Поддержка и конкретные замечания."],
  ["direct", "Прямой", "Коротко и по существу."],
  ["plain", "Без прикрас", "Прямота с юмором, без оскорблений и унижения."],
] as const;
export type SummaryTone = typeof summaryTones[number][0];
export type SummarySettings = { enabled: boolean; tone: SummaryTone };
export type SummaryDraft = { good: string; observations: string; advice: string; status: "ready" | "limited" };
export type DailySummary = SummaryDraft & { generatedAt: string; tone: SummaryTone; sourceSignature: string };

export const defaultSummarySettings: SummarySettings = { enabled: false, tone: "soft" };
export const summaryTextLimit = 2000;
// Keep the stored schema compatible with 1.29.0 clients: the explicit
// no-advice phrase is valid legacy text, but does not create an empty rubric.
export const noAdviceText = "Дополнительных рекомендаций нет.";
export const hasSummaryAdvice = (value:string)=>!!value.trim()&&value.trim()!==noAdviceText;
export const isSummaryTone = (v: unknown): v is SummaryTone => summaryTones.some(([tone]) => tone === v);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const summaryText = (v: unknown): v is string => typeof v === "string" && v.length <= summaryTextLimit;
export const isSummarySettings = (v: unknown): v is SummarySettings =>
  record(v) && typeof v.enabled === "boolean" && isSummaryTone(v.tone) &&
  Object.keys(v).every(k => k === "enabled" || k === "tone");
export function isDailySummary(v: unknown): v is DailySummary {
  if (!record(v) || (v.status !== "ready" && v.status !== "limited") ||
      !isSummaryTone(v.tone) || typeof v.generatedAt !== "string" ||
      !Number.isFinite(Date.parse(v.generatedAt)) ||
      new Date(v.generatedAt).toISOString() !== v.generatedAt ||
      typeof v.sourceSignature !== "string" || !/^[0-9a-f]{16}$/.test(v.sourceSignature) ||
      !summaryText(v.good) || !summaryText(v.observations) || !summaryText(v.advice) ||
      !v.advice.trim() || ![v.good, v.observations].some(x => x.trim())) return false;
  return Object.keys(v).every(k => ["status","tone","generatedAt","sourceSignature","good","observations","advice"].includes(k));
}

export function completePortion(item: Item) {
  return Number.isFinite(item.g) && item.g > 0 && item.v?.length === 4 &&
    item.v.every(n => Number.isFinite(n) && n >= 0);
}

// A report concerns the recorded portions, not a claim that the person ate nothing else.
// Reordering portions does not invalidate it, but a change of quantities, name, group,
// nutrition values or calorie goal does. This canonical string never leaves the browser.
export function summaryInput(book: Book, date: string) {
  const food = book.days[date]?.food ?? [];
  const entries = food.map(x => JSON.stringify([x.name, x.g, x.v ?? [], x.meal ?? "", !!x.estimated])).sort();
  const canonical = JSON.stringify([book.kcal, entries]);
  // Non-security fingerprint; exact canonical data is also compared before a save.
  let hash = 0xcbf29ce484222325n;
  for (let i=0; i<canonical.length; i++) {
    hash ^= BigInt(canonical.charCodeAt(i));
    hash = BigInt.asUintN(64,hash * 0x100000001b3n);
  }
  return { canonical, signature:hash.toString(16).padStart(16,"0"), count:food.length,
    incomplete:food.filter(x => !completePortion(x)).length,
    approximate:food.filter(x => x.estimated).length };
}

export function makeDailySummary(draft: SummaryDraft, settings: SummarySettings, input: ReturnType<typeof summaryInput>, now = new Date()): DailySummary {
  const value: DailySummary = { good:draft.good.trim(), observations:draft.observations.trim(),
    advice:draft.advice.trim() || noAdviceText, status:input.incomplete ? "limited" : draft.status,
    generatedAt:now.toISOString(), tone:settings.tone, sourceSignature:input.signature };
  if (!settings.enabled || !input.count || !isDailySummary(value))
    throw new Error("Заполните содержательный итог по записанному питанию.");
  return value;
}
