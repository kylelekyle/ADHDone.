// Shared by the browser preview and the server. Dates are local calendar
// dates, never timestamps in the browser or container's own time zone.
const DAY = 86_400_000;
const MINUTE = 60_000;
const FIRST_DAY = Date.parse('0001-01-01T00:00:00Z');
const LAST_DAY = Date.parse('9999-12-31T00:00:00Z');
const formatters = new Map();

function formatterFor(zone) {
  if (formatters.has(zone)) return formatters.get(zone);
  if (typeof zone !== 'string' || !zone || zone.length > 128 || /^[+-]/.test(zone)) {
    throw new RangeError('Choose a valid time zone.');
  }
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  } catch {
    throw new RangeError('Choose a valid time zone.');
  }
  if (formatters.size >= 16) formatters.delete(formatters.keys().next().value);
  formatters.set(zone, formatter);
  return formatter;
}

function localParts(epochMs, formatter) {
  if (!Number.isSafeInteger(epochMs) || Math.abs(epochMs) > 8.64e15) {
    throw new RangeError('Enter a valid timestamp in milliseconds.');
  }
  const p = {};
  for (const { type, value } of formatter.formatToParts(epochMs)) p[type] = value;
  return {
    date: `${p.year.padStart(4, '0')}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    second: p.second,
  };
}

export function dateInZone(epochMs, zone) {
  return localParts(epochMs, formatterFor(zone)).date;
}

export function timeInZone(epochMs, zone) {
  return localParts(epochMs, formatterFor(zone)).time;
}

function midnight(date) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !date.startsWith('0000')) {
    const ms = Date.parse(date + 'T00:00:00Z');
    if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date) return ms;
  }
  throw new RangeError('Enter a real calendar date in YYYY-MM-DD format.');
}

export function addDays(date, n) {
  const result = Number.isSafeInteger(n) ? midnight(date) + n * DAY : NaN;
  if (!(result >= FIRST_DAY && result <= LAST_DAY)) {
    throw new RangeError('Choose a whole number of days within years 0001–9999.');
  }
  return new Date(result).toISOString().slice(0, 10);
}

function clockMinutes(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new RangeError('Enter a time in HH:mm format.');
  }
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

export function wallTime(date, time, zone) {
  const nominal = midnight(date) + clockMinutes(time) * MINUTE;
  const formatter = formatterFor(zone);
  // Sample the offsets on either side of a possible transition. Validate
  // each candidate by converting it back, keeping the first occurrence
  // when the clock repeats. A skipped local time has no valid candidate.
  for (const probe of [nominal - DAY, nominal + DAY]) {
    const p = localParts(probe, formatter);
    const offset = Date.parse(`${p.date}T${p.time}:${p.second}Z`) - probe;
    if (!Number.isFinite(offset)) continue;
    const candidate = nominal - offset;
    const check = localParts(candidate, formatter);
    if (check.date === date && check.time === time && check.second === '00') return candidate;
  }
  throw new RangeError(`${time} on ${date} is skipped by a clock change. Choose a different time.`);
}

function isLeave(kind) {
  if (kind == null || kind === 'work') return false;
  if (kind === 'holiday' || kind === 'ssp') return true;
  throw new RangeError('Choose work, holiday or SSP.');
}

function workInterval({ date, start, end } = {}, zone) {
  const startMs = wallTime(date, start, zone);
  if (start === end) throw new RangeError('Choose different start and end times.');
  const overnight = clockMinutes(end) < clockMinutes(start);
  const endMs = wallTime(overnight ? addDays(date, 1) : date, end, zone);
  const minutes = (endMs - startMs) / MINUTE;
  if (!Number.isInteger(minutes) || minutes <= 0) {
    throw new RangeError('Check the start and end times for this shift.');
  }
  return { startMs, endMs, minutes, overnight };
}

// Only the caller applies this suggestion. An explicit break stays fixed
// even when default settings change after a shift has been recorded.
export function suggestedBreak(shift, settings) {
  if (isLeave(shift?.kind)) return 0;
  const { minutes } = workInterval(shift ?? {}, settings?.zone);
  const after = settings.breakAfterMinutes ?? 300;
  const length = settings.breakMinutes ?? 0;
  if (![after, length].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new RangeError('Enter the break and its threshold in whole minutes.');
  }
  return minutes >= after ? length : 0;
}

// Keep the base rate in pence and the premium in hundredths of a rate.
// This also lets holiday averages include premium pay before penny rounding.
export function weightedMinutes(shift, paidMinutes) {
  const percent = shift.ratePercent ?? 100;
  const after = shift.premiumAfter ?? 0;
  if (!Number.isInteger(percent) || percent < 100 || percent > 400 ||
      !Number.isInteger(after) || after < 0 || after > 1500) {
    throw new RangeError('Use a pay multiplier from 1 to 4 and a threshold from 0 to 25 hours.');
  }
  return shift.rateCents * (paidMinutes * 100 + Math.max(0, paidMinutes - after) * (percent - 100));
}

export function calculateShift(shift, settings) {
  const { date, kind, leaveCents, breakMinutes, rateCents } = shift ?? {};
  const zone = settings?.zone;
  if (isLeave(kind)) {
    // The manual input cap is lower than a full day at the highest valid hourly rate.
    const derived = kind === 'holiday' && (shift.autoHoliday === 1 || shift.autoHoliday === true);
    if (!Number.isSafeInteger(leaveCents) || leaveCents < 0 || leaveCents > (derived ? 5_000_000_000 : 10_000_000)) {
      throw new RangeError('Enter gross leave pay from £0 to £100,000 with up to two decimals.');
    }
    // A local calendar day can span 23 or 25 hours. Its pay is independent
    // of the interval used for overlap detection.
    const startMs = wallTime(date, '00:00', zone);
    const endMs = wallTime(addDays(date, 1), '00:00', zone);
    return { startMs, endMs, minutes: 0, paidMinutes: 0, grossCents: leaveCents, overnight: false };
  }
  const { startMs, endMs, minutes, overnight } = workInterval(shift ?? {}, zone);
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes >= minutes) {
    throw new RangeError('Enter unpaid break minutes from 0 to ' + (minutes - 1) + '.');
  }
  if (!Number.isInteger(rateCents) || rateCents < 0 || rateCents > 100_000_000) {
    throw new RangeError('Enter an hourly rate from 0 to 1,000,000 with up to two decimals.');
  }
  // Round gross pay once per shift. Deductions belong to the pay period.
  const paidMinutes = minutes - breakMinutes;
  const grossCents = Math.round(weightedMinutes(shift, paidMinutes) / 6000);
  return { startMs, endMs, minutes, paidMinutes, grossCents, overnight };
}
