import { focusBoard, focusClock, focusData, energyLevels, routineDays, matchingDays, findTaskTime } from './focus.mjs';
import { clashes, freeSlots } from './planner.mjs';
import { addDays, wallTime } from './pay.mjs';

export function createFocus(ctx) {
  const {getState, nowDay, dayName, click, ico, esc, field, input, select, formError, saveBtn, dialogHead,
    pop, root, change, toast, shell, go, show} = ctx;
  const board = () => focusBoard(getState().settings, nowDay());
  const data = () => focusData(getState().settings);
  const button = (key, label, cls='btn quiet', title) => click('focus:' + key, label, cls, title);
  const quiet = () => button('one', 'I’m overwhelmed', 'btn quiet');
  let solo = false, soloId, energy = '', lastRunning, soloTimer = false, tab = 'tasks', draft = '', jumping = false;
  function reset() {
    if (jumping) return;
    solo = soloTimer = false;
    soloId = undefined;
    energy = '';
    tab = 'tasks';
    draft = '';
  }

  const timerText = ms => {
    const seconds = Math.ceil(ms / 1000);
    return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2,'0')).join(':');
  };
  function timerLink(clock) {
    if (clock.status === 'ready') return '';
    const label = clock.phase === 'focus' ? 'Focus' : 'Break';
    return button('clock', ico('clock',16) + label + ' ' + (clock.status === 'finished' ? 'complete' :
      '<span data-countdown>' + timerText(clock.remaining) + '</span>' + (clock.status === 'paused' ? ' paused' : '')), 'link');
  }
  function timerContent(clock) {
    const {status, phase, minutes, next} = clock;
    const current = phase === 'focus' ? 'Focus' : 'Break';
    const label = current + (status === 'finished' ? ' complete' : status === 'paused' ? ' paused' : '');
    let primary;
    if (status === 'running') primary = button('pause','Pause','btn primary');
    else if (status === 'paused') primary = button('resume','Resume','btn primary');
    else primary = button('start', next === 'break' ? 'Start ' + minutes + ' min break' : 'Start focus', 'btn primary');
    return `<div class="focus-face">
        <div class="eyebrow">${label}</div>
        <div class="focus-time" role="timer" data-countdown>${timerText(clock.remaining)}</div>
        <div class="actions">${primary}${status === 'ready' ? '' : button('reset','Reset','btn outline')}</div>
      </div>`;
  }
  function timer(timer) {
    const clock = focusClock(timer);
    return `<section id="focus-timer" class="card">
      <h2>${ico('clock',18)} Pomodoro timer</h2>
      <div data-timer="${clock.status}">${timerContent(clock)}</div>
      <p>25 min focus, then a 5 min break. Take 15 min after every fourth round.</p>
    </section>`;
  }
  // Only the digits change each second. On expiry replace the controls without
  // touching an unfinished task draft, losing scroll or dismissing a dialog.
  function tick() {
    if (!getState()) {lastRunning = null; return;}
    const {timer} = data();
    const clock = focusClock(timer);
    if (clock.status === 'running') {
      lastRunning = timer.until;
      const text = timerText(clock.remaining);
      for (const el of root.querySelectorAll('[data-countdown]')) if (text !== el.textContent) el.textContent = text;
      return;
    }
    if (clock.status === 'finished') {
      for (const el of root.querySelectorAll('[data-timer="running"]')) {
        el.dataset.timer = 'finished';
        el.innerHTML = timerContent(clock);
      }
      for (const el of root.querySelectorAll('[data-clock-link]')) {
        if (el.querySelector('[data-countdown]')) el.innerHTML = timerLink(clock);
      }
      if (lastRunning === timer.until) toast(clock.phase === 'focus' ? 'Focus complete. Time for a break.' : 'Break complete. Ready for another round?');
    }
    lastRunning = null;
  }

  function checkTask(task) {
    return button('done:' + task.id, task.done ? ico('check',15) : '', 'tick', (task.done ? 'Reopen ' : 'Complete ') + task.title);
  }
  function taskTitle(task) {
    const details = [task.date && dayName(task.date), task.time, task.energy && task.energy+' energy'].filter(Boolean).join(' · ');
    const subtitle = !task.done && details ? '<small>'+esc(details)+'</small>' : '';
    return button('task:' + task.id, '<strong>' + esc(task.title) + '</strong>'+subtitle, 'rowtext', 'Edit ' + task.title);
  }
  function today() {
    const {picked, due, revisit, timer} = board();
    return `<section class="card focus-today">
      <div class="focus-top">
        ${click('nav:focus',ico('list',18) + 'Today’s three ' + ico('arrow',16),'link focus-jump','Open Focus')}
        ${quiet()}
      </div>
      ${picked.length ? `<div class="focus-picks">${picked.map(task => `<div class="row${task.done?' complete':''}">
        ${checkTask(task)}${taskTitle(task)}</div>`).join('')}</div>` :
        due.length ? '' : revisit ? `<div class="focus-revisit"><span>Worth another look?</span>${taskTitle(revisit)}
          ${button('pick:' + revisit.id,'Today','btn mini')}${button('later:' + revisit.id,'Ask in a week','link')}</div>` :
          button('addToday',ico('plus',15)+'Add a task','link')}
      ${due.length ? button('due',ico('calendar',15)+due.length+' planned '+(due.length===1?'task':'tasks')+' to check','link focus-due-link') : ''}
      <span data-clock-link>${timerLink(focusClock(timer))}</span>
    </section>`;
  }
  function taskRow(task, picked=false, full=false) {
    const defer = !task.done && (picked || task.date <= nowDay()) ?
      button('tomorrow:'+task.id, 'Tomorrow', 'link focus-defer', 'Move to tomorrow without a fixed time · '+task.title) : '';
    const action = picked ? button('pick:' + task.id, ico('close',16), 'icon link', 'Remove from today · ' + task.title) :
      task.done || full || task.date > nowDay() ? '' :
      button('pick:' + task.id, ico('plus',14) + (defer ? '' : 'Today'), defer ? 'icon link' : 'btn mini', 'Choose for today · ' + task.title);
    return `<div class="row${task.done?' complete':''}">${checkTask(task)}${taskTitle(task)}${defer}${action}</div>`;
  }
  function captureForm(value='', short=false) {
    return `<form id="brain-dump" data-focus="capture">
      <div class="focus-capture">
        ${input('title', value, 'required maxlength="180" autocomplete="off" aria-label="New task" placeholder="' +
          (short ? 'One small step' : 'What’s on your mind?') + '"')}
        ${saveBtn(ico('plus',16) + 'Add')}
      </div>
    </form>`;
  }
  function list(tasks, id, full) {
    const rows = subset => subset.map(task => taskRow(task,false,full)).join('');
    return rows(tasks.slice(0,5)) + (tasks.length > 5 ? `<details class="focus-fold" id="${id}">
      <summary>Show ${tasks.length - 5} more</summary>${rows(tasks.slice(5))}</details>` : '');
  }
  function tasksCard({inbox, planned, completed, picked, revisit}) {
    const full = picked.length === 3;
    const others = inbox.filter(task => task !== revisit);
    return `<section class="card focus-tasks">
      <div class="cardtop"><h2>Brain dump</h2></div>
      <p class="subtle">${inbox.length ? 'Tap a task to plan it or set its energy level.' : 'New tasks will appear here.'}</p>
      ${revisit ? `<div class="focus-revisit">
        <div class="focus-top"><strong>Worth another look?</strong>${button('later:' + revisit.id,'Ask in a week','link')}</div>
        ${taskRow(revisit,false,full)}</div>` : ''}
      ${list(others,'more-tasks',full)}
      ${planned.length ? `<details class="focus-fold" id="planned-tasks"><summary>Coming up · ${planned.length}</summary>
        ${list(planned,'more-planned',true)}</details>` : ''}
      ${completed.length ? `<details class="focus-fold" id="finished-tasks"><summary>Completed · ${completed.length}</summary>
        ${list(completed,'more-finished',true)}</details>` : ''}
    </section>`;
  }
  function checklist({id,title,steps,ticks,when}) {
    const schedule = routineDays.find(([key]) => key === when)?.[1];
    return `<details class="focus-fold" id="checklist-${esc(id)}">
      <summary><span>${esc(title)}</span><small>${ticks.length === steps.length ? ico('check',15) : ''} ${ticks.length} / ${steps.length}</small>
        ${schedule ? `<span class="focus-when">${esc(schedule)}</span>` : ''}</summary>
      ${steps.map((step,i) => {
        const checked = ticks.includes(i);
        return `<button type="button" class="focus-step${checked ? ' complete' : ''}" data-act="focus:step:${esc(id)}:${i}"
          role="checkbox" aria-checked="${checked}"><span class="tick">${checked ? ico('check',15) : ''}</span><span>${esc(step)}</span></button>`;
      }).join('')}
      ${button('editRoutine:' + id, ico('edit',15) + 'Edit routine','link')}
    </details>`;
  }
  function routinesCard(routines) {
    const days = matchingDays(getState(), nowDay());
    const matches = routine => days.has(routine.when || 'daily');
    const visible = routines.filter(matches), other = routines.filter(r => !matches(r));
    return `<section class="card">
      <div class="cardtop wrap"><h2>Routines</h2>${button('editRoutine',ico('plus',16)+'Add routine','link')}</div>
      <p class="subtle">${visible.length ? 'Ticks reset at midnight.' : 'No routines for today.'} Edit a routine to match your rota.</p>
      ${visible.map(checklist).join('')}
      ${other.length ? `<details class="focus-fold" id="other-routines"><summary>Other days · ${other.length}</summary>
        ${other.map(checklist).join('')}</details>` : ''}
    </section>`;
  }

  function openTasks({picked,due,inbox}, level='') {
    const tasks = [...picked.filter(task => !task.done), ...due, ...inbox];
    return level ? tasks.filter(t => t.energy === level) : tasks;
  }
  function chooseEnergy() {
    const view = board();
    const choices = energyLevels.map(([key,label]) => {
      const count = openTasks(view,key).length;
      return count ? button('one:'+key, label+' energy '+ico('right',16), 'btn quiet') : '';
    }).join('');
    show(`${dialogHead('How much energy do you have?')}
      <p class="hint">Pick a level to see one matching task. Tasks planned for later days can wait.</p>
      <div class="focus-levels">${choices}${button('one','Any energy','btn outline')}</div>`);
  }
  function oneThing(view, value) {
    const open = openTasks(view,energy);
    const task = [...view.picked,...view.due,...view.inbox,...view.completed].find(row => row.id === soloId) ?? open[0];
    soloId = task?.id;
    const clock = focusClock(view.timer);
    return `<section class="focus-solo">
      ${button('back',ico('left',16) + 'Back to Focus','link solo-back')}
      <div class="solo-task">
        <div class="eyebrow">${task?.done ? 'You did it' : energy ? energy+' energy' : 'Just one thing'}</div>
        ${task ? `<h1 tabindex="-1">${esc(task.title)}</h1>
          <div class="actions">
            ${button('done:' + task.id, task.done ? 'Undo' : ico('check',17) + 'Done', task.done ? 'btn outline' : 'btn primary')}
            ${open.some(row => row !== task) ? button('another', task.done ? 'Next task' : 'Something else', task.done ? 'btn primary' : 'btn plain') : ''}
          </div>` : `<h1 tabindex="-1">What’s one thing you could start?</h1>${captureForm(value,true)}`}
        ${task ? `<details class="solo-timer" id="solo-timer" ${soloTimer?'open':''}>
          <summary>${ico('clock',16)} Timer</summary>
          <div data-timer="${clock.status}">${timerContent(clock)}</div>
        </details>` : ''}
      </div>
    </section>`;
  }
  function page() {
    const view = board();
    if (solo) {
      soloTimer = root.querySelector('.solo-timer')?.open ?? false;
      return oneThing(view, root.querySelector('.focus-solo input')?.value ?? '');
    }
    draft = root.querySelector('.focus-page #brain-dump input')?.value ?? draft;
    const {picked} = view;
    const choices = [['tasks','Tasks'],['timer','Timer'],['routines','Routines']];
    const tabs = `<div class="tabs focus-tabs" role="group" aria-label="Focus views">${choices.map(([key,label])=>
      `<button type="button" class="tab${key===tab?' selected':''}" aria-pressed="${key===tab}" data-act="focus:tab:${key}">${label}</button>`).join('')}</div>`;
    const tasks = () => `${captureForm(draft)}
      <div class="columns">
        <section class="card focus-three">
          <div class="cardtop wrap"><h2>Today’s three</h2>${quiet()}</div>
          ${picked.length ? '' : '<p class="subtle">Choose up to three tasks from your brain dump.</p>'}
          ${picked.map(task => taskRow(task,true)).join('')}
          ${view.due.length ? `<div id="focus-due"><h3>Planned for today or earlier</h3>${list(view.due,'more-due',picked.length===3)}</div>` : ''}
          ${openTasks(view).some(t=>t.energy) ? button('energy','Suggest a task by energy '+ico('right',15),'link focus-energy') : ''}
        </section>
        ${tasksCard(view)}
      </div>`;
    return `<div class="focus-page">${tabs}${tab==='tasks'?tasks():tab==='timer'?timer(view.timer):routinesCard(view.routines)}</div>`;
  }

  function taskFields(task, date, slot, pinned) {
    const when = task?.date || date || '';
    return `${slot ? `<label class="checkline"><input type="checkbox" name="selected" ${pinned ? 'checked' : ''}>One of today’s three</label>` : ''}
      ${field('Energy', select('energy',[['','Any energy'],...energyLevels],task?.energy || ''),'focus-lines')}
      <details class="focus-fold focus-plan" ${when?'open':''}>
        <summary>Plan a time</summary>
        <div class="fields">
          ${field('Date',input('date',when,'min="2000-01-01" max="2099-12-31"','date'),'wide')}
          ${field('Time (optional)',input('time',task?.time,'','time'))}
          ${field('Minutes',input('minutes',task?.minutes ?? 30,'inputmode="numeric" min="1" max="720" required','number'))}
        </div>
        <div class="focus-quick">
          ${button('off','Next day off') + button('gap','Find time this week')}
          ${button('clearPlan','Clear date','link')}
        </div>
        <p class="hint" role="status"></p>
      </details>`;
  }
  function updatePlan(message='') {
    const form = pop.querySelector('[data-focus="task"]');
    const {date,time,minutes,selected} = form.elements;
    if (selected) {
      selected.disabled = date.value > nowDay();
      if (selected.disabled) selected.checked = false;
    }
    const hint = form.querySelector('.focus-plan .hint');
    hint.textContent = message || (date.value ? '' : 'Use a date to put this task on your calendar.');
    form.querySelector('[data-act="focus:clearPlan"]').hidden = !(date.value || time.value);
    const error = form.querySelector('.error');
    if (error) error.textContent = '';
    if (!date.value || !time.value || !minutes.validity.valid) return;
    const state = getState();
    try {
      const startMs = wallTime(date.value,time.value,state.settings.zone);
      const endMs = startMs + Number(minutes.value)*60000;
      const [conflict] = clashes(state,{id:form.dataset.id, date:date.value, startMs, endMs,
        task:true, leaveMs:startMs, backMs:endMs});
      if (conflict) hint.textContent = conflict.reason+' '+conflict.title+'. You can still save.';
    } catch (e) { hint.textContent = e.message; }
  }
  function chooseTime(key) {
    const form = pop.querySelector('[data-focus="task"]');
    const {date,time,minutes} = form.elements;
    if (key === 'clearPlan') {
      date.value = time.value = '';
      minutes.value = '30';
      return updatePlan();
    }
    const state = getState();
    if (key === 'off') {
      const today = nowDay();
      const next = state.settings.offDates?.filter(d => d > today).sort()[0];
      if (!next) return updatePlan('Mark a future day Off in your rota first.');
      date.value = next;
      time.value = '';
      return updatePlan(dayName(next)+' · Flexible time');
    }
    if (!minutes.reportValidity()) return;
    const found = findTaskTime(state,Number(minutes.value),form.dataset.id,freeSlots);
    if (!found) return updatePlan('No suitable gap through Sunday. Check your rota or try fewer minutes.');
    date.value = found.date;
    time.value = found.time;
    updatePlan(dayName(found.date)+' at '+found.time+' · Save to reserve this time.');
  }
  function editor(kind, id, chooseToday=false, date) {
    const routine = kind === 'routine';
    const record = id ? (routine ? data().routines : data().tasks).find(row => row.id === id) : null;
    if (id && !record) return toast('This item no longer exists.');
    const title = routine ? (id ? 'Edit routine' : 'Add routine') : (id ? 'Edit task' : date ? 'Plan a task' : 'Brain dump');
    const pinned = chooseToday || record?.pinned === nowDay();
    const slot = pinned || (!record?.done && board().picked.length < 3);
    show(`<form data-focus="${kind}" data-id="${esc(id)}">
      ${dialogHead(title)}
      ${field(routine ? 'Routine name' : 'What’s on your mind?', input('title', record?.title, 'required autofocus maxlength="' + (routine ? 64 : 180) + '"'))}
      ${routine ? field('Show on',select('when',routineDays,record?.when || 'daily'),'focus-lines') +
        field('Steps, one per line', `<textarea name="steps" required rows="6" maxlength="3900" placeholder="Pick up keys&#10;Pack water">${esc(record?.steps.join('\n'))}</textarea>`, 'focus-lines') :
        taskFields(record,date,slot,pinned)}
      ${formError}<div class="dialogfoot">
        ${id ? button((routine ? 'askRoutine:' : 'askTask:') + id, ico('trash',17), 'icon danger', routine ? 'Remove routine' : 'Delete task') : ''}
        <span></span>${click('close','Cancel','btn plain')}${saveBtn(id ? 'Save changes' : routine ? 'Add routine' : 'Add task')}
      </div></form>`);
    if (!routine) {
      pop.querySelector('.focus-plan').oninput = () => updatePlan();
      updatePlan();
    }
  }
  function confirmRemoval(key,id) {
    const routine = key === 'askRoutine';
    const record = (routine ? data().routines : data().tasks).find(row => row.id === id);
    show(`${dialogHead(routine ? 'Remove routine?' : 'Delete task?')}
      <p class="removal-text">${esc(record.title)} will be removed permanently.</p>
      ${formError}<div class="dialogfoot"><span></span>${click('close','Cancel','btn plain')}
      ${button((routine ? 'deleteRoutine:' : 'deleteTask:') + id, routine ? 'Remove' : 'Delete','btn destructive')}</div>`);
  }
  async function submit(form, values) {
    const kind = form.dataset.focus;
    if (kind === 'capture') {
      const field = form.elements.title;
      field.value = '';
      await change({type:'focus',action:'task',data:{title:values.title}}, 'Added to brain dump');
      // The shell is replaced on success. Keep the draft on validation or network errors.
      if (form.isConnected) field.value = values.title;
      root.querySelector('#brain-dump input')?.focus({preventScroll:true});
      return;
    }
    const id = form.dataset.id || undefined;
    const patch = {title:values.title};
    if (kind === 'routine') {
      patch.when = values.when;
      patch.steps = values.steps.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    } else {
      if (form.elements.selected) patch.selected = !!values.selected;
      Object.assign(patch,{energy:values.energy,date:values.date,time:values.time,minutes:Number(values.minutes)});
    }
    await change({type:'focus',action:kind,id,data:patch}, kind === 'routine' ? 'Routine saved' : id ? 'Task saved' : 'Task added');
  }
  async function action(key,id,extra) {
    if (key === 'tab') {
      tab = id;
      shell();
      root.querySelector('.focus-tabs .selected')?.focus({preventScroll:true});
      return;
    }
    if (key === 'task' || key === 'add' || key === 'addToday') return editor('task',id,key==='addToday');
    if (key === 'plan') return editor('task',undefined,false,id);
    if (['gap','off','clearPlan'].includes(key)) return chooseTime(key);
    if (key === 'energy') return chooseEnergy();
    if (key === 'editRoutine') return editor('routine',id);
    if (key === 'askRoutine' || key === 'askTask') return confirmRemoval(key,id);
    if (['one','back','routine','clock','due'].includes(key)) {
      if (pop.open) pop.close();
      if (!solo) draft = root.querySelector('.focus-page #brain-dump input')?.value ?? draft;
      solo = key === 'one';
      energy = solo && energyLevels.some(([value]) => value === id) ? id : '';
      soloId = null;
      tab = key === 'routine' ? 'routines' : key === 'clock' ? 'timer' : 'tasks';
      jumping = true;
      try { go('focus'); } finally { jumping = false; }
      const target = document.getElementById(key === 'routine' ? 'checklist-' + id : key === 'due' ? 'focus-due' : 'focus-timer');
      if (key === 'routine' && target) {
        const group = target.parentElement.closest('details');
        if (group) group.open = true;
        target.open = true;
      }
      if (['routine','clock','due'].includes(key)) target?.scrollIntoView({block:'center'});
      if (solo) root.querySelector('.focus-solo h1')?.focus();
      return;
    }
    if (key === 'another') {
      const tasks = openTasks(board(),energy);
      soloId = tasks[(tasks.findIndex(task => task.id === soloId) + 1) % tasks.length]?.id;
      shell();
      return;
    }
    const task = data().tasks.find(row => row.id === id);
    const messages = {
      done: task?.done ? 'Task reopened' : 'Done',
      pick: task?.pinned === nowDay() ? 'Removed from today' : 'Added to today',
      later: 'We’ll ask again in a week',
      tomorrow: 'Moved to tomorrow · Flexible time',
      deleteTask:'Task deleted', deleteRoutine:'Routine removed',
      start:'Timer started', pause:'Paused', resume:'Resumed', reset:'Timer reset', step:'',
    };
    await change({type:'focus',action:key,id,data:key === 'step' ? {step:Number(extra)} : undefined},messages[key]);
    if (key === 'step') {
      const checklist = document.getElementById('checklist-' + id);
      checklist?.querySelectorAll('.focus-step')[Number(extra)]?.focus({preventScroll:true});
    }
  }
  function planSlot(date,time,minutes){
    editor('task',undefined,false,date);
    const form=pop.querySelector('[data-focus="task"]');
    form.elements.time.value=time;
    form.elements.minutes.value=minutes;
    updatePlan();
  }
  return {today,page,action,submit,tick,reset,planSlot};
}
