import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  changeState, dailySSP, finances, freshState, monthPay, periodFor, workDay,
} from '../app/public/model.mjs';

const now = Date.parse('2026-01-01T12:00Z');
const monday = '2026-06-29';
const tuesday = '2026-06-30';
const wednesday = '2026-07-01';
const change = (state, command) => changeState(state, command, randomUUID, now);
const configure = (state, data) => change(state, { type: 'settings', data: { ...state.settings, ...data } });
const save = (state, data) => change(state, { type: 'save', collection: 'shifts', data });
const week = (state, entries, start = monday) => change(state, { type: 'week', data: { start, entries } });
const work = (date, data) => ({
  date, kind: 'work', title: 'Shop', start: '09:00', end: '17:00',
  rateCents: 1200, breakMinutes: 30, ...data,
});
const leave = (date, kind, leaveCents) => ({ date, kind, title: 'Time off', leaveCents });

test('a week accepts seven independent days without expanding repeats or counting leave as worked hours', () => {
  const settings = configure(freshState(), { cycle: 'weekly', anchor: monday });
  const state = week(settings, [
    work(monday, { copies: 5, every: 1 }), work(tuesday),
    leave(wednesday, 'holiday', 9500), leave('2026-07-02', 'ssp', 2465),
    work('2026-07-03'), work('2026-07-04'), work('2026-07-05'),
  ]);
  assert.equal(state.shifts.length, 7);
  assert.equal(new Set(state.shifts.map(s => s.id)).size, 7);
  assert.equal(state.shifts.filter(workDay).length, 5);
  const pay = finances(state, wednesday);
  assert.equal(pay.worked, 5);
  assert.equal(pay.minutes, 5 * 450);
  assert.equal(pay.breaks, 5 * 30);
  assert.equal(pay.holiday, 9500);
  assert.equal(pay.ssp, 2465);
  assert.equal(pay.grossCents, 5 * 9000 + 9500 + 2465);
  assert.equal(state.reminders.length, 0);
});

test('weekly changes validate the week, date uniqueness, record identity and each edited row', () => {
  const state = save(freshState(), work(monday));
  const [original] = state.shifts;
  const before = structuredClone(state);
  const tests = [
    [], [work('2026-06-28')], [work('2026-07-06')], [work(tuesday), work(tuesday)],
    [work(tuesday, { id: original.id })], [work(monday, { id: 'missing' })],
    [{ date: tuesday, remove: true }], [{ ...original, remove: 'false' }], [work(tuesday, { kind: 'other' })],
  ];
  for (const entries of tests) assert.throws(() => week(state, entries), RangeError);
  assert.throws(() => week(state, [work(tuesday)], tuesday), /Monday/);
  assert.throws(() => week(state, [
    { ...original, alertMinutes: 30 }, work(tuesday, { breakMinutes: 500 }),
  ]), /2026-06-30.*break/);
  assert.deepEqual(state, before);
});

test('adjacent overnight changes are checked together and leave outside shifts untouched', () => {
  const state = week(freshState(), [
    work(monday, { start: '22:00', end: '06:00' }),
    work(tuesday, { start: '06:00', end: '13:00' }),
    work(wednesday),
  ]);
  const [first, second, third] = state.shifts;
  const changes = [{ ...first, end: '08:00' }, { ...second, start: '08:00' }];
  for (const entries of [changes, changes.toReversed()]) {
    const edited = week(state, entries);
    assert.deepEqual(edited.shifts.find(s => s.id === first.id), changes[0]);
    assert.deepEqual(edited.shifts.find(s => s.id === second.id), changes[1]);
    assert.deepEqual(edited.shifts.find(s => s.id === third.id), third);
  }
  assert.throws(() => week(state, [changes[0], { ...second, start: '07:59' }]), /overlap/);
  assert.throws(() => week(state, [{ ...second, start: '23:00', end: '09:01' }]), /overlap/);
});

test('removing one weekly row preserves the linked alert on another edited row in either order', () => {
  const state = save({ ...freshState(), push: true }, work(monday, {
    alertMinutes: 15, sms: true, copies: 3, every: 1,
  }));
  const [first, second, third] = state.shifts;
  const [, alarm, unchanged] = state.reminders;
  const changes = [{ date: monday, id: first.id, remove: true }, { ...second, start: '10:00' }];
  for (const entries of [changes, changes.toReversed()]) {
    const result = week(state, entries);
    assert.equal(result.shifts.length, 2);
    assert.equal(result.reminders.length, 2);
    assert.deepEqual(result.reminders.find(r => r.shiftId === second.id), {
      ...alarm, title: 'Shop at 10:00', dueMs: alarm.dueMs + 3600_000,
    });
    assert.deepEqual(result.reminders.find(r => r.shiftId === third.id), unchanged);
  }
});

test('changing work to leave clears work data and reminders without affecting other shifts', () => {
  const state = week(freshState(), [work(monday, { alertMinutes: 60 }), work(tuesday)]);
  const [first, second] = state.shifts;
  for (const kind of ['holiday', 'ssp']) {
    const result = week(state, [{ ...first, kind, leaveCents: 0, alertMinutes: 60, autoBreak: true }]);
    assert.equal(result.reminders.length, 0);
    const row = result.shifts.find(s => s.id === first.id);
    assert.deepEqual(row, {
      ...first, kind, leaveCents: 0, start: null, end: null, rateCents: 0, breakMinutes: 0, autoBreak: 0,
    });
    assert.deepEqual(result.shifts.find(s => s.id === second.id), second);
    assert.throws(() => save(result, work(monday, { start: '00:00', end: '01:00' })), /overlap/);
    assert.throws(() => save(result, leave(monday, 'ssp', 100)), /overlap/);
    const back = week(result, [work(monday, { id: first.id, alertMinutes: 15 })]);
    assert.equal(back.shifts.find(s => s.id === first.id).leaveCents, null);
    assert.equal(back.reminders[0].shiftId, first.id);
  }
  for (const amount of [null, undefined, -1, 1.5, '2000', 10_000_001]) {
    assert.throws(() => week(state, [leave(wednesday, 'holiday', amount)]), RangeError);
  }
});

test('automatic breaks include the exact threshold, retain manual overrides and use saved durations', () => {
  const state = week(freshState(), [
    work(monday, { end: '13:59', autoBreak: true }),
    work(tuesday, { end: '14:00', autoBreak: true, breakMinutes: 0 }),
    work(wednesday, { autoBreak: false, breakMinutes: 10 }),
  ]);
  assert.deepEqual(state.shifts.map(s => s.breakMinutes), [0, 30, 10]);
  assert.deepEqual(state.shifts.map(s => s.autoBreak), [1, 1, 0]);
  const updated = configure(state, { breakMinutes: 45, breakAfterMinutes: 240 });
  assert.deepEqual(updated.shifts, state.shifts);
  const edit = week(updated, [state.shifts[0]]);
  assert.equal(edit.shifts.find(s => s.date === monday).breakMinutes, 45);
  assert.equal(edit.shifts.find(s => s.date === tuesday).breakMinutes, 30);
});

test('automatic breaks use actual time across DST and are calculated for each repeated shift', () => {
  const state = configure(freshState(), { zone: 'Europe/London' });
  const nights = save(state, work('2026-03-28', {
    start: '23:00', end: '04:00', copies: 2, every: 1, autoBreak: true,
  }));
  assert.deepEqual(nights.shifts.map(s => s.breakMinutes), [0, 30]);
  const autumn = week(state, [work('2026-10-25', {
    start: '00:00', end: '04:00', autoBreak: true,
  })], '2026-10-19');
  assert.equal(autumn.shifts[0].breakMinutes, 30);
});

test('custom settings accept whole days and optional leave values, and reject inconsistent input', () => {
  const values = {
    cycle: 'custom', cycleDays: 10, anchor: monday, monthStart: 31, qualifyingDays: 4,
    averageCents: 32000, holidayCents: 9500, sspCents: 0, breakAfterMinutes: 360,
  };
  const state = configure(freshState(), values);
  for (const [key, expected] of Object.entries(values)) assert.equal(state.settings[key], expected);
  assert.deepEqual(periodFor(monday, state.settings), { first: monday, last: '2026-07-08' });
  assert.equal(configure(state, { holidayCents: null }).settings.holidayCents, null);
  for (const invalid of [
    { cycleDays: 0 }, { cycleDays: 367 }, { cycleDays: 3.5 }, { monthStart: 0 }, { monthStart: 32 },
    { breakAfterMinutes: -1 }, { breakAfterMinutes: 1441 }, { holidayCents: -1 }, { sspCents: 1.5 },
    { averageCents: '100' }, { qualifyingDays: 0 }, { qualifyingDays: 8 },
  ]) assert.throws(() => configure(state, invalid), RangeError);
});

test('daily SSP uses whole pence, applies the cap and validates qualifying days', () => {
  assert.equal(dailySSP(0, 5), 0);
  assert.equal(dailySSP(10001, 5), 1601);
  assert.equal(dailySSP(50000, 5), 2465);
  assert.equal(dailySSP(50000, 4), 3082);
  for (const invalid of [-1, 0, 1.5, 8]) assert.throws(() => dailySSP(50000, invalid), RangeError);
  assert.throws(() => dailySSP(-1, 5), RangeError);
});

test('custom periods split deductions between months exactly, assigning overnights by start date', () => {
  const settings = configure(freshState(), { cycle: 'custom', cycleDays: 10, anchor: monday });
  const state = week(settings, [
    work(tuesday, { start: '20:00', end: '06:00', rateCents: 5000, breakMinutes: 0 }),
    work(wednesday, { start: '08:00', end: '18:00', rateCents: 5000, breakMinutes: 0 }),
  ]);
  const total = finances(state, tuesday);
  const june = monthPay(state, wednesday, -1);
  const july = monthPay(state, tuesday, 1);
  assert.equal(total.grossCents, 100_000);
  assert.equal(total.netCents % 2, 1);
  assert.equal(june.netCents, Math.ceil(total.netCents / 2));
  assert.equal(june.netCents + july.netCents, total.netCents);
  for (const month of [june, july]) {
    assert.equal(month.grossCents, 50_000);
    assert.equal(month.paidMinutes, 600);
    assert.equal(month.count, 1);
    assert.equal(month.worked, 1);
  }
});

test('calendar months reconcile many periods and include leave without fictional work hours', () => {
  let state = configure(freshState(), { cycle: 'monthly', monthStart: 25 });
  state = save(state, leave('2026-12-31', 'holiday', 150_001));
  state = save(state, leave('2027-01-01', 'ssp', 2465));
  state = save(state, work('2027-01-25'));
  state = save(state, leave('2027-02-24', 'holiday', 175_003));
  const dec = monthPay(state, '2026-12-25');
  const jan = monthPay(state, '2026-12-25', 1);
  const feb = monthPay(state, '2026-12-25', 2);
  assert.equal(jan.first, '2027-01-01');
  assert.equal(jan.last, '2027-01-31');
  assert.equal(jan.grossCents, 2465 + 9000);
  assert.equal(jan.paidMinutes, 450);
  assert.equal(jan.count, 2);
  assert.equal(jan.worked, 1);
  assert.equal(dec.worked + feb.worked, 0);
  const first = finances(state, '2026-12-25');
  const second = finances(state, '2027-01-25');
  assert.equal(dec.netCents + jan.netCents + feb.netCents, first.netCents + second.netCents);
  assert.equal(monthPay(state, '2027-03-01').netCents, 0);
});

test('one long pay period reconciles unequal monthly shares including a zero-pay absence', () => {
  const anchor = '2026-11-30';
  let state = configure(freshState(), { cycle: 'custom', cycleDays: 90, anchor });
  const gross = [99_991, 180_014, 0, 210_037];
  const dates = [anchor, '2026-12-15', '2027-01-28', '2027-02-21'];
  for (const [i, date] of dates.entries()) state = save(state, leave(date, 'holiday', gross[i]));
  const period = finances(state, anchor);
  const months = dates.map(date => monthPay(state, date));
  assert.deepEqual(months.map(m => m.grossCents), gross);
  assert.equal(months[2].count, 1);
  assert.equal(months[2].netCents, 0);
  assert.equal(months[0].netCents, Math.round(period.netCents * gross[0] / period.grossCents));
  assert.equal(months.reduce((sum, m) => sum + m.netCents, 0), period.netCents);
});
