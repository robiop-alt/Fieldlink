(() => {
 'use strict';
 const workspace=document.querySelector('.planner-studio .planner-workspace');
 const camera=workspace?.querySelector('.studio-camera-slot');
 if(!workspace||!camera)return;
 const key='offset-studio-map-share-v1',initial=.38;
 let preference=initial,drag=null,queued=false;
 try{const saved=Number(localStorage.getItem(key));if(saved>=.24&&saved<=.72)preference=saved}catch{}
 const divider=document.createElement('div');divider.className='studio-workspace-divider';
 divider.tabIndex=0;divider.setAttribute('role','separator');divider.setAttribute('aria-orientation','vertical');
 divider.setAttribute('aria-label','Resize map and shot preview');
 divider.title='Drag to resize map and camera · double-click to reset';
 workspace.insertBefore(divider,camera);
 const wide=window.matchMedia('(min-width:851px)');
 function bounds(){
  const width=Math.max(1,workspace.getBoundingClientRect().width-24);
  return {width,min:Math.max(.24,Math.min(.45,240/width)),max:Math.min(.72,Math.max(.55,1-300/width))};
 }
 function constrain(value){const limit=bounds();return Math.max(limit.min,Math.min(limit.max,value))}
 function apply(){
  const share=constrain(preference),limit=bounds();
  workspace.style.setProperty('--studio-map-size',(share*100)+'fr');
  workspace.style.setProperty('--studio-camera-size',((1-share)*100)+'fr');
  divider.setAttribute('aria-valuemin',String(Math.round(limit.min*100)));
  divider.setAttribute('aria-valuemax',String(Math.round(limit.max*100)));
  divider.setAttribute('aria-valuenow',String(Math.round(share*100)));
  divider.setAttribute('aria-valuetext','Map '+Math.round(share*100)+'%, camera '+Math.round((1-share)*100)+'%');
  divider.tabIndex=wide.matches?0:-1;
  if(queued)return;queued=true;
  requestAnimationFrame(()=>{
   queued=false;
   window.OFFSETPlanner?.getMap()?.invalidateSize({pan:false});
   window.OFFSETPlannerPresentation?.resize();
  });
 }
 function save(){try{localStorage.setItem(key,String(preference))}catch{}}
 function finish(commit){
  if(!drag)return;
  const previous=drag;drag=null;
  workspace.classList.remove('studio-workspace-resizing');
  if(!commit)preference=previous.share;
  if(divider.hasPointerCapture?.(previous.id))divider.releasePointerCapture(previous.id);
  apply();if(commit)save();
 }
 divider.addEventListener('pointerdown',event=>{
  if(!wide.matches||event.isPrimary===false||event.button!==0)return;
  event.preventDefault();divider.focus();
  drag={id:event.pointerId,x:event.clientX,share:constrain(preference),width:bounds().width};
  divider.setPointerCapture(event.pointerId);workspace.classList.add('studio-workspace-resizing');
 });
 divider.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.id)return;
  preference=constrain(drag.share+(event.clientX-drag.x)/drag.width);apply();
 });
 divider.addEventListener('pointerup',event=>{if(event.pointerId===drag?.id)finish(true)});
 divider.addEventListener('pointercancel',event=>{if(event.pointerId===drag?.id)finish(false)});
 divider.addEventListener('lostpointercapture',()=>finish(true));
 divider.addEventListener('dblclick',()=>{preference=initial;apply();save()});
 divider.addEventListener('keydown',event=>{
  if(!wide.matches)return;
  if(event.key==='Escape'&&drag){event.preventDefault();finish(false);return}
  const step=event.shiftKey ? .1 : .02,share=constrain(preference),limit=bounds();
  const next={ArrowLeft:share-step,ArrowRight:share+step,Home:limit.min,End:limit.max}[event.key];
  if(next===undefined)return;
  event.preventDefault();preference=constrain(next);apply();save();
 });
 window.addEventListener('resize',()=>{if(drag)finish(false);apply()});
 wide.addEventListener('change',()=>{if(drag)finish(false);apply()});
 apply();
})();
