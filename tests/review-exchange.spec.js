const {test,expect}=require("@playwright/test");
const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const account="review-owner-test",client="quiet-day-mock-client.apps.googleusercontent.com",date="2026-12-19",nextDate="2026-12-20",thirdDate="2026-12-21";
const fixture={start:date,initial:"110",target:"90",kcal:"2000",goal:"7000",names:["тест"],plannedReps:{},summarySettings:{enabled:true,tone:"plain"},activitySummarySettings:{enabled:true},days:{[date]:{food:[{id:"fixture",name:"Тестовый продукт",g:100,v:[100,10,5,20],meal:"lunch"}],note:"НЕ ПЕРЕДАВАТЬ ЗАМЕТКУ",weight:"110",steps:"4000",names:["тест"],reps:{тест:"10"},completed:["тест"]}}};
fixture.days[nextDate]=structuredClone(fixture.days[date]);fixture.days[nextDate].note="Второй день — тоже не передавать";
fixture.days[thirdDate]=structuredClone(fixture.days[date]);fixture.days[thirdDate].note="Третий день";
test("защищённый обмен: отдельное согласие, закрытые файлы, только итоги",async({browser})=>{
 test.setTimeout(65_000);
 const root=path.resolve(__dirname,".."),server=http.createServer((req,res)=>{const file=new URL(req.url,"http://127.0.0.1").pathname.split("/").at(-1)||"Diary.html";if(!["Diary.html","sw.js"].includes(file)){res.writeHead(404).end();return}res.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":"text/html; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(fs.readFileSync(path.join(root,file)))});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const context=await browser.newContext({serviceWorkers:"block"}),journal=new Map(),normal=new Map(),scopes=[];let serial=0,reviewRequest=null,responseId="",responseContent=null,requestWrites=0;
 const cors={"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type","access-control-allow-methods":"GET,POST,PATCH,OPTIONS","content-type":"application/json"};
 await context.route("**/*",route=>route.request().url().startsWith("http://127.0.0.1:")?route.continue():route.abort());
 await context.route("https://accounts.google.com/gsi/client",route=>route.fulfill({contentType:"application/javascript",body:'window.google={accounts:{oauth2:{initTokenClient(c){return {requestAccessToken(){window.testScopes.push(c.scope);c.callback({access_token:"fixture-bearer",expires_in:3600,scope:c.scope})}}}}}}'}));
 await context.route("https://www.googleapis.com/**",async route=>{
  const req=route.request(),u=new URL(req.url()),method=req.method(),file=u.pathname.split("/").at(-1);
  const send=(status,body)=>route.fulfill({status,headers:cors,body:JSON.stringify(body)});
  if(method==="OPTIONS")return route.fulfill({status:204,headers:cors});
  if(u.pathname.endsWith("/about"))return send(200,{user:{permissionId:account,emailAddress:"fixture@example.invalid"}});
  if(u.pathname.endsWith("/generateIds"))return send(200,{ids:["j"+(++serial)]});
  if(method==="POST"&&u.pathname.endsWith("/files")&&!u.searchParams.get("uploadType")){
   const m=JSON.parse(req.postData()),id="F"+(++serial);normal.set(id,{meta:m,data:null});return send(200,{id});
  }
  if(method==="POST"){
   const [meta,data]=req.postData().split("\r\n").filter(x=>x.startsWith("{")).map(JSON.parse);
   if(meta.parents?.includes("appDataFolder")){journal.set(meta.id,data);return send(200,{id:meta.id})}
   const id="F"+(++serial);normal.set(id,{meta,data});if(meta.appProperties.kind.endsWith("-response")){responseId=id;responseContent=data}return send(200,{id});
  }
  if(method==="PATCH"){
   if(!normal.has(file))return send(404,{});
   const data=JSON.parse(req.postData());normal.get(file).data=data;reviewRequest=data;requestWrites++;return send(200,{id:file});
  }
  if(u.pathname.endsWith("/files")){
   if(u.searchParams.get("spaces")==="appDataFolder")return send(200,{files:[...journal.keys()].map(id=>({id}))});
   const query=u.searchParams.get("q")||"",matched=[...normal.entries()].filter(([id,x])=>query.includes(x.meta.appProperties.kind)&&(!x.meta.parents?.length||query.includes("'"+x.meta.parents[0]+"' in parents"))).map(([id])=>({id}));
   return send(200,{files:matched});
  }
  if(u.searchParams.get("alt")==="media")return journal.has(file)?send(200,journal.get(file)):normal.has(file)?send(200,file===responseId?responseContent:normal.get(file).data):send(404,{});
  if(normal.has(file)){const {meta,data}=normal.get(file);return send(200,{...meta,id:file,ownedByMe:true,shared:false,trashed:false,owners:[{permissionId:account}],permissions:[{id:account,type:"user",role:"owner"}],size:String(Buffer.byteLength(JSON.stringify(data??{})))})}
  return send(404,{});
 });
 await context.addInitScript(({client,fixture})=>{window.testScopes=[];localStorage.setItem("quiet-day-drive-client",client);if(!localStorage.getItem("quiet-day-v1"))localStorage.setItem("quiet-day-v1",JSON.stringify(fixture));if(!localStorage.getItem("quiet-day-drive-auto"))localStorage.setItem("quiet-day-drive-auto","off");},{client,fixture});
 let page=await context.newPage();const btn=name=>page.getByRole("button",{name,exact:true});
 try{
  await page.clock.setFixedTime(new Date("2026-12-20T23:58:00+03:00"));await page.goto("http://127.0.0.1:"+server.address().port+"/Diary.html");
  await btn("Статус синхронизации").click();await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);await btn("Подключить Google Диск").click();await btn("Загрузить локальный дневник").click();
  if(!await btn("Синхронизировать сейчас").isVisible())await btn("Статус синхронизации").click();await btn("Синхронизировать сейчас").click();
  await expect(page.getByText("Синхронизировано",{exact:true}).first()).toBeVisible();
  expect(await page.evaluate(()=>window.testScopes)).toEqual(["https://www.googleapis.com/auth/drive.appdata"]);expect(normal.size).toBe(0);
  await btn("Подключить обмен итогами").click();await expect(btn("Обменяться итогами сейчас")).toBeEnabled();
  expect((await page.evaluate(()=>window.testScopes)).at(-1)).toContain("https://www.googleapis.com/auth/drive.file");
  await btn("Обменяться итогами сейчас").click();await expect.poll(()=>reviewRequest?.kind).toBe("quiet-day-review-probe");expect(normal.size).toBe(3);expect(requestWrites).toBe(1);expect(Object.keys(reviewRequest).sort()).toEqual(["account","kind","nonce","schema"]);responseContent={schema:1,kind:"quiet-day-review-probe-response",account,nonce:"wrong"};
  await btn("Обменяться итогами сейчас").click();await expect(page.getByText("Проверка канала: отправлен пустой тестовый запрос. Записи пока не передаются.")).toBeVisible();expect(reviewRequest.kind).toBe("quiet-day-review-probe");expect(requestWrites).toBe(1);responseContent={schema:1,kind:"quiet-day-review-probe-response",account,nonce:reviewRequest.nonce};
  await btn("Обменяться итогами сейчас").click();await expect.poll(()=>reviewRequest?.items?.length??0).toBe(2);expect(requestWrites).toBe(2);expect(reviewRequest.prepared.map(x=>x.date)).toEqual([nextDate,nextDate]);
  const serialized=JSON.stringify(reviewRequest);expect(serialized).not.toContain("НЕ ПЕРЕДАВАТЬ");expect(serialized).not.toContain('"id":"fixture"');
  const generatedAt=new Date("2026-12-20T09:00:00Z").toISOString();
  responseContent={schema:1,kind:"quiet-day-review-response",account,items:reviewRequest.items.map(x=>({id:x.id,date:x.date,kind:x.kind,report:x.kind==="nutrition"?{good:"Проверенный итог",observations:"Синтетический тест",advice:"Совет",status:"ready",tone:"plain",generatedAt,sourceSignature:x.signature.source}:{assessment:"Проверенная активность",advice:"Совет",trend:"",windowDays:0,status:"ready",generatedAt,sourceSignature:x.signature.source}}))};
  await page.clock.setFixedTime(new Date("2026-12-21T00:01:00+03:00"));
  await btn("Обменяться итогами сейчас").click();
  const read=()=>page.evaluate(()=>{const a=JSON.parse(localStorage.getItem("quiet-day-drive-active"));return JSON.parse(localStorage.getItem("quiet-day-drive:"+encodeURIComponent(a.client)+":"+encodeURIComponent(a.id))).book});
  await expect.poll(async()=> (await read()).days[date].dailySummary?.good||"").toBe("Проверенный итог");
  const saved=await read();expect(saved.days[date].activitySummary.assessment).toBe("Проверенная активность");expect(saved.days[date].note).toBe(fixture.days[date].note);expect(saved.days[date].food).toEqual(fixture.days[date].food);
  // One exchange action receives the old reports, uploads them to the diary,
  // and publishes both receipts and new requests for the newly closed day.
  await expect.poll(()=>reviewRequest?.receipts?.length??0).toBe(2);
  expect(reviewRequest.items.map(x=>x.date)).toEqual([nextDate,nextDate]);
  expect(reviewRequest.prepared.map(x=>x.date)).toEqual([thirdDate,thirdDate]);
  await expect(page.getByText("Синхронизировано",{exact:true}).first()).toBeVisible();
  expect([...journal.values()].some(batch=>JSON.stringify(batch).includes("Проверенный итог"))).toBe(true);
  responseContent={schema:1,kind:"quiet-day-review-response",account,items:reviewRequest.items.map(x=>({id:x.id,date:x.date,kind:x.kind,report:x.kind==="nutrition"?{good:"Всё по делу, без лишних советов.",observations:"",advice:"Дополнительных рекомендаций нет.",status:"ready",tone:"plain",generatedAt,sourceSignature:x.signature.source}:{assessment:"Второй день",advice:"Совет",trend:"",windowDays:0,status:"ready",generatedAt,sourceSignature:x.signature.source}}))};
  // previously enabled auto-sync, same-tab reload: no click or reauthorization.
  await page.evaluate(()=>localStorage.setItem("quiet-day-drive-auto","on"));
  await page.reload();
  await expect.poll(()=>reviewRequest?.receipts?.length??0).toBe(4);
  expect(reviewRequest.items.length).toBe(0);
  const two=await read();expect(two.days[nextDate].dailySummary.good).toBe("Всё по делу, без лишних советов.");
  expect(two.days[nextDate].activitySummary.assessment).toBe("Второй день");
  expect(two.days[nextDate].note).toBe(fixture.days[nextDate].note);
  expect((await page.evaluate(()=>window.testScopes)).length).toBe(0);
  // Close before midnight. Prepared items were already on Drive, so the
  // background worker can prepare them without an open browser.
  expect(reviewRequest.prepared.map(x=>x.date)).toEqual([thirdDate,thirdDate]);
  const beforeEdit=reviewRequest.prepared.find(x=>x.kind==="activity").id;
  // A real final edit triggers ordinary automatic sync and refreshes tomorrow's
  // snapshot without the user opening the exchange dialog or waiting overnight.
  await page.getByRole("spinbutton",{name:/Шаги/}).fill("4321");
  await expect.poll(()=>reviewRequest.prepared?.find(x=>x.kind==="activity")?.data.steps,{timeout:12000}).toBe(4321);
  expect(reviewRequest.prepared.find(x=>x.kind==="activity").id).not.toBe(beforeEdit);
  const prepared=structuredClone(reviewRequest.prepared);
  await page.close();
  responseContent={schema:1,kind:"quiet-day-review-response",account,items:prepared.map(x=>({id:x.id,date:x.date,kind:x.kind,report:x.kind==="nutrition"?{good:"Третий день",observations:"",advice:"Дополнительных рекомендаций нет.",status:"ready",tone:"plain",generatedAt,sourceSignature:x.signature.source}:{assessment:"Третий день",advice:"Совет",trend:"",windowDays:0,status:"ready",generatedAt,sourceSignature:x.signature.source}}))};
  // A new tab, expired session: just connect Google and the ready response
  // must be consumed without clicking Exchange or generating a new request.
  page=await context.newPage();
  await page.clock.setFixedTime(new Date("2026-12-22T09:00:00+03:00"));
  await page.goto("http://127.0.0.1:"+server.address().port+"/Diary.html");
  await expect(btn("Статус синхронизации")).toHaveAttribute("data-status","notice");
  await btn("Статус синхронизации").click();await page.waitForFunction(()=>!!window.google?.accounts?.oauth2);
  await btn("Подключить Google снова").click();
  await expect.poll(()=>reviewRequest?.receipts?.length??0,{timeout:40000}).toBe(6);
  expect(reviewRequest.items.length).toBe(0);
  const third=await read();expect(third.days[thirdDate].dailySummary.good).toBe("Третий день");
  expect(third.days[thirdDate].activitySummary.assessment).toBe("Третий день");
  expect((await page.evaluate(()=>window.testScopes)).at(-1)).toContain("https://www.googleapis.com/auth/drive.file");
  if(!await btn("Отключить обмен").isVisible())await btn("Статус синхронизации").click();
  await btn("Отключить обмен").click();await expect(btn("Подключить обмен итогами")).toBeVisible();await expect.poll(()=>reviewRequest.items.length).toBe(0);
 }finally{await context.close();await new Promise(r=>{server.close(r);server.closeAllConnections()});}
});
