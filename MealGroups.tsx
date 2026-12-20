import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, GripVertical, X } from "lucide-react";
import { entryId, type Item } from "./food";
import { useFoodDrag, type Destination, type Meal } from "./useFoodDrag";

const labels = { breakfast: "Завтрак", lunch: "Обед", dinner: "Ужин", none: "Без группы" };
const meals = Object.keys(labels) as Meal[];
const groupOf = (item: Item) => item.meal && meals.includes(item.meal) ? item.meal : "none";

function MoveDialog({ item, position, length, onMove, onClose }: {
  item: Item;
  position: number;
  length: number;
  onMove: (meal: Meal, slot?: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const meal = groupOf(item);
  return (
    <dialog className="portion-editor meal-menu" ref={dialog} onClose={onClose}
      aria-labelledby="move-title" aria-describedby="move-description">
      <form method="dialog">
        <h2 id="move-title">Переместить в… <button aria-label="Закрыть"><X /></button></h2>
        <div id="move-description">
          <b>{item.name}</b> · {item.g.toLocaleString("ru-RU")} г
          <small>{labels[meal]} · позиция {position + 1} из {length}</small>
        </div>
        <div className="move-actions">
          <button type="button" disabled={!position} onClick={() => onMove(meal, position - 1)}>
            <ArrowUp /> Выше
          </button>
          <button type="button" disabled={position === length - 1} onClick={() => onMove(meal, position + 1)}>
            <ArrowDown /> Ниже
          </button>
        </div>
        <small>В конец группы</small>
        <div className="move-actions">
          {meals.map((key) => (
            <button type="button" key={key} onClick={() => onMove(key)}>{labels[key]}</button>
          ))}
        </div>
      </form>
    </dialog>
  );
}

export function MealGroups({ food, onReorder, highlighted, children }: {
  food: Item[];
  onReorder: (items: Item[]) => void;
  highlighted?: Set<number>;
  children: (item: Item, index: number) => React.ReactNode;
}) {
  const [menu, setMenu] = useState<string | null>(null);
  const [message, announce] = useState("");
  const focus = useRef<string | null>(null);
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
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>(".meal-grip");
    Array.from(buttons ?? []).find((button) => button.dataset.id === focus.current)?.focus();
    focus.current = null;
  });

  function move(id: string, { meal, slot }: Destination) {
    const row = rows.find((entry) => entry.id === id);
    if (!row) return;
    const destination = groups.find((group) => group.meal === meal);
    if (!destination || slot < 0) return;
    const length = destination.entries.filter((entry) => entry.id !== id).length + 1;
    const position = Math.min(slot, length - 1);
    const unchanged = destination.entries[position] === row;
    if (unchanged && !menu) return;
    focus.current = id;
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
    onReorder(next);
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
            <h3 id={"meal-" + meal}>{labels[meal]}</h3>
            {!entries.length && <small className="empty-meal">Перенесите сюда</small>}
            {entries.map(({ item, index, id }, position) => (
              <div className={"line meal-row" + (highlighted?.has(index) ? " macro-source" : "")}
                key={id} data-entry={id} data-moving={preview?.id === id || undefined}
                data-insert-before={preview?.before === id || undefined}>
                <button type="button" className="meal-grip" data-id={id} aria-label="Переместить в…"
                  aria-describedby={"portion-" + index} aria-haspopup="dialog"
                  aria-keyshortcuts="ArrowUp ArrowDown" title="Перетащите или нажмите для перемещения"
                  {...handle(id, () => setMenu(id))}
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
      {selected && siblings && <MoveDialog item={selected.item}
        position={siblings.indexOf(selected)} length={siblings.length}
        onClose={() => { focus.current = selected.id; setMenu(null); }}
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
