import crypto from 'node:crypto';
export function inspectBlueprint(frame,plan){
 if(!frame?.blocks)return {error:"Block scan unavailable"};
 if(plan?.error||!Array.isArray(plan?.blocks))return {error:"Invalid blueprint"};
 const {origin,size,palette,cells}=frame.blocks;
 const observed=(p)=>{const [x,y,z]=p.map((v,i)=>v-origin[i]);if(x<0||y<0||z<0||x>=size[0]||y>=size[1]||z>=size[2])return null;const index=cells[(y*size[2]+z)*size[0]+x];return index>=0?palette[index]??null:null};
 const result={matching:0,empty:0,blocked:0,unknown:0,available:0,hotbar:0,missing:0,total:plan.blocks.length,positions:{matching:[],empty:[],blocked:[],unknown:[]}};
 for(const p of plan.blocks){const b=observed(p);const kind=b===plan.block?"matching":b===null?"unknown":b==="minecraft:air"?"empty":"blocked";result[kind]++;result.positions[kind].push(p)}
 for(const [slot,item,n] of frame.inventory)if(item===plan.block){result.available+=n;if(slot<9)result.hotbar+=n}
 result.missing=Math.max(0,result.empty-result.available);
 return result;
}
export function createBuilder({state,inspect,clock=Date.now,id=()=>crypto.randomUUID()}){
 let job=null,last=null;
 const key=p=>p.join(",");
 const allowed=new Set(["minecraft:oak_planks","minecraft:spruce_planks","minecraft:birch_planks","minecraft:cobblestone","minecraft:stone","minecraft:dirt","minecraft:bricks","minecraft:stone_bricks","minecraft:deepslate"]);
 function end(status,message,release=false){if(!job)return;if(release&&job.seq)state.stopMovement();last={id:job.id,status,message,verified:job.verified.size,total:job.plan.blocks.length};job=null}
 function queue(steps,phase,f){const r=state.startSequence(job.owner,steps);if(r.error){end("needs_assistance",r.error);return false}job.seq=r.id;job.phase=phase;job.lastFrame=f.t;return true}
 return {
 status(){return {active:job?{id:job.id,owner:job.owner,phase:job.phase,verified:job.verified.size,total:job.plan.blocks.length,attempts:job.attempts}:null,last}},
 start(owner,f,plan){
  const s=state.status();
  if(job||s.pending||s.movement||s.sequence)return {error:"Input busy"};
  if(!f||!s.ready||!s.deviceOnline||!s.sequenceReady||f.health<=6)return {error:"Fresh world and native control required"};
  if(plan?.error||!allowed.has(plan?.block)||!Array.isArray(plan.blocks)||!plan.blocks.length||plan.blocks.length>1024)return {error:"Unsupported blueprint or material"};
  const r=inspect(f,plan);if(r.error)return r;
  job={id:id(),owner,plan,dimension:f.dimension,until:clock()+120000,phase:"observing",verified:new Set(),seq:null,lastFrame:-1,wait:false,target:null,attempts:0};
  return {id:job.id,status:"active",total:plan.blocks.length};
 },
 cancel(message="Stop requested"){end("stopped",message,true)},
 tick(f){
  if(!job)return;const s=state.status();
  if(!f||!s.ready||!s.deviceOnline||!s.sequenceReady||f.dimension!==job.dimension||f.health<=6||clock()>=job.until){end("stopped","Telemetry, control, health or time limit reached",true);return}
  if(job.seq){if(s.sequence?.id===job.seq)return;if(s.lastSequence?.id!==job.seq||!s.lastSequence.ok){end("needs_assistance","Input failed",true);return}job.seq=null;job.wait=true;job.lastFrame=f.t;return}
  if(job.wait){if(f.t<=job.lastFrame)return;job.wait=false}
  if(s.pending||s.movement||s.sequence){end("stopped","Concurrent input");return}
  const r=inspect(f,job.plan);if(r.error){end("needs_assistance",r.error);return}
  const matched=new Set(r.positions.matching.map(key));
  for(const p of [...r.positions.empty,...r.positions.blocked])job.verified.delete(key(p));
  for(const p of matched)job.verified.add(p);
  if(job.phase==="placing"){
   if(!job.target||!matched.has(key(job.target))){end("needs_assistance","Placement not observed at intended block");return}
   job.target=null;job.phase="observing";
  }
  if(r.matching===job.plan.blocks.length){end("completed","All blueprint blocks observed in current scan");return}
  if(job.attempts>=16){end("needs_assistance","Placement limit reached; inspect remaining blueprint");return}
  const dest=f.target?.placement;
  const support=f.target?.id;
  if(!Array.isArray(dest)||!r.positions.empty.some(p=>key(p)===key(dest))||!allowed.has(support)&&!["minecraft:grass_block","minecraft:sand","minecraft:gravel","minecraft:bedrock","minecraft:granite","minecraft:andesite","minecraft:diorite"].includes(support)){end("needs_assistance","Aim at a non-interactive supporting block face beside an empty blueprint cell");return}
  const [px,py,pz]=f.position.map(Math.floor);
  if(dest[0]===px&&dest[2]===pz&&(dest[1]===py||dest[1]===py+1)){end("needs_assistance","Target overlaps player");return}
  const selected=f.inventory.find(x=>x[0]===f.selected&&x[1]===job.plan.block);
  if(!selected){
   const slot=f.inventory.find(x=>x[0]<9&&x[1]===job.plan.block);
   if(!slot){end("needs_assistance","Required blocks unavailable in hotbar");return}
   if(job.phase==="selecting"){end("needs_assistance","Hotbar selection not observed");return}
   queue([{type:"hotbar",slot:slot[0]+1}],"selecting",f);return;
  }
  if(f.t===job.lastFrame)return;
  job.target=[...dest];job.attempts++;
  queue([{type:"use",durationMs:100}],"placing",f);
 }
 };
}
