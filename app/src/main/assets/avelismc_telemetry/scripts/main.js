import {world,system,EquipmentSlot} from "@minecraft/server";
const R=3;
const MAP_RADIUS=8;
let mapTick=0;
function localMap(player,frame){
 const q=player.location, x=Math.floor(q.x), y=Math.floor(q.y), z=Math.floor(q.z);
 const palette=[],ids=new Map(),cells=[],heights=[];
 for(let dz=-MAP_RADIUS;dz<=MAP_RADIUS;dz++)for(let dx=-MAP_RADIUS;dx<=MAP_RADIUS;dx++){
  let id=-1,by=y-1;
  try{
   // Only sample loaded blocks near the player, not generated/guessed terrain.
   for(const yy of [y+1,y,y-1]){
    const b=player.dimension.getBlock({x:x+dx,y:yy,z:z+dz});
    if(!b||b.isAir)continue;
    by=yy;const type=b.typeId;
    if(!ids.has(type)&&palette.length<128){ids.set(type,palette.length);palette.push(type)}
    id=ids.get(type)??-1;break;
   }
  }catch{}
  cells.push(id);heights.push(by);
 }
 const out={v:1,t:Date.now(),dimension:player.dimension.id,position:[q.x,q.y,q.z],origin:[x-MAP_RADIUS,z-MAP_RADIUS],size:MAP_RADIUS*2+1,palette,cells,heights,entities:frame.entities??[]};
 try{const seed=world.seed;if(typeof seed==="string"&&/^-?\d{1,20}$/.test(seed))out.seed=seed;else if(typeof seed==="number"&&Number.isSafeInteger(seed))out.seed=String(seed)}catch{}
 try{out.nightVision=!!player.getEffect("night_vision")}catch{}
 console.warn("AVELIS_LOCAL_V1:"+JSON.stringify(out));
}
// Explicit local command in the owner's private world. No automatic effect or remote command.
system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(event.id!=="avelis:nightvision")return;
 try{
  const player=event.sourceEntity;
  if(!player||player.typeId!=="minecraft:player"||world.getAllPlayers().length!==1)return;
  if(event.message.trim()==="on"){
   player.addEffect("night_vision",20*60*60,{amplifier:0,showParticles:false});
   player.sendMessage("AvelisMC: Night Vision ON (1 hour)");
  }else if(event.message.trim()==="off"){
   player.removeEffect("night_vision");
   player.sendMessage("AvelisMC: Night Vision OFF");
  }
 }catch{}
});
const ground=new Set(["minecraft:stone","minecraft:grass_block","minecraft:dirt","minecraft:cobblestone","minecraft:sand","minecraft:gravel","minecraft:oak_planks","minecraft:deepslate","minecraft:andesite","minecraft:granite","minecraft:diorite","minecraft:smooth_stone"]);
function cell(dim,x,y,z){
 try{const a=dim.getBlock({x,y,z}),b=dim.getBlock({x,y:y+1,z}),c=dim.getBlock({x,y:y-1,z});if(!a||!b||!c)return "?";return a.isAir&&b.isAir&&ground.has(c.typeId)?"1":"0"}catch{return "?"}
}
system.runInterval(()=>{
 try{
  const players=world.getAllPlayers();if(players.length!==1)return;
  const p=players[0],c=p.getComponent("minecraft:inventory")?.container,h=p.getComponent("minecraft:health");
  if(!c||!h)return;
  const inventory=[];for(let i=0;i<Math.min(36,c.size);i++){const item=c.getItem(i);if(item)inventory.push([i,item.typeId,item.amount]);}
  const q=p.location,rot=p.getRotation(),x=Math.floor(q.x),y=Math.floor(q.y),z=Math.floor(q.z),grid=[];
  for(let dz=-R;dz<=R;dz++){let row="";for(let dx=-R;dx<=R;dx++)row+=cell(p.dimension,x+dx,y,z+dz);grid.push(row)}
  const frame={v:1,t:Date.now(),dimension:p.dimension.id,position:[q.x,q.y,q.z],rotation:[rot.x,rot.y],health:h.currentValue,selected:p.selectedSlotIndex,inventory,radius:R,grid};
  try{
   const layers=[];
   for(const dy of [-1,0,1]){if(dy===0){layers.push(grid);continue}const layer=[];for(let dz=-R;dz<=R;dz++){let row="";for(let dx=-R;dx<=R;dx++)row+=cell(p.dimension,x+dx,y+dy,z+dz);layer.push(row)}layers.push(layer)}
   frame.layers=layers;
  }catch{}
  try{
   const eq=p.getComponent("minecraft:equippable"),equipment=[];
   if(eq){for(const slot of ["Head","Chest","Legs","Feet","Offhand"]){const it=eq.getEquipment(EquipmentSlot[slot]);if(it)equipment.push([slot,it.typeId,it.amount])}frame.equipment=equipment}
  }catch{}
  try{
   frame.entities=p.dimension.getEntities({location:q,maxDistance:12,closest:16}).filter(e=>e.typeId!=="minecraft:player").slice(0,12).map(e=>[e.typeId,e.location.x,e.location.y,e.location.z]);
  }catch{}
  try{const h=p.getComponent("minecraft:player.hunger");if(h&&Number.isFinite(h.currentValue))frame.hunger=h.currentValue}catch{}
  try{const hit=p.getBlockFromViewDirection({maxDistance:5});if(hit?.block){const b=hit.block;frame.target={id:b.typeId,position:[b.location.x,b.location.y,b.location.z]};const d={up:[0,1,0],down:[0,-1,0],north:[0,0,-1],south:[0,0,1],west:[-1,0,0],east:[1,0,0]}[String(hit.face).toLowerCase()];if(d)frame.target.placement=frame.target.position.map((v,i)=>v+d[i])}else frame.target=null}catch{}
  try{
   const origin=[x-3,y-1,z-3],size=[7,5,7],palette=[],cells=[],ids=new Map();
   for(let dy=0;dy<size[1];dy++)for(let dz=0;dz<size[2];dz++)for(let dx=0;dx<size[0];dx++){
    let i=-1;
    try{const b=p.dimension.getBlock({x:origin[0]+dx,y:origin[1]+dy,z:origin[2]+dz});if(b){const k=b.isAir?"minecraft:air":b.typeId;if(!ids.has(k)&&palette.length<64){ids.set(k,palette.length);palette.push(k)}i=ids.get(k)??-1}}catch{}
    cells.push(i);
   }
   frame.blocks={origin,size,palette,cells};
  }catch{}
  console.warn("AVELIS_WORLD_V1:"+JSON.stringify(frame));
  if(mapTick++%3===0)try{localMap(p,frame)}catch{}
 }catch{/* No guessed values when data is unavailable. */}
},20);
