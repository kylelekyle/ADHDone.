import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshState,changeState} from '../app/public/model.mjs';
import {onDate,clashes,freeSlots,busyTimes,phoneEvents,readySteps,nextDeparture,planData} from '../app/public/planner.mjs';
import {wallTime,timeInZone} from '../app/public/pay.mjs';
import {calendarIcs} from '../app/exports.mjs';

const date='2027-01-31', zone='Europe/London', now=wallTime(date,'07:00',zone);
const at=t=>wallTime(date,t,zone);
const base=()=>({...freshState(),push:true,settings:{...freshState().settings,zone,offDates:[date]}});
let serial=0;
const apply=(s,c)=>changeState(s,c,()=>String(++serial),now);
const event={date,start:'11:00',end:'12:00',title:'Coffee',location:'Station',repeat:'once',travel:20};
const save=(s,patch={})=>apply(s,{type:'planner',action:'save',data:{...event,...patch}});
const minutes=(s,from=now)=>freeSlots(s,date,30,from).map(b=>[b.startMs,b.endMs].map(t=>timeInZone(t,zone)));

test('a confirmed free day excludes preparation, outward and return travel and already scheduled tasks',()=>{
  const s=save(base());
  assert.deepEqual(minutes(s),[['09:00','10:15'],['12:20','18:00']]);
  assert.deepEqual(minutes(s,at('10:01')),[['12:20','18:00']]);
  s.settings.focus={tasks:[{title:'Pack',date,time:'13:00',minutes:120}]};
  assert.deepEqual(minutes(s),[['09:00','10:15'],['12:20','13:00'],['15:00','18:00']]);
  assert.deepEqual(freeSlots(s,'2027-02-01',15,now),[]);
  assert.deepEqual(readySteps(s.settings,nextDeparture(s,now)).map(r=>r.time),['10:15','10:25','10:35','10:40','11:00']);
});
test('night work blocks the morning, independently of whether the new date is marked off',()=>{
  const s=base();
  s.shifts=[{id:'one',date:'2027-01-30',start:'22:00',end:'06:00',breakMinutes:30,rateCents:1500,title:'Nights'}];
  assert.deepEqual(minutes(s),[['14:30','18:00']]);
  s.settings.planner={recovery:120};
  assert.deepEqual(minutes(s),[['09:00','18:00']]);
  s.settings.offDates=[];
  assert.deepEqual(minutes(s),[]);
});
test('warnings distinguish direct overlap, travel, and adjacent time blocks',()=>{
  const s=save(base());
  const testAt=start=>clashes(s,{id:'new',date,startMs:at(start),endMs:at('16:00'),leaveMs:at(start),backMs:at('16:00')});
  assert.match(testAt('11:55')[0].reason,/Overlaps/);
  assert.match(testAt('12:35')[0].reason,/travel/);
  assert.equal(testAt('12:45').length,0);
  assert.equal(clashes(s,onDate(s.settings,date)[0]).length,0);
});
test('monthly dates clamp without drifting, skip and separate occurrences survive a settings save',()=>{
  let s=save(base(),{repeat:'monthly',until:'2027-04-30'});
  const id=s.settings.planner.events[0].id;
  assert.equal(onDate(s.settings,'2027-02-28').length,1);
  assert.equal(onDate(s.settings,'2027-03-31').length,1);
  assert.equal(onDate(s.settings,'2027-05-31').length,0);
  s=apply(s,{type:'planner',action:'skip',id,date:'2027-02-28'});
  s=apply(s,{type:'planner',action:'single',id,date:'2027-03-31',data:{...event,date:'2027-04-01'}});
  s=apply(s,{type:'settings',section:'profile',data:{name:'Sam'}});
  assert.equal(onDate(s.settings,'2027-02-28').length,0);
  assert.equal(onDate(s.settings,'2027-03-31').length,0);
  assert.equal(onDate(s.settings,'2027-04-01').length,1);
  assert.equal(onDate(s.settings,'2027-04-30').length,1);
  assert.equal(apply(s,{type:'planner',action:'delete',id}).settings.planner.events.length,1);
});
test('a skipped UK clock hour cannot create an invalid series or crash an existing one',()=>{
  const spring='2027-03-28';
  assert.throws(()=>save(base(),{date:spring,start:'01:30'}),/skipped/);
  const s=save(base(),{date:'2027-03-21',repeat:'weekly',start:'01:30',end:'02:30'});
  const [entry]=onDate(s.settings,spring);
  assert.equal(entry.endMs-entry.startMs,3600000);
  assert.equal(timeInZone(entry.startMs,zone),'02:30');
  assert.doesNotThrow(()=>busyTimes(s,spring));
});
test('overnight events, leap day birthdays and the subscription exclude private notes, locations and reminders',()=>{
  let s=save(base(),{start:'23:30',end:'00:30',notify:true});
  s=save(s,{date:'2024-02-29',repeat:'yearly',allDay:true,title:'Birthday'});
  assert.equal(onDate(s.settings,'2027-02-28').length,1);
  assert.equal(onDate(s.settings,'2028-02-29').length,1);
  assert.equal(phoneEvents(s.settings,at('23:10')).length,1);
  s.reminders.push({id:'rem-1',title:'Secret reminder',dueMs:now});
  const feed=calendarIcs(s,now,true);
  assert.match(feed,/DTSTART;VALUE=DATE:20270228/);
  assert.match(feed,/DTEND;VALUE=DATE:20270301/);
  assert.match(feed,/DTEND:20270201T003000Z/);
  assert.doesNotMatch(feed,/Station|Secret reminder/);
  assert.match(calendarIcs(s,now),/Secret reminder/);
});
test('validate planner preferences and inputs, reject invalid notification setup',()=>{
  assert.throws(()=>save(base(),{travel:-1}),/minutes/);
  assert.throws(()=>save(base(),{title:' '}),/name/);
  assert.throws(()=>save(base(),{repeat:'__proto__'}),/repeat/);
  assert.throws(()=>save(base(),{end:event.start}),/finish/);
  assert.throws(()=>save(freshState(),{notify:true}),/phone/);
  const prefs={...planData(base().settings),to:'08:00'};
  assert.throws(()=>apply(base(),{type:'planner',action:'prefs',data:prefs}),/finish/);
  const s=apply(save(base()),{type:'planner',action:'prefs',data:{...prefs,to:'20:00',follow:30}});
  assert.equal(s.settings.planner.follow,30);
  assert.equal(s.settings.planner.events.length,1);
});
