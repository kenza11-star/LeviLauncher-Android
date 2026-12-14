import crypto from 'node:crypto';
export function validateJpeg(data){
 if(typeof data!=='string'||data.length<8||data.length>349528||data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return false;
 const b=Buffer.from(data,'base64');
 return b.length>=4&&b.length<=262144&&b[0]===255&&b[1]===216&&b[b.length-2]===255&&b[b.length-1]===217;
}
export function createVision(clock=Date.now,id=()=>crypto.randomUUID(),isJpeg=validateJpeg){
 let session=null,lastPoll=null,allowed=false,observation=null,job=null;
 const online=()=>lastPoll!==null&&clock()-lastPoll<5000;
 function expire(){if(!online()||!allowed||job&&clock()>=job.expires)job=null}
 return {
  status(){expire();return {visionReady:online()&&allowed,observation:online()?observation:null,capturePending:!!job&&!job.result}},
  request(owner,scope="hud"){expire();if(!online()||!allowed)return {error:"Gameplay capture unavailable or not authorized"};if(job)return {error:"Capture already pending; collect it or wait for expiry"};if(scope!==(observation?.gui?"gui":"hud"))return {error:"Screen scope changed"};job={id:id(),owner,scope,expires:clock()+10000,sent:false,result:null};return {id:job.id,status:"queued"}},
  get(owner,requestId){expire();if(!job||job.id!==requestId||job.owner!==owner)return {error:"Capture unavailable, expired or not yours"};if(!job.result)return {status:"pending",id:job.id};const result=job.result;job=null;return result},
  poll(body){
   expire();if(session!==body.session){job=null;session=body.session}
   lastPoll=clock();allowed=body.visionReady===true;
   const o=body.observation;observation=o&&typeof o.hud==="boolean"&&typeof o.menu==="boolean"&&typeof o.textInput==="boolean"?{hud:o.hud,menu:o.menu,textInput:o.textInput,gui:o.gui===true,receivedAt:clock(),...(Array.isArray(o.hotbar)&&o.hotbar.length===9&&o.hotbar.every(x=>Number.isInteger(x)&&x>=0&&x<=65535)?{hotbar:[...o.hotbar]}:{})}:null;
   if(!allowed||!observation||observation.textInput||!(observation.hud&&!observation.menu||observation.gui&&observation.menu&&!observation.hud)){job=null;allowed=false;observation=null;} if(job&&job.scope!==(observation?.gui?"gui":"hud"))job=null;
   if(!allowed)return null;
   const ack=body.visionAck;
   if(job?.sent&&!job.result&&ack?.id===job.id){
    const w=ack.width,h=ack.height;
    job.result=ack.ok===true&&typeof ack.data==="string"&&Number.isInteger(w)&&Number.isInteger(h)&&w>=1&&h>=1&&w<=960&&h<=960&&w*h<=518400&&isJpeg(ack.data)?{status:"ready",data:ack.data,width:w,height:h,mimeType:"image/jpeg",scope:job.scope}:{error:"Device capture failed or invalid image"};
    job.expires=clock()+15000;
   }
   if(job&&!job.sent){job.sent=true;return {id:job.id,scope:job.scope}}
   return null;
  }
 };
}
