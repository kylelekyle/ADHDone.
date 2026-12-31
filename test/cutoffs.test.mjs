import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../app/public/pay.mjs';
import { estimatePay, payPeriodForMonth, periodFor, periodOffset } from '../app/public/tax.mjs';

const monthly = { cycle: 'payday', cutoffDay: 25, payDay: 28 };

test('the 25th is included and the 26th starts a new period across New Year', () => {
  const january = { first: '2026-12-26', last: '2027-01-25', payDate: '2027-01-28' };
  assert.deepEqual(periodFor('2026-12-26', monthly), january);
  assert.deepEqual(periodFor('2027-01-25', monthly), january);
  assert.deepEqual(periodFor('2026-12-25', monthly, 1), january);
  assert.deepEqual(periodFor('2027-01-26', monthly, -1), january);
  assert.equal(periodOffset('2026-12-26', '2027-01-25', monthly), 0);
  assert.equal(periodOffset('2026-12-25', '2027-01-26', monthly), 2);
  assert.equal(periodOffset('2027-01-26', '2026-12-25', monthly), -2);
  assert.deepEqual(payPeriodForMonth('2027-01-31', monthly), january);
  assert.deepEqual(payPeriodForMonth('2026-12-03', monthly, 1), january);
  assert.deepEqual(payPeriodForMonth('2027-02-12', monthly, -1), january);
});

test('a payday earlier than the cutoff is in the following calendar month', () => {
  const settings = { ...monthly, payDay: 5 };
  const january = { first: '2026-11-26', last: '2026-12-25', payDate: '2027-01-05' };
  assert.deepEqual(periodFor('2026-12-25', settings), january);
  assert.deepEqual(payPeriodForMonth('2027-01-01', settings), january);
  assert.deepEqual(payPeriodForMonth('2027-01-31', settings), january);
  assert.deepEqual(payPeriodForMonth('2027-01-31', settings, 1), {
    first: '2026-12-26', last: '2027-01-25', payDate: '2027-02-05',
  });
});

test('cutoff and payday use the last day in short months, then recover', () => {
  const settings = { cycle: 'payday', cutoffDay: 31, payDay: 31 };
  for (const end of ['2026-02-28', '2028-02-29', '2028-04-30', '2028-05-31']) {
    assert.deepEqual(periodFor(end, settings), { first: end.slice(0, 8) + '01', last: end, payDate: end });
    assert.equal(periodFor(addDays(end, 1), settings).first, addDays(end, 1));
  }
  const lagged = { ...settings, payDay: 30 };
  assert.deepEqual(payPeriodForMonth('2028-02-29', lagged), {
    first: '2028-01-01', last: '2028-01-31', payDate: '2028-02-29',
  });
  assert.deepEqual(payPeriodForMonth('2028-03-01', lagged), {
    first: '2028-02-01', last: '2028-02-29', payDate: '2028-03-30',
  });
});

test('the schedule has one payday per month and no gaps or duplicate days', () => {
  for (const cutoffDay of [1, 25, 28, 29, 30, 31]) {
    for (const payDay of [1, 25, 28, 29, 30, 31]) {
      const settings = { cycle: 'payday', cutoffDay, payDay };
      let prev;
      for (let i = 0; i < 36; i++) {
        const period = payPeriodForMonth('2026-12-17', settings, i);
        assert.equal(period.payDate.slice(0, 7), new Date(Date.UTC(2026, 11 + i, 1)).toISOString().slice(0, 7));
        assert.ok(period.first <= period.last && period.last <= period.payDate);
        assert.deepEqual(periodFor(period.first, settings), period);
        assert.deepEqual(periodFor(period.last, settings), period);
        if (prev) {
          assert.equal(period.first, addDays(prev.last, 1));
          assert.equal(periodOffset(prev.last, period.first, settings), 1);
          assert.deepEqual(periodFor(prev.first, settings, 1), period);
        }
        prev = period;
      }
    }
  }
});

test('custom paydays retain monthly PAYE and National Insurance estimates', () => {
  for (const gross of [0, 104_800, 229_757, 418_900, 525_000]) {
    assert.deepEqual(estimatePay(gross, monthly), estimatePay(gross, { cycle: 'monthly' }));
  }
});

test('both day selectors require valid integers and the pay month must exist', () => {
  for (const key of ['cutoffDay', 'payDay']) {
    for (const value of [0, 32, 1.5, '25', undefined, null]) {
      const settings = { ...monthly, [key]: value };
      assert.throws(() => periodFor('2027-01-01', settings), RangeError);
      assert.throws(() => payPeriodForMonth('2027-01-01', settings), RangeError);
      assert.throws(() => periodOffset('2027-01-01', '2027-02-01', settings), RangeError);
    }
  }
  assert.throws(() => payPeriodForMonth('2027-02-29', monthly), RangeError);
  assert.throws(() => payPeriodForMonth('2027-01-01', monthly, 1.2), RangeError);
  assert.throws(() => payPeriodForMonth('2027-01-01', { cycle: 'weekly' }), RangeError);
});
