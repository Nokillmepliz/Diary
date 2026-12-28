import type { Book, Day } from "./backup";
import {coachById} from "./coachLibrary";

const key=(name:string)=>name.trim().toLocaleLowerCase("ru").replace(/ё/g,"е");
const includes=(names:string[],name:string)=>names.some(x=>key(x)===key(name));
export function coachAlreadyPlanned(book:Book,id:string,date:string){
  const item=coachById(id);
  return !!item&&includes(book.days[date]?.names??book.names,item.title);
}
/** The suggestion is accepted by an explicit click. Never edits the reviewed
 * date or creates a completed exercise or fabricated reps. The next open day
 * is today for yesterday or a previously closed day (no backdating). */
export function addCoachToPlan(book:Book,id:string,reviewDate:string,today:string):Book{
  const item=coachById(id);
  if(!item||reviewDate>=today||!book.days[reviewDate]?.activitySummary?.exerciseSuggestions?.includes(id))
    throw new Error("Это упражнение больше не входит в итог прошедшего дня.");
  const day:Day=book.days[today]??{food:[],note:"",steps:"",weight:"",names:[...book.names],reps:{...book.plannedReps},completed:[]};
  if(includes(day.names,item.title))return book;
  return {...book,names:includes(book.names,item.title)?book.names:[...book.names,item.title],
    days:{...book.days,[today]:{...day,names:[...day.names,item.title]}}};
}
