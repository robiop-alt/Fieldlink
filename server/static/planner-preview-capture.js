(()=>{'use strict';
const $=id=>document.getElementById(id),bridge=()=>window.OFFSETPlannerPresentation;
const panel=document.querySelector('.shot-preview-panel');
const view=$('shot-preview-view'),controls=$('shot-simulator-controls'),seek=$('sim-seek');
let clean=false,restore=null,session=null,revealTimer=0,lastURL=null,scrubPointer=null;
const cleanButton=document.createElement('button');
cleanButton.type='button';cleanButton.className='secondary';cleanButton.textContent='Clean view';
cleanButton.id='sim-clean';cleanButton.setAttribute('aria-pressed','false');
const recordButton=document.createElement('button');
recordButton.type='button';recordButton.className='secondary';recordButton.textContent='Record shot';recordButton.id='sim-record';
panel.querySelector('.preview-actions').prepend(cleanButton,recordButton);
const mapButton=document.createElement('button');
mapButton.type='button';mapButton.className='secondary';mapButton.textContent='Record Map + Camera';
mapButton.id='sim-record-map';mapButton.hidden=true;
const mapRecordingAvailable=!!window.OFFSETRecordingMap;
if(mapRecordingAvailable)panel.querySelector('.preview-actions').prepend(cleanButton,recordButton,mapButton);
const back=document.createElement('button');
back.type='button';back.className='secondary sim-clean-return';back.textContent='Show controls';
back.setAttribute('aria-label','Return to the planner');
back.hidden=true;panel.append(back);
const result=document.createElement('dialog');result.className='sim-recording-result';
const title=document.createElement('h2');title.textContent='Shot recording';
const message=document.createElement('p');message.setAttribute('role','status');
const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';
const actions=document.createElement('div');actions.className='sim-recording-actions';
const save=document.createElement('a');save.className='sim-recording-save';save.textContent='Download video';
const share=document.createElement('button');share.type='button';share.textContent='Save / Share video';
const close=document.createElement('button');close.type='button';close.className='secondary';close.textContent='Close';
close.addEventListener('click',()=>result.close());actions.append(save,share,close);result.append(title,video,actions,message);document.body.append(result);
result.addEventListener('close',()=>video.pause());

function mimeType(Recorder=window.MediaRecorder){
 if(!Recorder)return null;
 for(const type of ['video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm']){
  if(Recorder.isTypeSupported?.(type))return type;
 }
 return null;
}
function dimensions(){return [1920,1080]}
function frameSize(width,height){
 const unit=Math.max(0,Math.min(width/16,height/9));
 return [unit*16,unit*9];
}
function metadataLabel(info={}){
 const text=(value,fallback)=>String(value||fallback).replace(/\s+/g,' ').slice(0,48);
 const number=(value,suffix)=>Number.isFinite(value)?value.toFixed(1)+suffix:'—';
 const pan=Number.isFinite(info.pan)?(info.pan%360+360)%360:null;
 return 'Camera '+text(info.camera,'—')+' · Lens '+text(info.lens,'—')+
  (info.format?' · '+text(info.format,''):'')+' · Speed '+number(info.speed,' m/s')+' · Tilt '+number(info.tilt,'°')+' · Pan '+number(pan,'°');
}
function fitRecordingView(){
 if(!panel.classList.contains('sim-recording'))return;
 const bounds=panel.getBoundingClientRect();
 const [width,height]=frameSize(bounds.width,bounds.height);
 view.style.setProperty('--record-width',width+'px');
 view.style.setProperty('--record-height',height+'px');
 bridge()?.resize();
}
function filename(name,type,withMap=false,projectName='',date=new Date()){
 const initials=(projectName.normalize('NFC').match(/[\p{L}\p{N}]+/gu)||[]).map(word=>Array.from(word)[0]).join('').toUpperCase().slice(0,30);
 if(withMap&&initials){
  const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(part=>String(part).padStart(2,'0')).join('-');
  const shot=String(name||'Shot').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').trim().slice(0,100)||'Shot';
  return initials+'_'+shot+'_'+day+(type.includes('mp4')?'.mp4':'.webm');
 }
 return (String(name||'Shot').normalize('NFC').replace(/[\x00-\x1f<>:"/\\|?*]/g,'-').trim().slice(0,100)||'Shot')+(withMap?'-map-camera.':'-preview.')+(type.includes('mp4')?'mp4':'webm');
}
// Export the pure format helpers for browser-independent regression tests.
window.OFFSETPreviewRecording={mimeType,dimensions,filename,metadataLabel,frameSize};

function ready(){
 const available=!!bridge()?.viewer();
 cleanButton.hidden=!available;
 recordButton.hidden=!available&&!mapRecordingAvailable;
 recordButton.disabled=!available||!mimeType()||!HTMLCanvasElement.prototype.captureStream;
 mapButton.hidden=!mapRecordingAvailable;
 mapButton.disabled=recordButton.disabled||!!session;
 mapButton.title=!available?'Open the 3D preview to record.':recordButton.disabled?'Video recording is unavailable in this browser.':'Record the flight with a map showing the planned cordon';
 recordButton.title=!available?'Open the 3D preview to record.':recordButton.disabled?'Video recording is unavailable in this browser. Clean view is still available.':'Record the shot from the first waypoint';
}
function enterClean(){
 if(clean)return;
 restore=bridge()?.enter();if(!restore)return;
 clean=true;panel.classList.add('sim-clean');cleanButton.setAttribute('aria-pressed','true');
 back.hidden=false;back.textContent=session?'Stop recording':'Show controls';
 back.setAttribute('aria-label',session?'Stop recording':'Return to the planner');
 fitRecordingView();bridge().resize();
}
function leaveClean(){
 if(!clean){panel.classList.remove('sim-recording');return}
 clearTimeout(revealTimer);scrubPointer=null;clean=false;panel.classList.remove('sim-clean','sim-clean-reveal','sim-recording');back.hidden=true;
 cleanButton.setAttribute('aria-pressed','false');restore?.();restore=null;
}
function reveal(){
 if(!clean)return;
 panel.classList.add('sim-clean-reveal');clearTimeout(revealTimer);
 if(scrubPointer===null)revealTimer=setTimeout(()=>{
  if(!controls.contains(document.activeElement)||!document.activeElement.matches(':focus-visible')){
   panel.classList.remove('sim-clean-reveal');
  }
 },3000);
}
function credits(viewer){
 const container=viewer.bottomContainer;
 const text=[container?.innerText||''];
 container?.querySelectorAll('img').forEach(img=>text.push(img.alt||img.title||''));
 return [...new Set(text.join(' ').replace(/\s+/g,' ').trim().split(/\s*•\s*/))].filter(Boolean).join(' · ');
}
function copyWebGLFrame(src){
 const gl=src.getContext('webgl2')||src.getContext('webgl');
 if(!gl||gl.isContextLost())throw Error('3D graphics context unavailable. Reload the preview.');
 const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
 if(!w||!h)throw Error('3D preview has no image yet.');
 const pixels=new Uint8Array(w*h*4);
 const target=gl.READ_FRAMEBUFFER===undefined?gl.FRAMEBUFFER:gl.READ_FRAMEBUFFER;
 const binding=gl.READ_FRAMEBUFFER_BINDING===undefined?gl.FRAMEBUFFER_BINDING:gl.READ_FRAMEBUFFER_BINDING;
 const previous=gl.getParameter(binding);
 try{
  gl.bindFramebuffer(target,null);
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
 }finally{gl.bindFramebuffer(target,previous)}
 const copy=document.createElement('canvas');copy.width=w;copy.height=h;
 const ctx=copy.getContext('2d'),image=ctx.createImageData(w,h),stride=w*4;
 // WebGL starts at the lower left; ImageData starts at the upper left.
 for(let row=0;row<h;row++)image.data.set(pixels.subarray((h-row-1)*stride,(h-row)*stride),row*stride);
 ctx.putImageData(image,0,0);
 return copy;
}
function drawFrame(state){
 const {canvas,ctx,source,viewer}=state;
 const mapWidth=state.map?Math.round(canvas.width*0.4):0, cameraWidth=canvas.width-mapWidth;
 const scale=Math.min(cameraWidth/source.width,canvas.height/source.height);
 const width=source.width*scale,height=source.height*scale;
 ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
 const box={x:mapWidth+(cameraWidth-width)/2,y:(canvas.height-height)/2,width,height};
 try{ctx.drawImage(state.readback?copyWebGLFrame(source):source,box.x,box.y,width,height)}
 catch(error){
  if(!state.map||state.readback)throw error;
  state.readback=true;
  ctx.drawImage(copyWebGLFrame(source),box.x,box.y,width,height);
 }
 state.reference?.draw(ctx,box);
 if(state.framing)window.OFFSETPlannerFraming.draw(ctx,box,state.framing,state.framing.record,2);
 // Small camera metadata is burned into the video, independent of the UI HUD.
 const label=metadataLabel(bridge()?.telemetry?.());
 ctx.font='18px sans-serif';
 const logo=$('studio-recording-logo');
 const hasLogo=logo?.complete&&logo.naturalWidth>0;
 const labelX=mapWidth|| (hasLogo?344:0);
 if(hasLogo){
  ctx.fillStyle='rgba(0,0,0,.7)';ctx.fillRect(10,9,322,51);
  ctx.drawImage(logo,20,18,300,300*logo.naturalHeight/logo.naturalWidth);
 }
 const labelWidth=Math.min(canvas.width-labelX-36,ctx.measureText(label).width+20);
 ctx.fillStyle='rgba(0,0,0,.42)';ctx.fillRect(labelX+18,16,labelWidth,30);
 ctx.fillStyle='rgba(255,255,255,.94)';ctx.fillText(label,labelX+28,37,canvas.width-labelX-56);
 if(state.map){
  const pose=state.poseAt(Number(seek.value||0)/1000);
  state.map.draw(ctx,0,(canvas.height-mapWidth)/2,pose,mapWidth);
  ctx.fillStyle='#fff';ctx.font='600 30px sans-serif';
  const heading=[state.projectName,state.name].filter(Boolean).join(' · ');
  ctx.fillText(heading,22,hasLogo?108:56,mapWidth-44);
  const radius=Math.round(Math.max(0,pose.agl));
  ctx.font='600 22px sans-serif';ctx.fillStyle='#ff9b38';
  ctx.fillText('1:1 cordon estimate · Radius '+radius+' m · Diameter '+Math.round(2*Math.max(0,pose.agl))+' m',22,1063,mapWidth-44);
  ctx.font='23px sans-serif';ctx.fillStyle='#fff';
  ctx.fillText('Orange shading · Planned area along the whole route',mapWidth+28,canvas.height-102,900);
  ctx.fillText('Green line · Flight path     Red markers · Road marshals',mapWidth+28,canvas.height-70,900);
 }
 // Credits are DOM in Cesium, so explicitly include them in the saved video.
 const attribution=credits(viewer)||'Cesium · Terrain: Re:Earth / Mapterhorn';
 const size=Math.max(11,Math.round(canvas.width/110));ctx.font=size+'px sans-serif';
 const lines=[];let line='';
 for(const word of attribution.split(' ')){
  if(line&&ctx.measureText(line+' '+word).width>cameraWidth-20){lines.push(line);line=word}else line+=(line?' ':'')+word;
 }
 if(line)lines.push(line);
 const lineHeight=size+4,top=canvas.height-lines.length*lineHeight-8;
 ctx.fillStyle='rgba(0,0,0,.65)';ctx.fillRect(mapWidth,top-4,cameraWidth,canvas.height-top+4);
 ctx.fillStyle='#fff';lines.forEach((text,i)=>ctx.fillText(text,mapWidth+10,top+size+i*lineHeight));
}
function cleanup(state){
 state.monitor?.remove?.();
 if(state.monitor)panel.classList.remove('sim-monitoring');
 clearTimeout(state.timer);state.removeRender?.();state.removeRender=null;
 state.reference?.stop();state.reference=null;
 state.stream?.getTracks().forEach(track=>track.stop());
}
function finish(note=''){
 if(!session)return;
 const state=session;if(note)state.note=note;
 if(!state.started){cleanup(state);session=null;leaveClean();ready();return}
 if(state.recorder?.state!=='inactive')state.recorder.stop();
}
function recordingPoster(source){
 try{
  const thumbnail=document.createElement('canvas');
  thumbnail.width=854;thumbnail.height=480;
  thumbnail.getContext('2d').drawImage(source,0,0,thumbnail.width,thumbnail.height);
  return thumbnail.toDataURL('image/jpeg',.84);
 }catch{return ''}
}
function showResult(state){
 if(lastURL)URL.revokeObjectURL(lastURL);
 const type=state.recorder.mimeType||state.type,blob=new Blob(state.chunks,{type});
 if(!blob.size){message.textContent='No video was captured. Try recording again.';video.hidden=true;actions.hidden=true;actions.append(close);result.append(close);result.showModal();return}
 const file=new File([blob],filename(state.name,type,!!state.map,state.projectName,state.date),{type});
 lastURL=URL.createObjectURL(blob);video.hidden=false;video.poster=recordingPoster(state.canvas);video.src=lastURL;actions.hidden=false;actions.append(close);
 save.href=lastURL;save.download=file.name;save.target='_blank';save.rel='noopener';
 share.hidden=!navigator.canShare?.({files:[file]});
 share.onclick=async()=>{try{await navigator.share({files:[file],title:'Shot preview'})}catch(error){if(error.name!=='AbortError')message.textContent='Sharing failed. Use Download video instead.'}};
 message.textContent=(state.note?state.note+' ':'')+'Video ready. On iPad, use Save / Share video → Save to Files. 16:9 · 1920 × 1080 · Recording has no audio.';
 result.showModal();
}
async function record(withMap=false){
 const api=bridge(),viewer=api?.viewer(),type=mimeType();
 if(session||!viewer||!type)return;
 const plan=api.plan();if(plan.points.length<2||plan.total<=0){api.status('Add two different waypoints before recording a shot.');return}
 const state={viewer,source:viewer.scene.canvas,type,date:new Date(),projectName:window.OFFSETPlanner?.getPlanName?.(),name:plan.shot?.title||plan.shot?.name||'Shot',framing:window.OFFSETPlannerFraming?.settings(plan.shot),chunks:[],bytes:0,frames:0};
 try{
  // Prepare before setting session: stopping an earlier playback is not an end-of-recording event.
  api.prepare();state.reference=window.OFFSETPlannerReference?.beginRecording();session=state;panel.classList.add('sim-recording');enterClean();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  if(session!==state)return;
  fitRecordingView();api.prepare();
  state.canvas=document.createElement('canvas');[state.canvas.width,state.canvas.height]=dimensions(state.source.width,state.source.height);
  state.ctx=state.canvas.getContext('2d');if(!state.ctx)throw Error('Video capture canvas is unavailable.');
  if(withMap){
   state.monitor=state.canvas;state.monitor.className='sim-record-monitor';
   state.monitor.setAttribute('aria-label','Map and camera recording preview');
   state.ctx.fillStyle='#101b18';state.ctx.fillRect(0,0,state.canvas.width,state.canvas.height);
   state.ctx.fillStyle='#fff';state.ctx.font='36px sans-serif';state.ctx.fillText('Preparing map and camera…',48,80);
   view.append(state.monitor);panel.classList.add('sim-monitoring');
   state.poseAt=fraction=>api.scenePose(plan,fraction);
   api.status('Preparing route and map for video…');
   state.map=await window.OFFSETRecordingMap.prepare(plan,state.poseAt);
   if(session!==state)return;
   state.readback=viewer.scene.globe?.show===false;
  }
  state.stream=state.canvas.captureStream(30);
  state.recorder=new MediaRecorder(state.stream,{mimeType:type,videoBitsPerSecond:6000000});
  state.recorder.ondataavailable=event=>{if(event.data.size){state.chunks.push(event.data);state.bytes+=event.data.size;if(state.bytes>128*1024*1024)finish('Recording stopped at the size limit. The video contains a partial shot.')}};
  state.recorder.onerror=()=>{state.failed=true;finish('Video encoding failed.');};
  state.recorder.onstop=()=>{
   cleanup(state);if(session===state)session=null;
   api.stop();leaveClean();recordButton.disabled=false;ready();
   if(state.failed||!state.frames){api.status('Recording failed. No complete video was saved. Try again in Safari.');return}
   showResult(state);
  };
  state.removeRender=viewer.scene.postRender.addEventListener(()=>{
   try{
    drawFrame(state);state.frames++;
    if(state.recorder.state==='inactive'&&!state.started){
     state.started=true;clearTimeout(state.timer);state.recorder.start(1000);if(state.monitor)back.textContent='● REC · Stop recording';state.reference?.start();api.play();
     state.timer=setTimeout(()=>finish('Recording stopped after five minutes. The video contains a partial shot.'),300000);
    }
   }catch(error){
    state.failed=true;
    if(state.recorder.state==='inactive'){cleanup(state);session=null;leaveClean();ready()}else finish();
    api.status('Recording unavailable: '+error.message);
   }
  });
  back.textContent='Stop recording';recordButton.disabled=mapButton.disabled=true;
  state.timer=setTimeout(()=>{if(!state.started){cleanup(state);session=null;leaveClean();ready();api.status('No 3D frames were available to record. Try again.')}},10000);
 }catch(error){cleanup(state);session=null;leaveClean();ready();api.status('Recording unavailable: '+error.message)}
}
// Offline export. The encoder clock follows shot time, never wall time.
let filmJob=null;
async function loadMuxer(){
 if(window.Mp4Muxer)return;
 await new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const fail=()=>{script.remove();reject(Error('MP4 library unavailable. Check your connection and retry.'))};
  const timer=setTimeout(fail,15000);
  script.src='https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.js';
  script.crossOrigin='anonymous';
  script.integrity='sha384-wr0AQH9RBAKio/g7bHM5245MBCU5B/b0Y9u42cTxRYQQJXKEijZvWEJKL9JG26hs';
  script.onload=()=>{clearTimeout(timer);resolve()};
  script.onerror=()=>{clearTimeout(timer);fail()};
  document.head.append(script);
 });
}
async function filmCodec(seconds){
 if(window.VideoEncoder&&window.VideoFrame){
  for(const codec of ['avc1.640028','avc1.420028','vp09.00.41.08']){
   const config={codec,width:1920,height:1080,framerate:25,latencyMode:'realtime',
    bitrate:Math.min(14000000,Math.floor(900000000/seconds))};
   if(codec.startsWith('avc'))config.avc={format:'avc'};
   try{if((await VideoEncoder.isConfigSupported(config)).supported)return config}catch{}
  }
 }
 throw Error('Offline video encoding unavailable. Try an updated browser or Record shot.');
}
function captureFilmFrame(job,state,film,index){
 return new Promise((resolve,reject)=>{
  const scene=state.viewer.scene,start=performance.now();
  function finish(error){
   clearTimeout(timer);remove();job.cancelFrame=null;
   if(error)reject(error);else resolve();
  }
  const timer=setTimeout(()=>finish(Error('No 3D frame received. Keep this tab visible.')),12000);
  const remove=scene.postRender.addEventListener(()=>{
   try{
    if(!film.ready()||(!film.loaded()&&performance.now()-start<(index?180:6000))){
     scene.requestRender();return;
    }
    drawFrame(state);
    finish();
   }catch(error){finish(error)}
  });
  job.cancelFrame=()=>finish(Error('Render cancelled.'));
  scene.requestRender();
 });
}
async function exportFilm(job,api,plan,weather,lights,trial,progress){
 const viewer=api.viewer(),duration=plan.total/api.telemetry().speed;
 const seconds=trial?Math.min(duration,5):duration;
 if(seconds>300)throw Error('The full shot exceeds five minutes. Try the 5 s test.');
 const config=await filmCodec(seconds);
 await loadMuxer();
 if(job.cancelled)return;
 const count=Math.max(2,Math.round(seconds*25));
 const target=new Mp4Muxer.ArrayBufferTarget();
 const mux=new Mp4Muxer.Muxer({target,video:{codec:config.avc?'avc':'vp9',width:1920,height:1080,frameRate:25},fastStart:'in-memory'});
 const state={viewer,source:viewer.scene.canvas,canvas:document.createElement('canvas'),
  framing:window.OFFSETPlannerFraming?.settings(plan.shot)};
 let encoder,film,failure,bytes=0;
 const check=()=>{
  if(job.cancelled)throw Error('Render cancelled.');
  if(failure)throw failure;
 };
 const camera=viewer.camera;
 const prior={destination:camera.positionWC.clone(),orientation:{heading:camera.heading,pitch:camera.pitch,roll:camera.roll}};
 const controller=viewer.scene.screenSpaceCameraController,collision=controller.enableCollisionDetection;
 const fov=camera.frustum.fov;
 try{
  encoder=new VideoEncoder({output(chunk,meta){
   if(failure)return;
   try{
    bytes+=chunk.byteLength;
    if(bytes>144*1024*1024)throw Error('Video exceeds memory budget. Try a shorter shot.');
    mux.addVideoChunk(chunk,meta);
   }catch(error){failure=error}
  },error:error=>{failure=error}});
  encoder.configure(config);
  if(api.isPlaying())api.stop(false);
  state.reference=window.OFFSETPlannerReference?.beginRecording();
  panel.classList.add('sim-recording');enterClean();back.hidden=true;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  check();fitRecordingView();
  film=api.beginFilm(plan,weather,lights,Number($('film-rebuild').value));
  [state.canvas.width,state.canvas.height]=dimensions();
  state.ctx=state.canvas.getContext('2d',{alpha:false});
  for(let i=0;i<count;i++){
   check();
   const time=seconds*i/(count-1);
   film.move(time,time/duration);
   await state.reference?.seekFrame?.(time);
   check();
   await captureFilmFrame(job,state,film,i);
   const frame=new VideoFrame(state.canvas,{timestamp:i*40000,duration:40000});
   try{encoder.encode(frame,{keyFrame:i%50===0})}finally{frame.close()}
   if(encoder.encodeQueueSize>4)await encoder.flush();
   progress(i+1,count);
  }
  await encoder.flush();check();mux.finalize();
  return {canvas:state.canvas,name:(plan.shot?.title||plan.shot?.name||'Shot')+(trial?'-AI-test':'-AI'),
   recorder:{mimeType:'video/mp4'},chunks:[target.buffer],note:'25 fps · AI Detail · Simulated weather and lighting.'};
 }finally{
  if(encoder&&encoder.state!=='closed')encoder.close();
  cleanup(state);film?.end();leaveClean();
  if(!viewer.isDestroyed()){
   controller.enableCollisionDetection=collision;
   camera.setView(prior);camera.frustum.fov=fov;
  }
  ready();
 }
}
function installFilmExport(){
 const launch=document.createElement('button');
 launch.type='button';launch.className='secondary';launch.textContent='Render in AI';
 (mapRecordingAvailable?mapButton:recordButton).after(launch);
 const dialog=document.createElement('dialog');
 dialog.className='sim-recording-result';dialog.style.maxWidth='400px';
 dialog.innerHTML=`<h2>Render in AI <small style="color:#9dd9ff">ALPHA</small></h2>
  <div id="film-options">
   <p id="film-date"></p>
   <label>Reconstruction · Alpha<select id="film-rebuild"></select></label>
   <p>Simulated facades and foliage. Details may differ from the location.</p>
   <label>Weather<select id="film-weather"><option>Clear / sunny</option><option selected>Partly cloudy</option><option>Overcast</option><option>Rain</option><option>Snow</option><option>Fog</option></select></label>
   <label style="display:flex;align-items:center;gap:8px;margin:12px 0"><input type="checkbox" id="film-lights" checked> City lights after sunset</label>
   <p>Local AI Detail · Simulated weather and window lights. Uses shot time and Auto night. Keep this tab open and visible.</p>
  </div>
  <progress hidden style="width:100%;accent-color:#83dc99"></progress>
  <p role="status"></p><div class="sim-recording-actions"><button type="button" id="film-full">Render MP4</button>
  <button type="button" class="secondary" id="film-test">Test 5 s</button>
  <button type="button" class="secondary" id="film-close">Cancel</button></div>`;
 document.body.append(dialog);
 $('film-rebuild').innerHTML=$('cine-rebuild').innerHTML;
 const meter=dialog.querySelector('progress'),info=dialog.querySelector('[role=status]');
 const full=$('film-full'),test=$('film-test');
 launch.onclick=()=>{
  const api=bridge(),plan=api.plan();
  if(!api.viewer()||!(plan.total>0)){api.status('Add two different waypoints and load 3D before rendering.');return}
  $('film-rebuild').value=$('cine-on').checked?$('cine-rebuild').value:'.67';
  $('film-date').textContent=plan.shot?.date?plan.shot.date+' · '+$('sim-sun-time-label').textContent+' · UTC offset '+$('sim-sun-utc').value:'No shot date · daylight only. Set Shot date for sun and night.';
  info.textContent='1080p · 25 fps · '+(plan.total/api.telemetry().speed).toFixed(1)+' s · Silent MP4';
  dialog.showModal();
 };
 function cancel(){
  if(!filmJob){dialog.close();return}
  filmJob.cancelled=true;filmJob.cancelFrame?.();info.textContent='Cancelling…';
 }
 $('film-close').onclick=cancel;
 dialog.oncancel=e=>{e.preventDefault();cancel()};
 for(const name of ['offset:sim-destroying','visibilitychange'])document.addEventListener(name,()=>{
  if(filmJob&&(name!=='visibilitychange'||document.hidden))cancel();
 });
 async function start(trial){
  if(filmJob)return;
  const api=bridge(),plan=api.plan();
  if(!api.viewer()||!(plan.total>0)){info.textContent='Load a shot with two waypoints first.';return}
  filmJob={cancelled:false};
  meter.hidden=false;meter.value=0;
  full.hidden=test.hidden=$('film-options').hidden=true;
  info.textContent='Preparing 3D detail… Keep this tab visible.';
  try{
   const output=await exportFilm(filmJob,api,plan,$('film-weather').selectedIndex,$('film-lights').checked,trial,(n,total)=>{
    meter.max=total;meter.value=n;info.textContent='Rendering '+Math.floor(n*100/total)+'% · '+n+' / '+total+' frames';
   });
   if(output){dialog.close();showResult(output)}
  }catch(error){info.textContent=error.message}
  finally{
   if(filmJob.cancelled)dialog.close();
   filmJob=null;meter.hidden=true;full.hidden=test.hidden=$('film-options').hidden=false;
  }
 }
 full.onclick=()=>start(false);test.onclick=()=>start(true);
}
if(bridge()?.beginFilm&&document.querySelector('.planner-studio'))installFilmExport();
cleanButton.addEventListener('click',()=>{
 if(clean){leaveClean();return}
 enterClean();if(clean&&!bridge().isPlaying()&&bridge().plan().points.length>1)bridge().play();
});recordButton.addEventListener('click',()=>record());
mapButton.addEventListener('click',()=>record(true));
back.addEventListener('click',()=>{if(session)finish();else leaveClean()});
back.addEventListener('focus',reveal);
view.addEventListener('pointerup',reveal);
seek.addEventListener('pointerdown',event=>{
 if(!clean||session||event.button!==0||seek.disabled)return;
 scrubPointer=event.pointerId;
 if(bridge()?.isPlaying())bridge().stop(false);
 reveal();
});
function finishScrub(event){
 if(scrubPointer===null||event.pointerId!==scrubPointer)return;
 scrubPointer=null;reveal();
}
window.addEventListener('pointerup',finishScrub,true);
window.addEventListener('pointercancel',finishScrub,true);
controls.addEventListener('input',event=>{
 if(!clean||session||event.target!==seek)return;
 if(bridge()?.isPlaying()){
  const requested=seek.value;
  bridge().stop(false);
  seek.value=requested;
 }
 reveal();
},true);
controls.addEventListener('click',reveal);
controls.addEventListener('focusin',reveal);
controls.addEventListener('focusout',reveal);

function playbackShortcut(event){
 if(event.key!==' '&&event.code!=='Space')return;
 if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
 if(session||view.hidden||!bridge()?.viewer()||document.querySelector('dialog[open]'))return;
 const target=event.target;
 if(target.isContentEditable)return;
 const playButton=$('sim-play');
 const playbackTarget=target===seek||target===playButton||(clean&&target===cleanButton);
 if(!playbackTarget&&target.closest('input,textarea,select,button,summary,a[href],video,audio,[role="button"],[role="textbox"]'))return;
 if(seek.disabled||playButton.disabled)return;
 event.preventDefault();
 if(!event.repeat)playButton.click();
}
document.addEventListener('keydown',playbackShortcut);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&clean&&!filmJob){event.preventDefault();event.stopImmediatePropagation();if(session)finish();else leaveClean()}},true);
document.addEventListener('offset:sim-stopped',()=>{if(session?.started)finish()});
document.addEventListener('offset:sim-destroying',()=>{if(session){session.note='Preview closed. The video contains a partial shot.';finish()}leaveClean()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&session)finish('Recording paused because the page was hidden. The video contains a partial shot.')});
for(const name of ['offset:sim-ready','offset:preview-mode-changed'])document.addEventListener(name,ready);
window.addEventListener('resize',fitRecordingView);
window.visualViewport?.addEventListener('resize',fitRecordingView);
window.addEventListener('pagehide',()=>{if(session){cleanup(session);try{session.recorder?.stop()}catch{}session=null}if(lastURL)URL.revokeObjectURL(lastURL)});
ready();
})();
