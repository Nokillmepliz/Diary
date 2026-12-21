import React, { useState as state } from "react";
import { Check, Minus, Plus, Settings2, Sprout, X } from "lucide-react";
import { RecipeCard } from "./RecipeCard";
import { foodSeparator, total, type Item } from "./food";
import {
  cardId, changeNutrient, completeNutrition, countPortion, nameTaken, productKey,
  type Nutrition, type Product, type Unit,
} from "./foodEditor";

export function NutritionFields({
  item,
  onEdit,
  readOnly,
}: {
  item: Nutrition;
  readOnly?: boolean;
  onEdit?: (field: number, raw: string) => void;
}) {
  const [editingKcal, setEditingKcal] = state(false);
  const auto = !readOnly && !item.nutrition?.[0];
  const estimate = auto && item.v[0] != null ? String(item.v[0]).replace(".", ",") : "";
  return (
    <>
      <div className="row nutrition-fields">
        {["ккал", "Белки", "Жиры", "Углеводы"].map((name, i) => (
          <span key={name}>
            <small>{i === 0 && estimate ? "≈ ккал" : name}</small>
            <input
              aria-label={name}
              inputMode="decimal"
              pattern="[0-9]+([.,][0-9]+)?"
              readOnly={readOnly}
              required={!readOnly && i !== 0}
              placeholder={i === 0 ? estimate || "Авто" : "г"}
              value={readOnly ? String(item.v[i]).replace(".", ",") :
                i === 0 && estimate && !editingKcal ? estimate : item.nutrition?.[i] ?? ""}
              onFocus={() => i === 0 && setEditingKcal(true)}
              onBlur={() => i === 0 && setEditingKcal(false)}
              onChange={(e) => onEdit?.(i, e.target.value)}
            />
          </span>
        ))}
      </div>
      {!readOnly && <small>
        {auto
          ? "Калорийность считаем по БЖУ. Можно ввести значение с упаковки."
          : "При изменении БЖУ калорийность пересчитается автоматически."}
      </small>}
    </>
  );
}

export function UnitFields({ name, unit, weight, onChange }: {
  name: string;
  unit: Unit;
  weight?: number;
  onChange: (unit: Unit, weight: number) => void;
}) {
  const [draft, setDraft] = state<string | null>(null);
  return (
    <div className="unit-fields">
      <div role="group" aria-label="Как считать порцию?">
        Как считать порцию?
        <div className="unit-switch">
          {(["grams", "pieces"] as const).map((value) => (
            <button type="button" key={value} aria-pressed={unit === value}
              onClick={() => onChange(value, weight ?? 0)}>
              {value === "grams" ? "В граммах" : "В штуках"}
            </button>
          ))}
        </div>
      </div>
      {unit === "pieces" && (
        <label className="line">
          <span>
            Вес одной штуки
            {productKey(name) === "яйцо" && <small>Без скорлупы</small>}
          </span>
          <input
            aria-label="Вес одной штуки"
            inputMode="decimal"
            required
            pattern="[0-9]+([.,][0-9]+)?"
            placeholder="—"
            value={draft ?? (weight ? String(weight).replace(".", ",") : "")}
            onChange={(e) => {
              const text = e.target.value;
              const n = Number(text.replace(",", "."));
              const valid = Number.isFinite(n) && n > 0;
              e.target.setCustomValidity(valid ? "" : "Укажите вес больше нуля");
              setDraft(text);
              onChange("pieces", valid ? n : 0);
            }}
            onBlur={() => setDraft(null)}
          />
          г
        </label>
      )}
    </div>
  );
}

export function ProductCard({ product, products, onSave, onClose, affected, error, initialName, visibilityAction }: {
  product: Product | null;
  products?: Product[];
  affected?: number | null;
  error?: string;
  initialName?: string;
  visibilityAction?: React.ReactNode;
  onSave: (card: Product) => void;
  onClose: () => void;
}) {
  const [name, rename] = state(product?.name ?? initialName ?? "");
  const [unit, setUnit] = state<Unit>(product?.unit ?? "grams");
  const [weight, setWeight] = state(product?.pieceWeight ?? 0);
  const [values, setValues] = state<Nutrition>(() => ({
    v: product?.v ?? [],
    nutrition: product?.v?.map((n) => n == null ? "" : String(n).replace(".", ",")),
  }));
  const correcting = affected !== undefined;
  const ambiguous = affected === null;
  const nameError = ambiguous ? "" :
    !name.trim() ? "Введите название продукта." :
    nameTaken(name, products, product) ? "Продукт с таким названием уже есть в справочнике." :
    foodSeparator.test(name) ? "Введите одно название без разделителей списка." : "";
  const showError = !!nameError && (!!product || !!name);
  return (
    <form onKeyDown={(e) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
    }} onSubmit={(e) => {
      e.preventDefault();
      if (nameError || ambiguous || (unit === "pieces" && !weight) || !completeNutrition(values.v)) return;
      onSave({
        id: product ? cardId(product) : crypto.randomUUID(),
        name: name.trim(), v: values.v, unit,
        ...(product?.hidden ? { hidden: true as const } : {}),
        ...(unit === "pieces" ? { pieceWeight: weight } : {}),
      });
    }}>
      <h2 id="product-heading">
        <Sprout /> {product ? "Карточка продукта" : "Новый продукт"}
        <button type="button" aria-label="Закрыть карточку" onClick={onClose}><X /></button>
      </h2>
      <label className="product-name">
        Название
        <input required autoFocus={!ambiguous} readOnly={ambiguous} value={name}
          aria-invalid={showError} aria-describedby={showError ? "product-name-error" : undefined}
          onChange={(e) => rename(e.target.value)} />
      </label>
      {showError && <small id="product-name-error" role="alert">{nameError}</small>}
      {!ambiguous && <UnitFields name={name} unit={unit} weight={weight}
        onChange={(next, grams) => { setUnit(next); setWeight(grams); }} />}
      <div>
        КБЖУ на 100 г
        <NutritionFields item={values} readOnly={ambiguous}
          onEdit={(field, raw) => setValues(changeNutrient(values, field, raw))} />
      </div>
      {ambiguous ? <small role="alert">Не удалось однозначно определить карточку. Записи останутся без изменений.</small>
        : correcting && <small role="status">
        Изменения названия и КБЖУ применятся за все даты. Количество записей — {affected}.
        Вес и количество в них сохранятся.
      </small>}
      {error && <small role="alert">{error}</small>}
      <button className="primary submit" disabled={ambiguous || !!nameError}>
        <Check /> Сохранить продукт
      </button>
      {visibilityAction}
      {correcting && <button type="button" onClick={onClose}>Отмена</button>}
    </form>
  );
}

export function FoodPortion({ item, title = item.name, onSettings, onCount, onGrams }: {
  item: Item;
  title?: string;
  onSettings?: () => void;
  onCount: (count: number) => void;
  onGrams: (grams: number) => void;
}) {
  const { pieces, pieceWeight, g } = item;
  return (
    <>
      <div className="portion">
        <span className="portion-title">
          {title}
          {onSettings && (
            <button type="button" className="edit-unit" aria-label={"Настроить продукт " + title}
              title="Редактировать продукт" onClick={onSettings}>
              <Settings2 />
            </button>
          )}
        </span>
        {pieces == null ? (
          <label className="line">
            <input type="number" min=".1" step="any" required
              aria-label={"Вес порции " + title} value={g || ""}
              onChange={(e) => onGrams(+e.target.value)} />
            г
          </label>
        ) : (
          <div className="piece-count">
            <button type="button" aria-label="Уменьшить количество" disabled={pieces <= 1}
              onClick={() => onCount(Math.max(1, pieces - 1))}><Minus /></button>
            <label>
              <input aria-label={"Количество " + title} type="number" inputMode="numeric"
                required min="1" step="1" value={pieces || ""}
                onChange={(e) => onCount(+e.target.value)} />
              шт.
            </label>
            <button type="button" aria-label="Увеличить количество"
              onClick={() => onCount(Math.max(1, pieces + 1))}><Plus /></button>
          </div>
        )}
      </div>
      {pieces != null && !!pieceWeight && pieces > 0 && (
        <small className="portion-weight">
          {pieces} × {pieceWeight.toLocaleString("ru-RU")} г = {g.toLocaleString("ru-RU")} г
        </small>
      )}
    </>
  );
}

export const macroNames = ["Белки", "Жиры", "Углеводы"];

export function Macros({ values }: { values: number[] }) {
  return (
    <div className="macros">
      {macroNames.map((name, i) => (
        <span key={name}>{name} <b>{values[i]} г</b></span>
      ))}
    </div>
  );
}

export function validPortion(portion: Item) {
  return Number.isFinite(portion.g) && (portion.pieces == null
    ? portion.g >= 0.1
    : Number.isInteger(portion.pieces) && portion.pieces > 0 && portion.g > 0);
}

export function EditablePortion({ item, portion, onChange }: {
  item: Item;
  portion: Item;
  onChange: (portion: Item) => void;
}) {
  const pieceWeight = item.pieceWeight ?? (item.pieces ? item.g / item.pieces : 0);
  return (
    <FoodPortion item={portion}
      onCount={(count) => onChange(countPortion(item, count, pieceWeight))}
      onGrams={(g) => onChange({ ...item, g, estimated: false })}
    />
  );
}

type ProductEdit = {
  product: Product; products?: Product[]; count: number;
  save: (card: Product) => boolean; addProduct: (card: Product) => boolean;
  setHidden?: (hidden: boolean) => boolean;
};

export function ProductEditor({ edit, fallback, onClose, onSaved }: {
  edit?: ProductEdit | null;
  fallback: Product;
  onClose: () => void;
  onSaved?: (card: Product) => void;
}) {
  const [error, setError] = state("");
  const [visibilityError, setVisibilityError] = state(false);
  const visibilityAction = edit?.setHidden && (
    <div className="card-visibility">
      <small>{edit.product.hidden ? "Карточка скрыта из поиска." :
        "Записи в дневнике и состав блюд останутся как есть."}</small>
      <button type="button" onClick={() => {
        if (edit.setHidden?.(!edit.product.hidden)) onClose();
        else setVisibilityError(true);
      }}>
        {edit.product.hidden ? "Вернуть в поиск" : "Убрать из поиска"}
      </button>
      {visibilityError && <small role="alert">Не удалось изменить видимость карточки. Попробуйте ещё раз.</small>}
    </div>
  );
  if (edit?.product.recipe) return <RecipeCard product={edit.product} products={edit.products}
    affected={edit.count} onClose={onClose} ProductForm={ProductCard} onAddProduct={edit.addProduct}
    visibilityAction={visibilityAction} onSave={(card) => {
      if (!edit.save(card)) return false;
      onSaved?.(card);
      return true;
    }} />;
  return <ProductCard product={edit?.product ?? fallback} affected={edit?.count ?? null}
    products={edit?.products} onClose={onClose} error={error} visibilityAction={visibilityAction}
    onSave={(card) => {
      if (!edit?.save(card)) {
        setError("Не удалось сохранить изменения. Проверьте хранилище браузера.");
        return;
      }
      onSaved?.(card);
      onClose();
    }} />;
}

export function PortionEditor({ item, onSave, onClose, onEditProduct }: {
  item: Item;
  onEditProduct: () => ProductEdit | undefined;
  onSave: (portion: Item) => boolean;
  onClose: () => void;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => { dialog.current?.showModal(); }, []);
  const [edit, setEdit] = state<ProductEdit | null>();
  const [draft, setPortion] = state(item);
  // Вес остаётся черновиком, название и КБЖУ берём из сохранённой записи.
  const portion = { ...draft, name: item.name, v: item.v };
  const valid = validPortion(portion);
  const [kcal, ...macros] = total([portion]);
  function back() {
    setEdit(undefined);
  }
  return (
    <dialog className="portion-editor" ref={dialog} onClose={onClose}
      aria-labelledby={edit !== undefined ? "product-heading" : "portion-heading"}
      onCancel={(event) => {
        if (edit !== undefined) { event.preventDefault(); back(); }
      }}>
      {edit !== undefined ? <ProductEditor edit={edit} fallback={item} onClose={back} /> :
        <form method="dialog" onSubmit={(event) => { if (!onSave(portion)) event.preventDefault(); }}>
        <h2 id="portion-heading">
          <Sprout /> Изменить порцию
          <button type="button" aria-label="Закрыть без сохранения" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </h2>
        <div className="food-portion">
          <EditablePortion item={item} portion={portion} onChange={setPortion} />
        </div>
        <div className="portion-summary" aria-live="polite">
          {valid ? (
            <>
              <b>≈ {kcal} ккал</b>
              <Macros values={macros} />
            </>
          ) : (
            <p>{portion.pieces == null ? "Укажите вес от 0,1 г." : "Укажите целое количество от 1 шт."}</p>
          )}
        </div>
        <button type="button" onClick={() => setEdit(onEditProduct() ?? null)}>
          <Settings2 /> Редактировать продукт
        </button>
        <button className="primary submit" disabled={!valid}>
          <Check /> Сохранить изменения
        </button>
      </form>}
    </dialog>
  );
}
