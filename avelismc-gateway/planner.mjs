export function recipeChain(frame,item,count){
 const recipes={"minecraft:oak_planks":[4,{"minecraft:oak_log":1},"inventory"],"minecraft:stick":[4,{"minecraft:oak_planks":2},"inventory"],"minecraft:crafting_table":[1,{"minecraft:oak_planks":4},"inventory"],"minecraft:chest":[1,{"minecraft:oak_planks":8},"crafting_table"],"minecraft:furnace":[1,{"minecraft:cobblestone":8},"crafting_table"],"minecraft:wooden_pickaxe":[1,{"minecraft:oak_planks":3,"minecraft:stick":2},"crafting_table"],"minecraft:stone_pickaxe":[1,{"minecraft:cobblestone":3,"minecraft:stick":2},"crafting_table"],"minecraft:ladder":[3,{"minecraft:stick":7},"crafting_table"]};
 if(!Object.hasOwn(recipes,item)||!Number.isInteger(count)||count<1||count>64)return {error:"Unsupported recipe or count"};
 const stock=new Map(),missing=new Map(),steps=[];
 for(const [,k,v] of frame.inventory)stock.set(k,(stock.get(k)||0)+v);
 function consume(k,n){const have=stock.get(k)||0,used=Math.min(have,n);stock.set(k,have-used);n-=used;if(!n)return;
 const r=Object.hasOwn(recipes,k)?recipes[k]:null;
 if(!r){missing.set(k,(missing.get(k)||0)+n);return}
 const batches=Math.ceil(n/r[0]);for(const [ingredient,qty] of Object.entries(r[1]))consume(ingredient,qty*batches);
 steps.push({item:k,batches,output:batches*r[0],station:r[2]});stock.set(k,(stock.get(k)||0)+batches*r[0]-n)}
 const r=recipes[item],batches=Math.ceil(count/r[0]);for(const [k,n] of Object.entries(r[1]))consume(k,n*batches);
 steps.push({item,batches,output:batches*r[0],station:r[2]});
 return {item,count,possible:missing.size===0,missing:[...missing].map(([item,count])=>({item,count})),steps,requiresCraftingTable:steps.some(s=>s.station==="crafting_table"),note:"Plan only; craft through game and verify."};
}
export function blueprint({x,y,z,width,depth,height,block}){
 if(![x,y,z,width,depth,height].every(Number.isInteger)||Math.abs(x)>29999980||Math.abs(z)>29999980||y<=-64||y+height>320||width<5||width>12||depth<5||depth>12||height<3||height>6||typeof block!=="string"||!/^minecraft:[a-z0-9_]{1,64}$/.test(block))return {error:"Invalid shelter bounds or block"};
 const blocks=[],door=Math.floor(width/2);
 for(let dz=0;dz<depth;dz++)for(let dx=0;dx<width;dx++){blocks.push([x+dx,y-1,z+dz]);for(let dy=0;dy<height;dy++){if(dy===height-1||dx===0||dx===width-1||dz===0||dz===depth-1){if(dz===0&&dx===door&&dy<2)continue;blocks.push([x+dx,y+dy,z+dz])}}}
 return {block,blocks,count:blocks.length,mode:"plan_only",note:"Verify site and materials; no block mutation."};
}
export function createMemory(){
 const owners=new Map();
 return {
 save(owner,label,frame){if(typeof label!=="string"||!/^[a-zA-Z0-9 _-]{1,40}$/.test(label)||!frame)return {error:"Invalid label or unavailable frame"};
 let m=owners.get(owner);if(!m){m=new Map();owners.set(owner,m)}if(m.size>=64&&!m.has(label))return {error:"Waypoint limit reached"};
 const v={label,position:frame.position.map(x=>Math.round(x*100)/100),dimension:frame.dimension};m.set(label,v);return {...v,position:[...v.position]}},
 list(owner){return [...(owners.get(owner)?.values()??[])].map(v=>({...v,position:[...v.position]}))},
 remove(owner,label){return {removed:owners.get(owner)?.delete(label)??false}},clear(){owners.clear()}
 };
}
