const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const today = "2026-12-21";
const card = {id:"mozzarella",name:"Моя моцарелла",v:[215,18,16,2],unit:"grams"};
const dish = {
  id:"salad",name:"Мой салат",v:[110,8,7,5],unit:"grams",
  recipe:{cookedWeight:300,weightMode:"auto",ingredients:[{name:card.name,g:150,v:card.v}]},
};
const portion = (p) => ({id:"portion-"+p.id,productId:p.id,name:p.name,g:150,v:p.v,meal:"breakfast"});
const book = {start:today,initial:"130",target:"100",kcal:"2000",goal:"",names:[],products:[card,dish],
  days:{[today]:{food:[portion(card),portion(dish)],note:"",weight:"130",steps:"",names:[],reps:{}}}};
const button = (page, name) => page.getByRole("button", {name,exact:true});
const food = (page) => page.getByRole("combobox",{name:"Продукты"});
const data = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const closeFood = (page) => page.locator("form h2 button").click();
async function openFood(page, query) {
  await button(page,"Добавить").click();
  await food(page).fill(query);
}
async function archiveCard(page,p) {
  await openFood(page,p.name);
  await button(page,"Настроить продукт " + p.name).click();
  await button(page,"Убрать из поиска").click();
}
test.beforeEach(async({page})=>{
  await page.clock.setFixedTime(new Date(today+"T10:00:00+03:00"));
  await page.addInitScript(b=>{
    if (!localStorage.getItem("quiet-day-v1")) localStorage.setItem("quiet-day-v1",JSON.stringify(b));
  },book);
  await page.goto(diary);
  await expect(page.locator("footer")).toContainText("v"+require("../package.json").version);
});
test("Скрытие продукта убирает его из нового выбора, не меняет порции и состав рецепта", async ({page})=>{
  await archiveCard(page,card);
  await expect(food(page)).toHaveValue("");
  await expect(page.locator("form .food-portion")).toHaveCount(0);
  await expect(page.locator("form .submit")).toBeDisabled();
  await expect(button(page,"Новое блюдо")).toBeVisible();
  expect((await data(page)).products).toEqual([{...card,hidden:true},dish]);
  expect((await data(page)).days).toEqual(book.days);
  await closeFood(page);
  await openFood(page,"Моя");
  await expect(page.getByRole("option",{name:card.name})).toHaveCount(0);
  await food(page).fill(card.name);
  await expect(page.getByText("Карточка скрыта.",{exact:false})).toBeVisible();
  await expect(page.locator("form .submit")).toBeDisabled();
  await closeFood(page);
  await openFood(page,dish.name);
  await button(page,"Настроить продукт " + dish.name).click();
  await expect(page.getByLabel("Ингредиент 1",{exact:true})).toHaveValue(card.name);
  await expect(page.getByLabel("Вес ингредиента 1, г")).toHaveValue("150");
  await button(page,"Ингредиент").click();
  await page.getByLabel("Ингредиент 2",{exact:true}).fill(card.name);
  await expect(page.getByText("Карточка скрыта.",{exact:false})).toBeVisible();
});
test("Блюдо возвращается через верхние настройки и снова находится после перезагрузки",async({page})=>{
  await archiveCard(page,dish);
  await page.reload();
  await openFood(page,"Мой");
  await expect(page.getByRole("option",{name:dish.name})).toHaveCount(0);
  await closeFood(page);
  await button(page,"Настройки").click();
  await button(page,"Скрытые карточки").click();
  await expect(page.getByRole("dialog",{name:"Скрытые карточки"})).toContainText(dish.name);
  await button(page,"Вернуть в поиск: "+dish.name).click();
  await expect(page.getByRole("status").filter({hasText:"Карточка снова видна в поиске"})).toBeVisible();
  await expect(page.getByText("Пока нет скрытых карточек.")).toBeVisible();
  expect((await data(page)).products).toEqual(book.products);
  expect((await data(page)).days).toEqual(book.days);
  await button(page,"Назад в настройки").click();
  await closeFood(page);
  await openFood(page,"Мой");
  await expect(page.getByRole("option",{name:dish.name})).toBeVisible();
});
test("Скрытую карточку можно отредактировать через уже записанную порцию; базовую скрыть нельзя",async({page})=>{
  await archiveCard(page,card);
  await closeFood(page);
  await page.locator(".food-entry").filter({hasText:card.name}).click();
  await button(page,"Редактировать продукт").click();
  await page.getByLabel("Название",{exact:true}).fill("Моцарелла домашняя");
  await button(page,"Сохранить продукт").click();
  const saved = await data(page);
  expect(saved.products[0]).toMatchObject({name:"Моцарелла домашняя",hidden:true,id:card.id});
  expect(saved.days[today].food[0]).toEqual({...portion(card),name:"Моцарелла домашняя"});
  await button(page,"Закрыть без сохранения").click();
  await openFood(page,"Банан");
  await button(page,"Настроить продукт Банан").click();
  await expect(button(page,"Убрать из поиска")).toHaveCount(0);
});

test("После скрытия удаляется только эта карточка, остальные порции сохраняют свой вес и порядок", async ({page})=>{
  await openFood(page, "120 г Банан, " + card.name + ", 60 г Рис");
  await page.getByLabel("Вес порции Банан").fill("133");
  await page.getByLabel("Вес порции Рис").fill("80");
  await button(page,"Настроить продукт " + card.name).click();
  await button(page,"Убрать из поиска").click();
  await expect(food(page)).toHaveValue("120 г Банан, 60 г Рис");
  await expect(page.locator("form .portion-title")).toHaveText(["Банан","Рис"]);
  await expect(page.getByLabel("Вес порции Банан")).toHaveValue("133");
  await expect(page.getByLabel("Вес порции Рис")).toHaveValue("80");
  await food(page).press("End");
  await food(page).pressSequentially(", 40 г сыр");
  await expect(page.getByLabel("Вес порции Банан")).toHaveValue("133");
  await expect(page.getByLabel("Вес порции Рис")).toHaveValue("80");
  await page.locator("form .submit").click();
  const saved = await data(page);
  expect(saved.days[today].food.slice(0,2)).toEqual(book.days[today].food);
  expect(saved.days[today].food.slice(2).map(({name,g})=>[name,g])).toEqual([
    ["Банан",133],["Рис",80],["Сыр",40],
  ]);
});
