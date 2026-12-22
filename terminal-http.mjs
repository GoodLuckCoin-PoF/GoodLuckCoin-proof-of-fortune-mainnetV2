import {hexBytes,rawAddress} from './terminal-ticket.mjs';
import {tonConnectMessage} from './stage2-sdk.mjs';
export function terminalEndpoint({path,params,address,instance,serviceReady,bound,vault}){
 if(!address||!bound)throw Error('Терминал или кошелёк не готов');
 if(path==='/api/terminal-register'){
  if(rawAddress(address)!==instance.terminal||serviceReady)throw Error('Регистрация доступна только владельцу VPS');
  return {message:tonConnectMessage(vault,100000000n,instance.registration()),meta:{publicKey:instance.publicKey}};
 }
 if(path!=='/api/terminal-ticket'||!serviceReady)throw Error('Терминал ещё не зарегистрирован');
 const r=params.get('round')??'';if(!/^[1-9]\d{0,9}$/.test(r)||Number(r)>0xffffffff)throw Error('Invalid round');
 if(params.has('terminal')||params.has('beneficiary'))throw Error('Подмена терминала запрещена');
 return instance.ticket({owner:address,round:Number(r),vrfKey:hexBytes(params.get('vrf'),32),signingKey:hexBytes(params.get('signing'),32)});
}
