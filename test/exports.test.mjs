import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarIcs, shiftsCsv } from '../app/exports.mjs';

const settings = { zone: 'Europe/London' };
const now = Date.UTC(2026, 9, 20, 12, 45, 23, 123);
const shift = {
  id: '23ee0bf8-b0c4-49a2-9de1-6f3ebff95cdf',
  title: 'Night shift',
  date: '2026-10-24',
  start: '21:00',
  end: '06:00',
  breakMinutes: 30,
  rateCents: 1250,
};
const reminder = {
  id: 'd963137d-8ab8-49eb-9c00-7ee1dc917904',
  title: 'Check rota',
  dueMs: Date.UTC(2026, 9, 23, 23, 55),
  done: 0,
};

test('calendar captures real overnight hours when clocks go back and skips completed reminders', () => {
  const reminders = [reminder, { ...reminder, title: 'Already finished', done: 1 }];
  const ics = calendarIcs({ shifts: [shift], settings, reminders }, now);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:'));
  assert.ok(ics.endsWith('\r\nEND:VCALENDAR\r\n'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
  assert.equal(ics.match(/END:VEVENT/g).length, 2);
  assert.ok(ics.includes('UID:shift-' + shift.id + '@daymark.local'));
  assert.ok(ics.includes('UID:reminder-' + reminder.id + '@daymark.local'));
  assert.equal(ics.match(/DTSTAMP:20261020T124523Z/g).length, 2);
  assert.ok(ics.includes('DTSTART:20261024T200000Z\r\nDTEND:20261025T060000Z\r\nSUMMARY:Night shift'));
  assert.ok(ics.includes('DTSTART:20261023T235500Z\r\nDTEND:20261024T001000Z\r\nSUMMARY:Check rota'));
  assert.ok(ics.includes('TRANSP:TRANSPARENT'));
  assert.doesNotMatch(ics, /Already finished|1250|118\.75|GBP/);
});

test('calendar folds UTF-8 safely and escapes punctuation, control characters and line breaks', () => {
  const unicode = '🧭é'.repeat(50);
  const title = 'Meet, A; B\\C\r\nBEGIN:VEVENT\rNext\n' + unicode + '\x00';
  const ics = calendarIcs({ shifts: [], reminders: [{ ...reminder, title }], settings }, now);
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line) <= 75);
    assert.ok(line.isWellFormed());
    assert.doesNotMatch(line, /[\r\n\x00]/);
  }
  const unfolded = ics.replaceAll('\r\n ', '');
  assert.ok(unfolded.includes('SUMMARY:Meet\\, A\\; B\\\\C\\nBEGIN:VEVENT\\nNext\\n' + unicode + '\r\n'));
  assert.equal(unfolded.match(/\r\nBEGIN:VEVENT\r\n/g).length, 1);
});

test('empty calendar has a component without a dummy appointment and empty CSV has headers', () => {
  const data = { shifts: [], reminders: [{ ...reminder, done: 1 }], settings };
  const ics = calendarIcs(data, now);
  assert.ok(ics.includes('BEGIN:VFREEBUSY'));
  assert.doesNotMatch(ics, /VEVENT|Check rota/);
  assert.equal(shiftsCsv(data).trim().split('\r\n').length, 1);
});

test('CSV uses local dates, actual paid time, and gross pay in chronological order', () => {
  const earlier = { ...shift, title: 'Café, "West"', date: '2026-10-23' };
  const shifts = Object.freeze([shift, earlier]);
  const [header, first, second, end] = shiftsCsv({ shifts, settings }).split('\r\n');
  assert.ok(header.startsWith('\uFEFFShift,'));
  assert.doesNotMatch(header, /tax|net/i);
  assert.equal(first, '"Café, ""West""",2026-10-23,21:00,2026-10-24,06:00,"Europe/London",540,30,510,8.5000,"GBP",12.50,106.25');
  assert.equal(second, '"Night shift",2026-10-24,21:00,2026-10-25,06:00,"Europe/London",600,30,570,9.5000,"GBP",12.50,118.75');
  assert.equal(end, '');
});

test('CSV keeps formula-like titles as text, with multiline and delimiter characters contained', () => {
  for (const title of ['=1+1', '\t @example', '  -3', '\r\n＋123', '\u200b+456', '=1";\n=2']) {
    const csv = shiftsCsv({ shifts: [{ ...shift, title }], settings: { ...settings, currency: 'EUR' } });
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[1].startsWith('"\''), title);
    assert.doesNotMatch(lines[1], /[\r\n\t]/);
    assert.match(lines[1], /,"EUR",12\.50,118\.75$/);
  }
});

const holiday = {
  id: 'holiday-1', date: '2026-03-29', title: 'Spring break', kind: 'holiday', leaveCents: 10599,
};
const sick = {
  id: 'sick-1', date: '2026-10-26', title: 'Day off', kind: 'ssp', leaveCents: 2301,
};

test('all-day leave exports use local calendar dates, exclusive end dates and no pay data', () => {
  const ics = calendarIcs({ shifts: [holiday, sick], settings, reminders: [] }, now);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260329\r\nDTEND;VALUE=DATE:20260330\r\n'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261026\r\nDTEND;VALUE=DATE:20261027\r\n'));
  assert.ok(ics.includes('SUMMARY:Holiday – Spring break\r\nCATEGORIES:Holiday'));
  assert.ok(ics.includes('SUMMARY:SSP – Day off\r\nCATEGORIES:SSP'));
  assert.doesNotMatch(ics, /10599|105\.99|2301|23\.01|GBP/);
});

test('mixed CSV distinguishes work and leave, leaving inapplicable values blank', () => {
  const shifts = [sick, { ...shift, kind: null }, { ...shift, ...holiday }];
  const [heading, first, second, third] = shiftsCsv({ shifts, settings }).split('\r\n');
  assert.ok(heading.endsWith('Gross pay,Type'));
  assert.equal(first, '"Spring break",2026-03-29,,2026-03-29,,"Europe/London",,,,,"GBP",,105.99,Holiday');
  assert.equal(second, '"Night shift",2026-10-24,21:00,2026-10-25,06:00,"Europe/London",600,30,570,9.5000,"GBP",12.50,118.75,Work');
  assert.equal(third, '"Day off",2026-10-26,,2026-10-26,,"Europe/London",,,,,"GBP",,23.01,SSP');
});
