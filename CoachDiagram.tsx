import React from "react";
import calfRiseArt from "./coach-art/calf-rise.webp";
import seatedChestArt from "./coach-art/seated-chest.webp";
// Approved original illustrations. Embedded into Diary.html by the build.
const illustrations:Record<string,{src:string;alt:string}> = {
  "calf-rise":{src:calfRiseArt,alt:"Подъём на носки: сначала обе стопы на полу, затем обе пятки приподняты, руки на спинке устойчивого стула."},
  "seated-chest":{src:seatedChestArt,alt:"Мягкое раскрытие грудной клетки: сидя прямо, плавно раскрыть руки в стороны, стопы остаются на полу."}
};
// Original schematic position cues rather than an anatomical demonstration.
type Pose={head:[number,number];body:string;arms:string;legs:string;support?:string;gear?:string};
const P=(head:Pose["head"],body:string,arms:string,legs:string,support?:string,gear?:string):Pose=>({head,body,arms,legs,support,gear});
const chair="M23 60 H57 V82 M28 60 V82 M23 60 V39";
const ground="M13 84 H89";
const diagrams:Record<string,[Pose,Pose]>={
 "chair-rise":[P([48,31],"M46 41 L42 58","M45 43 L59 54 L67 51","M42 58 L59 60 L64 82 L74 82",chair),P([49,22],"M49 32 L49 53","M49 36 L56 50 L60 55","M49 53 L46 69 L46 82 H57",chair)],
 "wall-pushup":[P([44,31],"M39 38 L29 58","M40 40 L61 39 L77 39","M29 58 L19 75 L18 82 H28","M79 15 V84"),P([60,27],"M55 35 L35 55","M55 38 L66 50 L77 39","M35 55 L19 75 L18 82 H28","M79 15 V84")],
 "calf-rise":[P([45,21],"M45 31 L45 53","M45 35 L57 46 L72 46","M45 53 L43 70 L43 82 H58","M73 40 V84"),P([45,16],"M45 26 L45 48","M45 32 L57 46 L72 46","M45 48 L43 65 L44 76 L57 83","M73 40 V84")],
 "seated-chest":[P([47,27],"M47 37 L46 58","M47 40 L56 51 L66 61 M47 40 L36 51 L30 61","M46 58 L63 62 L63 82 H74",chair),P([47,27],"M47 37 L46 58","M47 40 L67 47 L78 36 M47 40 L27 47 L16 36","M46 58 L63 62 L63 82 H74",chair)],
 "seated-march":[P([45,27],"M45 37 L45 57","M45 41 L55 51 L53 60","M45 58 L62 61 L62 82 H73",chair),P([45,27],"M45 37 L45 57","M45 41 L55 51 L53 60","M45 58 L68 48 L74 66 H83 M45 58 L62 61 L62 82 H73",chair)],
 "light-curl":[P([48,19],"M48 29 L48 51","M48 34 L49 48 L50 65","M48 51 L38 69 L37 82 H47 M48 51 L57 69 L57 82 H67",undefined,"M44 65 H56"),P([48,19],"M48 29 L48 51","M48 34 L49 48 L62 36","M48 51 L38 69 L37 82 H47 M48 51 L57 69 L57 82 H67",undefined,"M56 35 H68")],
 "band-row":[P([35,27],"M35 37 L35 58","M35 41 L49 46 L64 46","M35 58 L58 69 L72 82 H80",chair,"M64 46 H88 M88 39 V55"),P([35,27],"M35 37 L35 58","M35 41 L25 49 L46 46","M35 58 L58 69 L72 82 H80",chair,"M46 46 H88 M88 39 V55")],
};
function Figure({pose,x}:{pose:Pose;x:number}){
 return <g transform={"translate("+x+" 0)"}>
  <path d={ground} className="coach-diagram-support"/>{pose.support&&<path d={pose.support} className="coach-diagram-support"/>}
  {pose.gear&&<path d={pose.gear} className="coach-diagram-gear"/>}
  <circle cx={pose.head[0]} cy={pose.head[1]} r="8" className="coach-diagram-person"/>
  <path d={pose.body+" "+pose.arms+" "+pose.legs} className="coach-diagram-person"/>
 </g>;
}
export function CoachDiagram({id}:{id:string}){
 const art=illustrations[id];
 if(art)return <figure className="coach-diagram coach-illustration">
  <img src={art.src} alt={art.alt} decoding="async" loading="lazy" width={1536} height={1024}/>
  <figcaption>Слева — исходное положение, справа — движение.</figcaption>
 </figure>;
 const poses=diagrams[id];if(!poses)return null;
 return <figure className="coach-diagram">
  <svg viewBox="0 0 220 104" role="img" aria-label="Упрощённая схема: исходное положение и движение" preserveAspectRatio="xMidYMid meet">
   <Figure pose={poses[0]} x={0}/><path d="M99 48 H120 M114 42 L120 48 L114 54" className="coach-diagram-gear"/>
   <Figure pose={poses[1]} x={121}/>
   <text x="49" y="100" textAnchor="middle">Исходное</text><text x="170" y="100" textAnchor="middle">Движение</text>
  </svg>
  <figcaption>Схема движения, не точная демонстрация техники.</figcaption>
 </figure>;
}
