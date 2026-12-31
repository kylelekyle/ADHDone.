import { addDays, calculateShift, dateInZone, wallTime, weightedMinutes } from './pay.mjs';

const PAID_WEEKS = 52;
const MAX_LOOKBACK = 104;
const WEEK = 7 * 86_400_000;

// Use UTC only to number calendar Sundays. Actual shifts use the planner clock.
function sunday(date) {
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return Date.parse(addDays(date, -weekday));
}

export function holidayPay({ dailyCents }, fallback) {
  return {
    leaveCents: dailyCents ?? fallback ?? 0,
    holidaySource: dailyCents != null ? 'average' : fallback != null ? 'fallback' : 'pending',
  };
}

// Build one index per planner snapshot. Estimates never feed back into the
// sample, even when several holidays are booked or a past shift is corrected.
export function holidayRates(shifts, settings, now = Date.now()) {
  const today = dateInZone(now, settings.zone);
  const history = new Map();
  for (const shift of shifts) {
    if ((shift.kind != null && shift.kind !== 'work') || !shift.rateCents || shift.date > today) continue;
    const { paidMinutes, endMs } = calculateShift(shift, settings);
    if (endMs > now) continue;
    const week = sunday(shift.date);
    if (!history.has(week)) history.set(week, []);
    history.get(week).push({
      date: shift.date, endMs, paidMinutes, weighted: weightedMinutes(shift, paidMinutes),
    });
  }

  return function estimate(date) {
    const startMs = wallTime(date, '00:00', settings.zone);
    const current = sunday(date < today ? date : today);
    const dates = new Set();
    let weeks = 0, paidMinutes = 0, weighted = 0;
    function includeWeek(week) {
      const before = dates.size;
      for (const entry of history.get(week) ?? []) {
        if (entry.endMs > startMs) continue;
        dates.add(entry.date);
        paidMinutes += entry.paidMinutes;
        weighted += entry.weighted;
      }
      return dates.size > before;
    }
    for (let i = 1; i <= MAX_LOOKBACK && weeks < PAID_WEEKS; i++) {
      if (includeWeek(current - i * WEEK)) weeks++;
    }
    // A new planner can offer a provisional day rate during its first week.
    // Don't treat a partial week as a week's pay.
    const partial = !weeks && includeWeek(current);
    const days = dates.size;
    // Round once per result, retaining fractions of a penny across shifts.
    return {
      dailyCents: days ? Math.round(weighted / (6000 * days)) : null,
      weeklyCents: weeks ? Math.round(weighted / (6000 * weeks)) : null,
      weeks, days, paidMinutes, grossCents: Math.round(weighted / 6000), partial,
    };
  };
}
