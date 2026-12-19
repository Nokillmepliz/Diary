import { foodSeparator, parse, quantity, type Item } from "./food";

export type Product = { name: string; v: number[] };
export const foodKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

const choices =
  "Яблоко|Банан|Гречка|Картошка|Картофель|Картофель фри|Каша|Овсянка|Макароны|Спагетти|Рис|Яйцо|Майонез|Куриная грудка|Куриная ножка|Грудка|Минтай|Лосось|Рыба|Говядина|Свинина|Творог|Сметана|Сыр|Молоко|Кефир|Йогурт|Огурец|Помидор|Кабачок|Перец|Хлеб|Масло|Сахар|Кофе|Чай|Вода|Шоколад|Орехи|Суп|Борщ|Салат|Котлета";
const builtins = choices.split("|").map((name) => ({ name, v: parse(name)[0].v }));

export function catalog(custom: Product[] = []) {
  return new Map([...custom, ...builtins].map((p) => [foodKey(p.name), p]));
}

export function matchingKeys(products: Map<string, Product>, query: string) {
  if (!query) return [];
  return [...products.keys()].filter((key) =>
    key.startsWith(query) || key.includes(" " + query),
  );
}

export type FoodDraft = Item & {
  title: string;
  // Текст формы хранится только до сохранения. Пустые ккал означают авторасчёт.
  nutrition?: string[];
  // После выбора больше не применяем эвристику распознавания к этой позиции.
  requiresChoice?: boolean;
  text: string;
  mode: "auto" | "selected" | "pending" | "custom";
};

export function editNutrition(items: FoodDraft[], index: number, field: number, raw: string) {
  const current = items[index];
  const nutrition = current.nutrition?.slice() ?? ["", "", "", ""];
  nutrition[field] = raw;
  const v: number[] = [];
  nutrition.forEach((text, i) => {
    const n = Number(text.replace(",", "."));
    if (text && Number.isFinite(n) && n >= 0) v[i] = n;
  });
  const [, protein, fat, carbs] = v;
  if (!nutrition[0] && [protein, fat, carbs].every(Number.isFinite)) {
    v[0] = Number((4 * protein + 9 * fat + 4 * carbs).toFixed(6));
  }
  return items.map((item) =>
    item.mode === "custom" && foodKey(item.title) === foodKey(current.title)
      ? { ...item, nutrition, v }
      : item,
  );
}

// Подсказка заменяет только название в текущей части строки, оставляя
// количество, разделители и соседние продукты на месте.
export function foodParts(raw: string) {
  const parts: { start: number; end: number; at: number; title: string; text: string }[] = [];
  let start = 0;
  function add(end: number) {
    const text = raw.slice(start, end);
    if (!text.trim()) return;
    const name = text.trim();
    const measure = name.match(quantity);
    const prefix = measure?.index === 0
      ? measure[0]
      : name.match(/^\d+(?:[.,]\d+)?\s+/)?.[0] ?? "";
    const suffix = measure && name.endsWith(measure[0]) && !prefix ? measure[0] : "";
    const title = name.slice(prefix.length, name.length - suffix.length).trim();
    const at = start + text.indexOf(name) + name.indexOf(title, prefix.length);
    parts.push({ start, end, at, title, text });
  }
  for (const match of raw.matchAll(foodSeparator)) {
    add(match.index);
    start = match.index + match[0].length;
  }
  add(raw.length);
  return parts;
}

export function editFood(
  raw: string,
  previous: FoodDraft[],
  products: Map<string, Product>,
  choice?: { index: number; product: Product },
): FoodDraft[] {
  const parts = foodParts(raw);
  const parsed = parse(raw);
  // При вставке или удалении целой позиции сохраняем неизменный хвост списка.
  let tail = 0;
  while (
    tail < Math.min(parsed.length, previous.length) &&
    parsed[parsed.length - 1 - tail].name === previous[previous.length - 1 - tail].name
  ) tail++;
  return parsed.map((item, i) => {
    const { title, text } = parts[i];
    const old = i >= parsed.length - tail
      ? previous[i + previous.length - parsed.length]
      : i < previous.length - tail ? previous[i] : undefined;
    const chosen = choice?.index === i ? choice.product : undefined;
    const requiresChoice = old?.requiresChoice || old?.mode === "selected" ||
      (old?.mode === "custom" && old.v.length > 0);
    const draft = { ...item, title, text, requiresChoice };
    const sameMeasure = old?.name.match(quantity)?.[0] === item.name.match(quantity)?.[0];
    if (old && (requiresChoice || !old.estimated) && (item.estimated || sameMeasure)) {
      draft.g = old.g;
      draft.estimated = old.estimated;
    }
    if (chosen) return { ...draft, mode: "selected", v: chosen.v };
    if (old && (old.text === text || (old.title === title && !sameMeasure)))
      return { ...draft, mode: old.mode, v: old.v, nutrition: old.nutrition };

    const key = foodKey(title);
    if (requiresChoice) {
      const found = matchingKeys(products, key).length > 0;
      return { ...draft, mode: found ? "pending" : "custom", v: [] };
    }
    const exact = products.get(key);
    if (exact) return { ...draft, mode: "auto", v: exact.v };
    return { ...draft, mode: item.v.length ? "auto" : "custom" };
  });
}

export function saveFood(items: FoodDraft[], custom: Product[] = []) {
  const products = catalog(custom);
  const additions: Product[] = [];
  const food = items.map(({ title, mode, name, g, v, original, estimated }) => {
    const key = foodKey(title);
    if (mode === "custom" && key && !products.has(key)) {
      const card = { name: title, v };
      additions.push(card);
      products.set(key, card);
    }
    return { name, g, v, original, estimated };
  });
  return { food, products: custom.concat(additions) };
}
