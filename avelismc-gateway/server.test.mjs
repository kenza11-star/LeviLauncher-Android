import test from 'node:test';
import assert from 'node:assert/strict';
import {createState,createGateway} from './server.mjs';
test('offline, consent, single action, delivery and expiry',()=>{
 let time=1000;const s=createState(()=>time,()=> 'one');
 assert.equal(s.status().deviceOnline,false);
 assert.ok(s.enqueue('Claude','forward',100).error);
 s.poll({session:'one',ready:true});s.seen('Claude');
 assert.deepEqual(s.status().clients,['Claude']);
 assert.equal(s.enqueue('Claude','forward',100).id,'one');
 assert.ok(s.enqueue('GPT','left',100).error);
 assert.equal(s.poll({session:'one',ready:true}).action.id,'one');
 assert.equal(s.poll({session:'one',ready:true}).action,null);
 s.poll({session:'one',ready:true,ack:{id:'one',ok:true,message:'Input dispatched'}});
 assert.equal(s.status().lastResult.ok,true);
 time+=6000;assert.equal(s.status().deviceOnline,false);
 s.poll({session:'two',ready:false});assert.ok(s.enqueue('GPT','jump',100).error);
});
test('invalid duration and session change',()=>{
 let time=1000;const s=createState(()=>time,()=> 'one');
 s.poll({session:'a',ready:true});
 assert.ok(s.enqueue('Claude','forward',900).error);
 s.enqueue('Claude','forward',100);s.poll({session:'b',ready:true});
 assert.equal(s.status().lastResult.ok,false);
 assert.equal(s.status().pending,null);
 s.enqueue('Claude','forward',100);time+=4001;assert.equal(s.status().pending,null);
});
test('HTTP authentication and MCP discovery',async()=>{
 const device='d'.repeat(32),ai='a'.repeat(32);
 const {server}=createGateway({deviceToken:device,aiTokens:{Claude:ai},port:0});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const post=(path,token,payload,headers={})=>fetch(url+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token,...headers},body:JSON.stringify(payload)});
 try{
 assert.equal((await post('/mcp','wrong',{})).status,401);
 assert.equal((await post('/mcp',ai,{}, {origin:'https://evil.example'})).status,403);
 assert.equal((await post('/device/poll',ai,{session:'a',ready:true})).status,401);
 const discovery=await post('/mcp',ai,{jsonrpc:'2.0',id:1,method:'tools/list'});
 assert.equal((await discovery.json()).result.tools.length,15);
 assert.equal((await post('/device/poll',device,{session:'a',ready:true})).status,200);
 const action=await post('/mcp',ai,{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'move_player',arguments:{direction:'forward',durationMs:200}}});
 assert.equal(JSON.parse((await action.json()).result.content[0].text).status,'queued');
 assert.ok((await (await post('/device/poll',device,{session:'a',ready:true})).json()).action);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
});

function movementTests(factory) {
 const check=(x,msg)=>{if(!x)throw Error(msg)};
 let time=1000,n=0;const s=factory(()=>time,()=>`m${++n}`);
 check(typeof s.setMovement==="function","continuous movement is missing");
 check(!!s.setMovement("Claude",["forward"]).error,"offline rejected");
 s.poll({session:"a",ready:true});check(!!s.setMovement("Claude",["forward","back"]).error,"opposite directions rejected");
 check(!!s.setMovement("Claude",["sprint","sneak"]).error,"opposite modifiers rejected");
 const a=s.setMovement("Claude",["forward","right","jump","sprint"],{dx:80,dy:-10});
 check(a.status==="active_requested","combined movement accepted");
 let p=s.poll({session:"a",ready:true});check(p.movement.id===a.id&&p.movement.keys.length===4,"hold delivered");
 check(!!s.setMovement("GPT",["left"]).error,"single owner");
 check(!!s.enqueue("Claude","forward",100).error,"legacy action conflict");
 for(let i=0;i<120;i++){time+=450;s.poll({session:"a",ready:true, movementAck:{id:a.id,ok:true,message:"dispatched"}})}
 check(s.status().movement.id===a.id,"movement persists beyond 800ms");
 check(s.status().movementAck.ok,"ack exposed");
 check(s.renewMovement("Claude").status==="renewed","lease renewed");
 time+=500;const b=s.setMovement("Claude",["left","sneak"]);check(b.id!==a.id,"change direction");
 check(s.poll({session:"a",ready:true}).movement.keys.includes("sneak"),"new state");
 s.stopMovement();check(s.poll({session:"a",ready:true}).movement===null,"remote stop");
 s.setMovement("GPT",["forward"]);s.poll({session:"a",ready:false});check(!s.status().movement,"manual stop");
 s.poll({session:"a",ready:true});s.setMovement("Claude",["forward"]);time+=5001;check(!s.status().movement,"device loss");
 s.poll({session:"a",ready:true});s.setMovement("Claude",["forward"]);s.poll({session:"b",ready:true});check(!s.status().movement,"session change");
 s.setMovement("Claude",["forward"]);for(let i=0;i<123;i++){time+=500;s.poll({session:"b",ready:true})};check(!s.status().movement,"idle lease expires");
 check(!!s.setMovement("Claude",["forward"],{dx:999999,dy:0}).error,"invalid look rejected");
}
test('continuous control lifecycle, validation, handoff and expiry',()=>movementTests(createState));

function actionTests(factory){
 let time=1000,n=0;const s=factory(()=>time,()=>`a${++n}`);const assert=(x,m)=>{if(!x)throw Error(m)};
 assert(typeof s.startSequence==="function","sequence missing");
 const steps=[{type:"hotbar",slot:2},{type:"look",dx:15,dy:-20},{type:"mine",durationMs:2500},{type:"wait",durationMs:300},{type:"use",durationMs:100}];
 assert(s.startSequence("GPT",steps).error,"offline rejected");
 s.poll({session:"a",ready:true,sequenceReady:true});
 assert(s.startSequence("GPT",[{type:"hotbar",slot:10}]).error,"invalid slot");
 assert(s.startSequence("GPT",[{type:"command",value:"x"}]).error,"arbitrary commands rejected");
 assert(s.startSequence("GPT",Array(33).fill({type:"wait",durationMs:50})).error,"too many steps");
 const a=s.startSequence("GPT",steps);assert(a.status==="queued","queue accepted");
 assert(s.setMovement("GPT",["forward"]).error,"exclusive movement");assert(s.enqueue("GPT","forward",100).error,"exclusive pulse");assert(s.startSequence("Claude",steps).error,"exclusive sequence");
 let p=s.poll({session:"a",ready:true,sequenceReady:true});assert(p.sequence.steps.length===5,"payload");assert(p.sequence.id===a.id,"id");
 assert(s.poll({session:"a",ready:true,sequenceReady:true}).sequence.id===a.id,"heartbeat retains active plan");
 s.poll({session:"a",ready:true,sequenceReady:true,sequenceAck:{id:a.id,ok:true,completed:5,message:"done"}});
 assert(s.status().lastSequence.ok&&s.status().lastSequence.completed===5,"completion ack");
 const b=s.startSequence("GPT",steps);assert(b.id,"second job");
 s.stopMovement();assert(s.poll({session:"a",ready:true,sequenceReady:true}).sequence===null,"remote stop");
 const c=s.startSequence("GPT",steps);s.poll({session:"a",ready:false,sequenceReady:false});assert(!s.status().sequence,"manual cancellation");
 s.poll({session:"a",ready:true,sequenceReady:true});s.startSequence("GPT",steps);time+=5001;assert(!s.status().sequence,"offline cancellation");
 s.poll({session:"a",ready:true,sequenceReady:true});s.startSequence("GPT",steps);s.poll({session:"b",ready:true,sequenceReady:true});assert(!s.status().sequence,"session cancellation");
 s.poll({session:"b",ready:true,sequenceReady:false});assert(s.startSequence("GPT",steps).error,"native unavailable");
}
test('sequence lifecycle and mutual exclusion',()=>actionTests(createState));
