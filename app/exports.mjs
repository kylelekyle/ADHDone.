import { onDate } from './public/planner.mjs';
import { addDays, calculateShift, dateInZone } from './public/pay.mjs';

const crlf = '\r\n';
const leaveTypes = { holiday: 'Holiday', ssp: 'SSP' };

function utc(ms) {
  return new Date(ms).toISOString().slice(0, 19).replaceAll(/[-:]/g, '') + 'Z';
}

function calendarText(value) {
  return value.replace(/([\\,;])/g, '\\$1')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
}

// RFC 5545 limits each physical line to 75 bytes, including the continuation space.
function fold(line) {
  if (Buffer.byteLength(line) <= 75) return line;
  let result = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      result += crlf + ' ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

export function calendarIcs({ shifts, reminders, settings }, now = Date.now(), subscription = false) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ADHDone.//Calendar//EN'];
  const stamp = 'DTSTAMP:' + utc(now);

  function event(kind, record, start, end, leave = '') {
    // An all-day event ends at the following local date, exclusively.
    const instant = ms => leave || record.allDay
      ? ';VALUE=DATE:' + dateInZone(ms, settings.zone).replaceAll('-', '')
      : ':' + utc(ms);
    const title = leave && record.title !== leave ? leave + ' – ' + record.title : record.title;
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + kind + '-' + calendarText(record.id) + '@adhdone.local',
      stamp,
      'DTSTART' + instant(start),
      'DTEND' + instant(end),
      'SUMMARY:' + calendarText(title),
      ...(leave ? ['CATEGORIES:' + leave] : []),
      'CLASS:PRIVATE',
      kind === 'reminder' ? 'TRANSP:TRANSPARENT' : 'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }

  const today=dateInZone(now,settings.zone);
  const first=addDays(today,-31), last=addDays(today,366);
  let count=0;
  for (const shift of shifts) {
    if(subscription&&(shift.date<first||shift.date>last))continue;
    count++;
    const { startMs, endMs } = calculateShift(shift, settings);
    event('shift', shift, startMs, endMs, leaveTypes[shift.kind]);
  }
  if(settings.planner?.events?.length){
    for(let d=first;d<=last;d=addDays(d,1)){
      for(const e of onDate(settings,d)){
        event('event',{...e,id:e.id+'-'+d},e.startMs,e.endMs);
        count++;
      }
    }
  }
  if(!subscription)for (const reminder of reminders) {
    if (!reminder.done) event('reminder', reminder, reminder.dueMs, reminder.dueMs + 15 * 60_000);
  }
  // An empty calendar still needs a component. Avoid inventing an event.
  if (!count && (subscription || reminders.every(r => r.done))) {
    lines.push('BEGIN:VFREEBUSY', 'UID:empty-' + now + '@adhdone.local', stamp, 'END:VFREEBUSY');
  }
  lines.push('END:VCALENDAR', '');
  return lines.map(fold).join(crlf);
}

function csvText(value) {
  // Neutralize spreadsheet formulas, including full-width variants and hidden prefixes.
  const cell = value.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  const prefix = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(cell) ? "'" : '';
  return '"' + prefix + cell.replaceAll('"', '""') + '"';
}

const decimal = cents => (cents / 100).toFixed(2);

export function shiftsCsv({ shifts, settings }) {
  // Retain the original column layout for work-only exports.
  const includeType = shifts.some(s => leaveTypes[s.kind]);
  const includePremium = shifts.some(s => s.ratePercent > 100);
  const rows = [
    'Shift,Start date,Start time,End date,End time,Time zone,Elapsed minutes,Unpaid break minutes,Paid minutes,Paid hours,Currency,Hourly rate,Gross pay' +
      (includeType ? ',Type' : '') + (includePremium ? ',Pay multiplier,After paid minutes' : '')
  ];
  const ordered = shifts.toSorted((a, b) =>
    a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? '')
  );
  for (const shift of ordered) {
    const pay = calculateShift(shift, settings);
    const leave = leaveTypes[shift.kind];
    const timing = leave
      ? ['', shift.date, '', csvText(settings.zone), '', '', '', '']
      : [shift.start, dateInZone(pay.endMs, settings.zone), shift.end, csvText(settings.zone),
        pay.minutes, shift.breakMinutes, pay.paidMinutes, (pay.paidMinutes / 60).toFixed(4)];
    const row = [
      csvText(shift.title), shift.date, ...timing, csvText(settings.currency ?? 'GBP'),
      leave ? '' : decimal(shift.rateCents), shift.holidaySource === 'pending' ? '' : decimal(pay.grossCents),
    ];
    if (includeType) row.push(leave ?? 'Work');
    if (includePremium) row.push(...(leave ? ['', ''] : [decimal(shift.ratePercent ?? 100), shift.premiumAfter ?? 0]));
    rows.push(row.join(','));
  }
  // UTF-8 signature for spreadsheet apps that otherwise assume a local code page.
  return '\uFEFF' + rows.join(crlf) + crlf;
}
