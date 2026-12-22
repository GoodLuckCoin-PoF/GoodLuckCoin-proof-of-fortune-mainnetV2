import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Address,Cell} from '@ton/core';
import {loadInstance} from './terminal-instance.mjs';
import {terminalEndpoint} from './terminal-http.mjs';
import {MASTER,MASTER_HASH,WALLET_HASH,buildCandidate} from './candidate-release.mjs';
import {createStage2Rpc} from './base/server/stage2-rpc.mjs';
import {dexStatus,dexPrepare,dexCreate,dexReconcile} from './dex-live.mjs';
import {terminalState,terminalYear} from './terminal-state.mjs';
import {readGovernance} from './governance-state.mjs';
import {governedConfig,rewardEscrowAddress,checkedCode} from './stage2-sdk.mjs';
import {miniappState,memberCheckpoint,tokenWalletFor} from './miniapp-state.mjs';
import {ledgerReader,ledgerParams} from './admin-ledger.mjs';
import {rebuildFinalizedChain} from './rebuild-chain.mjs';
const candidate=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url)));
if(JSON.stringify(candidate)!==JSON.stringify(await buildCandidate()))throw Error('Candidate manifest changed');
const rpc=createStage2Rpc({interactive:false}),vault=Address.parse(candidate.vault),gov=Address.parse(candidate.governance),art=candidate.art;
const origin=process.env.GLC_STAGE3_ORIGIN||'http://localhost:3201/';
const url=new URL(origin);if(url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/')||!((url.protocol==='https:')||(url.protocol==='http:'&&url.hostname==='localhost')))throw Error('Invalid public origin');
const port=Number(process.env.GLC_TERMINAL_PORT||3201);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid terminal port');
const instance=loadInstance(process.env.GLC_TERMINAL_IDENTITY_FILE,vault);
const root=resolve(dirname(fileURLToPath(import.meta.url)),'dist-miniapp');
const serial=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?v.toString():v);
let identity=null;
async function checkMaster(){
 if(identity&&Date.now()-identity<60_000)return;
 const m=await rpc.account(MASTER);if(m.state!=='active'||m.code.hash().toString('hex')!==MASTER_HASH)throw Error('Master pin mismatch');
 const md=await rpc.get(MASTER,'get_jetton_data');md.readBigNumber();md.readBigNumber();md.readAddressOpt();md.readCell();if(md.readCell().hash().toString('hex')!==WALLET_HASH)throw Error('Live Master wallet code mismatch');
 for(const [a,expected] of [[gov,candidate.custody],[vault,candidate.wallet]]){const w=(await rpc.get(MASTER,'get_wallet_address',[a])).readAddress();if(w.toRawString()!==expected)throw Error('Wallet derivation mismatch');}identity=Date.now();
}
await rpc.verifyNetwork();
await checkMaster();
async function status(owner,period){
 await checkMaster();
 const a=await rpc.account(gov),v=await rpc.account(vault);
 let governance=null,config=null,terminal=null,serviceReady=false;
 if(a.state==='active'){if(a.code.hash().toString('hex')!==candidate.governanceHash)throw Error('Governance code mismatch');governance=readGovernance(a.data,owner);if(governance.master!==candidate.master||governance.walletHash!==WALLET_HASH||governance.rule!==candidate.rule)throw Error('Governance binding mismatch');}
 else if(a.state!=='uninitialized')throw Error('Governance frozen');
 if(v.state==='active'){if(v.code.hash().toString('hex')!==art.vault.codeHash)throw Error('Vault code mismatch');const c=governedConfig(v.data);if(c.master.toRawString()!==candidate.master||c.governance.toRawString()!==candidate.governance||c.admin.toRawString()!==candidate.admin||!c.escrowCode.equals(checkedCode(art.escrow))||c.walletCode.hash().toString('hex')!==WALLET_HASH||(c.wallet&&c.wallet.toRawString()!==candidate.wallet))throw Error('Vault binding mismatch');config={bound:!!c.wallet,epoch:c.epoch,reserve:v.data.beginParse().loadUintBig(120).toString()};terminal=terminalState(v.data,owner,Math.floor(Date.now()/1000),period);serviceReady=terminalState(v.data,instance.terminal,Math.floor(Date.now()/1000)).publicKey===instance.publicKey;}
 else if(v.state!=='uninitialized')throw Error('Vault frozen');
 const publishedReady=Boolean(config?.bound&&governance&&config.epoch===governance.epoch&&BigInt(config.reserve)>=BigInt(governance.params.find(p=>p.id===5).value)&&serviceReady);
 return {candidate,governance,config,terminal,publishedReady,service:{owner:instance.terminal,publicKey:instance.publicKey,ready:serviceReady,origin},governanceState:a.state,vaultState:v.state,now:Math.floor(Date.now()/1000)};
}
const ledger=ledgerReader(rpc,art,vault);
let chainCache,chainAt=0,chainFlight;
async function verifiedChain(){
 if(chainCache&&Date.now()-chainAt<15000)return chainCache;
 if(!chainFlight)chainFlight=(async()=>{const blocks=[];const chain=await rebuildFinalizedChain({rpc,art,vault,onBlock:p=>blocks.push(p)});chainCache={chain,blocks};chainAt=Date.now();return chainCache;})().finally(()=>{chainFlight=null});
 return chainFlight;
}
let inflight=0;
const server=createServer(async(req,res)=>{
 const json=(x,code=200)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(serial(x));};
 try{
 if(req.method!=='GET')return json({error:'Read-only server'},405);
 let path=new URL(req.url,'http://localhost').pathname;const base=url.pathname.replace(/\/$/,'');if(base&&path.startsWith(base+'/'))path=path.slice(base.length);
 if(path==='/tonconnect-manifest.json')return json({url:origin,name:'GoodLuckCoin PoF V2 Mainnet',iconUrl:origin.replace(/\/$/,'')+'/icon.png'});
 if(path.startsWith('/api/')){
  if(inflight>=4)return json({error:'RPC busy'},503);inflight++;
  try{
   await rpc.verifyNetwork();await checkMaster();
   const u=new URL(req.url,'http://localhost'),owner=u.searchParams.get('owner'),address=owner?Address.parse(owner):null;if(address&&address.workChain!==0)throw Error('Unsupported owner');
   if(path==='/api/dex-reconcile'&&address){const j=u.searchParams.get('journal');if(!j||j.length>3000)throw Error('Invalid journal');return json(await dexReconcile({owner:address,journal:JSON.parse(j)}));}
   if(path==='/api/dex-status')return json(await dexStatus());
   if(path==='/api/dex-create'&&address)return json(await dexCreate({owner:address}));
   if(path==='/api/dex-quote'&&address){if(!(await status(address)).publishedReady)throw Error('Canonical release not active');return json(await dexPrepare({owner:address,direction:u.searchParams.get('direction'),amount:u.searchParams.get('amount'),minimum:u.searchParams.get('minimum')}));}
   const period=u.searchParams.get('terminalPeriod');if(period!==null&&(!/^\d{1,8}$/.test(period)||Number(period)>terminalYear(Math.floor(Date.now()/1000))))throw Error('Invalid period');const st=await status(owner,period===null?undefined:Number(period));
   if(path==='/api/status')return json(st);
   if(path==='/api/bot-status')return json({ready:st.publishedReady,network:'mainnet',version:art.version,globalId:candidate.globalId,genesisHead:candidate.genesisHead,vault:candidate.vault,master:candidate.master,governance:candidate.governance});
   if(path==='/api/terminal-register'||path==='/api/terminal-ticket')return json(terminalEndpoint({path,params:u.searchParams,address,instance,serviceReady:st.service.ready,bound:st.config?.bound,vault}));
   if(path==='/api/session'){
    const raw=u.searchParams.get('round');if(raw!==null&&!/^[1-9]\d{0,9}$/.test(raw))throw Error('Invalid round');
    const pof=address&&st.config?.bound&&st.governance?await miniappState({rpc,art,vault,owner:address,reconcileRound:raw?Number(raw):null}):null;
    return json({...st,pof});
   }
   if(!st.config?.bound||!st.governance)throw Error('Candidate not initialized');
   if(path==='/api/pof'&&address){const raw=u.searchParams.get('round');if(raw!==null&&!/^[1-9]\d{0,9}$/.test(raw))throw Error('Invalid round');return json(await miniappState({rpc,art,vault,owner:address,reconcileRound:raw?Number(raw):null}));}
   if(path==='/api/reward-escrow'&&address){
     const escrow=rewardEscrowAddress(art,vault,address,MASTER,Cell.fromBase64(candidate.walletCode));
     const acc=await rpc.account(escrow);if(acc.state==='uninitialized')return json({address:escrow.toRawString(),balance:'0'});
     if(acc.state!=='active'||!acc.code.equals(checkedCode(art.escrow)))throw Error('Reward escrow unavailable');
     const q=u.searchParams.get('query');if(q!==null&&!/^[1-9]\d{0,19}$/.test(q))throw Error('Invalid receipt query');
     let receipt='0';if(q!==null)receipt=(await rpc.get(escrow,'get_receipt',[BigInt(q)])).readBigNumber().toString();
     const w=await tokenWalletFor({rpc,master:MASTER,owner:escrow});return json({address:escrow.toRawString(),wallet:w.address,balance:w.balance,receipt});
   }
   if(path==='/api/jetton'&&address)return json(await tokenWalletFor({rpc,master:MASTER,owner:address}));
   if(path==='/api/checkpoint'&&address)return json(await memberCheckpoint({rpc,art,vault,owner:address,round:Number(u.searchParams.get('round'))}));
   if(path==='/api/chain')return json(await verifiedChain());
   if(path==='/api/ledger'){u.searchParams.delete('owner');return json(await ledger(ledgerParams(u.searchParams)));}
   return json({error:'Unknown API'},404);
  }finally{inflight--}
 }
 const file=resolve(root,'.'+(path==='/'?'/index.html':path));if(!file.startsWith(root+'/'))return json({error:'Not found'},404);
 let bytes;try{bytes=readFileSync(file)}catch{return json({error:'Not found'},404)}
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png'}[extname(file)]||'application/octet-stream';
 res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);
 }catch(e){json({error:e.message},503);}
});
server.listen(port,'127.0.0.1',()=>console.log('STAGE3_TERMINAL_LISTEN 127.0.0.1:'+port,instance.terminal));
