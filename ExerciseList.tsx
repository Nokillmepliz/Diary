import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, GripVertical, Plus, X } from "lucide-react";

type Props = {
  names: string[];
  reps: Record<string, string>;
  sets?: Record<string, number[]>;
  onSets: (name: string, values: number[]) => boolean;
  completed?: string[];
  previous: ReadonlyMap<string, string>;
  onToggle: (name: string) => void;
  onNames: (names: string[]) => void;
  onReps: (name: string, value: string) => void;
};

type Drag = {
  pointer: number;
  from: number;
  startY: number;
  clientY: number;
  rows: DOMRect[];
};

// В aria-describedby пробел разделяет идентификаторы, в названии он допустим.
const previousId = (name: string) => "previous-" + encodeURIComponent(name);

const setCount = (n: number) => n % 100 >= 11 && n % 100 <= 14 ? "подходов" :
  n % 10 === 1 ? "подход" : n % 10 >= 2 && n % 10 <= 4 ? "подхода" : "подходов";
function ApproachPanel({ name, values, legacy, onSave }: {
  name: string; values: number[]; legacy: string; onSave: (values: number[]) => boolean;
}) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  // A carried-over plan and a manually logged aggregate share the same
  // legacy field. Never promote an ambiguous total to a performed set.
  const [adoptedLegacy, setAdoptedLegacy] = useState<string | null>(null);
  const keep = adoptedLegacy === legacy;
  const input = useRef<HTMLInputElement>(null);
  const prior = /^\d+$/.test(legacy) && Number.isSafeInteger(+legacy) && +legacy > 0 ? +legacy : 0;
  const total = values.reduce((a, b) => a + b, 0);
  const mismatch = values.length > 0 && String(total) !== legacy;
  const number = /^\d+$/.test(draft) ? Number(draft) : NaN;
  const base = !values.length && prior && keep ? [prior] : values;
  const resulting = editing === null ? [...base, number] : values.map((n,i) => i === editing ? number : n);
  const valid = Number.isSafeInteger(number) && number > 0 && Number.isSafeInteger(resulting.reduce((a,b) => a+b,0));
  function clear() { setDraft(""); setEditing(null); setAdoptedLegacy(null); }
  function save() { if (valid && !mismatch && onSave(resulting)) clear(); }
  // An incoming sync can change the list while an editor is open. Don't keep
  // an index referring to a different approach after that change.
  const version = values.join(",");
  useEffect(() => { if (editing !== null) clear(); }, [version]);
  useEffect(() => { setAdoptedLegacy(null); }, [legacy, version]);
  return (
    <div className="approach-panel" aria-label={"Подходы упражнения " + name}>
      {mismatch && <p className="approach-note">Сумма подходов ({total}) отличается от сохранённых повторов ({legacy || "—"}). После проверки синхронизации можно восстановить сумму из списка.</p>}
      {mismatch && <button type="button" onClick={() => onSave(values)}>Восстановить сумму</button>}
      {!values.length && prior > 0 && <>
        <label className="approach-legacy">
          <input type="checkbox" checked={keep} onChange={e => setAdoptedLegacy(e.target.checked ? legacy : null)} />
          <span>Включить прежние {prior} как первый подход</span>
        </label>
        <small className="approach-note">Отметьте только если прежние повторы уже выполнены. Иначе запишется лишь новый подход.</small>
        {keep && <button type="button" className="approach-convert" onClick={() => { if (onSave([prior])) clear(); }}>Записать как первый подход</button>}
      </>}
      {values.length > 0 && (
        <ol className="approach-list">
          {values.map((n,i) => <li key={i}>
            <span>{i+1}.</span>
            <button type="button" className="approach-edit" disabled={mismatch} aria-label={name + ", изменить подход " + (i+1)} onClick={() => { setEditing(i); setDraft(String(n)); input.current?.focus(); }}>{n} повт.</button>
            <button type="button" className="approach-remove" aria-label={name + ", удалить подход " + (i+1)} disabled={mismatch} onClick={() => { if (onSave(values.filter((_,idx) => idx !== i))) clear(); }}><X /></button>
          </li>)}
        </ol>
      )}
      <div className="approach-add">
        <input ref={input} type="number" min="1" step="1" inputMode="numeric" placeholder="Повторы" aria-label={name + ", повторы подхода"} value={draft}
          onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); save(); } }} />
        <button type="button" disabled={!valid || mismatch} onClick={save}>{editing === null ? <><Plus /> Добавить</> : "Сохранить"}</button>
        {editing !== null && <button type="button" aria-label="Отменить изменение подхода" onClick={clear}><X /></button>}
      </div>
      {editing !== null && <small className="approach-note">Изменяется подход {editing+1}</small>}
    </div>
  );
}

export function ExerciseList({ names, reps, sets = {}, completed = [], previous, onToggle, onNames, onReps, onSets }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{
    from: number;
    to: number;
    offset: number;
    height: number;
  } | null>(null);
  const [announcement, announce] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= names.length) return;
    const next = names.slice();
    next.splice(from, 1);
    next.splice(to, 0, names[from]);
    onNames(next);
    announce(names[from] + ", позиция " + (to + 1) + " из " + names.length);
  }

  // Координаты строк фиксируем до сдвига, чтобы анимация не меняла цель.
  function position({ from, startY, clientY, rows }: Drag) {
    const row = rows[from];
    const offset = Math.max(
      rows[0].top - row.top,
      Math.min(clientY + window.scrollY - startY, rows[rows.length - 1].bottom - row.bottom),
    );
    // У длинного названия может быть несколько строк. Переставляем его,
    // когда ведущий край проходит середину соседнего упражнения.
    const middle = (index: number) => rows[index].top + rows[index].height / 2;
    let to = from;
    if (offset < 0) {
      while (to > 0 && row.top + offset < middle(to - 1)) to--;
    } else {
      while (to + 1 < rows.length && row.bottom + offset > middle(to + 1)) to++;
    }
    return { from, to, offset, height: row.height };
  }

  function cancel() {
    drag.current = null;
    setPreview(null);
  }

  const dragging = !!preview;
  useEffect(() => {
    if (!dragging) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") cancel();
    }
    let frame: number;
    function scroll() {
      const current = drag.current;
      if (!current) return;
      const y = current.clientY;
      const step = y < 48 ? -8 : y > window.innerHeight - 48 ? 8 : 0;
      if (step) {
        const before = window.scrollY;
        window.scrollBy(0, step);
        if (window.scrollY !== before) setPreview(position(current));
      }
      frame = requestAnimationFrame(scroll);
    }
    frame = requestAnimationFrame(scroll);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
    };
  }, [dragging]);

  function offset(index: number) {
    if (!preview) return 0;
    const { from, to, offset, height } = preview;
    if (index === from) return offset;
    if (from < index && index <= to) return -height;
    if (to <= index && index < from) return height;
    return 0;
  }

  return (
    <>
      {names.length > 0 && <small className="reps-heading" id="reps-heading">Повторы</small>}
      <div ref={list} className={dragging ? "exercises dragging" : "exercises"}>
        {names.map((name, i) => {
          const values = Object.hasOwn(sets, name) ? sets[name] : [];
          const open = expanded === name;
          const total = values.reduce((a,b) => a+b,0);
          const mismatch = values.length > 0 && String(total) !== (reps[name] || "");
          return <div key={name} className={"exercise-wrap" + (preview?.from === i ? " moving" : "")}
            style={{ transform: "translateY(" + offset(i) + "px)" }}>
          <div className="line exercise">
            {names.length > 1 && (
              <button
                type="button"
                className="grip"
                aria-label={"Переместить " + name}
                aria-keyshortcuts="ArrowUp ArrowDown"
                title="Перетащите или используйте стрелки ↑ и ↓"
                onKeyDown={(e) => {
                  if (drag.current || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
                  e.preventDefault();
                  const handle = e.currentTarget;
                  move(i, i + (e.key === "ArrowUp" ? -1 : 1));
                  requestAnimationFrame(() => handle.focus());
                }}
                onPointerDown={(e) => {
                  if (!e.isPrimary || e.button !== 0 || drag.current) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    pointer: e.pointerId,
                    from: i,
                    startY: e.pageY,
                    clientY: e.clientY,
                    rows: Array.from(list.current!.children, (row) => row.getBoundingClientRect()),
                  };
                }}
                onPointerMove={(e) => {
                  const current = drag.current;
                  if (current?.pointer !== e.pointerId) return;
                  current.clientY = e.clientY;
                  setPreview(position(current));
                }}
                onPointerUp={(e) => {
                  const current = drag.current;
                  if (current?.pointer !== e.pointerId) return;
                  current.clientY = e.clientY;
                  move(i, position(current).to);
                  cancel();
                }}
                onLostPointerCapture={cancel}
                onPointerCancel={cancel}
              >
                <GripVertical />
              </button>
            )}
            <span>
              <span className="exercise-name">{name}</span>
              {previous.has(name) && (
                <small className="previous-reps" id={previousId(name)}>
                  В прошлый раз: {previous.get(name)}
                </small>
              )}
            </span>
            <button
              type="button"
              className="completion"
              aria-label={"Выполнено — " + name}
              aria-pressed={completed.includes(name)}
              onClick={() => onToggle(name)}
            >
              <span aria-hidden="true"><Check strokeWidth={3} /></span>
            </button>
            <div className="exercise-reps-group">
            <input
              aria-label={name}
              aria-describedby={previous.has(name) ? "reps-heading " + previousId(name) : "reps-heading"}
              type="number"
              min="0"
              placeholder="—"
              value={reps[name] || ""}
              readOnly={values.length > 0}
              onChange={(e) =>
                e.target.validity.valid && onReps(name, e.target.value)
              }
            />
            <button type="button" className={"approach-toggle" + (mismatch ? " approach-mismatch" : "")} aria-expanded={open}
              aria-label={"Подходы — " + name} title={mismatch ? "Проверьте расхождение суммы после синхронизации" : values.length ? values.length + " " + setCount(values.length) : "Добавить подходы"}
              onClick={() => setExpanded(open ? null : name)}>
              {mismatch && "! "}{values.length ? values.length + " подх." : "Подходы"} <ChevronDown />
            </button>
            </div>
            <button
              aria-label="Убрать упражнение"
              onClick={() => onNames(names.filter((n) => n !== name))}
            >
              <X />
            </button>
          </div>
          {open && <ApproachPanel name={name} values={values} legacy={reps[name] || ""} onSave={values => onSets(name, values)} />}
          </div>;
        })}
      </div>
      <span className="exercise-status" role="status">{announcement}</span>
    </>
  );
}
