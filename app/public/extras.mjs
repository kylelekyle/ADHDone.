import { addDays, calculateShift, suggestedBreak } from './pay.mjs';
import { listPresets, saveWeek, workDay } from './model.mjs';
import { automaticAlert } from './rota.mjs';

export function rotationPresets(settings) {
  return [
    ...listPresets(settings).filter(p=>p.kind==='work' && !p.hidden),
    {key:'off',name:'Day off',colour:'off'},
    {key:'blank',name:'Leave empty',colour:'off'}
  ];
}

// Advance the cycle even on occupied dates. The client and server both
// resolve preset keys against their own revision; never trust preview rows.
export function rotationPreview(state, data, now=Date.now()) {
  const {start,end,pattern}=data ?? {};
  if (addDays(start,0)<'2000-01-03' || addDays(end,0)>'2099-12-31' || start>end || end>addDays(start,365))
    throw new RangeError('Choose up to 366 days, ending on or after day one.');
  if (!Array.isArray(pattern) || pattern.length<1 || pattern.length>56)
    throw new RangeError('Add between 1 and 56 days to the pattern.');
  const {settings}=state;
  const presets=rotationPresets(settings);
  const sequence=pattern.map(key=>presets.find(p=>p.key===key));
  if (sequence.some(p=>!p)) throw new RangeError('Replace any removed presets in your pattern.');
  const taken=new Set([...settings.offDates,...state.shifts.map(s=>s.date)]);
  const before=addDays(start,-1), after=addDays(end,1);
  const occupied=state.shifts.filter(s=>s.date>=before && s.date<=after && workDay(s)).map(s=>calculateShift(s,settings));
  const rows=[], entries=[];
  let minutes=0, muted=0, shifts=0;
  for (let i=0,date=start;date<=end;i++,date=addDays(date,1)) {
    const preset=sequence[i%sequence.length];
    const status={date,name:preset.name};
    rows.push(status);
    if (taken.has(date)) {status.skip='Already planned';continue;}
    if (preset.key==='blank') {status.skip='Left empty';continue;}
    if (preset.key==='off') {entries.push({date,off:true});continue;}
    const {name:title,start:from,end:to,rateCents,ratePercent,premiumAfter}=preset;
    if (rateCents==null && !settings.rateCents) throw new RangeError('Set an hourly rate for '+title+' in Manage presets or Shift defaults first.');
    const shift={title,date,kind:'work',start:from,end:to,rateCents:rateCents??settings.rateCents,
      autoBreak:true,ratePercent,premiumAfter};
    try {
      shift.breakMinutes=suggestedBreak(shift,settings);
      const t=calculateShift(shift,settings);
      if (occupied.some(o=>o.endMs>t.startMs && o.startMs<t.endMs)) {
        status.skip='Overlaps a shift';
        continue;
      }
      const alert=automaticAlert(shift,{...preset,sms:!!preset.sms && state.push},settings,now);
      if (alert.alertMinutes===-1 || (preset.sms && !alert.sms)) muted++;
      entries.push({...shift,...alert});
      occupied.push(t);
      minutes+=t.paidMinutes;
      shifts++;
      status.time=from+' – '+to;
    } catch(e) {
      if (!(e instanceof RangeError)) throw e;
      throw new RangeError(date+' · '+e.message);
    }
  }
  return {rows,entries,minutes,shifts,muted};
}

export function changeExtras(state, command, makeId, now=Date.now()) {
  if (command.action!=='rotation') throw new RangeError('Choose a rota action.');
  const {entries}=rotationPreview(state,command.data,now);
  if (!entries.length) throw new RangeError('No free dates to fill in this range.');
  const weeks=new Map();
  for (const row of entries) {
    const first=addDays(row.date,-((new Date(row.date).getUTCDay()+6)%7));
    if (!weeks.has(first)) weeks.set(first,[]);
    weeks.get(first).push(row);
  }
  // Use the same week validation and alert logic, repricing leave only once
  // in the enclosing changeState after every week has been applied.
  for (const [start,rows] of weeks)
    state=saveWeek(state,{start,entries:rows},makeId,now);
  const extras={...state.settings.extras,pattern:[...command.data.pattern]};
  const {lastSnooze,...settings}=state.settings;
  return {...state,settings:{...settings,extras}};
}

// Contract excess and enhanced pay are separate measures. A zero-hours
// contract does not automatically turn every hour into overtime.
export function overtime(state, first, now=Date.now()) {
  const {settings}=state;
  const contract=settings.contractMinutes;
  const last=addDays(first,6);
  let total=0, worked=0, enhanced=0, premium=0;
  for (const row of state.shifts) {
    if (!workDay(row) || row.date<first || row.date>last) continue;
    const {endMs,paidMinutes,grossCents}=calculateShift(row,settings);
    total+=paidMinutes;
    if (endMs<=now) worked+=paidMinutes;
    if (row.ratePercent>100) {
      enhanced+=Math.max(0,paidMinutes-(row.premiumAfter??0));
      premium+=grossCents-Math.round(paidMinutes*row.rateCents/60);
    }
  }
  return {first,last,total,worked,enhanced,premium,
    plannedOver:contract>0?Math.max(0,total-contract):null,
    workedOver:contract>0?Math.max(0,worked-contract):null};
}
