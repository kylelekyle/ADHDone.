import test from 'node:test';
import assert from 'node:assert/strict';
import { changeFocus, focusBoard, scheduledTasks, shiftKind, matchingDays, findTaskTime } from '../app/public/focus.mjs';
import { freeSlots } from '../app/public/planner.mjs';

const monday = '2027-03-29';
const tuesday = '2027-03-30';
const now = Date.parse('2027-03-28T23:30:00Z'); // Monday in London.
const initial = () => ({settings:{zone:'Europe/London',offDates:[tuesday]}, shifts:[]});
function edit(state, action, id, data) {
  return changeFocus(state,{type:'focus',action,id,data},()=> 'id-' + (state.settings.focus?.tasks.length || 0),now);
}

test('future tasks stay out of immediate suggestions and return on their scheduled local day', () => {
  const state = edit(initial(),'task',undefined,{title:'Post letter',date:tuesday,energy:'low'});
  const task = scheduledTasks(state,tuesday)[0];
  assert.equal(task.minutes,30);
  assert.equal(task.energy,'low');
  assert.equal(task.time,undefined);
  const board = focusBoard(state.settings,monday);
  assert.equal(board.planned[0],task);
  assert.deepEqual(board.inbox,[]);
  assert.equal(focusBoard(state.settings,tuesday).due[0],task);
  assert.equal(focusBoard(state.settings,'2027-04-20').due[0],task);
  assert.equal(focusBoard(state.settings,'2027-04-20').revisit,null);
  const complete = edit(state,'done',task.id);
  assert.deepEqual(scheduledTasks(complete,tuesday),[]);
  assert.deepEqual(focusBoard(complete.settings,tuesday).due,[]);
  assert.equal(scheduledTasks(edit(complete,'done',task.id),tuesday).length,1);
  assert.throws(()=>edit(complete,'tomorrow',task.id),/Reopen/);
  const cleared = edit(state,'task',task.id,{title:task.title,date:'',energy:''});
  assert.equal(focusBoard(cleared.settings,monday).inbox[0].energy,undefined);
  assert.deepEqual(scheduledTasks(cleared,tuesday),[]);
});

test('moving a pick to tomorrow frees its slot and keeps one copy with flexible timing', () => {
  const state = edit(initial(),'task',undefined,{title:'Sort laundry',date:monday,time:'16:30',minutes:45,selected:true,energy:'medium'});
  const [task] = focusBoard(state.settings,monday).picked;
  const next = edit(state,'tomorrow',task.id);
  const [moved] = scheduledTasks(next,tuesday);
  assert.equal(moved.id,task.id);
  assert.equal(moved.energy,'medium');
  assert.equal(moved.minutes,45);
  assert.equal(moved.time,undefined);
  assert.equal(next.settings.focus.tasks.length,1);
  assert.deepEqual(focusBoard(next.settings,monday).picked,[]);
  assert.equal(scheduledTasks(state,monday)[0].time,'16:30');
});

test('Find time uses confirmed days and avoids other planned tasks without blocking itself', () => {
  const state = edit(initial(),'task',undefined,{title:'Get groceries',date:tuesday,time:'09:00',minutes:40});
  const id = scheduledTasks(state,tuesday)[0].id;
  assert.deepEqual(findTaskTime(state,20,id,freeSlots,now),{date:tuesday,time:'09:00',minutes:20});
  assert.deepEqual(findTaskTime(state,45,undefined,freeSlots,now),{date:tuesday,time:'09:40',minutes:45});
  assert.equal(findTaskTime(state,720,undefined,freeSlots,now),null);
  const sunday = Date.parse('2027-03-28T18:30:00Z');
  assert.equal(findTaskTime(state,30,undefined,freeSlots,sunday),null);
  const partial = Date.parse('2027-03-30T09:08:20Z');
  assert.equal(findTaskTime(state,30,undefined,freeSlots,partial).time,'10:09');
});

test('routines follow the logged shift, including split days, and recognise confirmed days off only', () => {
  const state = {...initial(),shifts:[
    {date:monday,start:'05:00',end:'13:00'}, {date:monday,start:'22:00',end:'06:00'}
  ]};
  assert.deepEqual([...matchingDays(state,monday)],['daily','early','night']);
  assert.deepEqual([...matchingDays(state,tuesday)],['daily','off','afterNight']);
  assert.deepEqual([...matchingDays(state,'2027-03-31')],['daily']);
  assert.equal(shiftKind({start:'15:00',end:'23:00'}),'late');
  assert.equal(shiftKind({start:'13:00',end:'16:00'},{presets:{early:{start:'13:00',end:'16:00'}}}),'early');
  assert.equal(shiftKind({kind:'holiday'}),null);
  const routine = {title:'After work',steps:['Pack tomorrow’s lunch'],when:'late'};
  const first = edit(state,'routine','work',routine);
  assert.equal(first.settings.focus.routines[1].when,'late');
  const next = edit(first,'routine','work',{...routine,when:'daily'});
  assert.equal(next.settings.focus.routines[1].when,undefined);
});

test('malformed task times, energy levels and routine days cannot change the planner', () => {
  const state = initial();
  for (const data of [{energy:'low '},{date:'2027-02-29'}, {date:monday,minutes:0},
    {date:monday,minutes:2.5}, {date:monday,time:'23:59',minutes:2},
    {date:'2027-03-28',time:'01:30'}, {date:'',time:'14:15'}]) {
    assert.throws(()=>edit(state,'task',undefined,{title:'Schedule',...data}),RangeError);
  }
  assert.throws(()=>edit(state,'routine','morning',{title:'Start',steps:['Tea'],when:'any'}),RangeError);
  assert.deepEqual(state,initial());
});
