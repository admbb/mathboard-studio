const pw=require(process.env.LOCALAPPDATA+'/npm-cache/_npx/0781488ce6d8f36f/node_modules/playwright');
module.exports=pw
if(require.main===module)(async()=>{
const b=await pw.chromium.launch({channel:'chrome'})
try{const p=await b.newPage({locale:'zh-CN'})
await p.goto('http://127.0.0.1:5000');await p.waitForTimeout(1300)
const dump=()=>p.evaluate(()=>[...document.querySelectorAll('#root button,#root label,#root .Island,#root .layer-ui__wrapper > *')].map(e=>[e.tagName,e.className,e.title||e.ariaLabel||e.innerText.slice(0,10),e.dataset.testid].join(' ')).join('\n'))
console.log(await dump());console.log(await p.evaluate(()=>Object.keys(window.__mathBoard)))
await p.screenshot({path:'studio/check/before.png'})
await p.keyboard.press('7');await p.waitForTimeout(400);console.log(await dump())
await p.screenshot({path:'studio/check/pen.png'})
}finally{await b.close()}})()
