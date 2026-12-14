import {createGatewayCore} from './gateway-core.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function sqlStorage(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS avelis_ledger (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL)');
 return {
  load(){const row=Array.from(sql.exec('SELECT value FROM avelis_ledger WHERE id=1'))[0];return row?JSON.parse(row.value):null},
  save(value){sql.exec('INSERT INTO avelis_ledger(id,value) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',JSON.stringify(value))}
 };
}
// One object per deployment. Only ledger is persisted; control leases never replay after eviction.
export class AvelisGateway {
 constructor(ctx,env){
  this.core=createGatewayCore({deviceToken:env.AVELIS_DEVICE_TOKEN,aiTokens:JSON.parse(env.AVELIS_AI_TOKENS||'{}'),storage:sqlStorage(ctx.storage.sql),persistent:true});
 }
 fetch(request){return this.core.handle(request)}
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname==='/health'&&!url.search&&request.method==='GET')return json({service:'AvelisMC',version:'0.15.0',runtime:'cloudflare',configured:!!(env.AVELIS_DEVICE_TOKEN&&env.AVELIS_AI_TOKENS)});
  if(url.search||!['/mcp','/device/poll'].includes(url.pathname))return json({error:'Not found'},404);
  if(!env.AVELIS_DEVICE_TOKEN||!env.AVELIS_AI_TOKENS)return json({error:'Gateway secrets not configured'},503);
  if(request.headers.has('origin'))return json({error:'Browser origins are not supported'},403);
  if(!request.headers.has('authorization'))return json({error:'Unauthorized'},401);
  try{return await env.AVELIS_GATEWAY.get(env.AVELIS_GATEWAY.idFromName('single-device-v1')).fetch(request)}
  catch{return json({error:'Gateway unavailable'},503)}
 }
};
