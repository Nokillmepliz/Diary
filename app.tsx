import React, { useState as state } from "react";
import { createRoot } from "react-dom/client";
import {
  Sprout,
  ChevronLeft,
  ChevronRight,
  Settings2,
  Utensils,
  Footprints,
  Feather,
  Plus,
  X,
  CalendarDays,
  Scale,
  Check,
  Activity,
} from "lucide-react";
import { parse, total, type Item } from "./food";
import { normalizeWeight, WeightInput } from "./WeightInput";
const key = "quiet-day-v1";
const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
type Day = {
  food: Item[];
  note: string;
  weight: string;
  steps: string;
  reps: Record<string, string>;
  names: string[];
};
type Book = {
  start: string;
  initial: string;
  target: string;
  kcal: string;
  goal: string;
  names: string[];
  days: Record<string, Day>;
};
function App() {
  const [book, set] = state<Book>(() => {
      try {
        return JSON.parse(localStorage.getItem(key)!) || null;
      } catch {
        return null;
      }
    }),
    [date, go] = state(today),
    [modal, show] = state(""),
    [error, fail] = state(false),
    [items, list] = state<Item[]>([]);
  function save(b: Book) {
    set(b);
    try {
      localStorage.setItem(key, JSON.stringify(b));
      fail(false);
    } catch {
      fail(true);
    }
  }
  const b =
    book ||
    ({
      start: date,
      days: {},
      names: [],
      initial: "",
      target: "",
      kcal: "",
      goal: "",
    } as Book);
  const d: Day = b.days[date] || {
    food: [],
    note: "",
    steps: "",
    weight: "",
    names: [...b.names],
    reps: {},
  };
  function update(p: Partial<Day>, names = b.names) {
    save({ ...b, names, days: { ...b.days, [date]: { ...d, ...p } } });
  }
  const [k, p, f, c] = total(d.food),
    left = +b.kcal - k;
  const shift = (n: number) =>
    go(new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10));
  const settings = !book || modal === "settings";
  return (
    <main>
      <header>
        <strong>
          <Sprout /> Тихий день
        </strong>
        <small>
          {error
            ? "Не удалось сохранить — проверьте хранилище браузера"
            : book
              ? "✓ Сохранено на устройстве"
              : ""}
        </small>
        <button aria-label="Настройки" onClick={() => show("settings")}>
          <Settings2 />
        </button>
      </header>
      <section className="hero">
        <svg
          viewBox="0 0 760 180"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <circle cx="488" cy="68" r="44" fill="#efbc7c" />
          <path fill="#c6d6c6" d="M0 180Q220 100 300 110T540 75T760 42V180" />
          <path fill="#98b9ad" d="M120 180Q320 69 466 125T760 66V180" />
          <path fill="#699486" d="M280 180Q410 149 520 132T760 75V180" />
          <path fill="#406e61" d="M430 180Q650 99 760 130V180" />
          {[560, 590, 610, 675, 710, 735].map((x, i) => (
            <path
              key={x}
              transform={
                "translate(" +
                x +
                " " +
                (157 - i * 4) +
                ") scale(" +
                ((i % 3) + 2) * 0.34 +
                ")"
              }
              fill="#365f53"
              d="M0 -88L-13 -50H-8L-19 -25H-12L-24 0H24L12 -25H19L8 -50H13Z"
            />
          ))}
          <path
            stroke="#527567"
            strokeWidth="2"
            fill="none"
            d="M350 50q8 -1 12 6q3 -8 12 -9M389 34q6 0 9 5q3 -7 9 -7"
          />
        </svg>
        <div className="row">
          <button disabled={date <= b.start} onClick={() => shift(-1)}>
            <ChevronLeft />
          </button>
          <h1>
            День {1 + (Date.parse(date) - Date.parse(b.start)) / 86400000}
          </h1>
          <button disabled={date >= today()} onClick={() => shift(1)}>
            <ChevronRight />
          </button>
        </div>
        <div className="row">
          <label className="date">
            <CalendarDays />
            {new Date(date + "T12:00").toLocaleDateString("ru", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            <input
              type="date"
              min={b.start}
              max={today()}
              value={date}
              onChange={(e) => {
                let v = e.target.value;
                if (v >= b.start && v <= today()) go(v);
              }}
            />
          </label>
          {date !== today() && (
            <button onClick={() => go(today())}>Сегодня</button>
          )}
        </div>
      </section>
      <div className="grid">
        <div>
          <section>
            <h2>
              <Utensils /> Питание{" "}
              <button
                className="primary"
                onClick={() => {
                  list([]);
                  show("food");
                }}
              >
                <Plus /> Добавить
              </button>
            </h2>
            <div className="row">
              <b>≈ {k} ккал</b>
              <small>из {b.kcal}</small>
              <span className="end">
                {left >= 0 ? "Осталось " : "Сверх цели "}
                {Math.abs(left)} ккал
              </span>
            </div>
            <progress max={+b.kcal || 1} value={k} />
            <div className="macros">
              {["Белки", "Жиры", "Углеводы"].map((x, i) => (
                <span key={x}>
                  {x} <b>{[p, f, c][i]} г</b>
                </span>
              ))}
            </div>
            {!d.food.length && <p>Здесь появятся продукты и порции за день.</p>}
            {d.food.map((a, i) => (
              <div className="line" key={i}>
                <span title={a.original}>{a.name}</span>
                <small>
                  {a.estimated ? "≈ " : ""}
                  {a.g} г
                </small>
                <span className="end">{total([a])[0]} ккал</span>
                <button
                  aria-label="Убрать"
                  onClick={() =>
                    update({ food: d.food.filter((_, j) => i !== j) })
                  }
                >
                  <X />
                </button>
              </div>
            ))}
            {k > 400 && c * 4 > k * 0.65 && p * 4 < k * 0.12 && (
              <p>Хочется добавить белка? Можно взять творог или яйцо.</p>
            )}
          </section>
          <section>
            <h2>
              <Activity /> Активность
              <button onClick={() => show("exercise")}>
                <Plus /> Упражнение
              </button>
            </h2>
            <label className="line">
              <Footprints /> Шаги
              <input
                type="number"
                placeholder="—"
                min="0"
                value={d.steps}
                onChange={(e) =>
                  e.target.validity.valid && update({ steps: e.target.value })
                }
              />
              {b.goal && " из " + b.goal}
            </label>
            {d.names.map((x) => (
              <div className="line" key={x}>
                {x}
                <input
                  aria-label={x}
                  type="number"
                  min="0"
                  placeholder="—"
                  value={d.reps[x] || ""}
                  onChange={(e) =>
                    e.target.validity.valid &&
                    update({ reps: { ...d.reps, [x]: e.target.value } })
                  }
                />
                раз
                <button
                  aria-label="Убрать упражнение"
                  onClick={() => {
                    let names = d.names.filter((n) => n !== x);
                    update({ names }, date === today() ? names : b.names);
                  }}
                >
                  <X />
                </button>
              </div>
            ))}
          </section>
        </div>
        <div className="right">
          <section>
            <h2>
              <Scale /> Утренний вес
            </h2>
            <label className="row">
              Старт {b.initial.replace(".", ",")} · Цель {b.target.replace(".", ",")} кг
              <WeightInput
                key={date}
                value={d.weight}
                onSave={(weight) => update({ weight })}
              />
              кг
            </label>
            <WeightProgress
              start={b.initial}
              goal={b.target}
              weight={d.weight}
            />
          </section>
          <section className="notes">
            <h2>
              <Feather /> Мои заметки
            </h2>
            <textarea
              placeholder="Что запомнилось сегодня?"
              value={d.note}
              onChange={(e) => update({ note: e.target.value })}
            />
          </section>
        </div>
      </div>
      {(modal || !book) && (
        <div className="shade">
          <form
            key={modal}
            onSubmit={(e) => {
              e.preventDefault();
              const data = Object.fromEntries(
                new FormData(e.currentTarget),
              ) as Record<string, string>;
              if (settings) {
                for (const name of ["initial", "target"])
                  data[name] = normalizeWeight(data[name]);
                const next = { ...b, ...data, start: b.start, days: b.days };
                if (!book) next.days[date] = { ...d, weight: data.initial };
                save(next);
              } else if (modal === "food")
                update({ food: d.food.concat(items) });
              else {
                let x = data.exercise.trim();
                if (!x || d.names.includes(x)) return;
                let names = [...d.names, x];
                update({ names }, date === today() ? names : b.names);
              }
              show("");
            }}
          >
            <h2>
              <Sprout />
              {settings
                ? book
                  ? "Мои цели"
                  : "Начнём дневник"
                : modal === "food"
                  ? "Добавить еду"
                  : "Новое упражнение"}
              {book && (
                <button type="button" onClick={() => show("")}>
                  <X />
                </button>
              )}
            </h2>
            {settings ? (
              <>
                {(["initial", "target", "kcal", "goal"] as const).map(
                  (name, i) => (
                    <label className="line" key={name}>
                      {
                        [
                          "Начальный вес, кг",
                          "Желаемый вес, кг",
                          "Цель в день, ккал",
                          "Шаги, по желанию",
                        ][i]
                      }
                      {name === "initial" || name === "target" ? (
                        <WeightInput name={name} value={b[name]} />
                      ) : (
                        <input
                          name={name}
                          defaultValue={b[name]}
                          type="number"
                          min="1"
                          required={name === "kcal"}
                        />
                      )}
                    </label>
                  ),
                )}
                <p>
                  Записи хранятся только в этом браузере. Цели можно изменить в
                  настройках.
                </p>
              </>
            ) : modal === "food" ? (
              <>
                <FoodInput days={b.days} change={list} />
                <p>
                  Разделяйте продукты запятыми. Вес примерный, для круп и
                  макарон — в готовом виде.
                </p>
                {items.map((a, i) => (
                  <div key={i}>
                    <label className="line">
                      {a.name}
                      <input
                        type="number"
                        min=".1"
                        step="any"
                        required
                        value={a.g || ""}
                        onChange={(e) =>
                          list(
                            items.map((x, j) =>
                              i === j
                                ? { ...x, estimated: false, g: +e.target.value }
                                : x,
                            ),
                          )
                        }
                      />
                      г
                    </label>
                    {!foodsKnown(a.name) && (
                      <p>Нет в справочнике. Укажите КБЖУ на 100 г.</p>
                    )}
                    {!foodsKnown(a.name) && (
                      <div className="row">
                        {["ккал", "Б", "Ж", "У"].map((l, j) => (
                          <input
                            key={l}
                            required
                            placeholder={l}
                            type="number"
                            step="any"
                            min="0"
                            value={a.v[j] ?? ""}
                            onChange={(e) => {
                              let v = a.v.slice();
                              v[j] =
                                e.target.value === ""
                                  ? (undefined as any)
                                  : +e.target.value;
                              list(
                                items.map((x, n) =>
                                  n === i ? { ...x, v } : x,
                                ),
                              );
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <b>≈ {total(items)[0]} ккал</b>
              </>
            ) : (
              <input
                name="exercise"
                autoFocus
                required
                placeholder="Например, приседания"
              />
            )}
            <button
              className="primary submit"
              disabled={modal === "food" && !items.length}
            >
              <Check />
              {book ? "Сохранить" : "Открыть дневник"}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
const foodsKnown = (name: string) => !!parse(name)[0]?.v.length;

const choices =
  "Яблоко|Банан|Гречка|Картошка|Картофель|Каша|Овсянка|Макароны|Спагетти|Рис|Яйцо|Майонез|Куриная грудка|Куриная ножка|Грудка|Минтай|Лосось|Рыба|Говядина|Свинина|Творог|Сметана|Сыр|Молоко|Кефир|Йогурт|Огурец|Помидор|Кабачок|Перец|Хлеб|Масло|Сахар|Кофе|Чай|Вода|Шоколад|Орехи|Суп|Борщ|Салат|Котлета".split(
    "|",
  );
function FoodInput({
  days,
  change,
}: {
  days: Book["days"];
  change: (a: Item[]) => void;
}) {
  const [value, write] = state(""),
    [index, select] = state(0),
    [open, toggle] = state(false);
  const input = React.useRef<HTMLInputElement>(null);
  const counts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const day of Object.values(days))
      for (const item of day.food) {
        const words = item.name.toLowerCase().split(/[^а-яё]+/);
        for (const name of choices)
          if (
            name
              .toLowerCase()
              .split(" ")
              .every((w) => words.includes(w))
          )
            map.set(name, (map.get(name) || 0) + 1);
      }
    return map;
  }, [days]);
  const tail = value.match(/(?:куриная\s+)?[а-яё]+$/i)?.[0] || "";
  const matches =
    open && tail
      ? choices
          .filter(
            (x) =>
              x.toLowerCase().startsWith(tail.toLowerCase()) &&
              x.length > tail.length,
          )
          .sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0))
          .slice(0, 5)
      : [];
  function update(next: string, active: boolean) {
    write(next);
    change(parse(next));
    toggle(active);
    select(0);
  }
  function choose(name: string) {
    update(value.slice(0, -tail.length) + name, false);
    input.current?.focus();
  }
  return (
    <>
      <input
        ref={input}
        value={value}
        role="combobox"
        aria-label="Продукты"
        aria-autocomplete="list"
        aria-expanded={!!matches.length}
        aria-controls="food-list"
        aria-activedescendant={matches.length ? "food-" + index : undefined}
        autoComplete="off"
        autoFocus
        required
        placeholder="Например, яблоко, 150 г макарон"
        onBlur={() => toggle(false)}
        onClick={(e) => {
          select(0);
          toggle(e.currentTarget.selectionStart === value.length);
        }}
        onChange={(e) =>
          update(
            e.target.value,
            e.target.selectionStart === e.target.value.length,
          )
        }
        onKeyDown={(e) => {
          if (!matches.length || e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            choose(matches[index]);
          } else if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            select(
              (index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
                matches.length,
            );
          } else toggle(false);
        }}
      />
      <div id="food-list" role="listbox" hidden={!matches.length}>
        {matches.map((x, i) => (
          <button
            type="button"
            tabIndex={-1}
            key={x}
            id={"food-" + i}
            role="option"
            aria-selected={index === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(x)}
          >
            {x}
          </button>
        ))}
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

function WeightProgress({
  start,
  goal,
  weight,
}: {
  start: string;
  goal: string;
  weight: string;
}) {
  if (!(+weight > 0)) return null;
  const delta = Math.round(+weight * 10) - Math.round(+start * 10);
  const target = Math.round(+goal * 10) - Math.round(+start * 10);
  const kg = (n: number) => (Math.abs(n) / 10).toLocaleString("ru-RU") + " кг";
  const reached = target !== 0 && delta / target >= 1;
  const message = !delta
    ? "Вес на старте"
    : delta < 0
      ? "На " + kg(delta) + " меньше, чем на старте"
      : "На " + kg(delta) + " больше, чем на старте";
  return (
    <div className="weight-progress">
      <div>{delta === 0 ? "Стартовый вес" : message}</div>
      {target !== 0 && (
        <>
          <span>
            {reached ? "Цель достигнута!" : "До цели " + kg(target - delta)}
          </span>
          <progress
            aria-label="Прогресс к цели по весу"
            value={Math.max(0, Math.min(1, delta / target))}
            max={1}
          />
        </>
      )}
    </div>
  );
}
