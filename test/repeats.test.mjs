import test from 'node:test';
import assert from 'node:assert/strict';
import { changeState, freshState } from '../app/public/model.mjs';
import { extendReminders, snoozeUntil } from '../app/public/repeats.mjs';
import { wallTime, dateInZone, timeInZone } from '../app/public/pay.mjs';
import { reviewWeek } from '../app/public/tools.mjs';

let serial=0;
const id=()=>String(++serial);
const now=Date.parse('2027-01-31T08:00Z');
const base={title:'Take bins out',date:'2027-01-31',time:'18:00',every:1,forever:true,category:'Home'};
const change=(state,command,time=now)=>changeState(state,{collection:'reminders',...command},id,time);
const save=(state,data={},item,time)=>change(state,{type:'save',id:item,data:{...base,...data}},time);

test('daily plans continue after 52 entries, preserve exceptions and can be stopped',()=>{
  const state=save({...freshState(),push:true},{sms:true});
  const first=state.reminders[0];
  assert.equal(state.reminders.length,43);
  const edited=save(state,{title:'One change',forever:false},first.id);
  const deleted=change(edited,{type:'delete',id:state.reminders[1].id});
  const later=extendReminders(deleted,id,Date.parse('2027-03-01T12:00Z'));
  assert.equal(later.reminders.length,71);
  assert.equal(later.reminders[0].title,'One change');
  assert.ok(!later.reminders.find(r=>r.occurrence==='2027-02-01'));
  assert.equal(later.reminders.at(-1).smsStatus,'pending');
  assert.equal(extendReminders(later,id,Date.parse('2027-03-01T17:00Z')),later);
  const stopped=change(later,{type:'delete',id:later.reminders[4].id,future:true});
  assert.equal(extendReminders(stopped,id,Date.parse('2027-06-03T17:00Z')).reminders.length,4);
  assert.equal(stopped.settings.reminderPlans.length,0);
});

test('monthly anchoring restores the 31st and future changes retain earlier occurrences',()=>{
  const state=save(freshState(),{every:'monthly'});
  const later=extendReminders(state,id,Date.parse('2027-03-15T12:00Z'));
  assert.deepEqual(later.reminders.map(r=>r.occurrence),['2027-01-31','2027-02-28','2027-03-31']);
  const edited=save(later,{date:'2027-02-28',title:'Updated',every:7},later.reminders[1].id);
  assert.equal(edited.reminders[0].title,base.title);
  assert.equal(edited.reminders[1].title,'Updated');
  assert.equal(edited.settings.reminderPlans.length,1);
  assert.equal(edited.settings.reminderPlans[0].every,7);
  const fixed=save(freshState(),{date:'2028-01-31',every:'monthly',forever:false,copies:3});
  assert.deepEqual(fixed.reminders.map(r=>dateInZone(r.dueMs,'Etc/GMT')),['2028-01-31','2028-02-29','2028-03-31']);
  assert.throws(()=>save(freshState(),{every:0}),RangeError);
});

test('ongoing reminders adjust a non-existent London time once and retain wall time afterwards',()=>{
  const state=freshState();
  state.settings.zone='Europe/London';
  const list=save(state,{date:'2027-03-27',time:'01:30'},null,Date.parse('2027-03-26T18:00Z')).reminders;
  assert.deepEqual(list.slice(0,3).map(r=>timeInZone(r.dueMs,state.settings.zone)),['01:30','02:30','01:30']);
});

test('snooze choices use planner time and the next explicit day off, undo works',()=>{
  const state=save(freshState());
  const item=state.reminders[0];
  assert.equal(snoozeUntil(state,item,'hour',now),item.dueMs+3600000);
  assert.equal(snoozeUntil(state,item,'tonight',now),wallTime('2027-01-31','19:00','Etc/GMT'));
  assert.equal(snoozeUntil(state,item,'tomorrow',now),wallTime('2027-02-01','09:00','Etc/GMT'));
  assert.throws(()=>snoozeUntil(state,item,'off',now),/Off/);
  state.settings.offDates=['2027-02-05','2027-02-02'];
  const later=change(state,{type:'snooze',id:item.id,choice:'off'});
  assert.equal(later.reminders[0].dueMs,wallTime('2027-02-02','09:00','Etc/GMT'));
  const undo=change(later,{type:'unsnooze',id:item.id});
  assert.equal(undo.reminders[0].dueMs,item.dueMs);
  assert.equal(undo.reminders[0].occurrence,item.occurrence);
});

test('weekly review counts paid work, outstanding reminders and unpaid bills once',()=>{
  let state=save(freshState());
  state=change(state,{type:'save',collection:'shifts',data:{title:'Evening',date:base.date,start:'17:00',end:'22:00',rateCents:1500,breakMinutes:30}});
  state=change(state,{type:'bill',action:'add',data:{title:'Rent',date:base.date,amount:65000,frequency:'monthly',until:null,monthEnd:true,directDebit:false,phone:false}});
  state=change(state,{type:'toggle',id:state.reminders[1].id});
  const result=reviewWeek(state,base.date,now);
  assert.equal(result.due,65000);
  assert.equal(result.minutes,270);
  assert.equal(result.reminders.length,6);
  assert.equal(result.last,'2027-02-06');
});
