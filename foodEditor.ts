import { eggWeight, foodSeparator, parseItem, readAmount, servingGrams, type Item } from "./food";

export type Unit = "grams" | "pieces";
export type RecipeIngredient = {
  name: string; g: number; v: number[]; pieces?: number; pieceWeight?: number;
};
export type Recipe = {
  cookedWeight: number; ingredients: RecipeIngredient[]; weightMode?: "auto" | "manual";
};
export type Product = {
  id?: string; name: string; v: number[]; unit?: Unit; pieceWeight?: number; recipe?: Recipe; hidden?: true;
};
export const foodKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
export function productKey(name: string) {
  const key = foodKey(name);
  return /^(яйц[аоу]|яиц|яйцом|яйцами)$/.test(key) ? "яйцо" : key;
}

// При первом сохранении фиксируем ключ исходного названия до переименования.
export const cardId = (card: Product) => card.id ?? "catalog:" + productKey(card.name);

const choices =
  "Яблоко|Банан|Гречка|Картошка|Картофель|Картофель фри|Каша|Овсянка|Макароны|Спагетти|Рис|Яйцо|Майонез|Куриная грудка|Куриная ножка|Грудка|Минтай|Лосось|Рыба|Говядина|Свинина|Творог|Сметана|Сыр|Молоко|Кефир|Йогурт|Огурец|Помидор|Кабачок|Перец|Хлеб|Масло|Сахар|Кофе|Чай|Вода|Шоколад|Орехи|Суп|Борщ|Салат|Котлета";
const builtins = [...choices.split("|"), "Творог 5%", "Молоко 2,5%"].map((name): Product => ({
  name, v: parseItem(name).v,
  ...(name === "Яйцо" ? { unit: "pieces", pieceWeight: eggWeight } : {}),
}));
// Сухие хлопья №2: КБЖУ на 100 г по данным производителя.
// https://yasnosolnyshko.ru/catalog/khlopya-ovsyanye/khlopya-ovsyanye-2/
builtins.push({ name: "Овсяные хлопья Ясно Солнышко №2", v: [340, 12, 6, 60], unit: "grams" });

export function catalog(custom: Product[] = []) {
  // Переименованная встроенная карточка заменяет исходную по ID.
  const overrides = new Set(custom.map(cardId));
  const active = builtins.filter((p) => !overrides.has(cardId(p)));
  return new Map([...active, ...custom].map((p) => [productKey(p.name), p]));
}

export function nameTaken(name: string, custom: Product[] = [], self: Product | null = null) {
  const key = productKey(name);
  const other = (p: Product) => productKey(p.name) === key && (!self || cardId(p) !== cardId(self));
  // В старом справочнике возможны несколько карточек с одним ключом.
  const match = catalog(custom).get(key);
  return (match && other(match)) || custom.some(other);
}

export function upsertProduct(custom: Product[] = [], card: Product) {
  const index = custom.findIndex((p) => cardId(p) === cardId(card));
  return index < 0 ? [...custom, card] : custom.map((p, i) => i === index ? card : p);
}

const endings: Record<string, string[]> = {
  ом: ["", "о"], ем: ["", "е", "ь", "й"], ой: ["а"], ей: ["я", "ь"],
  ами: ["ы", "и"], ями: ["и"],
};

// Формы творительного падежа расширяют только подсказки. Карточку выбирает пользователь.
export function instrumentalKeys(query: string) {
  const suffix = query.match(/(?:ами|ями|ом|ем|ой|ей)$/)?.[0];
  if (!suffix) return [];
  return endings[suffix].map((ending) => query.slice(0, -suffix.length) + ending);
}

export function matchingKeys(products: Map<string, Product>, query: string) {
  if (!query) return [];
  const matches = [...products.keys()].filter((key) =>
    !products.get(key)?.hidden && (key.startsWith(query) || key.includes(" " + query)),
  );
  if (!products.has(query)) {
    for (const key of instrumentalKeys(query)) {
      if (products.has(key) && !products.get(key)?.hidden && !matches.includes(key)) matches.push(key);
    }
  }
  return matches;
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
  mode: "auto" | "selected" | "pending" | "custom" | "hidden";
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

// Заменяем только одну позицию, сохраняя разделители и поля соседних порций.
function writePart(items: FoodDraft[], index: number, name: string, title: string) {
  const current = items[index];
  const raw = current.original ?? "";
  const text = current.text.replace(current.text.trim(), () => name);
  const shift = text.length - current.text.length;
  const original = raw.slice(0, current.start) + text + raw.slice(current.start + current.text.length);
  return items.map((item, i) => i === index
    ? { ...item, name, title, text, original, measure: name === title ? { title, at: 0 } : readAmount(name) }
    : { ...item, original, start: item.start + (i > index ? shift : 0) });
}

function writeAmount(items: FoodDraft[], index: number, amount: string) {
  const title = items[index].card?.name ?? items[index].title;
  return writePart(items, index, title + " " + amount, title);
}

// Убираем карточку из черновика, не пересчитывая соседние веса и количества.
export function removeDraftProduct(items: FoodDraft[], card: Product): FoodDraft[] {
  const id = cardId(card);
  const title = productKey(card.name);
  const remaining = items.filter((item) => item.card ? cardId(item.card) !== id :
    productKey(item.title) !== title);
  if (remaining.length === items.length) return items;
  const texts = remaining.map((item) => item.text.trim());
  const original = texts.join(", ");
  let start = 0;
  return remaining.map((item, i) => {
    const next = { ...item, start, text: texts[i], original };
    start += texts[i].length + 2;
    return next;
  });
}

export function refreshDraftProduct(items: FoodDraft[], card: Product) {
  const unit = card.unit ?? "grams";
  let next = items.slice();
  for (let i = 0; i < next.length; i++) {
    const item = next[i];
    if (!item.card || cardId(item.card) !== cardId(card)) continue;
    next[i] = { ...item, card, v: card.v, mode: "selected" };
    const explicitGrams = item.pieces == null && (!item.estimated || item.measure.kind);
    if ((unit === "grams" && item.pieces != null) ||
        (unit === "pieces" && explicitGrams && item.measure.kind !== "grams")) {
      // Иначе прежние «150» после перехода на штуки превратятся в 150 штук.
      next = writeAmount(next, i, item.g + " г");
    } else if (item.card.name !== card.name) {
      const { at, title } = item.measure;
      const name = item.name.slice(0, at) + card.name + item.name.slice(at + title.length);
      next = writePart(next, i, name, card.name);
    }
    next[i] = applyUnit(next[i], unit, card.pieceWeight);
  }
  return next;
}

export function configurePortion(items: FoodDraft[], name: string, unit: Unit, weight = 0) {
  const key = productKey(name);
  let next = items.map((item) => {
    if (productKey(item.card?.name ?? item.title) !== key || item.mode === "pending") return item;
    return applyUnit(item, unit, weight);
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

export const completeNutrition = (v: number[]) =>
  [0, 1, 2, 3].every((i) => Number.isFinite(v[i]) && v[i] >= 0);

// Округление только на экране; храним КБЖУ всего блюда в расчёте на 100 г.
export function recipeNutrition(ingredients: RecipeIngredient[], cookedWeight: number) {
  if (!ingredients.length || !Number.isFinite(cookedWeight) || cookedWeight < 0.1 ||
    ingredients.some((p) => !Number.isFinite(p.g) || p.g < 0.1 || !completeNutrition(p.v))) return null;
  const v = [0, 1, 2, 3].map((i) => ingredients.reduce((sum, p) =>
    sum + p.v[i] * (p.g / cookedWeight), 0));
  return completeNutrition(v) ? v : null;
}

export function changeNutrient(current: Nutrition, field: number, raw: string) {
  const nutrition = current.nutrition?.slice() ?? ["", "", "", ""];
  nutrition[field] = raw;
  const v: number[] = [];
  nutrition.forEach((text, i) => {
    if (!/^\d+([.,]\d+)?$/.test(text)) return;
    const n = Number(text.replace(",", "."));
    if (Number.isFinite(n)) v[i] = n;
  });
  // Смена формата (например, 10 → 10,0) не отменяет калории с упаковки.
  if (field !== 0 && current.v[field] !== v[field]) {
    nutrition[0] = "";
    delete v[0];
  }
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

export function foodParts(raw: string, products?: Map<string, Product>) {
  const parts: { start: number; end: number; at: number; title: string; text: string;
    measure: ReturnType<typeof readAmount> }[] = [];
  function add(start: number, end: number) {
    const text = raw.slice(start, end);
    if (!text.trim()) return;
    const name = text.trim();
    const measure = products?.has(productKey(name)) ? { title: name, at: 0 } : readAmount(name);
    const at = start + text.indexOf(name) + measure.at;
    parts.push({ start, end, at, title: measure.title, text, measure });
  }
  // Только явный разделитель. Союзы и предлоги могут входить в имя продукта.
  let offset = 0;
  for (const segment of raw.split(foodSeparator)) {
    add(offset, offset + segment.length);
    offset += segment.length + 1;
  }
  return parts;
}

export function editFood(
  raw: string,
  previous: FoodDraft[],
  products: Map<string, Product>,
  choice?: { index: number; product: Product },
  caret = raw.length,
): FoodDraft[] {
  const parts = foodParts(raw, products);
  const parsed = parts.map(({ text, measure }) => parseItem(text.trim(), measure));
  // Сопоставляем неизменные позиции слева и справа от правки. Каретка
  // различает удаление первой и второй порций с одинаковым названием.
  const limit = Math.min(parsed.length, previous.length);
  let head = 0;
  while (head < limit && parts[head].end <= caret &&
    parsed[head].name === previous[head].name) head++;
  let tail = 0;
  while (
    tail < limit - head &&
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
    if (old && !chosen && old.text.trim() === text.trim())
      return { ...old, start, text, original: raw };
    // При вводе по буквам «Творог 5» ещё выглядит как порция в 5 г.
    const finishedPercent = old?.measure.kind === "suffix" && /\d\s*%$/.test(title);
    if (old && !finishedPercent && (requiresChoice || !old.estimated) && (!measure.kind || sameMeasure)) {
      draft.g = old.g;
      draft.estimated = old.estimated;
    }
    const key = productKey(title);
    const same = old && old.text !== "" && productKey(old.title) === key;
    const bind = (next: FoodDraft) => {
      // У блюда нет подразумеваемой порции или единицы «шт.».
      if (next.card?.recipe) {
        const g = measure.kind === "pieces" ? 0 :
          measure.kind ? next.g : same && old.card?.recipe ? old.g : 0;
        return { ...next, g, estimated: false, unit: "grams" as const,
          pieces: undefined, pieceWeight: undefined };
      }
      const unit = measure.kind === "pieces" ? "pieces" : next.unit ?? next.card?.unit ?? "grams";
      const weight = next.pieceWeight ?? next.card?.pieceWeight;
      const portion = applyUnit(next, unit, weight);
      if (same && sameMeasure && old.pieces != null && portion.pieces != null)
        return countPortion(portion, old.pieces, weight ?? 0);
      return portion;
    };
    if (chosen) return bind({ ...draft, mode: "selected", card: chosen, v: chosen.v });
    const exact = products.get(key);
    if (exact?.hidden) return { ...draft, mode: "hidden", v: [] };
    if (same && old.mode !== "pending" && old.mode !== "hidden")
      return bind({ ...draft, mode: old.mode, card: old.card, v: old.v,
        unit: old.unit, pieceWeight: old.pieceWeight, nutrition: old.nutrition });
    if (exact?.recipe) return bind({ ...draft, mode: "auto", card: exact, v: exact.v });
    if (requiresChoice) {
      const found = matchingKeys(products, key).length > 0;
      return bind({ ...draft, mode: found ? "pending" : "custom", v: [] });
    }
    if (exact) return bind({ ...draft, mode: "auto", card: exact, v: exact.v });
    // При вставке или ручном вводе без выбора подсказки у позиции может
    // не быть предыдущей карточки. Одного знакомого слова в названии мало.
    const compound = /(?:^|\s)(?:с|со|и)\s+\S/i.test(key);
    if (compound || (key.includes(" ") && !servingGrams(key) &&
      key.split(" ").some((word) => products.has(productKey(word))))) {
      return bind({ ...draft, mode: "custom", v: [] });
    }
    return bind({ ...draft, mode: item.v.length ? "auto" : "custom" });
  });
}

export function saveFood(items: FoodDraft[], custom: Product[] = []) {
  const products = catalog(custom);
  let updated = custom;
  const food = items.map(({ title, mode, name, g, v, original, estimated, pieces, pieceWeight, unit, card }) => {
    const key = productKey(card?.name ?? title);
    const existing = products.get(key);
    if (key && ((mode === "custom" && !existing) ||
      (unit === "pieces" && !existing?.pieceWeight))) {
      const product: Product = {
        id: existing ? cardId(existing) : crypto.randomUUID(), name: card?.name ?? title, v,
      };
      if (unit === "pieces") Object.assign(product, { unit, pieceWeight });
      updated = upsertProduct(updated, product);
      products.set(key, product);
    }
    const linked = products.get(key);
    const productId = linked && cardId(linked);
    if (pieces != null)
      return { productId, name: card?.name ?? title, g, v, original, estimated, pieces, pieceWeight };
    return { productId, name: card?.name ?? name, g, v, original, estimated };
  });
  return { food, products: updated };
}
