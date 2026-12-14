import crypto from 'node:crypto';
export function summarizeLedger(data,details=false){
 const counts={queued:0,claimed:0,interrupted:0,done:0,cancelled:0};
 for(const t of data.tasks)if(Object.hasOwn(counts,t.status))counts[t.status]++;
 return {counts,notes:data.notes.length,checkpoints:data.history.length,...(details?{tasks:data.tasks.filter(t=>["queued","claimed","interrupted"].includes(t.status)).slice(0,8).map(t=>({title:t.title,status:t.status,owner:t.owner}))}:{})};
}
export function createLedger({load=()=>null,save=()=>{},clock=Date.now,id=()=>crypto.randomUUID()}={}){
 const copy=v=>JSON.parse(JSON.stringify(v)),empty=()=>({v:1,tasks:[],notes:[],history:[]});
 const validName=s=>typeof s==="string"&&/^[-A-Za-z0-9_ ]{1,24}$/.test(s);
 const validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n&&!/[\u0000-\u001f\u007f]/.test(s);
 const validId=s=>typeof s==="string"&&s.length>0&&s.length<=80;
 const validTask=t=>t&&validId(t.id)&&validName(t.createdBy)&&validText(t.title,160)&&["queued","claimed","interrupted","done","cancelled"].includes(t.status)&&(t.owner===null||validName(t.owner))&&Number.isFinite(t.updatedAt);
 const validNote=n=>n&&validName(n.owner)&&validText(n.key,40)&&validText(n.value,400);
 const validHistory=h=>h&&validName(h.owner)&&validId(h.id)&&["navigation","survival","building","gui"].includes(h.kind)&&["active","interrupted","completed","arrived","stopped","needs_assistance","closed","failed"].includes(h.status)&&validText(h.phase,40)&&Number.isFinite(h.updatedAt)&&Number.isInteger(h.progress)&&h.progress>=0&&h.progress<=4096&&Number.isInteger(h.total)&&h.total>=0&&h.total<=4096;
 let data=load()??empty();
 if(data.v!==1||!Array.isArray(data.tasks)||data.tasks.length>128||!data.tasks.every(validTask)||new Set(data.tasks.map(t=>t.id)).size!==data.tasks.length||!Array.isArray(data.notes)||data.notes.length>192||!data.notes.every(validNote)||!Array.isArray(data.history)||data.history.length>256||!data.history.every(validHistory))throw Error("Invalid ledger data; preserve file for inspection");
 data=copy(data);
 function transaction(fn){const next=copy(data),result=fn(next);if(result?.error)return result;try{save(next)}catch{return {error:"Ledger write failed; no change committed"}}data=next;return copy(result)}
 function interrupt(reason){return transaction(d=>{let changed=0;for(const t of d.tasks)if(t.status==="claimed"){t.status="interrupted";t.updatedAt=clock();changed++}for(const h of d.history)if(h.status==="active"){h.status="interrupted";h.phase=reason;h.updatedAt=clock();changed++}return {changed}})}
 if(data.tasks.some(t=>t.status==="claimed")||data.history.some(h=>h.status==="active")){const r=interrupt("restart");if(r.error)throw Error(r.error)}
 return {
 add(owner,title){if(!validName(owner)||!validText(title,160))return {error:"Invalid task title"};return transaction(d=>{if(d.tasks.length>=128)return {error:"Task queue full; purge finished tasks"};const t={id:id(),createdBy:owner,title:title.trim(),owner:null,status:"queued",updatedAt:clock()};d.tasks.push(t);return t})},
 list(){return copy(data.tasks)},
 summary(details=false){return summarizeLedger(data,details)},
 claim(owner,taskId,ready){if(!ready||!validName(owner))return {error:"Fresh authorized gameplay required to claim"};return transaction(d=>{const t=d.tasks.find(t=>t.id===taskId);if(!t||!["queued","interrupted"].includes(t.status))return {error:"Task unavailable"};if(d.tasks.some(t=>t.status==="claimed"&&t.owner===owner))return {error:"Finish or release your current task"};t.owner=owner;t.status="claimed";t.updatedAt=clock();return t})},
 update(owner,taskId,status){if(!["done","queued","cancelled"].includes(status))return {error:"Invalid task status"};return transaction(d=>{const t=d.tasks.find(t=>t.id===taskId);if(!t||!(t.status==="claimed"&&t.owner===owner||["queued","interrupted"].includes(t.status)&&t.createdBy===owner&&status==="cancelled"))return {error:"Not your task or task not active"};t.status=status;if(status==="queued")t.owner=null;t.updatedAt=clock();return t})},
 purge(owner){return transaction(d=>{const n=d.tasks.length;d.tasks=d.tasks.filter(t=>!["done","cancelled"].includes(t.status)||t.createdBy!==owner);return {removed:n-d.tasks.length}})},
 note(owner,key,value){if(!validName(owner)||!validText(key,40)||!validText(value,400))return {error:"Invalid memory entry"};return transaction(d=>{const n=d.notes.find(n=>n.owner===owner&&n.key===key);if(n){n.value=value;return n}if(d.notes.length>=192||d.notes.filter(n=>n.owner===owner).length>=32)return {error:"Memory full"};const item={owner,key,value};d.notes.push(item);return item})},
 notes(owner){return copy(data.notes.filter(n=>n.owner===owner))},
 deleteNote(owner,key){return transaction(d=>{const n=d.notes.length;d.notes=d.notes.filter(x=>x.owner!==owner||x.key!==key);return {removed:n!==d.notes.length}})},
 record(owner,kind,active,last){
  const item=active??last;if(!item||!validName(owner)||!validId(item.id)||!["navigation","survival","building","gui"].includes(kind))return {ignored:true};
  const status=active?"active":(["completed","arrived","stopped","needs_assistance","closed","failed"].includes(last?.status)?last.status:"failed");
  const phase=String(item.phase??status).slice(0,40),progress=Math.max(0,Math.min(4096,Math.trunc(item.verified??item.attempts??item.pulses??0))),total=Math.max(0,Math.min(4096,Math.trunc(item.total??0)));
  const old=data.history.find(h=>h.id===item.id&&h.kind===kind&&h.owner===owner);
  if(old&&old.status===status&&old.phase===phase&&old.progress===progress&&old.total===total)return {unchanged:true};
  return transaction(d=>{let h=d.history.find(h=>h.id===item.id&&h.kind===kind&&h.owner===owner);if(!h){if(d.history.length>=256)d.history.shift();h={id:item.id,owner,kind};d.history.push(h)}Object.assign(h,{status,phase,progress,total,updatedAt:clock()});return h});
 },
 history(owner){return copy(data.history.filter(h=>h.owner===owner).slice(-50))},
 interrupt
 };
}
