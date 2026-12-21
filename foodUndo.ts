import { entryId, type Item } from "./food";
import { same } from "./syncModel";

export const foodUndoLimit = 5;
export const foodUndoLabels = {
  add: "Отменить добавление",
  remove: "Вернуть удалённое",
  move: "Отменить перенос",
  portion: "Отменить изменение порции",
} as const;
export type FoodAction = keyof typeof foodUndoLabels;
export type FoodUndo = { kind: FoodAction; ids: string[]; before: Item[]; after: Item[] };

const group = (item: Item) => item.meal ?? "none";
const groupRank = (item: Item) => ["breakfast", "lunch", "dinner", "none"].indexOf(group(item));
const shape = (item: Item) => JSON.parse(JSON.stringify({ ...item, id: entryId(item) }));
const byId = (rows: Item[], id: string) => rows.find((item) => entryId(item) === id);
const sameItem = (a: Item | undefined, b: Item | undefined) =>
  a === b || (!!a && !!b && same(shape(a), shape(b)));

export const sameFood = (a: Item[], b: Item[]) =>
  a.length === b.length && a.every((row, i) => sameItem(row, b[i]));

export function makeFoodUndo(kind: FoodAction, before: Item[], after: Item[], target?: string): FoodUndo | null {
  if (sameFood(before, after)) return null;
  const originals = new Set(before.map(entryId));
  const ids = kind === "add" ? after.map(entryId).filter((id) => !originals.has(id)) : target ? [target] : [];
  return ids.length ? { kind, before, after, ids } : null;
}

// При новом изменении из синхронизации относим перенос только к исходным соседям.
// Новые порции и порядок других строк не меняются.
function samePlace(before: Item[], now: Item[], target: Item) {
  const id = entryId(target);
  const old = before.filter((row) => group(row) === group(target)).map(entryId);
  const fresh = now.filter((row) => group(row) === group(target)).map(entryId);
  return old.every((peer, i) =>
    !fresh.includes(peer) || (i < old.indexOf(id)) === (fresh.indexOf(peer) < fresh.indexOf(id)),
  );
}

function putBack(rows: Item[], old: Item[], item: Item) {
  const peers = old.filter((row) => group(row) === group(item));
  const position = peers.indexOf(item);
  const findPeer = (peer: Item) =>
    rows.findIndex((now) => entryId(now) === entryId(peer) && group(now) === group(item));

  const next = peers.slice(position + 1).map(findPeer).find((i) => i >= 0);
  const prev = peers.slice(0, position).reverse().map(findPeer).find((i) => i >= 0);
  const end = rows.findLastIndex((row) => group(row) === group(item));
  const followingGroup = rows.findIndex((row) => groupRank(row) > groupRank(item));
  const index = next ?? (prev != null ? prev + 1 : end >= 0 ? end + 1 :
    followingGroup < 0 ? rows.length : followingGroup);
  return [...rows.slice(0, index), item, ...rows.slice(index)];
}

export function undoFood(action: FoodUndo, current: Item[]): Item[] | null {
  if (sameFood(action.after, current)) return action.before;
  const ids = new Set(action.ids);
  for (const id of ids) {
    const expected = byId(action.after, id);
    if (!sameItem(expected, byId(current, id))) return null;
    if (expected && (action.kind === "move" || action.kind === "add") &&
      !samePlace(action.after, current, expected)) return null;
  }
  if (action.kind === "add") return current.filter((row) => !ids.has(entryId(row)));
  if (action.kind === "portion")
    return current.map((row) => ids.has(entryId(row)) ? byId(action.before, entryId(row)) ?? row : row);
  let rows = current.filter((row) => !ids.has(entryId(row)));
  for (const item of action.before)
    if (ids.has(entryId(item))) rows = putBack(rows, action.before, item);
  return rows;
}
