import { addDays, dateInZone } from './pay.mjs';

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

export function focusBoard(settings, today) {
  const {tasks, routines, timer} = focusData(settings);
  const picked = tasks.filter(task => task.pinned === today);
  const inbox = tasks.filter(task => !task.done && task.pinned !== today);
  const completed = tasks.filter(task => task.done && task.pinned !== today)
    .sort((a,b) => b.done.localeCompare(a.done));
  // One gentle suggestion. Picking or putting it aside starts a new week.
  const cutoff = addDays(today, -7);
  const revisit = inbox.reduce((oldest, task) =>
    task.updated <= cutoff && (!oldest || task.updated <= oldest.updated) ? task : oldest, null);
  return {picked, inbox, completed, revisit, timer, routines:routines.map(routine => ({
    ...routine, ticks:routine.day === today ? routine.ticks : [],
  }))};
}

function focusCheck(ok, message) {
  if (!ok) throw new RangeError(message);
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
  } else if (action === 'pick') {
    task.pinned = task.pinned === today ? null : today;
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
