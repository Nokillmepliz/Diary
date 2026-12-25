import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Copy, GripVertical, X } from "lucide-react";
import { entryId, newFoodEntry, total, type Item } from "./food";
import { useFoodDrag, type Destination, type Meal } from "./useFoodDrag";

const labels = { breakfast: "Завтрак", lunch: "Обед", dinner: "Ужин", none: "Без группы" };
const meals = Object.keys(labels) as Meal[];
const groupOf = (item: Item) => item.meal && meals.includes(item.meal) ? item.meal : "none";

// После закрытия окна второй клик может попасть на другую кнопку под ним.
function guardSecondClick({ clientX, clientY, detail }: React.MouseEvent) {
  if (!detail) return;
  const options = { capture: true, signal: AbortSignal.timeout(400) };
  function guard(event: MouseEvent) {
    if (event.type === "click" && !event.detail) return;
    if (event.target instanceof Element && event.target.closest("dialog")) return;
    if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > 5) return;
    event.preventDefault();
    event.stopPropagation();
  }
  document.addEventListener("pointerdown", guard, options);
  document.addEventListener("mousedown", guard, options);
  document.addEventListener("click", guard, options);
}

function PortionMenu({ item, position, length, onMove, onRepeat, onClose }: {
  item: Item;
  position: number;
  length: number;
  onMove: (meal: Meal, slot?: number) => void;
  onRepeat: (meal: Meal) => boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const firstGroup = useRef<HTMLButtonElement>(null);
  const [repeat, setRepeat] = useState(false);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useLayoutEffect(() => {
    if (repeat) firstGroup.current?.focus();
  }, [repeat]);
  const meal = groupOf(item);
  function choose(key: Meal, event: React.MouseEvent) {
    if (!repeat) return onMove(key);
    if (saving.current) return;
    saving.current = true;
    if (onRepeat(key)) guardSecondClick(event);
    else {
      saving.current = false;
      setFailed(true);
    }
  }
  return (
    <dialog className="portion-editor meal-menu" ref={dialog} onClose={onClose}
      aria-labelledby="move-title" aria-describedby="move-description">
      <form method="dialog" onKeyDown={(e) => {
        if (e.key === "Enter" && e.repeat) e.preventDefault();
      }}>
        <h2 id="move-title">
          {repeat ? "Повторить в…" : "Переместить в…"}
          <button aria-label="Закрыть"><X /></button>
        </h2>
        <div id="move-description">
          <b>{item.name}</b> · {repeat && item.pieces != null && item.pieces + " шт. · "}
          {item.g.toLocaleString("ru-RU")} г
          {repeat ? " · " + total([item])[0] + " ккал" :
            <small>{labels[meal]} · позиция {position + 1} из {length}</small>}
        </div>
        {!repeat && (
          <div className="move-actions">
            <button type="button" disabled={!position} onClick={() => onMove(meal, position - 1)}>
              <ArrowUp /> Выше
            </button>
            <button type="button" disabled={position === length - 1} onClick={() => onMove(meal, position + 1)}>
              <ArrowDown /> Ниже
            </button>
          </div>
        )}
        <small>В конец группы</small>
        <div className="move-actions">
          {meals.map((key, index) => (
            <button type="button" key={key} ref={index === 0 ? firstGroup : null}
              onClick={(event) => choose(key, event)}>{labels[key]}</button>
          ))}
        </div>
        {!repeat && <button type="button" className="primary" onClick={() => setRepeat(true)}>
          <Copy /> Повторить в…
        </button>}
        {failed && <small className="weight-error" role="alert">Не удалось сохранить порцию. Попробуйте ещё раз.</small>}
      </form>
    </dialog>
  );
}

function MealTotals({ food }: { food: Item[] }) {
  // Same aggregation/rounding as the totals of the selected date, scoped to this group.
  const [kcal, protein, fat, carb] = total(food);
  return (
    <div className="meal-totals" role="group"
      aria-label={`Калорийность ${kcal} ккал, белки ${protein} г, жиры ${fat} г, углеводы ${carb} г`}>
      <b className="meal-kcal" aria-hidden="true">{kcal} ккал</b>
      <span className="meal-protein" aria-hidden="true">Б {protein}</span>
      <span className="meal-fat" aria-hidden="true">Ж {fat}</span>
      <span className="meal-carb" aria-hidden="true">У {carb}</span>
    </div>
  );
}

export function MealGroups({ food, onReorder, onSaveCopy, highlighted, children }: {
  food: Item[];
  onReorder: (items: Item[], movedId: string) => boolean;
  onSaveCopy: (items: Item[]) => boolean;
  highlighted?: Set<number>;
  children: (item: Item, index: number) => React.ReactNode;
}) {
  const [menu, setMenu] = useState<string | null>(null);
  const [message, announce] = useState("");
  const focus = useRef<{ id: string; copy?: boolean } | null>(null);
  const rows = food.map((item, index) => ({ item, index, id: entryId(item) }));
  const groups = meals.map((meal) => ({
    meal, entries: rows.filter(({ item }) => groupOf(item) === meal),
  }));
  const { list, preview, handle } = useFoodDrag(move);
  const moving = rows.find((row) => row.id === preview?.id);
  const selected = rows.find((row) => row.id === menu);
  const siblings = selected && groups.find((group) => group.meal === groupOf(selected.item))?.entries;
  const target = preview?.target;

  useLayoutEffect(() => {
    if (!focus.current || menu) return;
    const { id, copy } = focus.current;
    const elements = list.current?.querySelectorAll<HTMLElement>(".meal-row");
    const row = Array.from(elements ?? []).find((element) => element.dataset.entry === id);
    if (copy) {
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    } else row?.querySelector<HTMLButtonElement>(".meal-grip")?.focus();
    focus.current = null;
  });

  function repeat(meal: Meal) {
    if (!selected) return false;
    const copy = newFoodEntry(selected.item);
    if (meal !== "none") copy.meal = meal;
    const next = food.slice();
    const last = groups.find((group) => group.meal === meal)?.entries.at(-1);
    const end = last ? last.index + 1 :
      food.findIndex((item) => meals.indexOf(groupOf(item)) > meals.indexOf(meal));
    next.splice(end < 0 ? next.length : end, 0, copy);
    if (!onSaveCopy(next)) return false;
    focus.current = { id: entryId(copy), copy: true };
    setMenu(null);
    announce("Добавлено в „" + labels[meal] + "“");
    return true;
  }

  function move(id: string, { meal, slot }: Destination) {
    const row = rows.find((entry) => entry.id === id);
    if (!row) return;
    const destination = groups.find((group) => group.meal === meal);
    if (!destination || slot < 0) return;
    const length = destination.entries.filter((entry) => entry.id !== id).length + 1;
    const position = Math.min(slot, length - 1);
    const unchanged = destination.entries[position] === row;
    if (unchanged && !menu) return;
    focus.current = { id };
    setMenu(null);
    if (unchanged) return;

    // Порядок задаётся массивом еды открытой даты. Меняем только переносимую порцию.
    const moved = { ...row.item, id };
    if (meal === "none") delete moved.meal;
    else moved.meal = meal;
    const next = groups.flatMap((group) => {
      const entries = group.entries.filter((entry) => entry.id !== id).map((entry) => entry.item);
      if (group === destination) entries.splice(position, 0, moved);
      return entries;
    });
    if (!onReorder(next, id)) return;
    announce(moved.name + ", " + labels[meal] + ", позиция " + (position + 1) + " из " + length);
  }

  return (
    <div ref={list} className={preview ? "meals meal-dragging" : "meals"}>
      {groups.map(({ meal, entries }) => {
        if (!entries.length && !preview) return null;
        const over = target?.meal === meal;
        return (
          <div className="meal" role="group" aria-labelledby={"meal-" + meal} key={meal}
            data-meal={meal} data-target={over || undefined}
            data-insert-end={over && !preview?.before || undefined}>
            <div className="meal-heading">
              <h3 id={"meal-" + meal}>{labels[meal]}</h3>
              {!!entries.length && <MealTotals food={entries.map(({ item }) => item)} />}
            </div>
            {!entries.length && <small className="empty-meal">Перенесите сюда</small>}
            {entries.map(({ item, index, id }, position) => (
              <div className={"line meal-row" + (highlighted?.has(index) ? " macro-source" : "")}
                tabIndex={-1} role="group" aria-labelledby={"portion-" + index}
                key={id} data-entry={id} data-moving={preview?.id === id || undefined}
                data-insert-before={preview?.before === id || undefined}>
                <button type="button" className="meal-grip" data-id={id} aria-label="Переместить в…"
                  aria-describedby={"portion-" + index} aria-haspopup="dialog"
                  aria-keyshortcuts="ArrowUp ArrowDown" title="Перетащите или нажмите, чтобы переместить или повторить"
                  {...handle(id, () => { announce(""); setMenu(id); })}
                  onKeyDown={(e) => {
                    if (preview || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
                    e.preventDefault();
                    move(id, { meal, slot: position + (e.key === "ArrowUp" ? -1 : 1) });
                  }}>
                  <GripVertical />
                </button>
                <span className="meal-description" id={"portion-" + index}>
                  {item.name}, {item.g.toLocaleString("ru-RU")} г, {labels[meal]}, позиция {position + 1}
                </span>
                {children(item, index)}
              </div>
            ))}
          </div>
        );
      })}
      <span role="status" className="meal-description">{message}</span>
      {selected && siblings && <PortionMenu item={selected.item} onRepeat={repeat}
        position={siblings.indexOf(selected)} length={siblings.length}
        onClose={() => { focus.current = { id: selected.id }; setMenu(null); }}
        onMove={(meal, slot) => move(selected.id, { meal, slot: slot ?? food.length })} />}
      {preview && moving && createPortal(
        <div className="meal-ghost" aria-hidden="true"
          style={{ left: Math.max(8, Math.min(preview.x + 12, innerWidth - 232)),
            top: preview.y > innerHeight - 92 ? preview.y - 84 : preview.y + 14 }}>
          <b>{moving.item.name}</b>
          <small>{target ? labels[target.meal] + " · позиция " + (target.slot + 1) : "Вне группы · отмена"}</small>
        </div>, document.body,
      )}
    </div>
  );
}
