import crypto from 'node:crypto';
import {createVision} from './vision.mjs';
import {validate,route,craft,next} from './world.mjs';
import {createNavigator} from './navigation.mjs';
import {recipeChain,blueprint,createMemory} from './planner.mjs';
import {createGui,inventoryChecks} from './gui.mjs';
import {createSurvival} from './survival.mjs';
import {inspectBlueprint,createBuilder} from './building.mjs';
import {createLedger} from './ledger.mjs';
import {createFrameCache,pollInterval} from './transport.mjs';
export function normalizeSteps(steps){
 if(!Array.isArray(steps)||!steps.length||steps.length>32)return null;
 let total=0,out=[];
 const keysAllowed=["forward","back","left","right","jump","sprint","sneak"];
 for(const s of steps){
  if(!s||typeof s!=="object"||Array.isArray(s))return null;
  if(s.type==="hotbar"){if(!Number.isInteger(s.slot)||s.slot<1||s.slot>9)return null;out.push({type:s.type,slot:s.slot});total+=100}
  else if(s.type==="look"){if(!Number.isFinite(s.dx)||!Number.isFinite(s.dy)||Math.abs(s.dx)>1200||Math.abs(s.dy)>1200)return null;out.push({type:s.type,dx:s.dx,dy:s.dy});total+=100}
  else if(["move","mine","use","wait"].includes(s.type)){
   if(!Number.isInteger(s.durationMs)||s.durationMs<50||s.durationMs>10000)return null;
   const step={type:s.type,durationMs:s.durationMs};
   if(s.type==="move"){
    if(!Array.isArray(s.keys)||!s.keys.length||s.keys.length>7||new Set(s.keys).size!==s.keys.length||s.keys.some(k=>!keysAllowed.includes(k))||[["forward","back"],["left","right"],["sprint","sneak"]].some(pair=>pair.every(k=>s.keys.includes(k))))return null;
    step.keys=[...s.keys];
   }
   out.push(step);total+=s.durationMs;
  }else return null;
  if(total>60000)return null;
 }
 return {steps:out,total};
}
export function createState(clock=Date.now,id=()=>crypto.randomUUID()){
 let lastPoll=null,session=null,ready=false,pending=null,lastResult=null,movement=null,movementAck=null,sequence=null,lastSequence=null,sequenceReady=false;
 const clients=new Map(), keysAllowed=["forward","back","left","right","jump","sprint","sneak"];
 const online=()=>lastPoll!==null&&clock()-lastPoll<5000;
 const clearMovement=()=>{movement=null;movementAck=null};
 function cancelSequence(message){if(sequence){lastSequence={id:sequence.id,ok:false,message};sequence=null}}
 function expire(){
  if(pending&&clock()>=pending.expires){lastResult={id:pending.id,ok:false,message:"Expired without device acknowledgment"};pending=null}
  if(movement&&(!online()||clock()>=movement.expires||!ready))clearMovement();
  if(sequence&&(!online()||clock()>=sequence.expires||!ready||!sequenceReady))cancelSequence("Sequence expired or device unavailable");
 }
 function available(){return online()&&ready}
 return {
  seen(name){clients.set(name,clock());},
  status(){expire();return {deviceOnline:online(),ready:available(),sequenceReady:available()&&sequenceReady,clients:[...clients].filter(([,t])=>clock()-t<30000).map(([n])=>n),pending:pending?{id:pending.id,client:pending.client,direction:pending.direction}:null,lastResult,movement:movement?{id:movement.id,client:movement.client,keys:movement.keys,leaseRemainingMs:Math.max(0,movement.expires-clock())}:null,movementAck,sequence:sequence?{id:sequence.id,client:sequence.client,steps:sequence.steps.length}:null,lastSequence};},
  enqueue(client,direction,durationMs){expire();if(!available())return {error:"Device unavailable or manual control"};if(pending||movement||sequence)return {error:"Another action is active"};if(!["forward","back","left","right","jump"].includes(direction)||!Number.isInteger(durationMs)||durationMs<80||durationMs>800)return {error:"Invalid movement"};pending={id:id(),client,direction,durationMs,expires:clock()+4000,delivered:false};return {id:pending.id,status:"queued",message:"Not yet executed; query get_status for acknowledgment."};},
  setMovement(client,keys,look=null){
   expire();if(!available())return {error:"Device unavailable or manual control"};
   if(pending||sequence||movement&&movement.client!==client)return {error:"Another controller owns the input"};
   if(!Array.isArray(keys)||keys.length>7||new Set(keys).size!==keys.length||keys.some(k=>!keysAllowed.includes(k))||[["forward","back"],["left","right"],["sprint","sneak"]].some(pair=>pair.every(k=>keys.includes(k))))return {error:"Invalid movement keys"};
   if(look!==null&&(!look||typeof look!=="object"||!Number.isFinite(look.dx)||!Number.isFinite(look.dy)||Math.abs(look.dx)>1200||Math.abs(look.dy)>1200))return {error:"Invalid camera delta"};
   if(!keys.length&&!look){clearMovement();return {status:"stopped"}}
   movement={id:id(),client,keys:[...keys],look:look===null?null:{dx:look.dx,dy:look.dy},expires:clock()+60000};movementAck=null;
   return {id:movement.id,status:"active_requested",leaseMs:60000,message:"Requested input, not verified gameplay. Renew before expiry or stop."};
  },
  renewMovement(client){expire();if(!movement||movement.client!==client||!available())return {error:"No active movement owned by this client"};movement.expires=clock()+60000;return {id:movement.id,status:"renewed",leaseMs:60000};},
  startSequence(client,steps){expire();if(!available()||!sequenceReady)return {error:"Game input unavailable; enable Pojav Controls and grant control"};if(pending||movement||sequence)return {error:"Another action is active"};const plan=normalizeSteps(steps);if(!plan)return {error:"Invalid sequence"};sequence={id:id(),client,steps:plan.steps,expires:clock()+plan.total+10000};lastSequence=null;return {id:sequence.id,status:"queued",steps:plan.steps.length,message:"Check get_status for input acknowledgment; world outcomes are not verified."};},
  stopMovement(){clearMovement();cancelSequence("Stop requested");if(pending){lastResult={id:pending.id,ok:false,message:"Stop requested"};pending=null}return {status:"stop_requested",message:"The device releases inputs on its next poll."};},
  poll(body){expire();if(session!==body.session){if(pending)lastResult={id:pending.id,ok:false,message:"Device session changed"};pending=null;clearMovement();cancelSequence("Device session changed");session=body.session}
   lastPoll=clock();ready=body.ready===true;sequenceReady=body.sequenceReady===true;
   if(pending&&pending.delivered&&body.ack?.id===pending.id){lastResult={id:pending.id,ok:body.ack.ok===true,message:String(body.ack.message??"").slice(0,160)};pending=null}
   if(!ready){if(pending){lastResult={id:pending.id,ok:false,message:"Local control disabled"};pending=null}clearMovement()}
   if(!ready||!sequenceReady)cancelSequence("Local control disabled");
   if(sequence&&body.sequenceAck?.id===sequence.id){const ack=body.sequenceAck;lastSequence={id:sequence.id,ok:ack.ok===true&&ack.completed===sequence.steps.length,completed:Number.isInteger(ack.completed)?Math.max(0,Math.min(sequence.steps.length,ack.completed)):0,message:String(ack.message??"").slice(0,160)};sequence=null}
   if(movement&&body.movementAck?.id===movement.id){movementAck={id:movement.id,ok:body.movementAck.ok===true,message:String(body.movementAck.message??"").slice(0,160)};if(!movementAck.ok){movement=null}}
   let action=null;if(pending&&!pending.delivered){pending.delivered=true;action={id:pending.id,client:pending.client,direction:pending.direction,durationMs:pending.durationMs}}
   return {action,movement:movement?{id:movement.id,client:movement.client,keys:movement.keys,look:movement.look,leaseRemainingMs:Math.max(0,movement.expires-clock())}:null,sequence:sequence?{id:sequence.id,client:sequence.client,steps:sequence.steps,remainingMs:Math.max(0,sequence.expires-clock())}:null,clients:this.status().clients};
  }
 };
}

export function credentials({deviceToken,aiTokens={},mcpToken,allowAnonymous=false}){
 if(typeof deviceToken!=='string'||deviceToken.length<32||!aiTokens||typeof aiTokens!=='object'||Array.isArray(aiTokens))throw Error('Set device token and MCP credentials');
 const entries=Object.entries(aiTokens);
 if(mcpToken!==undefined){if(Object.hasOwn(aiTokens,'Universal'))throw Error('Universal is reserved');entries.push(['Universal',mcpToken])}
 if((!allowAnonymous&&!entries.length)||entries.length>12||entries.some(([name,token])=>name==='Anonymous'||!/^[-A-Za-z0-9_ ]{1,24}$/.test(name)||typeof token!=='string'||token.length<32)||new Set([deviceToken,...entries.map(([,t])=>t)]).size!==entries.length+1)throw Error('Use distinct tokens of at least 32 characters and short AI names');
 return entries;
}
export function createGatewayCore({deviceToken,aiTokens,mcpToken,allowAnonymous=false,storage={},persistent=false}){
 const entries=credentials({deviceToken,aiTokens,mcpToken,allowAnonymous});
 const state=createState();
 const vision=createVision();
 const frames=createFrameCache(validate);
 let worldSession=null;
 const currentWorld=()=>vision.status().visionReady?frames.get():null;
 const navigator=createNavigator({state,route});
 const memory=createMemory();
 const gui=createGui(),checks=inventoryChecks();
 const survival=createSurvival({state,navigator,route});
 const builder=createBuilder({state,inspect:inspectBlueprint});
 const ledger=createLedger(storage);
 const checkpointOwners=new Map();let wasReady=false,ledgerError=null;
 function checkpoint(kind,engine){
  const {active,last}=engine.status();
  if(active){checkpointOwners.set(kind,{id:active.id,owner:active.owner});const r=ledger.record(active.owner,kind,active,null);if(r.error)ledgerError=r.error}
  else {const previous=checkpointOwners.get(kind);if(previous){const r=ledger.record(previous.owner,kind,null,last?.id===previous.id?last:{id:previous.id,status:'stopped'});if(r.error)ledgerError=r.error;else checkpointOwners.delete(kind)}}
 }
 function syncLedger(ready){
  checkpoint('navigation',navigator);checkpoint('survival',survival);checkpoint('building',builder);checkpoint('gui',gui);
  if(wasReady&&!ready&&!gui.status().active){const r=ledger.interrupt('disconnect');if(r.error)ledgerError=r.error}
  wasReady=ready||!!gui.status().active;
 }
 const equal=(a,b)=>{const x=crypto.createHash('sha256').update(a).digest(),y=crypto.createHash('sha256').update(b).digest();return crypto.timingSafeEqual(x,y)};
 const tools=[
 {name:'get_status',description:'Read device heartbeat, control mode, recent AI clients and last acknowledged action. Does not read Minecraft world geometry.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'move_player',description:'Queue a short movement input in the user-authorized private game. Check get_status for acknowledgment; it does not confirm player position.',inputSchema:{type:'object',properties:{direction:{type:'string',enum:['forward','back','left','right','jump']},durationMs:{type:'integer',minimum:80,maximum:800}},required:['direction','durationMs'],additionalProperties:false}},
 {name:'set_movement',description:'Replace the held movement keys, optionally apply a one-time relative camera delta. Movement continues while the device is ready and the renewable 60-second lease remains valid. Camera delta uses native input units, not degrees. Default Minecraft key bindings apply.',inputSchema:{type:'object',properties:{keys:{type:'array',items:{type:'string',enum:['forward','back','left','right','jump','sprint','sneak']},uniqueItems:true,maxItems:7},look:{type:'object',properties:{dx:{type:'number',minimum:-1200,maximum:1200},dy:{type:'number',minimum:-1200,maximum:1200}},required:['dx','dy'],additionalProperties:false}},required:['keys'],additionalProperties:false}},
 {name:'renew_movement',description:'Renew the current controller lease for 60 seconds. No total movement duration limit.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'stop_movement',description:'Request release of all AI-held movement keys and cancel queued pulse input.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'request_screenshot',description:'Request a single JPEG of the game rendering surface when the user has enabled gameplay vision. Poll get_screenshot with the returned ID.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'get_screenshot',description:'Retrieve your requested gameplay image once. Returns pending until the device responds. No full-device screen capture.',inputSchema:{type:'object',properties:{id:{type:'string',maxLength:80}},required:['id'],additionalProperties:false}},
 {name:'run_actions',description:'Execute a bounded sequence in private gameplay. Native Pojav Controls required. Mine/use operate on the crosshair target, not coordinates. Use screenshots to verify outcomes. Stops on menus, manual takeover or lost connection.',inputSchema:{type:'object',properties:{steps:{type:'array',minItems:1,maxItems:32,items:{type:'object',properties:{type:{type:'string',enum:['hotbar','look','move','mine','use','wait']},slot:{type:'integer',minimum:1,maximum:9},dx:{type:'number',minimum:-1200,maximum:1200},dy:{type:'number',minimum:-1200,maximum:1200},durationMs:{type:'integer',minimum:50,maximum:10000},keys:{type:'array',items:{type:'string',enum:['forward','back','left','right','jump','sprint','sneak']}}},required:['type'],additionalProperties:false}}},required:['steps'],additionalProperties:false}},
 {name:'get_world_state',description:'Fresh opt-in single-player Script API telemetry: position, rotation, dimension, health, inventory, observed local grid. Requires the Avelis telemetry behavior pack and Content Log File.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'get_inventory',description:'Read occupied main inventory slots, item identifiers and counts from live telemetry. Does not include armor or offhand.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'plan_navigation',description:'Find a shortest route through observed same-height walkable cells, avoiding unknown and blocked cells. Returns route, not movement.',inputSchema:{type:'object',properties:{x:{type:'integer'},y:{type:'integer'},z:{type:'integer'}},required:['x','y','z'],additionalProperties:false}},
 {name:'navigate_to',description:'Experimental closed-loop navigation to an observed same-height target within the local grid. Requires current cardinal camera yaw, fresh telemetry and control. Uses small input pulses and verifies position after each acknowledgment. Stops on missing telemetry, obstacles, low health, stuck input or timeout.',inputSchema:{type:'object',properties:{x:{type:'integer'},y:{type:'integer'},z:{type:'integer'}},required:['x','y','z'],additionalProperties:false}},
 {name:'plan_crafting',description:'Calculate materials for a small supported recipe set without changing inventory. Requires actual Minecraft crafting UI for execution.',inputSchema:{type:'object',properties:{item:{type:'string'},count:{type:'integer',minimum:1,maximum:64}},required:['item','count'],additionalProperties:false}},
 {name:'survival_next_goal',description:'Choose next advisory survival goal from live health and inventory. Does not start autonomous movement.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'plan_recipe_chain',description:'Plan supported multistage vanilla recipes and missing materials; no crafting execution.',inputSchema:{type:'object',properties:{item:{type:'string'},count:{type:'integer',minimum:1,maximum:64}},required:['item','count'],additionalProperties:false}},
 {name:'plan_shelter',description:'Generate a bounded shelter blueprint, including floor, roof and entrance. No block placement.',inputSchema:{type:'object',properties:{x:{type:'integer'},y:{type:'integer'},z:{type:'integer'},width:{type:'integer',minimum:5,maximum:12},depth:{type:'integer',minimum:5,maximum:12},height:{type:'integer',minimum:3,maximum:6},block:{type:'string'}},required:['x','y','z','width','depth','height','block'],additionalProperties:false}},
 {name:'save_waypoint',description:'Save current observed position in owner-only session memory.',inputSchema:{type:'object',properties:{label:{type:'string',maxLength:40}},required:['label'],additionalProperties:false}},
 {name:'list_waypoints',description:'List your session waypoints while telemetry is authorized.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'delete_waypoint',description:'Delete your waypoint.',inputSchema:{type:'object',properties:{label:{type:'string',maxLength:40}},required:['label'],additionalProperties:false}},
{"name":"open_gui","description":"Open inventory or aimed container in locally authorized private gameplay","inputSchema":{"type":"object","properties":{"type":{"type":"string","enum":["inventory","interact"]}},"required":["type"],"additionalProperties":false}},
{"name":"gui_click","description":"Click normalized coordinates from fresh retrieved GUI screenshot","inputSchema":{"type":"object","properties":{"captureId":{"type":"string"},"x":{"type":"number","minimum":0,"exclusiveMaximum":1},"y":{"type":"number","minimum":0,"exclusiveMaximum":1}},"required":["captureId","x","y"],"additionalProperties":false}},
{"name":"close_gui","description":"Close current GUI","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"begin_inventory_check","description":"Record item count baseline","inputSchema":{"type":"object","properties":{"item":{"type":"string"},"count":{"type":"integer","minimum":1,"maximum":256}},"required":["item","count"],"additionalProperties":false}},
{"name":"verify_inventory_change","description":"Compare fresh inventory with baseline","inputSchema":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"],"additionalProperties":false}},
 {name:'start_survival',description:'Start bounded experimental private-world survival loop. Can gather aimed oak logs, use supported hotbar food when aiming into open space, and explore observed flat cells. Stops rather than guessing; crafting/building still need AI-guided tools.',inputSchema:{type:'object',properties:{goal:{type:'string',enum:['auto','wood','eat','explore']},count:{type:'integer',minimum:1,maximum:16}},required:['goal'],additionalProperties:false}},
 {name:'stop_survival',description:'Stop current survival loop and release its inputs.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'get_survival_status',description:'Read active survival task and last observed outcome.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
{"name":"inspect_blueprint","description":"Inspect shelter material and observed matching, empty, blocked and unknown blocks","inputSchema":{"type":"object","properties":{"x":{"type":"integer"},"y":{"type":"integer"},"z":{"type":"integer"},"width":{"type":"integer","minimum":5,"maximum":12},"depth":{"type":"integer","minimum":5,"maximum":12},"height":{"type":"integer","minimum":3,"maximum":6},"block":{"type":"string"}},"required":["x","y","z","width","depth","height","block"],"additionalProperties":false}},
{"name":"start_build","description":"Start experimental shelter placement loop using currently aimed support and observed empty target","inputSchema":{"type":"object","properties":{"x":{"type":"integer"},"y":{"type":"integer"},"z":{"type":"integer"},"width":{"type":"integer","minimum":5,"maximum":12},"depth":{"type":"integer","minimum":5,"maximum":12},"height":{"type":"integer","minimum":3,"maximum":6},"block":{"type":"string"}},"required":["x","y","z","width","depth","height","block"],"additionalProperties":false}},
{"name":"get_build_status","description":"Read observed build progress","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"stop_build","description":"Cancel active build","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"queue_task","description":"Add a shared task description; no automatic execution","inputSchema":{"type":"object","properties":{"title":{"type":"string","maxLength":160}},"required":["title"],"additionalProperties":false}},
{"name":"list_tasks","description":"List shared task queue","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"claim_task","description":"Claim queued or interrupted task with current local control consent","inputSchema":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"],"additionalProperties":false}},
{"name":"update_task","description":"Report done, release or cancel your task; reported status is not verified gameplay","inputSchema":{"type":"object","properties":{"id":{"type":"string"},"status":{"type":"string","enum":["done","queued","cancelled"]}},"required":["id","status"],"additionalProperties":false}},
{"name":"purge_tasks","description":"Delete finished tasks created by you","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"save_memory","description":"Store owner-private gameplay note; do not store secrets","inputSchema":{"type":"object","properties":{"key":{"type":"string","maxLength":40},"value":{"type":"string","maxLength":400}},"required":["key","value"],"additionalProperties":false}},
{"name":"list_memory","description":"Read your private notes","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"delete_memory","description":"Delete a private note","inputSchema":{"type":"object","properties":{"key":{"type":"string"}},"required":["key"],"additionalProperties":false}},
{"name":"get_checkpoints","description":"Read your recent observed engine progress; restart never resumes input automatically","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
{"name":"get_capabilities","description":"Compact version, tool count and schema fingerprint for client-side cache","inputSchema":{"type":"object","properties":{},"required":[],"additionalProperties":false}},
 {name:'get_hotbar',description:'Read nine native hotbar stack counts when the existing launcher hotbar tracking module is active and observation consent is enabled. No item IDs, full inventory or coordinates.',inputSchema:{type:'object',properties:{},additionalProperties:false}}
 ];
 const publicTools=tools.filter(t=>new Set(["get_status","get_capabilities","move_player","set_movement","renew_movement","stop_movement","run_actions","get_world_state","get_inventory","get_hotbar","plan_navigation","navigate_to","plan_crafting","survival_next_goal","plan_recipe_chain","plan_shelter","start_survival","stop_survival","get_survival_status","inspect_blueprint","start_build","get_build_status","stop_build","begin_inventory_check","verify_inventory_change"]).has(t.name));
 const publicNames=new Set(publicTools.map(t=>t.name));
 const schemaHash=crypto.createHash('sha256').update(JSON.stringify(tools)).digest('hex');
 const publicHash=crypto.createHash('sha256').update(JSON.stringify(publicTools)).digest('hex');
 const versions=['2025-03-26','2025-06-18','2025-11-25'];
 function sweep(){
  if(state.status().deviceOnline)return;
  state.stopMovement();builder.cancel('Device offline');survival.cancel('Device offline');navigator.cancel('Device offline');gui.cancel('Device offline');frames.clear();syncLedger(false);
 }
 async function handle(request){
  const send=(code,data,extra={})=>new Response(data===undefined?null:JSON.stringify(data),{status:code,headers:{'Cache-Control':'no-store',...(data===undefined?{}:{'Content-Type':'application/json'}),...extra}});
  try{
   const url=new URL(request.url),pathname=url.pathname;
   if(request.headers.has('origin'))return send(403,{error:'Browser origins are not supported'});
   if(!['/mcp','/device/poll'].includes(pathname)||url.search)return send(404,{error:'Not found'});
   const token=String(request.headers.get('authorization')??'').replace(/^Bearer /,'');
   const anonymous=allowAnonymous&&pathname==='/mcp'&&!request.headers.has('authorization');
   const ai=anonymous?'Anonymous':entries.find(([,secret])=>equal(token,secret))?.[0];
   if(pathname==='/mcp'&&!ai||pathname==='/device/poll'&&!equal(token,deviceToken))return send(401,{error:'Unauthorized'});
   if(request.method!=='POST')return send(405,undefined,{'Allow':'POST'});
   if(!String(request.headers.get('content-type')??'').startsWith('application/json'))return send(415,{error:'JSON required'});
   if(pathname==='/mcp'&&request.headers.has('mcp-protocol-version')&&!versions.includes(request.headers.get('mcp-protocol-version')))return send(400,{error:'Unsupported protocol version'});
   const limit=pathname==='/device/poll'?365000:16384;
   if(Number(request.headers.get('content-length'))>limit)return send(413,{error:'Body too large'});
   const reader=request.body?.getReader(),chunks=[];let size=0;
   if(reader){try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});return send(413,{error:'Body too large'})}chunks.push(value)}}finally{reader.releaseLock()}}
   const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}
   const body=new TextDecoder().decode(bytes);
   sweep();
 let m;try{m=JSON.parse(body)}catch{return send(400,{error:'Invalid JSON'})}
 if(!m||typeof m!=='object'||Array.isArray(m))return send(400,{error:'Object required'});
 if(pathname==='/device/poll'){
  if(typeof m.session!=='string'||m.session.length>80||typeof m.ready!=='boolean')return send(400,{error:'Invalid device state'});
  const o=m.observation;
  if(worldSession!==m.session){if(worldSession!==null){const r=ledger.interrupt('session changed');if(r.error)ledgerError=r.error;checkpointOwners.clear();wasReady=false}builder.cancel("Device session changed");survival.cancel("Device session changed");navigator.cancel("Device session changed");gui.cancel("Device session changed");checks.clear();memory.clear();frames.clear();worldSession=m.session}
  const gp=gui.poll(m),gs=gui.status();
  const hud=o?.hud===true&&o.menu===false&&o.textInput===false;
  const menu=gs.active?.phase==='menu'&&m.guiMode==='menu'&&o?.gui===true&&o.hud===false&&o.menu===true&&o.textInput===false;
  const visionReady=m.visionReady===true&&(hud||menu);
  frames.receive(m,hud&&visionReady);
  const capture=vision.poll({...m,visionReady,observation:{...o,gui:!!menu}});
  const reply=state.poll({...m,ready:m.ready&&!gs.active,sequenceReady:m.sequenceReady&&!gs.active});
  navigator.tick(currentWorld());survival.tick(currentWorld());builder.tick(currentWorld());const active=state.status();syncLedger(active.ready);
  const busy=!!(active.pending||active.movement||active.sequence||capture||vision.status().capturePending||navigator.status().active||survival.status().active||builder.status().active||gs.active||gp.action);
  const pollAfterMs=pollInterval({busy,armed:m.ready===true,viewing:visionReady,clients:active.clients.length});
  return send(200,{...reply,action:reply.action&&active.pending?.id===reply.action.id?reply.action:null,sequence:reply.sequence&&active.sequence?.id===reply.sequence.id?reply.sequence:null,capture,navigation:navigator.status().active,survival:survival.status().active,building:builder.status().active,guiAction:gp.action,guiLease:gp.lease, worldAck:frames.ack(),pollAfterMs, dashboard:ledger.summary(m.dashboard===true), persistence:persistent, ledgerError:!!ledgerError});
 }
 if(m.jsonrpc!=='2.0'||typeof m.method!=='string')return send(400,{error:'Invalid JSON-RPC'});
 state.seen(ai);
 if(!Object.hasOwn(m,'id'))return send(202);
 const reply=result=>send(200,{jsonrpc:'2.0',id:m.id,result});
 const fail=(code,message)=>send(200,{jsonrpc:'2.0',id:m.id,error:{code,message}});
 switch(m.method){
 case 'initialize':return reply({protocolVersion:versions.includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'AvelisMC',version:'0.17.0'},instructions:'Use only a locally authorized private Minecraft world. A queued action is not a confirmed action.'});
 case 'ping':return reply({});
 case 'tools/list':return reply({tools:anonymous?publicTools:tools});
 case 'tools/call':{
 const name=m.params?.name,args=m.params?.arguments??{};
 if(anonymous&&!publicNames.has(name))return fail(-32602,'Tool requires authenticated access or is unavailable');
 if(!args||typeof args!=='object'||Array.isArray(args))return fail(-32602,'Invalid arguments');
 let result;
 if(name==='get_status'&&anonymous){const s=state.status();result={deviceOnline:s.deviceOnline,ready:s.ready,worldTelemetryReady:!!currentWorld(),mode:'anonymous'}}
 else if(name==='get_status')result={...state.status(),...vision.status(),worldTelemetryReady:!!currentWorld(),navigation:navigator.status(),gui:gui.status(),survival:survival.status(),building:builder.status(),ledger:{persistent:persistent,error:ledgerError}};
 else if(name==='get_capabilities')result={version:'0.17.0',toolCount:anonymous?publicTools.length:tools.length,schemaHash:anonymous?publicHash:schemaHash,persistence:persistent};
 else if(name==='queue_task')result=ledger.add(ai,args.title);
 else if(name==='list_tasks')result={tasks:ledger.list()};
 else if(name==='claim_task')result=ledger.claim(ai,args.id,state.status().ready&&!!currentWorld());
 else if(name==='update_task')result=ledger.update(ai,args.id,args.status);
 else if(name==='purge_tasks')result=ledger.purge(ai);
 else if(name==='save_memory')result=ledger.note(ai,args.key,args.value);
 else if(name==='list_memory')result={notes:ledger.notes(ai)};
 else if(name==='delete_memory')result=ledger.deleteNote(ai,args.key);
 else if(name==='get_checkpoints')result={checkpoints:ledger.history(ai),persistent:persistent,error:ledgerError};
 else if(name==='get_build_status')result=builder.status();
 else if(name==='stop_build'){builder.cancel();result={status:'stop_requested'}}
 else if(name==='inspect_blueprint')result=inspectBlueprint(currentWorld(),blueprint(args));
 else if(name==='start_build')result=gui.status().active||navigator.status().active||survival.status().active?{error:'Another task owns input'}:builder.start(ai,currentWorld(),blueprint(args));
 else if(builder.status().active&&['start_survival','open_gui','navigate_to','move_player','set_movement','renew_movement','run_actions'].includes(name))result={error:'Building owns input; stop_build first'};
 else if(name==='get_survival_status')result=survival.status();
 else if(name==='stop_survival'){survival.cancel();result={status:'stop_requested'}}
 else if(name==='start_survival')result=gui.status().active?{error:'Close GUI first'}:survival.start(ai,currentWorld(),args.goal,args.count??1);
 else if(survival.status().active&&['open_gui','navigate_to','move_player','set_movement','renew_movement','run_actions'].includes(name))result={error:'Survival owns input; stop_survival first'};
 else if(name==='open_gui'){const a=state.status();result=gui.start(ai,args.type,!a.pending&&!a.movement&&!a.sequence&&!navigator.status().active&&a.ready)}
 else if(name==='gui_click')result=gui.tap(ai,args.captureId,args.x,args.y);
 else if(name==='close_gui')result=gui.close(ai);
 else if(name==='begin_inventory_check')result=checks.begin(ai,currentWorld(),args.item,args.count);
 else if(name==='verify_inventory_change')result=checks.verify(ai,currentWorld(),args.id);
 else if(gui.status().active&&['navigate_to','move_player','set_movement','renew_movement','run_actions'].includes(name))result={error:'GUI owns input; close_gui or stop_movement first'};
 else if(name==='navigate_to')result=navigator.start(ai,currentWorld(),{x:args.x,y:args.y,z:args.z});
 else if(name==='plan_shelter')result=blueprint(args);
 else if(name==='delete_waypoint')result=memory.remove(ai,args.label);
 else if(['save_waypoint','list_waypoints','plan_recipe_chain'].includes(name)){
  const f=currentWorld();
  if(!f)result={error:'Fresh authorized world telemetry required'};
  else if(name==='save_waypoint')result=memory.save(ai,args.label,f);
  else if(name==='list_waypoints')result={waypoints:memory.list(ai)};
  else result=recipeChain(f,args.item,args.count);
 }
 else if(name==='stop_movement'){builder.cancel();survival.cancel();gui.cancel('Stop requested');navigator.cancel();result=state.stopMovement();const r=ledger.interrupt('manual stop');if(r.error)ledgerError=r.error}
 else if(navigator.status().active&&['move_player','set_movement','renew_movement','run_actions'].includes(name))result={error:'Navigation owns the input; call stop_movement first'};
 else if(['get_world_state','get_inventory','plan_navigation','plan_crafting','survival_next_goal'].includes(name)){
  const f=currentWorld();
  if(!f)result={error:'Fresh telemetry unavailable: enable the private-world behavior pack, Content Log File, and local sharing consent'};
  else if(name==='get_world_state')result=f;
  else if(name==='get_inventory')result={slots:f.inventory,selected:f.selected,equipment:f.equipment,scope:'main inventory and equipment when available'};
  else if(name==='plan_navigation')result=route(f,args.x,args.y,args.z);
  else if(name==='plan_crafting')result=craft(f,args.item,args.count);
  else result=next(f);
 }
 else if(name==='move_player')result=state.enqueue(ai,args.direction,args.durationMs);
 else if(name==='set_movement')result=state.setMovement(ai,args.keys,args.look??null);
 else if(name==='renew_movement')result=state.renewMovement(ai);

 else if(name==='run_actions')result=state.startSequence(ai,args.steps);
 else if(name==='get_hotbar'){const v=vision.status();result=v.visionReady&&v.observation?.hotbar?{counts:v.observation.hotbar,receivedAt:v.observation.receivedAt}:{error:'Hotbar tracking or gameplay observation unavailable'}}
 else if(name==='request_screenshot'){const g=gui.status();result=g.active&&(g.active.owner!==ai||g.pending||g.active.phase!=='menu')?{error:'GUI busy or owned by another AI'}:vision.request(ai,g.active?'gui':'hud')}
 else if(name==='get_screenshot'){
   if(typeof args.id!=='string'||args.id.length>80)return fail(-32602,'Invalid capture ID');
   result=vision.get(ai,args.id);
   if(result.status==='ready'){if(result.scope==='gui'&&!gui.noteImage(ai,args.id))return reply({isError:true,content:[{type:'text',text:'GUI changed; request a fresh screenshot'}]});return reply({content:[{type:'image',data:result.data,mimeType:result.mimeType},{type:'text',text:JSON.stringify({width:result.width,height:result.height,scope:result.scope,captureId:args.id})}]})}
 }
 else return fail(-32602,'Unknown tool');
 return reply({content:[{type:'text',text:JSON.stringify(result)}],...(result.error?{isError:true}:{})});}
 default:return fail(-32601,'Method not found');
 }
 }catch{return send(500,{error:'Internal error'})}
 }
 return {handle,sweep};
}
