import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeState, freshState, spendingBetween } from '../app/public/model.mjs';
import { lifeData, listTotals } from '../app/public/life.mjs';

const now=Date.parse('2027-01-02T18:00:00Z');
let serial=0;
const id=()=>String(++serial);
const change=(state,command)=>changeState(state,command,id,now);
const life=(state,action,options={})=>change(state,{type:'life',action,...options});
const renewal={kind:'MOT',date:'2027-02-08',time:'09:30',lead:14,title:'Car MOT'};
const due=s=>lifeData(s).renewals[0];
const list=s=>lifeData(s).lists[0];

test('life admin creates one linked reminder with a local clock, including summer time',()=>{
  const start=freshState();
  start.settings.zone='Europe/London';
  start.push=true;
  const result=life(start,'renewal',{data:{...renewal,kind:'Prescription',title:'',date:'2027-07-02',sms:true}});
  assert.equal(start.reminders.length,0);
  assert.equal(start.settings.life,undefined);
  assert.equal(result.reminders.length,1);
  const alarm=result.reminders[0];
  assert.equal(alarm.id,due(result).reminderId);
  assert.equal(alarm.title,'Refill Prescription');
  assert.equal(alarm.category,'Health');
  assert.equal(alarm.dueMs,Date.parse('2027-06-18T08:30:00Z'));
  assert.equal(alarm.smsStatus,'pending');
  assert.equal(alarm.note,'Due 02/07/2027');
});

test('renewing a completed item moves its reminder and deleting it leaves other reminders alone',()=>{
  const a=life(freshState(),'renewal',{data:renewal});
  const b=life(a,'renewal',{data:{...renewal,kind:'Passport',title:'',lead:0}});
  const done=change(b,{type:'toggle',collection:'reminders',id:due(a).reminderId});
  const c=life(done,'renewal',{id:due(done).id,data:{...renewal,date:'2028-02-08'}});
  assert.equal(c.reminders.length,2);
  assert.equal(c.reminders[0].done,0);
  assert.equal(c.reminders[0].id,due(a).reminderId);
  assert.equal(c.reminders[0].dueMs,Date.parse('2028-01-25T09:30:00Z'));
  const removed=life(c,'forget',{id:due(c).id});
  assert.deepEqual(removed.reminders,[b.reminders[1]]);
  assert.equal(due(removed).title,'Passport');
});

test('deleting a reminder independently leaves the renewal available to reschedule',()=>{
  const a=life(freshState(),'renewal',{data:renewal});
  const removed=change(a,{type:'delete',collection:'reminders',id:due(a).reminderId});
  const next=life(removed,'renewal',{id:due(a).id,data:renewal});
  assert.notEqual(due(a).reminderId,due(next).reminderId);
  assert.equal(next.reminders.length,1);
  assert.equal(due(next).reminderId,next.reminders[0].id);
});

test('invalid renewals and phone requests do not create a record',()=>{
  for(const data of [{lead:-1},{lead:366},{time:'24:01'},{date:'2027-02-29'},{kind:'Unknown'},{sms:true}]){
    assert.throws(()=>life(freshState(),'renewal',{data:{...renewal,...data}}),RangeError);
  }
  assert.throws(()=>life({...freshState(),push:true},'renewal',{data:{...renewal,sms:true,date:'2027-01-03'}}),/future/);
});

function basket(){
  let s=life(freshState(),'list',{data:{title:'Weekly shop'}});
  const id=list(s).id;
  s=life(s,'item',{id,data:{title:'Milk',quantity:2,price:125}});
  s=life(s,'item',{id,data:{title:'Bread',price:150}});
  s=life(s,'item',{id,data:{title:'Oranges'}});
  return life(s,'tick',{id,itemId:list(s).items[0].id});
}
const receipt=s=>({id:list(s).id,run:list(s).run,data:{date:'2027-01-02',amount:258,category:'Groceries'}});

test('separate item estimates, ticked totals and omitted prices never deduct from Budget',()=>{
  const s=basket(), id=list(s).id;
  assert.deepEqual(listTotals(list(s)),{all:400,ticked:250,count:1,missing:0});
  const t=life(s,'tick',{id,itemId:list(s).items[2].id});
  assert.deepEqual(listTotals(list(t)),{all:400,ticked:250,count:2,missing:1});
  const u=life(t,'item',{id,itemId:list(s).items[0].id,data:{title:'Milk',price:130,quantity:2}});
  assert.equal(listTotals(list(u)).ticked,260);
  const v=life(u,'removeItem',{id,itemId:list(s).items[0].id});
  assert.deepEqual(listTotals(list(v)),{all:150,ticked:0,count:1,missing:1});
  assert.deepEqual(v.expenses,[]);
});

test('checkout creates exactly one purchase even across reset, duplicate attempts and list deletion',()=>{
  const s=basket(), options=receipt(s);
  const purchased=life(s,'checkout',options);
  assert.equal(purchased.expenses.length,1);
  assert.equal(purchased.expenses[0].category,'Groceries');
  assert.equal(purchased.expenses[0].id,list(purchased).purchase.expenseId);
  assert.equal(spendingBetween(purchased,'2026-12-31','2027-01-30',{now}).purchases,258);
  assert.throws(()=>life(purchased,'checkout',options),/Already logged/);
  const reset=life(purchased,'reuse',options);
  assert.equal(listTotals(list(reset)).count,0);
  assert.equal(listTotals(list(reset)).all,400);
  assert.throws(()=>life(reset,'checkout',receipt(reset)),/Tick/);
  const later=life(reset,'tick',{id:options.id,itemId:list(reset).items[0].id});
  assert.throws(()=>life(later,'checkout',options),/reset/);
  const again=life(later,'checkout',receipt(later));
  const deleted=life(again,'deleteList',{id:options.id});
  assert.equal(list(deleted),undefined);
  assert.equal(deleted.expenses.length,2);
});

test('reject invalid prices, quantities, categories and dates without modifying the list',()=>{
  const s=basket(), options=receipt(s);
  const before=structuredClone(s);
  for(const patch of [{quantity:0},{quantity:-1},{quantity:1.5},{price:0.1},{price:-1},{title:'  '}]){
    assert.throws(()=>life(s,'item',{id:list(s).id,data:{title:'Bread',...patch}}),RangeError);
  }
  for(const patch of [{amount:0},{category:'Business'},{date:'2027-02-01'}]){
    assert.throws(()=>life(s,'checkout',{...options,data:{...options.data,...patch}}),RangeError);
  }
  assert.deepEqual(s,before);
});

test('life data survives settings changes and JSON round trips',()=>{
  const s=life(basket(),'renewal',{data:renewal});
  const next=change(JSON.parse(JSON.stringify(s)),{type:'settings',section:'profile',data:{name:'Example'}});
  assert.deepEqual(next.settings.life,s.settings.life);
});
