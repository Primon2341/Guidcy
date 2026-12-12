const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),vm=require('node:vm');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'browser-flow.test.cjs'),'utf8'),start=source.indexOf('const fakeSupabase =');
const fixture=vm.runInNewContext(source.slice(start,source.indexOf('\n(async',start))+'\nfakeSupabase');
const photo='/assets/images/guidcy-mark.png',oldPhoto='/assets/images/footer-logo.webp';
const sdk=fixture+`
(function(){
 const original=supabase.createClient;
 supabase.createClient=function(){
  const c=original.apply(this,arguments),rpc=c.rpc;
  c.rpc=async function(name,args){
   if(name==='community_profile')return {data:{id:'expert-profile',name:'Test Expert',consultant_id:'test-expert',avatar_url:window.__publicPhoto??sessionStorage.getItem('__canonicalPhoto')??'/assets/images/guidcy-mark.png',headline:'Career Coach'},error:null};
   if(name==='community_people')return {data:[],error:null};
   if(name==='community_update_photo'){window.__publicPhoto=args.p_value||'';sessionStorage.setItem('__canonicalPhoto',window.__publicPhoto);return {data:{id:'expert-profile',avatar_url:window.__publicPhoto},error:null};}
   return rpc.apply(this,arguments);
  };
  return c;
 };
})();
`;
const root=path.resolve(__dirname,'../public'),mime={'.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{let file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,'index.html');res.setHeader('content-type',mime[path.extname(file)]||'text/html');fs.createReadStream(file).pipe(res)});
(async()=>{let browser;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const ctx=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 await ctx.addInitScript(oldPhoto=>{
  const user={id:'expert-profile',email:'expert@example.com',user_metadata:{role:'consultant',full_name:'Test Expert',picture:oldPhoto}};
  window.__guidcyTestAuthUser=user;window.__guidcyTestProfile={id:user.id,email:user.email,full_name:'Test Expert',role:'consultant',avatar_url:oldPhoto};
  localStorage.setItem('sb-lsthngfxehayeqyctkla-auth-token',JSON.stringify({user}));
  localStorage.setItem('guidcy_profile_avatar::id::expert-profile',oldPhoto);
 },oldPhoto);
 await ctx.route('**/*',route=>{const url=route.request().url();if(url.includes('/assets/vendor/supabase.js'))return route.fulfill({contentType:'text/javascript',body:sdk});return url.startsWith(origin)&&!url.includes('/api/')?route.continue():route.abort();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/consultant-dashboard?tab=settings');await page.waitForFunction(()=>window.__guidcyAuthReadyFired);await page.waitForSelector('#cd-name');await page.waitForSelector('#cd-exp-list');await page.waitForTimeout(500);
 await page.locator('[data-cookie-choice=reject]').first().click();
 for(const width of [320,390,768,1024,1365,1920]){
  await page.setViewportSize({width,height:900});
  const overflow=await page.locator('#cdash-main').evaluate(panel=>{
   const bounds=panel.getBoundingClientRect();
   return [...panel.querySelectorAll('.guidcy-bank-card,.field,input:not([type=checkbox]),textarea,select,.guidcy-exp-section,.guidcy-exp-head,button')].filter(el=>el.getClientRects().length&&getComputedStyle(el).position!=='absolute').filter(el=>{const r=el.getBoundingClientRect(),container=el.classList.contains('guidcy-bank-card')?bounds:el.closest('.guidcy-bank-card')?.getBoundingClientRect()||bounds;return r.right>container.right+1||r.left<container.left-1}).map(el=>({tag:el.tagName,id:el.id,class:el.className,width:el.offsetWidth}));
  });
  const grid=await page.locator('#cdash-main .guidcy-bank-grid').evaluate(el=>({width:el.getBoundingClientRect().width,columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,align:getComputedStyle(el).alignItems}));
  assert.ok(grid.width<=1100);assert.equal(grid.align,'start');
  assert.equal(grid.columns,width<=1100?1:2);
  assert.deepEqual(overflow,[],'Settings controls fit their dashboard at '+width);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:'/private/tmp/guidcy-consultant-settings-'+width+'.png',fullPage:false});
 }
 const dashboardPhoto=()=>page.locator('#cdash-av').evaluate(el=>getComputedStyle(el).backgroundImage);
 assert.ok((await dashboardPhoto()).includes(photo),'dashboard uses the public profile photo');
 await page.evaluate(()=>window.guidcyNavigate('/'));await page.waitForSelector('#gnet-me .gnet-me-photo img');
 assert.equal(new URL(await page.locator('#gnet-me .gnet-me-photo img').getAttribute('src'),origin).pathname,photo);
 await page.evaluate(async()=>{await window.guidcyUpdateProfilePhoto('/assets/images/careers-work.webp')});
 await page.waitForFunction(()=>document.querySelector('#gnet-me .gnet-me-photo img')?.src.includes('/assets/images/careers-work.webp'));
 assert.ok((await dashboardPhoto()).includes('/assets/images/careers-work.webp'),'a saved photo updates both views');
 await page.evaluate(async()=>{await window.guidcyUpdateProfilePhoto('')});
 await page.waitForFunction(()=>!document.querySelector('#gnet-me .gnet-me-photo img'));
 assert.equal(await dashboardPhoto(),'none','removing a photo clears the cached dashboard picture');
 await page.reload();await page.waitForFunction(()=>window.__guidcyAuthReadyFired);
 await page.waitForSelector('#gnet-me .gnet-me-photo');
 assert.equal(await page.locator('#gnet-me .gnet-me-photo img').count(),0,'a removed photo stays removed on refresh');
 assert.equal(await dashboardPhoto(),'none','refresh cannot revive a stale dashboard photo');
 assert.deepEqual(errors,[]);
 console.log('Consultant settings sizing and consistent profile photos passed.');await ctx.close();
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}})().catch(e=>{console.error(e);process.exitCode=1});
