import {t as tr,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import React from 'react';
import {participationRestriction,ADMISSION_BUFFER_SECONDS} from '../miniapp-actions.mjs';
const date=t=>new Date(t*1000).toLocaleString(locale,{timeZone:'Europe/Moscow'})+tr(" МСК");
export function remainingTime(until,now){
 const n=Math.max(0,until-now),d=Math.floor(n/86400),h=Math.floor(n%86400/3600),m=Math.floor(n%3600/60),s=n%60;
 return (d?d+tr(" д. "):'')+(d||h?h+tr(" ч. "):'')+m+tr(" мин. ")+s+tr(" сек.");
}
export function Restriction({profile,now}){
 const r=participationRestriction(profile,now);if(!r)return null;
 return <div className="notice warn restriction" role="status"><strong>{r.code==='ban'?tr("Участие заблокировано"):tr("Временное ограничение участия")}</strong>
 <p>{profile.silences>0||profile.event===3?tr("Причина: пропуски обязательной подписи блока. Текущий счётчик нарушений: ")+profile.silences+'.':tr("В контракте зафиксировано ограничение допуска.")}</p>
 {r.code==='ban'&&<p>{tr("Для снятия бана требуется повторная верификация. Ожидание само по себе бан не снимает.")}</p>}
 {r.until&&<><strong className="restriction-clock">{remainingTime(r.until,now)}</strong><p>{tr("Ближайший разрешённый раунд №")}{profile.eligible} · {date(r.until)}. {r.code==='ban'?tr("Также необходима повторная верификация."):''}</p></>}
 </div>;
}
export function EntryReason({decision,allowed,fresh,pending,busy,profile,now,value}){
 if(!decision)return null;
 if(['ban','cooldown'].includes(decision.code))return <Restriction profile={profile} now={now}/>;
 const message=({unavailable:tr("Ожидаем актуальные данные TON."),paused:tr("Vault приостановлен."),launch:tr("Ожидаем подтверждения открытия раунда."),verification:tr("Сначала пройдите верификацию."),payment:tr("В контракте есть незавершённая выплата."),previous:tr("Предыдущий раунд №")+decision.round+tr(" ещё не рассчитан. Заявка откроется после завершения."),already:tr("Заявка на этот раунд уже подана или рассчитана."), 'not-open':tr("Приём заявок ещё не начался."),closing:tr("Подача через терминал закрыта за ")+ADMISSION_BUFFER_SECONDS+tr(" сек. до конца фазы: транзакция должна успеть дойти до TON."),closed:tr("Приём заявок завершён. Ожидайте следующего раунда."),stake:tr("Недостаточный залог. Требуется ")+(decision.minimum?value(decision.minimum):'—')+tr(" GLC с учётом комиссии."),reserve:tr("Недостаточный резерв наград."),capacity:tr("Лимит участников заполнен.")})[decision.code];
 const info=message||(!allowed?(pending?tr("Ожидаем сверки предыдущей транзакции."):busy?tr("Выполняется операция."):!fresh?tr("Ожидаем свежие данные TON."):tr("Каноническая сеть временно недоступна.")):null);
 return info?<p role="status" className="notice">{info}</p>:null;
}
