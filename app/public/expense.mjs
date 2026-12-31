import { changeState } from './model.mjs';
import { expenseCategories, warningDays } from './budget.mjs';
import { changeBill } from './bills.mjs';

function check(value,message) {
  if (!value) throw new RangeError(message);
}

const normalized = title => title.trim().replace(/\s+/g,' ').toLowerCase();

// The latest purchase wins. A later change of category therefore also
// corrects the suggestion, without maintaining a second list of merchants.
export function suggestedCategory(state, title) {
  const key = normalized(title);
  if (!key || key === 'expense') return '';
  let last;
  for (const item of [...state.bills, ...state.expenses]) {
    if (normalized(item.title)!==key || !expenseCategories.includes(item.category)) continue;
    if (!last || item.date>last.date || (item.date===last.date && (item.createdMs??0)>=(last.createdMs??0))) last=item;
  }
  return last?.category ?? '';
}

function track(state,id,enabled,days) {
  const finance=state.settings.finance ?? {};
  const tags=finance.subscriptions ?? [];
  const previous=tags.find(t=>t.billId===id);
  if (enabled===undefined || (!previous && !enabled)) return state;
  const subscriptions=tags.filter(t=>t.billId!==id);
  if (enabled) {
    days=days??previous?.days??3;
    check(warningDays.includes(days),'Choose when to warn about a renewal.');
    subscriptions.push({...previous,billId:id,days});
  }
  return {...state,settings:{...state.settings,finance:{...finance,subscriptions}}};
}

function undoExpense(state,id,now) {
  const {expenseUndo:undo,...settings}=state.settings;
  check(undo && undo.id===id && now-undo.createdMs<=60_000,'That undo has expired.');
  let next={...state,settings};
  if (undo.billId) {
    next.bills=state.bills.filter(b=>b.id!==undo.billId);
    next.billEvents=state.billEvents.filter(e=>e.billId!==undo.billId);
    next=track(next,undo.billId,false);
    if (undo.createdFinance) delete next.settings.finance;
    else if (undo.createdTags) {
      const finance={...next.settings.finance};
      delete finance.subscriptions;
      next.settings.finance=finance;
    }
  }
  const ids=new Set(undo.expenseIds);
  const expenses=state.expenses.filter(e=>!ids.has(e.id));
  if (undo.original) expenses.splice(undo.index,0,undo.original);
  return {...next,expenses};
}

function withUndo(state,makeId,now,changes) {
  const expenseUndo={id:makeId(), createdMs:now, ...changes};
  return {...state,settings:{...state.settings,expenseUndo}};
}

// The conversion is one state change and one database transaction. Replace
// the purchase with a paid first occurrence. Never reserve the same cost twice.
export function changeExpense(state,command,makeId,now=Date.now()) {
  const {id,action,data,date}=command;
  if (action==='undo') return undoExpense(state,id,now);
  const editingBill=action==='editBill';
  check((editingBill || action==='save') && data && typeof data==='object','Enter the expense details.');
  for (const key of ['bill','subscription','paid']) {
    check(data[key]===undefined || typeof data[key]==='boolean','Check the payment options.');
  }
  const bill=editingBill || data.bill;
  const index=id && !editingBill ? state.expenses.findIndex(e=>e.id===id) : -1;
  const original=state.expenses[index];
  if (id && !editingBill) check(original,'This expense is no longer available.');
  const category=data.category || (editingBill ? state.bills.find(b=>b.id===id)?.category : original?.category) || 'Other';
  check(expenseCategories.includes(category),'Choose a category.');
  if (!bill) {
    const title=data.title==null || (typeof data.title==='string' && !data.title.trim()) ? 'Expense' : data.title;
    const saved=changeState(state,{type:'save',collection:'expenses',id,data:{...data,category,title}},makeId,now);
    const indexFrom=original ? index : state.expenses.length;
    const count=original ? 1 : saved.expenses.length-indexFrom;
    const recent=saved.expenses.slice(indexFrom,indexFrom+count).map(item=>({...item,createdMs:original?.createdMs??now}));
    saved.expenses.splice(indexFrom,count,...recent);
    return withUndo(saved,makeId,now,{expenseIds:recent.map(e=>e.id),...(original?{original,index}:{})});
  }

  if (original) {
    check(data.date===original.date,'The logged purchase is the first payment. Use its original date.');
    const future=original.series && state.expenses.some(row=>row.series===original.series && row.date>original.date);
    check(!future || data.frequency==='once','Remove later copies of this expense before starting a repeating bill.');
  }
  const frequency=data.frequency ?? 'monthly';
  check(frequency!=='once' || !data.subscription,'Choose a repeat frequency for a subscription.');
  const schedule={...data,category,frequency};
  let next=changeBill(state,{action:editingBill?'edit':'add',id,date,data:schedule},makeId,now);
  const billId=next.bills.at(-1).id;
  const subscription=frequency==='once' ? false : data.subscription;
  next=track(next,billId,subscription,data.days);
  if (editingBill) return next;

  if (original || data.paid) {
    const entry={id:billId,date:schedule.date};
    next=changeBill(next,{...entry,action:'status',data:{status:'paid'}},makeId,now);
    if (schedule.variable) next=changeBill(next,{...entry,action:'amount',data:{amount:schedule.amount}},makeId,now);
  }
  if (original) next.expenses=state.expenses.filter(e=>e.id!==id);
  return withUndo(next,makeId,now,{
    billId,...(original?{original,index}:{}),
    createdFinance:!!subscription && !state.settings.finance,
    createdTags:!!subscription && !state.settings.finance?.subscriptions,
  });
}
