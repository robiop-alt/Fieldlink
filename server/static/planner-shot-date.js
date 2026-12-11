(() => {
 'use strict';
 const button=document.getElementById('sim-sun-date');
 const input=document.getElementById('shot-date');
 if(!button||!input)return;
 button.addEventListener('click',()=>{
  if(!window.OFFSETPlanner?.getShot())return;
  // Studio keeps the existing shot editor in a dialog; Classic uses details.
  const dialog=input.closest('dialog');
  if(dialog&&!dialog.open)dialog.showModal();
  for(let parent=input.parentElement;parent;parent=parent.parentElement){
   if(parent.tagName==='DETAILS')parent.open=true;
  }
  input.scrollIntoView({block:'center',behavior:'auto'});
  input.focus({preventScroll:true});
  // Keep the original click activation so supported browsers can open the picker.
  try{input.showPicker?.()}catch{}
 });
})();
