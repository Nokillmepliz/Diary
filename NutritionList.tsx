import React, { useState } from "react";
import { X } from "lucide-react";
import { total, type Item } from "./food";
import { macroNames } from "./ProductCard";
import { MealGroups } from "./MealGroups";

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

export function NutritionList({ food, values, onEdit, onRemove, onReorder, onSaveCopy }: {
  food: Item[];
  values: number[];
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
  onReorder: (food: Item[]) => void;
  onSaveCopy: (food: Item[]) => boolean;
}) {
  const [active, select] = useState<number | null>(null);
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
            <small>
              {a.pieces != null && a.pieces + " шт. · "}
              {a.estimated ? "≈ " : ""}
              {a.g.toLocaleString("ru-RU")} г
            </small>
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
          <button aria-label="Убрать" onClick={() => onRemove(i)}><X /></button>
        </>}
      </MealGroups>
    </div>
  );
}
