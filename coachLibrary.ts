const strength="https://www.nhs.uk/live-well/exercise/strength-exercises/";
const sitting="https://www.nhs.uk/live-well/exercise/sitting-exercises/";
type CoachExercise={id:string;title:string;equipment:string;steps:readonly string[];source:string;publisher:string;video?:{id:string;publisher:string}};
export const coachLibrary:readonly CoachExercise[]=[
 {id:"chair-rise",title:"Вставание со стула",equipment:"Без спортивного инвентаря · устойчивый стул",steps:["Поставьте стопы на пол, немного наклонитесь вперёд.","Спокойно встаньте и выпрямитесь, затем плавно сядьте.","Не задерживайте дыхание."],source:strength,publisher:"NHS",video:{id:"Dg20pIkkzh8",publisher:"University Hospitals Plymouth NHS"}},
 {id:"wall-pushup",title:"Отжимания от стены",equipment:"Без спортивного инвентаря · стена",steps:["Упритесь ладонями в стену примерно на уровне плеч.","Согните руки, удерживая тело ровно, затем плавно оттолкнитесь.","Подберите комфортную дистанцию."],source:strength,publisher:"NHS",video:{id:"eQJ-8nD5UvE",publisher:"The Rotherham NHS Foundation Trust"}},
 {id:"calf-rise",title:"Подъём на носки",equipment:"Без спортивного инвентаря · устойчивая опора",steps:["Встаньте возле устойчивой опоры и держитесь за неё.","Плавно поднимите пятки, затем опустите их.","Сохраняйте равновесие, не торопитесь."],source:strength,publisher:"NHS"},
 {id:"seated-chest",title:"Мягкое раскрытие грудной клетки",equipment:"Без спортивного инвентаря · устойчивый стул",steps:["Сядьте прямо, стопы на полу.","Мягко отведите плечи назад и раскройте грудную клетку.","Вернитесь в удобное положение."],source:sitting,publisher:"NHS"},
 {id:"seated-march",title:"Подъём коленей сидя",equipment:"Без спортивного инвентаря · устойчивый стул",steps:["Сядьте прямо и держитесь за края сиденья.","Поочерёдно поднимайте согнутую ногу в комфортном диапазоне.","Плавно возвращайте стопу на пол."],source:sitting,publisher:"NHS"},
 {id:"light-curl",title:"Сгибание рук с лёгким весом",equipment:"С инвентарём · лёгкие гантели или бутылки воды",steps:["Сядьте или встаньте устойчиво, руки по бокам.","Плавно сгибайте локти, не раскачивая корпус.","Медленно опустите вес, дышите свободно."],source:strength,publisher:"NHS"},
 {id:"band-row",title:"Тяга эластичной ленты сидя",equipment:"С инвентарём · лента и надёжная опора",steps:["Надёжно закрепите ленту на уровне корпуса, сядьте устойчиво.","Мягко потяните локти назад, не поднимая плечи.","Медленно верните руки, не отпуская натяжение резко."],source:"https://www.acefitness.org/resources/everyone/blog/5607/10-minute-back-workout/",publisher:"American Council on Exercise"},
];
export function coachById(id:string){return coachLibrary.find(item=>item.id===id)}
export function isCoachSuggestionIds(value:unknown):value is string[]{
 return Array.isArray(value)&&value.length>=1&&value.length<=3&&new Set(value).size===value.length&&value.every(id=>typeof id==="string"&&!!coachById(id));
}
