import {t as tr,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {amount,format} from './ui-model.mjs';
export function DexPanel({api,button,owner,now,pending,admin}){
 const [dir,D]=useState('GLC-TON'),[qty,Q]=useState('0.01'),[state,S]=useState(null),[quote,K]=useState(null),[err,E]=useState(''),[loading,L]=useState(false);
 const gen=useRef(0);const dst=dir==='GLC-TON'?'TON':'GLC';
 const load=async()=>{const g=++gen.current;L(true);E('');K(null);try{const s=await api('dex-status');if(g===gen.current)S(s)}catch(e){if(g===gen.current)E(e.message)}finally{if(g===gen.current)L(false)}};
 useEffect(()=>{void load();return()=>{gen.current++}},[owner]);
 const previous=useRef(pending);useEffect(()=>{const old=previous.current;previous.current=pending;if(old?.type?.startsWith('dex-')&&!pending)void load()},[pending]);
 const getQuote=async()=>{const g=++gen.current;L(true);E('');K(null);try{const q=await api('dex-quote',{direction:dir,amount:String(amount(qty))});if(g===gen.current)K(q)}catch(e){if(g===gen.current)E(e.message)}finally{if(g===gen.current)L(false)}};
 const change=(fn,v)=>{gen.current++;fn(v);K(null);L(false);E('')};
 const valid=quote&&quote.deadline>now+5&&quote.direction===dir;
 return <section className="card"><h2>{tr("STON.fi · Обмен GLC ↔ TON")}</h2>
 <p className={'notice '+(state?.ready?'':'warn')} role="status">{state?.ready?tr("Mainnet: пул проверен, обмен разрешён."):(state?.reason?localError(state.reason):null)||tr("Проверяем состояние STON.fi…")}</p>
 {state?.observed?.pool&&<p><a href={'https://tonviewer.com/'+state.observed.pool} target="_blank" rel="noreferrer">{tr("Проверить пул в TON")}</a></p>}
 {state?.glc!=null&&<div className="grid"><div className="tile"><span className="label">{tr("Ликвидность GLC")}</span><strong>{format(state.glc)}</strong></div><div className="tile"><span className="label">{tr("Ликвидность TON")}</span><strong>{format(state.ton)}</strong></div></div>}
 {admin&&state?.canCreate&&<div className="notice"><strong>{tr("Создание Mainnet-пула")}</strong><p>{tr("Первоначальный взнос: 10 GLC + 0,1 TON. Tonkeeper покажет два сообщения и сетевые комиссии. Если одно из сообщений не исполнится, не повторяйте создание.")}</p>{button(tr("Создать пул · 10 GLC + 0,1 TON"),'dex-create',async()=>{if(!window.confirm(tr("Создать тестовый пул 10 GLC + 0,1 TON? Комиссии отдельно.")))throw Error(tr("Создание отменено"));return api('dex-create')},loading||!!pending)}</div>}
 <label>{tr("Направление")}<select value={dir} onChange={e=>{change(D,e.target.value);Q(e.target.value==="TON-GLC"?"0.0005":"0.01")}}><option value="GLC-TON">GLC → TON</option><option value="TON-GLC">TON → GLC</option></select></label>
 <label>{tr("Сумма")}<input inputMode="decimal" value={qty} onChange={e=>change(Q,e.target.value)}/></label>
 <button className="secondary" disabled={!state?.ready||!owner||loading||!!pending} onClick={()=>void getQuote()}>{tr("Получить котировку")}</button>
 {quote&&<div className="notice"><div>{tr("Оценка: ")}{format(quote.out)} {dst}</div><div>{tr("Минимум: ")}{format(quote.min)} {dst}</div><div>{valid?tr("Действует ещё ")+Math.max(0,quote.deadline-now)+tr(" сек."):tr("Котировка истекла")}</div></div>}
 {button(tr("Обменять через STON.fi"),'dex-swap',async()=>{if(!valid)throw Error(tr("Обновите котировку"));return api('dex-quote',{direction:dir,amount:quote.amount,minimum:quote.min})},!valid||!state?.ready||loading)}
 <button className="secondary" disabled={loading} onClick={()=>void load()}>{tr("Проверить состояние пула")}</button>
 {err&&<p className="notice error" role="alert">{localError(err)}</p>}<p>{tr("Оценка по резервам пула; минимум защищён контрактом. После подтверждения сверяйте фактический обмен в TON.")}</p>
 </section>;
}
