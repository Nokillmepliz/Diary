import React, { useId, useState } from "react";
import { cardId, matchingKeys, productKey, type Product } from "./foodEditor";

export function ProductSuggestions({ id, matches, active, onPick, label }: {
  id: string; matches: Product[]; active: number; onPick: (p: Product) => void; label?: string;
}) {
  return (
    <div id={id} className="product-suggestions" role="listbox" aria-label={label} hidden={!matches.length}>
      {label && <div className="suggestions-caption" aria-hidden="true">{label}</div>}
      {matches.map((p, i) => {
        const optionId = id + "-" + i;
        return (
          <button type="button" tabIndex={-1} key={cardId(p)} id={optionId}
            role="option" aria-selected={active === i} aria-labelledby={optionId + "-label"}
            aria-describedby={p.recipe ? optionId + "-kind" : undefined}
            onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(p)}>
            <span id={optionId + "-label"}>{p.name}</span>
            {p.recipe && <small id={optionId + "-kind"} className="suggestion-kind dish-badge">Блюдо</small>}
          </button>
        );
      })}
    </div>
  );
}

export function IngredientSearch({ index, name, products, onChange, onPick }: {
  index: number; name: string; products: Map<string, Product>;
  onChange: (name: string) => void; onPick: (product: Product) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [indexOpt, setIndexOpt] = useState(0);
  const query = productKey(name);
  const matches = open ? matchingKeys(products, query)
    .sort((a, b) => Number(b === query) - Number(a === query))
    .slice(0, 5).map((key) => products.get(key)!) : [];
  const active = Math.min(indexOpt, Math.max(0, matches.length - 1));
  function choose(p: Product) {
    onPick(p);
    setOpen(false);
    setIndexOpt(0);
  }
  return <div className="ingredient-search">
    <input role="combobox" aria-label={"Ингредиент " + (index + 1)}
      aria-autocomplete="list" aria-controls={id} aria-expanded={!!matches.length}
      aria-activedescendant={matches.length ? id + "-" + active : undefined}
      autoComplete="off" placeholder="Название продукта" value={name}
      onFocus={() => { setOpen(true); setIndexOpt(0); }}
      onClick={() => setOpen(true)}
      onBlur={(e) => {
        // Не сдвигаем кнопку «Создать продукт» между нажатием и отпусканием.
        if (!(e.relatedTarget instanceof HTMLButtonElement)) setOpen(false);
      }}
      onChange={(e) => {
        onChange(e.target.value);
        setOpen(true);
        setIndexOpt(0);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape" && matches.length) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        } else if (e.key === "Enter" && matches.length) {
          e.preventDefault();
          choose(matches[active]);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          if (matches.length) {
            e.preventDefault();
            setIndexOpt((active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
          } else {
            setOpen(true);
            setIndexOpt(0);
          }
        }
      }}
    />
    <ProductSuggestions id={id} matches={matches} active={active} onPick={choose} />
  </div>;
}
