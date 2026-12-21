import React, { useEffect, useRef, useState } from "react";
import { Archive, ChevronLeft } from "lucide-react";
import { cardId, type Product } from "./foodEditor";

export function HiddenCards({ products, restore, onClose }: {
  products?: Product[];
  restore: (card: Product) => boolean;
  onClose: () => void;
}) {
  const hidden = (products ?? []).filter((p) => p.hidden).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string }>();
  useEffect(() => { heading.current?.focus(); }, []);
  return <div className="shade">
    <form className="hidden-cards" role="dialog" aria-modal="true" aria-labelledby="hidden-cards-title"
      onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); onClose(); }
      }}>
      <h2 id="hidden-cards-title" ref={heading} tabIndex={-1}><Archive /> Скрытые карточки</h2>
      <p>Эти продукты и блюда не предлагаются в поиске. Записи в дневнике и состав блюд не меняются.</p>
      {hidden.length ? <ul>
        {hidden.map((p) => <li key={cardId(p)}>
          <div><span>{p.name}</span><small>{p.recipe ? "Блюдо" : "Продукт"}</small></div>
          <button type="button" aria-label={"Вернуть в поиск: " + p.name} onClick={() => {
            if (restore(p)) {
              setNotice({ ok: true, message: "Карточка снова видна в поиске: " + p.name });
              heading.current?.focus();
            } else setNotice({ ok: false, message: "Не удалось вернуть карточку. Попробуйте ещё раз." });
          }}>Вернуть в поиск</button>
        </li>)}
      </ul> : <p>Пока нет скрытых карточек.</p>}
      {notice && <small role={notice.ok ? "status" : "alert"}>{notice.message}</small>}
      <button type="button" onClick={onClose}><ChevronLeft /> Назад в настройки</button>
    </form>
  </div>;
}
