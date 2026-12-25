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
    if (!["Diary.html","sw.js","index.html"].includes(file)) { res.writeHead(404).end(); return; }
    const p=path.resolve(__dirname,"..",file);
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
  let n=0, drop=false, hide=0, expire=false;
  const sent=[];
  return {
    sent, lostReply() { drop=true; }, hideNextList() { hide++; }, expire(){ expire=true; },
    async route(context, identity) {
      await context.route("https://accounts.google.com/gsi/client",route=>route.fulfill({
        contentType:"application/javascript",body:`window.google={accounts:{oauth2:{initTokenClient(c){return {
          requestAccessToken(){c.callback({access_token:window.testDriveIdentity,expires_in:3600,scope:c.scope})}
        }}}}}`
      }));
      await context.addInitScript(identity=>{window.testDriveIdentity=identity;},identity);
      await context.route("https://www.googleapis.com/**", async route=>{
        const req=route.request(), u=new URL(req.url()), method=req.method();
        const headers={"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type",
          "access-control-allow-methods":"GET,POST,OPTIONS","content-type":"application/json"};
        const send=(status,body)=>route.fulfill({status,headers,body:JSON.stringify(body)});
        if(method==="OPTIONS")return route.fulfill({status:204,headers});
        const who=req.headers().authorization?.replace("Bearer ","");
        if(!who || expire) return send(401,{});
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
async function setup(browser, fake, account, initial, phone=false, auto=false) {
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
  await page.goto(url);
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

test("после перезагрузки виден сохранённый аккаунт, повторный вход только скачивает новое",async({browser})=>{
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
    await pc.page.reload();
    await expect(btn(pc.page,"Статус синхронизации")).toHaveAttribute("data-status","notice");
    await expect(btn(pc.page,"Статус синхронизации")).toHaveAttribute("title","Нужно снова войти в Google");
    await open(pc.page);
    await expect(panel(pc.page).locator(".sync-summary")).toHaveText("Аккаунт Google сохранён");
    await expect(panel(pc.page).getByRole("status")).toHaveText("Нужно снова войти в Google");
    await expect(btn(pc.page,"Подключить Google снова")).toBeEnabled();
    await close(pc.page);
    await connect(pc.page,false);
    await expect(panel(pc.page)).toHaveCount(0);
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
