(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const formats={
  'ff-17:9':{width:36,ratio:8192/4320,label:'FF 17:9'},
  'ff-16:9':{width:33.8,ratio:16/9,label:'FF 16:9'},
  'ff-2.39':{width:36,ratio:8192/3424,label:'FF 2.39:1'},
  's35-17:9':{width:24.5,ratio:5568/2952,label:'S35 17:9'},
  's35-16:9':{width:23.1,ratio:16/9,label:'S35 16:9'}
 };
 const ratios={'16:9':16/9,'1.85':1.85,'2.00':2,'2.39':2.39,'9:16':9/16};
 function settings(shot){
  const format=Object.hasOwn(formats,shot?.captureFormat)?shot.captureFormat:'ff-17:9';
  const guides=shot?.frameGuides;
  return {
   format,
   ratio:Object.hasOwn(ratios,guides?.ratio)?guides.ratio:'',
   shade:[0,.25,.5,.75,1].includes(guides?.shade)?guides.shade:.5,
   center:guides?.center===true,thirds:guides?.thirds===true,record:guides?.record===true
  };
 }
 function lensFov(shot){
  const lens=String(shot?.lens||'').match(/(?:^|\D)(18|24|35|50|75)(?:\D|$)/);
  return lens?Math.atan(formats[settings(shot).format].width/(2*Number(lens[1])))*360/Math.PI:null;
 }
 function fit({x=0,y=0,width,height},ratio){
  const w=Math.min(width,height*ratio),h=w/ratio;
  return {x:x+(width-w)/2,y:y+(height-h)/2,width:w,height:h};
 }
 function sensorGate(box,format){return fit(box,formats[format].ratio)}
 function projectionFov(horizontal,box,format){
  const aspect=box.width/box.height;
  const gate=sensorGate(box,format);
  const tangent=Math.tan(horizontal/2)*box.width/gate.width;
  return 2*Math.atan(tangent/Math.min(1,aspect));
 }
 function shadeOutside(ctx,outer,inner,color){
  ctx.fillStyle=color;
  ctx.fillRect(outer.x,outer.y,outer.width,inner.y-outer.y);
  ctx.fillRect(outer.x,inner.y+inner.height,outer.width,outer.y+outer.height-inner.y-inner.height);
  ctx.fillRect(outer.x,inner.y,inner.x-outer.x,inner.height);
  ctx.fillRect(inner.x+inner.width,inner.y,outer.x+outer.width-inner.x-inner.width,inner.height);
 }
 function draw(ctx,box,state,withGuides,scale=1){
  const gate=sensorGate(box,state.format);
  shadeOutside(ctx,box,gate,'#000');
  if(!withGuides)return;
  const frame=state.ratio?fit(gate,ratios[state.ratio]):gate;
  ctx.lineWidth=scale;
  ctx.strokeStyle='rgba(255,255,255,.85)';
  if(state.ratio){
   shadeOutside(ctx,gate,frame,'rgba(0,0,0,'+state.shade+')');
   ctx.strokeRect(frame.x,frame.y,frame.width,frame.height);
  }
  if(!state.thirds&&!state.center)return;
  ctx.beginPath();
  if(state.thirds){
   for(const step of [1/3,2/3]){
    const x=frame.x+frame.width*step,y=frame.y+frame.height*step;
    ctx.moveTo(x,frame.y);ctx.lineTo(x,frame.y+frame.height);
    ctx.moveTo(frame.x,y);ctx.lineTo(frame.x+frame.width,y);
   }
  }
  if(state.center){
   const x=frame.x+frame.width/2,y=frame.y+frame.height/2,size=Math.min(frame.width,frame.height)*.025;
   ctx.moveTo(x-size,y);ctx.lineTo(x+size,y);
   ctx.moveTo(x,y-size);ctx.lineTo(x,y+size);
  }
  ctx.stroke();
 }

 const bridge=()=>window.OFFSETPlanner;
 const overlay=$('sim-frame-overlay'),view=$('shot-preview-view');
 const controls={
  format:$('sim-capture-format'),ratio:$('sim-frame-ratio'),shade:$('sim-frame-shade'),
  center:$('sim-frame-center'),thirds:$('sim-frame-thirds'),record:$('sim-frame-record')
 };
 let previous='';
 function render(){
  const shot=bridge()?.getShot();
  const {clientWidth:width,clientHeight:height}=overlay;
  const show=!!shot&&$('sim-view').value!=='overview'&&width>0&&height>0;
  if(!show){overlay.style.visibility='hidden';previous='';return}
  const panel=view.closest('.shot-preview-panel');
  const state=settings(shot);
  const guides=!panel.classList.contains('sim-clean')||(panel.classList.contains('sim-recording')&&state.record);
  const scale=Math.min(2,window.devicePixelRatio||1);
  const key=JSON.stringify([width,height,scale,state,guides]);
  if(key===previous)return;
  previous=key;
  overlay.style.visibility='';
  overlay.width=Math.round(width*scale);overlay.height=Math.round(height*scale);
  const ctx=overlay.getContext('2d');
  if(ctx)draw(ctx,{x:0,y:0,width:overlay.width,height:overlay.height},state,guides,scale);
 }
 function sync(){
  const state=settings(bridge()?.getShot());
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=state[key];
   else input.value=String(state[key]);
  }
  render();
 }
 for(const input of Object.values(controls)){
  input.addEventListener('change',()=>{
   const shot=bridge()?.getShot();if(!shot)return;
   shot.captureFormat=controls.format.value;
   shot.frameGuides={ratio:controls.ratio.value,shade:Number(controls.shade.value),
    center:controls.center.checked,thirds:controls.thirds.checked,record:controls.record.checked};
   if(input===controls.format)bridge().captureFormatChanged();
   bridge().save();
   sync();
  });
 }
 for(const name of ['offset:shot-rendered','offset:map-rendered','offset:sim-ready','offset:preview-mode-changed']){
  document.addEventListener(name,sync);
 }
 new ResizeObserver(render).observe(overlay);
 window.OFFSETPlannerFraming={settings,lensFov,projectionFov,draw,render,fit,sensorGate,
  sensorWidth:shot=>formats[settings(shot).format].width,
  frameRatio:shot=>ratios[settings(shot).ratio],
  formatLabel:shot=>formats[settings(shot).format].label};
 sync();
})();
