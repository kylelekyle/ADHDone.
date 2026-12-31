import { focusBoard, focusClock, focusData } from './focus.mjs';

export function createFocus(ctx) {
  const {getState, nowDay, click, ico, esc, field, input, formError, saveBtn, dialogHead,
    pop, root, change, toast, shell, go, show} = ctx;
  const board = () => focusBoard(getState().settings, nowDay());
  const data = () => focusData(getState().settings);
  const button = (key, label, cls='btn quiet', title) => click('focus:' + key, label, cls, title);
  const capture = () => button('add', ico('plus',16) + 'Brain dump', 'link');
  const quiet = () => button('one', 'I’m overwhelmed', 'btn quiet');
  let solo = false, soloId, lastRunning;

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
    return button('task:' + task.id, '<strong>' + esc(task.title) + '</strong>', 'rowtext', 'Edit ' + task.title);
  }
  function today() {
    const {picked, revisit, timer} = board();
    return `<section class="card focus-today">
      <div class="focus-top">
        ${click('nav:focus',ico('list',18) + 'Today’s three ' + ico('arrow',16),'link focus-jump','Open Focus')}
        <div class="actions"><span data-clock-link>${timerLink(focusClock(timer))}</span>${capture()}${quiet()}</div>
      </div>
      ${picked.length ? `<div class="focus-picks">${picked.map(task => `<div class="row${task.done?' complete':''}">
        ${checkTask(task)}${taskTitle(task)}</div>`).join('')}</div>` :
        revisit ? `<div class="focus-revisit"><span>Worth another look?</span>${taskTitle(revisit)}
          ${button('pick:' + revisit.id,'Today','btn mini')}${button('later:' + revisit.id,'Ask in a week','link')}</div>` : ''}
    </section>`;
  }
  function taskRow(task, picked=false, full=false) {
    const action = picked ? button('pick:' + task.id, ico('close',16), 'icon link', 'Remove from today · ' + task.title) :
      task.done || full ? '' : button('pick:' + task.id, ico('plus',14) + 'Today', 'btn mini', 'Choose for today · ' + task.title);
    return `<div class="row${task.done?' complete':''}">${checkTask(task)}${taskTitle(task)}${action}</div>`;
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
  function tasksCard({inbox, completed, picked, revisit}, draft) {
    const full = picked.length === 3;
    const others = inbox.filter(task => task !== revisit);
    return `<section class="card focus-tasks">
      <div class="cardtop"><h2>Brain dump</h2></div>
      ${captureForm(draft)}
      ${revisit ? `<div class="focus-revisit">
        <div class="focus-top"><strong>Worth another look?</strong>${button('later:' + revisit.id,'Ask in a week','link')}</div>
        ${taskRow(revisit,false,full)}</div>` : ''}
      ${list(others,'more-tasks',full)}
      ${completed.length ? `<details class="focus-fold" id="finished-tasks"><summary>Completed · ${completed.length}</summary>
        ${list(completed,'more-finished',true)}</details>` : ''}
    </section>`;
  }
  function checklist({id,title,steps,ticks}) {
    return `<details class="focus-fold" id="checklist-${esc(id)}">
      <summary><span>${esc(title)}</span><small>${ticks.length === steps.length ? ico('check',15) : ''} ${ticks.length} / ${steps.length}</small></summary>
      ${steps.map((step,i) => {
        const checked = ticks.includes(i);
        return `<button type="button" class="focus-step${checked ? ' complete' : ''}" data-act="focus:step:${esc(id)}:${i}"
          role="checkbox" aria-checked="${checked}"><span class="tick">${checked ? ico('check',15) : ''}</span><span>${esc(step)}</span></button>`;
      }).join('')}
      ${button('editRoutine:' + id, ico('edit',15) + 'Edit routine','link')}
    </details>`;
  }
  function routinesCard(routines) {
    return `<section class="card">
      <div class="cardtop wrap"><h2>Routines</h2>${button('editRoutine',ico('plus',16)+'Add routine','link')}</div>
      <p class="subtle">Ticks reset at midnight.</p>
      ${routines.map(checklist).join('')}
    </section>`;
  }

  function openTasks({picked,inbox}) {
    return [...picked.filter(task => !task.done), ...inbox];
  }
  function oneThing(view,draft) {
    const open = openTasks(view);
    const task = [...view.picked,...view.inbox,...view.completed].find(row => row.id === soloId) ?? open[0];
    soloId = task?.id;
    return `<section class="focus-solo stack">
      <div class="card">
        <div class="eyebrow">${task?.done ? 'You did it' : 'Just one thing'}</div>
        ${task ? `<h1 tabindex="-1">${esc(task.title)}</h1>
          <div class="actions">
            ${button('done:' + task.id, task.done ? 'Undo' : ico('check',17) + 'Done', task.done ? 'btn outline' : 'btn primary')}
            ${open.some(row => row !== task) ? button('another', task.done ? 'Next task' : 'Something else', task.done ? 'btn primary' : 'btn quiet') : ''}
          </div>` : `<h1 tabindex="-1">What’s one thing you could start?</h1>${captureForm(draft,true)}`}
      </div>
      ${view.timer ? timer(view.timer) : '<div>' + button('start', ico('clock',17) + 'Start 25 min focus','btn quiet') + '</div>'}
      <div>${button('back',ico('left',16) + 'Back to Focus','link')}</div>
    </section>`;
  }
  function page() {
    const view = board();
    const draft = root.querySelector('#brain-dump input')?.value ?? '';
    if (solo) return oneThing(view, draft);
    const {picked} = view;
    return `<div class="columns focus-page">
      <div class="stack">
        <section class="card focus-three">
          <div class="cardtop wrap"><h2>Today’s three</h2>${quiet()}</div>
          ${picked.length < 3 ? '<p class="subtle">Choose up to three tasks from your brain dump.</p>' :
            '<p class="subtle">Remove a task from today to make room for another.</p>'}
          ${picked.map(task => taskRow(task,true)).join('')}
        </section>
        ${tasksCard(view,draft)}
      </div>
      <div class="stack">${timer(view.timer)}${routinesCard(view.routines)}</div>
    </div>`;
  }

  function editor(kind, id) {
    const routine = kind === 'routine';
    const record = id ? (routine ? data().routines : data().tasks).find(row => row.id === id) : null;
    if (id && !record) return toast('This item no longer exists.');
    const title = routine ? (id ? 'Edit routine' : 'Add routine') : (id ? 'Edit task' : 'Brain dump');
    const pinned = record?.pinned === nowDay();
    const slot = pinned || (!record?.done && board().picked.length < 3);
    show(`<form data-focus="${kind}" data-id="${esc(id)}">
      ${dialogHead(title)}
      ${field(routine ? 'Routine name' : 'What’s on your mind?', input('title', record?.title, 'required autofocus maxlength="' + (routine ? 64 : 180) + '"'))}
      ${routine ? field('Steps, one per line', `<textarea name="steps" required rows="6" maxlength="3900" placeholder="Pick up keys&#10;Pack water">${esc(record?.steps.join('\n'))}</textarea>`, 'focus-lines') :
        slot ? `<label class="checkline"><input type="checkbox" name="selected" ${pinned ? 'checked' : ''}>One of today’s three</label>` : ''}
      ${formError}<div class="dialogfoot">
        ${id ? button((routine ? 'askRoutine:' : 'askTask:') + id, ico('trash',17), 'icon danger', routine ? 'Remove routine' : 'Delete task') : ''}
        <span></span>${click('close','Cancel','btn plain')}${saveBtn(id ? 'Save changes' : routine ? 'Add routine' : 'Add task')}
      </div></form>`);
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
    if (kind === 'routine') patch.steps = values.steps.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    else if (form.elements.selected) patch.selected = !!values.selected;
    await change({type:'focus',action:kind,id,data:patch}, kind === 'routine' ? 'Routine saved' : id ? 'Task saved' : 'Task added');
  }
  async function action(key,id,extra) {
    if (key === 'task' || key === 'add') return editor('task',id);
    if (key === 'editRoutine') return editor('routine',id);
    if (key === 'askRoutine' || key === 'askTask') return confirmRemoval(key,id);
    if (key === 'one' || key === 'back' || key === 'routine' || key === 'clock') {
      if (pop.open) pop.close();
      solo = key === 'one';
      soloId = null;
      go('focus');
      const target = document.getElementById(key === 'routine' ? 'checklist-' + id : 'focus-timer');
      if (key === 'routine' && target) target.open = true;
      if (key === 'routine' || key === 'clock') target?.scrollIntoView({block:'center'});
      if (solo) root.querySelector('.focus-solo h1')?.focus();
      return;
    }
    if (key === 'another') {
      const tasks = openTasks(board());
      soloId = tasks[(tasks.findIndex(task => task.id === soloId) + 1) % tasks.length]?.id;
      shell();
      return;
    }
    const task = data().tasks.find(row => row.id === id);
    const messages = {
      done: task?.done ? 'Task reopened' : 'Done',
      pick: task?.pinned === nowDay() ? 'Removed from today' : 'Added to today',
      later: 'We’ll ask again in a week',
      deleteTask:'Task deleted', deleteRoutine:'Routine removed',
      start:'Timer started', pause:'Paused', resume:'Resumed', reset:'Timer reset', step:'',
    };
    await change({type:'focus',action:key,id,data:key === 'step' ? {step:Number(extra)} : undefined},messages[key]);
    if (key === 'step') {
      const checklist = document.getElementById('checklist-' + id);
      checklist?.querySelectorAll('.focus-step')[Number(extra)]?.focus({preventScroll:true});
    }
  }
  return {today,page,action,submit,tick};
}
