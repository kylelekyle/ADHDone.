import { addDays } from './pay.mjs';

export const billFrequencies = {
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

export function billsBetween(state, first, last) {
  addDays(first, 0);
  addDays(last, 0);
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
      result.push({
        billId:bill.id, title:bill.title, date, frequency:bill.frequency, phone:bill.phone,
        amount:event?.amount ?? bill.amount, status:event?.status ?? 'due',
      });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'en-GB'));
}

function schedule(data, id, push, previous, selected) {
  const {title, frequency, phone = false, monthEnd = false, until = null} = data;
  check(typeof title === 'string' && title.trim() && title.trim().length <= 80 && !/[\x00-\x1f]/.test(title),
    'Enter a bill name of up to 80 characters on one line.');
  check(typeof frequency === 'string' && Object.hasOwn(billFrequencies, frequency), 'Choose a repeat frequency.');
  check([true,false,1,0].includes(phone) && [true,false,1,0].includes(monthEnd), 'Check the bill options.');
  check(!phone || push || previous?.phone, 'Connect your phone first, or turn off the phone alert.');
  const date = validDate(data.date);
  if (until !== null) check(validDate(until) >= date, 'Choose an end date on or after the first payment.');
  if (monthEnd) {
    check(['monthly','quarterly'].includes(frequency) && dayOfMonth(addDays(date, 1)) === 1,
      'Start on the last day of the month for a monthly or quarterly month-end bill.');
  }
  const keepDay = previous && selected === date && previous.frequency === frequency && !previous.monthEnd;
  const anchorDay = keepDay ? previous.anchorDay : dayOfMonth(date);
  return {id, title:title.trim(), amount:validAmount(data.amount), date, frequency, until,
    phone:Number(phone), monthEnd:Number(monthEnd), anchorDay};
}

function changeOccurrence(state, {action, id, date, data}, makeId) {
  const events = state.billEvents ?? [];
  const previous = events.find(e => e.billId === id && e.date === date);
  let status = previous?.status ?? 'due', amount = previous?.amount ?? null;
  if (action === 'status') {
    check(['due','paid','skipped'].includes(data.status), 'Choose a payment status.');
    check(status !== 'paid' || data.status !== 'skipped', 'Mark this payment unpaid before skipping it.');
    status = data.status;
  } else {
    check(status !== 'paid', 'Mark this payment unpaid before changing its amount.');
    amount = data.amount === null ? null : validAmount(data.amount);
  }
  const billEvents = events.filter(e => e !== previous);
  if (status !== 'due' || amount !== null) {
    billEvents.push({id:previous?.id ?? makeId(), billId:id, date, status, amount});
  }
  return {...state, billEvents};
}

export function changeBill(state, command, makeId) {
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
  if (action === 'status' || action === 'amount') return changeOccurrence(state, command, makeId);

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
  return {...state, bills:remaining, billEvents};
}
