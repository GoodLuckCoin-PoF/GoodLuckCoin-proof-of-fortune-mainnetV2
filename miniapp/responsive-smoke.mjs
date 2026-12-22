import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {POLICIES} from './ui-model.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../dist-miniapp');
const pin=JSON.parse(readFileSync(new URL('../candidate.json',import.meta.url)));
const now=Math.floor(Date.now()/1000);
const term={registered:true,selected:pin.admin,current:{period:998805,end:now+1800,pot:'10000000000',total:100,count:10},history:{period:998804,end:now-5,pot:'10000000000',total:100,count:10,award:'1000000000',closed:true,claimed:false}};
const data={candidate:pin,vaultState:'active',governanceState:'active',publishedReady:true,config:{bound:true,epoch:1},terminal:term,service:{owner:pin.admin,ready:true,publicKey:"ab".repeat(32)},governance:{epoch:1,rule:1,credit:'1000000000000',serial:1,params:Object.keys(POLICIES).map(id=>({id:Number(id),value:'1000000000',last:0})),items:[],withdrawals:[]}};
const s=createServer((req,res)=>{const u=new URL(req.url,'http://localhost');let body,mime='application/json';if(u.pathname==='/api/session')body=JSON.stringify(data);else if(u.pathname==='/api/dex-status')body=JSON.stringify({ready:false,reason:'Пул GLC/TON ещё не создан',glc:'12345678901234567',ton:'10000000000'});else if(u.pathname==='/api/chain')body=JSON.stringify({chain:{vault:pin.vault,head:'f'.repeat(64),blockCount:0,finalized:1997600,rounds:[]},blocks:[]});else if(u.pathname==='/tonconnect-manifest.json')body=JSON.stringify({url:'http://localhost',name:'GLC fixture',iconUrl:'http://localhost/icon.png'});else{try{const f=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));assert(f.startsWith(root+'/'));body=readFileSync(f);mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[extname(f)]||'application/octet-stream'}catch{res.writeHead(404);res.end();return}}res.writeHead(200,{'Content-Type':mime});res.end(body)});
await new Promise(r=>s.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const origin='http://127.0.0.1:'+s.address().port;
 for(const language of ['ru','en'])for(const width of [320,360,375,390,430,768]){
  const page=await browser.newPage({viewport:{width,height:800}});const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.addInitScript(l=>{if(!localStorage.getItem('glc-mainnet-language'))localStorage.setItem('glc-mainnet-language',l)},language);await page.goto(origin);await page.locator('.nav').waitFor();
  for(const [i,name] of (language==='ru'?['Главная','Награды','Блоки','GLCIP','Ещё']:['Home','Rewards','Blocks','GLCIP','More']).entries()){
   await page.locator('.nav button').filter({hasText:name}).click();
   if(i===4)await page.getByText(language==='ru'?'Терминал работает':'Terminal is operational',{exact:true}).waitFor();
   if(i===3)await page.getByText(language==='ru'?'Новое предложение':'New proposal',{exact:true}).waitFor();
   const issues=await page.evaluate(()=>{
    const w=innerWidth,issues=[];for(const e of document.querySelectorAll('.shell .card,.shell button.primary,.shell button.secondary,.shell input,.shell select,.shell textarea,.shell .nav button,.shell .tile')){
     const r=e.getBoundingClientRect();if(!r.width||!r.height)continue;
     if(r.left< -1||r.right>w+1)issues.push('overflow '+e.tagName+' '+e.textContent.slice(0,30));
     if(e.matches('button.primary,button.secondary,input,select')&&r.height<51)issues.push('height '+r.height+' '+e.textContent.slice(0,30));
    }return issues;
   });assert.deepEqual(issues,[],width+' '+name);if(language==='en')assert(!/[А-Яа-яЁё]/.test(await page.locator('.shell').innerText()),name+' contains Russian text');
  }
  await page.getByRole('button',{name:language==='ru'?'EN':'RU',exact:true}).click();await page.waitForFunction(l=>document.documentElement.lang===l,language==='ru'?'en':'ru');await page.locator('.nav').waitFor();assert.equal(await page.locator('.nav button.active').innerText(),language==='ru'?'More':'Ещё');assert.deepEqual(errors,[],width+' runtime');await page.close();console.log('BILINGUAL_RESPONSIVE_5_TABS_OK',language,width);
 }
}finally{await browser?.close();s.close();}
