import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {authenticatePreviewContext, redactSecrets} from './lib/previewAuth.mjs';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173';
const [label = 'local', mode = 'all'] = process.argv.slice(2);
const before = mode === 'before';
const dir = 'reports/phase5/responsive/' + label;
fs.mkdirSync(dir, {recursive:true});
const sizes = [[320,568],[360,640],[360,800],[375,667],[375,812],[390,844],[393,873],
  [412,915],[430,932],[600,960],[768,1024],[820,1180],[1024,768],[1280,720],[1366,768],
  [1440,900],[1536,864],[1920,1080],[2560,1440],[3440,1440],[844,390],[568,320],[1180,820]];
const browser = await chromium.launch({channel:'chromium'});
const report = {base,version:browser.version(),matrix:[],motion:[],errors:[]};
const write = () => fs.writeFileSync(dir + '/result.json',redactSecrets(JSON.stringify(report,null,2)));
function observePixels() {
  const ids=new WeakMap(), blob=Response.prototype.blob, create=window.createImageBitmap;
  const draw=CanvasRenderingContext2D.prototype.drawImage;
  const data=window.drawEvidence={draws:[],comparisons:[],captionSamples:0,overlaps:0};
  function sampleCaptions(){
    const panels=document.querySelectorAll('.hero-caption .hero-overlay-panel');
    if(panels.length){
      data.captionSamples++;
      if([...panels].filter(panel=>Number(getComputedStyle(panel).opacity)>.1).length>1)data.overlaps++;
    }
    requestAnimationFrame(sampleCaptions);
  }
  requestAnimationFrame(sampleCaptions);
  const path=s=>s?new URL(s,location.href).pathname:'';
  Response.prototype.blob=async function(){const b=await blob.call(this);ids.set(b,path(this.url));return b};
  window.createImageBitmap=async function(input,...args){
    const image=await create.call(window,input,...args);
    ids.set(image,ids.get(input)||path(input.currentSrc));return image;
  };
  CanvasRenderingContext2D.prototype.drawImage=function(src,...args) {
    const r=draw.call(this,src,...args);
    if(!this.canvas.closest('section')?.querySelector('h1'))return r;
    const w=src.naturalWidth||src.width,h=src.naturalHeight||src.height;
    const id=ids.get(src)||path(src.currentSrc);
    const row={t:performance.now(),id,w,h,buffer:[this.canvas.width,this.canvas.height],args,y:scrollY};
    data.draws.push(row);
    // Small readbacks only in the separate visual run, never the FPS benchmark.
    if([1,7,15,29,51,85].includes(data.draws.length)){
      const ref=document.createElement('canvas');
      ref.width=this.canvas.width;ref.height=this.canvas.height;
      const ctx=ref.getContext('2d',{alpha:false});
      draw.call(ctx,src,...args);
      let error=0,light=0,count=0;
      for(const f of [.25,.5,.7,.9]){
        const y=Math.floor(f*ref.height);
        const expected=ctx.getImageData(0,y,ref.width,1).data;
        const actual=this.getImageData(0,y,ref.width,1).data;
        for(let i=0;i<actual.length;i+=4) {
          if(f>=.7)light+=(actual[i]+actual[i+1]+actual[i+2])/3;
          for(let j=i;j<i+3;j++){error+=Math.abs(expected[j]-actual[j]);count++}
        }
      }
      data.comparisons.push({id,y:scrollY,meanAbsError:error/count,lowerLuma:light/(2*ref.width)});
    }
    return r;
  };
}
async function context(width,height,dpr,motion=false) {
  const mobile=width<=1024;
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr,isMobile:mobile,hasTouch:mobile,
    ...(motion?{recordVideo:{dir,size:{width,height}}}:{})});
  await authenticatePreviewContext(ctx,base);
  if(motion)await ctx.addInitScript(observePixels);
  const p=await ctx.newPage();
  p.on('pageerror',err=>report.errors.push([width,err.message]));
  p.on('console',m=>{if(m.type()==='error')report.errors.push([width,m.text().split('?')[0]])});
  return {ctx,p};
}
const shot=async (p,name)=>p.screenshot({path:dir+'/'+name+'.jpg',quality:92,type:'jpeg',scale:'css',timeout:15000});
async function geometry(p){
 return p.evaluate(()=>{
  const section=document.querySelector('section:has(canvas)');
  const canvas=section.querySelector('canvas'),rect=canvas.getBoundingClientRect();
  const wa=document.querySelector('.tmr-wa-float a')?.getBoundingClientRect();
  const h=section.querySelector('.hero-overlay-panel[aria-hidden="false"]')?.getBoundingClientRect();
  const badge=section.querySelector('.hero-controls > div:last-child')?.getBoundingClientRect();
  const overlaps=(a,b)=>!!a&&!!b&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  return {screen:[innerWidth,innerHeight,devicePixelRatio],overflow:document.documentElement.scrollWidth-innerWidth,
    rect:[rect.x,rect.y,rect.width,rect.height],buffer:[canvas.width,canvas.height],
    title:h?[h.top,h.bottom,h.width]:null,clipped:!h||h.top<0||h.bottom>innerHeight||h.right>innerWidth+.5||h.left<-.5,
    collision:overlaps(h,wa)||overlaps(wa,badge),opacity:getComputedStyle(canvas).opacity,
    currentSrc:new URL(section.querySelector('img').currentSrc).pathname,
    poster:[section.querySelector('img').naturalWidth,section.querySelector('img').naturalHeight]};
 });
}
async function open(p){
 await p.goto(base+'/',{waitUntil:'domcontentloaded'});
 await p.locator('section:has(canvas) h1').first().waitFor();
 await p.waitForFunction(()=>document.querySelector('section:has(canvas) img')?.naturalWidth>0);
 await p.evaluate(()=>document.fonts.ready);
}
async function matrix(){
 for(const [width,height] of sizes) {
  const {ctx,p}=await context(width,height,width<=430?(width===390?3:2):width<=1024?2:1);
  try{
    await open(p);
    await p.waitForFunction(()=>getComputedStyle(document.querySelector('section canvas')).opacity==='1',null,{timeout:10000});
    const r=await geometry(p);report.matrix.push(r);
    if(r.overflow>1||r.clipped||r.collision||r.rect[1]!==0||r.rect[3]<height-1||String(r.buffer)!==String(r.poster))report.errors.push(r);
    await shot(p,width+'x'+height);
    if(width===390||width===768||width===1366){
      for(const [w,h] of [[width,height-64],[height,width],[width,height]]){
        await p.setViewportSize({width:w,height:h});
        await p.waitForTimeout(500);
        const resize=await geometry(p);
        report.matrix.push({...resize,resize:true});
        if(resize.overflow>1||resize.clipped||resize.collision||String(resize.buffer)!==String(resize.poster))report.errors.push(resize);
      }
    }
  }catch(e){report.errors.push([width,e.message.slice(0,200)])}finally{await ctx.close();write()}
 }
}
async function motion(width,height){
 const {ctx,p}=await context(width,height,width===390?2:1,true);
 const video=p.video(),requests=[];
 try{
  p.on('request',r=>{const path=new URL(r.url()).pathname;if(path.includes('hero'))requests.push(path)});
  await open(p);
  await p.waitForTimeout(700);
  const prefix=width+'-';
  await shot(p,prefix+'home');
  const cdp=await ctx.newCDPSession(p);
  if(width===390) {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:215,y:720}]});
    for(let i=1;i<=18;++i){
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:215,y:720-i*27}]});
      await p.waitForTimeout(24);
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else{
    for(let i=0;i<14;i++){await p.mouse.wheel(0,98);await p.waitForTimeout(35)}
    await p.mouse.wheel(0,-380);
  }
  await p.waitForTimeout(750);
  const travel=await p.evaluate(()=>document.querySelector('section:has(canvas)').offsetHeight-2*innerHeight);
  const poses=[];
  for(const [goal,ms] of [[.48,1600],[.91,740],[.26,1040],[.93,1600],[1+height/travel*.68,950]]){
    await p.evaluate(([y,ms])=>{
      const start=performance.now(),from=scrollY;
      window.done=false;
      const tick=()=>{const t=Math.min(1,(performance.now()-start)/ms);
        scrollTo(0,from+(y-from)*t);if(t<1)requestAnimationFrame(tick);else window.done=true;
      };tick();
    },[travel*goal,ms]);
    await p.waitForTimeout(ms*.4);
    // Capture the visible compositor surface. A document clip can move
    // between the scroll offset measurement and the screenshot itself.
    const capture=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:92,fromSurface:true,captureBeyondViewport:false});
    fs.writeFileSync(dir+'/'+prefix+'motion-'+goal.toFixed(2)+'.jpg',Buffer.from(capture.data,'base64'));
    await p.waitForFunction(()=>window.done);
    await p.waitForTimeout(400);
    poses.push(await geometry(p));
  }
  await p.waitForTimeout(600);
  await shot(p,prefix+'manifesto');
  const obs=await p.evaluate(()=>window.drawEvidence);
  report.motion.push({width,requests,poses,...obs});
  if(!before){
    if(!obs.captionSamples||obs.overlaps)report.errors.push({width,overlaps:obs.overlaps,samples:obs.captionSamples});
    const expected=width===390?[900,1600]:[1920,1080];
    const bad=obs.draws.filter(d=>String(d.buffer)!==String(expected)||d.w!==expected[0]||d.h!==expected[1]||
      d.args.length!==2||!requests.includes(d.id)||!d.id.startsWith(width===390?'/hero-sequence-portrait-v1/':'/hero-sequence/'));
    if(obs.draws.length < 6 || !obs.draws.some(d=>d.y>0)||bad.length||requests.some(s=>/atlas|sequence-mobile/.test(s)))report.errors.push({width,bad:bad.slice(0,3),draws:obs.draws.length});
    if(!obs.comparisons.length||obs.comparisons.some(x=>x.meanAbsError>1||x.lowerLuma<5))report.errors.push(obs.comparisons);
    if(poses.slice(0,4).some(x=>x.clipped||x.opacity!=='1'||x.collision))report.errors.push(poses);
  }
  await p.evaluate(()=>scrollTo(0,0));await p.waitForTimeout(700);
  if(width===390){
    await p.getByRole('button',{name:'Toggle Navigation Menu'}).click({timeout:3500}).catch(()=>{});
    await p.waitForTimeout(500);await shot(p,prefix+'menu');await p.keyboard.press('Escape');
  }
  for(const route of ['services','gallery','contact']){
    await p.goto(base+'/'+route,{waitUntil:'domcontentloaded'});
    await p.locator('main h1').first().waitFor();
    await p.waitForTimeout(1000);
    if(route==='services'){await p.mouse.move(width*.3,240);await p.mouse.move(width*.7,360,{steps:15})}
    await shot(p,prefix+route);
  }
 }catch(e){report.errors.push([width,e.message.slice(0,250)])}finally{
  await ctx.close();await video.saveAs(dir+'/'+width+'.webm');await video.delete();write();
 }
}
try {
 if(mode==='all'||mode==='matrix')await matrix();
 if(mode!=='matrix'){await motion(390,844);await motion(1440,900)}
}finally{await browser.close();write()}
console.log(JSON.stringify({label,matrix:report.matrix.length,draws:report.motion.map(x=>x.draws.length),errors:report.errors.length}));
assert.equal(report.errors.length,0,'Inspect result.json for details');
