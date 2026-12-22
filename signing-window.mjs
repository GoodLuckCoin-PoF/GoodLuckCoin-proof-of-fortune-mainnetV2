// Mirror the fixed-time catch-up loop in election-live-core.fc op 11.
// This is an advisory view, not an authority to extend a deadline.
export function effectiveSigningGroup(group,now){
 if(!group||group.status!==1||!Number.isSafeInteger(now))return group;
 const {cursor,deadline,timeout,order,expectedByCursor}=group;
 if(!Number.isInteger(cursor)||!Number.isSafeInteger(deadline)||!Array.isArray(order)||cursor<0||cursor>=order.length)return null;
 if(now<deadline)return group;
 // Legacy API response without timeout must fail closed until it refreshes.
 if(!Number.isInteger(timeout)||timeout<=0||!Array.isArray(expectedByCursor))return {...group,status:3};
 const advance=1+Math.floor((now-deadline)/timeout),next=cursor+advance;
 if(next>=order.length)return {...group,status:3,cursor:order.length,deadline:0};
 if(expectedByCursor[next]==null)return null;
 return {...group,cursor:next,deadline:deadline+advance*timeout,expected:expectedByCursor[next]};
}
