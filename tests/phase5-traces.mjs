import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:4173');
if (base.hostname !== '127.0.0.1') throw new Error('Record only local traces without authentication');
const dir = 'reports/phase5/devtools/';
mkdirSync(dir,{recursive:true});
const browser = await chromium.launch({channel:'chromium'});
const summary = {};
try {
 for(const width of [1440,390]){
  const mobile = width === 390, height = mobile ? 844 : 900;
  const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
  const cdp = await page.context().newCDPSession(page);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  async function record(name, work){
    const key=width+'-'+name, before=await metrics();
    const events=[];
    const collect=e=>events.push(...e.value);
    cdp.on('Tracing.dataCollected',collect);
    await cdp.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline.frame,v8,blink.user_timing,loading,cc,gpu',transferMode:'ReportEvents'});
    await work();
    const end=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.end');await end;
    cdp.off('Tracing.dataCollected',collect);
    const after=await metrics();
    writeFileSync(dir+key+'.json.gz',gzipSync(JSON.stringify({traceEvents:events}),{level:1}));
    const byName={};
    for (const e of events) {
      if (!/^(Layout|Paint|RasterTask|Decode Image|ImageDecodeTask|CompositeLayers|UpdateLayoutTree|DroppedFrame|DrawFrame|RunTask|AnimationFrame::Presentation)$/.test(e.name))continue;
      const row=byName[e.name]??={count:0,ms:0,max:0};
      row.count++;row.ms+=(e.dur||0)/1000;row.max=Math.max(row.max,(e.dur||0)/1000);
    }
    summary[key]={byName,errors,before,after,resources:await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>[new URL(e.name).pathname,e.startTime,e.responseStart,e.responseEnd,e.transferSize,e.nextHopProtocol]))};
    writeFileSync(dir+'traces.json',JSON.stringify(summary));
    console.log(key,events.length,after.JSHeapUsedSize,after.LayoutCount-before.LayoutCount);
  }
  await record('startup',async()=>{
    await page.goto(base.href,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('section canvas');await page.waitForTimeout(1250);
  });
  const travel=await page.evaluate(()=>document.querySelector('section:has(canvas)').offsetHeight-2*innerHeight);
  const scrub=async(to,ms)=>page.evaluate(([goal,ms])=>new Promise(done=>{
    const from=scrollY,start=performance.now();
    function tick(){
      const t=Math.min(1,(performance.now()-start)/ms);
      scrollTo(0,from+(goal-from)*t);
      if(t===1)done();else requestAnimationFrame(tick);
    }
    tick();
  }),[to,ms]);
  await record('forward',()=>scrub(travel*.7,1800));
  await record('reverse',()=>scrub(travel*.29,1200));
  await record('exit',async()=>{await scrub(travel+height*.78,1800);await page.waitForTimeout(740)});
  await record('services',async()=>{
    await page.goto(new URL('/services',base).href,{waitUntil:'domcontentloaded'});
    await page.locator('main h1').first().waitFor();await page.waitForTimeout(450);
    await page.mouse.move(35,170);await page.mouse.move(width-90,height*.65,{steps:38});
    await page.waitForTimeout(500);
  });
  await record('navigation',async()=>{
    await page.evaluate(()=>document.querySelector('a[href="/products"]').click());
    await page.waitForURL('**/products',{timeout:5000});await page.waitForTimeout(520);
    await page.goBack();await page.waitForTimeout(420);
  });
  await page.close();
 }
}finally{await browser.close()}