import { addDays, calculateShift, dateInZone, suggestedBreak, wallTime } from './pay.mjs';

// A leave year recurs by calendar date. A 29 February anchor rolls back to
// 28 February only in years without a leap day.
export function leaveYear(date, anchor) {
  const suffix = anchor.slice(4);
  const boundary = year => {
    if (suffix === '-02-29') return addDays(year + '-03-01', -1);
    return year + suffix;
  };
  let year = Number(date.slice(0, 4));
  if (date < boundary(year)) year--;
  return {first:boundary(year), last:addDays(boundary(year + 1), -1)};
}

export function rotaProgress(state, first, changes = {}, now = Date.now()) {
  const {settings, shifts} = state;
  const today = dateInZone(now, settings.zone);
  const last = addDays(first, 6);
  const year = leaveYear(today >= first && today <= last ? today : first, settings.leaveStart || '2026-01-01');
  let worked = 0, planned = 0, taken = 0, booked = 0;
  const rows = [...shifts.filter(s => !changes[s.date]), ...Object.values(changes)];
  for (const row of rows) {
    if (row.off !== undefined) continue;
    if (row.kind === 'holiday' && row.date >= year.first && row.date <= year.last) {
      if (row.date <= today) taken++;
      else booked++;
    }
    if ((row.kind && row.kind !== 'work') || row.date < first || row.date > last) continue;
    const {paidMinutes,endMs} = calculateShift(row, settings);
    planned += paidMinutes;
    if (endMs <= now) worked += paidMinutes;
  }
  const remaining = settings.leaveDays == null ? null : Math.round((settings.leaveDays - taken - booked) * 100) / 100;
  return {worked, planned, year, taken, booked, remaining};
}

export function automaticAlert(shift, source, settings, now = Date.now()) {
  const {alertMinutes, sms} = source;
  if (alertMinutes == null || alertMinutes === -1) return {};
  const lead = alertMinutes === 'commute' ? settings.commuteMinutes ?? 30 : alertMinutes;
  const due = wallTime(shift.date, shift.start, settings.zone) - lead * 60_000;
  // A copied week or a preset can include past days. Do not backfill alarms.
  if (due <= now) return {alertMinutes:-1, sms:false};
  return {alertMinutes, sms:!!sms};
}

// Rebuild from saved entries, dropping any additions that exist only in the
// draft. Never collapse a split shift into a single removal.
export function clearedWeekDraft(state, first, draft = {}) {
  const entries = {}, skipped = [];
  const off = new Set(state.settings.offDates);
  let count = 0;
  for (let i=0; i<7; i++) {
    const date=addDays(first,i);
    const rows=state.shifts.filter(row=>row.date===date);
    if (rows.length>1) {
      skipped.push(date);
      continue;
    }
    if (draft[date] ? draft[date].off !== false : rows.length || off.has(date)) count++;
    if (rows.length || off.has(date)) entries[date]={date,id:rows[0]?.id,off:false};
  }
  return {entries,skipped,count};
}

// Copy only into unoccupied days. The week editor has one slot per day, so
// flag split shifts rather than silently picking one or collapsing their pay.
export function previousWeekDraft(state, first, changes = {}, now = Date.now()) {
  const {settings, shifts, reminders} = state;
  const offDays = new Set(settings.offDates);
  const prior = addDays(first,-7), through = addDays(first,7);
  const nearby = shifts.filter(s => s.date >= prior && s.date <= through);
  const current = [...nearby.filter(s => !changes[s.date]), ...Object.values(changes)];
  const result = {}, skipped = [], muted = [];
  for (let i=0; i<7; i++) {
    const date = addDays(first,i), from = addDays(date,-7);
    const saved = nearby.filter(s => s.date === from);
    if (!saved.length && !offDays.has(from)) continue;
    if (changes[date] || offDays.has(date) || nearby.some(s => s.date === date) || saved.length > 1) {
      skipped.push(date);
      continue;
    }
    if (!saved.length) {
      result[date] = {date, off:true};
      continue;
    }
    const {id, series, holidaySource, ...row} = saved[0];
    row.date = date;
    if (!row.kind || row.kind === 'work') {
      row.kind = 'work';
      if (row.autoBreak) row.breakMinutes = suggestedBreak(row, settings);
      const t = calculateShift(row, settings);
      const overlaps = [...current, ...Object.values(result)]
        .some(s => {
          if (s.off !== undefined || s.kind && s.kind !== 'work' ||
              s.date < addDays(date,-1) || s.date > addDays(date,1)) return false;
          const other = calculateShift(s, settings);
          return other.startMs < t.endMs && other.endMs > t.startMs;
        });
      if (overlaps) {
        skipped.push(date);
        continue;
      }
      const linked = reminders.find(r => r.shiftId === id);
      if (linked) {
        const alert = automaticAlert(row, {
          alertMinutes:linked.commute ? 'commute' : linked.leadMinutes, sms:!!linked.sms && state.push,
        }, settings, now);
        if (alert.alertMinutes === -1 || (linked.sms && !alert.sms)) muted.push(date);
        Object.assign(row,alert);
      }
    }
    result[date] = row;
  }
  return {entries:result, skipped, muted};
}
