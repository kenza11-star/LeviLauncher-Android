import {world,system,EquipmentSlot} from "@minecraft/server";
const R=3;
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
  try{const hit=p.getBlockFromViewDirection({maxDistance:5});if(hit?.block){const b=hit.block;frame.target={id:b.typeId,position:[b.location.x,b.location.y,b.location.z]}}else frame.target=null}catch{}
  console.warn("AVELIS_WORLD_V1:"+JSON.stringify(frame));
 }catch{/* No guessed values when data is unavailable. */}
},20);
