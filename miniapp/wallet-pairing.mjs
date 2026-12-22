// Explicit external Tonkeeper pairing. No Telegram deep link, no redirect fallback.
// Canonical public TON Connect wallet list: native Tonkeeper and its SSE bridge.
export const NATIVE_TONKEEPER=Object.freeze({
 universalLink:'https://app.tonkeeper.com/ton-connect',
 bridgeUrl:'https://bridge.tonapi.io/bridge'
});
export function createNativePairing(connector){
 if(!connector||typeof connector.connect!=='function'||connector.connected)throw Error('Кошелёк уже подключён или недоступен.');
 connector.setConnectionNetwork('-239');
 const link=new URL(connector.connect({...NATIVE_TONKEEPER}));
 const official=new URL(NATIVE_TONKEEPER.universalLink);
 if(link.origin!==official.origin||link.pathname!==official.pathname||link.username||link.password||link.hash||!link.searchParams.get('id')||!link.searchParams.get('r'))throw Error('Некорректная ссылка Tonkeeper.');
 link.searchParams.set('ret','none');
 return link.href;
}
export function openNativePairing({link,telegram,openExternal}){
 const url=new URL(link),official=new URL(NATIVE_TONKEEPER.universalLink);
 if(url.origin!==official.origin||url.pathname!==official.pathname||url.username||url.password||url.hash||url.searchParams.get('ret')!=='none'||!url.searchParams.get('id')||!url.searchParams.get('r'))throw Error('Некорректная ссылка Tonkeeper.');
 if(typeof telegram?.openLink==='function')return telegram.openLink(url.href,{try_instant_view:false});
 if(typeof openExternal!=='function')throw Error('Внешнее открытие недоступно.');
 return openExternal(url.href);
}
