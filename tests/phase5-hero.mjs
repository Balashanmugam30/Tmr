import { chromium } from 'playwright';
import fs from 'node:fs';
import {authenticatePreviewContext} from './lib/previewAuth.mjs';

const [base='http://127.0.0.1:4173',name='hero',mode='core',repeat='3']=process.argv.slice(2);
const dir='reports/phase5/'+name;
fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({channel:'chromium'});
const profiles=[
  [1440,900,1],[390,844,2],[1366,768,1],[1920,1080,1],[390,844,3],[360,800,2,'low'],
  [1440,900,1,'4g'],[1440,900,1,'cpu'],[390,844,2,'4g-cpu'],[390,844,2,'3g'],
  [390,844,2,'save'],[390,844,2,'reduce'],[820,1180,2],[844,390,2],
];
function observe(){
 performance.setResourceTimingBufferSize(5000);
 const ids=new WeakMap(),data=window.samples={draws:[],decode:[],tasks:[],loaf:[],cls:0};
 const path=x=>x?new URL(x,location.href).pathname:'';
 const blob=Response.prototype.blob,bitmap=window.createImageBitmap,draw=CanvasRenderingContext2D.prototype.drawImage;
 Response.prototype.blob=async function(){const value=await blob.call(this);ids.set(value,path(this.url));return value};
 if(bitmap)window.createImageBitmap=async function(input,...args){
   const t=performance.now(),value=await bitmap.call(window,input,...args);
   const id=ids.get(input)||path(input.currentSrc||input.src);ids.set(value,id);
   if(id?.includes('hero'))data.decode.push(performance.now()-t);
   return value;
 };
 CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
   const id=ids.get(source)||path(source.currentSrc||source.src);
   const r=draw.call(this,source,...args);
   if(this.canvas.closest('section')?.querySelector('h1')){
    data.draws.push({ms:performance.now(),y:scrollY,id,w:source.naturalWidth||source.width,h:source.naturalHeight||source.height,cw:this.canvas.width,ch:this.canvas.height,args});
   }
   return r;
 };
 for(const type of ['longtask','long-animation-frame','layout-shift','largest-contentful-paint']){
  if(PerformanceObserver.supportedEntryTypes.includes(type))new PerformanceObserver(list=>{
   for(const e of list.getEntries()){
    if(type==='layout-shift'){if(!e.hadRecentInput)data.cls+=e.value}
    else if(type==='largest-contentful-paint')data.lcp=e.startTime;
    else if(type==='longtask')data.tasks.push(e.duration);
    else data.loaf.push([e.duration,e.scripts.reduce((v,s)=>v+s.forcedStyleAndLayoutDuration,0)]);
   }
  }).observe({type,buffered:true});
 }
}
function stats(a){const b=a.slice().sort((l,r)=>l-r);return [0.5,0.95,1].map(n=>b[Math.max(0,Math.ceil(n*b.length)-1)]??null)}
function summary(r){
 const {travel,draws,decode,phases}=r;
 const index=d=>d.id?.includes('atlas')?'tile'+d.args.slice(0,2):Number(/frame-(\d+)/.exec(d.id)?.[1]||1)-1;
 const steps=phases.map(({start,end,lastY},i)=>{
 const a=draws.filter(d=>d.ms>=start&&d.ms<=end).filter((d,j,x)=>!j||index(d)!==index(x[j-1]));
 const times=[start,...a.map(d=>d.ms),end];
 const stop=draws.find(d=>d.ms>=end&&index(d)===Math.round(lastY*959/travel));
 return {fps:+(1000*a.length/(end-start)).toFixed(2),hold:stats(times.slice(1).map((t,j)=>t-times[j])),error:stats(a.filter(d=>typeof index(d)==='number').map(d=>Math.abs(index(d)-Math.round(959*d.y/travel)))),first:a[0]?.ms-start,settle:index(draws.filter(d=>d.ms<=end).at(-1)||{id:''})===Math.round(lastY*959/travel)?0:stop?stop.ms-end:null};
 });
 return {steps,decode:stats(decode),sizes:[...new Set(draws.map(d=>d.w+'x'+d.h))],atlas:draws.filter(d=>d.id.includes('atlas')).length,lcp:r.lcp,cls:r.cls,tasks:r.tasks.length,mb:r.resources.reduce((v,s)=>v+s[1],0)/1e6,errors:r.errors};
}
const all={};
for(const [width,height,dpr,variant='normal'] of profiles.slice(mode==='extra'?4:0,['core','single'].includes(mode)?2:mode==='desktop'?4:undefined)){
 for(let i=0;i<Number(repeat);i++){
 const mobile=width<1024,ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:dpr,reducedMotion:variant==='reduce'?'reduce':'no-preference'});
 try{
 if(base!=='https://tmraicarcare.com')await authenticatePreviewContext(ctx,base);
 await ctx.addInitScript(observe);
 await ctx.addInitScript(v=>{
  if(v==='save')Object.defineProperty(navigator.connection,'saveData',{get:()=>true});
  if(v==='low')Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
 },variant);
 const page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
 if(variant.includes('g'))await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:variant==='3g'?300:150,downloadThroughput:variant==='3g'?95000:209715,uploadThroughput:90000});
 if(variant.includes('cpu'))await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message.slice(0,120)));
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text().split('?')[0].slice(0,140))});
 for(const cache of variant==='normal'&&width!==820&&width!==844&&mode!=='single'?['cold','warm']:['cold']){
 const id=[width,dpr,variant,cache,i].join('-');
 await page.goto(base+'/?heroDebug=1',{waitUntil:'domcontentloaded',timeout:65000});
 await page.waitForSelector('section canvas',{state:'attached',timeout:25000});
 await page.waitForTimeout(1250);
 const r=await page.evaluate(async variant=>{
 const el=document.querySelector('section:has(canvas)'), travel=window.__TMR_HERO_TELEMETRY__?.()?.heroTravelPx||el.offsetHeight-2*innerHeight;
 const phases=[];
 if(variant!=='reduce')for(const [goal,duration] of [[.31,2200],[.84,1050],[.2,1550]]){
  const start=performance.now(),from=scrollY;
  await new Promise(done=>{const tick=()=>{
   const progress=Math.min(1,(performance.now()-start)/duration);
   scrollTo(0,Math.round(from+(travel*goal-from)*progress));
   if(progress<1)requestAnimationFrame(tick);else done()
  };tick()});
  const end=performance.now(),lastY=scrollY;
  phases.push({start,end,lastY});
  await new Promise(r=>setTimeout(r,variant.includes('g')?4600:600));
 }
 const resources=performance.getEntriesByType('resource').filter(e=>e.name.includes('hero')).map(e=>[new URL(e.name).pathname,e.transferSize,e.responseStart-e.startTime,e.duration,e.nextHopProtocol]);
 return {...window.samples,travel,phases,resources,heap:performance.memory?.usedJSHeapSize,telemetry:window.__TMR_HERO_TELEMETRY__?.()};
 },variant);
 r.errors=errors;
 fs.writeFileSync(dir+'/'+id+'.json',JSON.stringify(r));
 const s=all[id]=summary(r);
 console.log(id,s.steps.map(p=>p.fps),s.sizes,s.atlas,s.errors.length);
 fs.writeFileSync(dir+'/summary.json',JSON.stringify(all,null,2));
 }
 }catch(e){console.error(width,variant,e.message.split('?')[0]);process.exitCode=1}finally{await ctx.close()}
 }
}
await browser.close();