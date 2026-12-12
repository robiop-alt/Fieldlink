(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const overlay=$('sim-reference-overlay'),preview=$('shot-preview-view');
 const panel=preview.closest('.shot-preview-panel');
 const work=document.createElement('canvas');
 const pixels=work.getContext('2d',{willReadFrequently:true});
 const output=overlay.getContext('2d');
 const states=new Map();
 const fields={
  enabled:$('sim-ref-enabled'),mode:$('sim-ref-key'),opacity:$('sim-ref-opacity'),
  strength:$('sim-ref-strength'),softness:$('sim-ref-softness'),record:$('sim-ref-record')
 };
 const file=$('sim-ref-file'),useShot=$('sim-ref-shot'),status=$('sim-ref-status');
 const remove=$('sim-ref-remove'),transport=$('sim-ref-transport'),play=$('sim-ref-play'),seek=$('sim-ref-seek');
 let shot,savedImage='',state,source=null,blobUrl='',raf=0,processed=null,recording=null;

 function keyPixels(data,mode,strength,softness){
  const screen=mode==='green'?1:2,other=mode==='green'?2:1;
  const threshold=.36-strength*.32,feather=.01+softness*.24;
  for(let i=0;i<data.length;i+=4){
   const neutral=Math.max(data[i],data[i+other]);
   const excess=data[i+screen]-neutral;
   if(excess<=0)continue;
   const t=Math.max(0,Math.min(1,(excess/255-threshold)/feather));
   data[i+3]*=1-t*t*(3-2*t);
   // Reduce screen spill on surviving edges without changing the other channels.
   data[i+screen]-=excess*Math.min(1,t+.2);
  }
 }

 function sameSource(item){
  return source===item;
 }
 function invalidate(){
  processed=null;
  queueDraw();
 }
 function unload(){
  if(source?.tagName==='VIDEO'){
   source.pause();source.removeAttribute('src');source.load();
  }
  source=null;
  if(blobUrl)URL.revokeObjectURL(blobUrl);
  blobUrl='';
  processed=null;
 }
 function load(){
  unload();
  const still=savedImage;
  const selected=state?.file;
  useShot.disabled=!still;remove.hidden=!selected;
  if(!selected&&!still){
   status.textContent='Choose a reference image or video.';
   syncTransport();queueDraw();return;
  }
  const isVideo=selected&&(selected.type.startsWith('video/')||/\.(?:mov|mp4|m4v|webm|mkv)$/i.test(selected.name));
  const item=document.createElement(isVideo?'video':'img');
  source=item;
  const name=selected?.name||'Saved shot image';
  status.textContent='Loading '+name+'…';
  if(isVideo){
   item.muted=true;item.playsInline=true;item.preload='auto';
   for(const event of ['play','pause','ended','seeked','timeupdate','loadedmetadata']){
    item.addEventListener(event,()=>{
     if(!sameSource(item))return;
     syncTransport();queueDraw();
    });
   }
  }
  item.addEventListener(isVideo?'loadeddata':'load',()=>{
   if(!sameSource(item))return;
   status.textContent=name;
   syncTransport();invalidate();
  });
  item.addEventListener('error',()=>{
   if(!sameSource(item))return;
   status.textContent='This file could not be opened. Try a JPEG, PNG or H.264 MP4.';
   syncTransport();invalidate();
  });
  if(selected)blobUrl=URL.createObjectURL(selected);
  item.src=selected?blobUrl:still;
  syncTransport();queueDraw();
 }

 function syncShot(){
  const next=window.OFFSETPlanner?.getShot();
  const image=next?.referenceImage||'';
  if(next?.id!==shot?.id||image!==savedImage){
   const id=next?.id;
   shot=next;savedImage=image;
   if(!states.has(id))states.set(id,{enabled:false,mode:'off',opacity:1,strength:.65,softness:.25,record:false,file:null});
   state=states.get(id);
   file.value='';
   load();
  }else shot=next;
  for(const [key,input] of Object.entries(fields)){
   if(input.type==='checkbox')input.checked=state?.[key]??false;
   else if(state)input.value=String(state[key]);
   input.disabled=!shot;
  }
  file.disabled=!shot;
  if(!shot)useShot.disabled=true;
  syncKeyControls();
  queueDraw();
 }
 function syncKeyControls(){
  fields.strength.disabled=fields.softness.disabled=!shot||state?.mode==='off';
 }
 function timeLabel(seconds){
  const t=Math.floor(seconds||0);
  return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
 }
 function syncTransport(){
  const video=source?.tagName==='VIDEO'&&Number.isFinite(source.duration)?source:null;
  transport.hidden=!video;
  if(!video)return;
  play.textContent=video.paused?'Play reference':'Pause reference';
  seek.max=String(video.duration);
  seek.value=String(video.currentTime);
  seek.setAttribute('aria-valuetext',timeLabel(video.currentTime)+' of '+timeLabel(video.duration));
 }
 function playVideo(video){
  video.play()?.catch(()=>{
   if(sameSource(video))status.textContent='Playback could not start. Press Play reference to try again.';
  });
 }

 function drawable(media,options,time){
  const video=media.tagName==='VIDEO';
  const width=video?media.videoWidth:media.naturalWidth;
  const height=video?media.videoHeight:media.naturalHeight;
  if(!width||!height||video&&media.readyState<2)return null;
  if(options.mode==='off')return {image:media,width,height};
  if(!pixels)return null;
  if(processed?.media===media&&(!video||processed.position===media.currentTime||
      !media.paused&&time-processed.time<1000/24)){
   return {image:work,width,height};
  }
  const scale=Math.min(1,960/Math.max(width,height));
  work.width=Math.max(1,Math.round(width*scale));
  work.height=Math.max(1,Math.round(height*scale));
  pixels.drawImage(media,0,0,work.width,work.height);
  const image=pixels.getImageData(0,0,work.width,work.height);
  keyPixels(image.data,options.mode,options.strength,options.softness);
  pixels.putImageData(image,0,0);
  processed={media,time,position:video?media.currentTime:0};
  return {image:work,width,height};
 }

 function composite(ctx,box,media,options,format,now=performance.now()){
  const frame=drawable(media,options,now);
  if(!frame||!options.opacity)return;
  const framing=window.OFFSETPlannerFraming;
  const gate=framing.sensorGate(box,format);
  const target=framing.fit(gate,frame.width/frame.height);
  ctx.save();ctx.globalAlpha=options.opacity;
  ctx.drawImage(frame.image,target.x,target.y,target.width,target.height);
  ctx.restore();
 }
 function queueDraw(){
  if(!raf)raf=requestAnimationFrame(draw);
 }
 function draw(now){
  raf=0;
  const width=overlay.clientWidth,height=overlay.clientHeight;
  const enabled=panel.classList.contains('sim-recording')?!!recording:state?.enabled;
  const show=!!output&&!!shot&&enabled&&!!source&&width>0&&height>0&&$('sim-view').value!=='overview';
  overlay.style.visibility=show?'visible':'hidden';
  if(!show)return;
  const scale=Math.min(2,window.devicePixelRatio||1);
  const w=Math.round(width*scale),h=Math.round(height*scale);
  if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h}
  output.clearRect(0,0,w,h);
  composite(output,{x:0,y:0,width:w,height:h},source,state,window.OFFSETPlannerFraming.settings(shot).format,now);
  if(source?.tagName==='VIDEO'&&!source.paused&&!source.ended)queueDraw();
 }

 function beginRecording(){
  if(!state?.record||!source)return null;
  const media=source,options={...state};
  const format=window.OFFSETPlannerFraming.settings(shot).format;
  const video=media.tagName==='VIDEO';
  const startTime=video?media.currentTime:0;
  if(video)media.pause();
  recording={
   draw:(ctx,box)=>composite(ctx,box,media,options,format),
   start(){if(video)playVideo(media)},
   stop(){
    if(video){media.pause();media.currentTime=startTime}
    recording=null;invalidate();
   }
  };
  queueDraw();return recording;
 }

 for(const [key,input] of Object.entries(fields)){
  input.addEventListener(input.type==='range'?'input':'change',()=>{
   if(!state)return;
   state[key]=input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value;
   if(key==='enabled'&&!state.enabled&&source?.tagName==='VIDEO')source.pause();
   syncKeyControls();invalidate();
  });
 }
 file.addEventListener('change',()=>{
  const selected=file.files?.[0];
  if(!selected||!shot)return;
  state.file=selected;state.enabled=true;fields.enabled.checked=true;load();
 });
 useShot.addEventListener('click',()=>{
  if(!shot?.referenceImage)return;
  state.file=null;state.enabled=true;fields.enabled.checked=true;file.value='';load();
 });
 remove.addEventListener('click',()=>{
  if(!state?.file)return;
  state.file=null;file.value='';load();
 });
 play.addEventListener('click',()=>{
  if(source?.tagName!=='VIDEO')return;
  if(source.paused)playVideo(source);else source.pause();
 });
 seek.addEventListener('input',()=>{if(source?.tagName==='VIDEO')source.currentTime=Number(seek.value)});
 for(const event of ['offset:shot-rendered','offset:reference-image-changed','offset:sim-ready','offset:preview-mode-changed']){
  document.addEventListener(event,syncShot);
 }
 document.addEventListener('offset:shot-lens-changed',queueDraw);
 $('sim-view').addEventListener('change',queueDraw);
 new ResizeObserver(queueDraw).observe(overlay);
 new MutationObserver(queueDraw).observe(panel,{attributes:true,attributeFilter:['class']});
 window.addEventListener('pagehide',event=>{if(!event.persisted)unload()});
 window.OFFSETPlannerReference={beginRecording,refresh:queueDraw};
 syncShot();
})();
