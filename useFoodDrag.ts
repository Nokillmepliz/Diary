import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { Item } from "./food";

export type Meal = NonNullable<Item["meal"]> | "none";
export type Destination = { meal: Meal; slot: number };
type Point = { id: string; x: number; y: number };
type Gesture = Point & {
  pointer: number; startX: number; startY: number;
  handle: HTMLButtonElement; top: number;
  touch: boolean; ready: boolean; moved: boolean; timer?: number;
};
type Preview = Point & { target?: Destination; before?: string };
const touchHoldMs = 320;
const touchSlop = 8;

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
  const latestMove = useRef(move);
  useLayoutEffect(() => { latestMove.current = move; });
  const [preview, show] = useState<Preview | null>(null);
  const active = !!preview;

  function cancel() {
    window.clearTimeout(gesture.current?.timer);
    gesture.current = null;
    show(null);
  }
  function refresh() {
    if (gesture.current && list.current) show(locate(list.current, gesture.current));
  }
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    // Let the browser scroll until a stationary hold wins. A native non-passive
    // listener can prevent the first post-hold movement from starting a scroll.
    function touchMove(event: TouchEvent) {
      if (event.touches.length !== 1) { cancel(); return; }
      const current=gesture.current;
      if (!current?.touch || !current.ready) return;
      if (event.cancelable) event.preventDefault();
      const {clientX:x,clientY:y}=event.touches[0];
      current.x=x;
      current.y=y;
      if (Math.hypot(x-current.startX,y-current.startY) >= 5) current.moved=true;
      refresh();
    }
    function touchEnd(event: TouchEvent) {
      const current=gesture.current;
      if (!current?.touch) return;
      const point=event.changedTouches[0];
      cancel();
      if (!current.moved || !point || !list.current) return;
      const {target}=locate(list.current,{id:current.id,x:point.clientX,y:point.clientY});
      if (target) latestMove.current(current.id,target);
    }
    function touchCancel() {
      if (gesture.current?.touch) cancel();
    }
    function touchStart(event: TouchEvent) { if (event.touches.length > 1) cancel(); }
    function onHidden() { if (document.hidden) cancel(); }
    element.addEventListener("touchmove", touchMove, { passive:false });
    element.addEventListener("touchend", touchEnd);
    element.addEventListener("touchcancel", touchCancel);
    window.addEventListener("touchstart", touchStart, { passive:true });
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      element.removeEventListener("touchmove", touchMove);
      element.removeEventListener("touchend", touchEnd);
      element.removeEventListener("touchcancel", touchCancel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", onHidden);
      window.clearTimeout(gesture.current?.timer);
      gesture.current = null;
    };
  }, []);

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
        const touch=e.pointerType === "touch";
        if (!touch) e.currentTarget.setPointerCapture(e.pointerId);
        dragged.current = false;
        const current: Gesture = {
          id, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
          handle: e.currentTarget, top: e.currentTarget.getBoundingClientRect().top,
          touch, ready: !touch, moved: false,
        };
        gesture.current = current;
        if (touch) current.timer=window.setTimeout(() => {
          if (gesture.current !== current) return;
          current.ready = true;
          dragged.current = true;
          refresh();
        }, touchHoldMs);
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        const current = gesture.current;
        if (current?.pointer !== e.pointerId) return;
        current.x = e.clientX;
        current.y = e.clientY;
        const distance=Math.hypot(current.x-current.startX,current.y-current.startY);
        if (!current.ready) {
          if (distance >= touchSlop) {
            dragged.current = true;
            cancel();
          }
          return;
        }
        if (current.touch || (!current.moved && distance < 5)) return;
        current.moved = true;
        dragged.current = true;
        refresh();
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        const current=gesture.current;
        if (current?.pointer !== e.pointerId || current.touch) return;
        cancel();
        if (!current.moved || !list.current) return;
        const { target } = locate(list.current, { id, x: e.clientX, y: e.clientY });
        if (target) move(id, target);
      },
      onPointerCancel(e: PointerEvent<HTMLButtonElement>) {
        if (gesture.current?.pointer === e.pointerId && !(gesture.current.touch && gesture.current.ready)) cancel();
      },
      onLostPointerCapture(e: PointerEvent<HTMLButtonElement>) {
        if (gesture.current?.pointer === e.pointerId && !(gesture.current.touch && gesture.current.ready)) cancel();
      },
      onContextMenu(e: React.MouseEvent<HTMLButtonElement>) {
        if (gesture.current?.touch || (e.nativeEvent as globalThis.PointerEvent).pointerType === "touch") e.preventDefault();
      },
      onClick(e: React.MouseEvent<HTMLButtonElement>) {
        if (!e.detail || !dragged.current) open();
      },
    };
  }
  return { list, preview, handle };
}
