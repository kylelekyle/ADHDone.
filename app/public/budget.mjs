import { addDays, calculateShift, dateInZone, suggestedBreak } from './pay.mjs';
import { estimatePay, payPeriodForMonth, periodFor } from './tax.mjs';
import { billsBetween, changeBill, nextBillDate } from './bills.mjs';
import { finances, fundsNextMonth, spendingBetween } from './model.mjs';

export const expenseCategories = ['Groceries','Takeaways','Transport','Shopping','Home','Health','Leisure','Subscriptions','Other'];
export const warningDays = [0, 1, 3, 7, 14, 30];
const calendar = {cycle:'monthly', monthStart:1};
const dayCount = (first, next) => (Date.parse(next) - Date.parse(first)) / 86_400_000;
const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
const payDay = period => period.payDate ?? period.last;
const isInside = (date, first, last) => date >= first && date <= last;

export function financeData(state) {
  const {pots = [], transfers = [], payslips = [], subscriptions = []} = state.settings.finance ?? {};
  return {pots, transfers, payslips, subscriptions};
}

// The work being paid for may have ended weeks ago. Resolve the most recent
// payday independently of today's work period, including in short months.
export function fundingPeriod(settings, date, offset = 0) {
  const monthly = settings.cycle === 'payday';
  const at = i => monthly ? payPeriodForMonth(date, settings, i) : periodFor(date, settings, i);
  const index = payDay(at(0)) <= date ? offset : offset - 1;
  const period = at(index);
  return {...period, payDate:payDay(period), nextPayDate:payDay(at(index + 1))};
}

// Purchases and contributions belong to [payday, next payday). When payday
// is explicitly "Last day", reserve *all* next month's recurring payments,
// including a bill collected on that next payday. Never subtract it twice.
export function fundedBudget(state, pay, now = Date.now()) {
  const first = payDay(pay);
  const nextPayDate = pay.nextPayDate ?? fundingPeriod(state.settings, first).nextPayDate;
  const last = addDays(nextPayDate, -1);
  const window = fundsNextMonth(state.settings) ? periodFor(first, calendar, 1) : {first,last};
  const billFirst = window.first, billLast = window.last;
  const spending = spendingBetween(state, first, last, {billFirst, billLast, now});
  const {payslips, transfers} = financeData(state);
  const actual = payslips.find(s => s.date === first) ?? null;
  const savedCents = sum(transfers.filter(t => isInside(t.date,first,last)), 'amount');
  const incomeCents = actual?.netCents ?? pay.netCents;
  const leftCents = incomeCents - spending.committed - savedCents;
  return {...spending, first, last, nextPayDate, billFirst, billLast, savedCents, actual, incomeCents, leftCents};
}

export function spendingPlan(state, today, offset = 0, now = Date.now()) {
  const work = fundingPeriod(state.settings, today, offset);
  const pay = finances(state, work.first);
  const plan = fundedBudget(state, {...pay, ...work}, now);
  const from = today < plan.first ? plan.first : today;
  const days = Math.max(0, dayCount(from, plan.nextPayDate));
  const dailyCents = days ? Math.floor(Math.max(0, plan.leftCents) / days) : 0;
  const categories = new Map();
  for (const item of plan.expenses) {
    const category = expenseCategories.includes(item.category) ? item.category : 'Other';
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push(item);
  }
  const breakdown = [...categories].map(([category, items]) => ({
    category, amount:sum(items, 'amount'), items:items.sort((a,b) => b.date.localeCompare(a.date)),
  })).sort((a,b) => b.amount - a.amount);
  return {...plan, pay, days, dailyCents, breakdown};
}

// Match a saved payment to its scheduled date. Changing pay settings never
// rewrites a payslip or silently assigns a historical amount to another date.
export function earningsHistory(state, year) {
  const months = Array.from({length:12}, (_,i) => ({
    first:String(year)+'-'+String(i+1).padStart(2,'0')+'-01',
    grossCents:0, netCents:0, estimatedNet:0, pays:[],
  }));
  const inYear = date => +date.slice(0,4) === year;
  const byDate = new Map();
  const entry = date => {
    if (!byDate.has(date)) byDate.set(date, {date, gross:0, actual:null});
    return byDate.get(date);
  };
  for (const shift of state.shifts) {
    const date = payDay(periodFor(shift.date, state.settings));
    if (inYear(date)) entry(date).gross += calculateShift(shift, state.settings).grossCents;
  }
  for (const receipt of financeData(state).payslips) {
    if (inYear(receipt.date)) entry(receipt.date).actual = receipt;
  }
  const unmatched = [];
  for (const {date, gross, actual} of [...byDate.values()].sort((a,b) => a.date.localeCompare(b.date))) {
    if (actual && fundingPeriod(state.settings, date).payDate !== date) {
      unmatched.push(actual);
      continue;
    }
    const estimate = estimatePay(gross, state.settings);
    const month = months[+date.slice(5,7)-1];
    const netCents = actual?.netCents ?? estimate.netCents;
    month.grossCents += actual?.grossCents ?? gross;
    month.netCents += netCents;
    month.estimatedNet += estimate.netCents;
    month.pays.push({date, estimate, actual, netCents});
  }
  return {months, unmatched, grossCents:sum(months,'grossCents'), netCents:sum(months,'netCents')};
}

// Only the change in deductions matters for one extra shift.
export function extraShift(state, row) {
  const breakMinutes = row.breakMinutes ?? suggestedBreak(row, state.settings);
  const shift = calculateShift({...row, breakMinutes}, state.settings);
  const before = finances(state, row.date);
  const after = estimatePay(before.grossCents + shift.grossCents, state.settings);
  return {...shift, breakMinutes, payDate:payDay(before), netCents:after.netCents - before.netCents,
    taxCents:after.taxCents - before.taxCents, niCents:after.niCents - before.niCents};
}

export function potBalance(state, pot) {
  return pot.openingCents + sum(financeData(state).transfers.filter(t => t.potId === pot.id),'amount');
}

// A subscription refers to an existing bill, never a second outgoing. Use
// the scheduled payments so price overrides, skips and end dates count.
export function subscriptionSummary(state, today, now = Date.now()) {
  const first = periodFor(today, calendar).first;
  const last = periodFor(today, calendar, 11).last;
  const rows = [];
  const tracked = new Map(financeData(state).subscriptions.map(s => [s.billId, s]));
  for (const bill of state.bills ?? []) {
    const tag = tracked.get(bill.id);
    if (!tag || !nextBillDate(bill, today)) continue;
    const charges = billsBetween({...state, bills:[bill]}, first, last, now).filter(b => b.status !== 'skipped');
    let next = charges.find(b => b.status === 'due' && b.date >= today);
    // A yearly plan already paid this month can renew beyond the forecast.
    if (!next) {
      const events = new Map((state.billEvents ?? []).filter(e => e.billId === bill.id).map(e => [e.date,e]));
      for (let date = nextBillDate(bill, addDays(last,1)); date; date = nextBillDate(bill, addDays(date,1))) {
        const event = events.get(date);
        if (event?.status === 'paid' || event?.status === 'skipped') continue;
        next = {date, amount:event?.amount ?? bill.amount};
        break;
      }
    }
    const warning = Boolean(next && tag.days && dayCount(today, next.date) <= tag.days);
    const monthCents = sum(charges.filter(b => b.date.slice(0,7) === first.slice(0,7)), 'amount');
    rows.push({bill, next, warning, monthCents, yearCents:sum(charges,'amount'), days:tag.days});
  }
  rows.sort((a,b) => (a.next?.date ?? '9999').localeCompare(b.next?.date ?? '9999'));
  return {rows, first, last, monthCents:sum(rows,'monthCents'), yearCents:sum(rows,'yearCents')};
}

function check(test, message) {
  if (!test) throw new RangeError(message);
}

function pounds(amount, min = 0) {
  check(Number.isInteger(amount) && amount >= min && amount <= 100_000_000, 'Check the amount. Use up to £1,000,000.');
  return amount;
}

function dateThrough(date, today) {
  check(addDays(date, 0) >= '2000-01-01' && date <= today && date <= '2099-12-31', 'Choose today or a past date.');
  return date;
}

function validateBalance(pot, transfers) {
  const days = new Map();
  for (const t of transfers) {
    if (t.potId === pot.id) days.set(t.date,(days.get(t.date) ?? 0) + t.amount);
  }
  let balance = pot.openingCents;
  for (const date of [...days.keys()].sort()) {
    balance += days.get(date);
    check(balance >= 0, 'This would leave the pot short on '+date+'. Check the amount and date.');
  }
}

// Settings and all sub-records are copied before a change. Invalid edits
// leave the previous plan untouched both on the server and in the demo.
export function changeFinance(state, command, makeId, now = Date.now()) {
  const {action, id, data = {}} = command;
  check(data && typeof data === 'object', 'Check the form.');
  const f = financeData(state);
  const today = dateInZone(now, state.settings.zone);
  const find = (rows, key=id) => {
    const item = rows.find(r => r.id === key);
    check(item, 'This record no longer exists. Refresh and try again.');
    return item;
  };
  const replace = (key, row) => {
    if (id) {
      find(f[key]);
      f[key] = f[key].filter(r => r.id !== id);
    }
    if (row) f[key] = [...f[key], {...row, id:id || makeId()}];
  };
  if (action === 'slip') {
    const date = dateThrough(data.date, today);
    check(fundingPeriod(state.settings,date).payDate === date, 'Choose a scheduled payday for this payslip.');
    check(!f.payslips.some(p => p.id !== id && p.date === date), 'A payslip already exists for this date. Edit it in Earnings.');
    replace('payslips', {date, netCents:pounds(data.netCents), grossCents:data.grossCents == null ? null : pounds(data.grossCents)});
  } else if (action === 'removeSlip') {
    find(f.payslips);
    replace('payslips', null);
  } else if (action === 'pot') {
    const old = id ? find(f.pots) : null;
    const title = data.title;
    check(typeof title === 'string' && title.trim().length && title.trim().length <= 48 && !/[\x00-\x1f]/.test(title),
      'Enter a pot name of up to 48 characters.');
    check(!f.pots.some(p => p.id !== id && p.title.toLowerCase() === title.trim().toLowerCase()), 'Choose a different pot name.');
    const pot = {title:title.trim(), goalCents:pounds(data.goalCents,1),
      openingCents:pounds(data.openingCents ?? old?.openingCents ?? 0), archived:old?.archived ?? false};
    if (old) validateBalance({...pot,id},f.transfers);
    replace('pots',pot);
  } else if (action === 'archive' || action === 'restore') {
    const pot = find(f.pots);
    replace('pots', {...pot, archived:action === 'archive'});
  } else if (action === 'transfer' || action === 'removeTransfer') {
    const removing = action === 'removeTransfer';
    const original = id || removing ? find(f.transfers) : null;
    const pot = find(f.pots, original?.potId ?? data.potId);
    check(!pot.archived, 'Restore this pot before editing its history.');
    if (removing) replace('transfers', null);
    else {
      check(data.potId === pot.id, 'Choose a savings pot.');
      const amount = pounds(data.amount,-100_000_000);
      check(amount !== 0, 'Enter an amount above zero.');
      replace('transfers',{potId:pot.id, date:dateThrough(data.date,today), amount});
    }
    validateBalance(pot,f.transfers);
  } else if (action === 'subscription') {
    check(warningDays.includes(data.days), 'Choose when to show renewal warnings.');
    let billId = data.billId;
    if (data.bill) {
      check(!billId, 'Choose an existing bill or add a new one.');
      state = changeBill(state,{action:'add', data:data.bill},makeId,now);
      billId = state.bills.at(-1).id;
    }
    const bill = find(state.bills,billId);
    check(nextBillDate(bill,today), 'Choose a bill with a current or future payment.');
    f.subscriptions = [...f.subscriptions.filter(t => t.billId !== billId), {billId,days:data.days}];
  } else if (action === 'untrack') {
    check(f.subscriptions.some(t => t.billId === id), 'Choose a tracked subscription.');
    f.subscriptions = f.subscriptions.filter(t => t.billId !== id);
  } else throw new RangeError('Choose a money action.');
  return {...state,settings:{...state.settings,finance:f}};
}
