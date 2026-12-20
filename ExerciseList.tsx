import React, { useEffect, useRef, useState } from "react";
import { Check, GripVertical, X } from "lucide-react";

type Props = {
  names: string[];
  reps: Record<string, string>;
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

export function ExerciseList({ names, reps, completed = [], previous, onToggle, onNames, onReps }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{
    from: number;
    to: number;
    offset: number;
    height: number;
  } | null>(null);
  const [announcement, announce] = useState("");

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
        {names.map((name, i) => (
          <div
            key={name}
            className={"line exercise" + (preview?.from === i ? " moving" : "")}
            style={{ transform: "translateY(" + offset(i) + "px)" }}
          >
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
            <input
              aria-label={name}
              aria-describedby={previous.has(name) ? "reps-heading " + previousId(name) : "reps-heading"}
              type="number"
              min="0"
              placeholder="—"
              value={reps[name] || ""}
              onChange={(e) =>
                e.target.validity.valid && onReps(name, e.target.value)
              }
            />
            <button
              aria-label="Убрать упражнение"
              onClick={() => onNames(names.filter((n) => n !== name))}
            >
              <X />
            </button>
          </div>
        ))}
      </div>
      <span className="exercise-status" role="status">{announcement}</span>
    </>
  );
}
