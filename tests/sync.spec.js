const { test, expect } = require("@playwright/test");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const id = "quiet-day-mock-client.apps.googleusercontent.com";
const day = "2026-12-20";
const book = () => ({
  start:day, initial:"130", target:"100", goal:"7000",kcal:"2000",names:[],plannedReps:{},
  days:{ [day]: { note:"", weight:"130", steps:"",names:[],reps:{},
    food:[{id:"banana",name:"Банан",g:120,v:[89,1,0.3,23],meal:"breakfast"}] } }
});
let server, url, shellUnreachable=false;

test.beforeAll(async () => {
  server=http.createServer((req,res)=>{
    const file = new URL(req.url,"http://localhost").pathname.split("/").at(-1) || "Diary.html";
    if (shellUnreachable && file === "Diary.html") { res.destroy(); return; }
    if (!["Diary.html","sw.js","index.html",...(process.env.QUIETDAY_LEGACY_HTML?["legacy.html"]:[]),...(process.env.QUIETDAY_ACTIVITY_LEGACY_HTML?["activity-legacy.html"]:[]),...(process.env.QUIETDAY_COACH_LEGACY_HTML?["coach-legacy.html"]:[])].includes(file)) { res.writeHead(404).end(); return; }
    const p=file==="legacy.html"?process.env.QUIETDAY_LEGACY_HTML:file==="activity-legacy.html"?process.env.QUIETDAY_ACTIVITY_LEGACY_HTML:file==="coach-legacy.html"?process.env.QUIETDAY_COACH_LEGACY_HTML:path.resolve(__dirname,"..",file);
    if (!fs.existsSync(p)) {res.writeHead(404).end();return;}
    res.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":"text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(fs.readFileSync(p));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  url="http://127.0.0.1:"+server.address().port+"/Diary.html";
});
test.afterAll(async()=>{ await new Promise(resolve=>{ server.close(resolve); server.closeAllConnections(); }); });

function fake() {
  const buckets=new Map();
  let n=0, drop=false, hide=0, expire=false, denied=false, listGate;
  const sent=[];
  return {
    sent, pauseNextList() {
      let release, started;
      const wait=new Promise(resolve=>release=resolve), seen=new Promise(resolve=>started=resolve);
      listGate={wait,started};return {release,seen};
    }, lostReply() { drop=true; }, hideNextList() { hide++; }, expire(){ expire=true; }, deny(){denied=true;},
    async route(context, identity) {
      await context.route("https://accounts.google.com/gsi/client",route=>route.fulfill({
        contentType:"application/javascript",body:`window.google={accounts:{oauth2:{initTokenClient(c){return {
          requestAccessToken(){sessionStorage.setItem("mock-google-popups",String(Number(sessionStorage.getItem("mock-google-popups")||0)+1));c.callback({access_token:"test-bearer-"+window.testDriveIdentity,expires_in:3600,scope:c.scope})}
        }}}}}`
      }));
      await context.addInitScript(identity=>{window.testDriveIdentity=identity;},identity);
      await context.route("https://www.googleapis.com/**", async route=>{
        const req=route.request(), u=new URL(req.url()), method=req.method();
        const headers={"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type",
          "access-control-allow-methods":"GET,POST,OPTIONS","content-type":"application/json"};
        const send=(status,body)=>route.fulfill({status,headers,body:JSON.stringify(body)});
        if(method==="OPTIONS")return route.fulfill({status:204,headers});
        const who=req.headers().authorization?.replace("Bearer test-bearer-","");
        if(!who || expire) return send(401,{});
        if(denied)return send(403,{});
        if(!buckets.has(who))buckets.set(who,new Map());
        const files=buckets.get(who);
        if(u.pathname.endsWith("/about"))return send(200,{user:{permissionId:who,emailAddress:who+"@example.invalid"}});
        if(u.pathname.endsWith("/generateIds"))return send(200,{ids:["f"+(++n)]});
        if(method==="POST"){
          const blocks=req.postData().split("\r\n").filter(x=>x.startsWith("{")).map(x=>JSON.parse(x));
          const [meta,batch]=blocks;
          sent.push({who,id:meta.id,batch});
          if(files.has(meta.id))return send(409,{});
          files.set(meta.id,batch);
          if(drop){drop=false;return route.abort("connectionreset");}
          return send(200,{id:meta.id});
        }
        if(u.pathname.endsWith("/files")){
          if(listGate){const gate=listGate;listGate=undefined;gate.started();await gate.wait;}
          const items=hide?[]:[...files.keys()];if(hide)hide--;
          return send(200,{files:items.map(id=>({id}))});
        }
        const file=u.pathname.split("/").at(-1);
        return files.has(file)?send(200,files.get(file)):send(404,{});
      });
    }
  };
}

const btn=(page,name)=>page.getByRole("button",{name,exact:true});
const panel=page=>page.getByRole("dialog",{name:"Синхронизация"});
const snapshot=page=>page.evaluate(()=>{
  const a=JSON.parse(localStorage.getItem("quiet-day-drive-active"));
  return a ? JSON.parse(localStorage.getItem("quiet-day-drive:"+encodeURIComponent(a.client)+":"+encodeURIComponent(a.id))) : null;
});
async function open(page) {
  if(await btn(page,"Синхронизация").isVisible()) await btn(page,"Синхронизация").click();
  else if(await btn(page,"Статус синхронизации").isVisible()) await btn(page,"Статус синхронизации").click();
  else {
    await btn(page,"Настройки").click();
    await btn(page,"Синхронизация").click();
  }
  await expect(panel(page)).toBeVisible();
}
async function close(page) {
  await btn(page,"Закрыть синхронизацию").click();
  const exit=page.locator(".shade form h2 button");
  if(await exit.count())await exit.click();
}
async function setup(browser, fake, account, initial, phone=false, auto=false, review=false) {
  const context=await browser.newContext(phone?{viewport:{width:390,height:844},hasTouch:true}:{});
  await fake.route(context, account);
  await context.addInitScript(({id,initial,auto})=>{
    if(!localStorage.getItem("quiet-day-drive-client")){
      localStorage.setItem("quiet-day-drive-client",id);
      if(initial)localStorage.setItem("quiet-day-v1",JSON.stringify(initial));
      localStorage.setItem("quiet-day-drive-auto",auto?"on":"off");
    }
  },{id,initial,auto});
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date(day+"T12:00:00+03:00"));
  await page.goto(url+(review?"?review=1":""));
  return {context,page};
}
async function connect(page, first, upload=false) {
  await open(page);
  await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
  await btn(page, first ? "Подключить Google Диск" : "Подключить Google снова").click();
  if(first) await btn(page,upload?"Загрузить локальный дневник":"Использовать этот аккаунт").click();
  else await expect.poll(async()=> !await panel(page).count() || await btn(page,"Синхронизировать сейчас").isEnabled()).toBe(true);
}
async function sync(page) {
  if(!await panel(page).count())await open(page);
  await btn(page,"Синхронизировать сейчас").click();
  await expect(panel(page).getByRole("status")).toContainText("Синхронизировано");
}
async function applyBook(page,next) {
  await btn(page,"Настройки").click();
  await btn(page,"Резервная копия").click();
  await page.getByLabel("Выбрать файл для восстановления").setInputFiles({
    name:"test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(next))
  });
  await btn(page,"Заменить дневник…").click();
  await btn(page,"Подтвердить замену").click();
}
const food=(name,g,id)=>({name,g,id,v:[100,2,3,4],meal:"breakfast"});

test("закрытие синхронизации возвращает в исходное окно только без подключения",async({browser})=>{
  const drive=fake();
  const {context,page}=await setup(browser,drive,"dialog-close",book());
  const goals=page.getByRole("heading",{name:"Мои цели"});
  try{
    await btn(page,"Статус синхронизации").click();
    await btn(page,"Закрыть синхронизацию").click();
    await expect(goals).toHaveCount(0);

    await btn(page,"Настройки").click();
    await btn(page,"Синхронизация").click();
    await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
    await btn(page,"Подключить Google Диск").click();
    await btn(page,"Отмена подключения").click();
    await page.keyboard.press("Escape");
    await expect(goals).toBeVisible();

    await btn(page,"Синхронизация").click();
    await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
    await btn(page,"Подключить Google Диск").click();
    await btn(page,"Загрузить локальный дневник").click();
    await expect(panel(page).locator(".sync-summary")).toHaveText("Google Диск подключён");
    await btn(page,"Закрыть синхронизацию").click();
    await expect(goals).toHaveCount(0);
    await expect(page.getByPlaceholder("Что запомнилось сегодня?")).toBeVisible();
  }finally{await context.close();}
});

test("ПК и телефон подтягивают историю и объединяют изменения без дубликатов",async({browser})=>{
  const drive=fake();
  const pc=await setup(browser,drive,"alex",book());
  const phone=await setup(browser,drive,"alex",null,true);
  try{
    await connect(pc.page,true,true);
    expect(drive.sent).toHaveLength(0);
    await sync(pc.page);
    await connect(phone.page,true);
    expect((await snapshot(phone.page)).book).toEqual(book());
    await close(pc.page);
    await close(phone.page);
    const a=book(), b=book();
    a.days[day].food.push(food("Груша",150,"pear"));
    b.days[day].food.push(food("Творог",180,"curd"));
    await Promise.all([applyBook(pc.page,a),applyBook(phone.page,b)]);
    await Promise.all([sync(pc.page),sync(phone.page)]);
    await Promise.all([sync(pc.page),sync(phone.page)]);
    const x=(await snapshot(pc.page)).book,y=(await snapshot(phone.page)).book;
    expect(x).toEqual(y);
    expect(x.days[day].food.map(x=>x.id).sort()).toEqual(["banana","curd","pear"]);
  }finally{await pc.context.close();await phone.context.close();}
});

test("ответ потерян, после перезапуска отправка повторяется с тем же ID",async({browser})=>{
  const drive=fake();
  const {context,page}=await setup(browser,drive,"retry",book());
  try{
    await connect(page,true,true);
    drive.lostReply();
    await btn(page,"Синхронизировать сейчас").click();
    await expect(panel(page).getByRole("alert")).toContainText("Нет связи");
    const {upload,pending}=await snapshot(page);
    expect(upload.driveId).toBe(drive.sent[0].id);
    expect(pending.length).toBeGreaterThan(0);
    await page.evaluate(()=>sessionStorage.removeItem("quiet-day-google-tab-v1"));
    await page.reload();
    drive.hideNextList();
    await connect(page,false);
    await expect(panel(page)).toBeVisible(); // Ручная очередь ещё не отправлена.
    drive.hideNextList(); // Даже если список ещё не увидел файл, повтор безопасен.
    await sync(page);
    expect(drive.sent.map(x=>x.id)).toEqual([upload.driveId,upload.driveId]);
    expect((await snapshot(page)).pending).toEqual([]);
  }finally{await context.close();}
});

test("удаление против правки даёт выбор и не мешает синхронизации соседних записей",async({browser})=>{
  const drive=fake();
  const pc=await setup(browser,drive,"conflict",book());
  const phone=await setup(browser,drive,"conflict",null,true);
  try{
    await connect(pc.page,true,true);
    await sync(pc.page);
    await connect(phone.page,true);
    await close(pc.page);await close(phone.page);
    const a=book(),b=book();
    a.days[day].food=[];
    a.days[day].note="Независимо от конфликта";
    b.days[day].food[0].g=150;
    await applyBook(pc.page,a);await applyBook(phone.page,b);
    await sync(pc.page);await sync(phone.page);await sync(pc.page);
    const conflicts=pc.page.getByRole("region",{name:"Конфликты синхронизации"});
    await expect(conflicts.locator(".sync-option").filter({hasText:"Удалить запись"})).toBeVisible();
    await expect(conflicts.getByText(/Банан · 150 г/)).toBeVisible();
    expect((await snapshot(phone.page)).book.days[day].note).toBe(a.days[day].note);
    // Повторный вход при конфликте не должен скрывать диалог.
    await pc.page.evaluate(()=>sessionStorage.removeItem("quiet-day-google-tab-v1"));
    await pc.page.reload(); await connect(pc.page,false);
    await expect(conflicts).toBeVisible();
    await conflicts.locator(".sync-option").filter({hasText:"Удалить запись"}).getByRole("button").click();
    await sync(pc.page);await sync(phone.page);
    expect((await snapshot(phone.page)).book.days[day].food).toEqual([]);
    await expect(phone.page.getByRole("region",{name:"Конфликты синхронизации"})).toHaveCount(0);
  }finally{await pc.context.close();await phone.context.close();}
});

test("при смене аккаунта чужая очередь не попадает на Диск",async({browser})=>{
  const drive=fake();
  const {context,page}=await setup(browser,drive,"one",book());
  try{
    await connect(page,true,true);
    const queued=(await snapshot(page)).pending;
    expect(queued.length).toBeGreaterThan(0);
    await page.evaluate(()=>window.testDriveIdentity="two");
    await btn(page,"Сменить аккаунт").click();
    await expect(panel(page)).toContainText("two@example.invalid");
    await btn(page,"Использовать этот аккаунт").click();
    expect((await snapshot(page)).book).toBeNull();
    await sync(page);
    expect(drive.sent).toHaveLength(0);
    await page.evaluate(()=>window.testDriveIdentity="one");
    await btn(page,"Сменить аккаунт").click();
    await btn(page,"Продолжить с Диска").click();
    expect((await snapshot(page)).pending).toEqual(queued);
    await sync(page);
    expect(drive.sent.map(x=>x.who)).toEqual(["one"]);
  }finally{await context.close();}
});

test("автоматическая отправка и восстановление офлайн после закрытия страницы",async({browser,browserName})=>{
  const drive=fake();
  const pc=await setup(browser,drive,"auto",book(),false,true);
  try{
    await connect(pc.page,true,true);
    await expect.poll(async()=> (await snapshot(pc.page)).pending.length).toBe(0);
    await close(pc.page);
    await pc.page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await pc.context.setOffline(true);
    await pc.page.getByPlaceholder("Что запомнилось сегодня?").fill("Офлайн на первом экране");
    expect((await snapshot(pc.page)).pending.length).toBeGreaterThan(0);
    await pc.page.close();
    if (browserName==="firefox") {
      // Firefox automation's global offline mode can reject new top-level loads
      // before interception. Instead cut the app-server connection for navigation.
      shellUnreachable=true;
      await pc.context.setOffline(false);
    }
    const offline=await pc.context.newPage();
    await offline.clock.setFixedTime(new Date(day+"T12:00:00+03:00"));
    await offline.goto(url);
    await expect(offline.getByPlaceholder("Что запомнилось сегодня?")).toHaveValue("Офлайн на первом экране");
    await offline.getByPlaceholder("Что запомнилось сегодня?").fill("Офлайн после закрытия");
    const updated=await snapshot(offline);
    expect(updated.book.days[day].note).toBe("Офлайн после закрытия");
    expect(updated.pending.length).toBeGreaterThan(0);
    shellUnreachable=false;
    await pc.context.setOffline(false);
    await connect(offline,false);
    await expect.poll(async()=> (await snapshot(offline)).pending.length).toBe(0);
    await expect(panel(offline)).toHaveCount(0);
    const phone=await setup(browser,drive,"auto",null,true);
    try {
      await connect(phone.page,true);
      expect((await snapshot(phone.page)).book.days[day].note).toBe("Офлайн после закрытия");
    }finally{await phone.context.close();}
  }finally{shellUnreachable=false;await pc.context.close();}
});

test("просроченный доступ не мешает локальной записи и не удаляет очередь",async({browser})=>{
  const drive=fake();
  const {context,page}=await setup(browser,drive,"expired",book());
  try {
    await connect(page,true,true);
    drive.expire();
    await btn(page,"Синхронизировать сейчас").click();
    await expect(panel(page).getByRole("alert")).toContainText("Подключить Google снова");
    await expect(panel(page).locator(".sync-summary")).toHaveText("Аккаунт Google сохранён");
    await expect(panel(page).getByRole("status")).toHaveText("Нужно снова войти в Google");
    await close(page);
    await page.getByPlaceholder("Что запомнилось сегодня?").fill("Локальная заметка без токена");
    const j=await snapshot(page);
    expect(j.book.days[day].note).toBe("Локальная заметка без токена");
    expect(j.pending.length).toBeGreaterThan(0);
  }finally{await context.close();}
});

test("действующий вход переживает перезагрузку и только скачивает новое без OAuth окна",async({browser})=>{
  const drive=fake();
  const pc=await setup(browser,drive,"reopen",book());
  const phone=await setup(browser,drive,"reopen",null,true);
  try{
    await expect(btn(pc.page,"Статус синхронизации")).toHaveAttribute("data-status","local");
    await connect(pc.page,true,true);await sync(pc.page);
    await expect(btn(pc.page,"Статус синхронизации")).toHaveAttribute("data-status","synced");
    await connect(phone.page,true);await close(phone.page);
    const next=book();
    next.days[day].food.push(food("Тест с телефона",90,"phone-test"));
    await applyBook(phone.page,next);await sync(phone.page);
    const uploads=drive.sent.length;
    const sessionBefore=await pc.page.evaluate(()=>({expiresAt:JSON.parse(sessionStorage.getItem("quiet-day-google-tab-v1")).expiresAt,popups:sessionStorage.getItem("mock-google-popups"),noLocalToken:!Object.values(localStorage).some(x=>x.includes("test-bearer-reopen"))}));
    expect(sessionBefore).toMatchObject({popups:"1",noLocalToken:true});
    await pc.page.reload();
    await expect(btn(pc.page,"Статус синхронизации")).toHaveAttribute("data-status","synced");
    expect(await pc.page.evaluate(()=>({expiresAt:JSON.parse(sessionStorage.getItem("quiet-day-google-tab-v1")).expiresAt,popups:sessionStorage.getItem("mock-google-popups"),noLocalToken:!Object.values(localStorage).some(x=>x.includes("test-bearer-reopen"))}))).toEqual(sessionBefore);
    await open(pc.page);
    await expect(panel(pc.page).locator(".sync-summary")).toHaveText("Google Диск подключён");
    await close(pc.page);
    await expect(pc.page.getByPlaceholder("Что запомнилось сегодня?")).toBeVisible();
    expect((await snapshot(pc.page)).book.days[day].food.map(x=>x.id)).toEqual(["banana","phone-test"]);
    expect(drive.sent).toHaveLength(uploads);
    await expect(btn(pc.page,"Статус синхронизации")).toHaveAttribute("data-status","synced");
  }finally{await pc.context.close();await phone.context.close();}
});

test("сохранённый журнал восстанавливается без предложения заново загрузить локальную копию",async({browser})=>{
  const drive=fake();
  const {context,page}=await setup(browser,drive,"lost-selection",book());
  try{
    await connect(page,true,true);await sync(page);
    const uploads=drive.sent.length;
    await page.evaluate(()=>localStorage.removeItem("quiet-day-drive-active"));
    await page.reload();
    await open(page);
    await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
    await btn(page,"Подключить Google Диск").click();
    await expect(panel(page)).toContainText("Этот аккаунт уже использовался");
    await expect(btn(page,"Загрузить локальный дневник")).toHaveCount(0);
    await expect(btn(page,"Объединить и подключить")).toHaveCount(0);
    await btn(page,"Продолжить с Диска").click();
    expect((await snapshot(page)).book.days[day].food).toHaveLength(1);
    expect((await snapshot(page)).pending).toHaveLength(0);
    expect(drive.sent).toHaveLength(uploads);
  }finally{await context.close();}
});

test("в другом браузере можно открыть облачную копию без объединения двух дневников",async({browser})=>{
  const drive=fake();
  const first=await setup(browser,drive,"another-browser",book());
  const other=await setup(browser,drive,"another-browser",book(),true);
  try{
    await connect(first.page,true,true);await sync(first.page);
    await open(other.page);
    await other.page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
    await btn(other.page,"Подключить Google Диск").click();
    await expect(btn(other.page,"Подключить без загрузки локальных записей")).toBeVisible();
    await expect(btn(other.page,"Объединить и подключить")).toHaveCount(0);
    await btn(other.page,"Добавить записи этого браузера…").click();
    await expect(panel(other.page)).toContainText("могут задвоиться");
    await btn(other.page,"Не объединять").click();
    await btn(other.page,"Подключить без загрузки локальных записей").click();
    const j=await snapshot(other.page);
    expect(j.book.days[day].food).toHaveLength(1);
    expect(j.pending).toHaveLength(0);
    expect(drive.sent).toHaveLength(1);
  }finally{await first.context.close();await other.context.close();}
});

test("открытая вкладка сама получает правки с другого устройства",async({browser})=>{
  test.setTimeout(55000);
  const drive=fake();
  const watcher=await setup(browser,drive,"poll",book(),false,true);
  const phone=await setup(browser,drive,"poll",null,true);
  try{
    await connect(watcher.page,true,true);
    await expect.poll(async()=> (await snapshot(watcher.page)).pending.length).toBe(0);
    await close(watcher.page);
    await connect(phone.page,true);
    await close(phone.page);
    const next=book();
    next.days[day].note="Приехало без перезагрузки вкладки";
    await applyBook(phone.page,next);await sync(phone.page);
    await expect(watcher.page.getByPlaceholder("Что запомнилось сегодня?"))
      .toHaveValue(next.days[day].note,{timeout:35000});
  }finally{await watcher.context.close();await phone.context.close();}
});

test("Отмена еды сохраняет синхронизированную чужую строку и не откатывает правку той же строки", async ({browser}) => {
  test.setTimeout(120000);
  const drive = fake();
  const pc = await setup(browser, drive, "food-undo", book());
  const phone = await setup(browser, drive, "food-undo", null, true);
  async function add(page, title) {
    await btn(page, "Добавить").click();
    await page.getByRole("combobox").fill(title);
    await page.locator("form .submit").click();
  }
  async function send(page) { await sync(page); await close(page); }
  try {
    await connect(pc.page, true, true); await send(pc.page);
    await connect(phone.page, true); await close(phone.page);
    await add(pc.page, "Творог"); await send(pc.page);
    await send(phone.page);
    await add(phone.page, "Гречка"); await send(phone.page);
    await send(pc.page);
    await expect(pc.page.locator("#food-undo-next")).toHaveText("Отменить добавление");
    await btn(pc.page, "Отменить").click();
    let j = await snapshot(pc.page);
    expect(j.book.days[day].food.map((p) => p.name)).toEqual(["Банан", "Гречка"]);
    await send(pc.page);
    await send(phone.page);

    await add(pc.page, "Творог"); await send(pc.page);
    await send(phone.page);
    await phone.page.locator(".food-entry").filter({hasText:"Творог"}).click();
    await phone.page.getByLabel("Вес порции Творог").fill("200");
    await btn(phone.page, "Сохранить изменения").click();
    await send(phone.page);
    await send(pc.page);
    await expect(pc.page.locator("#food-undo-next")).toHaveText("Отменить добавление");
    await btn(pc.page, "Отменить").click();
    await expect(pc.page.locator(".food-undo-notice")).toContainText("Порция уже изменилась");
    j = await snapshot(pc.page);
    expect(j.book.days[day].food.map((p) => [p.name,p.g])).toEqual([
      ["Банан",120],["Гречка",180],["Творог",200],
    ]);
  } finally { await pc.context.close(); await phone.context.close(); }
});

test("Скрытие карточки синхронизируется только внутри одного аккаунта и не переписывает порции", async ({browser}) => {
  test.setTimeout(120000);
  const drive = fake();
  const initial = book();
  const card = {id:"my-cheese",name:"Личный сыр",v:[200,15,12,3],unit:"grams"};
  initial.products = [card];
  initial.days[day].food.push({id:"old-cheese",name:card.name,productId:card.id,g:80,v:card.v});
  const pc = await setup(browser, drive, "hidden-owner", initial);
  const phone = await setup(browser, drive, "hidden-owner", null, true);
  const other = await setup(browser, drive, "hidden-other", initial);
  async function send(page) { await sync(page); await close(page); }
  try {
    await connect(pc.page,true,true); await send(pc.page);
    await connect(phone.page,true); await close(phone.page);
    await connect(other.page,true,true); await send(other.page);

    await btn(pc.page,"Добавить").click();
    await pc.page.getByRole("combobox",{name:"Продукты"}).fill(card.name);
    await btn(pc.page,"Настроить продукт "+card.name).click();
    await btn(pc.page,"Убрать из поиска").click();
    await pc.page.locator("form h2 button").click();
    await send(pc.page);
    await send(phone.page);
    await send(other.page);

    const pcBook = (await snapshot(pc.page)).book, phoneBook = (await snapshot(phone.page)).book;
    expect(pcBook.products[0]).toMatchObject({id:card.id,hidden:true});
    expect(phoneBook.products[0]).toMatchObject({id:card.id,hidden:true});
    expect(phoneBook.days[day].food).toEqual(initial.days[day].food);
    expect((await snapshot(other.page)).book.products[0].hidden).toBeUndefined();

    await btn(phone.page,"Настройки").click();
    await btn(phone.page,"Скрытые карточки").click();
    await btn(phone.page,"Вернуть в поиск: "+card.name).click();
    await btn(phone.page,"Назад в настройки").click();
    await phone.page.locator("form h2 button").click();
    await send(phone.page);
    await send(pc.page);
    expect((await snapshot(pc.page)).book.products[0].hidden).toBeUndefined();
  } finally { await pc.context.close(); await phone.context.close(); await other.context.close(); }
});

test("повторный вход на телефоне закрывает окно, отказ Google оставляет предупреждение",async({browser})=>{
  const drive=fake();
  const {context,page}=await setup(browser,drive,"reconnect-phone",book(),true);
  try{
    await connect(page,true,true);await sync(page);await close(page);
    await page.evaluate(()=>sessionStorage.removeItem("quiet-day-google-tab-v1"));
    await page.reload();await open(page);
    await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
    // Нельзя закрывать окно при выбранном другом аккаунте.
    await page.evaluate(()=>window.testDriveIdentity="different");
    await btn(page,"Подключить Google снова").click();
    await expect(panel(page).getByRole("alert")).toContainText("Выбран другой аккаунт");
    await expect(panel(page)).toBeVisible();
    await page.evaluate(()=>window.testDriveIdentity="reconnect-phone");
    await btn(page,"Подключить Google снова").click();
    await expect(panel(page)).toHaveCount(0);
    await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","synced");
    await expect(page.getByPlaceholder("Что запомнилось сегодня?")).toBeVisible();
    // Само открытие панели для просмотра статуса не запускает автозакрытие.
    await open(page);await expect(panel(page)).toBeVisible();
    await close(page);
  }finally{await context.close();}
});

test("новый день после перезагрузки без токена и повторного входа",async({browser})=>{
  const drive=fake();
  const yesterday=book();
  yesterday.names=["Приседания"];yesterday.plannedReps={"Приседания":"10"};
  yesterday.days[day].names=["Приседания"];yesterday.days[day].reps={"Приседания":"10"};
  yesterday.days[day].note="Вчерашняя заметка";
  const {context,page}=await setup(browser,drive,"note-rollover",yesterday,true);
  try{
    await connect(page,true,true);await sync(page);await close(page);
    const note=page.getByPlaceholder("Что запомнилось сегодня?");
    await expect(note).toHaveValue("Вчерашняя заметка");
    // Повторное открытие того же браузера в новый день, с сохранённой копией
    // аккаунта, но без действующего токена.
    await page.clock.setFixedTime(new Date("2026-12-21T07:00:00+03:00"));
    await page.reload();
    await expect(page.getByRole("heading",{name:"День 2",exact:true})).toBeVisible();
    await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","notice");
    await expect(note).toHaveValue("");
    await expect(page.getByLabel("Приседания",{exact:true})).toHaveValue("10");
    await connect(page,false);await expect(panel(page)).toHaveCount(0);
    await expect(note).toHaveValue("");
    await btn(page,"Предыдущий день").click();await expect(note).toHaveValue("Вчерашняя заметка");
    await btn(page,"Следующий день").click();await expect(note).toHaveValue("");
    expect((await snapshot(page)).book.days["2026-12-21"]?.note??"").toBe("");
  }finally{await context.close();}
});
test("восстановление вкладки из истории на следующий день",async({browser})=>{
  const drive=fake();const {context,page}=await setup(browser,drive,"note-history",book(),true);
  try{
    await connect(page,true,true);await sync(page);await close(page);
    const note=page.getByPlaceholder("Что запомнилось сегодня?");
    await note.fill("Заметка, введённая пальцем");
    await sync(page);await close(page);
    await note.focus();
    await page.goto(url+"?second-tab");
    await page.clock.setFixedTime(new Date("2026-12-21T07:00:00+03:00"));
    await page.goBack();
    await expect(page.getByRole("heading",{name:"День 2",exact:true})).toBeVisible();
    await expect(note).toHaveValue("");
    await connect(page,false);await expect(panel(page)).toHaveCount(0);
    await expect(note).toHaveValue("");
  }finally{await context.close();}
});
test("запоздавшее событие старого поля не переносит заметку на новую дату",async({browser})=>{
  const drive=fake();const {context,page}=await setup(browser,drive,"note-late-input",book(),true);
  try{
    await connect(page,true,true);await sync(page);await close(page);
    const note=page.getByPlaceholder("Что запомнилось сегодня?");
    await note.fill("Старая заметка");
    await sync(page);await close(page);
    const before = await note.elementHandle();
    await page.clock.setFixedTime(new Date("2026-12-21T07:00:00+03:00"));
    // Имитируем задержанное событие ввода от мобильной клавиатуры на DOM-узле,
    // который был создан для вчерашней заметки.
    await open(page);await close(page);
    await btn(page,"Сегодня").click();
    await expect(note).toHaveValue("");
    const reused=await before.evaluate(el=>el===document.querySelector(".notes textarea"));
    expect(reused).toBe(false);
    await before.evaluate(el=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,"Старая заметка");
      el.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await expect(note).toHaveValue("");
    expect((await snapshot(page)).book.days["2026-12-21"]?.note??"").toBe("");
    await page.evaluate(()=>sessionStorage.removeItem("quiet-day-google-tab-v1"));
    await page.reload();await connect(page,false);await expect(note).toHaveValue("");
    await expect(panel(page)).toHaveCount(0);
    await expect(note).toHaveAttribute("name","diary-note-2026-12-21");
    await expect(note).toHaveAttribute("autocomplete","off");
    // Обычный ввод по новой дате остаётся рабочим и синхронизируется.
    await note.fill("Новая заметка");
    await sync(page);await close(page);
    await btn(page,"Предыдущий день").click();
    await expect(note).toHaveValue("Старая заметка");
    await btn(page,"Следующий день").click();
    await expect(note).toHaveValue("Новая заметка");
    const j=await snapshot(page);
    expect(j.book.days[day].note).toBe("Старая заметка");
    expect(j.book.days["2026-12-21"].note).toBe("Новая заметка");
  }finally{await context.close();}
});

test("восстановленный браузером текст не записывается в новый день без ввода пользователя",async({browser})=>{
  const drive=fake(), previous=book();
  const oldNote="Заметка несколько дней назад";
  previous.days[day].note=oldNote;
  const {context,page}=await setup(browser,drive,"note-restored-whole",previous);
  try{
    await connect(page,true,true);await sync(page);await close(page);
    const date="2026-12-25";
    await page.clock.setFixedTime(new Date(date+"T03:25:54+03:00"));
    await page.reload();
    const note=page.getByPlaceholder("Что запомнилось сегодня?");
    await expect(note).toHaveValue("");
    await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","notice");
    // Браузер восстановил полное значение и сгенерировал обычный input,
    // но пользователь не вводил текст на текущей дате.
    await note.evaluate((el,text)=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,text);
      el.dispatchEvent(new Event("input",{bubbles:true}));
    },oldNote);
    await expect(note).toHaveValue("");
    let j=await snapshot(page);
    expect(j.book.days[date]?.note??"").toBe("");
    expect(j.ops.filter(o=>o.key===JSON.stringify(["d",date,"note"])&&o.value===oldNote)).toHaveLength(0);
    // Намеренный ввод такой же заметки допустим (не фильтруем дубликаты).
    await note.fill(oldNote);await expect(note).toHaveValue(oldNote);
    j=await snapshot(page);expect(j.book.days[date].note).toBe(oldNote);
    await note.fill("");await expect(note).toHaveValue("");
    j=await snapshot(page);expect(j.book.days[date].note).toBe("");
    expect(j.book.days[day].note).toBe(oldNote);
    await connect(page,false);await expect(note).toHaveValue("");
  }finally{await context.close();}
});

const setupReview=(browser,drive,account,initial,phone=false,auto=false)=>setup(browser,drive,account,initial,phone,auto,true);
const reviewRegion=page=>page.locator(".daily-summary");
async function openReviewDate(page, date=day) {
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00+03:00"));
  const dateField=page.locator(".hero-date input[type=date]");
  await dateField.fill("2026-12-21");
  await expect(dateField).toHaveValue("2026-12-21");
  await dateField.fill(date);
  // The fake OAuth token also expires when we jump a full day. Reconnect as
  // a real user would before trying to write a private report.
  if (await btn(page,"Статус синхронизации").getAttribute("title")==="Нужно снова войти в Google") {
    await connect(page,false);
    // Reconnect auto-closes asynchronously; wait for its settled state,
    // instead of racing the close button in Firefox.
    await expect(panel(page)).toHaveCount(0);
  }
}
async function setReviewPreference(page, enabled, tone="soft") {
  await btn(page,"Настройки").click();
  const toggle=page.getByRole("checkbox",{name:"Разрешить ежедневный разбор питания"});
  if (enabled) {
    await toggle.check();
    if(await page.getByRole("checkbox",{name:"Дневник обновлён на всех моих устройствах"}).count())
      await page.getByRole("checkbox",{name:"Дневник обновлён на всех моих устройствах"}).check();
    await page.getByLabel("Тон советов").selectOption(tone);
  } else await toggle.uncheck();
  await btn(page,"Сохранить").click();
}
async function enterReview(page,text,status="ready") {
  await btn(page,"Записать итог").click();
  const form=page.getByRole("form",{name:"Запись итога дня"});
  await expect(form.getByLabel("Полнота данных")).toHaveValue("limited");
  await form.getByLabel("Что хорошо",{exact:true}).fill(text);
  await form.getByLabel("На что обратить внимание",{exact:true}).fill("Только по записанным порциям.");
  await form.getByLabel("Один совет",{exact:true}).fill("В следующий раз запиши объём порции.");
  if (await form.getByLabel("Полнота данных").isEnabled())
    await form.getByLabel("Полнота данных").selectOption(status);
  await btn(page,"Сохранить итог").click();
}
test("итоги дня: opt-in, отдельное хранение, предыдущая дата, синхронизация и смена профиля",async({browser})=>{
  const drive=fake(), initial=book();initial.days[day].note="Настоящая заметка";initial.days[day].weight="129,5";
  const pc=await setupReview(browser,drive,"review",initial), phone=await setupReview(browser,drive,"review",null,true);
  try {
    await expect(reviewRegion(pc.page)).toHaveCount(0);
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    expect(drive.sent.flatMap(x=>x.batch.ops).some(o=>/dailySummary|summarySettings/.test(o.key))).toBe(false);
    await setReviewPreference(pc.page,true,"direct");
    await sync(pc.page);await close(pc.page);
    await expect(reviewRegion(pc.page)).toContainText("Сегодня ещё не закончилось");
    await expect(btn(pc.page,"Записать итог")).toHaveCount(0);
    await openReviewDate(pc.page);
    await expect(reviewRegion(pc.page)).toHaveAttribute("data-summary-status","pending");
    await expect(btn(pc.page,"Записать итог")).toBeEnabled();
    const before=(await snapshot(pc.page)).book.days[day];
    await enterReview(pc.page,"Записана конкретная порция.");
    await expect(reviewRegion(pc.page)).toHaveAttribute("data-summary-status","ready");
    await expect(reviewRegion(pc.page)).toContainText("Изменения ещё не подтверждены на Диске");
    const j=await snapshot(pc.page), report=j.book.days[day].dailySummary;
    expect(report).toMatchObject({good:"Записана конкретная порция.",status:"ready",tone:"direct",generatedAt:"2026-12-21T09:00:00.000Z"});
    expect(j.ops.filter(o=>j.pending.includes(o.id)).map(o=>JSON.parse(o.key))).toEqual([["d",day,"dailySummary"]]);
    const {dailySummary,...remaining}=j.book.days[day];
    expect(remaining).toEqual(before);
    await sync(pc.page);await close(pc.page);
    await connect(phone.page,true);await close(phone.page);await openReviewDate(phone.page);
    await expect(reviewRegion(phone.page)).toContainText("Записана конкретная порция.");
    expect((await snapshot(phone.page)).book.days[day].dailySummary).toEqual(report);
    expect(await phone.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await phone.page.reload();await openReviewDate(phone.page);
    await expect(reviewRegion(phone.page)).toContainText("Записана конкретная порция.");
    await expect(btn(phone.page,"Записать итог")).toHaveCount(0);
    await setReviewPreference(pc.page,false);
    await sync(pc.page);await close(pc.page);
    await expect(reviewRegion(pc.page)).toContainText("Ежедневный разбор отключён");
    expect((await snapshot(pc.page)).book.days[day].dailySummary).toEqual(report);
    await pc.page.getByRole("button",{name:"Сегодня",exact:true}).click();
    await expect(reviewRegion(pc.page)).toHaveCount(0);
    await pc.page.evaluate(()=>window.testDriveIdentity="another-review-account");
    await open(pc.page);await btn(pc.page,"Сменить аккаунт").click();await btn(pc.page,"Использовать этот аккаунт").click();
    expect((await snapshot(pc.page)).book).toBeNull();
    await expect(reviewRegion(pc.page)).toHaveCount(0);
  } finally { await pc.context.close();await phone.context.close(); }
});

test("итоги дня: неполные данные дают ограниченный итог; без подключения и без записей нельзя создать итог",async({browser})=>{
  const drive=fake(), initial=book(); initial.days[day].food.push({id:"unmeasured",name:"Без КБЖУ",g:100,v:[]});
  initial.summarySettings={enabled:true,tone:"soft"};
  const {context,page}=await setupReview(browser,drive,"review-limited",initial);
  try {
    await openReviewDate(page);
    await expect(reviewRegion(page)).toContainText("ограниченный итог");
    await expect(btn(page,"Записать итог")).toBeDisabled();
    await connect(page,true,true);await sync(page);await close(page);
    await btn(page,"Записать итог").click();
    await expect(page.getByLabel("Полнота данных")).toBeDisabled();
    await expect(page.getByLabel("Полнота данных")).toHaveValue("limited");
    await page.getByLabel("Что хорошо",{exact:true}).fill("Часть еды записана.");
    await page.getByLabel("Один совет",{exact:true}).fill("Проверь состав неизвестной порции.");
    await btn(page,"Сохранить итог").click();
    await expect(reviewRegion(page)).toHaveAttribute("data-summary-status","limited");
    expect((await snapshot(page)).book.days[day].dailySummary.status).toBe("limited");
    await page.getByRole("button",{name:"Сегодня",exact:true}).click();
    await expect(reviewRegion(page)).toHaveAttribute("data-summary-status","empty");
    await expect(btn(page,"Записать итог")).toHaveCount(0);
  }finally{await context.close();}
});

test("итоги дня: конкурирующие итоги конфликтуют отдельно, независимая заметка и порции сохраняются",async({browser})=>{
  const drive=fake(), initial=book();initial.summarySettings={enabled:true,tone:"plain"};
  const pc=await setupReview(browser,drive,"review-conflict",initial),phone=await setupReview(browser,drive,"review-conflict",null,true);
  try {
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    await connect(phone.page,true);await close(phone.page);
    await openReviewDate(pc.page);await openReviewDate(phone.page);
    await enterReview(pc.page,"Первый вариант итога");
    await enterReview(phone.page,"Второй вариант итога");
    await phone.page.getByPlaceholder("Что запомнилось сегодня?").fill("Сохраняем отдельно");
    await sync(pc.page);await sync(phone.page);await sync(pc.page);
    const conflicts=pc.page.getByRole("region",{name:"Конфликты синхронизации"});
    await expect(conflicts.locator("fieldset")).toHaveCount(1);
    await expect(conflicts.locator("legend")).toHaveText(day+" · итог дня");
    await expect(conflicts).toContainText("Первый вариант итога");
    await expect(conflicts).toContainText("Второй вариант итога");
    expect((await snapshot(pc.page)).book.days[day].note).toBe("Сохраняем отдельно");
    expect((await snapshot(pc.page)).book.days[day].food).toEqual(initial.days[day].food);
    await conflicts.locator(".sync-option").filter({hasText:"Первый вариант итога"}).getByRole("button").click();
    await sync(pc.page);await sync(phone.page);await close(phone.page);
    await expect(reviewRegion(phone.page)).toContainText("Первый вариант итога");
    await expect(reviewRegion(phone.page)).not.toContainText("Второй вариант итога");
    expect((await snapshot(phone.page)).book.days[day].note).toBe("Сохраняем отдельно");
  }finally{await pc.context.close();await phone.context.close();}
});

test("итоги дня: изменение пищи во время ввода блокирует устаревший результат; сохранённое не затирается",async({browser})=>{
  const drive=fake(), initial=book();initial.summarySettings={enabled:true,tone:"soft"};
  const pc=await setupReview(browser,drive,"review-stale",initial),phone=await setupReview(browser,drive,"review-stale",null,true);
  try {
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    await connect(phone.page,true);await close(phone.page);
    await openReviewDate(pc.page);await openReviewDate(phone.page);
    await btn(pc.page,"Записать итог").click();
    await pc.page.getByLabel("Что хорошо",{exact:true}).fill("Предварительный итог");
    await pc.page.getByLabel("Один совет",{exact:true}).fill("Записывать порции");
    await phone.page.locator(".food-entry").filter({hasText:"Банан"}).click();
    await phone.page.getByLabel("Вес порции Банан").fill("150");
    await btn(phone.page,"Сохранить изменения").click();
    await sync(phone.page);await sync(pc.page);await close(pc.page);
    await expect(btn(pc.page,"Сохранить итог")).toBeDisabled();
    await expect(reviewRegion(pc.page)).toContainText("Записи изменились во время редактирования");
    expect((await snapshot(pc.page)).book.days[day].dailySummary).toBeUndefined();
    await reviewRegion(pc.page).getByRole("button",{name:"Отмена",exact:true}).click();
    await enterReview(pc.page,"Подготовлено по новым данным");
    await sync(pc.page);await close(pc.page);await sync(phone.page);await close(phone.page);
    await phone.page.locator(".food-entry").filter({hasText:"Банан"}).click();
    await phone.page.getByLabel("Вес порции Банан").fill("180");
    await btn(phone.page,"Сохранить изменения").click();
    await expect(reviewRegion(phone.page)).toHaveAttribute("data-summary-status","stale");
    await expect(reviewRegion(phone.page)).toContainText("Подготовлено по новым данным");
    // A changed source never overwrites the historical review automatically.
    expect((await snapshot(phone.page)).book.days[day].dailySummary.good).toBe("Подготовлено по новым данным");
  }finally{await pc.context.close();await phone.context.close();}
});

test("итоги дня: старая сборка отклоняет новые ключи до записи; понадобятся обновления всех устройств",async({browser})=>{
  test.skip(!process.env.QUIETDAY_LEGACY_HTML,"Для проверки нужна исходная сборка до расширения схемы.");
  const drive=fake(), initial=book();initial.days[day].note="Старая заметка сохранена";
  const pc=await setupReview(browser,drive,"review-legacy",initial), old=await setupReview(browser,drive,"review-legacy",null,true);
  try {
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    await old.page.goto(url.replace("Diary.html","legacy.html"));
    await connect(old.page,true);await close(old.page);
    const before=(await snapshot(old.page)).book;
    expect(before.days[day].note).toBe("Старая заметка сохранена");
    await setReviewPreference(pc.page,true);
    await sync(pc.page);await close(pc.page);
    const sent=drive.sent.length;
    await open(old.page);
    await btn(old.page,"Синхронизировать сейчас").click();
    await expect(panel(old.page).getByRole("alert")).toContainText("Неизвестный тип изменения");
    expect((await snapshot(old.page)).book).toEqual(before);
    expect(drive.sent).toHaveLength(sent);
  }finally{await pc.context.close();await old.context.close();}
});

test("итоги дня: токен, истёкший между открытием формы и сохранением, блокирует запись",async({browser})=>{
  const drive=fake(), initial=book();initial.summarySettings={enabled:true,tone:"soft"};
  const {context,page}=await setupReview(browser,drive,"review-expired-token",initial);
  try{
    await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
    await btn(page,"Записать итог").click();
    await page.getByLabel("Что хорошо",{exact:true}).fill("Подготовленный, но не сохранённый результат");
    await page.getByLabel("Один совет",{exact:true}).fill("Записывать порции");
    await page.clock.setFixedTime(new Date("2026-12-21T14:00:00+03:00"));
    // The form still displays the earlier authorization state until the next render.
    await btn(page,"Сохранить итог").click();
    expect((await snapshot(page)).book.days[day].dailySummary).toBeUndefined();
    await expect(reviewRegion(page)).toContainText(/подключите/i);
  }finally{await context.close();}
});

const activityRegion=page=>page.locator(".activity-summary");
const activityBook=()=>{const b=book();Object.assign(b.days[day],{steps:"0",names:["Приседания","Отжимания"],reps:{"Приседания":"5","Отжимания":"10"},completed:["Приседания"],note:"Моя отдельная заметка"});return b};
async function setActivityPreference(page,enabled){
  await btn(page,"Настройки").click();
  const toggle=page.getByRole("checkbox",{name:"Разрешить ежедневный разбор активности"});
  if(enabled){
    await toggle.check();
    await page.getByRole("checkbox",{name:"Все устройства обновлены до версии с итогами активности"}).check();
  }else await toggle.uncheck();
  await btn(page,"Сохранить").click();
}
async function enterActivity(page,assessment,windowDays=0){
  await btn(page,"Записать итог активности").click();
  const form=page.getByRole("form",{name:"Запись итога активности"});
  await expect(form.getByLabel("Полнота активности")).toHaveValue("limited");
  await form.getByLabel("Оценка активности",{exact:true}).fill(assessment);
  if(await form.getByLabel("Полнота активности").isEnabled())await form.getByLabel("Полнота активности").selectOption("ready");
  if(windowDays){
    await form.getByLabel("Период наблюдения").selectOption(String(windowDays));
    await form.getByLabel("Наблюдения за период",{exact:true}).fill("Повторяются отмеченные приседания. По незаписанным дням выводов нет.");
    await form.getByLabel("Посильный совет",{exact:true}).fill("При желании чередовать привычные упражнения с спокойной прогулкой.");
  }
  await btn(page,"Сохранить итог активности").click();
}

test("итоги активности: отдельный opt-in, явный ноль шагов, отмеченные упражнения, синхронизация и смена профиля",async({browser})=>{
  const drive=fake(),initial=activityBook();
  const pc=await setupReview(browser,drive,"activity-review",initial),phone=await setupReview(browser,drive,"activity-review",null,true);
  try{
    await expect(activityRegion(pc.page)).toHaveCount(0);
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    expect(drive.sent.flatMap(x=>x.batch.ops).some(o=>/activitySummary/.test(o.key))).toBe(false);
    await btn(pc.page,"Настройки").click();
    await pc.page.getByText("Примеры четырёх тонов на одном вымышленном дне",{exact:true}).click();
    const examples=pc.page.locator(".summary-tone-examples");
    await expect(examples.locator("dt")).toHaveText(["Мягкий","Сбалансированный","Прямой","Без прикрас"]);
    await expect(examples).toContainText("не ваши записи");
    await pc.page.getByRole("checkbox",{name:"Разрешить ежедневный разбор активности"}).check();
    await expect(pc.page.getByRole("checkbox",{name:"Учитывать записанный вес и питание, если это уместно"})).not.toBeChecked();
    // Saving without the explicit all-device acknowledgement must keep the form open.
    await btn(pc.page,"Сохранить").click();
    await expect(pc.page.getByRole("checkbox",{name:"Все устройства обновлены до версии с итогами активности"})).toBeVisible();
    await pc.page.getByRole("checkbox",{name:"Все устройства обновлены до версии с итогами активности"}).check();
    await btn(pc.page,"Сохранить").click();
    await sync(pc.page);await close(pc.page);
    await expect(activityRegion(pc.page)).toContainText("Сегодня ещё не закончилось");
    await openReviewDate(pc.page);
    await expect(activityRegion(pc.page)).toHaveAttribute("data-activity-summary-status","pending");
    await expect(activityRegion(pc.page)).toContainText("Шаги: 0; отмечено упражнений: 1");
    await expect(activityRegion(pc.page)).toContainText("Неотмеченные упражнения не считаются пропущенными");
    const before=(await snapshot(pc.page)).book.days[day];
    await enterActivity(pc.page,"Записаны шаги и отмечено одно упражнение.");
    await expect(activityRegion(pc.page)).toHaveAttribute("data-activity-summary-status","ready");
    await expect(activityRegion(pc.page)).toContainText("Изменения ещё не подтверждены на Диске");
    const j=await snapshot(pc.page),report=j.book.days[day].activitySummary;
    expect(report).toMatchObject({assessment:"Записаны шаги и отмечено одно упражнение.",status:"ready",windowDays:0,generatedAt:"2026-12-21T09:00:00.000Z"});
    expect(j.book.summarySettings).toBeUndefined();expect(j.book.activitySummarySettings).toEqual({enabled:true});
    expect(j.ops.filter(o=>j.pending.includes(o.id)).map(o=>JSON.parse(o.key))).toEqual([["d",day,"activitySummary"]]);
    const {activitySummary,...rest}=j.book.days[day];expect(rest).toEqual(before);
    await sync(pc.page);await close(pc.page);
    await connect(phone.page,true);await close(phone.page);await openReviewDate(phone.page);
    await expect(activityRegion(phone.page)).toContainText(report.assessment);
    expect((await snapshot(phone.page)).book.days[day].activitySummary).toEqual(report);
    expect(await phone.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await phone.page.reload();await openReviewDate(phone.page);
    await expect(activityRegion(phone.page)).toContainText(report.assessment);
    const completion=phone.page.getByRole("button",{name:"Выполнено — Приседания"});
    await completion.click();await expect(activityRegion(phone.page)).toHaveAttribute("data-activity-summary-status","stale");
    await completion.click();await expect(activityRegion(phone.page)).toHaveAttribute("data-activity-summary-status","ready");
    expect((await snapshot(phone.page)).book.days[day].activitySummary).toEqual(report);
    await sync(phone.page);await close(phone.page);await sync(pc.page);await close(pc.page);
    await setActivityPreference(pc.page,false);await sync(pc.page);await close(pc.page);
    await expect(activityRegion(pc.page)).toContainText("Ежедневный разбор отключён");
    expect((await snapshot(pc.page)).book.days[day].activitySummary).toEqual(report);
    await pc.page.getByRole("button",{name:"Сегодня",exact:true}).click();await expect(activityRegion(pc.page)).toHaveCount(0);
    await pc.page.evaluate(()=>window.testDriveIdentity="another-activity-account");
    await open(pc.page);await btn(pc.page,"Сменить аккаунт").click();await btn(pc.page,"Использовать этот аккаунт").click();
    expect((await snapshot(pc.page)).book).toBeNull();await expect(activityRegion(pc.page)).toHaveCount(0);
  }finally{await pc.context.close();await phone.context.close()}
});

test("итоги активности: незаполненная активность не является пропуском, шаги без отметок дают ограниченный итог",async({browser})=>{
  const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true};initial.days[day].steps="";initial.days[day].completed=[];
  const {context,page}=await setupReview(browser,drive,"activity-limited",initial);
  try{
    await openReviewDate(page);await expect(activityRegion(page)).toHaveAttribute("data-activity-summary-status","empty");
    await expect(activityRegion(page)).toContainText("Это не означает, что упражнений или движения не было");
    await expect(btn(page,"Записать итог активности")).toHaveCount(0);
    await page.getByRole("spinbutton",{name:/Шаги/}).fill("0");
    await expect(activityRegion(page)).toContainText("Шаги: 0; отмечено упражнений: 0");
    await expect(btn(page,"Записать итог активности")).toBeDisabled();
    await connect(page,true,true);await sync(page);await close(page);
    await btn(page,"Записать итог активности").click();
    await expect(page.getByRole("checkbox",{name:/В тексте учтён уместный контекст/})).toHaveCount(0);
    await expect(page.getByLabel("Полнота активности")).toBeDisabled();await expect(page.getByLabel("Полнота активности")).toHaveValue("limited");
    await expect(page.getByLabel("Период наблюдения").locator("option[value='7']")).toBeDisabled();
    await expect(page.getByLabel("Период наблюдения").locator("option[value='14']")).toBeDisabled();
    await page.getByLabel("Оценка активности",{exact:true}).fill("Записано измерение шагов, данных об упражнениях нет.");
    await btn(page,"Сохранить итог активности").click();
    await expect(activityRegion(page)).toHaveAttribute("data-activity-summary-status","limited");
    expect((await snapshot(page)).book.days[day].activitySummary.status).toBe("limited");
  }finally{await context.close()}
});

test("итоги активности: тренд за 7 дней сохраняется текстом, изменение истории и упражнения помечает его устаревшим",async({browser})=>{
  const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true};initial.start="2026-12-14";
  for(let n=14;n<20;n++)initial.days["2026-12-"+n]={...structuredClone(initial.days[day]),food:[],note:"",steps:"3000"};
  const pc=await setupReview(browser,drive,"activity-trend",initial),phone=await setupReview(browser,drive,"activity-trend",null,true);
  try{
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    await connect(phone.page,true);await close(phone.page);
    await openReviewDate(pc.page);await enterActivity(pc.page,"Отмечено упражнение.",7);
    await expect(activityRegion(pc.page)).toContainText("Наблюдения за 7 дней");
    await expect(activityRegion(pc.page)).toContainText("Повторяются отмеченные приседания");
    const report=(await snapshot(pc.page)).book.days[day].activitySummary;
    expect(report.windowDays).toBe(7);expect(report.trendSignature).toMatch(/^[a-f0-9]{16}$/);
    await sync(pc.page);await close(pc.page);await sync(phone.page);await close(phone.page);
    await openReviewDate(phone.page,"2026-12-14");
    await phone.page.getByRole("spinbutton",{name:/Шаги/}).fill("3500");
    await sync(phone.page);await close(phone.page);await sync(pc.page);await close(pc.page);
    await expect(activityRegion(pc.page)).toHaveAttribute("data-activity-summary-status","stale");
    expect((await snapshot(pc.page)).book.days[day].activitySummary).toEqual(report);
    await btn(pc.page,"Обновить итог активности").click();
    await pc.page.getByLabel("Оценка активности",{exact:true}).fill("Новый итог");
    await pc.page.getByLabel("Период наблюдения").selectOption("7");
    await phone.page.locator(".hero-date input[type=date]").fill("2026-12-15");
    await phone.page.getByRole("spinbutton",{name:/Шаги/}).fill("3600");
    await sync(phone.page);await sync(pc.page);await close(pc.page);
    await expect(activityRegion(pc.page)).toContainText("Записи изменились во время редактирования");
    await expect(btn(pc.page,"Сохранить итог активности")).toBeDisabled();
    expect((await snapshot(pc.page)).book.days[day].activitySummary).toEqual(report);
  }finally{await pc.context.close();await phone.context.close()}
});

test("итоги активности: конкурентные оценки конфликтуют отдельно, заметка и записи питания не стираются",async({browser})=>{
  const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true};
  const pc=await setupReview(browser,drive,"activity-conflict",initial),phone=await setupReview(browser,drive,"activity-conflict",null,true);
  try{
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);await connect(phone.page,true);await close(phone.page);
    await openReviewDate(pc.page);await openReviewDate(phone.page);
    await enterActivity(pc.page,"Первый вариант активности");await enterActivity(phone.page,"Второй вариант активности");
    await phone.page.getByPlaceholder("Что запомнилось сегодня?").fill("Отдельная заметка");
    await sync(pc.page);await sync(phone.page);await sync(pc.page);
    const conflicts=pc.page.getByRole("region",{name:"Конфликты синхронизации"});
    await expect(conflicts.locator("fieldset")).toHaveCount(1);await expect(conflicts.locator("legend")).toHaveText(day+" · итог активности");
    await expect(conflicts).toContainText("Первый вариант активности");await expect(conflicts).toContainText("Второй вариант активности");
    expect((await snapshot(pc.page)).book.days[day].note).toBe("Отдельная заметка");
    expect((await snapshot(pc.page)).book.days[day].food).toEqual(initial.days[day].food);
    expect((await snapshot(pc.page)).book.days[day].completed).toEqual(initial.days[day].completed);
    await conflicts.locator(".sync-option").filter({hasText:"Первый вариант активности"}).getByRole("button").click();
    await sync(pc.page);await sync(phone.page);await close(phone.page);
    await expect(activityRegion(phone.page)).toContainText("Первый вариант активности");
    await expect(activityRegion(phone.page)).not.toContainText("Второй вариант активности");
  }finally{await pc.context.close();await phone.context.close()}
});

test("итоги активности: истёкший токен блокирует запись, предыдущая сборка прекращает синхронизацию без потери данных",async({browser})=>{
  test.skip(!process.env.QUIETDAY_ACTIVITY_LEGACY_HTML,"Нужна предыдущая сборка до итогов активности.");
  const drive=fake(),initial=activityBook();const pc=await setupReview(browser,drive,"activity-legacy",initial),old=await setupReview(browser,drive,"activity-legacy",null,true);
  try{
    await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
    await old.page.goto(url.replace("Diary.html","activity-legacy.html"));await connect(old.page,true);await close(old.page);
    const before=(await snapshot(old.page)).book;
    await setActivityPreference(pc.page,true);await sync(pc.page);await close(pc.page);
    const sent=drive.sent.length;await open(old.page);await btn(old.page,"Синхронизировать сейчас").click();
    await expect(panel(old.page).getByRole("alert")).toContainText("Неизвестный тип изменения");
    expect((await snapshot(old.page)).book).toEqual(before);expect(drive.sent).toHaveLength(sent);
    await openReviewDate(pc.page);await btn(pc.page,"Записать итог активности").click();
    await pc.page.getByLabel("Оценка активности",{exact:true}).fill("Не должно сохраниться");
    await pc.page.clock.setFixedTime(new Date("2026-12-21T14:00:00+03:00"));
    await btn(pc.page,"Сохранить итог активности").click();
    expect((await snapshot(pc.page)).book.days[day].activitySummary).toBeUndefined();
    await expect(activityRegion(pc.page)).toContainText(/подключите/i);
  }finally{await pc.context.close();await old.context.close()}
});

test("итоги активности: необязательный контекст питания и веса отделён от ежедневной оценки",async({browser})=>{
  const drive=fake(),initial=activityBook();const {context,page}=await setupReview(browser,drive,"activity-context",initial);
  try{
    await connect(page,true,true);await sync(page);await close(page);
    await btn(page,"Настройки").click();
    await page.getByRole("checkbox",{name:"Разрешить ежедневный разбор активности"}).check();
    await page.getByRole("checkbox",{name:"Все устройства обновлены до версии с итогами активности"}).check();
    const consent=page.getByRole("checkbox",{name:"Учитывать записанный вес и питание, если это уместно"});
    await expect(consent).not.toBeChecked();await consent.check();await btn(page,"Сохранить").click();
    await sync(page);await close(page);await openReviewDate(page);
    await btn(page,"Записать итог активности").click();
    const useContext=page.getByRole("checkbox",{name:/В тексте учтён уместный контекст веса и питания/});
    await expect(useContext).not.toBeChecked();
    await expect(activityRegion(page)).toContainText("Цель: 7000; достижение цели: 0 из 1 записанных дней");
    await expect(activityRegion(page)).toContainText("Среднее по замерам: 0");
    await page.getByLabel("Оценка активности",{exact:true}).fill("Подготовлено по фактическим записям.");
    // Context is optional even when consented.
    await expect(btn(page,"Сохранить итог активности")).toBeEnabled();
    await useContext.check();await btn(page,"Сохранить итог активности").click();
    const report=(await snapshot(page)).book.days[day].activitySummary;
    expect(report.contextUsed).toBe(true);expect(report.contextSignature).toMatch(/^[a-f0-9]{16}$/);
    expect((await snapshot(page)).book.activitySummarySettings).toEqual({enabled:true,includeContext:true});
    await sync(page);await close(page);
    await page.locator(".food-entry").filter({hasText:"Банан"}).click();
    await page.getByLabel("Вес порции Банан").fill("150");await btn(page,"Сохранить изменения").click();
    await expect(activityRegion(page)).toHaveAttribute("data-activity-summary-status","stale");
    expect((await snapshot(page)).book.days[day].activitySummary).toEqual(report);
    await sync(page);await close(page);
    await btn(page,"Настройки").click();await consent.uncheck();await btn(page,"Сохранить").click();
    await sync(page);await close(page);
    await btn(page,"Обновить итог активности").click();
    await expect(useContext).toHaveCount(0);
    await page.getByLabel("Оценка активности",{exact:true}).fill("Новый итог только по активности.");
    await btn(page,"Сохранить итог активности").click();
    const j=await snapshot(page);expect(j.book.activitySummarySettings).toEqual({enabled:true});
    expect(j.book.days[day].activitySummary.contextUsed).toBeUndefined();
    expect(j.book.days[day].food[0].g).toBe(150);
  }finally{await context.close()}
});

test("карточки упражнений: отдельное согласие, синхронизация, видео только после клика",async({browser})=>{
 const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true};
 const pc=await setupReview(browser,drive,"activity-coach",initial),phone=await setupReview(browser,drive,"activity-coach",null,true);
 try{
  await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
  await btn(pc.page,"Настройки").click();
  const consent=pc.page.getByRole("checkbox",{name:"Показывать карточки вариантов упражнений"});
  await expect(consent).not.toBeChecked();await consent.check();
  const confirm=pc.page.getByRole("checkbox",{name:"Все устройства обновлены до версии с карточками упражнений"});
  await expect(confirm).not.toBeChecked();await confirm.check();await btn(pc.page,"Сохранить").click();
  await sync(pc.page);await close(pc.page);await openReviewDate(pc.page);
  await btn(pc.page,"Записать итог активности").click();
  await pc.page.getByLabel("Оценка активности",{exact:true}).fill("Подготовлено по фактическим записям.");
  await pc.page.getByText("Предложить варианты упражнений (необязательно)",{exact:true}).click();
  await pc.page.getByRole("checkbox",{name:/Вставание со стула/}).check();
  await pc.page.getByRole("checkbox",{name:/Сгибание рук с лёгким весом/}).check();
  await pc.page.getByRole("checkbox",{name:/Подъём на носки/}).check();
  await expect(pc.page.getByRole("checkbox",{name:/Отжимания от стены/})).toBeDisabled();
  await pc.page.getByRole("checkbox",{name:/Подъём на носки/}).uncheck();
  const before=(await snapshot(pc.page)).book.days[day];
  let videoRequests=0;await pc.page.route("https://www.youtube-nocookie.com/**",route=>{videoRequests++;return route.fulfill({body:"Video test placeholder",contentType:"text/html"})});
  await btn(pc.page,"Сохранить итог активности").click();
  const saved=(await snapshot(pc.page)).book.days[day];
  expect(saved).toEqual({...before,activitySummary:saved.activitySummary});
  expect(saved.activitySummary.exerciseSuggestions).toEqual(["chair-rise","light-curl"]);
  const coach=pc.page.getByRole("region",{name:"Варианты упражнений"});
  await expect(coach.locator("iframe")).toHaveCount(0);expect(videoRequests).toBe(0);
  await coach.locator("summary").filter({hasText:"Вставание со стула"}).click();
  await expect(coach.getByRole("img",{name:/Упрощённая схема/}).first()).toBeVisible();
  expect((await coach.getByRole("img",{name:/Упрощённая схема/}).first().boundingBox()).height).toBeGreaterThan(75);
  await expect(coach.locator("iframe")).toHaveCount(0);expect(videoRequests).toBe(0);
  if(process.env.QUIETDAY_COACH_SCREENSHOTS)await coach.screenshot({path:process.env.QUIETDAY_COACH_SCREENSHOTS+"/actual-desktop.png"});
  await coach.getByRole("button",{name:/Показать видео/}).click();
  await expect(coach.locator("iframe")).toHaveAttribute("src","https://www.youtube-nocookie.com/embed/Dg20pIkkzh8?autoplay=0&rel=0");
  await expect.poll(()=>videoRequests).toBe(1);
  await coach.locator("summary").filter({hasText:"Вставание со стула"}).click();await expect(coach.locator("iframe")).toHaveCount(0);
  await sync(pc.page);await close(pc.page);
  await connect(phone.page,true);await close(phone.page);await openReviewDate(phone.page);
  await expect(phone.page.getByRole("region",{name:"Варианты упражнений"})).toContainText("Сгибание рук с лёгким весом");
  expect((await snapshot(phone.page)).book.days[day].activitySummary).toEqual(saved.activitySummary);
  const mobileCoach=phone.page.getByRole("region",{name:"Варианты упражнений"});
  await mobileCoach.locator("summary").filter({hasText:"Вставание со стула"}).click();
  await expect(mobileCoach.getByRole("img",{name:/Упрощённая схема/}).first()).toBeVisible();
  expect(await mobileCoach.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(process.env.QUIETDAY_COACH_SCREENSHOTS)await mobileCoach.screenshot({path:process.env.QUIETDAY_COACH_SCREENSHOTS+"/actual-mobile.png"});
 }finally{await pc.context.close();await phone.context.close()}
});

test("карточки упражнений: версия без поддержки карточек не затирает журнал после нового opt-in",async({browser})=>{
 test.skip(!process.env.QUIETDAY_COACH_LEGACY_HTML,"Нужна предыдущая сборка до карточек.");
 const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true};
 const pc=await setupReview(browser,drive,"coach-legacy",initial),old=await setupReview(browser,drive,"coach-legacy",null,true);
 try{
  await connect(pc.page,true,true);await sync(pc.page);await close(pc.page);
  await old.page.goto(url.replace("Diary.html","coach-legacy.html"));await connect(old.page,true);await close(old.page);
  const before=(await snapshot(old.page)).book;
  await btn(pc.page,"Настройки").click();
  await pc.page.getByRole("checkbox",{name:"Показывать карточки вариантов упражнений"}).check();
  await pc.page.getByRole("checkbox",{name:"Все устройства обновлены до версии с карточками упражнений"}).check();
  await btn(pc.page,"Сохранить").click();await sync(pc.page);await close(pc.page);
  const sent=drive.sent.length;await open(old.page);await btn(old.page,"Синхронизировать сейчас").click();
  await expect(panel(old.page).getByRole("alert")).toBeVisible();
  expect((await snapshot(old.page)).book).toEqual(before);expect(drive.sent).toHaveLength(sent);
 }finally{await pc.context.close();await old.context.close()}
});

test("итоги: обычный дневник без кнопок записи и обновления, служебная вкладка не отменяет разрешения и синхронизацию",async({browser})=>{
 const drive=fake(),initial=activityBook();
 initial.summarySettings={enabled:true,tone:"soft"};
 initial.activitySummarySettings={enabled:true};
 const {context,page}=await setup(browser,drive,"normal-summary-view",initial);
 try{
  await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
  await expect(reviewRegion(page)).toHaveAttribute("data-summary-status","pending");
  await expect(activityRegion(page)).toHaveAttribute("data-activity-summary-status","pending");
  for(const name of ["Записать итог","Записать итог активности","Обновить итог","Обновить итог активности"])
    await expect(btn(page,name)).toHaveCount(0);
  await page.goto(url+"?review=1");
  await openReviewDate(page);
  // A reload may require reauthorization; service mode does not bypass it.
  if(!(await btn(page,"Записать итог").isEnabled())){
    await connect(page,false);await expect(panel(page)).toHaveCount(0);
  }
  await expect(btn(page,"Записать итог")).toBeEnabled();
  await expect(btn(page,"Записать итог активности")).toBeEnabled();
  await enterReview(page,"Сохранённый итог питания");await sync(page);await close(page);
  await enterActivity(page,"Сохранённый итог активности");await sync(page);await close(page);
  // Change records through ordinary controls so both saved reports are stale.
  await page.locator(".food-entry").filter({hasText:"Банан"}).click();
  await page.getByLabel("Вес порции Банан").fill("150");await btn(page,"Сохранить изменения").click();
  await page.getByRole("spinbutton",{name:/Шаги/}).fill("1000");
  await sync(page);await close(page);
  await expect(btn(page,"Обновить итог")).toBeEnabled();
  await expect(btn(page,"Обновить итог активности")).toBeEnabled();
  await page.goto(url);await openReviewDate(page);
  await expect(reviewRegion(page)).toHaveAttribute("data-summary-status","stale");
  await expect(activityRegion(page)).toHaveAttribute("data-activity-summary-status","stale");
  await expect(reviewRegion(page)).toContainText("Сохранённый итог питания");
  await expect(activityRegion(page)).not.toContainText("Сохранённый итог активности");
  expect((await snapshot(page)).book.days[day].activitySummary.assessment).toBe("Сохранённый итог активности");
  for(const name of ["Записать итог","Записать итог активности","Обновить итог","Обновить итог активности"])
    await expect(btn(page,name)).toHaveCount(0);
  expect(await page.evaluate(()=>location.search)).toBe("");
 }finally{await context.close()}
});

for(const mobile of [true,false])test("итоги: фоновые отправки не меняют высоту отчётов и положение заметок внизу страницы ("+(mobile?"390":"1280")+")",async({browser})=>{
 const drive=fake(),initial=activityBook();
 initial.summarySettings={enabled:true,tone:"soft"};initial.activitySummarySettings={enabled:true};
 // Create both reports using the real authorized service form (synthetic data).
 const {context,page}=await setupReview(browser,drive,"scroll-summary",initial,mobile,true);
 try{
  await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
  await enterReview(page,"Записано питание");await sync(page);await close(page);
  await btn(page,"Записать итог активности").click();
  await page.getByLabel("Оценка активности",{exact:true}).fill("Записаны шаги и упражнение");
  await page.getByLabel("Посильный совет",{exact:true}).fill("Выберите комфортный вариант.");
  await btn(page,"Сохранить итог активности").click();await sync(page);await close(page);
  await page.goto(url);await openReviewDate(page);
  if(await btn(page,"Статус синхронизации").getAttribute("title")==="Нужно снова войти в Google"){
    await connect(page,false);await expect(panel(page)).toHaveCount(0);
  }
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  const measure=()=>page.evaluate(()=>({
    height:document.documentElement.scrollHeight,
    scroll:window.scrollY,
    notes:document.querySelector(".notes").getBoundingClientRect().top+window.scrollY,
    nutrition:document.querySelector(".daily-summary").getBoundingClientRect().height,
    activity:document.querySelector(".activity-summary").getBoundingClientRect().height
  }));
  const before=await measure();
  const gate=drive.pauseNextList();
  await page.locator(".notes textarea").fill("Обычная заметка");
  await expect(page.locator(".sync-badge")).toHaveAttribute("data-status","waiting");
  const pending=await measure();
  // Normal online listener starts actual background sync; hold the list response to observe busy.
  try{
    await page.evaluate(()=>window.dispatchEvent(new Event("online")));
    await gate.seen;
    await expect(page.locator(".sync-badge")).toHaveAttribute("data-status","busy");
    expect(await measure()).toEqual(before);
  }finally{gate.release()}
  await expect(page.locator(".sync-badge")).toHaveAttribute("data-status","synced");
  const after=await measure();
  console.log("summary layout before/pending/after",before,pending,after);
  expect(pending).toEqual(before);expect(after).toEqual(before);
  // A background sync with no queued changes must also leave layout unchanged.
  const clean=drive.pauseNextList();
  try{
    await page.evaluate(()=>window.dispatchEvent(new Event("online")));
    await clean.seen;
    await expect(page.locator(".sync-badge")).toHaveAttribute("data-status","busy");
    expect(await measure()).toEqual(before);
  }finally{clean.release()}
  await expect(page.locator(".sync-badge")).toHaveAttribute("data-status","synced");
  expect(await measure()).toEqual(before);
 }finally{await context.close()}
});

test("итоги активности: обычный вид показывает совет и наблюдения, а технические подробности только в служебном",async({browser})=>{
 const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true};
 initial.start="2026-12-14";
 for(let n=14;n<20;n++)initial.days["2026-12-"+n]={...structuredClone(initial.days[day]),food:[],note:"",steps:"3000"};
 const {context,page}=await setupReview(browser,drive,"activity-clean",initial);
 try{
  await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
  await enterActivity(page,"Техническая оценка для служебной вкладки",7);
  const stored=(await snapshot(page)).book.days[day].activitySummary;
  await expect(activityRegion(page)).toContainText(stored.assessment);
  await expect(activityRegion(page)).toContainText("Спокойный тон");
  await sync(page);await close(page);
  await page.goto(url);await openReviewDate(page);
  const region=activityRegion(page);
  await expect(region).toContainText(stored.trend);await expect(region).toContainText(stored.advice);
  for(const unwanted of ["Спокойный тон","Готово","Сохранён","Оценка активности",stored.assessment,"Неотмеченные упражнения не считаются пропущенными"])
    await expect(region).not.toContainText(unwanted);
  await page.getByRole("spinbutton",{name:/Шаги/}).fill("1000");
  await expect(region).toHaveAttribute("data-activity-summary-status","stale");
  await expect(region).toContainText("Старый итог сохранён");
  expect((await snapshot(page)).book.days[day].activitySummary).toEqual(stored);
 }finally{await context.close()}
});

test("итоги питания: в обычной карточке только содержательный текст, в служебной полная информация",async({browser})=>{
 const drive=fake(),initial=book();initial.summarySettings={enabled:true,tone:"soft"};
 const {context,page}=await setupReview(browser,drive,"nutrition-clean",initial);
 try{
  await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
  await enterReview(page,"Записана порция.", "limited");
  const saved=(await snapshot(page)).book.days[day].dailySummary;
  await expect(reviewRegion(page)).toContainText("Ограниченный итог");
  await expect(reviewRegion(page)).toContainText("Тон:");
  await expect(reviewRegion(page)).toContainText("Сохранён");
  await sync(page);await close(page);await page.goto(url);await openReviewDate(page);
  const region=reviewRegion(page);
  await expect(page.getByRole("region",{name:"Итоги дня"})).toBeVisible();
  for(const heading of ["Что хорошо","На что обратить внимание","Один совет"])
    await expect(region.getByRole("heading",{name:heading,exact:true})).toBeVisible();
  await expect(region.getByRole("heading",{name:"Итоги дня"})).toHaveCount(0);
  for(const unwanted of ["Ограниченный итог","Готово","Тон:","Сохранён","Данных недостаточно для полноценного вывода","Отсутствие записи не означает пропущенный приём пищи"])
    await expect(region).not.toContainText(unwanted);
  await expect(region).toContainText(saved.advice);
  expect((await snapshot(page)).book.days[day].dailySummary).toEqual(saved);
 }finally{await context.close()}
});

test("сессия вкладки: истечение, отказ, несовпадение аккаунта, scope и конфигурации не восстанавливают доступ",async({browser})=>{
 const cases=["expired","revoked","denied","different-account","wrong-scope","wrong-client"];
 for(const kind of cases){
  const drive=fake(),{context,page}=await setup(browser,drive,"session-"+kind,book());
  try{
   await connect(page,true,true);await sync(page);await close(page);
   const before=(await snapshot(page)).book, uploads=drive.sent.length;
   if(kind==="revoked")drive.expire();
   else if(kind==="denied")drive.deny();
   else if(kind==="expired")await page.clock.setFixedTime(new Date(day+"T13:01:00+03:00"));
   else await page.evaluate(kind=>{
    const key="quiet-day-google-tab-v1",record=JSON.parse(sessionStorage.getItem(key));
    if(kind==="different-account")record.token="test-bearer-another-person";
    if(kind==="wrong-scope")record.scope="https://www.googleapis.com/auth/drive.readonly";
    if(kind==="wrong-client")localStorage.setItem("quiet-day-drive-client","different-test-client.apps.googleusercontent.com");
    sessionStorage.setItem(key,JSON.stringify(record));
   },kind);
   await page.reload();
   await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","notice");
   await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("quiet-day-google-tab-v1")===null)).toBe(true);
   expect((await snapshot(page)).book).toEqual(before);
   expect(drive.sent).toHaveLength(uploads);
   await open(page);await expect(btn(page,"Подключить Google снова")).toBeEnabled();
  }finally{await context.close()}
 }
});

test("сессия вкладки: смена аккаунта, отключение и новая вкладка не переиспользуют старый доступ",async({browser})=>{
 const drive=fake(),{context,page}=await setup(browser,drive,"session-first",book());
 try{
  await connect(page,true,true);await sync(page);await close(page);
  const old=await context.newPage();await old.clock.setFixedTime(new Date(day+"T12:00:00+03:00"));await old.goto(url);
  await expect(btn(old,"Статус синхронизации")).toHaveAttribute("data-status","notice");
  expect(await old.evaluate(()=>sessionStorage.getItem("quiet-day-google-tab-v1")===null)).toBe(true);
  await old.close();
  await open(page);
  await page.evaluate(()=>window.testDriveIdentity="session-second");
  await btn(page,"Сменить аккаунт").click();await btn(page,"Использовать этот аккаунт").click();
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("quiet-day-google-tab-v1")).account)).toBe("session-second");
  expect((await snapshot(page)).book).toBeNull();
  await page.reload();await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","synced");
  expect((await snapshot(page)).book).toBeNull();
  await open(page);await btn(page,"Вернуться к локальному дневнику").click();
  expect(await page.evaluate(()=>sessionStorage.getItem("quiet-day-google-tab-v1")===null)).toBe(true);
  await page.reload();await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","local");
  expect(drive.sent.every(entry=>entry.who==="session-first")).toBe(true);
 }finally{await context.close()}
});

test("сессия вкладки: ручная очередь ждёт явной отправки после reload, истечение очищает доступ без reload",async({browser})=>{
 const drive=fake(),{context,page}=await setup(browser,drive,"session-manual",book());
 try{
  await connect(page,true,true);await sync(page);await close(page);
  await page.getByPlaceholder("Что запомнилось сегодня?").fill("Ожидает отправки");
  const pending=(await snapshot(page)).pending,uploads=drive.sent.length;
  expect(pending.length).toBeGreaterThan(0);
  await page.reload();
  await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","waiting");
  expect((await snapshot(page)).pending).toEqual(pending);
  expect(drive.sent).toHaveLength(uploads);
  await open(page);await expect(panel(page).locator(".sync-summary")).toHaveText("Google Диск подключён");
  await sync(page);await close(page);
  expect((await snapshot(page)).pending).toEqual([]);
  await page.clock.setFixedTime(new Date(day+"T13:01:00+03:00"));
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(btn(page,"Статус синхронизации")).toHaveAttribute("data-status","notice");
  expect(await page.evaluate(()=>sessionStorage.getItem("quiet-day-google-tab-v1")===null)).toBe(true);
  expect((await snapshot(page)).book.days[day].note).toBe("Ожидает отправки");
 }finally{await context.close()}
});

test("карточки: утверждённые изображения и явное добавление в сегодняшний план без отметки",async({browser})=>{
 const drive=fake(),initial=activityBook();initial.activitySummarySettings={enabled:true,visualSuggestions:true};
 const {context,page}=await setupReview(browser,drive,"coach-art-and-plan",initial);
 try{
  await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
  await btn(page,"Записать итог активности").click();
  await page.getByLabel("Оценка активности",{exact:true}).fill("Подобраны посильные варианты.");
  await page.getByText("Предложить варианты упражнений (необязательно)",{exact:true}).click();
  await page.getByRole("checkbox",{name:/Подъём на носки/}).check();
  await page.getByRole("checkbox",{name:/Мягкое раскрытие грудной клетки/}).check();
  await btn(page,"Сохранить итог активности").click();
  const before=(await snapshot(page)).book;
  const coach=page.getByRole("region",{name:"Варианты упражнений"});
  for(const name of ["Подъём на носки","Мягкое раскрытие грудной клетки"]){
   const card=coach.locator("details.coach-card").filter({hasText:name});
   await card.locator("summary").click();
   const img=card.getByRole("img",{name:new RegExp(name)});
   await expect(img).toBeVisible();await expect.poll(()=>img.evaluate(el=>el.complete&&el.naturalWidth===1536)).toBe(true);
   expect(await img.getAttribute("src")).toMatch(/^data:image\/webp;base64,/);
   await card.getByRole("button",{name:"Добавить в план на сегодня",exact:true}).click();
   await expect(card.getByRole("button",{name:"✓ Уже в плане на сегодня",exact:true})).toBeDisabled();
  }
  const after=(await snapshot(page)).book;
  expect(after.days[day]).toEqual(before.days[day]);
  const next=after.days["2026-12-21"];expect(next.names).toContain("Подъём на носки");expect(next.names).toContain("Мягкое раскрытие грудной клетки");
  expect(next.completed??[]).not.toContain("Подъём на носки");expect(next.completed??[]).not.toContain("Мягкое раскрытие грудной клетки");
  expect(next.reps["Подъём на носки"]).toBeUndefined();expect(next.reps["Мягкое раскрытие грудной клетки"]).toBeUndefined();
  await sync(page);await close(page);
  await page.goto(url);await openReviewDate(page);
  await page.locator("details.coach-card").filter({hasText:"Подъём на носки"}).locator("summary").click();
  await expect(page.getByRole("button",{name:"✓ Уже в плане на сегодня",exact:true})).toBeDisabled();
 }finally{await context.close()}
});

test("удачный день: пустые наблюдения и отсутствие совета не создают пустых рубрик",async({browser})=>{
 const drive=fake(),initial=book();initial.summarySettings={enabled:true,tone:"soft"};
 const {context,page}=await setupReview(browser,drive,"nutrition-no-filler",initial);
 try{
  await connect(page,true,true);await sync(page);await close(page);await openReviewDate(page);
  await btn(page,"Записать итог").click();
  await page.getByLabel("Что хорошо",{exact:true}).fill("Питание получилось разнообразным.");
  await btn(page,"Сохранить итог").click();
  const report=(await snapshot(page)).book.days[day].dailySummary;
  expect(report.advice).toBe("Дополнительных рекомендаций нет.");
  await sync(page);await close(page);await page.goto(url);await openReviewDate(page);
  const region=reviewRegion(page);
  await expect(region.getByRole("heading",{name:"Что хорошо",exact:true})).toBeVisible();
  await expect(region.getByRole("heading",{name:"Один совет",exact:true})).toHaveCount(0);
  await expect(region.getByRole("heading",{name:"На что обратить внимание",exact:true})).toHaveCount(0);
  await expect(region).toContainText("Питание получилось разнообразным.");
 }finally{await context.close()}
});

test("Подходы и общие повторы синхронизируются между ПК и телефоном",async({browser})=>{
  const drive=fake(), initial=book(), name="Отжимания";
  initial.names=[name]; initial.plannedReps={[name]:"20"};
  Object.assign(initial.days[day],{names:[name],reps:{[name]:"20"},completed:[name]});
  const pc=await setup(browser,drive,"exercise-sets",initial);
  const phone=await setup(browser,drive,"exercise-sets",null,true);
  try {
    await connect(pc.page,true,true); await sync(pc.page); await close(pc.page);
    const toggle=p=>btn(p,"Подходы — "+name);
    const input=p=>p.getByRole("spinbutton",{name:name+", повторы подхода",exact:true});
    await toggle(pc.page).click(); await expect(pc.page.locator(".approach-panel").getByRole("checkbox")).not.toBeChecked(); await pc.page.locator(".approach-panel").getByRole("checkbox").check(); await input(pc.page).fill("20");await input(pc.page).press("Enter");
    await expect(pc.page.getByLabel(name,{exact:true})).toHaveValue("40");
    await sync(pc.page);await close(pc.page);
    await connect(phone.page,true,false);await sync(phone.page);await close(phone.page);
    await expect(phone.page.getByLabel(name,{exact:true})).toHaveValue("40");
    await expect(toggle(phone.page)).toHaveText("2 подх.");
    await toggle(phone.page).click();await input(phone.page).fill("12");await input(phone.page).press("Enter");
    await sync(phone.page);await close(phone.page);
    await sync(pc.page);await close(pc.page);
    await expect(pc.page.getByLabel(name,{exact:true})).toHaveValue("52");
    const pcBook=(await snapshot(pc.page)).book;
    expect(pcBook.days[day].exerciseSets[name]).toEqual([20,20,12]);
    expect(pcBook.days[day].reps[name]).toBe("52");
  } finally {await pc.context.close();await phone.context.close();}
});
