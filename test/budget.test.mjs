import test from 'node:test';
import assert from 'node:assert/strict';
import { changeState, freshState, monthPay } from '../app/public/model.mjs';
import { addDays } from '../app/public/pay.mjs';
import { estimatePay } from '../app/public/tax.mjs';
import { earningsHistory, extraShift, financeData, fundedBudget, fundingPeriod, potBalance, spendingPlan, subscriptionSummary } from '../app/public/budget.mjs';

const today = '2027-01-06';
const now = Date.parse(today);
function planner(settings = {}) {
  const state = freshState();
  Object.assign(state.settings, {cycle:'payday',cutoffDay:25,payDay:31,rateCents:1500}, settings);
  state.shifts.push({id:'base',date:'2026-12-20',kind:'holiday',leaveCents:95000});
  return state;
}
let index = 0;
const mutate = (s, cmd) => changeState(s,cmd,()=>'item-'+(++index),now);
const finance = (s, action, data, id) => mutate(s,{type:'finance',action,id,data});
const current = s => spendingPlan(s,today,0,now);

test('payday is independent of shift cutoff and handles year and leap boundaries', () => {
  const {settings} = planner();
  const dec = fundingPeriod(settings,'2027-01-30');
  assert.deepEqual(dec,{first:'2026-11-26',last:'2026-12-25',payDate:'2026-12-31',nextPayDate:'2027-01-31'});
  assert.equal(fundingPeriod(settings,'2027-01-31').payDate,dec.nextPayDate);
  assert.equal(fundingPeriod(settings,'2028-02-28').nextPayDate,'2028-02-29');
  assert.equal(fundingPeriod(settings,'2028-02-29').nextPayDate,'2028-03-31');
  settings.payDay = 5;
  assert.deepEqual(fundingPeriod(settings,'2027-01-05'),
    {first:'2026-11-26',last:'2026-12-25',payDate:'2027-01-05',nextPayDate:'2027-02-05'});
});

test('regular and custom cycles have adjacent budgets with no missing days', () => {
  for (const cycle of ['weekly','fortnightly','fourweekly','monthly','custom','payday']) {
    const s = planner({cycle,cycleDays:5,monthStart:31});
    for (const date of ['2028-02-20','2028-02-28','2028-02-29','2028-03-01']) {
      const a = spendingPlan(s,date);
      const b = spendingPlan(s,date,1);
      assert.ok(a.first<=date && date<=a.last);
      assert.equal(b.first,addDays(a.last,1));
      assert.equal(b.billFirst,addDays(a.billLast,1));
      assert.equal(spendingPlan(s,b.first).first,b.first);
    }
  }
});

test('spending counts payday through the day before the next payday and reserves January bills exactly once', () => {
  const s = planner();
  s.expenses = [
    {amount:600,date:'2026-12-30'}, {amount:100,date:'2026-12-31',category:'Groceries'},
    {amount:500,date:'2027-01-01'}, {amount:300,date:'2027-01-30',category:'Groceries'},
    {amount:840,date:'2027-01-31',category:'Takeaways'},
  ];
  s.bills = [
    {id:'rent',title:'Rent',amount:65000,date:'2027-01-01',frequency:'monthly',directDebit:1},
    {id:'last',title:'Gym',amount:2000,date:'2027-01-31',frequency:'yearly'},
    {id:'skip',title:'Pause',amount:2000,date:'2027-01-15',frequency:'monthly'},
  ];
  s.billEvents = [{billId:'skip',date:'2027-01-15',status:'skipped'}];
  const p = current(s);
  assert.equal(p.incomeCents,95000);
  assert.equal(p.purchases,900);
  assert.equal(p.billsPaid,65000);
  assert.equal(p.billsDue,2000);
  assert.equal(p.leftCents,27100);
  assert.equal(p.days,25);
  assert.equal(p.dailyCents,1084);
  assert.deepEqual(p.breakdown.map(c=>[c.category,c.amount]),[['Other',500],['Groceries',400]]);
  assert.equal(fundedBudget(s,monthPay(s,'2026-12-31'),now).leftCents,p.leftCents);
  const next = spendingPlan(s,today,1,now);
  assert.equal(next.purchases,840);
  assert.equal(next.billsDue,67000);
  assert.equal(next.dailyCents,0);
});

test('expense categories persist through edits and invalid choices are rejected', () => {
  const add = {type:'save',collection:'expenses',data:{title:'Food',amount:218,date:today,category:'Groceries'}};
  const state = mutate(planner(),add);
  const changed = mutate(state,{...add,id:state.expenses[0].id,data:{...add.data,amount:300,category:undefined}});
  assert.equal(current(changed).breakdown[0].category,'Groceries');
  assert.throws(()=>mutate(state,{...add,data:{...add.data,category:'bad'}}),RangeError);
});

test('actual pay overrides estimates, including a zero, and can be corrected or removed', () => {
  const date = '2026-12-31';
  const s = finance(planner(),'slip',{date,netCents:90001,grossCents:97000});
  const id = financeData(s).payslips[0].id;
  assert.equal(current(s).incomeCents,90001);
  assert.equal(current(s).dailyCents,3600);
  assert.equal(current(s).pay.netCents,95000);
  const year = earningsHistory(s,2026);
  assert.equal(year.netCents,90001);
  assert.equal(year.grossCents,97000);
  assert.equal(year.months[11].estimatedNet,95000);
  assert.equal(year.months[11].pays[0].actual.id,id);
  assert.throws(()=>finance(s,'slip',{date,netCents:90001}),/already/);
  assert.throws(()=>finance(s,'slip',{date:'2026-12-25',netCents:100}),/payday/);
  assert.throws(()=>finance(s,'slip',{date:'2027-01-31',netCents:100}),/past date/);
  assert.throws(()=>finance(s,'slip',{date,netCents:-1},id),RangeError);
  const edited = finance(s,'slip',{date,netCents:0},id);
  assert.equal(current(edited).incomeCents,0);
  const removed = finance(edited,'removeSlip',undefined,id);
  assert.equal(current(removed).incomeCents,95000);
  assert.equal(current(s).incomeCents,90001);
});

test('history groups by payday, keeps older receipts editable and flags changed schedules', () => {
  let s = planner({payDay:5});
  s = finance(s,'slip',{date:'2027-01-05',netCents:93001});
  assert.equal(earningsHistory(s,2026).netCents,0);
  assert.equal(earningsHistory(s,2027).months[0].estimatedNet,95000);
  assert.equal(earningsHistory(s,2027).netCents,93001);
  const changed = mutate(s,{type:'payDates',data:{payDay:31,cutoffDay:25}});
  assert.equal(earningsHistory(changed,2027).unmatched.length,1);
  assert.equal(earningsHistory(changed,2027).netCents,0);
  assert.equal(current(changed).incomeCents,95000);
});

test('savings opening balances avoid a double deduction, and transfers belong only to their own budget', () => {
  let s = finance(planner(),'pot',{title:'Trip',goalCents:55000,openingCents:1000});
  const pot = financeData(s).pots[0], potId = pot.id;
  assert.equal(current(s).savedCents,0);
  s = finance(s,'transfer',{date:'2026-12-30',amount:4000,potId});
  s = finance(s,'transfer',{date:'2026-12-31',amount:8000,potId});
  s = finance(s,'transfer',{date:today,amount:-3500,potId});
  assert.equal(potBalance(s,pot),9500);
  assert.equal(current(s).savedCents,4500);
  assert.equal(current(s).leftCents,90500);
  assert.equal(spendingPlan(s,today,-1).savedCents,4000);
  const id = financeData(s).transfers.at(-1).id;
  s = finance(s,'transfer',{date:today,amount:-5000,potId},id);
  assert.equal(potBalance(s,pot),8000);
  s = finance(s,'removeTransfer',undefined,id);
  assert.equal(potBalance(s,pot),13000);
  s = finance(s,'archive',undefined,potId);
  assert.equal(current(s).savedCents,8000);
  assert.throws(()=>finance(s,'transfer',{date:today,amount:500,potId}),/Restore/);
  assert.equal(financeData(finance(s,'restore',undefined,potId)).pots[0].archived,false);
});

test('withdrawal guards protect every dated balance including after backdated edits', () => {
  let s = finance(planner(),'pot',{title:'Buffer',goalCents:10000});
  const potId = financeData(s).pots[0].id;
  const deposit = {date:'2027-01-03',amount:1000,potId};
  s = finance(s,'transfer',deposit);
  const id = financeData(s).transfers[0].id;
  s = finance(s,'transfer',{date:today,amount:-800,potId});
  assert.throws(()=>finance(s,'transfer',{...deposit,amount:-1,date:'2027-01-02'}),/short/);
  assert.throws(()=>finance(s,'transfer',{...deposit,amount:300},id),/short/);
  assert.throws(()=>finance(s,'removeTransfer',undefined,id),/short/);
  assert.throws(()=>finance(s,'transfer',{...deposit,amount:0}),RangeError);
  assert.throws(()=>finance(s,'pot',{title:'buffer',goalCents:900}),/different/);
  assert.throws(()=>finance(s,'pot',{title:'',goalCents:900}),RangeError);
});

test('subscriptions link to existing bills or create exactly one, respect overrides and stop warning after payment', () => {
  let s = planner();
  s.bills = [{id:'music',title:'Music',amount:500,date:'2027-01-07',frequency:'monthly'}];
  const before = current(s).leftCents;
  s = finance(s,'subscription',{billId:'music',days:3});
  assert.equal(current(s).leftCents,before);
  s = finance(s,'subscription',{bill:{title:'TV',date:'2027-01-08',amount:8000,frequency:'yearly'},days:0});
  assert.equal(current(s).leftCents,before-8000);
  assert.equal(s.bills.length,2);
  s = mutate(s,{type:'bill',action:'status',id:'music',date:'2027-02-07',data:{status:'skipped'}});
  s = mutate(s,{type:'bill',action:'amount',id:'music',date:'2027-01-07',data:{amount:700}});
  const report = subscriptionSummary(s,today,now);
  assert.equal(report.monthCents,8700);
  assert.equal(report.yearCents,13700);
  assert.deepEqual(report.rows.map(b=>b.warning),[true,false]);
  assert.equal(report.rows[0].next.amount,700);
  s = mutate(s,{type:'bill',action:'status',id:'music',date:'2027-01-07',data:{status:'paid'}});
  assert.equal(subscriptionSummary(s,today,now).rows[1].next.date,'2027-03-07');
  const remaining = finance(s,'untrack',undefined,'music');
  assert.equal(subscriptionSummary(remaining,today,now).rows.length,1);
  assert.equal(current(remaining).leftCents,current(s).leftCents);
  assert.throws(()=>finance(s,'subscription',{billId:'missing',days:3}),RangeError);
  assert.throws(()=>finance(s,'subscription',{billId:'music',days:999}),RangeError);
});

test('next annual renewal warning crosses year boundaries and ignores auto-paid items', () => {
  const s = finance(planner(),'subscription',{bill:{title:'Secure storage',date:'2026-12-31',amount:6000,frequency:'yearly',directDebit:true},days:7});
  const at = date => subscriptionSummary(s,date,Date.parse(date)).rows[0];
  assert.equal(at('2026-12-30').warning,true);
  assert.equal(at('2026-12-31').next.date,'2027-12-31');
  assert.equal(at('2026-12-31').warning,false);
});

test('extra shift compares the full period before and after, applying automatic breaks and enhanced pay', () => {
  const s = planner();
  const shift = {date:'2026-12-21',start:'19:00',end:'04:00',rateCents:2000,ratePercent:150,premiumAfter:360};
  const r = extraShift(s,shift);
  assert.equal(r.payDate,'2026-12-31');
  assert.equal(r.breakMinutes,30);
  assert.equal(r.grossCents,19500);
  assert.equal(r.netCents,estimatePay(114500,s.settings).netCents-95000);
  assert.ok(r.netCents<r.grossCents);
  assert.equal(r.netCents+r.niCents+r.taxCents,r.grossCents);
  assert.equal(extraShift(s,{...shift,breakMinutes:0}).breakMinutes,0);
  assert.equal(extraShift(s,{...shift,start:'23:00'}).breakMinutes,30);
  assert.equal(s.shifts.length,1);
});
