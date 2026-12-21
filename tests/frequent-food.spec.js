const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const today = "2026-12-21";
const v = [110, 4, 1, 22];
const ingredients = [{ name: "Гречка", g: 200, v }];
const specs = [["Старый салат", 12, {hidden:true}], ["Мой банан", 7],
  ["Моя картошка", 6, {recipe:{cookedWeight:200,weightMode:"auto",ingredients}}],
  ["Моё яйцо", 5], ["Мой кофе", 4], ["Мой творог", 3], ["Мой йогурт", 2]];
const cards = specs.map(([name,,opts], i) => ({ id:"card-"+i,name,v,unit:"grams",...opts }));
const day = (food) => ({food,note:"",weight:"",steps:"",names:[],reps:{}});
const food = cards.flatMap((p,i)=>Array.from({length:specs[i][1]},(_,j)=>({
 id:p.id+"-"+j,productId:p.id,name:i===1?"Старое имя банана":p.name,g:100,v,meal:j%2?"lunch":"dinner",
})));
const book = {start:"2026-12-20",initial:"130",target:"100",kcal:"2000",goal:"",names:[],products:cards,days:{"2026-12-20":day(food)}};
const button = (page,name)=>page.getByRole("button",{name,exact:true});
const options = (page)=>page.locator("#food-list [role=option] > span");
async function open(page,seed){
 await page.clock.setFixedTime(new Date(today+"T10:00:00+03:00"));
 await page.addInitScript(value=>localStorage.setItem("quiet-day-v1",JSON.stringify(value)),seed);
 await page.goto(diary);
 await button(page,"Добавить").click();
 return page.getByRole("combobox",{name:"Продукты"});
}
test("Частые карточки сразу в поиске, скрытые исключены, группа не влияет", async({page})=>{
 const input=await open(page,book);
 const ranked=["Мой банан","Моя картошка","Моё яйцо","Мой кофе","Мой творог"];
 await expect(page.locator("footer")).toContainText(require("../package.json").version);
 await expect(input).toBeFocused();
 await expect(options(page)).toHaveText(ranked);
 await expect(page.getByRole("option",{name:"Моя картошка"})).toContainText("Блюдо");
 await button(page,"Завтрак").click();
 await expect(options(page)).toHaveText(ranked);
 await input.fill("Мой йог");
 await expect(options(page)).toHaveText(["Мой йогурт"]);
 await input.fill("");
 await expect(options(page)).toHaveText(ranked);
 await input.press("ArrowDown");
 await input.press("Enter");
 await expect(input).toHaveValue("Моя картошка");
 await expect(options(page)).toHaveCount(0);
 await page.getByLabel("Вес порции Моя картошка").fill("140");
 await page.locator("form .submit").click();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem("quiet-day-v1")).days["2026-12-21"].food);
 expect(saved).toMatchObject([{productId:"card-2",meal:"breakfast",g:140}]);
});
test("Пустая история не показывает пустой блок подсказок", async({page})=>{
 const input=await open(page,{...book,days:{}});
 await expect(input).toBeFocused();
 await expect(page.locator("#food-list")).toBeHidden();
 await expect(button(page,"Новое блюдо")).toBeVisible();
});
