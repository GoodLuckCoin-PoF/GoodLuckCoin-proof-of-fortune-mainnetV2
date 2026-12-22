import {t as tr,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import React,{useEffect,useRef,useState} from 'react';
const BOT='https://t.me/goodlcmainnet_bot?start=invite';
const url=()=>new URL('api/referral',document.baseURI);
const launch=()=>window.Telegram?.WebApp;
function inTelegram(e){
 const tg=launch();
 if(tg?.openTelegramLink&&tg.initData){e.preventDefault();tg.openTelegramLink(e.currentTarget.href);}
}
export function ReferralPanel(){
 const [info,setInfo]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[copied,setCopied]=useState(false),[revision,reload]=useState(0);
 const input=useRef(null);
 useEffect(()=>{
  let active=true;
  const initData=launch()?.initData;
  if(!initData){setError(tr("Откройте Mini App из Telegram, чтобы увидеть свою ссылку."));setBusy(false);return;}
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),6000);
  setError('');setBusy(true);
  fetch(url(),{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:initData,cache:'no-store',credentials:'omit',signal:ctrl.signal}).then(async res=>{
   if(!active)return;
   if(res.status===401)throw Error(tr("Сессия Telegram устарела. Закройте и снова откройте Mini App."));
   if(res.status===404)throw Error(tr("Сначала нажмите Start в Mainnet-боте."));
   if(!res.ok)throw Error(tr("Приглашения временно недоступны."));
   const x=await res.json();
   if(x.network!=='mainnet'||!/^https:\/\/t\.me\/goodlcmainnet_bot\?start=ref_[A-Za-z0-9_-]{16}$/.test(x.link)||!Number.isSafeInteger(x.invited)||x.invited<0)throw Error(tr("Не удалось проверить ссылку."));
   if(active)setInfo(x);
  }).catch(e=>{if(active){setInfo(null);setError(e.name==='AbortError'?tr("Приглашения временно недоступны."):e.message||tr("Приглашения временно недоступны."));}}).finally(()=>{clearTimeout(timer);if(active)setBusy(false);});
  return()=>{active=false;clearTimeout(timer);ctrl.abort();};
 },[revision]);
 const copy=async()=>{try{await navigator.clipboard.writeText(info.link);setCopied(true);}catch{input.current?.focus();input.current?.select();}};
 const share=info&&'https://t.me/share/url?'+new URLSearchParams({url:info.link,text:tr("Попробуй GoodLuckCoin · PoF V2 на TON Mainnet")});
 return <section className="card">
  <h2>{tr("Пригласить друзей")}</h2>
  <p>{tr("Здесь учитываются приглашения в PoF V2 на Mainnet. Реферальные выплаты не подключены.")}</p>
  {busy&&<p role="status">{tr("Загружаем приглашения…")}</p>}{error&&<p role="alert">{localError(error)}</p>}
  {info&&<><p>{tr("Приглашено: ")}<strong>{info.invited}</strong></p><label>{tr("Персональная ссылка")}<input ref={input} readOnly value={info.link} onFocus={e=>e.target.select()}/></label>
   <div className="row"><button className="secondary" onClick={()=>void copy()}>{tr("Копировать ссылку")}</button><a className="secondary" href={share} onClick={inTelegram} target="_blank" rel="noreferrer">{tr("Поделиться")}</a></div>
   {copied&&<p role="status">{tr("Ссылка скопирована.")}</p>}</>}
  <div className="row"><button className="secondary" disabled={busy} onClick={()=>{setCopied(false);reload(x=>x+1);}}>{tr("Обновить")}</button><a className="secondary" href={BOT} onClick={inTelegram} target="_blank" rel="noreferrer">{tr("Открыть бот")}</a></div>
 </section>;
}
