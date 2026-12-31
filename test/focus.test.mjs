import test from 'node:test';
import assert from 'node:assert/strict';
import { changeFocus, focusBoard, focusClock, focusData } from '../app/public/focus.mjs';

const now = Date.parse('2027-03-28T23:30:00Z'); // Monday in London after the spring clock change.
const today = '2027-03-29';
const minute = 60000;
const day = 1440 * minute;
const state = () => ({settings:{zone:'Europe/London',name:'Sample'}, shifts:[]});
function planner() {
  let current = state(), n = 0, timestamp = now;
  return {
    do(action,id,data) {
      current = changeFocus(current,{type:'focus',action,id,data},() => 'item-' + (++n),timestamp);
      return current;
    },
    add(title,selected) {
      this.do('task',undefined,{title,selected});
      return this.focus.tasks[0].id;
    },
    advance(delta) {timestamp += delta;},
    get state() {return current;},
    get focus() {return focusData(current.settings);},
    get clock() {return focusClock(this.focus.timer,timestamp);},
    get board() {return focusBoard(current.settings,today);},
  };
}

test('brain dump takes only a title and stays separate from the day’s schedule', () => {
  const p = planner(), initial = p.state;
  const id = p.add('  Find birthday card  ');
  assert.deepEqual(p.focus.tasks, [{id,title:'Find birthday card',created:today,updated:today}]);
  assert.equal(p.state.shifts, initial.shifts);
  assert.deepEqual(initial,state());
  assert.equal(p.board.picked.length,0);
  p.do('task',id,{title:'Buy birthday card'});
  assert.equal(p.board.inbox[0].title,'Buy birthday card');
  p.do('done',id);
  assert.equal(p.board.completed[0].id,id);
  p.do('done',id);
  assert.equal(p.board.inbox[0].id,id);
  p.do('deleteTask',id);
  assert.equal(p.focus.tasks.length,0);
  assert.throws(() => p.do('task',id,{title:'Recreate'}), /no longer exists/);
});

test('three slots include finished picks, can be swapped, and reset at planner midnight', () => {
  const p = planner();
  const first = p.add('First',true), second = p.add('Second',true), third = p.add('Third');
  const fourth = p.add('Fourth');
  p.do('pick',third);
  p.do('done',first);
  assert.equal(p.board.picked.length,3);
  assert.equal(p.board.inbox.length,1);
  assert.throws(() => p.do('pick',fourth),/three/);
  assert.throws(() => p.add('Fifth',true),/three/);
  assert.throws(() => p.do('task',fourth,{title:'Fourth',selected:true}),/three/);
  p.do('pick',second);
  p.do('pick',fourth);
  assert.deepEqual(p.board.inbox.map(t => t.id),[second]);
  const tomorrow = focusBoard(p.state.settings,'2027-03-30');
  assert.equal(tomorrow.picked.length,0);
  assert.equal(tomorrow.inbox.length,3);
  assert.equal(tomorrow.completed[0].id,first);
  p.advance(day);
  assert.throws(() => p.do('pick',first),/Reopen/);
});

test('resurface only one old task, put it aside for seven days and never suggest a completed task', () => {
  const p = planner();
  const first = p.add('Old'), second = p.add('Newer');
  const at = date => focusBoard(p.state.settings,date).revisit?.id;
  assert.equal(at('2027-04-04'),undefined);
  assert.equal(at('2027-04-05'),first);
  p.advance(day*7);
  p.do('later',first);
  assert.equal(at('2027-04-05'),second);
  p.do('done',second);
  assert.equal(at('2027-04-11'),undefined);
  assert.equal(at('2027-04-12'),first);
});

test('daily checklists reset by local date, preserve matching completed steps on edit and allow removing templates', () => {
  const p = planner();
  const list = () => p.board.routines[0];
  assert.deepEqual(p.focus.routines.map(r => r.id),['morning','work','bedtime']);
  p.do('step','morning',{step:1});
  assert.deepEqual(list().ticks,[1]);
  const step = list().steps[1];
  p.do('routine','morning',{title:'Fresh start',steps:[step,'Open blinds']});
  assert.deepEqual(list().ticks,[0]);
  assert.deepEqual(focusBoard(p.state.settings,'2027-03-30').routines[0].ticks,[]);
  p.advance(day);
  p.do('step','morning',{step:1});
  assert.deepEqual(p.focus.routines[0].ticks,[1]);
  p.do('step','morning',{step:1});
  assert.deepEqual(p.focus.routines[0].ticks,[]);
  for (const item of p.focus.routines) p.do('deleteRoutine',item.id);
  assert.deepEqual(p.focus.routines,[]);
  assert.equal(focusData(state().settings).routines.length,3);
  p.do('routine',undefined,{title:'After work',steps:['Put work bag away']});
  assert.equal(p.focus.routines.length,1);
  assert.equal(list().title,'After work');
});

test('Pomodoro uses a real deadline across reloads, supports pause, resume, reset and waits for the next start', () => {
  const p = planner();
  assert.equal(p.clock.status,'ready');
  p.do('start');
  assert.equal(p.clock.remaining,25*minute);
  assert.throws(() => p.do('start'),/reset/);
  const saved = JSON.parse(JSON.stringify(p.focus.timer));
  p.advance(12134);
  assert.equal(focusClock(saved,now+12134).remaining,25*minute-12134);
  p.do('pause');
  p.advance(9*day);
  assert.equal(p.clock.remaining,25*minute-12134);
  assert.equal(p.clock.status,'paused');
  p.do('resume');
  p.advance(day);
  assert.equal(p.clock.status,'finished');
  assert.equal(p.clock.remaining,0);
  assert.throws(() => p.do('pause'),/running/);
  p.do('start');
  assert.equal(p.clock.phase,'break');
  assert.equal(p.clock.remaining,5*minute);
  p.do('reset');
  assert.equal(p.clock.status,'ready');
  assert.equal(p.clock.phase,'focus');
});

test('every fourth round offers a long break and the next round is short again', () => {
  const p = planner();
  for (const length of [5,5,5,15,5]) {
    p.do('start');
    p.advance(25*minute);
    assert.equal(p.clock.minutes,length);
    p.do('start');
    assert.equal(p.clock.remaining,length*minute);
    p.advance(length*minute);
    assert.equal(p.clock.next,'focus');
  }
});

test('invalid item, routine and timer requests are rejected without changing the profile', () => {
  const p = planner();
  for (const title of ['',null,'  ','a\nb','a'.repeat(181)]) assert.throws(() => p.add(title),RangeError);
  assert.throws(() => p.add('Unsafe','true'),RangeError);
  for (const step of [-1,1.2,3,undefined]) assert.throws(() => p.do('step','morning',{step}),RangeError);
  for (const steps of [[],[' '],['x'.repeat(121)],Array(33).fill('step'),false]) {
    assert.throws(() => p.do('routine',undefined,{title:'Work',steps}),RangeError);
  }
  for (const action of ['unknown','resume','pause','step']) assert.throws(() => p.do(action),RangeError);
  assert.deepEqual(p.state,state());
});
