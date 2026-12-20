export const eggWeight = 50;
const foods: [string, number, number, number, number, number, number?][] = [
  ["яй|яиц", eggWeight, 155, 13, 11, 1],
  ["майонез", 20, 620, 1, 67, 3, 20],
  ["макарон|паст[ау]|спагет", 180, 150, 5, 1, 30],
  ["греч", 180, 110, 4, 1, 21, 25],
  ["рис", 180, 130, 3, 0.3, 28],
  ["овся|каш", 200, 90, 3, 2, 15, 25],
  ["груд|куриц|курин", 150, 165, 31, 3.6, 0],
  ["минта", 150, 85, 19, 1, 0],
  ["рыб|лосос", 150, 200, 22, 12, 0],
  ["говя", 150, 220, 26, 13, 0],
  ["свин", 150, 260, 25, 18, 0],
  ["творог", 180, 121, 17, 5, 2, 25],
  ["сметан", 30, 160, 3, 15, 4, 25],
  ["сыр", 30, 350, 25, 27, 2],
  ["молок", 200, 52, 3, 2.5, 5],
  ["кефир", 200, 53, 3, 2.5, 4],
  ["йогурт", 150, 75, 5, 3, 7],
  ["яблок", 160, 52, 0.3, 0.2, 14],
  ["банан", 120, 89, 1, 0.3, 23],
  ["огур", 120, 15, 1, 0, 3],
  ["помид|томат", 130, 18, 1, 0, 4],
  ["кабач", 150, 24, 1, 0.3, 5],
  ["перец|перц", 120, 27, 1, 0, 6],
  // USDA SR28, NDB 21138. Более точное название проверяем первым.
  ["карто[а-яё]*\\s+фри(?![а-яё])", 180, 312, 3.43, 14.73, 41.44],
  ["карто", 180, 85, 2, 0, 19],
  ["хлеб", 35, 250, 8, 3, 48],
  ["масл", 10, 890, 0, 99, 0, 14],
  ["сахар", 5, 400, 0, 0, 100, 20],
  ["кофе|чай|чая", 220, 1, 0, 0, 0],
  ["вод[аыу]", 250, 0, 0, 0, 0],
  ["шоколад", 30, 540, 6, 32, 57],
  ["орех", 30, 620, 17, 58, 14],
  ["суп|борщ", 300, 55, 3, 2, 6],
  ["салат", 180, 70, 2, 4, 7],
  ["котлет", 100, 230, 16, 15, 8],
];
export type Item = {
  id?: string;
  meal?: "breakfast" | "lunch" | "dinner";
  productId?: string;
  original?: string;
  estimated?: boolean;
  name: string;
  g: number;
  pieces?: number;
  pieceWeight?: number;
  v: number[];
};
// До первого перемещения старой строки её идентификатор нужен только в памяти.
const legacyIds = new WeakMap<Item, string>();
export function entryId(item: Item) {
  let id = item.id ?? legacyIds.get(item);
  if (!id) {
    id = crypto.randomUUID();
    legacyIds.set(item, id);
  }
  return id;
}

export function newFoodEntry({ meal, ...item }: Item): Item {
  // Копия получает собственный ID и не наследует группу исходной порции.
  return { ...item, id: crypto.randomUUID(), v: [...(item.v ?? [])] };
}

export const foodSeparator = /(?<!\d),|,(?!\d)|[;+\n]/;
const quantity = /(\d+(?:[.,]\d+)?)\s*(килограмм[а-я]*|кг|грамм[а-я]*|гр?|мл|миллилитр[а-я]*|литр[а-я]*|л)(?![а-яё])/i;

const numbers: Record<string, number> = {
  один: 1,
  одна: 1,
  одно: 1,
  одну: 1,
  две: 2,
  два: 2,
  пару: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  полторы: 1.5,
  полтора: 1.5,
  половину: 0.5,
};

// Количество не входит в название карточки. Граммы и штуки можно указать
// с любой стороны, а число без единицы уточняется по карточке продукта.
export function readAmount(name: string) {
  const measured = name.match(quantity);
  const counted = name.match(/(\d+(?:[.,]\d+)?)\s*ш(?:т(?:ук[аи]?)?)?\.?(?![а-яё])/i);
  const prefix = name.match(/^(\d+(?:[.,]\d+)?|[а-яё]+)(?=\s)(?!\s*%)/i);
  const suffix = name.match(/(?:^|\s)(\d+(?:[.,]\d+)?)$/);
  const leading = prefix && (/^\d/.test(prefix[1]) || numbers[prefix[1].toLowerCase()]);
  const match = measured ?? counted ?? suffix ?? (leading ? prefix : null);
  if (!match || (match.index !== 0 && !name.endsWith(match[0])))
    return { title: name, at: 0 };
  const before = match.index === 0;
  const title = (before ? name.slice(match[0].length) : name.slice(0, match.index)).trim();
  const amount = numbers[match[1].toLowerCase()] ?? Number(match[1].replace(",", "."));
  const kind = measured ? "grams" : counted ? "pieces" : before ? "prefix" : "suffix";
  return { title, at: name.indexOf(title, before ? match[0].length : 0), amount, kind };
}

// Такие слова описывают размер порции, а не разновидность продукта.
export function servingGrams(part: string, spoon = 15) {
  if (/(чай[а-я]*\s+лож|ч\.\s*л)/.test(part)) return spoon / 3;
  if (/лож|ст\.\s*л/.test(part)) return spoon;
  if (/чаш|круж/.test(part)) return 220;
  if (/стакан/.test(part)) return 200;
  if (/тарел/.test(part)) return /суп|борщ/.test(part) ? 300 : 250;
}

export function parseItem(name: string, measure = readAmount(name)): Item {
  const part = name
    .toLowerCase()
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/[а-яё]+/g, (w) => String(numbers[w] ?? w));
  let f = foods.find((a) =>
    new RegExp("(^|[^а-яё])(" + a[0] + ")").test(part),
  );
  if (/курин[а-я]*.*(ножк|ног[ауи]|голен)|голен/.test(part))
    f = ["голень", 52, 216, 27, 11.2, 0];
  const exact = part.match(quantity);
  // Жирность входит в название, даже если за ней указано количество порций.
  const amountText = part.replace(/\d+(?:\.\d+)?\s*%/g, "");
  const n = Number(amountText.match(/\d+(?:\.\d+)?/)?.[0] || 1);
  const portion = servingGrams(part, f?.[6]) ?? f?.[1] ?? 100;
  const g = exact
    ? Number(exact[1]) * (/^(к|л)/.test(exact[2]) ? 1000 : 1)
    : measure.kind === "suffix" ? measure.amount : n * portion;
  return {
    name,
    estimated: !exact && measure.kind !== "suffix",
    g: Math.round(g * 10) / 10,
    v: f ? (f.slice(2, 6) as number[]) : [],
  };
}
export const total = (a: Item[]) =>
  [0, 1, 2, 3].map((i) =>
    Math.round(a.reduce((sum, x) => sum + (x.g * (x.v?.[i] || 0)) / 100, 0)),
  );
