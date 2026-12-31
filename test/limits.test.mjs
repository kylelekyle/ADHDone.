import test from 'node:test';
import assert from 'node:assert/strict';
import { changeState, freshState, monthPay } from '../app/public/model.mjs';
import { earningsHistory, fundedBudget, fundingPeriod, spendingPlan } from '../app/public/budget.mjs';

const now = Date.parse('2028-04-04T14:00Z');
const jan = '2027-12-31', feb = '2028-01-31', mar = '2028-02-29', apr = '2028-03-31';
let serial=0;
const mutate = (s,c) => changeState(s,c,()=>String(++serial),now);
const set = (s,action,data) => mutate(s,{type:'finance',action,data});
const budget = (s,date,openingCents,rollover=false) => set(s,'budget',{date,openingCents,rollover});
const category = (s,date,limitCents,category='Groceries') => set(s,'category',{date,category,limitCents});
const plan = (s,date) => spendingPlan(s,date,0,now);
function planner(settings={}) {
  const s=freshState();
  Object.assign(s.settings,{cycle:'payday',payDay:31,cutoffDay:25,...settings});
  return s;
}

test('category budgets start on the selected payday, continue and can be removed without editing history',()=>{
  const state=planner();
  state.expenses=[
    {amount:1800,date:'2027-12-30',category:'Groceries'},
    {amount:5000,date:jan,category:'Groceries'},
    {amount:900,date:'2028-01-30',category:'Groceries'},
    {amount:3200,date:feb,category:'Groceries'},
    {amount:270,date:feb},
  ];
  state.bills=[{id:'veg',title:'Veg box',frequency:'monthly',date:'2028-01-01',category:'Groceries',amount:2000}];
  const original=plan(state,jan);
  let s=category(state,jan,10000);
  s=category(s,jan,8000,'Entertainment');
  assert.equal(plan(s,'2027-12-30').breakdown[0].limitCents,null);
  const first=plan(s,'2028-01-15');
  assert.deepEqual(first.breakdown.map(r=>[r.category,r.amount,r.limitCents,r.remainingCents]),[
    ['Groceries',5900,10000,4100], ['Entertainment',0,8000,8000],
  ]);
  assert.equal(first.leftCents,original.leftCents);
  assert.equal(first.leftCents,-7900);
  assert.equal(plan(s,feb).breakdown[0].remainingCents,6800);
  assert.equal(plan(s,feb).breakdown[1].category,'Other');
  s=category(s,feb,3000);
  assert.equal(plan(s,feb).breakdown[0].remainingCents,-200);
  s=category(s,mar,null);
  assert.deepEqual(plan(s,mar).breakdown.map(c=>c.category),['Entertainment']);
  assert.equal(plan(s,jan).breakdown[0].limitCents,10000);
  assert.equal(plan(s,feb).breakdown[0].limitCents,3000);
  assert.equal(state.settings.finance,undefined);
});

test('one opening amount replaces estimated and actual pay without altering payslip history',()=>{
  let s=planner();
  s.shifts=[{id:'work',kind:'holiday',date:'2027-12-02',leaveCents:38000}];
  s.expenses=[{amount:3050,date:'2028-01-15',category:'Health'}];
  s=budget(s,jan,56800);
  assert.equal(plan(s,jan).incomeCents,38000);
  assert.equal(plan(s,jan).leftCents,53750);
  s=set(s,'slip',{date:jan,netCents:41800});
  const p=plan(s,'2028-01-13');
  assert.equal(p.actual.netCents,41800);
  assert.equal(p.availableCents,56800);
  assert.equal(p.dailyCents,Math.floor(53750/18));
  assert.equal(fundedBudget(s,monthPay(s,jan),now).leftCents,p.leftCents);
  assert.equal(earningsHistory(s,2027).netCents,41800);
  assert.equal(plan(s,feb).openingCents,null);
  assert.equal(plan(s,feb).availableCents,0);
  assert.equal(plan(budget(s,jan,0),jan).leftCents,-3050);
  const cleared=budget(s,jan,null);
  assert.equal(plan(cleared,jan).leftCents,38750);
  assert.equal(plan(s,jan).openingCents,56800);
});

test('carry counts all following-month bills including next payday, other spending, savings and corrections once',()=>{
  let s=planner();
  for (const date of [jan,feb,mar,apr]) s=set(s,'slip',{date,netCents:100000});
  s.expenses=[{amount:1535,date:'2028-01-30'},{amount:1500,date:feb}];
  s.bills=[
    {id:'gas',title:'Energy',date:'2028-01-31',frequency:'monthly',variable:1,amount:12300},
    {id:'car',title:'Car',date:'2028-01-08',frequency:'monthly',amount:40000,directDebit:1},
  ];
  s.billEvents=[{id:'e',billId:'gas',date:feb,status:'paid',amount:12857},{id:'f',billId:'car',date:'2028-02-08',status:'skipped'}];
  s=set(s,'pot',{title:'Trip',goalCents:50000,openingCents:2000});
  const potId=s.settings.finance.pots[0].id;
  s=set(s,'transfer',{potId,date:'2028-01-01',amount:5000});
  s=set(s,'transfer',{potId,date:feb,amount:-1000});
  assert.equal(plan(s,feb).carryCents,0);
  s=budget(s,jan,null,true);
  const a=plan(s,jan), b=plan(s,feb), c=plan(s,mar);
  assert.equal(a.carryCents,0);
  assert.equal(a.leftCents,100000-1535-12857-40000-5000);
  assert.equal(b.carryCents,a.leftCents);
  assert.equal(b.availableCents,100000+a.leftCents);
  assert.equal(b.leftCents,b.availableCents-1500-12300+1000);
  assert.equal(c.carryCents,b.leftCents);
  const revised=mutate(s,{type:'bill',action:'status',id:'gas',date:mar,data:{status:'skipped'}});
  assert.equal(plan(revised,mar).carryCents,b.leftCents+12300);
  assert.equal(plan(s,mar).carryCents,b.leftCents);
  const stopped=budget(s,feb,null,false);
  assert.equal(plan(stopped,feb).carryCents,a.leftCents);
  assert.equal(plan(stopped,mar).carryCents,0);
  assert.equal(plan(stopped,apr).carryCents,0);
});

test('a zero opening resets carry, shortages do not become debt, and clearing a reset restores the chain',()=>{
  let s=planner();
  s=budget(s,jan,10000,true);
  s=budget(s,feb,0,true);
  s.expenses=[{amount:3000,date:feb}];
  s=set(s,'slip',{date:mar,netCents:40000});
  assert.equal(plan(s,feb).carryCents,0);
  assert.equal(plan(s,feb).leftCents,-3000);
  assert.equal(plan(s,mar).carryCents,0);
  assert.equal(plan(s,apr).carryCents,40000);
  s=budget(s,feb,null,true);
  assert.equal(plan(s,apr).carryCents,47000);
});

test('rollover starts from the chosen payday for short, variable and delayed cycles',()=>{
  for (const settings of [{cycle:'weekly'},{cycle:'custom',cycleDays:1},{cycle:'monthly',monthStart:31},{cycle:'payday',payDay:5}]){
    const s=planner(settings);
    const prior=fundingPeriod(s.settings,'2028-01-08',-1);
    const first=prior.nextPayDate;
    const next=fundingPeriod(s.settings,first).nextPayDate;
    const final=fundingPeriod(s.settings,next).nextPayDate;
    let changed=budget(s,prior.payDate,60000);
    changed=set(changed,'slip',{date:first,netCents:41700});
    changed=budget(changed,first,null,true);
    assert.equal(plan(changed,first).carryCents,0);
    assert.equal(plan(changed,next).carryCents,41700);
    assert.equal(plan(changed,final).carryCents,41700);
    changed=budget(changed,next,null,false);
    assert.equal(plan(changed,final).carryCents,0);
  }
});

test('budget changes validate dates, categories and amounts, and preserve unrelated settings',()=>{
  const source=planner();
  source.settings.finance={extra:{preserve:true}};
  for(const date of ['2028-01-01','2028-02-30','not-a-date',undefined]) {
    assert.throws(()=>category(source,date,100),RangeError);
    assert.throws(()=>budget(source,date,100),RangeError);
  }
  for (const amount of [-1,0.5,Number.NaN,Infinity,'300',undefined,100000001]) {
    assert.throws(()=>category(source,jan,amount),RangeError);
    assert.throws(()=>budget(source,jan,amount),RangeError);
  }
  assert.throws(()=>category(source,jan,0),RangeError);
  assert.throws(()=>category(source,jan,100,'Unknown'),RangeError);
  assert.throws(()=>budget(source,jan,100,'true'),RangeError);
  let s=category(budget(source,jan,1000,true),jan,20000);
  s=set(s,'pot',{title:'Savings',goalCents:50000});
  s=mutate(s,{type:'settings',data:{...s.settings,name:'Test'}});
  assert.deepEqual(s.settings.finance.extra,{preserve:true});
  assert.equal(plan(s,feb).carryCents,1000);
  assert.equal(plan(s,feb).breakdown[0].limitCents,20000);
});
