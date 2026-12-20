import React, { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { formatBackup, maxBackupBytes, readBackup, restorePlan, type Book } from "./backup";

type Props = {
  current: Book | null;
  hasSavedData: boolean;
  recovery: string | null;
  close: () => void;
  apply: (next: Book) => string | undefined;
};

function download(source: string, prefix: string) {
  const url = URL.createObjectURL(new Blob([source], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = prefix + "-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  // Firefox читает blob после обработки клика.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function DiaryBackup({ current, hasSavedData, recovery, close, apply }: Props) {
  const [incoming, setIncoming] = useState<Book | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const request = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    return () => { request.current++; };
  }, []);

  const preview = incoming && current ? restorePlan(current, incoming) : null;
  const conflicts = !!(preview && (preview.dates.length || preview.cards.length));
  const pending = !!(preview && (preview.newDays || preview.newProducts));
  const days = incoming ? Object.keys(incoming.days).sort() : [];
  const save = (book: Book) => setError(apply(book) ?? "");
  return (
    <dialog className="backup-dialog" ref={dialog} aria-labelledby="backup-title"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <form className="backup-form" onSubmit={(event) => event.preventDefault()}>
        <h2 id="backup-title"><Download /> Резервная копия
          <button type="button" aria-label="Закрыть резервную копию" onClick={close}><X /></button>
        </h2>
        <p>Файл содержит личные записи и настройки. Никуда автоматически не отправляется.</p>
        {current && <button type="button" onClick={() => download(formatBackup(current), "quiet-day")}>
          Скачать дневник (JSON)
        </button>}
        {recovery !== null && <button type="button" onClick={() => download(recovery, "quiet-day-before-import")}>
          Скачать копию до последнего импорта
        </button>}
        <label className="backup-file">
          Выбрать файл для восстановления
          <input type="file" accept=".json,application/json" onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            const id = ++request.current;
            setIncoming(null);
            setConfirm(false);
            setError("");
            setLoading(!!file);
            if (!file) return;
            try {
              if (file.size > maxBackupBytes) throw new Error("Файл слишком большой (максимум 20 МБ).");
              const book = readBackup(await file.text());
              if (id === request.current) setIncoming(book);
            } catch (reason) {
              if (id === request.current)
                setError(reason instanceof Error ? reason.message : "Не удалось открыть файл.");
            } finally {
              if (id === request.current) setLoading(false);
            }
          }} />
        </label>
        {loading && <p role="status">Читаем файл…</p>}
        {incoming && (
          <section className="backup-preview" aria-label="Предпросмотр импорта">
            <h3>Что в файле</h3>
            <p>Дней: {days.length} · Порций: {Object.values(incoming.days).reduce((sum, day) => sum + day.food.length, 0)} · Карточек продуктов: {incoming.products?.length ?? 0}</p>
            {days.length > 0 && <p>Период: {days[0]} — {days.at(-1)}</p>}
            {preview && !confirm && (
              <>
                <p>При объединении добавятся дни: {preview.newDays}; карточки: {preview.newProducts}. Цели и план упражнений останутся текущими.</p>
                {conflicts && <p role="status">Есть расхождения. Объединение недоступно.
                  {preview.dates.length > 0 && " Даты: " + summarize(preview.dates) + "."}
                  {preview.cards.length > 0 && " Карточки: " + summarize(preview.cards) + "."}
                </p>}
                {!conflicts && !pending && <p>Новых дней и карточек нет.</p>}
              </>
            )}
            {confirm && <p>Текущий дневник будет заменён содержимым файла. Перед заменой сохраним копию в этом браузере.</p>}
            <div className="backup-actions">
              {!hasSavedData && <button className="primary" type="button" onClick={() => save(incoming)}>Восстановить дневник</button>}
              {hasSavedData && !confirm && (
                <>
                  {preview && <button type="button" disabled={conflicts || !pending} onClick={() => save(preview.book)}>Безопасно объединить</button>}
                  <button type="button" onClick={() => { setConfirm(true); setError(""); }}>Заменить дневник…</button>
                </>
              )}
              {confirm && <button type="button" onClick={() => save(incoming)}>Подтвердить замену</button>}
              <button type="button" onClick={() => {
                if (confirm) setConfirm(false);
                else setIncoming(null);
                setError("");
              }}>{confirm ? "Назад" : "Отменить импорт"}</button>
            </div>
          </section>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}

function summarize(values: string[]) {
  return values.slice(0, 5).join(", ") + (values.length > 5 ? " и ещё " + (values.length - 5) : "");
}
