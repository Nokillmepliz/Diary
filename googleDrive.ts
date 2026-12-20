import { readBatch, same, type Batch } from "./syncModel";

const scope = "https://www.googleapis.com/auth/drive.appdata";
const base = "https://www.googleapis.com/drive/v3";
const scriptURL = "https://accounts.google.com/gsi/client";
const tag = "quiet-day-journal-v1";
export const clientSetting = "quiet-day-drive-client";
export const validClient = (s: string) => /^[\w-]{12,}\.apps\.googleusercontent\.com$/.test(s);
export const hosted = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
type Token = { access_token?: string; expires_in?: string | number; scope?: string; error?: string };
type OAuth = { initTokenClient(config: {
  client_id: string; scope: string; include_granted_scopes: boolean;
  callback: (token: Token) => void; error_callback: () => void;
}): { requestAccessToken(config: { prompt: string; login_hint?: string }): void } };
const oauth = () => (window as Window & { google?: { accounts?: { oauth2?: OAuth } } }).google?.accounts?.oauth2;
let script: Promise<void> | undefined;
export function loadGoogle() {
  if (oauth()) return Promise.resolve();
  if (script) return script;
  script = new Promise<void>((ok, fail) => {
    const node = document.createElement("script");
    node.src = scriptURL;
    node.async = true;
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      if (ready && oauth()) ok();
      else { node.remove(); fail(new Error("Не удалось загрузить вход Google. Проверьте сеть и повторите.")); }
    };
    const timer = setTimeout(() => finish(false), 15_000);
    node.onload = () => finish(true);
    node.onerror = () => finish(false);
    document.head.append(node);
  }).catch((e) => { script = undefined; throw e; });
  return script;
}

export type Account = { id: string; email: string; client: string };
export class DriveError extends Error {
  constructor(public status: number) {
    super(status === 401 ? "Подключить Google снова." :
      status === 403 ? "Google не разрешил доступ. Проверьте согласие, включённый Drive API и настройки проекта." :
      "Не удалось обменяться данными с Диском. Записи остались на устройстве.");
  }
}

export function startGoogle(client: string, hint?: string, pickAccount = true): Promise<Drive> {
  const api = oauth();
  if (!api) return Promise.reject(new Error("Google ещё не загрузился. Повторите нажатие."));
  return new Promise((ok,fail) => {
    api.initTokenClient({
      client_id: client, scope, include_granted_scopes: false,
      error_callback: () => fail(new Error("Окно Google закрыто или заблокировано браузером.")),
      callback: (token) => {
        if (!token.access_token || !token.scope?.split(" ").includes(scope) || token.error) {
          fail(new Error("Доступ к служебной области Диска не выдан."));
          return;
        }
        const expires = Math.max(0,Number(token.expires_in) || 0);
        const drive = new Drive(token.access_token, Date.now() + expires * 1000, client);
        drive.identify().then(() => ok(drive),fail);
      },
    }).requestAccessToken({ prompt: pickAccount || !hint ? "select_account" : "", login_hint: hint });
  });
}

export class Drive {
  account!: Account;
  constructor(private token: string, private expires: number, private client: string) {}
  get valid() { return Date.now() + 10_000 < this.expires; }

  private async request<T>(url: string, init?: RequestInit): Promise<T> {
    if (!this.valid) throw new DriveError(401);
    const response = await fetch(url, {
      ...init, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(25_000),
      headers: { ...init?.headers, Authorization: "Bearer " + this.token },
    });
    if (!response.ok) throw new DriveError(response.status);
    return response.json();
  }

  async identify() {
    const { user } = await this.request<{ user?: { permissionId?: string; emailAddress?: string } }>(
      base + "/about?fields=user(permissionId,emailAddress)");
    if (!user?.permissionId) throw new Error("Не удалось проверить, чей это Google Диск.");
    this.account = { id: user.permissionId, email: user.emailAddress ?? "", client: this.client };
  }

  async list(known: string[]) {
    const seen = new Set(known), results: { id: string; batch: Batch }[] = [];
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({ spaces: "appDataFolder", pageSize: "1000",
        fields: "nextPageToken,files(id)", q: "trashed = false and appProperties has { key='kind' and value='" + tag + "' }" });
      if (pageToken) q.set("pageToken",pageToken);
      const page = await this.request<{ files: { id: string }[]; nextPageToken?: string }>(base + "/files?" + q);
      pageToken = page.nextPageToken;
      const files = page.files.filter(x => !seen.has(x.id));
      for (let i=0;i<files.length;i+=8) {
        const batch = await Promise.all(files.slice(i,i+8).map(async x => ({ id:x.id, batch:await this.read(x.id) })));
        results.push(...batch);
      }
    } while (pageToken);
    return results;
  }

  async reserve() {
    const result = await this.request<{ ids: string[] }>(base + "/files/generateIds?count=1&space=appDataFolder&type=files");
    if (!result.ids?.[0]) throw new Error("Не удалось зарезервировать файл на Диске.");
    return result.ids[0];
  }

  private async read(id: string) {
    return readBatch(await this.request(base + "/files/" + encodeURIComponent(id) + "?alt=media"));
  }

  async put(id: string,batch: Batch) {
    const boundary = "quietday_" + crypto.randomUUID();
    const meta = { id, name: "quiet-day-" + batch.id + ".json", parents: ["appDataFolder"],
      mimeType: "application/json", appProperties: { kind: tag } };
    const body = [
      "--" + boundary, "Content-Type: application/json; charset=UTF-8", "", JSON.stringify(meta),
      "--" + boundary, "Content-Type: application/json; charset=UTF-8", "", JSON.stringify(batch),
      "--" + boundary + "--", "",
    ].join("\r\n");
    try {
      const response = await this.request<{ id: string }>("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
        { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + boundary }, body });
      if (response.id !== id) throw new Error("Диск не подтвердил нужную запись.");
    } catch (e) {
      // Если ответ потерялся, повторяем с тем же ID, а 409 подтверждаем чтением уже созданного файла.
      if (!(e instanceof DriveError) || e.status !== 409) throw e;
      if (!same(await this.read(id),batch)) throw new Error("Не удалось подтвердить содержимое файла на Диске.");
    }
  }
}

export const sameAccount = (a: Account | null, b: Account | null) =>
  a?.id === b?.id && a?.client === b?.client;
export const journalKey = (a: Account) => "quiet-day-drive:" + encodeURIComponent(a.client) + ":" + encodeURIComponent(a.id);
export const activeAccountKey = "quiet-day-drive-active";
export function readActive(storage: Storage): Account | null {
  const raw = storage.getItem(activeAccountKey);
  if (!raw) return null;
  const a = JSON.parse(raw) as Account;
  if (!a || typeof a.id !== "string" || !a.id || typeof a.email !== "string" || !validClient(a.client))
    throw new Error("Не удалось прочитать подключённый аккаунт.");
  return a;
}
