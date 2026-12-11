const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../static/planner-shot-date.js'),'utf8');
function setup({studio=false,pickerThrows=false,shot=true}={}){
 let click,focused=0,scrolled=0,picked=0;
 const dialog={tagName:'DIALOG',open:false,showModal(){this.open=true}},details={tagName:'DETAILS',open:false,parentElement:studio?dialog:null};
 const input={value:'',parentElement:details,closest:()=>studio?dialog:null,scrollIntoView(){scrolled++},focus(){focused++},showPicker(){picked++;if(pickerThrows)throw Error('Unavailable')}};
 const button={addEventListener:(_,fn)=>click=fn};
 vm.runInNewContext(source,{document:{getElementById:id=>id==='shot-date'?input:button},window:{OFFSETPlanner:{getShot:()=>shot?{}:null}}});
 return {click,dialog,details,input,counts:()=>[focused,scrolled,picked]};
}
test('Studio date action opens the inspector and Shot info then focuses date without inventing one',()=>{
 const x=setup({studio:true});x.click();assert.equal(x.dialog.open,true);assert.equal(x.details.open,true);assert.deepEqual(x.counts(),[1,1,1]);assert.equal(x.input.value,'');
});
test('Classic date action unfolds its editor and survives unsupported native picker',()=>{
 const x=setup({pickerThrows:true});assert.doesNotThrow(x.click);assert.equal(x.details.open,true);assert.deepEqual(x.counts(),[1,1,1]);
});
test('no active shot leaves the editor untouched',()=>{
 const x=setup({studio:true,shot:false});x.click();assert.equal(x.dialog.open,false);assert.deepEqual(x.counts(),[0,0,0]);
});
test('both pages use an accessible button with shared date navigation',()=>{
 for(const page of ['planner.html','planner-studio.html']){
  const html=fs.readFileSync(path.join(__dirname,'../static',page),'utf8');
  assert.match(html,/<button type="button" id="sim-sun-date"/);assert.match(html,/planner-shot-date.js\?v=20261211-1/);
 }
});
