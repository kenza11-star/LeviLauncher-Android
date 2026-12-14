import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {AvelisGateway,sqlStorage} from './worker.mjs';
import worker from './worker.mjs';
const device='d'.repeat(40),ai='a'.repeat(40),env={AVELIS_DEVICE_TOKEN:device,AVELIS_AI_TOKENS:JSON.stringify({GPT:ai})};
const post=(path,token,data)=>new Request('https://test.example'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(data)});
const rpc=(name,args={})=>post('/mcp',ai,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
const result=async r=>JSON.parse((await r.json()).result.content[0].text);
test('Cloudflare adapter: SQLite persistence, auth, 42 tools, no input replay after restart',async()=>{
 const db=new DatabaseSync(':memory:');
 const ctx={storage:{sql:{exec(sql,...args){const p=db.prepare(sql);return sql.startsWith('SELECT')?p.all(...args):(p.run(...args),[])}}}};
 try{
  let object=new AvelisGateway(ctx,env);
  assert.equal((await object.fetch(post('/mcp','wrong',{}))).status,401);
  assert.equal((await object.fetch(post('/device/poll',ai,{session:'one',ready:true}))).status,401);
  const list=await object.fetch(post('/mcp',ai,{jsonrpc:'2.0',id:1,method:'tools/list'}));assert.equal((await list.json()).result.tools.length,42);
  assert.equal((await result(await object.fetch(rpc('save_memory',{key:'home',value:'River'})))).value,'River');
  await object.fetch(post('/device/poll',device,{session:'one',ready:true}));
  assert.equal((await result(await object.fetch(rpc('move_player',{direction:'forward',durationMs:100})))).status,'queued');
  object=new AvelisGateway(ctx,env);
  assert.equal((await result(await object.fetch(rpc('list_memory')))).notes[0].value,'River');
  assert.equal((await result(await object.fetch(rpc('get_status')))).deviceOnline,false);
  const poll=await object.fetch(post('/device/poll',device,{session:'one',ready:true}));assert.equal((await poll.json()).action,null);
  assert.equal((await object.fetch(post('/mcp',ai,{x:'x'.repeat(17000)}))).status,413);
 }finally{db.close()}
});
test('edge health, missing configuration and binding dispatch',async()=>{
 assert.equal((await worker.fetch(new Request('https://test.example/health'),{})).status,200);
 assert.equal((await worker.fetch(post('/mcp',ai,{}),{})).status,503);
 const bound={...env,AVELIS_GATEWAY:{idFromName:name=>name,get:id=>({fetch:async()=>Response.json({id})})}};
 assert.equal((await (await worker.fetch(post('/mcp',ai,{}),bound)).json()).id,'single-device-v1');
});

import {credentials} from './gateway-core.mjs';
function authChecks(fn){const d='d'.repeat(40),m='m'.repeat(40),a='a'.repeat(40);const ck=(x,msg)=>{if(!x)throw Error(msg)};ck(fn({deviceToken:d,mcpToken:m})[0][0]==='Universal','universal only');ck(fn({deviceToken:d,aiTokens:{GPT:a}})[0][0]==='GPT','legacy');ck(fn({deviceToken:d,aiTokens:{GPT:a},mcpToken:m}).length===2,'both');for(const p of [{deviceToken:d},{deviceToken:d,mcpToken:d},{deviceToken:d,mcpToken:'short'},{deviceToken:d,aiTokens:{GPT:m},mcpToken:m},{deviceToken:d,aiTokens:{Universal:a},mcpToken:m}]){let rejected=false;try{fn(p)}catch{rejected=true}ck(rejected,'invalid credentials rejected')}}
test('universal token credential validation',()=>authChecks(credentials));
test('universal token alone supports MCP, not device control',async()=>{
 const db=new DatabaseSync(':memory:');const ctx={storage:{sql:{exec(sql,...args){const p=db.prepare(sql);return sql.startsWith('SELECT')?p.all(...args):(p.run(...args),[])}}}};
 const universal={AVELIS_DEVICE_TOKEN:device,AVELIS_MCP_TOKEN:ai};
 try{const obj=new AvelisGateway(ctx,universal);const health=await worker.fetch(new Request('https://test.example/health'),universal);assert.equal((await health.json()).configured,true);const list=await obj.fetch(post('/mcp',ai,{jsonrpc:'2.0',id:1,method:'tools/list'}));assert.equal((await list.json()).result.tools.length,42);assert.equal((await obj.fetch(post('/mcp',device,{}))).status,401);assert.equal((await obj.fetch(post('/device/poll',ai,{session:'test',ready:true}))).status,401);assert.equal((await obj.fetch(post('/mcp','wrong',{}))).status,401);assert.equal((await (await worker.fetch(new Request('https://test.example/health'),{...universal,AVELIS_MCP_TOKEN:device})).json()).configured,false)}finally{db.close()}
});

test('explicit no-auth mode: anonymous gameplay tools, private data protected, device authentication retained',async()=>{
 const db=new DatabaseSync(':memory:');
 const ctx={storage:{sql:{exec(sql,...args){const p=db.prepare(sql);return sql.startsWith('SELECT')?p.all(...args):(p.run(...args),[])}}}};
 const open={AVELIS_DEVICE_TOKEN:device,AVELIS_MCP_TOKEN:ai,AVELIS_NO_AUTH:'true'};
 const anon=(path,data,headers={})=>new Request('https://test.example'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
 const list={jsonrpc:'2.0',id:1,method:'tools/list'};
 const call=(name,args={})=>({jsonrpc:'2.0',id:2,method:'tools/call',params:{name,arguments:args}});
 try{
  const obj=new AvelisGateway(ctx,open);
  const bound={...open,AVELIS_GATEWAY:{idFromName:name=>name,get:()=>obj}};
  const edge=req=>worker.fetch(req,bound);
  const names=(await (await edge(anon('/mcp',list))).json()).result.tools.map(x=>x.name);
  assert.equal(names.length,25);
  assert.ok(names.includes('move_player'));assert.ok(names.includes('get_world_state'));assert.ok(!names.includes('get_screenshot'));
  for(const name of ['request_screenshot','get_screenshot','list_memory','save_memory','list_tasks','gui_click','get_checkpoints']){
   assert.equal((await (await edge(anon('/mcp',call(name)))).json()).error.code,-32602);
  }
  assert.equal((await edge(anon('/device/poll',{session:'one',ready:true}))).status,401);
  assert.equal((await edge(anon('/mcp',list,{Authorization:'Bearer wrong'}))).status,401);
  const off=await result(await edge(anon('/mcp',call('move_player',{direction:'forward',durationMs:100}))));assert.notEqual(off.status,'queued');
  await obj.fetch(post('/device/poll',device,{session:'one',ready:true}));
  assert.equal((await result(await edge(anon('/mcp',call('move_player',{direction:'forward',durationMs:100}))))).status,'queued');
  assert.equal((await (await obj.fetch(post('/mcp',ai,list))).json()).result.tools.length,42);
  assert.equal((await (await edge(anon('/mcp',call('get_capabilities')))).json()).result.content[0].type,'text');
  const publicHealth=await worker.fetch(new Request('https://test.example/health'),{AVELIS_DEVICE_TOKEN:device,AVELIS_NO_AUTH:'true'});
  assert.equal((await publicHealth.json()).configured,true);
  assert.equal((await worker.fetch(anon('/mcp',list),{...bound,AVELIS_NO_AUTH:'false'})).status,401);
 }finally{db.close()}
});
