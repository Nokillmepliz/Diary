import { readAmount, type Item } from "./food";
import { cardId, catalog, productKey, type Product } from "./foodEditor";

// В старых порциях id относится к строке дневника. original может содержать
// сразу несколько продуктов, поэтому для сопоставления берём только name.
export function productLookup(custom: Product[] = []) {
  const byName = catalog(custom);
  const byId = new Map([...byName.values(), ...custom].map((p) => [cardId(p), p]));
  const seen = new Set<string>();
  const ambiguous = new Set<string>();
  for (const card of custom) {
    const key = productKey(card.name);
    if (seen.has(key)) ambiguous.add(key);
    seen.add(key);
  }

  function legacyName(name: string) {
    const { title, kind } = readAmount(name);
    // Число без единицы может быть частью названия («Салат 2»).
    return (kind === "grams" || kind === "pieces") && title && !byName.has(productKey(name))
      ? title : name;
  }
  function identify(item: Item, fallback?: Product) {
    if (item.productId) return item.productId;
    const key = productKey(legacyName(item.name));
    if (!key || ambiguous.has(key)) return;
    const card = byName.get(key) ?? (fallback && productKey(fallback.name) === key ? fallback : undefined);
    return card && cardId(card);
  }
  function resolve(item: Item): Product | undefined {
    const id = identify(item);
    const card = id && byId.get(id);
    if (card) return card;
    const name = legacyName(item.name);
    if (byName.has(productKey(name))) return;
    // Свободная запись без карточки. Создадим её только после подтверждения.
    return {
      id: item.productId ?? crypto.randomUUID(), name, v: item.v ?? [],
      ...(item.pieces && { unit: "pieces", pieceWeight: item.pieceWeight ?? item.g / item.pieces }),
    };
  }
  return { identify, resolve };
}

export function productHistory<D extends { food: Item[] }>(
  days: Record<string, D>, custom: Product[] | undefined, selected: Item | Product,
) {
  const lookup = productLookup(custom);
  const product = "g" in selected ? lookup.resolve(selected) : selected;
  if (!product) return;
  const id = cardId(product);
  const linked = new Set<Item>();
  for (const day of Object.values(days)) {
    for (const item of day.food) {
      if (lookup.identify(item, product) === id) linked.add(item);
    }
  }
  const correctedDays = (card: Product) => {
    const changes: Partial<Pick<Item, "name" | "v">> = {};
    if (card.name !== product.name) changes.name = card.name;
    if (card.v.some((n, i) => n !== product.v[i])) changes.v = card.v;
    if (!changes.name && !changes.v) return days;
    const next = { ...days };
    for (const [date, day] of Object.entries(days)) {
      if (!day.food.some((item) => linked.has(item))) continue;
      next[date] = { ...day, food: day.food.map((item) => linked.has(item) ? { ...item, ...changes } : item) };
    }
    return next;
  };
  return { product, count: linked.size, correctedDays };
}
