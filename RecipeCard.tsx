import React, { useState } from "react";
import { Check, Plus, Sprout, X } from "lucide-react";
import { foodSeparator } from "./food";
import { IngredientSearch } from "./ProductSuggestions";
import {
  cardId, catalog, completeNutrition, countPortion, nameTaken, productKey, recipeNutrition,
  type Product, type RecipeIngredient, type Unit,
} from "./foodEditor";

type IngredientDraft = { name: string; amount: string; unit: Unit; saved?: RecipeIngredient };
const decimal = (value: string) => /^\d+([.,]\d+)?$/.test(value.trim())
  ? Number(value.trim().replace(",", ".")) : NaN;
const show = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const gramsText = (n: number) => String(Number(n.toFixed(6)));

type IngredientProductForm = React.ComponentType<{
  product: null; products?: Product[]; initialName: string; error?: string;
  onSave: (card: Product) => void; onClose: () => void;
}>;

export function RecipeCard({ product, products, affected, onSave, onClose, ProductForm, onAddProduct, visibilityAction }: {
  product?: Product;
  products?: Product[];
  affected?: number;
  onSave: (card: Product) => boolean;
  onClose: () => void;
  ProductForm: IngredientProductForm;
  onAddProduct: (card: Product) => boolean;
  visibilityAction?: React.ReactNode;
}) {
  const [name, setName] = useState(product?.name ?? "");
  // Старые рецепты уже содержат введённый вручную вес. Не заменяем его при открытии.
  const [manualWeight, setManualWeight] = useState(
    !!product?.recipe && product.recipe.weightMode !== "auto",
  );
  const [weight, setWeight] = useState(product?.recipe ? gramsText(product.recipe.cookedWeight) : "");
  const [inexact, setInexact] = useState<number | null>(null);
  const [rows, setRows] = useState<IngredientDraft[]>(() => product?.recipe?.ingredients.map((p) => ({
    name: p.name, amount: String(p.pieces ?? p.g), unit: p.pieces ? "pieces" : "grams", saved: p,
  })) ?? [{ name: "", amount: "", unit: "grams" }]);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<number | null>(null);
  const [productError, setProductError] = useState("");
  const allProducts = catalog(products);
  const choices = new Map([...allProducts].filter(([, p]) => !p.hidden && !p.recipe && completeNutrition(p.v)));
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
  const ingredientWeight = Number(gramsText(ingredients.reduce((sum, part) =>
    sum + (part && Number.isFinite(part.g) && part.g >= 0.1 ? part.g : 0), 0)));
  const cookedWeight = manualWeight ? decimal(weight) : ingredientWeight;
  const v = ingredients.every((p): p is RecipeIngredient => !!p) ? recipeNutrition(ingredients, cookedWeight) : null;
  const nameError = !name.trim() ? "" : nameTaken(name, products, product)
    ? "Такое название уже есть в справочнике."
    : foodSeparator.test(name) ? "Введите одно название без разделителей списка." : "";
  const ready = !!name.trim() && !nameError && !!v;
  function patch(index: number, change: Partial<IngredientDraft>) {
    setInexact(null);
    setRows(rows.map((row, i) => i === index ? { ...row, ...change } : row));
  }
  function changeUnit(index: number, unit: Unit) {
    const row = rows[index];
    if (unit === row.unit) return;
    const weight = picked[index].weight;
    const amount = decimal(row.amount);
    if (!(Number.isFinite(amount) && amount > 0)) {
      patch(index, { unit });
      return;
    }
    if (unit === "pieces") {
      const parts = amount / weight;
      const whole = Math.round(parts);
      if (whole <= 0 || Math.abs(parts - whole) >= 1e-8) {
        setInexact(index);
        return;
      }
      patch(index, { unit, amount: String(whole) });
    } else {
      patch(index, { unit, amount: Number.isInteger(amount) ? gramsText(amount * weight) : row.amount });
    }
  }
  function toggleManual() {
    if (!manualWeight) setWeight(ingredientWeight > 0 ? gramsText(ingredientWeight) : "");
    setManualWeight(!manualWeight);
  }
  if (adding != null) return <ProductForm product={null} products={products}
    initialName={rows[adding].name.trim()} error={productError} onClose={() => setAdding(null)}
    onSave={(card) => {
      if (!onAddProduct(card)) {
        setProductError("Не удалось сохранить продукт. Проверьте хранилище браузера.");
        return;
      }
      patch(adding, { name: card.name, saved: undefined });
      setAdding(null);
    }} />;

  return (
    <form className="recipe-card" onKeyDown={(e) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
    }} onSubmit={(e) => {
      e.preventDefault();
      if (!ready || !ingredients.every((p): p is RecipeIngredient => !!p)) return;
      const card: Product = {
        id: product ? cardId(product) : crypto.randomUUID(), name: name.trim(), unit: "grams", v,
        ...(product?.hidden ? { hidden: true as const } : {}),
        recipe: { cookedWeight, ingredients, weightMode: manualWeight ? "manual" : "auto" },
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
        {rows.map((row, i) => (
          <div className="recipe-row" key={i}>
            <IngredientSearch index={i} name={row.name} products={choices}
              onChange={(next) => {
                const same = productKey(next) === productKey(row.name);
                patch(i, same ? { name: next } : { name: next, saved: undefined,
                  unit: "grams", amount: row.unit === "pieces" ? "" : row.amount });
              }}
              onPick={(p) => {
                const same = productKey(p.name) === productKey(row.name);
                patch(i, same ? { name: p.name } : { name: p.name, saved: undefined,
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
              onClick={() => {
                setInexact(null);
                setRows(rows.filter((_, j) => i !== j));
              }}><X /></button>
            {row.name.trim() && !picked[i].ingredient && (
              <div className="recipe-product-missing">
                {allProducts.get(productKey(row.name))?.hidden ?
                  <small>Карточка скрыта. Её можно вернуть в настройках.</small> :
                  nameTaken(row.name, products) ?
                  <small>Выберите продукт из подсказок. Готовые блюда не добавляются как ингредиенты.</small> :
                  <button type="button" onClick={() => { setProductError(""); setAdding(i); }}>
                    <Plus /> Создать продукт
                  </button>}
              </div>
            )}
            {row.unit === "pieces" && !ingredients[i] && row.amount.trim() &&
              <small>Введите целое количество штук.</small>}
            {row.unit === "pieces" && ingredients[i] && <small>По весу: {show(ingredients[i]!.g)} г</small>}
            {inexact === i && (
              <div className="recipe-unit-hint">
                <small role="status">Этот вес не переводится в целое число штук.</small>
                {Number.isInteger(decimal(row.amount)) && decimal(row.amount) > 0 &&
                  <button type="button" onClick={() => patch(i, { unit: "pieces" })}>
                    Записать как {show(decimal(row.amount))} шт. ({show(decimal(row.amount) * picked[i].weight)} г)
                  </button>}
              </div>
            )}
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, { name: "", amount: "", unit: "grams" }])}>
          <Plus /> Ингредиент
        </button>
      </fieldset>
      <div className="recipe-yield">
        <div className="line recipe-weight">
          <span>Вес готового блюда</span>
          {manualWeight ? (
            <label>
              <input aria-label="Вес готового блюда, г" inputMode="decimal"
                placeholder="г" value={weight} onChange={(e) => setWeight(e.target.value)} /> г
            </label>
          ) : (
            <output aria-label="Вес готового блюда" aria-live="polite">
              {ingredientWeight > 0 ? show(ingredientWeight) + " г" : "—"}
            </output>
          )}
        </div>
        {manualWeight && <small>Сумма ингредиентов: {show(ingredientWeight)} г</small>}
        <button type="button" className="recipe-yield-toggle" onClick={toggleManual}>
          {manualWeight ? "Считать по ингредиентам" : "Указать вес после готовки"}
        </button>
      </div>
      {v && <small className="recipe-nutrition">
        На 100 г: {show(v[0])} ккал · Б {show(v[1])} · Ж {show(v[2])} · У {show(v[3])} г
      </small>}
      {affected != null && affected > 0 && <small>
        При исправлении состава или веса обновятся КБЖУ. Записей: {affected}. Вес порций не изменится.
      </small>}
      {error && <small role="alert">{error}</small>}
      <button className="primary submit" disabled={!ready}><Check /> Сохранить блюдо</button>
      {visibilityAction}
    </form>
  );
}
