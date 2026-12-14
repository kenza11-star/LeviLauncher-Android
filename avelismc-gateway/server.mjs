import http from 'node:http';
import crypto from 'node:crypto';
export function createState(clock=Date.now,id=()=>crypto.randomUUID()){
 let lastPoll=null, session=null, ready=false, pending=null, lastResult=null;
 const clients=new Map();
 const online=()=>lastPoll!==null&&clock()-lastPoll<5000;
 function expire(){if(pending&&clock()>=pending.expires){lastResult={id:pending.id,ok:false,message:"Expired without device acknowledgment"};pending=null}}
 return {
  seen(name){clients.set(name,clock());},
  status(){expire();return {deviceOnline:online(),ready:online()&&ready,clients:[...clients].filter(([,t])=>clock()-t<30000).map(([n])=>n),pending:pending?{id:pending.id,client:pending.client,direction:pending.direction}:null,lastResult};},
  enqueue(client,direction,durationMs){expire();if(!online()||!ready)return {error:"Device unavailable or manual control"};if(pending)return {error:"Another action is pending"};if(!["forward","back","left","right","jump"].includes(direction)||!Number.isInteger(durationMs)||durationMs<80||durationMs>800)return {error:"Invalid movement"};pending={id:id(),client,direction,durationMs,expires:clock()+4000,delivered:false};return {id:pending.id,status:"queued",message:"Not yet executed; query get_status for acknowledgment."};},
  poll(body){expire();if(session!==body.session){if(pending)lastResult={id:pending.id,ok:false,message:"Device session changed"};pending=null;session=body.session}
   lastPoll=clock();ready=body.ready===true;
   if(pending&&pending.delivered&&body.ack?.id===pending.id){lastResult={id:pending.id,ok:body.ack.ok===true,message:String(body.ack.message??"").slice(0,160)};pending=null}
   if(!ready&&pending){lastResult={id:pending.id,ok:false,message:"Local control disabled"};pending=null}
   let action=null;if(pending&&!pending.delivered){pending.delivered=true;action={id:pending.id,client:pending.client,direction:pending.direction,durationMs:pending.durationMs}}
   return {action,clients:this.status().clients};
  }
 };
}

export function createGateway({deviceToken, aiTokens, host='127.0.0.1', port=8787}){
 if(typeof deviceToken!=='string'||deviceToken.length<32||!aiTokens||typeof aiTokens!=='object'||Array.isArray(aiTokens))throw Error('Set a device token and AI token map');
 const entries=Object.entries(aiTokens);
 if(!entries.length||entries.length>12||entries.some(([name,token])=>!/^[-A-Za-z0-9_ ]{1,24}$/.test(name)||typeof token!=='string'||token.length<32)||new Set([deviceToken,...entries.map(([,t])=>t)]).size!==entries.length+1)throw Error('Use unique tokens of at least 32 characters and short AI names');
 const state=createState();
 const equal=(a,b)=>{const x=crypto.createHash('sha256').update(a).digest(),y=crypto.createHash('sha256').update(b).digest();return crypto.timingSafeEqual(x,y)};
 const tools=[
 {name:'get_status',description:'Read device heartbeat, control mode, recent AI clients and last acknowledged action. Does not read Minecraft world geometry.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'move_player',description:'Queue a short movement input in the user-authorized private game. Check get_status for acknowledgment; it does not confirm player position.',inputSchema:{type:'object',properties:{direction:{type:'string',enum:['forward','back','left','right','jump']},durationMs:{type:'integer',minimum:80,maximum:800}},required:['direction','durationMs'],additionalProperties:false}}
 ];
 const versions=['2025-03-26','2025-06-18','2025-11-25'];
 const server=http.createServer(async(req,res)=>{
 const send=(code,data)=>{res.writeHead(code,{'Cache-Control':'no-store',...(data===undefined?{}:{'Content-Type':'application/json'})});res.end(data===undefined?'':JSON.stringify(data))};
 try{
 if(req.headers.origin)return send(403,{error:'Browser origins are not supported'});
 if(!['/mcp','/device/poll'].includes(req.url))return send(404,{error:'Not found'});
 const token=String(req.headers.authorization??'').replace(/^Bearer /,'');
 const ai=entries.find(([,secret])=>equal(token,secret))?.[0];
 if(req.url==='/mcp'&&!ai||req.url==='/device/poll'&&!equal(token,deviceToken))return send(401,{error:'Unauthorized'});
 if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405);}
 if(!String(req.headers['content-type']??'').startsWith('application/json'))return send(415,{error:'JSON required'});
 if(req.url==='/mcp'&&req.headers['mcp-protocol-version']&&!versions.includes(req.headers['mcp-protocol-version']))return send(400,{error:'Unsupported protocol version'});
 let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>16384){return send(413,{error:'Body too large'})}body+=chunk.toString('utf8')}
 let m;try{m=JSON.parse(body)}catch{return send(400,{error:'Invalid JSON'})}
 if(!m||typeof m!=='object'||Array.isArray(m))return send(400,{error:'Object required'});
 if(req.url==='/device/poll'){if(typeof m.session!=='string'||m.session.length>80||typeof m.ready!=='boolean')return send(400,{error:'Invalid device state'});return send(200,state.poll(m))}
 if(m.jsonrpc!=='2.0'||typeof m.method!=='string')return send(400,{error:'Invalid JSON-RPC'});
 state.seen(ai);
 if(!Object.hasOwn(m,'id'))return send(202);
 const reply=result=>send(200,{jsonrpc:'2.0',id:m.id,result});
 const fail=(code,message)=>send(200,{jsonrpc:'2.0',id:m.id,error:{code,message}});
 switch(m.method){
 case 'initialize':return reply({protocolVersion:versions.includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'AvelisMC',version:'0.1.0'},instructions:'Use only a locally authorized private Minecraft world. A queued action is not a confirmed action.'});
 case 'ping':return reply({});
 case 'tools/list':return reply({tools});
 case 'tools/call':{
 const name=m.params?.name,args=m.params?.arguments??{};
 if(!args||typeof args!=='object'||Array.isArray(args))return fail(-32602,'Invalid arguments');
 let result;
 if(name==='get_status')result=state.status();
 else if(name==='move_player')result=state.enqueue(ai,args.direction,args.durationMs);
 else return fail(-32602,'Unknown tool');
 return reply({content:[{type:'text',text:JSON.stringify(result)}],...(result.error?{isError:true}:{})});}
 default:return fail(-32601,'Method not found');
 }
 }catch{if(!res.headersSent)send(500,{error:'Internal error'});else res.end()}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;return {server,start:()=>server.listen(port,host)};
}
if(process.argv[1]&&import.meta.url===new URL('file:'+process.argv[1]).href){
 const config=createGateway({deviceToken:process.env.AVELIS_DEVICE_TOKEN,aiTokens:JSON.parse(process.env.AVELIS_AI_TOKENS||'{}'),host:process.env.HOST||'127.0.0.1',port:Number(process.env.PORT||8787)});config.start();
}
