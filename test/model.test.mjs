import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { changeState, defaults, finances, freshState, periodFor, reminderClock } from '../app/public/model.mjs';
import { estimatePay } from '../app/public/tax.mjs';

const now = Date.parse('2026-01-01T12:00Z');
const shift = {
  date: '2026-01-05', title: 'Shop', start: '09:00', end: '17:00',
  breakMinutes: 30, rateCents: 1200,
};
const bill = { date: shift.date, title: 'Electricity', amount: 3699 };
const reminder = { date: shift.date, time: '09:00', title: 'Read meter', category: 'Bills' };
const change = (state, command, at = now) => changeState(state, command, randomUUID, at);
const save = (state, collection, data, id) => change(state, { type: 'save', collection, data, id });
const configure = (state, values) => change(state, { type: 'settings', data: { ...state.settings, ...values } });

test('fresh planners are independent and settings cannot grant phone access or alter currency', () => {
  const initial = freshState();
  const another = freshState();
  for (const key of ['shifts', 'expenses', 'reminders', 'settings']) assert.notEqual(initial[key], another[key]);
  const state = configure(initial, {
    name: '  Sam  ', rateCents: 1500, taxCode: '1257l', currency: 'USD', push: true,
  });
  assert.equal(state.settings.name, 'Sam');
  assert.equal(state.settings.taxCode, '1257L');
  assert.equal(state.settings.rateCents, 1500);
  assert.equal(state.settings.currency, 'GBP');
  assert.equal(state.settings.configured, true);
  assert.equal(state.push, false);
  assert.deepEqual(initial.settings, defaults);
  assert.deepEqual(initial, another);
  for (const values of [
    { zone: 'UTC+02' }, { cycle: 'sometimes' }, { anchor: '2026-02-29' },
    { ni: '?' }, { rateCents: -1 }, { breakMinutes: 1440 },
  ]) assert.throws(() => configure(state, values), RangeError);
});

test('one edited shift keeps its ID and series without changing siblings or making extra copies', () => {
  const state = save(freshState(), 'shifts', {
    ...shift, title: '  Shop  ', id: 'client-id', series: 'client-series', copies: 3, every: 7,
  });
  const [first, second, third] = state.shifts;
  assert.deepEqual(state.shifts.map(s => s.date), ['2026-01-05', '2026-01-12', '2026-01-19']);
  assert.equal(new Set(state.shifts.map(s => s.id)).size, 3);
  assert.ok(first.series && first.series !== 'client-series');
  assert.ok(state.shifts.every(s => s.series === first.series && s.id !== 'client-id'));
  const edit = save(state, 'shifts', { ...second, title: 'Cover', copies: 5, every: 1 }, second.id);
  assert.deepEqual(edit.shifts, [first, { ...second, title: 'Cover' }, third]);
  assert.equal(second.title, 'Shop');
  const deleted = change(edit, { type: 'delete', collection: 'shifts', id: second.id });
  assert.deepEqual(deleted.shifts, [first, third]);
  assert.throws(() => save(deleted, 'shifts', second, second.id), /no longer exists/);
});

test('deleting future expenses retains earlier and unrelated items on identical dates', () => {
  let state = save(freshState(), 'expenses', { ...bill, copies: 3, every: 28 });
  const [first, second] = state.expenses;
  state = save(state, 'expenses', { ...bill, date: second.date, title: 'Water' });
  const separate = state.expenses.at(-1);
  const removed = change(state, { type: 'delete', collection: 'expenses', id: second.id, future: true });
  assert.deepEqual(removed.expenses, [first, separate]);
  assert.equal(state.expenses.length, 4);
});

test('overnight shifts reject overlaps on either date, allow touching endpoints and exclude self on edit', () => {
  const night = { ...shift, start: '22:00', end: '06:00' };
  const state = save(freshState(), 'shifts', night);
  const next = { ...shift, date: '2026-01-06', start: '06:00' };
  assert.throws(() => save(state, 'shifts', { ...next, start: '05:59' }), /overlap/);
  assert.throws(() => save(state, 'shifts', { ...shift, end: '22:01' }), /overlap/);
  const joined = save(save(state, 'shifts', { ...shift, end: '22:00' }), 'shifts', next);
  assert.equal(joined.shifts.length, 3);
  const id = joined.shifts[0].id;
  assert.throws(() => save(joined, 'shifts', { ...night, end: '06:01' }, id), /overlap/);
  assert.equal(save(joined, 'shifts', { ...night, end: '05:30' }, id).shifts[0].end, '05:30');
  assert.throws(() => save(save(freshState(), 'shifts', next), 'shifts', { ...night, end: '06:01' }), /overlap/);
});

test('a single late conflict or invalid date rejects the whole series', () => {
  const state = save(freshState(), 'shifts', { ...shift, date: '2026-02-02' });
  const before = structuredClone(state);
  assert.throws(() => save(state, 'shifts', { ...shift, copies: 3, every: 14 }), /overlap/);
  assert.throws(() => save(state, 'expenses', { ...bill, date: '2099-12-31', copies: 2, every: 1 }), /2099/);
  const london = configure(state, { zone: 'Europe/London' });
  assert.throws(() => save(london, 'reminders', {
    ...reminder, date: '2026-03-28', time: '01:30', copies: 2, every: 1,
  }), /clock change/);
  assert.deepEqual(state, before);
  assert.deepEqual(london.reminders, []);
});

test('recurring reminders keep local time across summer time and future deletion uses the due date', () => {
  const state = save(configure(freshState(), { zone: 'Europe/London' }), 'reminders', {
    ...reminder, date: '2026-03-28', copies: 3, every: 1,
  });
  const [first, second, third] = state.reminders;
  assert.equal(second.dueMs - first.dueMs, 23 * 3600_000);
  assert.equal(third.dueMs - second.dueMs, 24 * 3600_000);
  assert.deepEqual(reminderClock(second, state.settings), { date: '2026-03-29', time: '09:00' });
  const removed = change(state, { type: 'delete', collection: 'reminders', id: second.id, future: true });
  assert.deepEqual(removed.reminders, [first]);
});

test('zone changes keep reminder instants and refuse shifts made impossible by a clock change', () => {
  const gmt = configure(freshState(), { zone: 'Etc/GMT' });
  const state = save(gmt, 'reminders', { ...reminder, date: '2026-05-05', time: '23:30' });
  const london = configure(state, { zone: 'Europe/London' });
  assert.deepEqual(london.reminders, state.reminders);
  assert.deepEqual(reminderClock(london.reminders[0], london.settings), { date: '2026-05-06', time: '00:30' });
  const invalid = save(state, 'shifts', { ...shift, date: '2026-03-29', start: '01:30' });
  assert.throws(() => configure(invalid, { zone: 'Europe/London' }), /clock change/);
  assert.equal(invalid.settings.zone, 'Etc/GMT');
});

test('phone alerts require a connection and a future time, preserving delivery state on title edits', () => {
  const alert = { ...reminder, sms: true };
  const enabled = { ...freshState(), push: true };
  assert.throws(() => save(freshState(), 'reminders', alert), /phone/);
  assert.throws(() => save(enabled, 'reminders', { ...alert, date: '2026-01-01', time: '12:00' }), /future/);
  const state = save(enabled, 'reminders', { ...alert, done: 1, smsStatus: 'sent' });
  const [item] = state.reminders;
  assert.equal(item.done, 0);
  assert.equal(item.smsStatus, 'pending');
  const sent = { ...state, reminders: [{ ...item, smsStatus: 'sent' }] };
  const renamed = save(sent, 'reminders', { ...alert, title: 'Update meter reading' }, item.id);
  assert.equal(renamed.reminders[0].smsStatus, 'sent');
  const rearmed = save(renamed, 'reminders', { ...alert, time: '10:00' }, item.id);
  assert.equal(rearmed.reminders[0].smsStatus, 'pending');
  const disabled = save(rearmed, 'reminders', reminder, item.id);
  assert.equal(disabled.reminders[0].smsStatus, 'off');
});

test('rescheduling a completed reminder reopens it, while an ordinary text change keeps it done', () => {
  const state = save(freshState(), 'reminders', reminder);
  const id = state.reminders[0].id;
  const done = change(state, { type: 'toggle', collection: 'reminders', id });
  assert.equal(save(done, 'reminders', { ...reminder, title: 'Meter' }, id).reminders[0].done, 1);
  assert.equal(save(done, 'reminders', { ...reminder, time: '10:00' }, id).reminders[0].done, 0);
});

test('shift alerts are opt-in, require valid future times and respect phone availability', () => {
  const state = freshState();
  assert.equal(save(state, 'shifts', { ...shift, sms: true }).reminders.length, 0);
  for (const alertMinutes of [null, '0', 1, 90, -2]) {
    assert.throws(() => save(state, 'shifts', { ...shift, alertMinutes }), RangeError);
  }
  assert.throws(() => save(state, 'shifts', { ...shift, alertMinutes: 0, sms: true }), /phone/);
  assert.throws(() => save(state, 'shifts', {
    ...shift, date: '2026-01-01', start: '12:15', alertMinutes: 15,
  }), /future/);
  const title = 'a'.repeat(70) + '🕛';
  const result = save(state, 'shifts', { ...shift, title, start: '00:30', alertMinutes: 120 });
  const [r] = result.reminders;
  assert.equal(r.dueMs, Date.parse('2026-01-04T22:30Z'));
  assert.ok(r.title.length <= 80 && r.title.isWellFormed());
  assert.match(r.title, / at 00:30$/);
  assert.equal(r.smsStatus, 'off');
});

test('each shift gets its own alert, following edits and deletion of only the matching shifts', () => {
  const initial = save(freshState(), 'reminders', reminder);
  const state = save(initial, 'shifts', { ...shift, copies: 3, every: 7, alertMinutes: 30 });
  assert.equal(state.reminders.length, 4);
  const [, first, second, third] = state.reminders;
  assert.deepEqual([first, second, third].map(r => r.shiftId), state.shifts.map(s => s.id));
  assert.equal(new Set(state.reminders.map(r => r.id)).size, 4);
  assert.equal(second.category, 'Work');
  assert.equal(second.leadMinutes, 30);
  assert.equal(second.title, 'Shop at 09:00');
  assert.equal(second.dueMs, Date.parse('2026-01-12T08:30Z'));
  const edited = save(state, 'shifts', { ...state.shifts[1], start: '10:00' }, second.shiftId);
  assert.deepEqual(edited.reminders[2], { ...second, dueMs: second.dueMs + 3600_000, title: 'Shop at 10:00' });
  const remove = { type: 'delete', collection: 'shifts', id: second.shiftId };
  assert.deepEqual(change(edited, remove).reminders, [...initial.reminders, first, third]);
  assert.deepEqual(change(edited, { ...remove, future: true }).reminders, [...initial.reminders, first]);
  const disabled = save(state, 'shifts', { ...state.shifts[1], alertMinutes: -1 }, second.shiftId);
  assert.deepEqual(disabled.reminders, [...initial.reminders, first, third]);
  assert.equal(disabled.shifts.length, 3);
});

test('shift edits retain delivery status unless the alarm changes and never duplicate past alerts', () => {
  const state = save({ ...freshState(), push: true }, 'shifts', { ...shift, alertMinutes: 0, sms: true });
  const [r] = state.reminders;
  const sent = { ...state, reminders: [{ ...r, smsStatus: 'sent', done: 1 }] };
  const edit = { type: 'save', collection: 'shifts', id: r.shiftId, data: { ...shift, title: 'Cover' } };
  const updated = change(sent, edit, r.dueMs + 1);
  assert.deepEqual(updated.reminders, [{ ...sent.reminders[0], title: 'Cover at 09:00' }]);
  assert.throws(() => change(updated, { ...edit, data: { ...shift, alertMinutes: 15 } }, r.dueMs), /future/);
  const moved = change(updated, { ...edit, data: { ...shift, start: '11:00', alertMinutes: 60 } }, r.dueMs);
  assert.deepEqual(moved.reminders, [{ ...r, title: 'Shop at 11:00', leadMinutes: 60, dueMs: r.dueMs + 3600_000 }]);
});

test('linked alarms follow the new time zone by real minutes across the clock change', () => {
  const gmt = configure(freshState(), { zone: 'Etc/GMT' });
  const state = save(gmt, 'shifts', { ...shift, date: '2026-03-29', start: '02:15', alertMinutes: 30 });
  const london = configure(state, { zone: 'Europe/London' });
  assert.equal(state.reminders[0].dueMs, Date.parse('2026-03-29T01:45Z'));
  assert.equal(london.reminders[0].dueMs, Date.parse('2026-03-29T00:45Z'));
  assert.deepEqual(configure(london, { zone: 'Etc/GMT' }).reminders, state.reminders);
});

test('clock changes never queue a second delivery or make a moved alert fire late', () => {
  const state = save({ ...freshState(), push: true }, 'shifts', {
    ...shift, date: '2026-07-15', alertMinutes: 30, sms: true,
  });
  const [r] = state.reminders;
  for (const [before, after] of [['pending','missed'], ['sent','sent'], ['sending','failed']]) {
    const london = change({ ...state, reminders: [{ ...r, smsStatus: before }] }, {
      type: 'settings', data: { ...state.settings, zone: 'Europe/London' },
    }, r.dueMs - 30 * 60_000);
    assert.equal(london.reminders[0].smsStatus, after);
  }
});

test('toggling keeps a shift reminder linked, but manual edits and snoozes detach it', () => {
  const state = save(freshState(), 'shifts', { ...shift, alertMinutes: 15 });
  const [r] = state.reminders;
  const toggle = { type: 'toggle', collection: 'reminders', id: r.id };
  const done = change(state, toggle);
  assert.equal(done.reminders[0].shiftId, r.shiftId);
  const snoozed = change(done, { ...toggle, type: 'snooze' }, r.dueMs);
  const edited = save(done, 'reminders', { ...reminder, shiftId: r.shiftId, leadMinutes: 15 }, r.id);
  for (const detached of [edited, snoozed]) {
    assert.equal(detached.reminders[0].shiftId, null);
    assert.equal(detached.reminders[0].leadMinutes, null);
    const updated = save(detached, 'shifts', { ...shift, start: '11:00' }, r.shiftId);
    assert.deepEqual(updated.reminders, detached.reminders);
    const deleted = change(updated, { type: 'delete', collection: 'shifts', id: r.shiftId });
    assert.deepEqual(deleted.reminders, detached.reminders);
  }
});

test('a future reminder snoozes from its scheduled time and keeps its note', () => {
  const state = save(freshState(), 'reminders', { ...reminder, note: '  Keys and pass  ' });
  const [r] = state.reminders;
  const later = change(state, { type: 'snooze', collection: 'reminders', id: r.id }, r.dueMs - 15 * 60_000);
  assert.equal(later.reminders[0].dueMs, r.dueMs + 10 * 60_000);
  assert.equal(later.reminders[0].note, 'Keys and pass');
  assert.equal(save(state, 'reminders', reminder, r.id).reminders[0].note, 'Keys and pass');
  assert.equal(save(state, 'reminders', { ...reminder, note: '' }, r.id).reminders[0].note, '');
  for (const note of ['a'.repeat(241), 'one\ntwo', 123]) {
    assert.throws(() => save(state, 'reminders', { ...reminder, note }, r.id), RangeError);
  }
});

test('editing a shift keeps its linked reminder note', () => {
  const state = save(freshState(), 'shifts', { ...shift, alertMinutes: 15 });
  const [item] = state.reminders;
  const noted = { ...state, reminders: [{ ...item, note: 'Bring lunch' }] };
  const edited = save(noted, 'shifts', { ...shift, start: '11:00' }, item.shiftId);
  assert.equal(edited.reminders[0].note, 'Bring lunch');
});

test('undoing a future snooze restores a linked shift and its original alarm once', () => {
  const original = save({ ...freshState(), push: true }, 'shifts', { ...shift, alertMinutes: 15, sms: true });
  const [item] = original.reminders;
  const command = { collection: 'reminders', id: item.id };
  const snoozed = change(original, { ...command, type: 'snooze' });
  assert.equal(snoozed.settings.lastSnooze.id, item.id);
  assert.equal(snoozed.reminders[0].shiftId, null);
  const undo = { ...command, type: 'unsnooze' };
  const restored = change(snoozed, undo);
  assert.deepEqual(restored, original);
  assert.throws(() => change(restored, undo), /expired/);
  assert.throws(() => change(snoozed, undo, snoozed.reminders[0].dueMs), /expired/);
  const stale = { ...snoozed, reminders: [{ ...snoozed.reminders[0], smsStatus: 'sending' }] };
  assert.throws(() => change(stale, undo), /changed/);
  const edited = save(snoozed, 'shifts', { ...shift, start: '10:00' }, item.shiftId);
  assert.equal(edited.settings.lastSnooze, undefined);
  assert.throws(() => change(edited, undo), /expired/);
});

test('undoing a just-due snooze never requeues a sent or unconfirmed phone alert', () => {
  const original = save({ ...freshState(), push: true }, 'reminders', { ...reminder, sms: true });
  const [item] = original.reminders;
  const command = { collection: 'reminders', id: item.id };
  for (const smsStatus of ['sent', 'sending', 'failed', 'missed', 'pending']) {
    const state = { ...original, reminders: [{ ...item, smsStatus }] };
    const snoozed = change(state, { ...command, type: 'snooze' }, item.dueMs + 1);
    const restored = change(snoozed, { ...command, type: 'unsnooze' }, item.dueMs + 5000);
    assert.equal(restored.reminders[0].dueMs, item.dueMs);
    assert.equal(restored.reminders[0].smsStatus, smsStatus === 'sending' ? 'failed' : smsStatus);
  }
});

test('only the latest snooze can be undone and edits invalidate its snapshot', () => {
  const state = save(freshState(), 'reminders', { ...reminder, every: 1, copies: 2 });
  const [a, b] = state.reminders;
  const first = change(state, { type:'snooze', collection:'reminders', id:a.id });
  const second = change(first, { type:'snooze', collection:'reminders', id:b.id });
  assert.throws(() => change(second, { type:'unsnooze', collection:'reminders', id:a.id }), /expired/);
  const undo = { type:'unsnooze', collection:'reminders', id:b.id };
  const restored = change(second, undo);
  assert.deepEqual(restored.reminders, first.reminders);
  assert.equal(restored.settings.lastSnooze, undefined);
  const edited = save(second, 'reminders', { ...reminder, note: 'New details' }, b.id);
  assert.throws(() => change(edited, undo), /expired/);
  assert.equal(configure(second, { name:'Sam' }).settings.lastSnooze, undefined);
});

test('snooze reopens completed items at the next whole minute plus ten and rearms only enabled alerts', () => {
  for (const sms of [true, false]) {
    const state = save({ ...freshState(), push: true }, 'reminders', { ...reminder, sms });
    const [item] = state.reminders;
    const toggle = { type: 'toggle', collection: 'reminders', id: item.id };
    const delivered = sms ? { ...state, reminders: [{ ...item, smsStatus: 'sent' }] } : state;
    const done = change(delivered, toggle);
    assert.equal(done.reminders[0].done, 1);
    assert.deepEqual(change(done, toggle), delivered);
    const exact = change(done, { ...toggle, type: 'snooze' }, item.dueMs);
    assert.equal(exact.reminders[0].dueMs, item.dueMs + 10 * 60_000);
    const later = change(done, { ...toggle, type: 'snooze' }, item.dueMs + 1);
    assert.deepEqual(later.reminders[0], {
      ...item, done: 0, dueMs: item.dueMs + 11 * 60_000, smsStatus: sms ? 'pending' : 'off',
    });
  }
});

test('invalid action, title, amount or repetition data is refused', () => {
  const state = save(freshState(), 'expenses', bill);
  for (const data of [
    { title: '  ' }, { title: 'a\nb' }, { title: 'a'.repeat(81) }, { amount: 0 }, { amount: 10.01 },
    { amount: '10' }, { copies: 0 }, { copies: 53, every: 1 }, { copies: 2, every: 3 },
  ]) assert.throws(() => save(state, 'expenses', { ...bill, ...data }), RangeError);
  assert.throws(() => save(state, 'settings', {}), RangeError);
  assert.throws(() => change(state, { type: 'toggle', collection: 'expenses', id: state.expenses[0].id }), RangeError);
  assert.throws(() => save(state, 'reminders', { ...reminder, category: 'Unknown' }), RangeError);
});

test('pay periods include both endpoints, negative anchor gaps, leap months and period offsets', () => {
  for (const [cycle, day, offset, first, last] of [
    ['weekly', '2026-01-04', 0, '2025-12-29', '2026-01-04'],
    ['weekly', '2026-01-05', 0, '2026-01-05', '2026-01-11'],
    ['fortnightly', '2026-01-05', -1, '2025-12-22', '2026-01-04'],
    ['fortnightly', '2026-01-18', 1, '2026-01-19', '2026-02-01'],
    ['fourweekly', '2026-02-01', 1, '2026-02-02', '2026-03-01'],
    ['monthly', '2028-01-31', 1, '2028-02-01', '2028-02-29'],
    ['monthly', '2026-01-31', -1, '2025-12-01', '2025-12-31'],
  ]) assert.deepEqual(periodFor(day, { cycle, anchor: '2026-01-05' }, offset), { first, last });
});

test('finances totals shift start dates and expenses independently, calculating deductions on period gross', () => {
  let state = configure(freshState(), { cycle: 'monthly' });
  state = save(state, 'shifts', { ...shift, date: '2026-05-01', copies: 12, every: 1 });
  state = save(state, 'shifts', { ...shift, date: '2026-05-31', start: '22:00', end: '06:00' });
  state = save(state, 'shifts', { ...shift, date: '2026-06-01' });
  for (const date of ['2026-05-01', '2026-05-31', '2026-06-01']) {
    state = save(state, 'expenses', { ...bill, date });
  }
  const may = finances(state, '2026-05-17');
  assert.equal(may.shifts.length, 13);
  assert.equal(may.expenses.length, 2);
  assert.equal(may.spent, 7398);
  assert.equal(may.breaks, 13 * 30);
  assert.equal(may.minutes, 13 * 450);
  assert.equal(may.grossCents, 13 * 9000);
  assert.equal(may.netCents, estimatePay(13 * 9000, state.settings).netCents);
  const june = finances(state, '2026-05-17', 1);
  assert.equal(june.grossCents, 9000);
  assert.equal(june.spent, 3699);
  assert.equal(finances(state, '2026-05-17', -1).grossCents, 0);
});
