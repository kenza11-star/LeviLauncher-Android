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
 assert.equal((await discovery.json()).result.tools.length,2);
 assert.equal((await post('/device/poll',device,{session:'a',ready:true})).status,200);
 const action=await post('/mcp',ai,{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'move_player',arguments:{direction:'forward',durationMs:200}}});
 assert.equal(JSON.parse((await action.json()).result.content[0].text).status,'queued');
 assert.ok((await (await post('/device/poll',device,{session:'a',ready:true})).json()).action);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
});
