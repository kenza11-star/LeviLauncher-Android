import test from 'node:test';
import {createFrameCache,pollInterval} from './transport.mjs';
function transportTests(api){
 const a=(x,m)=>{if(!x)throw Error(m)};let t=1000;
 const validate=(f,now)=>f?.v===1&&Number.isFinite(f.t)&&Math.abs(now-f.t)<=3500?{...f}:null;
 const c=api.cache(validate,()=>t),b={session:"a",worldTelemetryReady:true};
 a(c.receive({...b,worldFrame:{v:1,t:1000}},true)?.t===1000,"full frame");
 a(c.ack()===1000,"ack");
 t+=1000;a(c.receive({...b,worldFrameRef:1000},true)?.t===1000,"reuse exact frame");
 a(c.receive({...b,worldFrameRef:1001},true)===null,"unknown reference");
 a(c.receive({...b,worldFrame:{v:1,t:2000}},true),"recovery full");
 a(c.receive({...b,worldFrameRef:2000},false)===null,"consent revoked");
 a(c.receive({...b,worldFrameRef:2000},true)===null,"no resurrection");
 c.receive({...b,worldFrame:{v:1,t:2000}},true);
 a(c.receive({...b,session:"b",worldFrameRef:2000},true)===null,"session isolated");
 c.receive({...b,worldFrame:{v:1,t:2000}},true);t=5501;a(c.get()===null&&c.ack()===null,"stale frame");
 a(api.interval({busy:true})===350,"busy fast");a(api.interval({armed:true})===650,"armed responsive");a(api.interval({viewing:true,clients:1})===650,"vision responsive");a(api.interval({})===1200,"idle reduced");
}
test('freshness, reference cache, consent and adaptive polling',()=>transportTests({cache:createFrameCache,interval:pollInterval}));
