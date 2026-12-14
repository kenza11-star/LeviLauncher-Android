import test from 'node:test';
import * as api from './planner.mjs';
function plannerTests(api){
 const ck=(x,m)=>{if(!x)throw Error(m)};
 ck(typeof api.recipeChain==="function","recursive planner missing");
 const f={inventory:[[0,"minecraft:oak_log",3]],position:[0.5,64,0.5],dimension:"minecraft:overworld"};
 let c=api.recipeChain(f,"minecraft:crafting_table",1);ck(c.possible&&c.steps.length===2&&c.steps[0].item==="minecraft:oak_planks","recursive craft");
 c=api.recipeChain(f,"minecraft:chest",2);ck(!c.possible&&c.missing[0].count===1,"shortage");
 ck(api.recipeChain(f,"minecraft:diamond",1).error,"unsupported");
 const b=api.blueprint({x:0,y:64,z:0,width:5,depth:5,height:3,block:"minecraft:oak_planks"});
 ck(b.count===80,"shell block count");ck(new Set(b.blocks.map(x=>x.join(","))).size===80,"unique");
 ck(api.blueprint({x:0,y:64,z:0,width:1,depth:5,height:3,block:"minecraft:oak_planks"}).error,"size validation");
 const m=api.createMemory();ck(m.save("GPT","house",f).label==="house","save");ck(!m.list("Claude").length&&m.list("GPT").length===1,"isolation");ck(m.remove("GPT","house").removed&&!m.list("GPT").length,"delete");
}
test('recipes, shelter and session waypoints',()=>plannerTests(api));
