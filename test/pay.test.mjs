import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, calculateShift, dateInZone, suggestedBreak, timeInZone, wallTime } from '../app/public/pay.mjs';

const london = 'Europe/London';
const ordinary = {
  date: '2026-06-05', start: '09:00', end: '17:30',
  breakMinutes: 30, rateCents: 2250,
};
const shift = (changes = {}, zone = london) => calculateShift({ ...ordinary, ...changes }, { zone });

test('day shift in British Summer Time deducts only unpaid minutes', () => {
  assert.deepEqual(shift(), {
    startMs: Date.parse('2026-06-05T08:00Z'),
    endMs: Date.parse('2026-06-05T16:30Z'),
    minutes: 510, paidMinutes: 480, grossCents: 18000, overnight: false,
  });
});

test('overnight shift crosses New Year and rounds pay per shift', () => {
  const result = shift({
    date: '2026-12-31', start: '22:00', end: '06:15',
    rateCents: 1863, breakMinutes: 45,
  });
  assert.deepEqual(result, {
    startMs: Date.parse('2026-12-31T22:00Z'),
    endMs: Date.parse('2027-01-01T06:15Z'),
    minutes: 495, paidMinutes: 450, grossCents: 13973, overnight: true,
  });
});

test('midnight end time and half-penny rounding work for short shifts', () => {
  const result = calculateShift({
    date: '2026-01-20', start: '23:59', end: '00:00', rateCents: 30, breakMinutes: 0,
  }, { zone: 'UTC' });
  assert.equal(result.paidMinutes, 1);
  assert.equal(result.grossCents, 1);
  assert.equal(shift({ rateCents: 0 }).grossCents, 0);
});

test('UK night shifts reflect actual elapsed minutes across both clock changes', () => {
  const night = { start: '22:00', end: '06:00' };
  const spring = shift({ ...night, date: '2026-03-28' });
  const autumn = shift({ ...night, date: '2026-10-24' });
  assert.equal(spring.paidMinutes, 390);
  assert.equal(autumn.paidMinutes, 510);
  assert.equal(spring.grossCents, 14625);
  assert.equal(autumn.grossCents, 19125);
  assert.throws(() => shift({ ...night, date: '2026-03-28', breakMinutes: 420 }), /break/);
});

test('UK missing hours are rejected and repeated times select the first occurrence', () => {
  assert.throws(() => wallTime('2026-03-29', '01:30', london), /clock change/);
  assert.throws(() => shift({ date: '2026-03-28', start: '23:00', end: '01:30' }), /clock change/);
  assert.equal(wallTime('2026-10-25', '01:30', london), Date.parse('2026-10-25T00:30Z'));
  assert.equal(shift({ date: '2026-10-25', start: '01:30', end: '02:00' }).minutes, 90);
});

test('half-hour daylight saving change and skipped calendar day', () => {
  const zone = 'Australia/Lord_Howe';
  assert.throws(() => wallTime('2024-10-06', '02:15', zone), /clock change/);
  assert.equal(shift({ date: '2024-10-06', start: '00:00', end: '04:00' }, zone).minutes, 210);
  assert.equal(shift({ date: '2024-04-07', start: '00:00', end: '04:00' }, zone).minutes, 270);
  assert.throws(() => wallTime('2011-12-30', '12:00', 'Pacific/Apia'), /clock change/);
});

test('local dates and times work across midnight, extremes and fractional UTC offsets', () => {
  const epoch = Date.parse('2026-05-31T23:00:00Z');
  for (const [zone, date, time] of [
    ['Europe/London', '2026-06-01', '00:00'],
    ['Asia/Kathmandu', '2026-06-01', '04:45'],
    ['Pacific/Kiritimati', '2026-06-01', '13:00'],
    ['America/Los_Angeles', '2026-05-31', '16:00'],
    ['Pacific/Pago_Pago', '2026-05-31', '12:00'],
  ]) {
    assert.equal(dateInZone(epoch, zone), date);
    assert.equal(timeInZone(epoch + 59_999, zone), time);
    assert.equal(wallTime(date, time, zone), epoch);
  }
  assert.equal(dateInZone(0, 'UTC'), '1970-01-01');
  assert.equal(wallTime('1970-01-01', '00:00', 'UTC'), 0);
});

test('calendar arithmetic respects leap years and is independent of DST', () => {
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(addDays('2028-02-29', 1), '2028-03-01');
  assert.equal(addDays('2100-02-28', 1), '2100-03-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-29', 0), '2026-03-29');
  for (const days of [0.5, NaN, '1', null, Infinity, 1e9]) {
    assert.throws(() => addDays('2026-01-01', days), RangeError);
  }
  assert.throws(() => addDays('0001-01-01', -1), RangeError);
  assert.throws(() => addDays('9999-12-31', 1), RangeError);
});

test('invalid days, times, zones and timestamps are rejected', () => {
  for (const date of [null, '2026-02-29', '2026-04-31', '2026-13-01', '0000-01-01', '2026-1-1', '']) {
    assert.throws(() => shift({ date }), /date/);
    assert.throws(() => addDays(date, 1), /date/);
  }
  for (const start of [null, undefined, 900, '9:00', '00:60', '24:00', '15:00:00', '']) {
    assert.throws(() => shift({ start }), /time/);
    assert.throws(() => shift({ end: start }), /time/);
  }
  assert.throws(() => shift({ end: ordinary.start }), /different/);
  for (const zone of [null, undefined, 0, '', 'Moon/Mare', '+02:00']) {
    assert.throws(() => calculateShift(ordinary, { zone }), /time zone/);
  }
  for (const epoch of [null, undefined, '0', Infinity, NaN, 1e16]) {
    assert.throws(() => timeInZone(epoch, 'UTC'), /timestamp/);
    assert.throws(() => dateInZone(epoch, 'UTC'), /timestamp/);
  }
});

test('invalid hourly rates and break values never enter payroll', () => {
  for (const invalid of [null, '0', -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => shift({ breakMinutes: invalid }), /break/);
    assert.throws(() => shift({ rateCents: invalid }), /hourly/);
  }
  assert.throws(() => shift({ breakMinutes: undefined }), /break/);
  assert.throws(() => shift({ rateCents: undefined }), /hourly/);
  assert.throws(() => shift({ rateCents: 100_000_001 }), /hourly/);
  assert.throws(() => shift({ breakMinutes: 510 }), /break/);
  assert.equal(shift({ breakMinutes: 509 }).paidMinutes, 1);
});

test('work defaults remain compatible and suggestions start at exactly five elapsed hours', () => {
  const settings = { zone: london, breakMinutes: 30 };
  const morning = { date: ordinary.date, start: '09:00', end: '14:00' };
  for (const kind of ['work', null, undefined]) {
    assert.deepEqual(shift({ kind }), shift());
    assert.equal(suggestedBreak({ ...morning, kind }, settings), 30);
  }
  assert.equal(suggestedBreak({ ...morning, end: '13:59' }, settings), 0);
  assert.equal(suggestedBreak(morning, { ...settings, breakAfterMinutes: 301 }), 0);
  assert.equal(suggestedBreak(morning, { ...settings, breakAfterMinutes: 0, breakMinutes: 45 }), 45);
  assert.equal(suggestedBreak(morning, { zone: london }), 0);
  assert.equal(calculateShift({ ...ordinary, breakMinutes: 0 }, settings).paidMinutes, 510);
  for (const bad of [-1, 0.5, '20', Infinity]) {
    assert.throws(() => suggestedBreak(morning, { ...settings, breakMinutes: bad }), RangeError);
    assert.throws(() => suggestedBreak(morning, { ...settings, breakAfterMinutes: bad }), RangeError);
  }
});

test('suggested breaks account for overnight work and actual elapsed time through both clock changes', () => {
  const settings = { zone: london, breakMinutes: 20 };
  const night = { date: '2026-03-28', start: '23:00', end: '04:00' };
  assert.equal(suggestedBreak(night, settings), 0);
  assert.equal(suggestedBreak({ ...night, end: '05:00' }, settings), 20);
  assert.equal(suggestedBreak({ ...night, date: '2026-10-24', end: '03:00' }, settings), 20);
  assert.throws(() => suggestedBreak({ ...night, end: '01:15' }, settings), /clock change/);
});

test('holiday and SSP span one local day without adding worked hours or triggering a break', () => {
  for (const [kind, date, start, end, leaveCents] of [
    ['holiday', '2026-03-29', '2026-03-29T00:00Z', '2026-03-29T23:00Z', 12500],
    ['ssp', '2026-10-25', '2026-10-24T23:00Z', '2026-10-26T00:00Z', 0],
    ['holiday', '2026-12-31', '2026-12-31T00:00Z', '2027-01-01T00:00Z', 10_000_000],
  ]) {
    const leave = { kind, date, leaveCents };
    const expected = {
      startMs: Date.parse(start), endMs: Date.parse(end), overnight: false,
      minutes: 0, paidMinutes: 0, grossCents: leaveCents,
    };
    assert.deepEqual(calculateShift(leave, { zone: london }), expected);
    assert.deepEqual(shift(leave), expected);
    assert.equal(suggestedBreak(leave, { zone: london, breakAfterMinutes: 0, breakMinutes: 60 }), 0);
  }
});

test('invalid shift types, leave dates and leave pay are rejected', () => {
  for (const kind of ['', 'other', 0, 'SSP']) {
    assert.throws(() => shift({ kind }), RangeError);
    assert.throws(() => suggestedBreak({ ...ordinary, kind }, { zone: london }), RangeError);
  }
  for (const leaveCents of [undefined, null, '300', -1, 0.5, NaN, Infinity, 10_000_001]) {
    assert.throws(() => shift({ kind: 'ssp', leaveCents }), /leave pay/);
  }
  assert.throws(() => shift({ kind: 'holiday', leaveCents: 100, date: '2026-02-29' }), /date/);
});
