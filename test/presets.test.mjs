import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { changeState, freshState, listPresets } from '../app/public/model.mjs';

const change = (state, command) => changeState(state, command, randomUUID, Date.parse('2025-01-01T10:00Z'));
const preset = (state, data) => change(state, { type:'preset', data });
const list = state => listPresets(state.settings);
const get = (state, key) => list(state).find(p => p.key === key);
const cover = { action:'add', name:'Cover', colour:'late', start:'19:30', end:'03:30', rateCents:1750 };

test('existing rota buttons and saved time overrides carry over without a reset', () => {
  const state = freshState();
  const buttons = list(state);
  assert.deepEqual(buttons.map(p => p.name), ['Early','Late','Night','Holiday','SSP','Off','Clear']);
  assert.deepEqual(buttons.map(p => p.kind), ['work','work','work','holiday','ssp','off','clear']);
  assert.ok(buttons.every(p => p.builtin && !p.hidden));
  const night = { start:'20:45', end:'05:15', rateCents:1875 };
  const legacy = { ...state, settings:{ ...state.settings, presets:{ night } } };
  const renamed = preset(legacy, { action:'edit', key:'night', name:'Closing' });
  assert.deepEqual(get(renamed, 'night'), { ...get(state, 'night'), ...night, name:'Closing' });
  assert.equal(get(legacy, 'night').name, 'Night');
});

test('custom shifts can share hours and retain separate names, colours and hourly rates', () => {
  let state = preset(freshState(), cover);
  const first = list(state).find(p => !p.builtin);
  assert.equal(first.kind, 'work');
  assert.equal(first.name, cover.name);
  assert.equal(first.rateCents, cover.rateCents);
  state = preset(state, { ...cover, name:'Weekday cover', rateCents:null });
  const second = list(state).find(p => p.name === 'Weekday cover');
  assert.notEqual(first.key, second.key);
  assert.equal(second.rateCents, null);
  const update = { name:'Weekend cover', colour:'night', start:'20:00', end:'04:00', rateCents:1950 };
  state = preset(state, { action:'edit', key:first.key, ...update });
  assert.deepEqual(get(state, first.key), { ...first, ...update });
  assert.deepEqual(get(state, second.key), second);
  state = preset(state, { action:'remove', key:first.key });
  assert.equal(get(state, first.key), undefined);
  assert.deepEqual(get(state, second.key), second);
  assert.throws(() => preset(state, { action:'restore', key:first.key }), RangeError);
});

test('all seven built-ins can be renamed, hidden together and restored with their original actions', () => {
  let state = freshState();
  const defaults = list(state);
  for (const item of defaults) {
    state = preset(state, { action:'edit', key:item.key, name:'My ' + item.name });
    state = preset(state, { action:'remove', key:item.key });
  }
  assert.equal(list(state).filter(p => !p.hidden).length, 0);
  for (const item of defaults) {
    state = preset(state, { action:'restore', key:item.key });
    assert.deepEqual(get(state, item.key), { ...item, name:'My ' + item.name });
  }
});

test('renaming or hiding leave buttons preserves holiday and sick pay settings', () => {
  let state = preset(freshState(), { action:'edit', key:'ssp', name:'Sick', leaveCents:null });
  assert.equal(state.settings.sspCents, null);
  state = preset(state, { action:'edit', key:'ssp', name:'Sick', leaveCents:2850 });
  state = preset(state, { action:'edit', key:'holiday', name:'Leave', autoHoliday:true, leaveCents:9100 });
  for (const key of ['ssp','holiday']) {
    state = preset(state, { action:'edit', key, name:'Paid ' + key });
    state = preset(state, { action:'remove', key });
  }
  assert.equal(state.settings.sspCents, 2850);
  assert.equal(state.settings.holidayCents, 9100);
  assert.equal(state.settings.autoHoliday, true);
});

test('editing and removing a shortcut keeps booked shifts, linked reminders and days off intact', () => {
  let state = preset(freshState(), cover);
  const {key, name, start, end, rateCents} = list(state).find(p => !p.builtin);
  state = change(state, { type:'week', data:{ start:'2025-06-02', entries:[
    { date:'2025-06-02', title:name, start, end, rateCents, autoBreak:true, alertMinutes:30 },
    { date:'2025-06-04', off:true },
  ] } });
  const snapshot = structuredClone(state);
  assert.equal(snapshot.reminders.length, 1);
  state = preset(state, { action:'edit', key, name:'New cover', start:'20:30', end:'04:30', rateCents:null });
  state = preset(state, { action:'remove', key });
  state = preset(state, { action:'remove', key:'off' });
  assert.deepEqual(state.shifts, snapshot.shifts);
  assert.deepEqual(state.reminders, snapshot.reminders);
  assert.deepEqual(state.settings.offDates, snapshot.settings.offDates);
});

test('invalid names, times, colours, rates and missing preset keys leave the list unchanged', () => {
  const state = preset(preset(freshState(), cover), { action:'remove', key:'night' });
  const before = structuredClone(state);
  for (const fields of [
    { name:'' }, { name:'  ' }, { name:'a'.repeat(33) }, { name:'A\nB' }, { name:' COVER ' }, { name:'night' },
    { start:'25:00' }, { end:cover.start }, { colour:'unknown' }, { rateCents:-1 }, { rateCents:1.5 },
  ]) {
    assert.throws(() => preset(state, { ...cover, name:'Spare', ...fields }), RangeError);
  }
  for (const data of [
    { action:'edit', key:'clear', name:'off' }, { action:'remove', key:'unknown' },
    { action:'edit', key:'unknown', name:'Unknown' }, { action:'restore', key:'unknown' },
    { action:'other', key:'night' },
  ]) {
    assert.throws(() => preset(state, data), RangeError);
  }
  assert.deepEqual(state, before);
});
