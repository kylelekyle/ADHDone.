import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { billsBetween, changeBill, firstUnpaidBill, nextBillDate } from '../app/public/bills.mjs';
import { changeState, finances, freshState, spendingBetween } from '../app/public/model.mjs';

const base = {title:'Water', amount:2400, date:'2024-01-31', frequency:'monthly'};
const change = (state, command) => changeBill(state, {type:'bill', ...command}, randomUUID);
const add = (data = {}, state = {}) => change(state, {action:'add', data:{...base, ...data}});
const update = (state, action, date, data) =>
  change(state, {id:state.bills.at(-1).id, action, date, data});
const dates = (state, start, end) => billsBetween(state, start, end).map(row => row.date);

test('calendar recurrences clip short months without losing their original day', () => {
  assert.deepEqual(billsBetween({}, '2024-01-01', '2024-12-31'), []);
  assert.deepEqual(dates(add(), '2024-01-01', '2024-05-31'),
    ['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30', '2024-05-31']);
  assert.deepEqual(dates(add({frequency:'quarterly'}), '2024-02-01', '2024-10-31'),
    ['2024-04-30', '2024-07-31', '2024-10-31']);
  const leap = add({date:'2024-02-29', frequency:'yearly'});
  assert.deepEqual(dates(leap, '2024-03-01', '2028-03-01'),
    ['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
});

test('month-end is distinct from a fixed day, including a quarterly bill', () => {
  const data = {date:'2025-02-28'};
  assert.deepEqual(dates(add(data), data.date, '2025-04-30'), [data.date,'2025-03-28','2025-04-28']);
  assert.deepEqual(dates(add({...data,monthEnd:true}), data.date, '2025-04-30'),
    [data.date,'2025-03-31','2025-04-30']);
  assert.deepEqual(dates(add({...data,frequency:'quarterly',monthEnd:true}), data.date, '2025-11-30'),
    [data.date,'2025-05-31','2025-08-31','2025-11-30']);
});

test('fixed weeks use calendar days across clock changes and include the final payment', () => {
  const date = '2025-03-23', until = '2025-04-20';
  for (const [frequency, expected] of [
    ['weekly', [date, '2025-03-30', '2025-04-06', '2025-04-13', until]],
    ['fortnightly', [date, '2025-04-06', until]],
    ['fourweekly', [date, until]],
  ]) {
    const state = add({frequency, date, until});
    assert.deepEqual(dates(state, '2024-01-01', '2027-01-01'), expected);
    const [bill] = state.bills;
    assert.equal(nextBillDate(bill, '2025-03-24'), expected[1]);
    assert.equal(nextBillDate(bill, until), until);
    assert.equal(nextBillDate(bill, '2025-04-21'), null);
    assert.deepEqual(dates(state, until, until), [until]);
  }
});

test('distant windows support indefinite bills up to the final planner date', () => {
  const state = add({date:'2000-01-31'});
  const [bill] = state.bills;
  assert.equal(nextBillDate(bill, '1999-12-27'), '2000-01-31');
  assert.equal(nextBillDate(bill, '2099-02-01'), '2099-02-28');
  assert.equal(nextBillDate(bill, '2099-03-01'), '2099-03-31');
  assert.equal(nextBillDate(bill, '2100-01-01'), null);
  assert.deepEqual(dates(state, '2099-12-30', '2100-01-03'), ['2099-12-31']);
  assert.deepEqual(dates(state, '2100-01-01', '2100-01-03'), []);
});

test('marking one bill paid, unpaid or skipped never duplicates expenses or changes other payments', () => {
  const first = add({title:' Water '}, add({title:'Broadband'}));
  const date = base.date;
  let state = update(first, 'amount', date, {amount:1700});
  state = update(state, 'status', date, {status:'paid'});
  state = update(state, 'status', date, {status:'paid'});
  assert.equal(state.billEvents.length, 1);
  assert.deepEqual(billsBetween(state, date, '2024-02-29').map(b => [b.title,b.status,b.amount]), [
    ['Broadband','due',2400], ['Water','paid',1700], ['Broadband','due',2400], ['Water','due',2400],
  ]);
  assert.equal(state.expenses, undefined);
  assert.throws(() => update(state, 'status', date, {status:'skipped'}), RangeError);
  assert.throws(() => update(state, 'amount', date, {amount:1}), RangeError);
  state = update(state, 'status', date, {status:'due'});
  state = update(state, 'status', date, {status:'skipped'});
  assert.equal(state.billEvents[0].amount, 1700);
  assert.equal(billsBetween(state, date, date)[1].status, 'skipped');
  state = update(state, 'amount', date, {amount:null});
  state = update(state, 'status', date, {status:'due'});
  assert.deepEqual(state, first);
});

test('changing a clipped payment and those after it keeps the original day and all earlier history', () => {
  let state = update(add(), 'status', base.date, {status:'paid'});
  state = update(state, 'status', '2024-04-30', {status:'skipped'});
  const old = structuredClone(state);
  const changed = update(state, 'edit', '2024-02-29', {...base,date:'2024-02-29',amount:3900});
  assert.equal(changed.bills.at(-1).id, old.bills[0].id);
  assert.deepEqual(billsBetween(changed, base.date, '2024-04-30').map(b => [b.date,b.amount,b.status]), [
    [base.date,2400,'paid'], ['2024-02-29',3900,'due'], ['2024-03-31',3900,'due'], ['2024-04-30',3900,'skipped'],
  ]);
  assert.deepEqual(state, old);
});

test('moving a bill earlier or later preserves previous payments and removes orphaned amounts', () => {
  let state = update(add(), 'amount', '2024-02-29', {amount:2700});
  state = update(state, 'amount', '2024-04-30', {amount:2100});
  assert.throws(() => update(state, 'edit', '2024-03-31', {...base,date:'2024-02-29'}), RangeError);
  for (const date of ['2024-03-02','2024-04-02']) {
    const moved = update(state, 'edit', '2024-03-31', {...base,date,frequency:'weekly',until:date});
    assert.deepEqual(dates(moved, base.date, '2024-06-30'), [base.date,'2024-02-29',date]);
    assert.deepEqual(moved.billEvents.map(e => e.amount), [2700]);
    assert.equal(billsBetween(moved,'2024-02-29','2024-02-29')[0].amount, 2700);
  }
});

test('stopping removes this and future dates while protecting any recorded payments', () => {
  const paid = update(add(), 'status', '2024-02-29', {status:'paid'});
  for (const date of [base.date, '2024-02-29']) {
    assert.throws(() => update(paid, 'stop', date), RangeError);
    assert.throws(() => update(paid, 'edit', date, {...base, date}), RangeError);
  }
  const stopped = update(paid, 'stop', '2024-03-31');
  assert.deepEqual(dates(stopped, base.date, '2025-02-28'), [base.date,'2024-02-29']);
  assert.deepEqual(stopped.billEvents, paid.billEvents);
  const removed = update(add(), 'stop', base.date);
  assert.deepEqual(removed, {bills:[], billEvents:[]});
});

test('invalid dates, options, amounts and off-schedule operations are rejected', () => {
  for (const data of [
    {date:'1999-12-31'}, {date:'2025-02-29'}, {date:'2100-01-01'}, {until:'2024-01-30'},
    {frequency:'daily'}, {frequency:'toString'}, {monthEnd:true,date:'2024-02-15'},
    {monthEnd:true,frequency:'weekly'}, {phone:true}, {phone:'yes'}, {amount:0}, {amount:12.34},
    {amount:100_000_001}, {title:' '}, {title:'a'.repeat(81)}, {title:'A\nB'},
  ]) assert.throws(() => add(data), RangeError);
  const state = add({phone:true},{push:true});
  assert.equal(state.bills[0].phone, 1);
  for (const action of ['edit','status','amount','stop']) {
    assert.throws(() => update(state, action, '2024-02-12', {...base, status:'paid'}), RangeError);
  }
  assert.throws(() => update(state, 'status', base.date, {status:'pending'}), RangeError);
  assert.throws(() => update(state, 'amount', base.date, {amount:-1}), RangeError);
});

const apply = (state, command) => changeState(state, command, randomUUID, Date.parse('2026-08-17T12:00Z'));

test('month spending reserves outstanding bills once and excludes skipped dates', () => {
  const date = '2026-08-31';
  const expense = {title:'Groceries', date, amount:1200};
  let state = apply(freshState(), {type:'save', collection:'expenses', data:expense});
  state = apply(state, {type:'bill', action:'add', data:{...base, date}});
  const id = state.bills[0].id;
  const mark = status => { state = apply(state, {type:'bill', action:'status', id, date, data:{status}}); };
  function totals() {
    const {purchases, billsPaid, billsDue, spent, committed} = spendingBetween(state, '2026-08-01', date);
    return {purchases, billsPaid, billsDue, spent, committed};
  }
  const due = {purchases:1200, billsPaid:0, billsDue:2400, spent:1200, committed:3600};
  assert.deepEqual(totals(), due);
  mark('paid');
  assert.deepEqual(totals(), {...due, billsPaid:2400, billsDue:0, spent:3600});
  assert.equal(state.expenses.length, 1);
  assert.equal(spendingBetween(state, '2026-09-01', '2026-09-30').billsDue, 2400);
  mark('due');
  assert.deepEqual(totals(), due);
  mark('skipped');
  assert.deepEqual(totals(), {...due, billsDue:0, committed:1200});
  mark('due');
  assert.deepEqual(totals(), due);
});

test('custom monthly cutoffs and fixed-day pay periods count each due date once', () => {
  const payday = apply(freshState(), {type:'payDates', data:{cutoffDay:25, payDay:31}});
  let state = add({date:'2026-08-25', amount:1775}, payday);
  state = add({date:'2026-08-26', amount:4200}, state);
  const first = finances(state,'2026-08-25');
  assert.deepEqual([first.first, first.last, first.committed], ['2026-07-26','2026-08-25',1775]);
  const next = () => finances(state,'2026-08-25',1);
  assert.deepEqual(next().bills.map(b => b.date), ['2026-08-26','2026-09-25']);
  assert.equal(next().committed, 5975);
  state = update(state, 'status', '2026-08-26', {status:'paid'});
  assert.equal(next().committed, 5975);
  assert.equal(next().spent, 4200);
  assert.equal(next().billsDue, 1775);
  state = update(state, 'status', '2026-08-26', {status:'due'});
  state = update(state, 'status', '2026-08-26', {status:'skipped'});
  assert.equal(next().committed, 1775);
  state = update(state, 'status', '2026-08-26', {status:'due'});
  assert.equal(next().committed, 5975);
  state = apply(state, {type:'settings', data:{...state.settings,cycle:'custom',anchor:'2026-08-26',cycleDays:10}});
  assert.equal(finances(state, '2026-08-26', -1).committed, 1775);
  assert.equal(finances(state, '2026-08-26').committed, 4200);
  assert.equal(finances(state, '2026-08-26', 1).committed, 0);
});

test('ordinary entry commands cannot modify internal bill schedules or events', () => {
  const state = update(add({},freshState()), 'status', base.date, {status:'paid'});
  const before = structuredClone(state);
  for (const collection of ['bills','billEvents']) {
    const [row] = state[collection];
    assert.throws(() => apply(state, {type:'save', collection, data:base}), RangeError);
    assert.throws(() => apply(state, {type:'save', collection, id:row.id, data:base}), RangeError);
    assert.throws(() => apply(state, {type:'delete', collection, id:row.id}), RangeError);
  }
  assert.deepEqual(state, before);
});

const midnight = Date.parse('2026-06-30T23:00:00Z'); // 1 July in London
const debit = {...base, date:'2026-07-01', directDebit:true};
const debitChange = (state, action, date, data, now = midnight) =>
  changeState(state, {type:'bill', action, id:state.bills.at(-1).id, date, data}, randomUUID, now);
const july = (state, now = midnight) => billsBetween(state, debit.date, debit.date, now)[0];

test('direct debits roll over at local midnight without payments being written or charges duplicated', () => {
  const state = add({...debit,phone:true}, {...freshState(), settings:{zone:'Europe/London'}});
  assert.deepEqual([state.bills[0].directDebit, state.bills[0].phone], [1, 0]);
  const before = structuredClone(state);
  assert.equal(july(state, midnight - 1).status, 'due');
  assert.equal(july(state, midnight - 1).autoPaid, false);
  assert.equal(july(state).status, 'paid');
  assert.equal(july(state).autoPaid, true);
  const gmt = {...state, settings:{zone:'Etc/GMT'}};
  assert.equal(july(gmt).status, 'due');
  assert.equal(july(gmt, midnight + 3600000).status, 'paid');
  assert.equal(firstUnpaidBill(state, midnight - 1).date, debit.date);
  assert.equal(firstUnpaidBill(state, midnight).date, '2026-08-01');
  assert.deepEqual(state, before);
});

test('a missed direct debit stays unpaid through corrections until automatic tracking is restored', () => {
  let state = add(debit, {...freshState(), settings:{zone:'Europe/London'}});
  state = debitChange(state, 'amount', debit.date, {amount:3100}, midnight - 1);
  assert.equal(july(state).autoPaid, true);
  assert.equal(july(state).amount, 3100);
  state = debitChange(state, 'status', debit.date, {status:'due'});
  state = debitChange(state, 'amount', debit.date, {amount:3200});
  state = JSON.parse(JSON.stringify(state));
  const later = Date.parse('2026-09-20T12:00Z');
  assert.equal(july(state, later).status, 'due');
  assert.equal(july(state, later).autoPaid, false);
  assert.deepEqual(firstUnpaidBill(state, later), july(state, later));
  state = debitChange(state, 'status', debit.date, {status:'auto'}, later);
  assert.equal(july(state, later).autoPaid, true);
  assert.equal(july(state, later).amount, 3200);
  assert.equal(firstUnpaidBill(state, later).date, '2026-10-01');
  state = debitChange(state, 'amount', debit.date, {amount:null}, later);
  assert.deepEqual(state.billEvents, []);
});

test('prepayments and skips override automatic status, and undoing in advance restores the due-date rule', () => {
  let state = add(debit, {...freshState(), settings:{zone:'Europe/London'}});
  const mark = (status, now) => { state = debitChange(state, 'status', debit.date, {status}, now); };
  mark('paid', midnight - 1);
  assert.equal(july(state, midnight - 1).status, 'paid');
  assert.equal(july(state).autoPaid, false);
  mark('due', midnight - 1);
  assert.equal(july(state, midnight - 1).status, 'due');
  assert.equal(july(state).autoPaid, true);
  mark('skipped', midnight - 1);
  assert.equal(july(state).status, 'skipped');
  assert.equal(firstUnpaidBill(state, midnight - 1).date, '2026-08-01');
  mark('auto', midnight);
  assert.equal(july(state).autoPaid, true);
  assert.deepEqual(state.billEvents, []);
});

test('a schedule edit keeps prior direct debit dates and exceptions on the historical segment', () => {
  let state = add(debit, {...freshState(), settings:{zone:'Europe/London'}});
  state = debitChange(state, 'status', debit.date, {status:'due'});
  state = debitChange(state, 'edit', '2026-08-01', {...base,date:'2026-08-01',amount:3400});
  assert.equal(state.bills.at(-1).directDebit, 1);
  state = debitChange(state, 'edit', '2026-09-01', {...base,date:'2026-09-01',directDebit:false});
  const later = Date.parse('2026-12-01T12:00Z');
  const rows = billsBetween(state, debit.date, '2026-09-30', later);
  assert.deepEqual(rows.map(b => [b.directDebit,b.amount,b.status,b.autoPaid]), [
    [1,2400,'due',false], [1,3400,'paid',true], [0,2400,'due',false],
  ]);
  assert.deepEqual(firstUnpaidBill(state, later), rows[0]);
});

test('old bills remain manual and the next unpaid lookup skips settled and expired schedules', () => {
  const old = add(base);
  delete old.bills[0].directDebit;
  assert.equal(firstUnpaidBill(old, midnight).directDebit, 0);
  assert.equal(firstUnpaidBill(old, midnight).date, base.date);
  assert.throws(() => update(old,'status',base.date,{status:'auto'}), RangeError);
  for (const directDebit of [null,'false',2,{}]) assert.throws(() => add({directDebit}), RangeError);
  const ended = add({date:'2000-01-01', frequency:'weekly',directDebit:1,until:'2026-01-01'}, freshState());
  assert.equal(firstUnpaidBill(ended, midnight), undefined);
  let state = add({...debit, title:'Broadband'}, ended);
  state = add({...debit, title:'Apples'}, state);
  assert.equal(firstUnpaidBill(state, midnight - 1).title, 'Apples');
  state = debitChange(state, 'status', debit.date, {status:'paid'}, midnight - 1);
  assert.equal(firstUnpaidBill(state, midnight - 1).title, 'Broadband');
});
