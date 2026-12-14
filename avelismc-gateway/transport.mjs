export function createFrameCache(validate,clock=Date.now){
 let session=null,frame=null;
 return {
 clear(){session=null;frame=null},
 receive(body,authorized){
  if(session!==body.session){session=body.session;frame=null}
  if(!authorized||body.worldTelemetryReady!==true){frame=null;return null}
  if(Object.hasOwn(body,"worldFrame")){
   frame=validate(body.worldFrame,clock());
  }else if(!Number.isFinite(body.worldFrameRef)||body.worldFrameRef!==frame?.t)frame=null;
  if(frame&&(clock()-frame.t>3500||frame.t-clock()>1000))frame=null;
  return frame;
 },
 get(){if(frame&&(clock()-frame.t>3500||frame.t-clock()>1000))frame=null;return frame},
 ack(){return this.get()?.t??null}
 };
}
export function pollInterval({busy=false,armed=false,viewing=false,clients=0}={}){
 if(busy)return 350;
 if(armed||viewing&&clients>0)return 650;
 return 1200;
}
