import crypto from 'node:crypto';
export function createGui(clock=Date.now,id=()=>crypto.randomUUID()){
 let session=null,lastPoll=null,mode="blocked",job=null,action=null,ticket=null,last=null;
 const online=()=>lastPoll!==null&&clock()-lastPoll<5000;
 function cancel(message){if(job)last={id:job.id,ok:false,message};job=null;action=null;ticket=null}
 function expire(){if(job&&(!online()||clock()>=job.until||mode==="blocked"||action&&clock()>=action.until))cancel("GUI lease or permission expired")}
 function queue(type,extra={}){action={id:id(),type,...extra,until:clock()+5000,sent:false};ticket=null;return {id:action.id,status:"queued"}}
 return {
 status(){expire();return {ready:online()&&mode!=="blocked",active:job?{id:job.id,owner:job.owner,phase:job.phase}:null,pending:action?{id:action.id,type:action.type}:null,last}},
 start(owner,type,idle){expire();if(job||!idle||!online()||mode!=="hud")return {error:"GUI requires idle authorized gameplay"};if(!["inventory","interact"].includes(type))return {error:"Invalid GUI opener"};job={id:id(),owner,phase:"opening",until:clock()+120000};queue(type);return {id:job.id,status:"opening"}},
 noteImage(owner,captureId){expire();if(!job||job.owner!==owner||job.phase!=="menu"||action||mode!=="menu")return false;ticket={id:captureId,expires:clock()+10000};return true},
 tap(owner,captureId,x,y){expire();if(!job||job.owner!==owner||job.phase!=="menu"||action||mode!=="menu")return {error:"GUI is not ready or not yours"};if(!ticket||ticket.id!==captureId||clock()>=ticket.expires)return {error:"Fresh GUI screenshot required"};if(![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<1))return {error:"Invalid coordinates"};return queue("tap",{captureId,x,y})},
 close(owner){expire();if(!job||job.owner!==owner||job.phase!=="menu"||action||mode!=="menu")return {error:"GUI is not ready or not yours"};job.phase="closing";return queue("close")},
 cancel,
 poll(body){expire();if(session!==body.session){cancel("Device session changed");session=body.session}lastPoll=clock();mode=["hud","menu"].includes(body.guiMode)?body.guiMode:"blocked";if(mode==="blocked"){cancel("Local control revoked");return {action:null,lease:null}}
 if(job&&action?.sent&&body.guiAck?.id===action.id){const a=action;action=null;const ok=body.guiAck.ok===true&&((a.type==="close"&&mode==="hud")||(a.type!=="close"&&mode==="menu"));last={id:a.id,ok,message:String(body.guiAck.message??"").slice(0,160)};if(!ok){cancel("GUI input failed or screen changed")}else if(a.type==="close"){job=null;ticket=null}else job.phase="menu"}
 if(job&&job.phase==="menu"&&mode!=="menu")cancel("GUI no longer open");
 let out=null;if(job&&action&&!action.sent){action.sent=true;const {until,sent,...payload}=action;out={...payload,sessionId:job.id}}
 return {action:out,lease:job?{id:job.id,owner:job.owner,remainingMs:Math.max(0,job.until-clock())}:null};
 }
 };
}
export function inventoryChecks(clock=Date.now,id=()=>crypto.randomUUID()){
 const jobs=new Map(),count=(f,item)=>f.inventory.filter(x=>x[1]===item).reduce((n,x)=>n+x[2],0);
 return {
 begin(owner,frame,item,delta){if(!frame||typeof item!=="string"||!/^[a-z0-9_]+:[a-z0-9_./-]{1,96}$/.test(item)||!Number.isInteger(delta)||delta<1||delta>256)return {error:"Fresh inventory and valid item/count required"};const j={id:id(),item,delta,before:count(frame,item),t:frame.t,until:clock()+180000,dimension:frame.dimension};jobs.set(owner,j);return {id:j.id,item,before:j.before,expectedIncrease:delta}},
 verify(owner,frame,id){const j=jobs.get(owner);if(!j||j.id!==id||clock()>=j.until)return {error:"Check expired or not yours"};if(!frame||frame.t<=j.t||frame.dimension!==j.dimension)return {status:"waiting_for_fresh_inventory"};const after=count(frame,j.item),increase=after-j.before;return {status:increase>=j.delta?"observed":"not_yet_observed",item:j.item,before:j.before,after,increase,expectedIncrease:j.delta,note:"Observed change, not proof of crafting cause"}},
 clear(){jobs.clear()}
 };
}
