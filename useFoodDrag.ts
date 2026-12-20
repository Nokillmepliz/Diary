import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { Item } from "./food";

export type Meal = NonNullable<Item["meal"]> | "none";
export type Destination = { meal: Meal; slot: number };
type Point = { id: string; x: number; y: number };
type Gesture = Point & {
  pointer: number; startX: number; startY: number;
  handle: HTMLButtonElement; top: number;
};
type Preview = Point & { target?: Destination; before?: string };

// Слот считаем без переносимой строки. Пунктир не занимает места в раскладке.
function locate(list: HTMLElement, { id, x, y }: Point): Preview {
  const point = { id, x, y };
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return point;
  for (const section of list.querySelectorAll<HTMLElement>("[data-meal]")) {
    const box = section.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y >= box.bottom) continue;
    const meal = section.dataset.meal as Meal;
    let slot = 0;
    for (const row of section.querySelectorAll<HTMLElement>("[data-entry]")) {
      if (row.dataset.entry === id) continue;
      const rect = row.getBoundingClientRect();
      if (y < rect.top + rect.height / 2)
        return { ...point, target: { meal, slot }, before: row.dataset.entry };
      slot++;
    }
    return { ...point, target: { meal, slot } };
  }
  return point;
}

export function useFoodDrag(move: (id: string, target: Destination) => void) {
  const list = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const dragged = useRef(false);
  const [preview, show] = useState<Preview | null>(null);
  const active = !!preview;

  function cancel() {
    gesture.current = null;
    show(null);
  }
  function refresh() {
    if (gesture.current && list.current) show(locate(list.current, gesture.current));
  }
  useLayoutEffect(() => {
    const start = gesture.current;
    if (!active || !start) return;
    // Новые секции сверху не должны уехать под указатель при сортировке внутри группы.
    const shift = start.handle.getBoundingClientRect().top - start.top;
    const before = window.scrollY;
    if (shift) window.scrollBy(0, shift);
    const compensation = window.scrollY - before;
    refresh();
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") cancel();
    }
    let frame: number;
    function scroll() {
      const current = gesture.current;
      if (!current) return;
      const step = current.y < 48 ? -9 : current.y > innerHeight - 48 ? 9 : 0;
      if (step) window.scrollBy(0, step);
      frame = requestAnimationFrame(scroll);
    }
    frame = requestAnimationFrame(scroll);
    window.addEventListener("scroll", refresh);
    window.addEventListener("resize", refresh);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", refresh);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
      if (compensation) window.scrollBy(0, -compensation);
    };
  }, [active]);

  function handle(id: string, open: () => void) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button !== 0 || gesture.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        dragged.current = false;
        gesture.current = {
          id, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
          handle: e.currentTarget, top: e.currentTarget.getBoundingClientRect().top,
        };
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        const current = gesture.current;
        if (current?.pointer !== e.pointerId) return;
        current.x = e.clientX;
        current.y = e.clientY;
        if (!dragged.current && Math.hypot(current.x - current.startX, current.y - current.startY) < 5) return;
        dragged.current = true;
        refresh();
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        if (gesture.current?.pointer !== e.pointerId) return;
        cancel();
        if (!dragged.current || !list.current) return;
        const { target } = locate(list.current, { id, x: e.clientX, y: e.clientY });
        if (target) move(id, target);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClick(e: React.MouseEvent<HTMLButtonElement>) {
        if (!e.detail || !dragged.current) open();
      },
    };
  }
  return { list, preview, handle };
}
