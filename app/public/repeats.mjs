import { addDays, dateInZone, wallTime } from './pay.mjs';

// 31 days isn't a month. Clamp each occurrence independently to preserve the anchor.
export function repeatDate(start,every,index) {
  if (every !== 'monthly') return addDays(start,every*index);
  const month = new Date(Date.UTC(+start.slice(0,4),+start.slice(5,7)-1+index,1));
  const end = new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate();
  return month.toISOString().slice(0,8)+String(Math.min(+start.slice(8),end)).padStart(2,'0');
}

export function snoozeUntil(state, item, choice, now) {
  const base = Math.max(item.dueMs,Math.ceil(now / 60000)*60000);
  if (choice === undefined || choice === 'ten') return base+600000;
  if (choice === 'hour') return base+3600000;
  const {zone,offDates} = state.settings;
  const date = dateInZone(base,zone);
  if (choice === 'tonight') {
    const when = wallTime(date,'19:00',zone);
    if (when > base) return when;
    throw new RangeError('It’s past 7 pm. Try tomorrow morning.');
  }
  if (choice === 'tomorrow') return wallTime(addDays(date,1),'09:00',zone);
  if (choice === 'off') {
    const off = offDates.filter(d=>d>date && !state.shifts.some(s=>s.date===d)).sort()[0];
    if (!off) throw new RangeError('Mark a future day Off on the rota first.');
    return wallTime(off,'09:00',zone);
  }
  throw new RangeError('Choose a snooze time.');
}
function occurrenceTime(date,time,zone) {
  try { return wallTime(date,time,zone); }
  catch (err) {
    // In London, move the missing spring hour forward on this date only.
    if (zone !== 'Europe/London' || !time.startsWith('01:')) throw err;
    return wallTime(date,'02'+time.slice(2),zone);
  }
}

// The stored cursor always moves past the entries we created. A snooze, deletion
// or one-off edit can never cause a deleted date to be generated again.
export function extendReminders(state,makeId,now=Date.now()) {
  const rules=state.settings.reminderPlans;
  if (!rules?.length) return state;
  const today=dateInZone(now,state.settings.zone), horizon=addDays(today,42);
  const added=[];
  const updated=rules.map(rule=>{
    let n=rule.next;
    let date=repeatDate(rule.start,rule.every,n);
    while (date<=horizon && date<='2099-12-31') {
      if (date>=today) {
        const dueMs=occurrenceTime(date,rule.time,state.settings.zone);
        added.push({id:makeId(),series:rule.id,title:rule.title,note:rule.note,category:rule.category,
          dueMs,occurrence:date,done:0,shiftId:null,leadMinutes:null,sms:rule.sms,
          smsStatus:rule.sms ? (dueMs<now-3600000?'missed':'pending') : 'off'});
      }
      date=repeatDate(rule.start,rule.every,++n);
    }
    return n===rule.next?rule:{...rule,next:n};
  });
  if (updated.every((p,i)=>p===rules[i])) return state;
  return {...state,settings:{...state.settings,reminderPlans:updated},reminders:[...state.reminders,...added]};
}

export function saveRepeating(before,after,command,makeId,now) {
  const {data:d,id}=command;
  const original=id && before.reminders.find(r=>r.id===id);
  const previous=original?.series && before.settings.reminderPlans?.find(p=>p.id===original.series);
  if (id && !previous) throw new RangeError('Choose an ongoing series to change future reminders.');
  const every=d.every;
  if (![1,7,14,28,'monthly'].includes(every)) throw new RangeError('Choose how often to repeat.');
  const item=id?after.reminders.find(r=>r.id===id):after.reminders.at(-1);
  const rules=(after.settings.reminderPlans||[]).filter(p=>p!==previous);
  if (rules.length>=100) throw new RangeError('Stop another ongoing reminder first.');
  const series=makeId();
  const plan={id:series,every,start:d.date,time:d.time,next:1,title:item.title,note:item.note,category:item.category,sms:item.sms};
  const rows=after.reminders.filter(r=>!previous || r.id===id || r.series!==previous.id || r.occurrence<original.occurrence)
    .map(r=>r===item?{...item,series,occurrence:d.date}:r);
  return extendReminders({...after,settings:{...after.settings,reminderPlans:[...rules,plan]},reminders:rows},makeId,now);
}
