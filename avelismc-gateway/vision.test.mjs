import test from 'node:test';
import {createVision,validateJpeg} from './vision.mjs';
import assert from 'node:assert/strict';
function checkVision(factory){
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 let time=0,n=0;const v=factory(()=>time,()=>`shot-${++n}`,s=>s==="jpeg");
 assert(typeof v.request==="function","screenshot request unavailable");
 assert(v.request("GPT").error,"offline rejected");
 v.poll({session:"a",visionReady:false});assert(v.request("GPT").error,"consent required");
 v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false}});
 assert(v.status().observation.hud,"real observation passed through");
 const a=v.request("GPT");assert(a.status==="queued","capture queued");
 assert(v.request("Claude").error,"one capture at a time");
 assert(v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false}}).id===a.id,"capture delivered");
 assert(v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false}})===null,"no duplicate capture");
 v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false},visionAck:{id:"wrong",ok:true,data:"jpeg"}});
 assert(v.get("GPT",a.id).status==="pending","wrong ack ignored");
 v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false},visionAck:{id:a.id,ok:true,data:"jpeg",width:960,height:540}});
 assert(v.get("Claude",a.id).error,"owner isolation");
 assert(v.get("GPT",a.id).data==="jpeg","image delivered");
 assert(v.get("GPT",a.id).error,"image consumed once");
 const b=v.request("GPT");assert(b.id,"second capture");
 v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false}});v.poll({session:"a",visionReady:false,visionAck:{id:b.id,ok:true,data:"jpeg",width:960,height:540}});
 assert(v.get("GPT",b.id).error,"consent revoke clears image");
 v.poll({session:"a",visionReady:true,observation:{hud:true,menu:false,textInput:false}});const c=v.request("GPT");v.poll({session:"b",visionReady:true,observation:{hud:true,menu:false,textInput:false}});assert(v.get("GPT",c.id).error,"session isolation");
 const d=v.request("GPT");v.poll({session:"b",visionReady:true,observation:{hud:true,menu:false,textInput:false}});v.poll({session:"b",visionReady:true,observation:{hud:true,menu:false,textInput:false},visionAck:{id:d.id,ok:true,data:"bad",width:960,height:540}});assert(v.get("GPT",d.id).error,"bad jpeg rejected");
 const e=v.request("GPT");time+=5001;assert(v.get("GPT",e.id).error,"offline invalidates");
}
test('vision lifecycle, consent, owner and stale data',()=>checkVision(createVision));
test('JPEG validation',()=>{assert.equal(validateJpeg('/9j/2Q=='),true);assert.equal(validateJpeg('not-jpeg'),false);assert.equal(validateJpeg('A'.repeat(350000)),false);});

test('no foreground observation means no capture or hotbar',()=>{const v=createVision(()=>1000);v.poll({session:'a',visionReady:true});assert.equal(v.status().visionReady,false);assert.ok(v.request('GPT').error)});
