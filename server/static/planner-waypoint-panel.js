(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const map=$('planner-map'),editor=$('waypoint-editor');
 if(!map||!editor)return;
 const launcher=document.createElement('button');
 launcher.type='button';launcher.className='waypoint-context-launcher secondary';
 launcher.setAttribute('aria-controls','waypoint-editor');launcher.setAttribute('aria-expanded','false');
 const heading=document.createElement('div');heading.className='waypoint-context-heading';
 const title=document.createElement('strong');title.textContent='Waypoint';
 const close=document.createElement('button');close.type='button';close.className='secondary';close.textContent='×';
 close.setAttribute('aria-label','Close waypoint settings');heading.append(title,close);
 editor.prepend(heading);editor.classList.add('waypoint-context-panel');
 map.append(launcher,editor);editor.hidden=true;
 let shotId=null,size=0;
 function show(open){
  const core=window.OFFSETPlanner,shot=core?.getShot();
  const hasPoint=core?.coordsOk(shot?.route?.[core?.getActiveWaypoint()]);
  if(open&&hasPoint)core?.getMap()?.closePopup?.();
  editor.hidden=!(open&&hasPoint);launcher.setAttribute('aria-expanded',String(!editor.hidden));
 }
 function sync(){
  const core=window.OFFSETPlanner,shot=core?.getShot(),next=shot?.route?.length||0;
  const changed=shot?.id!==shotId,added=!changed&&next>size;
  if(changed||!next)show(false);
  shotId=shot?.id;size=next;
  const index=core?.getActiveWaypoint()||0;
  launcher.hidden=!next;launcher.textContent='WP '+(index+1)+' · Edit';
  title.textContent='Waypoint '+(index+1);
  if(added)show(true);
 }
 launcher.addEventListener('click',()=>show(editor.hidden));
 close.addEventListener('click',()=>{
  if($('select-waypoints').getAttribute('aria-pressed')==='true')$('select-waypoints').click();
  show(false);launcher.focus();
 });
 function isolate(){
  if(!window.L)return;
  for(const node of [launcher,editor]){
   window.L.DomEvent.disableClickPropagation(node);
   window.L.DomEvent.disableScrollPropagation(node);
  }
 }
 document.addEventListener('offset:planner-map-ready',isolate);
 document.addEventListener('offset:map-object-selected',()=>show(false));
 document.addEventListener('offset:waypoint-selected',()=>{sync();show(true)});
 document.addEventListener('offset:map-rendered',sync);
 document.addEventListener('offset:shot-rendered',sync);
 isolate();sync();
})();
