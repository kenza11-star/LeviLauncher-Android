import http from 'node:http';
import {Readable} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {createGatewayCore} from './gateway-core.mjs';
import {fileStorage} from './persistence.mjs';
export {createState,normalizeSteps} from './gateway-core.mjs';
export function createGateway({deviceToken,aiTokens,mcpToken,allowAnonymous=false,host='127.0.0.1',port=8787,stateFile}){
 const core=createGatewayCore({deviceToken,aiTokens,mcpToken,allowAnonymous,storage:fileStorage(stateFile),persistent:!!stateFile});
 const server=http.createServer(async(req,res)=>{
  try{
   const headers=new Headers();for(const [key,value] of Object.entries(req.headers)){if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value)}
   const options={method:req.method,headers};if(!['GET','HEAD'].includes(req.method)){options.body=Readable.toWeb(req);options.duplex='half'}
   const response=await core.handle(new Request('http://localhost'+req.url,options));
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end('{"error":"Internal error"}')}
 });
 const timer=setInterval(()=>core.sweep(),1000);timer.unref();server.once('close',()=>clearInterval(timer));
 server.requestTimeout=10000;server.headersTimeout=5000;return {server,start:()=>server.listen(port,host)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 createGateway({deviceToken:process.env.AVELIS_DEVICE_TOKEN,aiTokens:JSON.parse(process.env.AVELIS_AI_TOKENS||'{}'),mcpToken:process.env.AVELIS_MCP_TOKEN,allowAnonymous:process.env.AVELIS_NO_AUTH==='true',host:process.env.HOST||'127.0.0.1',port:Number(process.env.PORT||8787),stateFile:process.env.AVELIS_STATE_FILE}).start();
}
