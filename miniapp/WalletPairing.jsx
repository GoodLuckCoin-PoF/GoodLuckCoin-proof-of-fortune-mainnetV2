import {t as tr,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {TonConnectButton} from '@tonconnect/ui-react';
import {createNativePairing,openNativePairing} from './wallet-pairing.mjs';
export function WalletPairing({ui,wallet,telegram,manual}){
 const [ready,setReady]=useState(false),[link,setLink]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[other,setOther]=useState(false);
 const guard=useRef(false);
 useEffect(()=>{let mounted=true;Promise.resolve(ui.connectionRestored).then(()=>{if(mounted)setReady(true)},()=>{if(mounted)setReady(true)});return()=>{mounted=false}},[ui]);
 useEffect(()=>{if(wallet){setLink('');setError('');setNotice('');setOther(false);guard.current=false}},[wallet]);
 if(wallet||!manual)return <TonConnectButton/>;
 const prepare=()=>{if(!ready||guard.current)return;guard.current=true;setError('');setNotice('');try{const next=createNativePairing(ui.connector);setLink(next);if(['android','android_x'].includes(String(telegram?.platform).toLowerCase())){try{openNativePairing({link:next,telegram});setNotice(tr("Подтвердите подключение в Tonkeeper и вернитесь в это же окно GLC."))}catch{setNotice(tr("Если Tonkeeper не открылся, используйте кнопку ниже."))}}}catch{setError(tr("Не удалось создать запрос подключения. Проверьте сеть и повторите."))}finally{guard.current=false}};
 const open=()=>{setError('');try{openNativePairing({link,telegram,openExternal:url=>window.open(url,'_blank','noopener,noreferrer')});setNotice(tr("Подтвердите подключение в Tonkeeper. Если он предложит «Перейти» или «Закрыть», нажмите «Закрыть» и вручную вернитесь в это же окно GLC."))}catch{setError(tr("Не удалось открыть приложение. Можно скопировать ссылку и открыть её вне Telegram."))}};
 const copy=async()=>{try{await navigator.clipboard.writeText(link);setNotice(tr("Ссылка скопирована. Откройте её в Safari или Chrome, затем вернитесь вручную. Не пересылайте эту ссылку."))}catch{setError(tr("Буфер обмена недоступен. Откройте Tonkeeper кнопкой выше."))}};
 return <div className="wallet-pairing">
  {!link&&!other&&<button className="primary compact" disabled={!ready} onClick={prepare}>{ready?tr("Подключить Tonkeeper"):tr("Восстанавливаем подключение…")}</button>}
  {link&&<><button className="primary compact" onClick={open}>{tr("Открыть Tonkeeper (вне Telegram)")}</button><button className="secondary compact" onClick={()=>void copy()}>{tr("Скопировать ссылку")}</button><button className="secondary compact" onClick={prepare}>{tr("Создать новый запрос")}</button><small>{tr("Ожидаем подтверждения в кошельке.")}</small></>}
  {!link&&<><button className="secondary compact" disabled={!ready} onClick={()=>setOther(x=>!x)}>{other?tr("Назад к Tonkeeper"):tr("Другие кошельки")}</button>{other&&<TonConnectButton/>}</>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="notice error">{localError(error)}</p>}
 </div>
}
