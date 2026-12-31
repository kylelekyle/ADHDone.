import { addDays, dateInZone } from './pay.mjs';
import { changeState } from './model.mjs';

export const lifeKinds=['MOT','Insurance','Passport','Driving licence','Prescription','Other'];

export function lifeData(state){
  return {renewals:[],lists:[],...state.settings.life};
}

function check(ok,message){
  if(!ok)throw new RangeError(message);
}
function text(value){
  check(typeof value==='string' && value.trim().length>0 && value.trim().length<=64 && !/[\x00-\x1f]/.test(value),
    'Enter a name of up to 64 characters.');
  return value.trim();
}
function integer(value,min,max,label){
  check(Number.isInteger(value)&&value>=min&&value<=max,'Check the '+label+'.');
  return value;
}
function date(value){
  check(addDays(value,0)>='2000-01-01'&&value<='2099-12-31','Choose a date between 2000 and 2099.');
  return value;
}

export function listTotals(list){
  const totals={all:0,ticked:0,count:0,missing:0};
  for(const item of list.items){
    const line=(item.price??0)*item.quantity;
    totals.all+=line;
    if(item.checked){
      totals.ticked+=line;
      totals.count++;
      if(item.price===null) totals.missing++;
    }
  }
  return totals;
}

// The reminder stays in the planner's normal delivery queue. Keeping its ID
// here lets a renewal move it, and detects a reminder removed elsewhere.
function changeRenewal(state,command,makeId,now,life){
  const {id,action,data}=command;
  const row=life.renewals.find(r=>r.id===id);
  if(id || action==='forget')check(row,'This renewal is no longer available.');
  const alarm=state.reminders.find(r=>r.id===row?.reminderId);
  if(action==='forget'){
    life.renewals=life.renewals.filter(r=>r.id!==id);
    return alarm?changeState(state,{type:'delete',collection:'reminders',id:alarm.id},makeId,now):state;
  }
  check(data&&lifeKinds.includes(data.kind),'Select a renewal type.');
  check(row || life.renewals.length<250,'Remove an old renewal before adding another.');
  const title=text(data.title || (data.kind==='Other'?'':data.kind));
  const due=date(data.date);
  const lead=integer(data.lead,0,365,'number of days before renewal');
  const day=date(addDays(due,-lead));
  const category=data.kind==='Prescription'?'Health':'Personal';
  const label=data.kind==='Prescription'?'Refill ':'Renew ';
  const note='Due '+due.split('-').reverse().join('/');
  const next=changeState(state,{type:'save',collection:'reminders',id:alarm?.id,data:{
    title:label+title,note,category,date:day,time:data.time,sms:data.sms===true
  }},makeId,now);
  const reminderId=alarm?.id??next.reminders.at(-1).id;
  const updated={id:row?.id??makeId(),kind:data.kind,title,date:due,lead,time:data.time,reminderId};
  life.renewals=row?life.renewals.map(r=>r===row?updated:r):[...life.renewals,updated];
  return next;
}

function changeList(state,command,makeId,now,life){
  const {id,itemId,action,data}=command;
  const list=life.lists.find(l=>l.id===id);
  if(action==='list'&&!id){
    check(life.lists.length<100,'Remove a list before adding another.');
    life.lists=[...life.lists,{id:makeId(),run:makeId(),title:text(data?.title),items:[]}];
    return state;
  }
  check(list,'This shopping list is no longer available.');
  const update=patch=>{life.lists=life.lists.map(l=>l===list?{...list,...patch}:l)};
  if(action==='deleteList'){
    life.lists=life.lists.filter(l=>l!==list);
  }else if(action==='list'){
    update({title:text(data?.title)});
  }else if(action==='reuse'){
    check(list.run===command.run,'This list has already been reset.');
    update({run:makeId(),purchase:null,items:list.items.map(item=>({...item,checked:false}))});
  }else{
    check(!list.purchase,'Already logged in Budget. Reuse the list for your next shop.');
    if(action==='checkout'){
      // Freeze this run in the same transaction as the expense. A retried
      // checkout must also fail after the list has been reused.
      check(list.run===command.run,'This list has been reset. Check the items again.');
      check(listTotals(list).count,'Tick the items you bought first.');
      const amount=integer(data?.amount,1,100000000,'amount paid');
      const when=date(data.date);
      check(when<=dateInZone(now,state.settings.zone),'Choose today or an earlier date.');
      const next=changeState(state,{type:'save',collection:'expenses',data:{
        title:list.title,date:when,amount,category:data.category
      }},makeId,now);
      const expense=next.expenses.at(-1);
      next.expenses[next.expenses.length-1]={...expense,createdMs:now};
      update({purchase:{expenseId:expense.id,amount,date:when}});
      return next;
    }
    const item=list.items.find(i=>i.id===itemId);
    if(itemId||action!=='item')check(item,'This item is no longer on the list.');
    if(action==='removeItem'){
      update({items:list.items.filter(i=>i!==item)});
    }else if(action==='tick'){
      update({items:list.items.map(i=>i===item?{...i,checked:!i.checked}:i)});
    }else{
      check(action==='item','Unknown shopping list action.');
      check(item||list.items.length<300,'This list is full. Create another list.');
      const title=text(data?.title);
      const price=data.price==null?null:integer(data.price,0,100000000,'item price');
      const quantity=integer(data.quantity??1,1,999,'quantity');
      const updated={id:item?.id??makeId(),title,price,quantity,checked:item?.checked??false};
      update({items:item?list.items.map(i=>i===item?updated:i):[...list.items,updated]});
    }
  }
  return state;
}

export function changeLife(state,command,makeId,now=Date.now()){
  const life=lifeData(state);
  const next=(command.action==='renewal'||command.action==='forget')
    ?changeRenewal(state,command,makeId,now,life)
    :changeList(state,command,makeId,now,life);
  return {...next,settings:{...next.settings,life}};
}
