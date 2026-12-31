import { addDays, dateInZone } from './pay.mjs';

export const billFrequencies = {
  once:'Once',
  weekly:'Weekly', fortnightly:'Every 2 weeks', fourweekly:'Every 4 weeks',
  monthly:'Monthly', quarterly:'Every 3 months', yearly:'Yearly',
};

const daySteps = {weekly:7, fortnightly:14, fourweekly:28};
const monthSteps = {monthly:1, quarterly:3, yearly:12};
const lastDate = '2099-12-31';

function check(ok, message) {
  if (!ok) throw new RangeError(message);
}

function validDate(date) {
  check(addDays(date, 0) >= '2000-01-01' && date <= lastDate, 'Choose a date between 2000 and 2099.');
  return date;
}

function validAmount(amount) {
  check(Number.isInteger(amount) && amount > 0 && amount <= 100_000_000,
    'Enter a bill amount from £0.01 to £1,000,000.');
  return amount;
}

const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const dayOfMonth = date => Number(date.slice(8));

// Calculate from the original day each time. A 31st clipped to February
// returns to the 31st in March, even if the user changed the price in February.
function atIndex(bill, index) {
  if (bill.frequency === 'once') return index === 0 ? bill.date : '2100-01-01';
  const days = daySteps[bill.frequency];
  if (days) return addDays(bill.date, index * days);
  const month = monthIndex(bill.date) + index * monthSteps[bill.frequency];
  const end = new Date(Date.UTC(Math.floor(month / 12), month % 12 + 1, 0));
  if (!bill.monthEnd) end.setUTCDate(Math.min(bill.anchorDay ?? dayOfMonth(bill.date), end.getUTCDate()));
  return end.toISOString().slice(0, 10);
}

// Jump straight to the requested month or week, regardless of the age of the bill.
function firstIndex(bill, date) {
  if (date <= bill.date) return 0;
  if (bill.frequency === 'once') return 1;
  const days = daySteps[bill.frequency];
  if (days) return Math.ceil((Date.parse(date) - Date.parse(bill.date)) / (days * 86_400_000));
  const index = Math.floor((monthIndex(date) - monthIndex(bill.date)) / monthSteps[bill.frequency]);
  return atIndex(bill, index) < date ? index + 1 : index;
}

export function nextBillDate(bill, onOrAfter) {
  addDays(onOrAfter, 0);
  const last = bill.until ?? lastDate;
  if (onOrAfter > last) return null;
  const date = atIndex(bill, firstIndex(bill, onOrAfter));
  return date <= last ? date : null;
}

const localDay = (state, now) => dateInZone(now, state.settings?.zone ?? 'Etc/GMT');
const byDate = (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'en-GB');

// A Direct Debit is an assumption in the planner. Derive it on each read so
// the date rolls over even when the server or browser was offline at midnight.
function occurrence(bill, date, event, today) {
  const directDebit = Number(bill.directDebit ?? 0);
  const status = event?.status ?? 'due';
  // 'due' can hold just a one-off price. 'unpaid' explicitly overrides a debit.
  const autoPaid = directDebit === 1 && date <= today && status === 'due';
  return {
    billId:bill.id, title:bill.title, date, frequency:bill.frequency, phone:bill.phone,
    category:bill.category ?? 'Other', variable:bill.variable ?? 0, estimated:!!bill.variable && event?.amount == null,
    amount:event?.amount ?? bill.amount, directDebit, autoPaid,
    status:autoPaid ? 'paid' : status === 'unpaid' ? 'due' : status,
  };
}

export function billsBetween(state, first, last, now = Date.now()) {
  addDays(first, 0);
  addDays(last, 0);
  const today = localDay(state, now);
  const events = new Map();
  for (const event of state.billEvents ?? []) {
    if (event.date >= first && event.date <= last) events.set(event.billId + ':' + event.date, event);
  }
  const result = [];
  for (const bill of state.bills ?? []) {
    const end = bill.until ?? lastDate;
    if (bill.date > last || end < first) continue;
    for (let i = firstIndex(bill, first); ; i++) {
      const date = atIndex(bill, i);
      if (date > last || date > end) break;
      const event = events.get(bill.id + ':' + date);
      result.push(occurrence(bill, date, event, today));
    }
  }
  return result.sort(byDate);
}

export function firstUnpaidBill(state, now = Date.now()) {
  const today = localDay(state, now), tomorrow = addDays(today, 1);
  const events = new Map(), missed = new Map();
  for (const event of state.billEvents ?? []) {
    events.set(event.billId + ':' + event.date, event);
    if (event.status === 'unpaid' && event.date < (missed.get(event.billId) ?? tomorrow)) {
      missed.set(event.billId, event.date);
    }
  }
  let first;
  for (const bill of state.bills ?? []) {
    // Jump over years of assumed payments, unless one was flagged as missed.
    const from = bill.directDebit ? missed.get(bill.id) ?? tomorrow : bill.date;
    for (let date = nextBillDate(bill, from); date && (!first || date <= first.date); date = nextBillDate(bill, addDays(date, 1))) {
      const row = occurrence(bill, date, events.get(bill.id + ':' + date), today);
      if (row.status !== 'due') continue;
      if (!first || byDate(row, first) < 0) first = row;
      break;
    }
  }
  return first;
}

function schedule(data, id, push, previous, selected) {
  const {title, frequency, phone = false, monthEnd = false, directDebit = previous?.directDebit ?? 0,
    variable = previous?.variable ?? 0, category = previous?.category ?? 'Other'} = data;
  check(typeof title === 'string' && title.trim() && title.trim().length <= 80 && !/[\x00-\x1f]/.test(title),
    'Enter a bill name of up to 80 characters on one line.');
  check(typeof frequency === 'string' && Object.hasOwn(billFrequencies, frequency), 'Choose a repeat frequency.');
  check([phone, monthEnd, directDebit, variable].every(flag => [true,false,1,0].includes(flag)), 'Check the bill options.');
  check(typeof category==='string' && category.length<=48 && /^[a-zA-Z ]+$/.test(category),'Choose a category.');
  check(directDebit || !phone || push || previous?.phone, 'Connect your phone first, or turn off the phone alert.');
  const date = validDate(data.date);
  const until = frequency==='once' ? date : data.until ?? null;
  if (until !== null) check(validDate(until) >= date, 'Choose an end date on or after the first payment.');
  if (monthEnd) {
    check(['monthly','quarterly'].includes(frequency) && dayOfMonth(addDays(date, 1)) === 1,
      'Start on the last day of the month for a monthly or quarterly month-end bill.');
  }
  const keepDay = previous && selected === date && previous.frequency === frequency && !previous.monthEnd;
  const anchorDay = keepDay ? previous.anchorDay : dayOfMonth(date);
  return {id, title:title.trim(), amount:validAmount(data.amount), date, frequency, until,
    variable:Number(variable), category,
    phone:directDebit ? 0 : Number(phone), monthEnd:Number(monthEnd), anchorDay, directDebit:Number(directDebit)};
}

function changeOccurrence(state, {action, id, date, data}, makeId, bill, now) {
  const events = state.billEvents ?? [];
  const previous = events.find(e => e.billId === id && e.date === date);
  let status = previous?.status ?? 'due', amount = previous?.amount ?? null;
  if (action === 'status') {
    check(['due','paid','skipped'].includes(data.status) || (bill.directDebit && data.status === 'auto'),
      'Choose a payment status.');
    check(status !== 'paid' || data.status !== 'skipped', 'Mark this payment unpaid before skipping it.');
    status = data.status;
    if (status === 'auto') status = 'due';
    else if (status === 'due' && bill.directDebit && date <= localDay(state, now)) status = 'unpaid';
  } else {
    check(status !== 'paid' || bill.variable, 'Mark this payment unpaid before changing its amount.');
    amount = data.amount === null ? null : validAmount(data.amount);
  }
  const billEvents = events.filter(e => e !== previous);
  if (status !== 'due' || amount !== null) {
    billEvents.push({id:previous?.id ?? makeId(), billId:id, date, status, amount});
  }
  return {...state, billEvents};
}

export function changeBill(state, command, makeId, now = Date.now()) {
  const {action, id, date, data} = command;
  const bills = state.bills ?? [], events = state.billEvents ?? [];
  check(['add','edit','stop','status','amount'].includes(action), 'Choose a bill action.');
  if (action !== 'stop') check(data && typeof data === 'object', 'Enter the bill details.');
  if (action === 'add') {
    const bill = schedule(data, makeId(), state.push);
    return {...state, bills:[...bills, bill], billEvents:events};
  }
  const bill = bills.find(b => b.id === id);
  check(bill && nextBillDate(bill, validDate(date)) === date, 'Choose a scheduled payment for this bill.');
  if (action === 'status' || action === 'amount') return changeOccurrence(state, command, makeId, bill, now);

  check(!events.some(e => e.billId === id && e.date >= date && e.status === 'paid'),
    'Choose a date after the last paid bill, or mark the affected payments unpaid first.');
  const next = action === 'edit' ? schedule(data, id, state.push, bill, date) : null;
  const remaining = bills.filter(b => b !== bill);
  let history;
  if (date > bill.date) {
    const priorDate = atIndex(bill, firstIndex(bill, date) - 1);
    check(!next || next.date > priorDate, 'Choose a date after the previous payment on ' + priorDate + '.');
    // Keep the current ID on the edited schedule for delivery tracking.
    history = {...bill, id:next ? makeId() : id, until:priorDate};
    remaining.push(history);
  }
  if (next) remaining.push(next);
  const billEvents = [];
  for (const event of events) {
    if (event.billId !== id) billEvents.push(event);
    else if (event.date < date) billEvents.push({...event, billId:history.id});
    else if (next && nextBillDate(next, event.date) === event.date) billEvents.push(event);
  }
  const result={...state, bills:remaining, billEvents};
  // An edit can split a tracked subscription into two non-overlapping schedules.
  // Keep one subscription, with the prior IDs for historical cost breakdowns.
  const finance=state.settings?.finance;
  if (next && history && finance?.subscriptions?.some(t=>t.billId===id || t.history?.includes(id))) {
    const subscriptions=finance.subscriptions.map(t=>t.billId===id || t.history?.includes(id)
      ? {...t, history:[...(t.history??[]),history.id]} : t);
    result.settings={...state.settings,finance:{...finance,subscriptions}};
  }
  return result;
}
