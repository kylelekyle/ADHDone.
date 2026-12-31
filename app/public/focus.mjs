import { addDays, dateInZone, timeInZone, wallTime } from './pay.mjs';

// Keep the original templates lazy so an upgrade doesn't touch existing planners.
// An empty saved list means the user removed the last one.
export function focusData(settings) {
  return settings.focus ?? {
    tasks: [],
    routines: [
      {id:'morning', title:'Morning', steps:['Drink some water', 'Brush teeth', 'Check today’s plan']},
      {id:'work', title:'Before work', steps:['Pack lunch and water', 'Check keys, phone and work pass', 'Check travel time']},
      {id:'bedtime', title:'Bedtime', steps:['Set tomorrow’s alarm', 'Put phone on charge', 'Brush teeth']},
    ],
    timer: null,
  };
}

export const energyLevels = [['low','Low'],['medium','Medium'],['high','High']];
export const routineDays = [
  ['daily','Every day'], ['early','Early shifts'], ['late','Late shifts'],
  ['night','Night shifts'], ['afterNight','After a night shift'], ['off','Days marked off'],
];

// Use the planner's own early, late and night times when possible. A split
// day can make more than one checklist relevant.
export function shiftKind(shift, settings = {}) {
  if ((shift.kind && shift.kind !== 'work') || !shift.start || !shift.end) return null;
  for (const key of ['early','late','night']) {
    const preset = settings.presets?.[key];
    if (preset?.start === shift.start && preset.end === shift.end) return key;
  }
  if (shift.start < '05:00' || shift.start >= '20:00' ||
      (shift.end < shift.start && shift.end !== '00:00')) return 'night';
  return shift.start < '12:00' ? 'early' : 'late';
}

export function matchingDays({settings, shifts}, date) {
  const types = new Set(['daily']);
  const yesterday = addDays(date, -1);
  if (settings.offDates?.includes(date)) types.add('off');
  for (const shift of shifts) {
    if (shift.date !== date && shift.date !== yesterday) continue;
    const kind = shiftKind(shift, settings);
    if (kind && shift.date === date) types.add(kind);
    if (kind === 'night' && shift.date === yesterday) types.add('afterNight');
  }
  return types;
}

const bySchedule = (a,b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '');
export function scheduledTasks(state, date) {
  return focusData(state.settings).tasks.filter(t => !t.done && t.date === date).sort(bySchedule);
}

// Search the remainder of this rota week. Ignore the previous reservation
// for the task being rescheduled but leave all other commitments in place.
export function findTaskTime(state, minutes, taskId, slots, now = Date.now()) {
  checkMinutes(minutes);
  const {zone, focus} = state.settings;
  const today = dateInZone(now, zone);
  const daysLeft = 7 - (new Date(today).getUTCDay() + 6) % 7;
  const plan = taskId && focus ? {...state,settings:{...state.settings,
    focus:{...focus,tasks:focus.tasks.filter(t => t.id !== taskId)}}} : state;
  for (let i = 0; i < daysLeft; i++) {
    const date = addDays(today,i);
    for (const {startMs,endMs} of slots(plan,date,minutes,now)) {
      const start = Math.ceil(Math.max(now,startMs)/60000)*60000;
      if (start + minutes*60000 <= endMs) return {date,time:timeInZone(start,zone),minutes};
    }
  }
  return null;
}

export function focusBoard(settings, today) {
  const {tasks, routines, timer} = focusData(settings);
  const picked = tasks.filter(task => task.pinned === today);
  const waiting = tasks.filter(task => !task.done && task.pinned !== today);
  const inbox = waiting.filter(task => !task.date);
  const due = waiting.filter(task => task.date && task.date <= today).sort(bySchedule);
  const planned = waiting.filter(task => task.date > today).sort(bySchedule);
  const completed = tasks.filter(task => task.done && task.pinned !== today)
    .sort((a,b) => b.done.localeCompare(a.done));
  // One gentle suggestion. Picking or putting it aside starts a new week.
  const cutoff = addDays(today, -7);
  const revisit = inbox.reduce((oldest, task) =>
    task.updated <= cutoff && (!oldest || task.updated <= oldest.updated) ? task : oldest, null);
  return {picked, inbox, due, planned, completed, revisit, timer, routines:routines.map(routine => ({
    ...routine, ticks:routine.day === today ? routine.ticks : [],
  }))};
}

function focusCheck(ok, message) {
  if (!ok) throw new RangeError(message);
}
function checkMinutes(value) {
  focusCheck(Number.isInteger(value) && value >= 1 && value <= 720, 'Choose between 1 and 720 minutes.');
}

function setPlan(task, data, settings, today) {
  if (data.energy !== undefined) {
    focusCheck(data.energy === '' || energyLevels.some(([key]) => key === data.energy), 'Choose an energy level.');
    if (data.energy) task.energy = data.energy;
    else delete task.energy;
  }
  if (data.date === undefined) return;
  if (data.date === '') {
    focusCheck(!data.time, 'Choose a date for this time.');
    delete task.date;
    delete task.time;
    delete task.minutes;
    return;
  }
  const date = addDays(data.date,0);
  focusCheck(date >= '2000-01-01' && date <= '2099-12-31', 'Choose a date from 2000 to 2099.');
  const minutes = data.minutes === undefined ? 30 : data.minutes;
  checkMinutes(minutes);
  if (data.time !== undefined && data.time !== '') {
    const start = wallTime(date,data.time,settings.zone);
    focusCheck(dateInZone(start + minutes * 60000 - 1,settings.zone) === date, 'Choose a duration that finishes by midnight.');
    task.time = data.time;
  } else delete task.time;
  task.date = date;
  task.minutes = minutes;
  if (date > today) task.pinned = null;
}
function focusLine(value, max, name) {
  focusCheck(typeof value === 'string' && value.trim() && value.trim().length <= max &&
    !/[\x00-\x1f\x7f]/.test(value), 'Enter ' + name + ' on one line, up to ' + max + ' characters.');
  return value.trim();
}

// A deadline survives reloads, background tab throttling and restarts. Let the
// user choose when to begin the next interval, especially after a long absence.
export function focusClock(timer, now = Date.now()) {
  const remaining = timer?.until != null ? Math.max(0, timer.until - now) : timer?.remaining ?? 25 * 60000;
  const status = !timer ? 'ready' : !remaining ? 'finished' : timer.until == null ? 'paused' : 'running';
  const phase = timer?.phase ?? 'focus';
  const next = status === 'finished' && phase === 'focus' ? 'break' : 'focus';
  const round = next === 'break' ? timer.round : timer?.phase === 'break' ? timer.round % 4 + 1 : 1;
  const minutes = next === 'focus' ? 25 : round === 4 ? 15 : 5;
  return {remaining, status, phase, next, round, minutes};
}

function changeTimer(timer, action, now) {
  const {status, remaining, next, round, minutes} = focusClock(timer, now);
  if (action === 'reset') return null;
  if (action === 'start') {
    focusCheck(status === 'ready' || status === 'finished', 'Finish or reset the timer first.');
    return {phase:next, round, until:now + minutes * 60000};
  }
  if (action === 'pause') {
    focusCheck(status === 'running', 'The timer is no longer running.');
    return {phase:timer.phase, round:timer.round, until:null, remaining};
  }
  focusCheck(action === 'resume' && status === 'paused', 'Pause the timer first.');
  return {phase:timer.phase, round:timer.round, until:now + remaining};
}

export function changeFocus(state, command, makeId, now = Date.now()) {
  const {settings} = state;
  const {action, id, data} = command;
  const today = dateInZone(now, settings.zone);
  const focus = focusData(settings);
  const {tasks, routines} = focus;
  const update = patch => ({...state, settings:{...settings, focus:{...focus, ...patch}}});

  if (['start','pause','resume','reset'].includes(action)) {
    return update({timer:changeTimer(focus.timer, action, now)});
  }

  if (['routine','step','deleteRoutine'].includes(action)) {
    const existing = routines.find(row => row.id === id);
    focusCheck(existing || (id == null && action === 'routine'), 'This routine no longer exists.');
    if (action === 'deleteRoutine') return update({routines:routines.filter(row => row !== existing)});
    const ticks = existing?.day === today ? existing.ticks : [];
    let routine;
    if (action === 'step') {
      const index = data?.step;
      focusCheck(Number.isInteger(index) && index >= 0 && index < existing.steps.length, 'Choose a checklist item.');
      routine = {...existing, day:today, ticks:ticks.includes(index) ? ticks.filter(i => i !== index) : [...ticks,index]};
    } else {
      const title = focusLine(data?.title, 64, 'a routine name');
      focusCheck(Array.isArray(data?.steps) && data.steps.length > 0 && data.steps.length <= 32,
        'Enter between 1 and 32 steps, one per line.');
      const steps = data.steps.map(step => focusLine(step, 120, 'each step'));
      // Match by text so rearranging the list doesn't tick the wrong item.
      const checked = ticks.map(i => existing.steps[i]);
      const kept = [];
      steps.forEach((step,i) => {
        const match = checked.indexOf(step);
        if (match !== -1) { checked.splice(match,1); kept.push(i); }
      });
      routine = {id:existing?.id ?? makeId(), title, steps, day:today, ticks:kept};
      const when = data.when === undefined ? existing?.when || 'daily' : data.when;
      focusCheck(routineDays.some(([key]) => key === when), 'Choose when to show this routine.');
      if (when !== 'daily') routine.when = when;
    }
    return update({routines:existing ? routines.map(row => row === existing ? routine : row) : [...routines,routine]});
  }

  const existing = tasks.find(row => row.id === id);
  focusCheck(existing || (id == null && action === 'task'), 'This task no longer exists.');
  if (action === 'deleteTask') return update({tasks:tasks.filter(row => row !== existing)});
  const task = {...existing, updated:today};
  if (action === 'task') {
    task.title = focusLine(data?.title, 180, 'a task');
    if (!existing) { task.id = makeId(); task.created = today; }
    if (data.selected !== undefined) {
      focusCheck(typeof data.selected === 'boolean', 'Choose whether to add this task to today.');
      task.pinned = data.selected ? today : null;
    }
    setPlan(task,data,settings,today);
  } else if (action === 'pick') {
    focusCheck(!(task.date > today), 'Move this task to today first.');
    task.pinned = task.pinned === today ? null : today;
  } else if (action === 'tomorrow') {
    focusCheck(!task.done, 'Reopen this task to move it.');
    setPlan(task,{date:addDays(today,1), minutes:task.minutes},settings,today);
  } else if (action === 'done') {
    task.done = task.done ? null : today;
  } else {
    focusCheck(action === 'later', 'Choose a task action.');
    task.pinned = null;
  }
  if (task.pinned === today && existing?.pinned !== today) {
    focusCheck(!task.done, 'Reopen this task before choosing it for today.');
    focusCheck(tasks.filter(row => row.pinned === today).length < 3,
      'You’ve picked three for today. Remove one from today to make room.');
  }
  return update({tasks:existing ? tasks.map(row => row === existing ? task : row) : [task,...tasks]});
}
