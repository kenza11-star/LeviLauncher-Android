import test from 'node:test';
import {createSurvival} from './survival.mjs';
function survivalTests(factory){
 const a=(x,m)=>{if(!x)throw Error(m)};
 let t=1000,n=0,stops=0;
 let status={ready:true,deviceOnline:true,sequenceReady:true,pending:null,movement:null,sequence:null,lastSequence:null};
 const state={status:()=>status,startSequence:(owner,steps)=>{const id="s"+(++n);status={...status,sequence:{id,steps}};return {id,status:"queued"}},stopMovement:()=>{stops++;status={...status,sequence:null}}};
 const nav={status:()=>({active:null}),start:()=>({error:"No route"}),cancel:()=>{}};
 const s=factory({state,navigator:nav,route:()=>({error:"No route"}),clock:()=>t,id:()=>"job"});
 const f={t,dimension:"minecraft:overworld",position:[0.5,64,0.5],rotation:[0,0],health:20,hunger:20,inventory:[],target:{id:"minecraft:oak_log",position:[0,65,2]},radius:1,grid:["111","111","111"]};
 a(typeof s.start==="function","survival controller missing");
 a(s.start("GPT",null,"wood",1).error,"telemetry required");
 a(s.start("GPT",f,"wood",1).id,"start");
 s.tick(f);a(status.sequence.steps[0].type==="mine","mine target");
 const sid=status.sequence.id;s.tick(f);a(n===1,"no duplicate");
 status={...status,sequence:null,lastSequence:{id:sid,ok:true}};
 t+=100;s.tick(f);a(n===1,"await observation");
 t+=1000;s.tick({...f,t,inventory:[[0,"minecraft:oak_log",1]]});a(s.status().last.status==="completed","measured acquisition");
 const g={...f,t,target:{id:"minecraft:stone",position:[0,65,2]}};
 s.start("GPT",g,"wood",1);s.tick(g);a(s.status().last.status==="needs_assistance","not blindly mine");
 const food={...f,t,hunger:10,inventory:[[3,"minecraft:bread",2]],target:null};
 s.start("GPT",food,"eat",1);s.tick(food);a(status.sequence.steps[0].slot===4&&status.sequence.steps[1].type==="use","select food");
 const foodSid=status.sequence.id;status={...status,sequence:null,lastSequence:{id:foodSid,ok:true}};t+=100;s.tick(food);t+=1000;s.tick({...food,t,hunger:15,inventory:[[3,"minecraft:bread",1]]});a(s.status().last.status==="completed","hunger verified");
 s.start("GPT",{...f,t},"wood",1);s.tick({...f,t});s.tick(null);a(stops===1&&s.status().last.status==="stopped","stale stops");
 a(s.start("GPT",{...f,t,health:4},"wood",1).error,"low health");
}
test('survival state, observed outcomes and cancellation',()=>survivalTests(createSurvival));
