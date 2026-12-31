import { addDays, calculateShift, suggestedBreak, wallTime, dateInZone, timeInZone } from './pay.mjs';
import { changeBill, billsBetween } from './bills.mjs';
import { changeExpense } from './expense.mjs';
import { changeFinance, expenseCategories } from './budget.mjs';
import { changePlanner } from './planner.mjs';
import { changeLife } from './life.mjs';
import { changeExtras } from './extras.mjs';
import { changeFocus } from './focus.mjs';
import { repeatDate, saveRepeating, snoozeUntil } from './repeats.mjs';
import { holidayPay, holidayRates } from './holiday.mjs';
import { normaliseCode, niCategories, estimatePay, periodFor as taxPeriodFor, payPeriodForMonth } from './tax.mjs';

export const defaults = {
  name: '', zone: 'Etc/GMT', currency: 'GBP', cycle: 'monthly', anchor: '2026-01-05',
  taxCode: '1257L', ni: 'A', rateCents: 0, breakMinutes: 30, breakAfterMinutes: 300, configured: false,
  cycleDays: 21, monthStart: 1, cutoffDay: 25, payDay: 28, autoHoliday: true, holidayCents: null, sspCents: null,
  averageCents: null, qualifyingDays: 5, offDates: [],
  contractMinutes: null, commuteMinutes: 30, leaveStart: '2026-01-01', leaveDays: null,
};
export const cycles = {monthly: 'Monthly', payday: 'Custom monthly dates', weekly: 'Weekly', fortnightly: 'Fortnightly', fourweekly: 'Every four weeks', custom: 'Every N days'};
export const groups = ['Personal', 'Work', 'Bills', 'Health', 'Home'];
const entryTypes = ['shifts', 'reminders', 'expenses'];
export const collections = [...entryTypes, 'bills', 'billEvents'];
export function freshState() {
  return {settings: {...defaults, offDates: []}, shifts: [], reminders: [], expenses: [], bills: [], billEvents: [], push: false};
}
function check(ok, message) {
  if (!ok) throw new RangeError(message);
}
function str(value, max = 80, required = true) {
  check(typeof value === 'string' && value.trim().length <= max && !/[\x00-\x1F]/.test(value), 'Use a single line up to ' + max + ' characters.');
  check(!required || value.trim(), 'Enter a title.');
  return value.trim();
}
function day(value) {
  check(addDays(value, 0) >= '2000-01-01' && value <= '2099-12-31', 'Choose a date between 2000 and 2099.');
  return value;
}
function num(value, min, max, name) {
  check(Number.isInteger(value) && value >= min && value <= max, 'Check the ' + name + '.');
  return value;
}
function oneOf(value, allowed) {
  check(allowed.includes(value), 'Choose one of the available options.');
  return value;
}
export const periodFor = taxPeriodFor;
export function workDay(row) { return !row.kind || row.kind === 'work'; }

const workPresets = [
  {key:'early', name:'Early', start:'06:00', end:'14:00'},
  {key:'late', name:'Late', start:'14:00', end:'22:00'},
  {key:'night', name:'Night', start:'22:00', end:'06:00'},
];
const actionPresets = {holiday:'Holiday', ssp:'SSP', off:'Off', clear:'Clear'};
const customKey = /^custom-[a-zA-Z0-9_-]+$/;
const shiftAlarmOptions = [-1, 0, 15, 30, 60, 120, 'commute'];

function shiftPremium(source, previous) {
  const percent = num(source.ratePercent === undefined ? previous?.ratePercent ?? 100 : source.ratePercent,
    100, 400, 'pay multiplier');
  const after = num(source.premiumAfter === undefined ? previous?.premiumAfter ?? 0 : source.premiumAfter,
    0, 1500, 'paid minutes before overtime');
  return percent > 100 ? {ratePercent:percent, premiumAfter:after} : {};
}

function annualLeave(value) {
  if (value === null) return null;
  check(typeof value === 'number' && value >= 0 && value <= 366 &&
    Math.round(value*100)/100 === value, 'Enter the holiday allowance in days with up to two decimals.');
  return value;
}

// Older profiles store only times and rates under the three original work
// keys. Overlay those values so updating a planner needs no data migration.
export function listPresets({presets = {}}) {
  const work = workPresets.map(p => ({
    ...p, colour:p.key, rateCents:null, hidden:false, ...presets[p.key], kind:'work', builtin:true,
  }));
  for (const [key, saved] of Object.entries(presets)) {
    if (customKey.test(key)) work.push({...saved, key, kind:'work', builtin:false, hidden:false});
  }
  const actions = Object.entries(actionPresets).map(([key, name]) => ({
    key, name, hidden:false, ...presets[key], kind:key, colour:key, builtin:true,
  }));
  return [...work, ...actions];
}

function changePreset(settings, data, makeId) {
  const legacy = data?.action === undefined;
  const action = legacy ? 'edit' : oneOf(data.action, ['add','edit','remove','restore']);
  const list = listPresets(settings);
  const presets = {...settings.presets};
  const adding = action === 'add';
  if (legacy) oneOf(data?.key, ['early','late','night','holiday','ssp']);
  if (adding) check(data.key === undefined, 'New presets get a new identifier.');
  const key = adding ? 'custom-' + makeId() : data.key;
  const existing = list.find(p => p.key === key);
  if (adding) check(customKey.test(key) && !existing, 'Could not create a preset. Try again.');
  else check(existing, 'This preset no longer exists. Refresh the planner.');
  if (action === 'restore') {
    check(existing.hidden, 'Choose a removed preset to restore.');
    presets[key] = {...presets[key], hidden:false};
    return {...settings, presets};
  }
  check(!existing?.hidden, 'Restore this preset first.');
  if (action === 'remove') {
    // Built-in actions can be restored without resetting pay or shift defaults.
    if (existing.builtin) presets[key] = {...presets[key], hidden:true};
    else delete presets[key];
    return {...settings, presets};
  }

  const next = {...settings, presets};
  const saved = {...presets[key]};
  if (!legacy) {
    const name = str(data.name, 32, false);
    check(name, 'Enter a preset name.');
    const normalise = s => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
    const duplicate = list.find(p => p.key !== key && normalise(p.name) === normalise(name));
    check(!duplicate, duplicate?.hidden ? 'Restore the removed preset with this name or choose a different name.' :
      'A preset already has this name. Choose another.');
    saved.name = name;
  }
  if (adding || existing.kind === 'work') {
    const {start = legacy ? undefined : existing?.start, end = legacy ? undefined : existing?.end,
      rateCents = legacy ? undefined : existing?.rateCents ?? null} = data;
    if (!legacy) saved.colour = oneOf(data.colour === undefined ? existing?.colour ?? 'early' : data.colour,
      ['early','late','night','holiday','ssp']);
    if (rateCents !== null) num(rateCents,0,10000000,'hourly rate');
    if (data.alertMinutes !== undefined) saved.alertMinutes = oneOf(data.alertMinutes, shiftAlarmOptions);
    if (data.sms !== undefined) saved.sms = oneOf(data.sms,[true,false]) && (saved.alertMinutes ?? -1) !== -1;
    const premium = shiftPremium(data, saved);
    delete saved.ratePercent;
    delete saved.premiumAfter;
    calculateShift({date:'2026-01-05',start,end,rateCents:0,breakMinutes:0},settings);
    Object.assign(saved, {start,end,rateCents,...premium});
  } else if (key === 'holiday' || key === 'ssp') {
    if (key === 'holiday') {
      if (data.autoHoliday !== undefined) next.autoHoliday = oneOf(data.autoHoliday,[true,false]);
      else if (legacy) next.autoHoliday = false;
    }
    const optional = !legacy || (key === 'holiday' && next.autoHoliday);
    if (data.leaveCents !== undefined || !optional) {
      next[key+'Cents'] = optional && data.leaveCents === null ? null :
        num(data.leaveCents,0,10000000,'gross pay for this day');
    }
  }
  if (!legacy || existing.kind === 'work') presets[key] = saved;
  return next;
}

// Only replace rows that changed. The server uses object identity to avoid
// rewriting the rest of the rota, and a week edit needs just one history scan.
export function repriceHolidays(state, now = Date.now()) {
  let rates, shifts;
  for (const [index, row] of state.shifts.entries()) {
    if (row.kind !== 'holiday' || !(row.autoHoliday === 1 || row.autoHoliday === true)) continue;
    rates ??= holidayRates(state.shifts, state.settings, now);
    const {leaveCents, holidaySource} = holidayPay(rates(row.date), state.settings.holidayCents);
    if (row.leaveCents === leaveCents && row.holidaySource === holidaySource) continue;
    shifts ??= state.shifts.slice();
    shifts[index] = {...row, leaveCents, holidaySource};
  }
  return shifts ? {...state, shifts} : state;
}

// Day rate for one eligible 2026/27 qualifying day, before any weekly rounding.
export function dailySSP(averageCents, qualifyingDays) {
  num(averageCents,0,10000000,'average weekly earnings');
  num(qualifyingDays,1,7,'qualifying days');
  return Math.ceil(Math.min(averageCents * 4, 12325 * 5) / (5 * qualifyingDays));
}

export function finances(state, date, offset=0) {
  return periodTotals(state,periodFor(date,state.settings,offset));
}

// Bills belong to their due date, even if ticked early. Paying moves the
// amount from reserved to spent, without creating a second expense.
export function spendingBetween(state, first, last, {billFirst=first, billLast=last, now=Date.now()}={}) {
  const expenses = state.expenses.filter(e => e.date >= first && e.date <= last);
  const bills = billsBetween(state, billFirst, billLast, now);
  const purchases = expenses.reduce((total, e) => total + e.amount, 0);
  let billsPaid = 0, billsDue = 0;
  for (const bill of bills) {
    if (bill.status === 'paid') billsPaid += bill.amount;
    if (bill.status === 'due') billsDue += bill.amount;
  }
  const spent = purchases + billsPaid;
  return {expenses, bills, purchases, billsPaid, billsDue, spent, committed: spent + billsDue};
}

// Only the explicit "Last day" payday funds the following month. A fixed
// 28th that happens to fall on February's last day keeps its usual behaviour.
export function fundsNextMonth(settings) {
  return settings.cycle === 'payday' && settings.payDay === 31;
}

// Work dates still determine wages, and one-off expenses stay in the range
// where they were recorded. Only the recurring bill window moves forward.
export function payBudget(state, pay, {byPeriod=false, now=Date.now()}={}) {
  const calendar = {cycle:'monthly', monthStart:1};
  const payday = pay.payDate ?? pay.first;
  const range = byPeriod ? pay : periodFor(payday, calendar);
  const window = fundsNextMonth(state.settings) ? periodFor(payday, calendar, 1) : range;
  const billFirst = window.first, billLast = window.last;
  const spending = spendingBetween(state, range.first, range.last, {billFirst, billLast, now});
  return {...spending, billFirst, billLast, leftCents: pay.netCents - spending.committed};
}

function periodTotals(state, period) {
  const {settings} = state;
  const {first, last} = period;
  const inside = row => row.date >= first && row.date <= last;
  const shifts = state.shifts.filter(inside);
  const spending = spendingBetween(state, first, last);
  let gross = 0, minutes = 0, breaks = 0, holiday = 0, ssp = 0, worked = 0;
  for (const s of shifts) {
    const hours = calculateShift(s, settings);
    gross += hours.grossCents;
    minutes += hours.paidMinutes;
    if(s.kind === 'holiday') holiday += hours.grossCents;
    else if(s.kind === 'ssp') ssp += hours.grossCents;
    else {worked++; breaks += s.breakMinutes;}
  }
  return {...period, shifts, ...spending, minutes, breaks, holiday, ssp, worked, ...estimatePay(gross, settings)};
}

// Split net pay by the share of each actual pay period earned in this month.
// Cumulative rounding makes adjacent months reconcile to the whole period.
export function monthPay(state, date, offset=0) {
  // A named payday puts the whole payslip in the month the money arrives.
  if (state.settings.cycle==='payday') {
    const period=payPeriodForMonth(date,state.settings,offset);
    const {grossCents,netCents,taxCents,niCents,shifts,worked,minutes}=periodTotals(state,period);
    return {...period,grossCents,netCents,taxCents,niCents,count:shifts.length,worked,paidMinutes:minutes};
  }
  const {first,last}=periodFor(date,{cycle:'monthly',monthStart:1},offset);
  const buckets = new Map();
  let grossCents=0, netCents=0, taxCents=0, count=0, worked=0, paidMinutes=0;
  for (const shift of state.shifts) {
    const period=periodFor(shift.date,state.settings);
    if(period.last<first||period.first>last) continue;
    const t=calculateShift(shift,state.settings);
    const bucket=buckets.get(period.first)||{gross:0,earlier:0,here:0};
    bucket.gross+=t.grossCents;
    if(shift.date<first) bucket.earlier+=t.grossCents;
    else if(shift.date<=last){
      bucket.here+=t.grossCents;
      grossCents+=t.grossCents;
      count++;
      if(workDay(shift)) worked++;
      paidMinutes+=t.paidMinutes;
    }
    buckets.set(period.first,bucket);
  }
  for(const {gross,earlier,here} of buckets.values()){
    if(!gross||!here)continue;
    const {netCents:net,taxCents:tax}=estimatePay(gross,state.settings);
    const before=Math.round(net*(earlier/gross));
    const through=Math.round(net*((earlier+here)/gross));
    netCents+=through-before;
    // Split the deductions left after rounding net. Rounding all three
    // independently could leave a negative penny of NI in a small month.
    if(tax){
      const taxShare=deducted=>Math.round(tax*(deducted/(gross-net)));
      taxCents+=taxShare(earlier+here-through)-taxShare(earlier-before);
    }
  }
  const niCents=grossCents-netCents-taxCents;
  return {first,last,grossCents,netCents,taxCents,niCents,count,worked,paidMinutes};
}

function shiftReminders(state, items, starts, data, makeId, now) {
  const old = state.reminders.find(r => r.shiftId === items[0].id);
  const mode = data.alertMinutes === undefined
    ? old?.commute ? 'commute' : old?.leadMinutes ?? -1
    : oneOf(data.alertMinutes, shiftAlarmOptions);
  const commute = mode === 'commute';
  const unchangedStart = old?.commute && old.dueMs + old.leadMinutes * 60_000 === starts.get(items[0].id);
  const keepPrevious = unchangedStart && (old.dueMs <= now || old.done || ['sent','sending'].includes(old.smsStatus));
  const leadMinutes = commute
    ? keepPrevious ? old.leadMinutes : state.settings.commuteMinutes ?? defaults.commuteMinutes
    : mode;
  if (leadMinutes === -1) {
    return old ? state.reminders.filter(r => r !== old) : state.reminders;
  }
  // An edit always has one item. A new series gets one independent reminder
  // per shift, so changing a single reminder never changes the rota.
  const sms = data.sms === undefined ? old?.sms ?? 0 : data.sms === true ? 1 : 0;
  const alerts = items.map(shift => {
    const dueMs = starts.get(shift.id) - leadMinutes * 60_000;
    const unchanged = old?.dueMs === dueMs && old.sms === sms;
    if (!unchanged) {
      check(dueMs > now, 'Choose a future shift reminder or turn the reminder off.');
      check(!sms || state.push, 'Connect your phone first, or turn off the phone alert.');
    }
    const suffix = (commute ? ' · starts ' : ' at ') + shift.start;
    const title = ((commute ? 'Leave for ' : '') + shift.title).slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix;
    return {
      ...(commute ? {commute:1} : {}),
      id:old?.id ?? makeId(), title, note:old?.note ?? '', series:'', category:'Work', shiftId:shift.id, leadMinutes,
      dueMs, done:old?.dueMs === dueMs ? old.done : 0, sms,
      smsStatus:unchanged ? old.smsStatus : sms ? 'pending' : 'off',
    };
  });
  return old ? state.reminders.map(r => r === old ? alerts[0] : r) : [...state.reminders, ...alerts];
}

// The server and the disposable demo use the same validation and record operations.
// Only the server can grant push capability or choose a persistent record ID.
export function saveWeek(state, data, makeId, now) {
  const first = day(data?.start);
  const entries = data.entries;
  check(new Date(first).getUTCDay()===1,'Choose a week starting on Monday.');
  check(Array.isArray(entries)&&entries.length>0&&entries.length<=7,'Change at least one day, up to seven days.');
  const dates=new Set(), originals=new Map();
  // An explicit day off is separate from an empty date and has no payroll row.
  const offDates=new Set(state.settings.offDates);
  for(const row of entries) {
    const date=day(row?.date);
    check(row.remove===undefined||typeof row.remove==='boolean','Confirm which entries to remove.');
    check(date>=first&&date<=addDays(first,6)&&!dates.has(date),'Choose one entry per day in this week.');
    dates.add(date);
    if(row.id) {
      const existing=state.shifts.find(s=>s.id===row.id && s.date===date);
      check(existing,'A shift has changed. Reopen this week.');
      originals.set(existing.id,existing);
    } else check(!row.remove,'Select an existing shift to remove.');
    if(row.off!==undefined) {
      check(typeof row.off==='boolean' && row.kind===undefined,'Choose a day off or clear the day.');
      check(!state.shifts.some(s=>s.date===date && s.id!==row.id),
        'Edit the saved shifts for '+date+' separately in the shift log.');
      if(row.off) offDates.add(date);
      else offDates.delete(date);
    }
  }
  // Take changed entries out of the overlap check until their replacements
  // are ready. This also handles adjacent overnight shifts changing together.
  let next={...state, settings:{...state.settings, offDates:[...offDates].sort()},
    shifts:state.shifts.filter(s=>!originals.has(s.id))};
  for (const row of entries) {
    const original=originals.get(row.id);
    if(row.remove || row.off!==undefined) {
      if(original) next={...next,reminders:next.reminders.filter(r=>r.shiftId!==row.id)};
      continue;
    }
    if(original) next={...next,shifts:[...next.shifts,original]};
    try {
      next=applyChange(next,{type:'save',collection:'shifts',
        id:row.id||undefined,data:{...row,copies:1}},makeId,now);
    } catch (error) {
      if(error instanceof RangeError)throw new RangeError(row.date+' · '+error.message);
      throw error;
    }
  }
  return next;
}

export function changeState(state, command, makeId, now = Date.now()) {
  if (state.settings.expenseUndo && !(command.type==='expense' && command.action==='undo')) {
    const {expenseUndo,...settings}=state.settings;
    state={...state,settings};
  }
  const repeat=command.type==='save' && command.collection==='reminders' && command.data?.forever===true;
  let next = applyChange(state, repeat?{...command,data:{...command.data,copies:1}}:command, makeId, now);
  if (repeat) next=saveRepeating(state,next,command,makeId,now);
  return repriceHolidays(next, now);
}

function applyChange(state, command, makeId, now) {
  const {type, collection, id} = command;
  const d = type==='settings' && command.section ? {...state.settings,...command.data} : command.data;
  if (type==='planner') return changePlanner(state,command,makeId);
  if (type==='life') return changeLife(state,command,makeId,now);
  if (type==='extras') return changeExtras(state,command,makeId,now);
  if (type==='focus') return changeFocus(state,command,makeId,now);
  if (type==='expense') return changeExpense(state,command,makeId,now);
  if (type==='finance') return changeFinance(state,command,makeId,now);
  // The server stores a single undo in the profile. An intervening planner
  // edit can remove a linked shift or change its alarm, so discard it first.
  const undo = state.settings.lastSnooze;
  if (undo && (collection === 'reminders' || collection === 'shifts' || type === 'week' || type === 'settings')) {
    state = {...state, settings:{...state.settings}};
    delete state.settings.lastSnooze;
  }
  const {settings} = state;
  if (type === 'week') return saveWeek(state,d,makeId,now);
  if (type === 'payDates') {
    const cutoffDay=num(d?.cutoffDay,1,31,'last day of the pay period');
    const payDay=num(d?.payDay,1,31,'payday');
    return {...state,settings:{...settings,cycle:'payday',cutoffDay,payDay}};
  }
  if (type === 'preset') return {...state, settings:changePreset(settings,d,makeId)};
  if (type === 'settings') {
    const optMoney=(key,label)=>d[key]===undefined ? settings[key] : d[key]===null ? null : num(d[key],0,10000000,label);
    const next = {
      name:str(d.name, 30, false), zone:oneOf(d.zone,['Etc/GMT','Europe/London']),
      currency:'GBP', taxCode:normaliseCode(d.taxCode),
      cycle:oneOf(d.cycle,Object.keys(cycles)), anchor:day(d.anchor),
      ni:oneOf(d.ni,niCategories.map(entry => entry[0])),
      rateCents:num(d.rateCents,0,10000000,'hourly rate'),
      breakMinutes:num(d.breakMinutes,0,1439,'unpaid break'),
      configured:settings.configured || !command.section || ['shifts','pay'].includes(command.section),
      breakAfterMinutes:num(d.breakAfterMinutes??settings.breakAfterMinutes,0,1440,'break threshold'),
      cycleDays:num(d.cycleDays??settings.cycleDays,1,366,'length of the pay cycle'),
      monthStart:num(d.monthStart??settings.monthStart,1,31,'monthly start day'),
      cutoffDay:num(d.cutoffDay??settings.cutoffDay??defaults.cutoffDay,1,31,'last day of the pay period'),
      payDay:num(d.payDay??settings.payDay??defaults.payDay,1,31,'payday'),
      autoHoliday:d.autoHoliday===undefined ? settings.autoHoliday : oneOf(d.autoHoliday,[true,false]),
      holidayCents:optMoney('holidayCents','holiday pay'), sspCents:optMoney('sspCents','SSP'),
      averageCents:optMoney('averageCents','average weekly earnings'),
      qualifyingDays:num(d.qualifyingDays??settings.qualifyingDays,1,7,'qualifying days'),
      contractMinutes:d.contractMinutes === null ? null :
        d.contractMinutes === undefined ? settings.contractMinutes : num(d.contractMinutes,0,10080,'weekly hours'),
      commuteMinutes:num(d.commuteMinutes ?? settings.commuteMinutes ?? defaults.commuteMinutes,0,1440,'commute time'),
      leaveStart:day(d.leaveStart ?? settings.leaveStart ?? defaults.leaveStart),
      leaveDays:d.leaveDays === undefined ? settings.leaveDays : annualLeave(d.leaveDays),
      offDates:settings.offDates??[],
      ...(settings.presets ? {presets:settings.presets} : {}),
      ...(settings.finance ? {finance:settings.finance} : {}),
      ...(settings.planner ? {planner:settings.planner} : {}),
      ...(settings.life ? {life:settings.life} : {}),
      ...(settings.extras ? {extras:settings.extras} : {}),
      ...(settings.focus ? {focus:settings.focus} : {}),
      ...(settings.reminderPlans ? {reminderPlans:settings.reminderPlans} : {}),
    };
    if (next.zone !== settings.zone) {
      for(const t of next.focus?.tasks||[]) if(t.date&&t.time) wallTime(t.date,t.time,next.zone);
    }
    if (next.zone !== settings.zone || next.commuteMinutes !== settings.commuteMinutes) {
      const starts = new Map(state.shifts.map(s => [s.id, calculateShift(s, next).startMs]));
      // Only linked alarms follow the rota. Never resend an already delivered alert.
      const reminders = state.reminders.map(r => {
        if (!starts.has(r.shiftId)) return r;
        const leadMinutes = r.commute && r.dueMs > now && !r.done && !['sent','sending'].includes(r.smsStatus)
          ? next.commuteMinutes : r.leadMinutes;
        const dueMs = starts.get(r.shiftId) - leadMinutes * 60_000;
        if (dueMs === r.dueMs) return r;
        // The worker can only acknowledge a delivery at its original dueMs.
        // An in-flight request may have arrived, so don't queue it again.
        let smsStatus = r.smsStatus;
        if (smsStatus === 'sending') smsStatus = 'failed';
        if (smsStatus === 'pending' && (r.dueMs <= now || dueMs <= now)) smsStatus = 'missed';
        return {...r, dueMs, smsStatus, leadMinutes};
      });
      return {...state, settings:next, reminders};
    }
    return {...state, settings:next};
  }
  if (type === 'bill') return changeBill(state, command, makeId, now);
  oneOf(collection, entryTypes);
  const rows = state[collection];
  const existing = id ? rows.find(x => x.id === id) : null;
  if (id || type !== 'save') check(existing, 'This entry no longer exists. Refresh the planner.');
  const replace = item => ({...state,[collection]:rows.map(x => x.id === item.id ? item : x)});
  if (type === 'delete') {
    const kept = rows.filter(row => row.id !== id &&
      !(command.future === true && existing.series && row.series === existing.series &&
        (collection==='reminders' ? (existing.occurrence && row.occurrence ? row.occurrence>=existing.occurrence : row.dueMs >= existing.dueMs) : row.date >= existing.date)));
    if (collection==='reminders' && command.future===true && existing.series && settings.reminderPlans?.some(p=>p.id===existing.series)) {
      return {...state,reminders:kept,settings:{...settings,reminderPlans:settings.reminderPlans.filter(p=>p.id!==existing.series)}};
    }
    if (collection !== 'shifts') return {...state, [collection]:kept};
    const remaining = new Set(kept.map(s => s.id));
    return {...state, shifts:kept, reminders:state.reminders.filter(r => !r.shiftId || remaining.has(r.shiftId))};
  }
  if (type === 'toggle' && collection === 'reminders') {
    return replace({...existing,done:existing.done ? 0 : 1});
  }
  if (type === 'snooze' && collection === 'reminders') {
    const dueMs = snoozeUntil(state,existing,command.choice,now);
    const {shiftId, leadMinutes, done, smsStatus} = existing;
    const lastSnooze = {id, shiftId, leadMinutes, done, smsStatus, dueMs:existing.dueMs, until:dueMs};
    const next = replace({...existing, done:0, dueMs, shiftId:null, leadMinutes:null, smsStatus:existing.sms ? 'pending' : 'off'});
    return {...next, settings:{...settings,lastSnooze}};
  }
  if (type === 'unsnooze' && collection === 'reminders') {
    check(undo?.id === id && undo.until === existing.dueMs && now < undo.until &&
      !existing.done && existing.smsStatus === (existing.sms ? 'pending' : 'off'),
      'This snooze has expired or the reminder has changed.');
    const {shiftId, leadMinutes, done, dueMs, smsStatus} = undo;
    // A send in progress at the original time may already have reached
    // the phone. Never schedule another attempt for that delivery.
    return replace({...existing, shiftId, leadMinutes, done, dueMs, smsStatus:smsStatus === 'sending' ? 'failed' : smsStatus});
  }
  check(type === 'save', 'Unknown action.');
  const title = str(d.title);
  const copies = existing ? 1 : num(d.copies ?? 1,1,52,'number of entries');
  const every = copies > 1 ? oneOf(d.every, collection==='reminders'?[1,7,14,28,'monthly']:[1,7,14,28]) : 1;
  const series = existing ? existing.series : copies > 1 ? makeId() : '';
  const items = Array.from({length:copies}, (_, i) => {
    const date = day(repeatDate(day(d.date), every, i));
    const base = {id:existing?.id ?? makeId(), title, series};
    if (collection === 'shifts') {
      const kind=oneOf(d.kind??'work',['work','holiday','ssp']);
      if (kind!=='work') {
        // Older clients supply an explicit amount for every manual holiday.
        // Ignore even a supplied amount in automatic mode until the full batch is ready.
        const autoHoliday=kind==='holiday' && (d.autoHoliday===undefined
          ? !Object.hasOwn(d,'leaveCents') && settings.autoHoliday
          : oneOf(d.autoHoliday,[true,false,1,0]));
        const leaveCents=autoHoliday ? 0 : num(d.leaveCents,0,10000000,'gross pay for this day');
        return {...base,kind,date,leaveCents,autoHoliday:autoHoliday ? 1 : 0,
          start:null,end:null,rateCents:0,breakMinutes:0,autoBreak:0};
      }
      const shift = {...base, kind, date, start:d.start, end:d.end,leaveCents:null,autoHoliday:0,
        ...shiftPremium(d,existing),
        rateCents:num(d.rateCents,0,10000000,'hourly rate'), breakMinutes:d.breakMinutes,autoBreak:(d.autoBreak===true||d.autoBreak===1)?1:0};
      if (shift.autoBreak) shift.breakMinutes=suggestedBreak(shift,settings);
      return shift;
    }
    if (collection === 'expenses') {
      return {...base, date, amount:num(d.amount,1,100000000,'amount in pounds'),
        category:oneOf(d.category??existing?.category??'Other',expenseCategories)};
    }
    const dueMs = wallTime(date, d.time, settings.zone);
    const sms = d.sms === true ? 1 : 0;
    const unchanged = existing && existing.dueMs === dueMs && existing.sms === sms;
    if (sms && !unchanged) {
      check(state.push, 'Connect your phone first, or turn off the phone alert.');
      check(dueMs > now, 'Choose a future time for a phone alert.');
    }
    const note = d.note === undefined ? existing?.note ?? '' : str(d.note, 240, false);
    return {...base, ...(existing?.occurrence?{occurrence:existing.occurrence}:{}), note, dueMs, shiftId:null, leadMinutes:null, category:oneOf(d.category,groups), done:existing?.dueMs === dueMs ? existing.done : 0, sms,
      smsStatus:unchanged ? existing.smsStatus : sms ? 'pending' : 'off'};
  });
  const next = existing ? replace(items[0]) : {...state, [collection]:[...rows,...items]};
  if (collection === 'shifts') {
    const starts = new Map();
    const dates = new Set(items.flatMap(x => [addDays(x.date,-1),x.date,addDays(x.date,1)]));
    const times = rows.filter(x => x.id !== id && dates.has(x.date)).map(x => ({...calculateShift(x,settings),date:x.date,work:workDay(x)}));
    for(const shift of items) {
      const t = {...calculateShift(shift,settings),date:shift.date,work:workDay(shift)};
      check(!times.some(x => x.work&&t.work ? x.startMs < t.endMs && x.endMs > t.startMs : x.date===t.date), 'That overlaps another shift on or near ' + shift.date + '.');
      times.push(t);
      starts.set(shift.id, t.startMs);
    }
    next.reminders = shiftReminders(state, items, starts, workDay(items[0])?d:{alertMinutes:-1}, makeId, now);
    if(settings.offDates?.length) {
      const booked=new Set(items.map(item=>item.date));
      next.settings={...settings,offDates:settings.offDates.filter(date=>!booked.has(date))};
    }
  }
  return next;
}
export function reminderClock(item, settings) {
  return {date:dateInZone(item.dueMs, settings.zone), time:timeInZone(item.dueMs, settings.zone)};
}
