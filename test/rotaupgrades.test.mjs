import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { changeState, freshState, listPresets, finances } from '../app/public/model.mjs';
import { automaticAlert, clearedWeekDraft, previousWeekDraft, rotaProgress, leaveYear } from '../app/public/rota.mjs';
import { calculateShift } from '../app/public/pay.mjs';
import { shiftsCsv } from '../app/exports.mjs';

const now = Date.parse('2026-01-01T12:00Z');
const apply = (state, command, time=now) => changeState(state,command,randomUUID,time);
const settings = (state, values, time) => apply(state,{type:'settings',data:{...state.settings,...values}},time);
const save = (state, data, id, time) => apply(state,{collection:'shifts',type:'save',data,id},time);
const week = (state, start, entries) => apply(state,{type:'week',data:{start,entries}});
const work = (date, extra={}) => ({title:'Shop', kind:'work', date, start:'09:00', end:'17:00', rateCents:1200, breakMinutes:30,...extra});
const holiday = date => ({title:'Away',kind:'holiday',date,leaveCents:5000});

test('clear week previews single shifts, days off and drafts, preserving split days and nearby weeks',()=>{
  const start='2026-03-02', split='2026-03-03', off='2026-03-04';
  let state=save(freshState(),work(start,{alertMinutes:30}));
  state=save(state,work(split,{end:'12:00'}));
  state=save(state,work(split,{start:'14:00'}));
  state=week(state,start,[{date:off,off:true},holiday('2026-03-05')]);
  state=save(state,work('2026-03-09'));
  const draft={'2026-03-07':work('2026-03-07')};
  const {entries,count,skipped}=clearedWeekDraft(state,start,draft);
  assert.equal(count,4);
  assert.deepEqual(skipped,[split]);
  assert.deepEqual(Object.keys(entries),[start,off,'2026-03-05']);
  assert.equal(state.shifts.length,5);
  assert.equal(state.reminders.length,1);
  assert.equal(clearedWeekDraft(state,start,entries).count,0);
  const saved=week(state,start,Object.values(entries));
  assert.deepEqual(saved.shifts.map(s=>s.date),[split,split,'2026-03-09']);
  assert.deepEqual(saved.settings.offDates,[]);
  assert.deepEqual(saved.reminders,[]);
});

test('enhanced pay covers a whole shift or paid time over the threshold and feeds the holiday sample',()=>{
  let state = save(freshState(),work('2026-03-02',{ratePercent:150,premiumAfter:300}));
  state = save(state,work('2026-03-03',{ratePercent:200}));
  state = save(state,{...holiday('2026-03-09'),autoHoliday:true},undefined,Date.parse('2026-03-14T12:00Z'));
  const [partial,full,leave] = state.shifts;
  assert.equal(calculateShift(partial,state.settings).grossCents,10500);
  assert.equal(calculateShift(full,state.settings).grossCents,18000);
  assert.equal(leave.leaveCents,14250);
  assert.equal(finances(state,'2026-03-05').grossCents,42750);
  assert.match(shiftsCsv(state),/Pay multiplier,After paid minutes/);
  assert.match(shiftsCsv(state),/105\.00,Work,1\.50,300/);
  const standard = save(state,{...partial,ratePercent:100},partial.id);
  assert.equal(calculateShift(standard.shifts[0],state.settings).grossCents,9000);
  assert.equal(standard.shifts[0].premiumAfter,undefined);
});

test('enhanced overnight shifts count actual elapsed paid time across the UK spring clock change',()=>{
  const shift = work('2026-03-28',{start:'22:00',end:'06:00',ratePercent:150,premiumAfter:360});
  const state = save(settings(freshState(),{zone:'Europe/London'}),shift);
  const result = calculateShift(state.shifts[0],state.settings);
  assert.equal(result.paidMinutes,390);
  assert.equal(result.grossCents,8100);
});

test('leave-for-work reminders attach to presets and follow the commute, but never rearm sent alerts',()=>{
  let state = settings({...freshState(),push:true},{commuteMinutes:47});
  state = apply(state,{type:'preset',data:{action:'add',name:'Late cover',start:'00:15',end:'08:15',
    rateCents:1300,ratePercent:125,premiumAfter:240,sms:true,alertMinutes:'commute'}});
  const preset = listPresets(state.settings).find(p=>!p.builtin);
  assert.equal(preset.alertMinutes,'commute');
  assert.equal(preset.ratePercent,125);
  const row = work('2026-02-02',{start:preset.start,end:preset.end,title:preset.name});
  const reminder = automaticAlert(row,preset,state.settings,now);
  state = week(state,row.date,[{...row,...reminder}]);
  const [alarm] = state.reminders;
  assert.equal(alarm.dueMs,Date.parse('2026-02-01T23:28Z'));
  assert.equal(alarm.title,'Leave for Late cover · starts 00:15');
  assert.equal(alarm.smsStatus,'pending');
  assert.equal(alarm.commute,1);
  assert.equal(alarm.shiftId,state.shifts[0].id);
  const changed = settings(state,{commuteMinutes:66});
  assert.equal(changed.reminders[0].dueMs,Date.parse('2026-02-01T23:09Z'));
  const sent = settings({...state,reminders:[{...alarm,smsStatus:'sent'}]},{commuteMinutes:10});
  assert.equal(sent.reminders[0].dueMs,alarm.dueMs);
  assert.equal(sent.reminders[0].smsStatus,'sent');
  assert.deepEqual(automaticAlert(row,preset,state.settings,alarm.dueMs),{alertMinutes:-1,sms:false});
  const fixed = save(state,{...row,alertMinutes:15},state.shifts[0].id);
  assert.equal(fixed.reminders[0].commute,undefined);
  assert.equal(fixed.reminders[0].title,'Late cover at 00:15');
});

test('copy previous week creates independent drafts, respects days off, saved entries and pending edits',()=>{
  let state = week(freshState(),'2026-03-02',[
    work('2026-03-02',{alertMinutes:60,ratePercent:150,premiumAfter:270}),
    {date:'2026-03-03',off:true},holiday('2026-03-04'),work('2026-03-05'),work('2026-03-06'),
    work('2026-03-07',{start:'07:00',end:'10:00'}),
    work('2026-03-08'),
  ]);
  state = save(state,work('2026-03-07',{start:'15:00',end:'19:00'}));
  state = week(state,'2026-03-09',[{date:'2026-03-12',off:true},work('2026-03-15')]);
  const before = structuredClone(state);
  const draft = previousWeekDraft(state,'2026-03-09',{'2026-03-13':{off:true,date:'2026-03-13'}},now);
  assert.deepEqual(state,before);
  assert.deepEqual(Object.keys(draft.entries),['2026-03-09','2026-03-10','2026-03-11']);
  assert.deepEqual(draft.skipped,['2026-03-12','2026-03-13','2026-03-14','2026-03-15']);
  const next = week(state,'2026-03-09',Object.values(draft.entries));
  const copy = next.shifts.find(s=>s.date==='2026-03-09');
  assert.equal(copy.premiumAfter,270);
  assert.equal(copy.ratePercent,150);
  assert.notEqual(copy.id,state.shifts[0].id);
  assert.equal(next.reminders.length,2);
  assert.equal(next.reminders[1].shiftId,copy.id);
  assert.equal(next.reminders[1].leadMinutes,60);
  assert.ok(next.settings.offDates.includes('2026-03-10'));
  assert.equal(next.shifts.find(s=>s.date==='2026-03-11').leaveCents,5000);
});

test('copy skips clashes with an overnight shift from the preceding Sunday and mutes past alarms',()=>{
  const state = week(freshState(),'2026-02-02',[
    work('2026-02-02'),work('2026-02-03',{alertMinutes:60}),work('2026-02-08',{start:'22:00',end:'10:00'}),
  ]);
  const draft = previousWeekDraft(state,'2026-02-09',{},Date.parse('2026-02-11T12:00Z'));
  assert.deepEqual(draft.skipped,['2026-02-09']);
  assert.deepEqual(draft.muted,['2026-02-10']);
  assert.equal(draft.entries['2026-02-10'].alertMinutes,-1);
});

test('weekly work counts completed shifts separately and annual leave includes future bookings and drafts',()=>{
  const profile = settings(freshState(),{leaveStart:'2025-04-01',leaveDays:15.25,contractMinutes:0});
  let state = week(profile,'2026-03-30',[
    holiday('2026-03-31'),holiday('2026-04-01'),work('2026-04-02'),work('2026-04-03',{start:'22:00',end:'06:00'}),
    {kind:'ssp',date:'2026-04-04',title:'Sick',leaveCents:3000},
  ]);
  state = save(state,holiday('2027-03-31'));
  state = save(state,holiday('2027-04-01'));
  const draft = {'2026-04-05':holiday('2026-04-05')};
  const progress = rotaProgress(state,'2026-03-30',draft,Date.parse('2026-04-03T23:15Z'));
  assert.deepEqual(progress,{year:{first:'2026-04-01',last:'2027-03-31'},planned:900,worked:450,taken:1,booked:2,remaining:12.25});
  assert.equal(state.settings.contractMinutes,0);
  assert.equal(settings(state,{contractMinutes:null}).settings.contractMinutes,null);
  assert.deepEqual(leaveYear('2027-02-28','2024-02-29'),{first:'2027-02-28',last:'2028-02-28'});
  assert.deepEqual(leaveYear('2028-03-01','2024-02-29'),{first:'2028-02-29',last:'2029-02-27'});
});

test('reject invalid overtime, leave settings and shift alert values',()=>{
  const state = freshState();
  for (const fields of [{ratePercent:99},{ratePercent:401},{ratePercent:150.1},{premiumAfter:-5},{premiumAfter:1501},{alertMinutes:'minutes'}]) {
    assert.throws(()=>save(state,work('2026-02-02',fields)),RangeError);
    assert.throws(()=>apply(state,{type:'preset',data:{action:'edit',key:'early',name:'Early',...fields}}),RangeError);
  }
  for (const fields of [{commuteMinutes:1441},{leaveStart:'2026-02-29'},{leaveDays:-1},{leaveDays:'20'},{leaveDays:1.333},{contractMinutes:10081}]) {
    assert.throws(()=>settings(state,fields),RangeError);
  }
});
