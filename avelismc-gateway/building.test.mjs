import test from 'node:test';
import {inspectBlueprint,createBuilder} from './building.mjs';
function buildingTests(api){
 const a=(x,m)=>{if(!x)throw Error(m)};let t=1000,n=0,stop=0;
 const plan={block:"minecraft:oak_planks",blocks:[[1,64,0]]};
 const f={t,dimension:"minecraft:overworld",health:20,position:[0.5,64,0.5],selected:0,inventory:[[1,"minecraft:oak_planks",4]],target:{id:"minecraft:stone",placement:[1,64,0]},blocks:{origin:[0,64,0],size:[2,1,1],palette:["minecraft:air","minecraft:oak_planks"],cells:[0,0]}};
 a(typeof api.inspect==="function","inspection missing");a(api.inspect(f,plan).empty===1,"empty observed");
 a(api.inspect({...f,blocks:{...f.blocks,cells:[0,-1]}},plan).unknown===1,"unknown not air");
 let s={ready:true,deviceOnline:true,sequenceReady:true,pending:null,movement:null,sequence:null,lastSequence:null};
 const state={status:()=>s,startSequence:(owner,steps)=>{const id="s"+(++n);s={...s,sequence:{id,steps}};return {id}},stopMovement:()=>{stop++;s={...s,sequence:null}}};
 const b=api.factory({state,inspect:api.inspect,clock:()=>t,id:()=>"build"});
 a(b.start("GPT",f,plan).id,"start");b.tick(f);a(s.sequence.steps[0].type==="hotbar","select");let sid=s.sequence.id;s={...s,sequence:null,lastSequence:{id:sid,ok:true}};b.tick(f);a(n===1,"wait fresh selection");
 t+=1000;let selected={...f,t,selected:1};b.tick(selected);a(s.sequence.steps[0].type==="use","place");sid=s.sequence.id;s={...s,sequence:null,lastSequence:{id:sid,ok:true}};b.tick(selected);
 t+=1000;b.tick({...selected,t,blocks:{...f.blocks,cells:[0,1]}});a(b.status().last.status==="completed","verified block");
 t+=1000;b.start("GPT",{...selected,t},plan);b.tick({...selected,t,target:{id:"minecraft:stone",placement:[0,64,1]}});a(b.status().last.status==="needs_assistance","reject wrong target");
 t+=1000;b.start("GPT",{...selected,t},plan);b.tick({...selected,t});b.tick(null);a(stop===1&&b.status().last.status==="stopped","stop");
}
test('building feedback and local controls',()=>buildingTests({inspect:inspectBlueprint,factory:createBuilder}));
