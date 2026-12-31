import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { changeState, finances, freshState, monthPay, repriceHolidays } from '../app/public/model.mjs';
import { shiftsCsv } from '../app/exports.mjs';

const now = Date.parse('2025-08-20T12:00Z');
const change = (state, command) => changeState(state, command, randomUUID, now);
const configure = (state, data) => change(state, { type: 'settings', data: { ...state.settings, ...data } });
const save = (state, data) => change(state, { type: 'save', collection: 'shifts', id: data.id, data });
const work = (date, data) => ({
  date, kind: 'work', title: 'Shift', start: '08:00', end: '16:00', breakMinutes: 0, rateCents: 1600, ...data,
});
const holiday = (date, data) => ({ date, kind: 'holiday', title: 'Leave', ...data });
const at = (state, date) => state.shifts.find(shift => shift.date === date);

test('automatic pay is the default, with a manual setting and per-day overrides', () => {
  const state = save(freshState(), work('2025-06-02'));
  assert.equal(state.settings.autoHoliday, true);
  const automatic = save(state, holiday('2025-06-10'));
  assert.equal(at(automatic, '2025-06-10').leaveCents, 12800);
  const manual = configure(automatic, { autoHoliday: false, holidayCents: 7500 });
  assert.equal(manual.settings.autoHoliday, false);
  assert.throws(() => save(manual, holiday('2025-06-11')), RangeError);
  const fixed = save(manual, holiday('2025-06-11', { leaveCents: 7500 }));
  const override = save(fixed, holiday('2025-06-12', { autoHoliday: true, leaveCents: 1 }));
  assert.equal(at(override, '2025-06-12').leaveCents, 12800);
  const changed = configure(override, { autoHoliday: true, holidayCents: 8000 });
  assert.equal(at(changed, '2025-06-11').leaveCents, 7500);
});

test('pending and fallback holidays respond to backfilled, corrected and deleted shifts', () => {
  const date = '2025-07-07';
  function check(state, source, cents) {
    const row = at(state, date);
    assert.equal(row.holidaySource, source);
    assert.equal(row.leaveCents, cents);
  }
  const empty = save(freshState(), holiday(date, { autoHoliday: 1 }));
  check(empty, 'pending', 0);
  assert.ok(shiftsCsv(empty).includes(',"GBP",,,Holiday'));
  assert.ok(shiftsCsv(save(empty, holiday('2025-07-08', { leaveCents: 0 }))).includes(',"GBP",,0.00,Holiday'));
  const fallback = configure(empty, { holidayCents: 7300 });
  check(fallback, 'fallback', 7300);
  const filled = save(fallback, work('2025-06-30'));
  check(filled, 'average', 12800);
  const shift = at(filled, '2025-06-30');
  const corrected = save(filled, { ...shift, rateCents: 1800, breakMinutes: 20 });
  check(corrected, 'average', 13800);
  check(filled, 'average', 12800);
  const removed = change(corrected, { type: 'delete', collection: 'shifts', id: shift.id });
  check(removed, 'fallback', 7300);
  check(configure(removed, { holidayCents: null }), 'pending', 0);
});

test('a computed day can exceed the manual input limit without breaking pay totals', () => {
  const state = save(freshState(), work('2025-06-02', { rateCents: 2_000_000 }));
  const paid = save(state, holiday('2025-06-09'));
  assert.equal(at(paid, '2025-06-09').leaveCents, 16_000_000);
  assert.equal(finances(paid, '2025-06-09').grossCents, 32_000_000);
  assert.throws(() => save(paid, holiday('2025-06-10', { leaveCents: 16_000_000 })), RangeError);
});

test('a weekly save uses the whole rota in either order, excluding SSP and unpaid breaks', () => {
  const entries = [
    work('2025-06-02', { breakMinutes: 15 }),
    work('2025-06-04', { end: '12:00', rateCents: 1000 }),
    { date: '2025-06-06', kind: 'ssp', title: 'Sick', leaveCents: 2100 },
    holiday('2025-06-08', { autoHoliday: true }),
  ];
  for (const rows of [entries, entries.toReversed()]) {
    const state = change(freshState(), { type: 'week', data: { start: '2025-06-02', entries: rows } });
    // Sunday's rate uses the two worked days worth £124 and £40.
    assert.equal(at(state, '2025-06-08').leaveCents, 8200);
    const totals = finances(state, '2025-06-08');
    assert.equal(totals.holiday, 8200);
    assert.equal(totals.ssp, 2100);
    assert.equal(totals.grossCents, 26700);
  }
});

test('repeated holidays use their own reference dates and preserve an individual manual edit', () => {
  let state = save(freshState(), work('2025-06-02'));
  state = save(state, work('2025-06-09', { end: '12:00' }));
  state = save(state, holiday('2025-06-08', { autoHoliday: 1, copies: 3, every: 7 }));
  const amounts = s => ['2025-06-08', '2025-06-15', '2025-06-22'].map(date => at(s, date).leaveCents);
  assert.deepEqual(amounts(state), [12800, 9600, 9600]);
  state = save(state, { ...at(state, '2025-06-15'), autoHoliday: false, leaveCents: 9200 });
  state = save(state, { ...at(state, '2025-06-02'), end: '14:00' });
  assert.deepEqual(amounts(state), [9600, 9200, 8000]);
  state = save(state, { ...at(state, '2025-06-15'), autoHoliday: true });
  assert.deepEqual(amounts(state), [9600, 8000, 8000]);
});

test('existing amounts including zero stay manual when more history appears', () => {
  let state = save(freshState(), holiday('2025-07-02', { leaveCents: 6700 }));
  state = save(state, holiday('2025-07-03', { leaveCents: 0 }));
  state = save(state, holiday('2025-07-04', { autoHoliday: 0, leaveCents: 8800 }));
  state = save(state, work('2025-06-16'));
  assert.equal(finances(state, '2025-07-03').holiday, 15500);
  assert.equal(at(state, '2025-07-03').leaveCents, 0);
});

test('a future holiday reflects newly completed weeks without another rota edit', () => {
  let state = save(freshState(), work('2025-08-11'));
  state = save(state, work('2025-08-22', { end: '12:00' }));
  state = save(state, holiday('2025-08-25', { autoHoliday: true }));
  assert.equal(at(state, '2025-08-25').leaveCents, 12800);
  const sunday = Date.parse('2025-08-24T00:00Z');
  const updated = repriceHolidays(state, sunday);
  assert.equal(at(updated, '2025-08-25').leaveCents, 9600);
  assert.equal(at(updated, '2025-08-22'), at(state, '2025-08-22'));
  assert.equal(repriceHolidays(updated, sunday), updated);
});

test('the next payday and CSV use the same estimate, counting split shifts as one worked day', () => {
  let state = change(freshState(), { type: 'payDates', data: { cutoffDay: 12, payDay: 5 } });
  state = save(state, work('2025-06-02', { end: '10:00' }));
  state = save(state, work('2025-06-02', { start: '14:00', end: '17:00' }));
  state = save(state, holiday('2025-06-18', { autoHoliday: true }));
  assert.equal(monthPay(state, '2025-07-01').worked, 2);
  const next = monthPay(state, '2025-07-01', 1);
  assert.equal(next.payDate, '2025-08-05');
  assert.equal(next.paidMinutes, 0);
  assert.equal(next.grossCents, 8000);
  assert.match(shiftsCsv(state), /2025-06-18[^\r\n]*,80\.00,Holiday\r\n/);
});
