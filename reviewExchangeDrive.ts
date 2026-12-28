import {reviewExchangeKind,reviewExchangeMaxBytes,type ReviewRequest,type ReviewProbe} from "./reviewExchangeModel";
const base="https://www.googleapis.com/drive/v3";
const upload="https://www.googleapis.com/upload/drive/v3/files";
export const reviewScope="https://www.googleapis.com/auth/drive.file";
const folderMime="application/vnd.google-apps.folder";
const fields="id,name,mimeType,parents,ownedByMe,shared,trashed,size,permissions(id,type,role),owners(permissionId),appProperties";
type Permission={id:string;type:string;role:string};
type Meta={id:string;name?:string;mimeType?:string;parents?:string[];ownedByMe?:boolean;shared?:boolean;trashed?:boolean;size?:string;permissions?:Permission[];owners?:{permissionId?:string}[];appProperties?:Record<string,string>};
export type ReviewFiles={folder:string;request:string;response:string};
export type ReviewTransport=<T>(url:string,init?:RequestInit)=>Promise<T>;
const validFileId=(v:unknown):v is string=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,200}$/.test(v);
const kind=(role:string)=>reviewExchangeKind+"-"+role;
export function isPrivateReviewMeta(meta:Meta,account:string,role:string,parent?:string){
  return validFileId(meta.id)&&meta.ownedByMe===true&&meta.shared===false&&meta.trashed===false&&
    meta.owners?.length===1&&meta.owners[0].permissionId===account&&
    meta.permissions?.length===1&&meta.permissions[0].id===account&&meta.permissions[0].role==="owner"&&meta.permissions[0].type==="user"&&
    meta.appProperties?.kind===kind(role)&&meta.mimeType===(role==="folder"?folderMime:"application/json")&&
    (!parent||meta.parents?.length===1&&meta.parents[0]===parent);
}
export class ReviewExchangeDrive{
  constructor(private request:ReviewTransport,private account:string){}
  private async meta(id:string,role:string,parent?:string){
    if(!validFileId(id))throw new Error("Неверный файл обмена итогами.");
    const q=new URLSearchParams({fields});
    const result=await this.request<Meta>(base+"/files/"+encodeURIComponent(id)+"?"+q);
    if(!isPrivateReviewMeta(result,this.account,role,parent))throw new Error("Обмен остановлен: файл не является закрытым файлом этого владельца.");
    return result;
  }
  private async find(role:string,parent?:string){
    if(parent&&!validFileId(parent))throw new Error("Неверная папка обмена.");
    const filter="trashed = false and appProperties has { key='kind' and value='"+kind(role)+"' }"+(parent?" and '"+parent+"' in parents":"");
    const q=new URLSearchParams({spaces:"drive",q:filter,pageSize:"10",fields:"nextPageToken,files(id)"});
    const result=await this.request<{files:{id:string}[];nextPageToken?:string}>(base+"/files?"+q);
    if(result.nextPageToken||result.files.length>1)throw new Error("Найдено несколько папок или файлов обмена. Нужна проверка владельцем.");
    if(result.files[0])return (await this.meta(result.files[0].id,role,parent)).id;
    return undefined;
  }
  private async createFolder(){
    const body=JSON.stringify({name:"Тихий день — обмен итогами",mimeType:folderMime,appProperties:{kind:kind("folder")}});
    const result=await this.request<{id:string}>(base+"/files?fields=id",{method:"POST",headers:{"Content-Type":"application/json"},body});
    return (await this.meta(result.id,"folder")).id;
  }
  private async createFile(folder:string,role:"request"|"response"){
    await this.meta(folder,"folder");
    const boundary="quietday_review_"+crypto.randomUUID();
    const meta={name:"quiet-day-review-"+role+".json",parents:[folder],mimeType:"application/json",appProperties:{kind:kind(role)}};
    // Only an empty file is ever created before privacy and ownership are confirmed.
    const empty={schema:1,kind:"quiet-day-review-"+role,account:this.account,items:[]};
    const body=["--"+boundary,"Content-Type: application/json; charset=UTF-8","",JSON.stringify(meta),"--"+boundary,"Content-Type: application/json; charset=UTF-8","",JSON.stringify(empty),"--"+boundary+"--",""].join("\r\n");
    const r=await this.request<{id:string}>(upload+"?uploadType=multipart&fields=id",{method:"POST",headers:{"Content-Type":"multipart/related; boundary="+boundary},body});
    return (await this.meta(r.id,role,folder)).id;
  }
  async ensureFiles():Promise<ReviewFiles>{
    const folder=await this.find("folder")??await this.createFolder();
    const request=await this.find("request",folder)??await this.createFile(folder,"request");
    const response=await this.find("response",folder)??await this.createFile(folder,"response");
    return {folder,request,response};
  }
  async read(files:ReviewFiles,role:"request"|"response"):Promise<unknown>{
    await this.meta(files.folder,"folder");const id=files[role];
    const m=await this.meta(id,role,files.folder);
    if(typeof m.size!=="string"||!/^\d+$/.test(m.size)||Number(m.size)>reviewExchangeMaxBytes)throw new Error("Слишком большой или неизвестный размер файла обмена.");
    return this.request(base+"/files/"+encodeURIComponent(id)+"?alt=media");
  }
  async writeRequest(files:ReviewFiles,value:ReviewRequest|ReviewProbe,stillAllowed=()=>true){
    if(value.account!==this.account||!["quiet-day-review-request","quiet-day-review-probe"].includes(value.kind)||value.schema!==1)throw new Error("Запрос от другой учётной записи.");
    const body=JSON.stringify(value);
    if(new TextEncoder().encode(body).length>reviewExchangeMaxBytes)throw new Error("Слишком большой запрос итогов.");
    await this.meta(files.folder,"folder");await this.meta(files.request,"request",files.folder);
    const before=await this.read(files,"request");
    if(JSON.stringify(before)===body)return false;
    if(!stillAllowed())throw new Error("Обмен остановлен до отправки.");
    const r=await this.request<{id:string}>(upload+"/"+encodeURIComponent(files.request)+"?uploadType=media&fields=id",{method:"PATCH",headers:{"Content-Type":"application/json; charset=UTF-8"},body});
    if(r.id!==files.request)throw new Error("Диск не подтвердил файл запроса.");
    return true;
  }
}
