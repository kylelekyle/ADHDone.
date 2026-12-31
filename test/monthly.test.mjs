import test from 'node:test';
import assert from 'node:assert/strict';
import { finances, freshState, monthPay, payBudget } from '../app/public/model.mjs';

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

test('December pay covers January bills once across the year boundary, independent of cutoff and payment status', () => {
  const state=planner({cycle:'payday',cutoffDay:25,payDay:31}, [
    ['2026-12-25',90000],['2026-12-26',63000],
  ]);
  state.expenses=[{date:'2026-12-18',amount:1500},{date:'2027-01-01',amount:750}];
  state.bills=[
    {id:'past',title:'Old',frequency:'monthly',date:'2026-12-31',until:'2026-12-31',amount:1200},
    {id:'rent',title:'Rent',frequency:'monthly',date:'2027-01-01',amount:30000,directDebit:1},
    {id:'end',title:'End',frequency:'monthly',date:'2027-01-31',until:'2027-01-31',amount:2300},
    {id:'skip',title:'Skip',frequency:'yearly',date:'2027-01-15',amount:675},
  ];
  state.billEvents=[{billId:'skip',date:'2027-01-15',status:'skipped'}];
  const date='2026-12-31';
  const december=monthPay(state,date);
  const before=payBudget(state,december,{now:Date.parse(date)});
  assert.equal(december.grossCents,90000);
  assert.equal(december.last,'2026-12-25');
  assert.deepEqual([before.billFirst,before.billLast],['2027-01-01','2027-01-31']);
  assert.deepEqual([before.billsDue,before.billsPaid,before.purchases,before.committed],[32300,0,1500,33800]);
  assert.equal(before.leftCents,december.netCents-33800);
  const paid=payBudget(state,december,{now:Date.parse('2027-01-01')});
  assert.equal(paid.billsPaid,30000);
  assert.equal(paid.billsDue,2300);
  assert.equal(paid.leftCents,before.leftCents);
  const period=finances(state,'2026-12-25');
  assert.equal(payBudget(state,period,{byPeriod:true}).leftCents,before.leftCents);
  const january=monthPay(state,date,1);
  const second=payBudget(state,january);
  assert.equal(january.grossCents,63000);
  assert.deepEqual([second.billFirst,second.billLast,second.committed],['2027-02-01','2027-02-28',30750]);
});

test('the last-day choice handles leap February but a fixed early payday retains calendar budgeting', () => {
  const state=planner({cycle:'payday',cutoffDay:25,payDay:31},[]);
  const date='2028-02-01';
  state.bills=[{id:'test',title:'Yearly',frequency:'yearly',date:'2028-02-29',amount:5000}];
  const january=payBudget(state,monthPay(state,date,-1));
  assert.equal(january.billLast,'2028-02-29');
  assert.equal(january.committed,5000);
  const february=monthPay(state,date);
  assert.equal(february.payDate,'2028-02-29');
  assert.equal(payBudget(state,february).billFirst,'2028-03-01');
  assert.equal(payBudget(state,february).committed,0);
  for (const payDay of [5,28,29]) {
    state.settings.payDay=payDay;
    const current=payBudget(state,monthPay(state,date));
    assert.equal(current.billFirst,date);
    assert.equal(current.committed,5000);
  }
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
