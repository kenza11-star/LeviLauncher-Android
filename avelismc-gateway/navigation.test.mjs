import test from 'node:test';
import {createNavigator} from './navigation.mjs';
function navTests(factory){
 const check=(x,m)=>{if(!x)throw Error(m)};
 let now=1000;
 const route=(frame,x,y,z)=>frame.blocked?{error:"blocked"}:{path:frame.position.map(Math.floor).every((v,i)=>v===[x,y,z][i])?[[x,y,z]]:[frame.position.map(Math.floor),[x,y,z]]};
 const frame={t:1000,dimension:"minecraft:overworld",position:[0.5,64,0.5],rotation:[0,0],health:20};
 let status={ready:true,deviceOnline:true,pending:null,movement:null,sequence:null,lastResult:null};
 let count=0,stop=0;
 const state={status:()=>status,enqueue:(owner,direction,durationMs)=>{status={...status,pending:{id:`pulse-${++count}`,direction,durationMs}};return {id:status.pending.id,status:"queued"}},stopMovement:()=>{stop++;status={...status,pending:null}}};
 const nav=factory({state,route,clock:()=>now,id:()=>"nav-1"});
 check(typeof nav.start==="function","navigation controller missing");
 check(nav.start("GPT",frame,{x:0,y:64,z:1}).status==="active","start");
 nav.tick(frame);check(status.pending.direction==="forward","south facing pulse");
 const pulse=status.pending.id;nav.tick(frame);check(count===1,"no duplicate pulse");
 now+=100;status={...status,pending:null,lastResult:{id:pulse,ok:true}};
 nav.tick(frame);check(count===1,"wait for new position");
 now+=1000;nav.tick({...frame,t:now,position:[0.5,64,1.2]});check(nav.status().last.status==="arrived","arrival measured");
 check(!nav.status().active,"navigation completed");
 const f2={...frame,t:now};check(nav.start("GPT",f2,{x:0,y:64,z:1}).status==="active","restart");
 nav.tick(f2);nav.tick(null);check(nav.status().last.status==="stopped"&&stop===1,"stale cancels pending");
 check(nav.start("GPT",{...f2,rotation:[0,45]},{x:0,y:64,z:1}).error,"requires aligned camera");
 check(nav.start("GPT",{...f2,health:4},{x:0,y:64,z:1}).error,"low health rejected");
 check(nav.start("GPT",f2,{x:0,y:64,z:1}).status==="active","third start");
 nav.cancel("Manual stop");check(nav.status().last.status==="stopped","explicit stop");
}
test('closed-loop navigation, feedback, local stops and alignment',()=>navTests(createNavigator));
