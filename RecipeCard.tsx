import React, { useId, useState } from "react";
import { Check, Plus, Sprout, X } from "lucide-react";
import { foodSeparator } from "./food";
import {
  cardId, catalog, completeNutrition, countPortion, nameTaken, productKey, recipeNutrition,
  type Product, type RecipeIngredient, type Unit,
} from "./foodEditor";

type IngredientDraft = { name: string; amount: string; unit: Unit; saved?: RecipeIngredient };
const decimal = (value: string) => /^\d+([.,]\d+)?$/.test(value.trim())
  ? Number(value.trim().replace(",", ".")) : NaN;
const show = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });

export function RecipeCard({ product, products, affected, onSave, onClose }: {
  product?: Product;
  products?: Product[];
  affected?: number;
  onSave: (card: Product) => boolean;
  onClose: () => void;
}) {
  const listId = useId();
  const [name, setName] = useState(product?.name ?? "");
  const [weight, setWeight] = useState(product?.recipe ? String(product.recipe.cookedWeight) : "");
  const [rows, setRows] = useState<IngredientDraft[]>(() => product?.recipe?.ingredients.map((p) => ({
    name: p.name, amount: String(p.pieces ?? p.g), unit: p.pieces ? "pieces" : "grams", saved: p,
  })) ?? [{ name: "", amount: "", unit: "grams" }]);
  const [error, setError] = useState("");
  const choices = new Map([...catalog(products)].filter(([, p]) => !p.recipe && completeNutrition(p.v)));
  const picked = rows.map(({ name, saved }) => {
    const current = choices.get(productKey(name));
    const ingredient = saved && productKey(saved.name) === productKey(name) ? saved : current;
    const weight = ingredient?.pieceWeight ?? current?.pieceWeight ?? 0;
    return { ingredient, weight: Number.isFinite(weight) && weight > 0 ? weight : 0 };
  });
  const ingredients = rows.map(({ amount, unit }, i) => {
    const { ingredient, weight } = picked[i];
    if (!ingredient) return;
    const n = decimal(amount);
    const portion = { name: ingredient.name, g: n, v: [...ingredient.v] };
    if (unit === "grams") return portion;
    if (!Number.isInteger(n) || n <= 0 || !weight) return;
    return countPortion(portion, n, weight);
  });
  const cookedWeight = decimal(weight);
  const v = ingredients.every((p): p is RecipeIngredient => !!p) ? recipeNutrition(ingredients, cookedWeight) : null;
  const nameError = !name.trim() ? "" : nameTaken(name, products, product)
    ? "Такое название уже есть в справочнике."
    : foodSeparator.test(name) ? "Введите одно название без разделителей списка." : "";
  const ready = !!name.trim() && !nameError && !!v;
  function patch(index: number, change: Partial<IngredientDraft>) {
    setRows(rows.map((row, i) => i === index ? { ...row, ...change } : row));
  }
  function changeUnit(index: number, unit: Unit) {
    const row = rows[index];
    if (unit === row.unit) return;
    const weight = picked[index].weight;
    const amount = decimal(row.amount);
    const n = unit === "pieces" ? amount / weight : amount * weight;
    const whole = Math.round(n);
    const valid = Number.isFinite(n) && n > 0 &&
      (unit === "grams" || Math.abs(n - whole) < 1e-8);
    patch(index, { unit, amount: !valid ? "" : String(unit === "pieces" ? whole : Number(n.toFixed(6))) });
  }
  return (
    <form className="recipe-card" onKeyDown={(e) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
    }} onSubmit={(e) => {
      e.preventDefault();
      if (!ready || !ingredients.every((p): p is RecipeIngredient => !!p)) return;
      const card: Product = {
        id: product ? cardId(product) : crypto.randomUUID(), name: name.trim(), unit: "grams", v,
        recipe: { cookedWeight, ingredients },
      };
      if (onSave(card)) onClose();
      else setError("Не удалось сохранить блюдо. Проверьте хранилище браузера.");
    }}>
      <h2 id="product-heading">
        <Sprout /> {product ? "Редактировать блюдо" : "Новое блюдо"}
        <button type="button" aria-label="Закрыть карточку" onClick={onClose}><X /></button>
      </h2>
      <label className="product-name">Название блюда
        <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {nameError && <small role="alert">{nameError}</small>}
      <fieldset className="recipe-ingredients">
        <legend>Ингредиенты</legend>
        <datalist id={listId}>
          {[...choices.values()].map((p) => <option key={cardId(p)} value={p.name} />)}
        </datalist>
        {rows.map((row, i) => (
          <div className="recipe-row" key={i}>
            <input list={listId} autoComplete="off" aria-label={"Ингредиент " + (i + 1)}
              placeholder="Название продукта" value={row.name}
              onChange={(e) => {
                const next = e.target.value;
                const same = productKey(next) === productKey(row.name);
                patch(i, same ? { name: next } : { name: next, saved: undefined,
                  unit: "grams", amount: row.unit === "pieces" ? "" : row.amount });
              }} />
            <div className="recipe-quantity">
              <input inputMode={row.unit === "pieces" ? "numeric" : "decimal"}
                aria-label={row.unit === "pieces" ?
                  "Количество ингредиента " + (i + 1) + ", шт." : "Вес ингредиента " + (i + 1) + ", г"}
                value={row.amount} onChange={(e) => patch(i, { amount: e.target.value })} />
              {picked[i].weight > 0 ? (
                <select value={row.unit} aria-label={"Единица ингредиента " + (i + 1)}
                  onChange={(e) => changeUnit(i, e.target.value as Unit)}>
                  <option value="grams">г</option>
                  <option value="pieces">шт.</option>
                </select>
              ) : <span aria-hidden="true">г</span>}
            </div>
            <button type="button" aria-label={"Убрать ингредиент " + (i + 1)} disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((_, j) => i !== j))}><X /></button>
            {row.name.trim() && !picked[i].ingredient &&
              <small>Выберите продукт из базы. Если его нет, сначала создайте новый продукт.</small>}
            {row.unit === "pieces" && !ingredients[i] && row.amount.trim() &&
              <small>Введите целое количество штук.</small>}
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, { name: "", amount: "", unit: "grams" }])}>
          <Plus /> Ингредиент
        </button>
      </fieldset>
      <label className="line recipe-weight">Вес готового блюда
        <input aria-label="Вес готового блюда, г" inputMode="decimal"
          placeholder="г" value={weight} onChange={(e) => setWeight(e.target.value)} /> г
      </label>
      {v && <small role="status">
        На 100 г: {show(v[0])} ккал · Б {show(v[1])} · Ж {show(v[2])} · У {show(v[3])} г
      </small>}
      {affected != null && affected > 0 && <small>
        При исправлении состава или веса обновятся КБЖУ. Записей: {affected}. Вес порций не изменится.
      </small>}
      {error && <small role="alert">{error}</small>}
      <button className="primary submit" disabled={!ready}><Check /> Сохранить блюдо</button>
    </form>
  );
}
