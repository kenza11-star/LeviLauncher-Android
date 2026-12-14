export function validate(frame,now=Date.now()){
 if(!frame||frame.v!==1||!Number.isFinite(frame.t)||now-frame.t>3500||frame.t-now>1000||!/^minecraft:[a-z0-9_]+$/.test(frame.dimension))return null;
 if(!Array.isArray(frame.position)||frame.position.length!==3||!frame.position.every(x=>Number.isFinite(x)&&Math.abs(x)<30000000)||!Array.isArray(frame.rotation)||frame.rotation.length!==2||!frame.rotation.every(Number.isFinite)||!Number.isFinite(frame.health)||frame.health<0||frame.health>1024||!Number.isInteger(frame.selected)||frame.selected<0||frame.selected>8)return null;
 if(!Array.isArray(frame.inventory)||frame.inventory.length>36||frame.inventory.some(x=>!Array.isArray(x)||x.length!==3||!Number.isInteger(x[0])||x[0]<0||x[0]>35||typeof x[1]!=="string"||!/^[a-z0-9_]+:[a-z0-9_./-]{1,96}$/.test(x[1])||!Number.isInteger(x[2])||x[2]<1||x[2]>255)||new Set(frame.inventory.map(x=>x[0])).size!==frame.inventory.length)return null;
 const n=frame.radius*2+1;if(!Number.isInteger(frame.radius)||frame.radius<1||frame.radius>4||!Array.isArray(frame.grid)||frame.grid.length!==n||frame.grid.some(x=>typeof x!=="string"||x.length!==n||!/^[01?]+$/.test(x)))return null;
 const validId=x=>typeof x==="string"&&/^[a-z0-9_]+:[a-z0-9_./-]{1,96}$/.test(x);
 const equipment=Array.isArray(frame.equipment)&&frame.equipment.length<=5&&frame.equipment.every(e=>Array.isArray(e)&&e.length===3&&["Head","Chest","Legs","Feet","Offhand"].includes(e[0])&&validId(e[1])&&Number.isInteger(e[2])&&e[2]>0&&e[2]<=255)?frame.equipment.map(e=>[...e]):null;
 const entities=Array.isArray(frame.entities)&&frame.entities.length<=12&&frame.entities.every(e=>Array.isArray(e)&&e.length===4&&validId(e[0])&&e.slice(1).every(v=>Number.isFinite(v)&&Math.abs(v)<30000000))?frame.entities.map(e=>[...e]):null;
 const layers=Array.isArray(frame.layers)&&frame.layers.length===3&&frame.layers.every(l=>Array.isArray(l)&&l.length===n&&l.every(r=>typeof r==="string"&&r.length===n&&/^[01?]+$/.test(r)))&&JSON.stringify(frame.layers[1])===JSON.stringify(frame.grid)?frame.layers.map(l=>[...l]):null;
 const hunger=Number.isFinite(frame.hunger)&&frame.hunger>=0&&frame.hunger<=20?frame.hunger:null;
 const target=frame.target===null?null:frame.target&&validId(frame.target.id)&&Array.isArray(frame.target.position)&&frame.target.position.length===3&&frame.target.position.every(v=>Number.isInteger(v)&&Math.abs(v)<30000000)?{id:frame.target.id,position:[...frame.target.position],...(Array.isArray(frame.target.placement)&&frame.target.placement.length===3&&frame.target.placement.every(v=>Number.isInteger(v)&&Math.abs(v)<30000000)&&frame.target.placement.reduce((d,v,i)=>d+Math.abs(v-frame.target.position[i]),0)===1?{placement:[...frame.target.placement]}:{})}:undefined;
 const b=frame.blocks;
 const blocks=b&&Array.isArray(b.origin)&&b.origin.length===3&&b.origin.every(v=>Number.isInteger(v)&&Math.abs(v)<30000000)&&Array.isArray(b.size)&&b.size.length===3&&b.size.every(v=>Number.isInteger(v)&&v>=1&&v<=7)&&Array.isArray(b.palette)&&b.palette.length<=64&&b.palette.every(validId)&&Array.isArray(b.cells)&&b.cells.length===b.size.reduce((n,v)=>n*v,1)&&b.cells.every(v=>Number.isInteger(v)&&v>=-1&&v<b.palette.length)?{origin:[...b.origin],size:[...b.size],palette:[...b.palette],cells:[...b.cells]}:null;
 return {v:1,t:frame.t,dimension:frame.dimension,blocks,position:[...frame.position],rotation:[...frame.rotation],health:frame.health,selected:frame.selected,inventory:frame.inventory.map(x=>[...x]),radius:frame.radius,grid:[...frame.grid],equipment,entities,layers,hunger,...(target!==undefined?{target}:{})};
}
export function route(frame,x,y,z){
 if(![x,y,z].every(Number.isInteger))return {error:"Integer block coordinates required"};
 const [px,py,pz]=frame.position.map(Math.floor),r=frame.radius,n=2*r+1;
 if(y!==py||Math.abs(x-px)>r||Math.abs(z-pz)>r)return {error:"Goal outside observed same-height grid; refresh nearer to goal"};
 const start=[r,r],goal=[x-px+r,z-pz+r],key=(a,b)=>a+","+b,walk=(a,b)=>a>=0&&b>=0&&a<n&&b<n&&frame.grid[b][a]==="1";
 if(!walk(...goal)||!walk(...start))return {error:"Start or target not confirmed walkable"};
 const queue=[start],parent=new Map([[key(...start),null]]);
 for(let i=0;i<queue.length;i++){const [a,b]=queue[i];if(a===goal[0]&&b===goal[1]){let path=[],cur=[a,b];while(cur){path.push([cur[0]+px-r,py,cur[1]+pz-r]);cur=parent.get(key(...cur))}return {path:path.reverse(),mode:"observed_flat_grid",note:"Route only; use live position feedback and replan. No automatic steering."}}
 for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){const c=a+dx,d=b+dz,k=key(c,d);if(walk(c,d)&&!parent.has(k)){parent.set(k,[a,b]);queue.push([c,d])}}}
 return {error:"No confirmed walkable route"};
}
export function craft(frame,item,count){
 if(!Number.isInteger(count)||count<1||count>64)return {error:"Count must be 1–64"};
 const recipes={"minecraft:oak_planks":{out:4,needs:{"minecraft:oak_log":1},station:"inventory"},"minecraft:stick":{out:4,needs:{"minecraft:oak_planks":2},station:"inventory"},"minecraft:crafting_table":{out:1,needs:{"minecraft:oak_planks":4},station:"inventory"},"minecraft:chest":{out:1,needs:{"minecraft:oak_planks":8},station:"crafting_table"}};
 const recipe=recipes[item];if(!recipe)return {error:"Recipe not in verified small recipe catalog"};
 const times=Math.ceil(count/recipe.out),available={};for(const [,k,v] of frame.inventory)available[k]=(available[k]||0)+v;
 const needs=Object.entries(recipe.needs).map(([id,n])=>({id,required:n*times,available:available[id]||0,missing:Math.max(0,n*times-(available[id]||0))}));
 return {item,requested:count,output:times*recipe.out,times,station:recipe.station,needs,possible:needs.every(x=>x.missing===0),note:"Planning only; craft through Minecraft UI and verify inventory afterward. Does not create items."};
}
export function next(frame){
 if(frame.health<=6)return {goal:"recover",reason:"Low health",action:"Stop movement; assess surroundings and food through screenshot."};
 const inv=new Map();for(const [,k,v] of frame.inventory)inv.set(k,(inv.get(k)||0)+v);
 if(!inv.get("minecraft:oak_log")&&!inv.get("minecraft:oak_planks"))return {goal:"gather_wood",action:"Observe surrounding trees, aim and gather wood; verify changed inventory."};
 if(!inv.get("minecraft:crafting_table"))return {goal:"crafting_table",action:"Plan planks and crafting table; use normal crafting interface."};
 return {goal:"shelter",action:"Use vision and fresh route planning to find a clear area and build shelter using available blocks."};
}
