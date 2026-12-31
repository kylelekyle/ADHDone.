import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState } from '../app/public/model.mjs';
import { onDate } from '../app/public/planner.mjs';
import { scheduledTasks } from '../app/public/focus.mjs';
import { snapshot, seal, unseal } from '../app/public/offline.mjs';

const ctx={onDate,scheduledTasks};
const now=Date.parse('2027-06-30T23:20Z');
const day='2027-07-01';

test('offline copy uses the configured time zone, a 14-day window and a small display-only allowlist',()=>{
  const s=freshState();
  s.settings.zone='Europe/London';
  s.settings.name='Private profile';
  s.settings.focus={tasks:[
    {title:'First task',date:day,time:'07:00',id:'Private id'},
    {title:'Pinned task',pinned:day},
    {title:'Private completed',date:day,done:day},
    {title:'Private inbox'}
  ]};
  s.settings.planner={events:[
    {title:'Weekly',date:day,repeat:'weekly',travel:30,location:'Private address',start:'08:00',end:'10:00'},
    {title:'Birthday',date:day,repeat:'yearly',allDay:true,travel:0},
  ]};
  s.shifts=[
    {title:'Night',date:'2027-06-30',start:'22:00',end:'06:00',rateCents:98765},
    {title:'Last day',date:'2027-07-14',start:'20:00',end:'00:00'},
    {title:'Private future',date:'2027-07-15',start:'14:00',end:'22:00'}
  ];
  s.reminders=[
    {title:'Book appointment',dueMs:now,note:'Private note'},
    {title:'Private bill',category:'Bills',dueMs:now},
    {title:'Private done',done:1,dueMs:now}
  ];
  s.bills=[{title:'Private insurance'}];
  s.expenses=[{title:'Private groceries'}];
  const data=snapshot(s,ctx,now);
  assert.equal(data.days.length,14);
  const first=data.days[0];
  assert.equal(first.date,day);
  assert.deepEqual(first.items.map(r=>r.title),['Birthday','Pinned task','Night','Book appointment','First task','Weekly']);
  assert.equal(first.items[2].end,'06:00');
  assert.equal(first.items[3].start,'00:20');
  assert.equal(data.days[7].items[0].title,'Weekly');
  assert.equal(data.days.at(-1).items[0].title,'Last day');
  assert.doesNotMatch(JSON.stringify(data),/Private|98765/);
});

test('offline snapshot encryption uses fresh parameters, unlocks and rejects incorrect input',async()=>{
  const plan={title:'Buy bread'};
  const passphrase='offline test phrase only';
  const raw=await seal(plan,passphrase);
  const second=await seal(plan,passphrase);
  assert.notEqual(JSON.parse(raw).iv,JSON.parse(second).iv);
  assert.notEqual(JSON.parse(raw).salt,JSON.parse(second).salt);
  assert.doesNotMatch(raw,/Buy bread|offline test phrase only/);
  assert.deepEqual(await unseal(raw,passphrase),plan);
  await assert.rejects(unseal(raw,'different test passphrase'));
  await assert.rejects(seal(plan,'short'),/12/);
});
