import {t as tr,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import React,{useState} from 'react';
import {Address,beginCell} from '@ton/core';
import {format} from './ui-model.mjs';
const date=t=>new Date(t*1000).toLocaleString(locale,{timeZone:'Europe/Moscow'})+tr(" МСК");
const glc=n=>format(n)+' GLC';
export function TerminalPanel({state,service,api,owner,button,msg,vault,profile,period,setPeriod}){
 const [input,S]=useState('');
 const t=state;
 if(!t)return <section className="card"><h2>{tr("Пул терминалов")}</h2><p>{tr("Ожидаем данные нового Vault.")}</p></section>;
 const make=(op,fn)=>{const b=beginCell().storeUint(op,32);fn?.(b);return msg(vault,b.endCell(),'100000000')};
 const busy=!!profile?.active||BigInt(profile?.pending??0)!==0n;
 const isOwner=!!owner&&owner===service?.owner;
 return <section className="card"><h2>{tr("Подключённый терминал")}</h2>
 <p className={service?.ready?'notice success':'notice warn'}>{service?.ready?tr("Терминал работает"):tr("Терминал не зарегистрирован")}</p>
 <p>{tr("Владелец VPS")}</p><code className="address-full">{service?.owner??'—'}</code>
 <p>{tr("Попытки автоматически относятся к этому терминалу. Для другого терминала откройте его Mini App по ссылке владельца.")}</p>
 {isOwner&&!service?.ready&&button(tr("Активировать терминал VPS"),'terminal-register',()=>api('terminal-register'),busy)}
 {t.registered&&<><h2>{tr("Вознаграждения владельца")}</h2><p>{tr("Расчётный период Mainnet — календарный год UTC. Начисление пропорционально подтверждённым попыткам.")}</p>
 <h3>{tr("Текущий период #")}{t.current.period}</h3><p>{tr("До ")}{date(t.current.end)}</p><p>{tr("Пул: ")}{glc(t.current.pot)}{tr(" · всего попыток: ")}{t.current.total}{tr(" · ваших: ")}{t.current.count}</p>
 <h3>{tr("Claim · период #")}{t.history.period}</h3><p>{tr("Пул: ")}{glc(t.history.pot)}{tr(" · подтверждено: ")}{t.history.total}{tr(" · ваших: ")}{t.history.count}</p><p>{tr("К начислению: ")}{glc(t.history.award)} · {t.history.claimed?tr("начислено"):t.history.closed?tr("период закрыт"):tr("ожидание закрытия")}</p>
 {button(t.history.claimed?tr("Claim начислен"):!t.history.closed?tr("Ожидается закрытие периода"):BigInt(t.history.award)===0n?tr("Нет начислений за период"):tr("Начислить Claim в Vault"),'terminal-claim',()=>({message:make(32,b=>b.storeUint(t.history.period,32)),meta:{period:t.history.period}}),busy||!t.history.closed||t.history.claimed||BigInt(t.history.award)===0n)}
 <p>{tr("Claim начисляется в баланс наград, не отправляет Jetton напрямую в кошелёк.")}</p>
 <label>{tr("Номер предыдущего периода")}<input inputMode="numeric" value={input} onChange={e=>S(e.target.value)}/></label><button className="secondary" disabled={!/^\d{1,8}$/.test(input)||Number(input)>=t.current.period} onClick={()=>setPeriod(Number(input))}>{tr("Показать период")}</button>
 <button className="secondary" onClick={()=>{setPeriod(null);S('')}}>{tr("Последний период")}</button>
 </>}
 </section>;
}
