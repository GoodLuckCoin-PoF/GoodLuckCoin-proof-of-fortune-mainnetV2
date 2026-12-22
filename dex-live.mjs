// Mainnet-only server-side SDK adapter. No signing keys; no broadcast.
import {Address,Cell,beginCell} from '@ton/core';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {validateRequest,reconcileTraces} from './dex-reconcile.mjs';
let identity;const loadIdentity=async()=>identity??=await import('./candidate-release.mjs');
const ENDPOINT='https://toncenter.com/api/v2/jsonRPC';
const raw=a=>Address.parse(a.toString()).toRawString(),same=(a,b)=>raw(a)===raw(b);
const hex=c=>c.hash().toString('hex');
const trust=()=>{const p=JSON.parse(readFileSync(new URL('./dex-mainnet-pin.json',import.meta.url)));if(p.network!=='mainnet'||!identity||p.master!==identity.MASTER.toRawString())throw Error('Incorrect Mainnet DEX pin');for(const k of ['router','pton','pool'])if(!/^0:[0-9a-f]{64}$/.test(p[k]))throw Error('Invalid DEX address');for(const k of ['routerHash','ptonHash','poolHash'])if(!/^[a-f0-9]{64}$/.test(p[k]))throw Error('Invalid DEX code hash');return p};
export function trustedObservation(o){return validateDexPin(trust(),o);}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let nextAt=0,tail=Promise.resolve(),backoffUntil=0;
function queued(fn){const run=tail.then(async()=>{if(Date.now()<backoffUntil)throw Error('TON Center ограничил запросы; повторите позже');await pause(Math.max(0,nextAt-Date.now()));nextAt=Date.now()+550;try{return await fn()}catch(e){if(e?.response?.status===429||String(e.message).includes('429'))backoffUntil=Date.now()+20000;throw e;}});tail=run.catch(()=>{});return run;}
function rpcKey(){const key=process.env.TONCENTER_MAINNET_API_KEY||'';if(!key)throw Error('Нет ключа Mainnet RPC');return key;}

export function validateDexPin(p,observed){
 return !!p&&p.network==='mainnet'&&['router','pton','pool','routerHash','ptonHash','poolHash'].every(k=>typeof p[k]==='string'&&p[k]===observed[k]);
}
// Conservative estimate using both fees, slippage and an extra rounding unit.
// Not an official quote API; reserve-based estimate only for CPI pools.
export function liveQuote({reserveIn,reserveOut,lpFee,protocolFee,amount,slippage=100}){
 const x=BigInt(reserveIn),y=BigInt(reserveOut),a=BigInt(amount),l=BigInt(lpFee),p=BigInt(protocolFee),d=10000n;
 if(x<=0n||y<=0n||a<=0n||a>x/100n||l<0n||p<0n||l+p>100n||!Number.isInteger(slippage)||slippage<1||slippage>300)throw Error('Недостаточная ликвидность или недопустимая сумма (до 1% резерва)');
 const z=a*(d-l-p),out=y*z/(x*d+z)*(d-p)/d;
 const min=out*BigInt(10000-slippage)/d-1n;if(min<=0n)throw Error('Слишком малая сумма');
 return {out,min};
}
const exact=(s)=>{if(!/^[1-9]\d{0,17}$/.test(s??''))throw Error('Некорректная сумма');return BigInt(s)};
let sdkPromise;
async function loadSDK(){
 if(!sdkPromise)sdkPromise=Promise.resolve().then(()=>{const req=createRequire(new URL('./dex-runtime/package.json',import.meta.url));return [req('@ston-fi/sdk'),req('@ton/ton'),req('@ton/core')];}).catch(e=>{sdkPromise=null;throw Error('STON.fi SDK не установлен: сначала выполнить dex-preflight.sh')});
 return sdkPromise;
}
async function inspect(){
 const {MASTER,MASTER_HASH}=await loadIdentity();const pin=trust(),routerAddr=Address.parse(pin.router),ptonAddr=Address.parse(pin.pton),ROUTER=routerAddr.toString(),PTON=ptonAddr.toString();
 const [{DEX,pTON},{TonClient},core]=await loadSDK();
 const addr=a=>core.Address.parse(a.toString());
 const client=new TonClient({endpoint:ENDPOINT,apiKey:rpcKey(),timeout:12000});
 for(const name of ['runMethod','getContractState']){const method=client[name].bind(client);client[name]=(...args)=>queued(()=>method(...args));}
 const state=async a=>client.getContractState(addr(a));
 const [master,rs,ps]=await Promise.all([state(MASTER),state(routerAddr),state(ptonAddr)]);
 const digest=s=>{if(s.state!=='active'||!s.code)throw Error('Контракт не активен на Mainnet');return hex(Cell.fromBoc(s.code)[0]);};
 if(digest(master)!==MASTER_HASH)throw Error('Неверный GLC Master');
 const router=client.open(DEX.v2_2.Router.CPI.create(ROUTER));
 const proxy=pTON.v2_1.create(PTON);
 const ver=await router.getRouterVersion(),rd=await router.getRouterData();
 if(ver.major!==2||ver.minor!==2||rd.isLocked||rd.dexType!=='constant_product')throw Error('Router не является активным CPI v2.2');
 const wallet=async(token,owner)=>(await client.runMethod(addr(token),'get_wallet_address',[{type:'slice',cell:core.beginCell().storeAddress(addr(owner)).endCell()}])).stack.readAddress();
 const [glcWallet,tonWallet]=await Promise.all([wallet(MASTER,routerAddr),wallet(ptonAddr,routerAddr)]);
 const pool=await router.getPoolAddress({token0:glcWallet,token1:tonWallet});
 const poolState=await state(pool),observed={network:'mainnet',router:raw(routerAddr),pton:raw(ptonAddr),pool:raw(pool),routerHash:digest(rs),ptonHash:digest(ps),poolHash:poolState.state==='active'?digest(poolState):null};
 if(!trustedObservation(observed))throw Error('Адреса или код DEX отличаются от проверенного Mainnet');
 if(poolState.state==='uninitialized')return {observed,ready:false,canCreate:false,reason:'Пул GLC/TON ещё не создан',client,router,proxy,glcWallet,tonWallet,wallet,addr};
 if(poolState.state!=='active')throw Error('Пул имеет недопустимое состояние');
 if(!rd.poolCode||observed.poolHash!==hex(rd.poolCode))throw Error('Код пула не совпадает с кодом Router');
 const st=(await client.runMethod(pool,'get_pool_data')).stack;
 const locked=st.readBoolean(),parent=st.readAddress(),supply=st.readBigNumber(),r0=st.readBigNumber(),r1=st.readBigNumber(),w0=st.readAddress(),w1=st.readAddress(),lpFee=st.readBigNumber(),protocolFee=st.readBigNumber();
 if(locked||!same(parent,routerAddr)||!((same(w0,glcWallet)&&same(w1,tonWallet))||(same(w1,glcWallet)&&same(w0,tonWallet))))throw Error('Пул заблокирован или не совпадает пара токенов');
 const [glc,ton]=same(w0,glcWallet)?[r0,r1]:[r1,r0];
 const ready=glc>0n&&ton>0n&&supply>0n;
 return {observed,ready,reason:ready?'':'Пул уже создан, но ликвидность не подтверждена. Проверьте незавершённое внесение.',glc:String(glc),ton:String(ton),lpFee:String(lpFee),protocolFee:String(protocolFee),client,router,proxy,glcWallet,tonWallet,wallet,addr};
}
let cached,flight;
async function shared(){if(cached&&Date.now()-cached.at<10000)return cached.value;if(!flight)flight=inspect().then(value=>{cached={at:Date.now(),value};return value}).finally(()=>{flight=null});return flight;}
export async function dexStatus(){if(!existsSync(new URL('./dex-mainnet-pin.json',import.meta.url)))return {ready:false,canCreate:false,reason:'Обмен Mainnet пока не настроен.'};try{const {observed,ready,reason,canCreate,glc,ton,lpFee,protocolFee}=await shared();return {observed,ready,reason,canCreate:!!canCreate,glc,ton,lpFee,protocolFee}}catch(e){return {ready:false,reason:String(e.message).slice(0,200)}}}
export async function dexPrepare({owner,direction,amount,minimum=null}){
 const {MASTER}=await loadIdentity();
 if(!owner||owner.workChain!==0||!['TON-GLC','GLC-TON'].includes(direction))throw Error('Неверный кошелёк или направление');
 const a=exact(amount),x=await shared();if(!x.ready)throw Error(x.reason);
 const glcFirst=direction==='GLC-TON',q=liveQuote({reserveIn:glcFirst?x.glc:x.ton,reserveOut:glcFirst?x.ton:x.glc,lpFee:x.lpFee,protocolFee:x.protocolFee,amount:a});
 const deadline=Math.floor(Date.now()/1000)+75;
 if(minimum===null)return {direction,amount,out:String(q.out),min:String(q.min),deadline,pool:x.observed.pool};
 const min=exact(minimum);if(q.min<min)throw Error('Цена изменилась — получите новую котировку');
 const ownerWallet=await x.wallet(MASTER,owner);
 const queryId=BigInt('0x'+randomBytes(8).toString('hex'));
 const args={userWalletAddress:owner.toString(),receiverAddress:owner.toString(),refundAddress:owner.toString(),excessesAddress:owner.toString(),proxyTon:x.proxy,offerAmount:a,minAskAmount:min,deadline,queryId};
 if(glcFirst){
  const balance=(await x.client.runMethod(ownerWallet,'get_wallet_data')).stack.readBigNumber();if(balance<a)throw Error('Недостаточно GLC в кошельке');
 }
 const tx=glcFirst?await x.router.getSwapJettonToTonTxParams({...args,offerJettonAddress:MASTER.toString()}):await x.router.getSwapTonToJettonTxParams({...args,askJettonAddress:MASTER.toString()});
 const to=glcFirst?ownerWallet:x.tonWallet;
 if(!same(tx.to,to)||!tx.body||tx.value<=0n||tx.value>(glcFirst?1000000000n:a+1000000000n)||(!glcFirst&&tx.value<a))throw Error('SDK вернул неожиданные параметры транзакции');
 const bal=await x.client.getBalance(x.addr(owner));if(bal<tx.value+50000000n)throw Error('Недостаточно TON для обмена и газа');
 return {message:{address:tx.to.toString({testOnly:false}),amount:String(tx.value),payload:tx.body.toBoc().toString('base64')},deadline,meta:{direction,offer:String(a),min:String(min),queryId:String(queryId),pool:x.observed.pool}};
}
export async function dexCreate(){throw Error('Mainnet liquidity operation is not enabled. Separate owner approval required.');}
if(process.argv[2]==='--probe'){console.log(JSON.stringify(await dexStatus(),null,2));}

export async function dexReconcile({owner,journal}){
 const j=validateRequest(journal);
 const u=new URL('https://toncenter.com/api/v3/traces');
 u.searchParams.set('account',owner.toRawString());
 u.searchParams.set('start_utime',String(Math.max(0,j.validUntil-180)));
 u.searchParams.set('include_actions','true');u.searchParams.set('limit','20');
 const data=await queued(async()=>{
  const r=await fetch(u,{headers:{'X-API-Key':rpcKey()},signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('TON Center HTTP '+r.status);
  return r.json();
 });
 return reconcileTraces(data.traces,owner.toRawString(),j);
}
