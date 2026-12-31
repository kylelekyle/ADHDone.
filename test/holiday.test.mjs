import test from 'node:test';
import assert from 'node:assert/strict';
import { holidayRates } from '../app/public/holiday.mjs';
import { addDays } from '../app/public/pay.mjs';

const settings = { zone: 'Europe/London' };
const now = Date.parse('2025-01-08T12:00:00Z'); // Wednesday
const sunday = '2025-01-05';
const work = (date, changes = {}) => ({
  date, kind: 'work', start: '09:00', end: '10:00', rateCents: 1000, breakMinutes: 0, ...changes,
});
const empty = {
  dailyCents: null, weeklyCents: null, weeks: 0, days: 0, paidMinutes: 0, grossCents: 0, partial: false,
};

test('no paid work gives no estimate, including when leave and future shifts exist', () => {
  assert.deepEqual(holidayRates([], settings, now)(sunday), empty);
  const estimate = holidayRates([
    { date: '2024-12-30', kind: 'holiday', leaveCents: 9000 },
    { date: '2024-12-31', kind: 'holiday', autoHoliday: 1, leaveCents: 9000 },
    { date: '2025-01-01', kind: 'ssp', leaveCents: 1000 },
    work('2025-01-02', { rateCents: 0 }),
    work('2025-01-08', { end: '12:01' }),
    work('2025-01-09'),
  ], settings, now);
  assert.deepEqual(estimate('2025-02-10'), empty);
});

test('first week gives a provisional rate only for shifts finished by now and by the start of leave', () => {
  const estimate = holidayRates([
    work('2025-01-06'),
    work('2025-01-08', { end: '12:00' }),
    work('2025-01-09'),
  ], settings, now);
  assert.deepEqual(estimate('2025-01-06'), empty);
  assert.deepEqual(estimate('2025-01-08'), {
    dailyCents: 1000, weeklyCents: null, weeks: 0, days: 1, paidMinutes: 60, grossCents: 1000, partial: true,
  });
  assert.deepEqual(estimate('2025-02-10'), {
    dailyCents: 2000, weeklyCents: null, weeks: 0, days: 2, paidMinutes: 240, grossCents: 4000, partial: true,
  });
});

test('pools past rates and paid minutes, counting split shifts once and ignoring the open week', () => {
  const estimate = holidayRates([
    work('2024-12-23', { kind: undefined }),
    work('2024-12-29', { end: '11:00' }),
    work('2024-12-29', { start: '13:00', end: '16:00', rateCents: 2000 }),
    work('2025-01-04', { end: '14:00', breakMinutes: 30, rateCents: 1200 }),
    work('2025-01-05', { rateCents: 4000 }),
  ], settings, now);
  assert.deepEqual(estimate('2026-12-01'), {
    dailyCents: 4800, weeklyCents: 7200, weeks: 2, days: 3, paidMinutes: 630, grossCents: 14400, partial: false,
  });
  // A historical holiday uses the weeks completed before that holiday.
  assert.equal(estimate('2025-01-02').dailyCents, 1000);
  assert.deepEqual(estimate('2024-12-21'), empty);
});

test('rounds each result independently after aggregating, even for fractional pennies', () => {
  const estimate = holidayRates([
    work('2024-12-23', { end: '09:30', rateCents: 1001 }),
    work('2024-12-30', { end: '09:30', rateCents: 1001 }),
  ], settings, now)(sunday);
  assert.equal(estimate.grossCents, 1001);
  assert.equal(estimate.dailyCents, 501);
  assert.equal(estimate.weeklyCents, 501);

  const fractional = holidayRates([
    work('2024-12-23', { end: '09:01', rateCents: 980 }),
    work('2024-12-30', { end: '09:01', rateCents: 980 }),
  ], settings, now)(sunday);
  assert.equal(fractional.grossCents, 33);
  assert.equal(fractional.dailyCents, 16);
  assert.equal(fractional.weeklyCents, 16);
});

test('includes the latest 52 paid weeks, skipping empty weeks even with unsorted shifts', () => {
  const shifts = Array.from({ length: 52 }, (_, i) => work(addDays(sunday, -7 * (2 * i + 1))));
  shifts.unshift(work(addDays(sunday, -7 * 104), { rateCents: 9000 }));
  shifts.push({ date: addDays(sunday, -14), kind: 'holiday', leaveCents: 5000 });
  assert.deepEqual(holidayRates(shifts, settings, now)(sunday), {
    dailyCents: 1000, weeklyCents: 1000, weeks: 52, days: 52, paidMinutes: 3120, grossCents: 52000, partial: false,
  });
});

test('includes week 104 but never reaches back to week 105, measured from the selected date', () => {
  const estimate = holidayRates([
    work(addDays(sunday, -7 * 104)),
    work(addDays(sunday, -7 * 105), { rateCents: 2000 }),
  ], settings, now);
  assert.equal(estimate(sunday).dailyCents, 1000);
  assert.equal(estimate(addDays(sunday, -7)).dailyCents, 1500);
});

test('a Saturday overnight counts on its start date and must end by the start of the holiday', () => {
  const saturday = '2025-01-04';
  const midnight = work(saturday, { start: '22:00', end: '00:00' });
  assert.equal(holidayRates([midnight], settings, now)(sunday).dailyCents, 2000);
  const estimate = holidayRates([work(saturday), { ...midnight, end: '03:00' }], settings, now);
  assert.equal(estimate(sunday).dailyCents, 1000);
  assert.equal(estimate('2025-01-06').dailyCents, 6000);
  assert.equal(estimate('2025-01-06').days, 1);
  assert.deepEqual(holidayRates([{ ...midnight, end: '03:00' }], settings, Date.parse('2025-01-05T02:59Z'))('2025-01-06'), empty);
});

test('the planner clock determines the week boundary and actual overnight duration across clock changes', () => {
  const future = '2025-12-20';
  const saturday = work('2025-07-05');
  assert.equal(holidayRates([saturday], settings, Date.parse('2025-07-05T23:30Z'))(future).weeks, 1);
  for (const [date, hours] of [['2025-03-29', 7], ['2025-10-25', 9]]) {
    const overnight = work(date, { start: '22:00', end: '06:00' });
    const monday = addDays(date, 2);
    assert.equal(holidayRates([overnight], settings, Date.parse(monday))(monday).dailyCents, 1000 * hours);
  }
});
