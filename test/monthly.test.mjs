import test from 'node:test';
import assert from 'node:assert/strict';
import { finances, freshState, monthPay } from '../app/public/model.mjs';

const columns = ['grossCents', 'netCents', 'taxCents', 'niCents'];
function planner(settings, entries) {
  const state = freshState();
  Object.assign(state.settings, settings);
  state.shifts = entries.map(([date, leaveCents]) => ({ date, kind: 'holiday', leaveCents }));
  return state;
}
function checkTotals(months, periods) {
  for (const month of months) {
    assert.equal(month.grossCents, month.netCents + month.taxCents + month.niCents);
    for (const key of columns) assert.ok(Number.isInteger(month[key]) && month[key] >= 0, key);
  }
  for (const key of columns) {
    const sum = rows => rows.reduce((total, row) => total + row[key], 0);
    assert.equal(sum(months), sum(periods), key);
  }
}

test('a payday month includes the full period even when the month and payday have passed the cutoff',()=>{
  const state=planner({cycle:'payday',cutoffDay:25,payDay:28},[
    ['2026-11-25',21000],['2026-11-26',160000],['2026-12-25',60000],['2026-12-26',40000]
  ]);
  const december=monthPay(state,'2026-12-31');
  assert.deepEqual([december.first,december.last,december.payDate],['2026-11-26','2026-12-25','2026-12-28']);
  assert.equal(december.grossCents,220000);
  assert.equal(december.count,2);
  checkTotals([december],[finances(state,'2026-12-25')]);
  const january=monthPay(state,'2026-12-31',1);
  assert.equal(january.grossCents,40000);
  assert.equal(january.payDate,'2027-01-28');
  state.settings.payDay=5;
  const deferred=monthPay(state,'2026-12-31',1);
  assert.equal(deferred.payDate,'2027-01-05');
  assert.equal(deferred.netCents,december.netCents);
});

test('overnight shifts, SSP and expenses are assigned once across a cutoff',()=>{
  const state=planner({cycle:'payday',cutoffDay:25,payDay:5},[]);
  state.shifts.push({date:'2027-01-25',kind:'work',start:'22:00',end:'06:00',rateCents:1400,breakMinutes:30},
    {date:'2027-01-26',kind:'ssp',leaveCents:2400});
  state.expenses.push({date:'2027-01-25',amount:250},{date:'2027-01-26',amount:510});
  const feb=monthPay(state,'2027-02-01');
  assert.equal(feb.paidMinutes,450);
  assert.equal(feb.grossCents,10500);
  assert.equal(monthPay(state,'2027-03-01').grossCents,2400);
  assert.equal(finances(state,'2027-01-25').spent,250);
  assert.equal(finances(state,'2027-01-26').spent,510);
});

test('a calendar month matches the pay period, including tax-only and NI-only estimates', () => {
  for (const settings of [{}, {taxCode:'NT'}, {ni:'X'}, {taxCode:'NT', ni:'X'}]) {
    const date = '2026-08-15';
    const state = planner(settings, [[date, 215_075]]);
    checkTotals([monthPay(state, date)], [finances(state, date)]);
    checkTotals([monthPay(state, date, 1)], []);
  }
});

test('both deductions are proportional and reconcile across overlapping pay periods', () => {
  const anchor = '2026-12-31';
  const entries = [[anchor, 120_003], ['2027-01-01', 145_510],
    ['2027-01-31', 174_221], ['2027-02-01', 87_033]];
  for (const cycle of ['weekly', 'fortnightly', 'fourweekly', 'monthly', 'custom']) {
    const state = planner({ cycle, anchor, monthStart:31, cycleDays:30 }, entries);
    const months = [0, 1, 2].map(offset => monthPay(state, anchor, offset));
    const periods = [finances(state, anchor), finances(state, '2027-01-31')];
    checkTotals(months, periods);
    for (const key of ['taxCents', 'niCents']) {
      const firstShare = periods[0][key] * months[0].grossCents / periods[0].grossCents;
      assert.ok(Math.abs(months[0][key] - firstShare) <= 1, cycle + ' ' + key);
    }
  }
});

test('a penny of pay between two larger months never creates a negative deduction', () => {
  const anchor = '2026-11-30';
  const state = planner({cycle:'custom', cycleDays:90, anchor}, [
    [anchor, 100_016], ['2026-12-01', 1], ['2027-01-15', 0], ['2027-02-01', 299_984],
  ]);
  const months = [0, 1, 2, 3].map(offset => monthPay(state, anchor, offset));
  checkTotals(months, [finances(state, anchor)]);
  assert.equal(months[1].netCents, 1);
  assert.equal(months[2].grossCents, 0);
});
