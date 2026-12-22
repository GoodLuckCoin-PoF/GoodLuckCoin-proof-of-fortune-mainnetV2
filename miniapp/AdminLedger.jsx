import {t as tr,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {Restriction} from './EntryStatus.jsx';
const link=a=>'https://tonviewer.com/'+encodeURIComponent(a);
const date=t=>new Date(t*1000).toLocaleString(locale,{timeZone:'Europe/Moscow'});
const page=25;
export function AdminLedger({load,value,vault}){
 const [query,setQuery]=useState(''),[data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [now,setNow]=useState(Math.floor(Date.now()/1000));
 useEffect(()=>{const t=setInterval(()=>setNow(Math.floor(Date.now()/1000)),1000);return()=>clearInterval(t)},[]);
 const control=useRef({version:0,waiting:false});
 const read=async(profiles=0,payouts=0,q='')=>{
  if(control.current.waiting)return;
  control.current.waiting=true;const version=++control.current.version;setBusy(true);setError('');
  try{
   const search=new URLSearchParams({profiles:String(profiles),payouts:String(payouts),q});
   const next=await load('v2/ui/ledger?'+search);
   if(next?.source!=='public-ton-ledger'||next.network!=='mainnet')throw Error(tr("Нет подтверждённых данных Mainnet"));
   if(control.current.version===version)setData({...next,query:q});
  }catch{if(control.current.version===version)setError(tr("Не удалось получить данные. Проверьте адрес кошелька или обновите список."))}
  finally{if(control.current.version===version){control.current.waiting=false;setBusy(false)}}
 };
 useEffect(()=>{void read();return()=>{control.current.version++;control.current.waiting=false}},[vault]);
 const money=x=>value(x)+' GLC',s=data?.summary;
 const previous=offset=>Math.max(0,offset-page);
 return <><section className="card admin-section" id="admin-users"><div className="row"><h2>{tr("Пользователи Mainnet")}</h2><button className="secondary" disabled={busy} onClick={()=>void read(data?.profileOffset,data?.payoutOffset,data?.query)}>{tr("Обновить список")}</button></div>
 <p>{tr("Профили Vault из TON. Имена и Telegram ID не связываются с кошельками без подтверждённой привязки.")}</p>
 {error&&<p role="alert" className="notice error">{localError(error)}</p>}
 <form className="admin-user-search" onSubmit={e=>{e.preventDefault();void read(0,data?.payoutOffset??0,query.trim())}}><label>{tr("Поиск по кошельку")}<input value={query} onChange={e=>setQuery(e.target.value)} maxLength={72} placeholder={tr("Адрес кошелька или часть HEX")}/></label><button className="secondary" disabled={busy}>{tr("Найти")}</button></form>
 {busy&&<p role="status">{tr("Читаем данные контракта…")}</p>}
 {s&&<div className="grid admin-metrics"><div className="tile"><span className="label">{tr("Всего профилей")}</span><strong>{s.profiles}</strong></div><div className="tile"><span className="label">{tr("Залог")}</span><strong>{money(s.stake)}</strong></div><div className="tile"><span className="label">{tr("Начислено")}</span><strong>{money(s.earned)}</strong></div><div className="tile"><span className="label">{tr("Ожидают сверки")}</span><strong>{s.pending}</strong></div><div className="tile"><span className="label">{tr("Бан")}</span><strong>{s.banned}</strong></div><div className="tile"><span className="label">{tr("В активном раунде")}</span><strong>{s.active}</strong></div></div>}
 {data&&<><p>{tr("Найдено: ")}{data.total}</p>{data.users.map(u=><div className="admin-ledger-row" key={u.wallet}><a className="admin-ledger-address" href={link(u.wallet)} target="_blank" rel="noreferrer" title={u.wallet}>{u.wallet} ↗</a><p>{tr("Залог: ")}{money(u.stake)}{tr(" · Награды: ")}{money(u.earned)}</p><p>Luck: {(u.luck/1000).toFixed(3)}{tr(" · Серия: ")}{u.streak} · {u.banned?tr("Заблокирован"):u.expiry?(tr("Верификация до ")+date(u.expiry)+tr(" МСК")):tr("Не верифицирован")}</p><p>{tr("Нарушений: ")}{u.silences}{tr(" · Активный раунд: ")}{u.active||tr("нет")}{tr(" · Вывод: ")}{u.pending&&u.pending!=='0'?'#'+u.pending:tr("нет")}</p><p>{tr("Последний расчёт: ")}{u.last||'—'} · {({1:tr("Победа"),2:tr("VRF без победы"),3:tr("Пропуск подписи"),4:tr("Пропуск VRF"),5:tr("Отмена")})[u.event]||'—'}</p><Restriction profile={u} now={now}/></div>)}
 <div className="row"><button className="secondary" disabled={busy||!data.profileOffset} onClick={()=>void read(previous(data.profileOffset),data.payoutOffset,data.query)}>{tr("← Назад")}</button><button className="secondary" disabled={busy||data.profileOffset+page>=data.total} onClick={()=>void read(data.profileOffset+page,data.payoutOffset,data.query)}>{tr("Далее →")}</button></div></>}
 </section>
 {data&&<><section className="card admin-section" id="admin-payouts"><h2>{tr("Заявки на вывод")}</h2><p>{tr("Только чтение данных контракта, без повторных выплат.")}</p>{data.payouts.length===0&&<p>{tr("Нет ожидающих сверки.")}</p>}
 {data.payouts.map(p=><div className="admin-ledger-row" key={p.id}><strong>#{p.id} · {['','',tr("Награды"),tr("Возврат залога"),tr("Комиссии")][p.kind]} · {money(p.amount)}</strong><p><a href={link(p.owner)} title={p.owner} target="_blank" rel="noreferrer">{p.owner.slice(0,13)}…{p.owner.slice(-9)} ↗</a></p></div>)}
 {s.pending>page&&<div className="row"><button className="secondary" disabled={busy||!data.payoutOffset} onClick={()=>void read(data.profileOffset,previous(data.payoutOffset),data.query)}>{tr("← Назад")}</button><button className="secondary" disabled={busy||data.payoutOffset+page>=s.pending} onClick={()=>void read(data.profileOffset,data.payoutOffset+page,data.query)}>{tr("Далее →")}</button></div>}
 </section>
 <section className="card admin-section" id="admin-rounds"><h2>{tr("Последние раунды")}</h2>{data.rounds.length===0&&<p>{tr("Раундов пока нет.")}</p>}{data.rounds.map(r=><div className="admin-ledger-row" key={r.id}><div className="row"><a href={link(r.registry)} target="_blank" rel="noreferrer">#{r.id} ↗</a><small>{r.finalized?tr("Завершён"):tr("В процессе")} · {r.settled}/{r.count}</small></div><small>{date(r.end)}{tr(" МСК")}</small></div>)}</section>
 <section className="card admin-section" id="admin-vault-history"><h2>{tr("Журнал действий")}</h2><p>{tr("Подтверждённые операции Vault можно сверить в блокчейне.")}</p><a href={link(vault)} target="_blank" rel="noreferrer">{tr("История контракта ↗")}</a></section></>}
 </>;
}
