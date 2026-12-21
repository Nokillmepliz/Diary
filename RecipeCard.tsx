import React, { useId, useState } from "react";
import { Check, Plus, Sprout, X } from "lucide-react";
import { foodSeparator } from "./food";
import {
  cardId, catalog, completeNutrition, nameTaken, productKey, recipeNutrition,
  type Product, type RecipeIngredient,
} from "./foodEditor";

type IngredientDraft = { name: string; g: string; saved?: RecipeIngredient };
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
    name: p.name, g: String(p.g), saved: p,
  })) ?? [{ name: "", g: "" }]);
  const [error, setError] = useState("");
  const choices = new Map([...catalog(products)].filter(([, p]) => !p.recipe && completeNutrition(p.v)));
  const ingredients = rows.map(({ name, g, saved }) => {
    const picked = saved && productKey(saved.name) === productKey(name) ? saved : choices.get(productKey(name));
    return picked && { name: picked.name, g: decimal(g), v: [...picked.v] };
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
              onChange={(e) => patch(i, { name: e.target.value, saved: undefined })} />
            <input inputMode="decimal" aria-label={"Вес ингредиента " + (i + 1) + ", г"}
              placeholder="г" value={row.g} onChange={(e) => patch(i, { g: e.target.value })} />
            <button type="button" aria-label={"Убрать ингредиент " + (i + 1)} disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((_, j) => i !== j))}><X /></button>
            {row.name.trim() && !ingredients[i] &&
              <small>Выберите продукт из базы. Если его нет, сначала создайте новый продукт.</small>}
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, { name: "", g: "" }])}>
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
