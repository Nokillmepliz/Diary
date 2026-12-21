import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { total, type Item } from "./food";
import { macroNames } from "./ProductCard";
import { MealGroups } from "./MealGroups";
import { cardId, type Product } from "./foodEditor";
import { productLookup } from "./productHistory";

const grams = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

function sources(food: Item[], index: number) {
  const amounts = food.map((item) => {
    const value = item.v?.[index + 1];
    return Number.isFinite(value) && value >= 0 ? item.g * value / 100 : null;
  });
  const sum = amounts.reduce<number>((s, n) => s + (n ?? 0), 0);
  // Сортируем только кандидатов, сохраняя исходные позиции и точность до вывода.
  const top = amounts.map((n, i) => ({ amount: n ?? 0, i }))
    .filter(({ amount }) => amount > 0 && amount * 10 >= sum)
    .sort((a, b) => b.amount - a.amount || a.i - b.i)
    .slice(0, 3);
  return { amounts, top: new Set(top.map(({ i }) => i)) };
}

function formatAmount(amount: number | null) {
  if (amount === null) return "—";
  if (amount > 0 && amount < 0.01) return "<0,01 г";
  return grams.format(amount) + " г";
}

const holdMs = 1000;

function RemoveFoodButton({ remove }: { remove: () => void }) {
  const press = useRef<{id:number; x:number; y:number; started:number} | null>(null);
  const touchClick = useRef(false);
  const [holding, setHolding] = useState(false);
  function cancel() {
    press.current = null;
    setHolding(false);
  }
  useEffect(() => {
    function onHidden() { if (document.hidden) cancel(); }
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("blur", cancel);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  function inside(e: React.PointerEvent<HTMLButtonElement>) {
    const p=press.current;
    if (!p || p.id !== e.pointerId) return false;
    const r=e.currentTarget.getBoundingClientRect();
    return Math.hypot(e.clientX-p.x,e.clientY-p.y) <= 12 &&
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  return <button type="button" className="food-remove" aria-label="Убрать"
    title="На сенсорном экране удерживайте 1 секунду" data-holding={holding || undefined}
    style={{"--food-remove-duration": holdMs+"ms"} as React.CSSProperties}
    onPointerDown={e=>{
      touchClick.current=e.pointerType === "touch";
      if(e.pointerType !== "touch" || !e.isPrimary || e.button !== 0) { cancel(); return; }
      press.current={id:e.pointerId, x:e.clientX, y:e.clientY, started:performance.now()};
      setHolding(true);
    }}
    onPointerMove={e=>{ if(press.current?.id === e.pointerId && !inside(e)) cancel(); }}
    onPointerLeave={e=>{ if(press.current?.id === e.pointerId) cancel(); }}
    onPointerCancel={e=>{ if(press.current?.id === e.pointerId) cancel(); }}
    onLostPointerCapture={e=>{ if(press.current?.id === e.pointerId) cancel(); }}
    onPointerUp={e=>{
      if(press.current?.id !== e.pointerId) return;
      const confirmed=inside(e) && performance.now()-press.current.started >= holdMs;
      cancel();
      if(confirmed) remove();
    }}
    onContextMenu={e=>{ if(touchClick.current) e.preventDefault(); }}
    onClick={e=>{
      const pointer=(e.nativeEvent as PointerEvent).pointerType;
      if(pointer === "touch" || (touchClick.current && e.detail > 0 && !pointer)) return;
      remove();
    }}>
    <X />
    {holding && <svg className="food-remove-ring" viewBox="0 0 32 32" aria-hidden="true">
      <circle className="food-remove-track" cx="16" cy="16" r="14" />
      <circle className="food-remove-progress" cx="16" cy="16" r="14" pathLength="100" />
    </svg>}
  </button>;
}

export function NutritionList({ food, products, values, onEdit, onRemove, onReorder, onSaveCopy }: {
  food: Item[];
  products?: Product[];
  values: number[];
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
  onReorder: (food: Item[], movedId: string) => boolean;
  onSaveCopy: (food: Item[]) => boolean;
}) {
  const [active, select] = useState<number | null>(null);
  const isDish = useMemo(() => {
    const ids = new Set(products?.filter(p => p.recipe).map(cardId));
    const lookup = ids.size ? productLookup(products) : null;
    return (item: Item) => {
      const id = lookup?.identify(item);
      return id !== undefined && ids.has(id);
    };
  }, [products]);
  const contributions = active === null ? null : sources(food, active);
  return (
    <div className="nutrition-list" data-macro={active ?? undefined}>
      <div className="macros macro-controls" role="group" aria-label="Источники БЖУ">
        {macroNames.map((name, i) => (
          <button type="button" key={name} aria-pressed={active === i}
            onClick={() => select(active === i ? null : i)}>
            {name} <b>{values[i]} г</b>
          </button>
        ))}
      </div>
      {!food.length && <p>Здесь появятся продукты и порции за день.</p>}
      <MealGroups food={food} onReorder={onReorder} onSaveCopy={onSaveCopy} highlighted={contributions?.top}>
        {(a, i) => <>
          <button className="food-entry" title="Изменить порцию" aria-haspopup="dialog"
            onClick={() => onEdit(i)}>
            <span>{a.name}</span>
            <span className="food-entry-details">
              {isDish(a) && <small className="dish-badge">Блюдо</small>}
              <small>
                {a.pieces != null && a.pieces + " шт. · "}
                {a.estimated ? "≈ " : ""}
                {a.g.toLocaleString("ru-RU")} г
              </small>
            </span>
            {contributions && active !== null && (
              <span className="macro-amount">
                <span className="macro-label">
                  {contributions.top.has(i) && "Один из главных источников. "}
                  {macroNames[active]}{" "}
                </span>
                {formatAmount(contributions.amounts[i])}
              </span>
            )}
            <span className="end">{total([a])[0]} ккал</span>
          </button>
          <RemoveFoodButton remove={() => onRemove(i)} />
        </>}
      </MealGroups>
    </div>
  );
}
