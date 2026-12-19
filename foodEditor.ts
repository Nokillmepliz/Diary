import { eggWeight, foodSeparator, parseItem, readAmount, type Item } from "./food";

export type Unit = "grams" | "pieces";
export type Product = { name: string; v: number[]; unit?: Unit; pieceWeight?: number };
export const foodKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
export function productKey(name: string) {
  const key = foodKey(name);
  return /^(яйц[аоу]|яиц|яйцом|яйцами)$/.test(key) ? "яйцо" : key;
}

const choices =
  "Яблоко|Банан|Гречка|Картошка|Картофель|Картофель фри|Каша|Овсянка|Макароны|Спагетти|Рис|Яйцо|Майонез|Куриная грудка|Куриная ножка|Грудка|Минтай|Лосось|Рыба|Говядина|Свинина|Творог|Сметана|Сыр|Молоко|Кефир|Йогурт|Огурец|Помидор|Кабачок|Перец|Хлеб|Масло|Сахар|Кофе|Чай|Вода|Шоколад|Орехи|Суп|Борщ|Салат|Котлета";
const builtins = choices.split("|").map((name): Product => ({
  name, v: parseItem(name).v,
  ...(name === "Яйцо" ? { unit: "pieces", pieceWeight: eggWeight } : {}),
}));

export function catalog(custom: Product[] = []) {
  return new Map([...builtins, ...custom].map((p) => [productKey(p.name), p]));
}

export function upsertProduct(custom: Product[] = [], card: Product) {
  return [...custom.filter((p) => productKey(p.name) !== productKey(card.name)), card];
}

export function matchingKeys(products: Map<string, Product>, query: string) {
  if (!query) return [];
  return [...products.keys()].filter((key) =>
    key.startsWith(query) || key.includes(" " + query),
  );
}

export type FoodDraft = Item & {
  title: string;
  card?: Product;
  unit?: Unit;
  measure: ReturnType<typeof readAmount>;
  // Текст формы хранится только до сохранения. Пустые ккал означают авторасчёт.
  nutrition?: string[];
  // После выбора больше не применяем эвристику распознавания к этой позиции.
  requiresChoice?: boolean;
  start: number;
  text: string;
  mode: "auto" | "selected" | "pending" | "custom";
};

export function countPortion<T extends Item>(item: T, pieces: number, pieceWeight: number) {
  const g = pieces > 0 ? Number((pieces * pieceWeight).toFixed(6)) : 0;
  return { ...item, pieces, pieceWeight, g, estimated: false };
}

// Явный вес относится только к этой порции. Настройки карточки не меняются.
function applyUnit(item: FoodDraft, unit: Unit, pieceWeight = 0): FoodDraft {
  const { kind, amount } = item.measure;
  const next = { ...item, unit, pieces: undefined, pieceWeight: undefined };
  if (kind === "grams") return { ...next, pieceWeight: unit === "pieces" ? pieceWeight : undefined };
  if (unit === "pieces") return countPortion(next, item.pieces ?? amount ?? 1, pieceWeight);
  return next;
}

// Правка счётчика или смена единицы не должна менять разделители и соседние порции.
function writeAmount(items: FoodDraft[], index: number, amount: string) {
  const current = items[index];
  const raw = current.original ?? "";
  const name = (current.card?.name ?? current.title) + " " + amount;
  const text = current.text.replace(current.text.trim(), () => name);
  const shift = text.length - current.text.length;
  const original = raw.slice(0, current.start) + text + raw.slice(current.start + current.text.length);
  return items.map((item, i) => i === index
    ? { ...item, name, text, original, measure: readAmount(name) }
    : { ...item, original, start: item.start + (i > index ? shift : 0) });
}

export function configurePortion(items: FoodDraft[], name: string, unit: Unit, weight = 0, card?: Product) {
  const key = productKey(name);
  let next = items.map((item) => {
    if (productKey(item.title) !== key || item.mode === "pending") return item;
    return applyUnit(card ? { ...item, card, mode: "selected" } : item, unit, weight);
  });
  items.forEach((item, i) => {
    if (item.pieces != null && next[i].pieces == null && item.measure.kind)
      next = writeAmount(next, i, next[i].g + " г");
  });
  return next;
}

export function changeCount(items: FoodDraft[], index: number, count: number) {
  const current = items[index];
  const next = items.slice();
  next[index] = countPortion(current, count, current.pieceWeight ?? 0);
  return Number.isInteger(count) && count > 0 ? writeAmount(next, index, count + " шт") : next;
}

export type Nutrition = Pick<FoodDraft, "v" | "nutrition">;

export function changeNutrient(current: Nutrition, field: number, raw: string) {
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
  return { nutrition, v };
}

export function editNutrition(items: FoodDraft[], index: number, field: number, raw: string) {
  const current = items[index];
  const values = changeNutrient(current, field, raw);
  return items.map((item) =>
    item.mode === "custom" && foodKey(item.title) === foodKey(current.title)
      ? { ...item, ...values }
      : item,
  );
}

// Подсказка заменяет только название в текущей части строки, оставляя
// количество, разделители и соседние продукты на месте.
export function foodParts(raw: string, products?: Map<string, Product>) {
  const parts: { start: number; end: number; at: number; title: string; text: string;
    measure: ReturnType<typeof readAmount> }[] = [];
  let start = 0;
  function add(end: number) {
    const text = raw.slice(start, end);
    if (!text.trim()) return;
    const name = text.trim();
    const measure = products?.has(productKey(name)) ? { title: name, at: 0 } : readAmount(name);
    const at = start + text.indexOf(name) + measure.at;
    parts.push({ start, end, at, title: measure.title, text, measure });
  }
  for (const segment of raw.split(foodSeparator)) {
    const end = start + segment.length;
    // У сохранённого названия («Пита с сыром») приоритет перед разбором союзов.
    if (!products?.has(productKey(readAmount(segment.trim()).title))) {
      const offset = start;
      for (const match of segment.matchAll(/\s+(?:и|с|со)\s+/gi)) {
        add(offset + match.index);
        start = offset + match.index + match[0].length;
      }
    }
    add(end);
    start = end + 1;
  }
  return parts;
}

export function editFood(
  raw: string,
  previous: FoodDraft[],
  products: Map<string, Product>,
  choice?: { index: number; product: Product },
): FoodDraft[] {
  const parts = foodParts(raw, products);
  const parsed = parts.map(({ text, measure }) => parseItem(text.trim(), measure));
  // При вставке или удалении целой позиции сохраняем неизменный хвост списка.
  let tail = 0;
  while (
    tail < Math.min(parsed.length, previous.length) &&
    parsed[parsed.length - 1 - tail].name === previous[previous.length - 1 - tail].name
  ) tail++;
  return parsed.map((item, i) => {
    const { title, start, text, measure } = parts[i];
    const old = i >= parsed.length - tail
      ? previous[i + previous.length - parsed.length]
      : i < previous.length - tail ? previous[i] : undefined;
    const chosen = choice?.index === i ? choice.product : undefined;
    const requiresChoice = old?.requiresChoice || old?.mode === "selected" ||
      (old?.mode === "custom" && old.v.length > 0);
    const draft = { ...item, title, start, text, original: raw, measure, requiresChoice };
    const sameMeasure = old?.measure.kind === measure.kind && old?.measure.amount === measure.amount;
    if (old && !chosen && old.text === text) return { ...old, start, original: raw };
    if (old && (requiresChoice || !old.estimated) && (!measure.kind || sameMeasure)) {
      draft.g = old.g;
      draft.estimated = old.estimated;
    }
    const key = productKey(title);
    const same = old && old.text !== "" && productKey(old.title) === key;
    const bind = (next: FoodDraft) => {
      const unit = measure.kind === "pieces" ? "pieces" : next.unit ?? next.card?.unit ?? "grams";
      const weight = next.pieceWeight ?? next.card?.pieceWeight;
      const portion = applyUnit(next, unit, weight);
      if (same && sameMeasure && old.pieces != null && portion.pieces != null)
        return countPortion(portion, old.pieces, weight ?? 0);
      return portion;
    };
    if (chosen) return bind({ ...draft, mode: "selected", card: chosen, v: chosen.v });
    if (same && old.mode !== "pending")
      return bind({ ...draft, mode: old.mode, card: old.card, v: old.v,
        unit: old.unit, pieceWeight: old.pieceWeight, nutrition: old.nutrition });
    if (requiresChoice) {
      const found = matchingKeys(products, key).length > 0;
      return bind({ ...draft, mode: found ? "pending" : "custom", v: [] });
    }
    const exact = products.get(key);
    if (exact) return bind({ ...draft, mode: "auto", card: exact, v: exact.v });
    return bind({ ...draft, mode: item.v.length ? "auto" : "custom" });
  });
}

export function saveFood(items: FoodDraft[], custom: Product[] = []) {
  const products = catalog(custom);
  let updated = custom;
  const food = items.map(({ title, mode, name, g, v, original, estimated, pieces, pieceWeight, unit, card }) => {
    const key = productKey(title);
    const existing = products.get(key);
    if (key && ((mode === "custom" && !existing) ||
      (unit === "pieces" && !existing?.pieceWeight))) {
      const product: Product = { name: card?.name ?? title, v };
      if (unit === "pieces") Object.assign(product, { unit, pieceWeight });
      updated = upsertProduct(updated, product);
      products.set(key, product);
    }
    if (pieces != null)
      return { name: card?.name ?? title, g, v, original, estimated, pieces, pieceWeight };
    return { name: card?.name ?? name, g, v, original, estimated };
  });
  return { food, products: updated };
}
