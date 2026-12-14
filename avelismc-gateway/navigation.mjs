import crypto from 'node:crypto';
export function createNavigator({state,route,clock=Date.now,id=()=>crypto.randomUUID()}){
 let job=null,last=null;
 function aligned(yaw){const nearest=Math.round(yaw/90)*90;return Math.abs(yaw-nearest)<=8?((nearest%360)+360)%360:null}
 function direction(frame,path){
  const yaw=aligned(frame.rotation[1]);if(yaw===null)return null;
  const a=path[0],b=path[1],dx=b[0]-a[0],dz=b[2]-a[2];
  const forward=yaw===0?[0,1]:yaw===90?[-1,0]:yaw===180?[0,-1]:[1,0];
  const right=[-forward[1],forward[0]];
  if(dx===forward[0]&&dz===forward[1])return "forward";
  if(dx===-forward[0]&&dz===-forward[1])return "back";
  if(dx===right[0]&&dz===right[1])return "right";
  if(dx===-right[0]&&dz===-right[1])return "left";
  return null;
 }
 function end(status,message,release=false){if(!job)return;if(release&&job.pulse)state.stopMovement();last={id:job.id,owner:job.owner,status,message,pulses:job.pulses};job=null}
 return {
  status(){return {active:job?{id:job.id,owner:job.owner,target:job.target,pulses:job.pulses}:null,last}},
  start(owner,frame,target){
   const s=state.status();if(job||s.pending||s.movement||s.sequence)return {error:"Another input task is active"};
   if(!s.ready||!s.deviceOnline||!frame)return {error:"Fresh world telemetry and control required"};
   if(frame.health<=6||aligned(frame.rotation[1])===null)return {error:"Health must exceed 6 and camera yaw must be within 8 degrees of a cardinal direction"};
   const p=route(frame,target.x,target.y,target.z);if(p.error)return p;
   if(p.path.length===1)return {status:"arrived",target};
   job={id:id(),owner,target:{...target},dimension:frame.dimension,until:clock()+45000,pulses:0,stuck:0,pulse:null,waitAfter:null,lastPosition:null};
   return {id:job.id,status:"active",target:job.target};
  },
  cancel(message="Stopped by request"){end("stopped",message,true)},
  tick(frame){
   if(!job)return;
   const s=state.status();
   if(!frame||!s.ready||!s.deviceOnline||frame.dimension!==job.dimension||frame.health<=6||clock()>=job.until||job.pulses>=100){end("stopped","Telemetry, permission, health or navigation limit reached",true);return}
   if(job.pulse){
    if(s.pending?.id===job.pulse)return;
    if(s.lastResult?.id!==job.pulse||!s.lastResult.ok){end("stopped","Movement input not acknowledged",true);return}
    job.pulse=null;job.waitAfter=clock();return;
   }
   if(job.waitAfter!==null){
    if(frame.t<=job.waitAfter)return;
    job.waitAfter=null;
    const prev=job.lastPosition;
    if(prev&&Math.hypot(frame.position[0]-prev[0],frame.position[2]-prev[2])<0.06)job.stuck++;
    else job.stuck=0;
    if(job.stuck>=4){end("stopped","Player did not move after four inputs");return}
   }
   if(s.pending||s.movement||s.sequence){end("stopped","Unexpected concurrent input");return}
   const p=route(frame,job.target.x,job.target.y,job.target.z);
   if(p.error){end("stopped",p.error);return}
   if(p.path.length===1){end("arrived","Target block reached according to live telemetry");return}
   const d=direction(frame,p.path);if(!d){end("stopped","Camera not aligned for safe cardinal movement");return}
   const result=state.enqueue(job.owner,d,120);
   if(result.error){end("stopped",result.error);return}
   job.pulse=result.id;job.pulses++;job.lastPosition=[...frame.position];
  }
 };
}
