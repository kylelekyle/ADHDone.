import test from 'node:test';
import assert from 'node:assert/strict';
import { changeState, freshState, spendingBetween } from '../app/public/model.mjs';
import { billsBetween, changeBill, firstUnpaidBill, nextBillDate } from '../app/public/bills.mjs';
import { changeExpense, suggestedCategory } from '../app/public/expense.mjs';
import { subscriptionSummary } from '../app/public/budget.mjs';

const now = Date.parse('2027-01-10T12:00Z');
let serial = 0;
const makeId = () => String(++serial);
const date = '2027-01-10';
const entry = {date, amount:1299, title:'Stream', category:'Leisure'};
const monthly = {...entry, bill:true, frequency:'monthly'};
const save = (state, data, id) => changeExpense(state,{type:'expense',action:'save',data,id},makeId,now);
const undo = state => changeExpense(state,{type:'expense',action:'undo',id:state.settings.expenseUndo.id},makeId,now+1000);
const month = state => spendingBetween(state,'2027-01-01','2027-01-31',{now});

test('an amount and date suffice for a purchase and repeated purchases undo together',()=>{
  const fresh=freshState();
  const plain=save(fresh,{date,amount:25});
  assert.equal(plain.expenses[0].title,'Expense');
  assert.equal(plain.expenses[0].category,'Other');
  assert.equal(plain.expenses[0].createdMs,now);
  assert.deepEqual(undo(plain),fresh);
  const repeats=save(fresh,{...entry,every:7,copies:3});
  assert.deepEqual(repeats.expenses.map(e=>e.date),['2027-01-10','2027-01-17','2027-01-24']);
  assert.deepEqual(undo(repeats),fresh);
});

test('category suggestions match a known name, newer purchases win and manual edits survive undo',()=>{
  const state=save(freshState(),{...entry,title:'The Local'});
  const next=save(state,{...entry,date:'2027-01-11',title:'The Local',category:'Groceries'});
  assert.equal(suggestedCategory(next,'  THE    local '),'Groceries');
  assert.equal(suggestedCategory(next,'The'),'');
  assert.equal(suggestedCategory(next,'Expense'),'');
  const edited=save(next,{...entry,date:'2027-01-11',title:'The Local',category:'Transport'},next.expenses[1].id);
  assert.equal(suggestedCategory(edited,'The Local'),'Transport');
  assert.deepEqual(undo(edited).expenses,next.expenses);
});

test('converting a purchase makes one paid occurrence, keeps its future schedule and undoes the replacement',()=>{
  const first=save(freshState(),entry);
  const before=structuredClone(first);
  const converted=save(first,{...monthly,subscription:true,days:7},first.expenses[0].id);
  assert.deepEqual(first,before);
  assert.equal(month(converted).committed,1299);
  assert.equal(month(converted).billsPaid,1299);
  assert.equal(month(converted).purchases,0);
  assert.equal(month(converted).bills[0].category,'Leisure');
  assert.equal(firstUnpaidBill(converted,now).date,'2027-02-10');
  assert.equal(subscriptionSummary(converted,date,now).monthCents,1299);
  const reverted=undo(converted);
  assert.deepEqual(reverted.expenses,first.expenses);
  assert.deepEqual(reverted.bills,[]);
  assert.deepEqual(reverted.billEvents,[]);
  assert.equal(reverted.settings.finance,undefined);
  assert.throws(()=>save(first,{...monthly,date:'2027-01-11'},first.expenses[0].id),RangeError);
});

test('one-off bills appear on their due date only',()=>{
  const state=save(freshState(),{...monthly,frequency:'once'});
  const bill=state.bills[0];
  assert.equal(nextBillDate(bill,'2027-01-01'),date);
  assert.equal(nextBillDate(bill,'2027-01-11'),null);
  assert.equal(billsBetween(state,'2026-01-01','2099-12-31',now).length,1);
  assert.equal(billsBetween(state,'2027-02-01','2027-12-31',now).length,0);
  assert.equal(firstUnpaidBill(state,now).date,date);
  assert.deepEqual(undo(state),freshState());
});

test('actual amount on a paid variable bill replaces one estimate only',()=>{
  const saved=save(freshState(),{...monthly,variable:true});
  const id=saved.bills[0].id;
  const paid=changeBill(saved,{id,action:'status',date,data:{status:'paid'}},makeId,now);
  assert.equal(month(paid).bills[0].estimated,true);
  const actual=changeBill(paid,{id,action:'amount',date,data:{amount:1050}},makeId,now);
  assert.equal(month(actual).billsPaid,1050);
  assert.equal(month(actual).committed,1050);
  assert.equal(month(actual).bills[0].estimated,false);
  const [feb]=billsBetween(actual,'2027-02-01','2027-02-28',now);
  assert.equal(feb.amount,1299);
  assert.equal(feb.estimated,true);
});

test('schedule changes keep paid history, preserve unrelated finance settings, remove subscription tracking cleanly',()=>{
  const start=freshState();
  start.settings.finance={pots:[{id:'travel'}],limits:{Groceries:9999}};
  const saved=save(start,{...monthly,subscription:true,directDebit:true,variable:true,days:3});
  assert.deepEqual(undo(saved),start);
  const id=saved.bills[0].id;
  const next='2027-02-10';
  const edited=changeExpense(saved,{action:'editBill',id,date:next,
    data:{...monthly,date:next,subscription:false,variable:false,amount:799}},makeId,now);
  assert.deepEqual(edited.settings.finance,{...start.settings.finance,subscriptions:[]});
  const [jan,feb]=billsBetween(edited,date,next,now);
  assert.equal(jan.status,'paid');
  assert.equal(jan.estimated,true);
  assert.equal(jan.amount,1299);
  assert.equal(feb.estimated,false);
  assert.equal(feb.amount,799);
});

test('invalid forms, expired undo and stale record IDs fail without side effects',()=>{
  const clean=freshState();
  for (const input of [{amount:0},{amount:-1},{date:'2027-02-30'},{category:'Unknown'},
    {variable:2},{subscription:true,days:9},{frequency:'once',subscription:true},{title:' '},
    {directDebit:-1},{monthEnd:true},{frequency:'invalid'}]) {
    assert.throws(()=>save(clean,{...monthly,...input}),RangeError);
  }
  assert.throws(()=>save(clean,monthly,'unknown'),RangeError);
  assert.deepEqual(clean,freshState());
  const state=save(clean,entry);
  assert.throws(()=>changeExpense(state,{action:'undo',id:'bad'},makeId,now),RangeError);
  assert.throws(()=>changeExpense(state,{action:'undo',id:state.settings.expenseUndo.id},makeId,now+61000),RangeError);
});

test('editing subscription prices preserves past and current payments, including paid variable costs',()=>{
  let state=save(freshState(),{...monthly,variable:true,directDebit:true,subscription:true});
  const id=state.bills[0].id;
  const edit=(when,amount)=>changeState(state,{type:'expense',action:'editBill',id,date:when,
    data:{...monthly,date:when,variable:true,directDebit:true,subscription:true,amount}},makeId,now);
  state=changeState(state,{type:'bill',action:'amount',id,date,data:{amount:1388}},makeId,now);
  state=edit('2027-02-10',1955);
  state=edit('2027-03-10',2000);
  state=changeState(state,{type:'finance',action:'subscription',data:{billId:id,days:7}},makeId,now);
  const jan=subscriptionSummary(state,'2027-01-01',now);
  assert.equal(jan.rows.length,1);
  assert.equal(jan.monthCents,1388);
  assert.equal(jan.yearCents,1388+1955+10*2000);
  assert.equal(jan.rows[0].next.billId,state.bills[1].id);
  assert.equal(subscriptionSummary(state,'2027-02-01',now).monthCents,1955);
  assert.equal(subscriptionSummary(state,'2027-03-01',now).monthCents,2000);
  assert.equal(subscriptionSummary(state,'2027-03-01',now).rows.length,1);
});

test('planner dispatch invalidates undo after a different edit',()=>{
  const first=changeState(freshState(),{type:'expense',action:'save',data:entry},makeId,now);
  const next=changeState(first,{type:'focus',action:'task',data:{title:'Take a walk'}},makeId,now);
  assert.equal(next.settings.expenseUndo,undefined);
  assert.throws(()=>changeState(next,{type:'expense',action:'undo',id:first.settings.expenseUndo.id},makeId,now),RangeError);
});
