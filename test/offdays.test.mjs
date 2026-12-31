import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { changeState, finances, freshState, monthPay } from '../app/public/model.mjs';

const mon='2026-06-01', tue='2026-06-02', wed='2026-06-03';
const change=(state,command)=>changeState(state,command,randomUUID,Date.parse('2026-05-01T00:00Z'));
const week=(state,...entries)=>change(state,{type:'week',data:{start:mon,entries}});
const save=(state,data,id)=>change(state,{type:'save',collection:'shifts',data,id});
const off=date=>({date,off:true});
const shift=date=>({date,title:'Day shift',start:'09:00',end:'17:00',breakMinutes:30,rateCents:1400});

test('days off stay sorted, never count as pay or leave, and clear independently',()=>{
  const old=freshState();
  delete old.settings.offDates;
  const marked=week(old,off(wed),off(mon));
  assert.deepEqual(marked.settings.offDates,[mon,wed]);
  assert.deepEqual(finances(marked,mon),finances(old,mon));
  assert.deepEqual(monthPay(marked,mon),monthPay(old,mon));
  const updated=change(marked,{type:'settings',data:{...marked.settings,name:'Pat',offDates:[tue]}});
  assert.deepEqual(updated.settings.offDates,[mon,wed]);
  const cleared=week(updated,off(wed),{date:mon,off:false});
  assert.deepEqual(cleared.settings.offDates,[wed]);
  assert.deepEqual(marked.settings.offDates,[mon,wed]);
  assert.deepEqual(freshState().settings.offDates,[]);
});

test('new, repeated and moved entries replace markers on their start date only',()=>{
  const marked=week(freshState(),off(mon),off(tue),off(wed));
  const series=save(marked,{...shift(mon),copies:2,every:1});
  assert.deepEqual(series.settings.offDates,[wed]);
  assert.deepEqual(save(series,shift(wed),series.shifts[0].id).settings.offDates,[]);
  const weekly=week(marked,{...shift(mon),start:'22:00',end:'06:00'},
    {date:wed,title:'Annual leave',kind:'holiday',leaveCents:10500});
  assert.deepEqual(weekly.settings.offDates,[tue]);
  assert.deepEqual(save(weekly,{date:tue,title:'SSP',kind:'ssp',leaveCents:2200}).settings.offDates,[]);
  assert.deepEqual(marked.settings.offDates,[mon,tue,wed]);
});

test('replacing a saved shift with Off or Clear removes only its own alert',()=>{
  const initial=save(freshState(),{...shift(mon),alertMinutes:30,copies:2,every:1});
  const [first,second]=initial.shifts;
  for(const flag of [true,false]){
    const updated=week(initial,{date:mon,off:flag,id:first.id});
    assert.deepEqual(updated.shifts,[second]);
    assert.deepEqual(updated.reminders,[initial.reminders[1]]);
    assert.deepEqual(updated.settings.offDates,flag?[mon]:[]);
  }
});

test('invalid markers, stale IDs, and days with multiple entries cannot overwrite shifts',()=>{
  const original=save(freshState(),shift(mon));
  const id=original.shifts[0].id;
  const multiple=save(original,{...shift(mon),start:'18:00',end:'21:00'});
  for(const invalid of [off(mon),{...off(tue),id},{date:tue,off:'false'},off('2026-06-08'),
    {...shift(tue),kind:'work',off:true}]){
    assert.throws(()=>week(original,invalid),RangeError);
  }
  for(const flag of [true,false])assert.throws(()=>week(multiple,{date:mon,id,off:flag}),RangeError);
  const snapshot=structuredClone(original);
  assert.throws(()=>week(original,{date:mon,id,off:true},{...shift(tue),breakMinutes:500}),RangeError);
  assert.deepEqual(original,snapshot);
});
