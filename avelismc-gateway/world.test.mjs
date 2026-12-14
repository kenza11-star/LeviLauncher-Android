import test from 'node:test';
import * as api from './world.mjs';
function worldTests(api){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const frame={v:1,t:1000,dimension:"minecraft:overworld",position:[0.5,64,0.5],rotation:[0,0],health:20,selected:0,inventory:[[0,"minecraft:oak_log",2]],grid:["111","101","111"],radius:1};
 assert(typeof api.validate==="function","world validation missing");
 assert(api.validate(frame,1000),"valid frame");
 assert(!api.validate({...frame,t:0},10000),"stale rejected");
 assert(!api.validate({...frame,inventory:[[0,"bad",99999]]},1000),"invalid inventory rejected");
 const route=api.route({...frame,grid:["111","111","111"]},1,64,1);assert(route.path.length===3,"shortest route");
 assert(api.route(frame,5,64,0).error,"unknown outside grid");
 assert(api.route(frame,0,65,0).error,"different height");
 assert(api.craft(frame,"minecraft:oak_planks",8).possible,"recipe material sufficient");
 assert(!api.craft(frame,"minecraft:oak_planks",12).possible,"recipe material insufficient");
 assert(api.craft(frame,"minecraft:diamond",1).error,"unsupported recipe");
 assert(api.next({...frame,health:4}).goal==="recover","health priority");
}
test('telemetry, routes, recipes and survival priorities',()=>worldTests(api));
