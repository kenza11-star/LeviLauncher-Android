import crypto from 'node:crypto';
export function createSurvival({state,navigator,route,clock=Date.now,id=()=>crypto.randomUUID()}){
 let job=null,last=null;
 const foods=new Set(["minecraft:bread","minecraft:apple","minecraft:baked_potato","minecraft:cooked_beef","minecraft:cooked_chicken","minecraft:cooked_porkchop","minecraft:cooked_mutton","minecraft:carrot","minecraft:cooked_salmon","minecraft:cooked_cod"]);
 const count=(f,item)=>f.inventory.filter(x=>x[1]===item).reduce((n,x)=>n+x[2],0);
 function end(status,message,release=false){if(!job)return;if(release){if(job.sequence)state.stopMovement();if(job.nav)navigator.cancel(message)}last={id:job.id,owner:job.owner,goal:job.goal,status,message,attempts:job.attempts};job=null}
 function choose(frame){
  if(job.goal==="auto"){
   if(frame.hunger!==null&&Number.isFinite(frame.hunger)&&frame.hunger<=14)return "eat";
   if(count(frame,"minecraft:oak_log")<job.target)return "wood";
   return "explore";
  }
  return job.goal;
 }
 return {
  status(){return {active:job?{id:job.id,owner:job.owner,goal:job.goal,phase:job.phase,attempts:job.attempts}:null,last}},
  start(owner,f,goal,target=1){
   const s=state.status();if(job||s.pending||s.movement||s.sequence||navigator.status().active)return {error:"Another input task is active"};
   if(!f||!s.ready||!s.deviceOnline||!s.sequenceReady||f.health<=6)return {error:"Fresh telemetry, health above 6 and native input required"};
   if(!["auto","wood","eat","explore"].includes(goal)||!Number.isInteger(target)||target<1||target>16)return {error:"Invalid survival goal or target"};
   job={id:id(),owner,goal,target,phase:"observing",dimension:f.dimension,until:clock()+120000,attempts:0,sequence:null,nav:null,waitAfter:null,previous:null,seen:new Set(),baseline:count(f,"minecraft:oak_log")};
   return {id:job.id,status:"active",goal,target};
  },
  cancel(message="Stop requested"){end("stopped",message,true)},
  tick(f){
   if(!job)return;const s=state.status();
   if(!f||!s.ready||!s.deviceOnline||!s.sequenceReady||f.dimension!==job.dimension||f.health<=6||clock()>=job.until||job.attempts>=12){end("stopped","Telemetry, control, health or task limit reached",true);return}
   if(job.nav){
    const nav=navigator.status();if(nav.active?.id===job.nav)return;
    if(nav.last?.id!==job.nav||nav.last.status!=="arrived"){end("needs_assistance","Exploration navigation did not arrive");return}
    job.nav=null;job.waitAfter=clock();job.phase="observing";return;
   }
   if(job.sequence){
    if(s.sequence?.id===job.sequence)return;
    if(s.lastSequence?.id!==job.sequence||!s.lastSequence.ok){end("needs_assistance","Input sequence failed",true);return}
    job.sequence=null;job.waitAfter=clock();job.phase="verifying";return;
   }
   if(job.waitAfter!==null){
    if(f.t<=job.waitAfter)return;job.waitAfter=null;
    const p=job.previous;job.previous=null;
    if(p?.kind==="eat"){
     if(!(Number.isFinite(f.hunger)&&f.hunger>p.hunger&&count(f,p.item)<p.count)){end("needs_assistance","Food consumption not verified");return}
     if(job.goal==="eat"){end("completed","Observed food consumption and increased hunger meter");return}
    }
    if(p?.kind==="wood"){
     if(count(f,"minecraft:oak_log")<=p.count){end("needs_assistance","Wood acquisition not observed; inspect target or dropped items");return}
     if(job.goal==="wood"&&count(f,"minecraft:oak_log")-job.baseline>=job.target){end("completed","Requested wood increase observed");return}
    }
   }
   if(s.pending||s.movement||s.sequence){end("stopped","Unexpected concurrent input");return}
   const goal=choose(f);let steps=[];
   if(goal==="eat"){
    if(!Number.isFinite(f.hunger)){end("needs_assistance","Hunger telemetry unavailable");return}
    if(f.hunger>=18){end("completed","Hunger meter already near full");return}
    const food=f.inventory.find(x=>x[0]<9&&foods.has(x[1]));
    if(!food||f.target!==null){end("needs_assistance","Put food in hotbar and aim into open space");return}
    job.previous={kind:"eat",hunger:f.hunger,item:food[1],count:count(f,food[1])};
    steps=[{type:"hotbar",slot:food[0]+1},{type:"use",durationMs:2000}];
   }else if(goal==="wood"){
    if(job.goal==="wood"&&count(f,"minecraft:oak_log")-job.baseline>=job.target){end("completed","Wood target observed");return}
    if(f.hunger!==null&&Number.isFinite(f.hunger)&&f.hunger<=6){end("needs_assistance","Hunger too low; recover first");return}
    if(f.target?.id!=="minecraft:oak_log"){end("needs_assistance","No confirmed oak log under crosshair");return}
    job.previous={kind:"wood",count:count(f,"minecraft:oak_log")};steps=[{type:"mine",durationMs:3500}];
   }else{
    const [x,y,z]=f.position.map(Math.floor),r=f.radius;
    job.seen.add(x+","+y+","+z);
    const options=[];
    for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){if(!dx&&!dz||job.seen.has([x+dx,y,z+dz].join(",")))continue;const p=route(f,x+dx,y,z+dz);if(!p.error&&p.path.length>1)options.push({x:x+dx,y,z:z+dz,length:p.path.length})}
    options.sort((a,b)=>b.length-a.length);
    if(!options.length){end("completed","No unvisited reachable cell in current observed grid");return}
    const target=options[0],n=navigator.start(job.owner,f,{x:target.x,y:target.y,z:target.z});if(n.error||!n.id){end("needs_assistance",n.error??"Navigation unavailable");return}
    job.nav=n.id;job.attempts++;job.phase="exploring";job.seen.add([target.x,target.y,target.z].join(","));return;
   }
   const q=state.startSequence(job.owner,steps);
   if(q.error){end("needs_assistance",q.error);return}
   job.sequence=q.id;job.attempts++;job.phase=goal;
  }
 };
}
