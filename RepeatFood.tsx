import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, Check, History, X } from "lucide-react";
import { total, type Item } from "./food";
import { EditablePortion, Macros, validPortion } from "./ProductCard";

type Props = {
  destination: string;
  days: Record<string, { food: Item[] }>;
  onConfirm: (portions: Item[]) => void;
  onClose: () => void;
};

type Picked = { key: string; date: string; original: Item; portion: Item };

// Старым записям нужен стабильный ключ только на время выбора. Исходные дни не перезаписываем.
const legacyIds = new WeakMap<Item, string>();
function entryKey(date: string, item: Item) {
  let id = item.id ?? legacyIds.get(item);
  if (!id) {
    id = crypto.randomUUID();
    legacyIds.set(item, id);
  }
  return date + ":" + id;
}

const formatDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const label = (date: string) => formatDate.format(Date.parse(date));
const plural = new Intl.PluralRules("ru-RU");
function countLabel(n: number) {
  const form = plural.select(n);
  return n + " " + (form === "one" ? "позицию" : form === "few" ? "позиции" : "позиций");
}

export function RepeatFood({ destination, days, onConfirm, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const latest = new Date(Date.parse(destination) - 86400000).toISOString().slice(0, 10);
  const [source, setSource] = useState(latest);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Picked[]>([]);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { if (picking) picker.current?.focus(); }, [picking]);

  const entries = days[source]?.food ?? [];
  const portions = picked.map((row) => row.portion);
  const valid = portions.length > 0 && portions.every(validPortion);
  const [kcal, ...macros] = total(portions);
  function remove(key: string) {
    setPicked((rows) => rows.filter((row) => row.key !== key));
  }
  function confirm() {
    if (!valid || confirmed.current) return;
    confirmed.current = true;
    onConfirm(portions);
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} className="portion-editor repeat-food" aria-labelledby="repeat-heading"
      aria-describedby="repeat-destination" onClose={onClose}>
      <form onSubmit={(event) => event.preventDefault()}>
        <h2 id="repeat-heading">
          <History /> Повторить еду
          <button type="button" aria-label="Закрыть без сохранения" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </h2>
        <p id="repeat-destination">Добавить в дневник за <b>{label(destination)}</b></p>
        <div className="repeat-body">
          <div className="repeat-source">
            <div className="repeat-toolbar">
              <h3 aria-live="polite">{label(source)}</h3>
              <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>
                <CalendarDays /> {picking ? "Готово" : "Другая дата"}
              </button>
            </div>
            {picking && (
              <label className="line">
                Дата источника
                <input type="date" ref={picker} max={latest} defaultValue={source}
                  onChange={(e) => {
                    if (e.target.value && e.target.validity.valid) setSource(e.target.value);
                  }}
                  onBlur={(e) => { e.target.value = source; }}
                />
              </label>
            )}
            {!entries.length && <p>За этот день нет записей о еде.</p>}
            {entries.map((item) => {
              const key = entryKey(source, item);
              const checked = picked.some((row) => row.key === key);
              return (
                <label key={key} className="repeat-option">
                  <input type="checkbox" checked={checked} onChange={() => {
                    if (checked) remove(key);
                    else setPicked((rows) => [...rows, { key, date: source, original: item, portion: item }]);
                  }} />
                  <span>{item.name}
                    <small>{item.pieces != null && item.pieces + " шт. · "}{item.g.toLocaleString("ru-RU")} г</small>
                  </span>
                  <small>{total([item])[0]} ккал</small>
                </label>
              );
            })}
          </div>
          <div className="repeat-selection" role="group" aria-labelledby="picked-heading">
            <h3 id="picked-heading">Что выбрано</h3>
            {!picked.length && <p>Отметьте порции за один или несколько дней.</p>}
            {picked.map(({ key, date, original, portion }) => (
              <div className="repeat-copy" key={key} role="group" aria-label={original.name + ", " + label(date)}>
                <div className="repeat-toolbar">
                  <small>{label(date)}{validPortion(portion) && " · " + total([portion])[0] + " ккал"}</small>
                  <button type="button" aria-label={"Убрать из подборки " + original.name + " за " + label(date)}
                    onClick={() => remove(key)}><X /></button>
                </div>
                <EditablePortion item={original} portion={portion} onChange={(next) =>
                  setPicked((rows) => rows.map((row) => row.key === key ? { ...row, portion: next } : row))
                } />
                {!validPortion(portion) && <small role="alert">
                  {portion.pieces == null ? "Укажите вес от 0,1 г." : "Укажите целое количество от 1 шт."}
                </small>}
              </div>
            ))}
          </div>
        </div>
        {valid && <div className="repeat-totals" aria-live="polite">
          <b>≈ {kcal} ккал</b>
          <Macros values={macros} />
        </div>}
        <div className="repeat-actions">
          <button type="button" onClick={() => dialog.current?.close()}>Отмена</button>
          <button type="button" className="primary" disabled={!valid} onClick={confirm}>
            <Check /> Добавить {countLabel(picked.length)}
          </button>
        </div>
      </form>
    </dialog>
  );
}
