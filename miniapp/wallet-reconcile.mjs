import {Address,Cell,beginCell,loadMessage,storeMessage} from '@ton/core';
import {isInTMA} from '@tonconnect/sdk';
// Wallet bridge callbacks can be lost when Telegram switches webviews.
// The caller owns the persistent journal; timeout is never proof of failure.
export async function awaitWalletOutcome({send,subscribe,timeoutMs}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0)throw Error('Invalid wallet timeout');
 let timer,unsubscribe;
 try{
  const confirmed=new Promise(resolve=>{unsubscribe=subscribe(()=>resolve({confirmed:true}))});
  const expired=new Promise(resolve=>{timer=setTimeout(()=>resolve({expired:true}),timeoutMs)});
  const wallet=Promise.resolve().then(send).then(result=>({result}),error=>({error}));
  return await Promise.race([wallet,confirmed,expired]);
 }finally{clearTimeout(timer);unsubscribe?.()}
}

export function resumeRequest(location){
 const url=new URL(location),allowed=new Set(['tgWebAppStartParam','startapp']);
 return [...allowed].some(k=>url.searchParams.get(k)==='resume');
}
// Use the SDK's own TMA detection as well as the WebApp metadata. Never
// depend on wallet branding or a single platform value to protect the WebView.
export function usesManualWalletReturn(telegram, sdkTma=false){
 const platform=String(telegram?.platform??'').toLowerCase();
 return Boolean(sdkTma||telegram?.initData||
  ['macos','tdesktop','ios','android','android_x','web','weba','webk','unigram'].includes(platform));
}
export function walletReturnOptions(){
 // Also applies to the initial TonConnect pairing. No t.me relaunch URI.
 return {modals:['before'],notifications:['before'],returnStrategy:'none'};
}
export function nativeTonkeeper(wallet,telegram){
 return usesManualWalletReturn(telegram)&&typeof telegram?.openLink==='function'&&wallet?.device?.appName?.toLowerCase()==='tonkeeper'&&wallet?.provider==='http';
}
export async function nativeTransactionLink(ui,wallet,telegram){
 if(!nativeTonkeeper(wallet,telegram))return null;
 const id=await ui.connector.getSessionId();
 if(typeof id!=='string'||!/^[a-f0-9]{64}$/i.test(id))return null;
 const url=new URL('https://app.tonkeeper.com/ton-connect');
 url.searchParams.set('id',id);url.searchParams.set('ret','none');return url.href;
}
export function openPendingTonkeeper(link,telegram){
 const u=new URL(link);
 if(u.origin!=='https://app.tonkeeper.com'||u.pathname!=='/ton-connect'||u.searchParams.get('ret')!=='none'||!/^[a-f0-9]{64}$/i.test(u.searchParams.get('id')||'')||u.searchParams.size!==2||u.hash||u.username||u.password)throw Error('Invalid Tonkeeper link');
 if(typeof telegram?.openLink!=='function')throw Error('Telegram cannot open wallet');
 telegram.openLink(u.href,{try_instant_view:false});
}
// Only open the already-connected wallet after the SDK reports the request sent.
export function nativeRequestLauncher({link,telegram,isCurrent,onOpened,onFailed}){
 let attempted=false;
 return ()=>{
  if(attempted||!link||!isCurrent())return;
  attempted=true;
  try{openPendingTonkeeper(link,telegram);onOpened?.()}catch{onFailed?.()}
 };
}
export function dispatchWalletTransaction({ui,transaction,telegram,onRequestSent}){
 if(usesManualWalletReturn(telegram,isInTMA())){
  if(typeof ui?.connector?.sendTransaction!=='function')throw Error('Wallet connection unavailable');
  return ui.connector.sendTransaction(transaction,{onRequestSent});
 }
 return ui.sendTransaction(transaction,walletReturnOptions());
}

// TEP-467: external-in identity is independent of Source/ImportFee/StateInit.
export function normalizedWalletHash(boc,owner){
 const message=loadMessage(Cell.fromBase64(boc).beginParse());
 if(message.info.type!=='external-in'||!message.info.dest.equals(Address.parse(owner)))throw Error('Message is not addressed to the connected wallet');
 return beginCell().store(storeMessage({
  info:{type:'external-in',src:null,dest:message.info.dest,importFee:0n},
  init:null,body:message.body
 },{forceRef:true})).endCell().hash().toString('hex');
}
