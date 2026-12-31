import { addDays, dateInZone, timeInZone, calculateShift } from './pay.mjs';
import { billsBetween, nextBillDate } from './bills.mjs';
import { focusData } from './focus.mjs';
import { financeData } from './budget.mjs';
import { onDate } from './planner.mjs';
import { scheduledTasks } from './focus.mjs';
import { snoozeUntil } from './repeats.mjs';

export function reviewWeek(state,first,now=Date.now()) {
  const {zone}=state.settings;
  const last=addDays(first,6);
  const bills=billsBetween(state,first,last,now).filter(b=>b.status!=='skipped');
  const shifts=state.shifts.filter(s=>s.date>=first&&s.date<=last);
  const reminders=state.reminders.filter(r=>!r.done).map(r=>({...r,date:dateInZone(r.dueMs,zone),time:timeInZone(r.dueMs,zone)}))
    .filter(r=>r.date>=first&&r.date<=last);
  return {first,last,shifts,bills,reminders,
    minutes:shifts.reduce((n,s)=>n+(s.kind && s.kind!=='work'?0:calculateShift(s,state.settings).paidMinutes),0),
    due:bills.filter(b=>b.status==='due').reduce((n,b)=>n+b.amount,0)};
}

export function createTools(ctx) {
  const {getState,pretty,dayName,nowDay,money,clock,hours,click,ico,esc,formError,dialogHead,show,pop,api,preview,toast,restore}=ctx;
  const row=(action,title,detail)=>click(action,`<span class="rowtext"><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${ico('right',16)}`,'row');
  function search(){
    show(`${dialogHead('Search')}<label class="field"><span>Search your planner</span>
      <input type="search" id="findall" autocomplete="off" maxlength="120" placeholder="Try a name, category or date"></label>
      <div id="matches"></div>`);
    const state=getState(),today=nowDay();
    const data=[];
    function add(group,title,detail,action,keywords=''){
      data.push({title,detail:group+(detail?' · '+detail:''),action,match:[group,title,detail,keywords].join(' ').toLowerCase()});
    }
    for(const [title,action,detail] of [['Weekly review','tools:review','Next seven days'],['Focus','nav:focus','Brain dump, routines and timer'],
      ['Budget','nav:money','Money, pay, bills, subscriptions and savings'],['Rota','nav:shifts','Shifts and leave'],['Reminders','nav:reminders','Things to remember'],
      ['Shopping lists','life:shop','Groceries'],['Life admin','life:admin','Renewals'],['Calendar','nav:calendar','Dates and appointments'],['Settings','nav:settings','Pay cycle, appearance, phone and backups']]) add('Open',title,detail,action);
    for(const event of state.settings.planner?.events||[])add('Event',event.title,dayName(event.date)+' · '+(event.allDay?'All day':event.start)+' · '+event.location,'cal:edit:'+event.id+':'+event.date,event.date);
    const f=focusData(state.settings);
    for(const t of f.tasks)add('Task',t.title,t.done?'Completed':'Brain dump','focus:task:'+t.id);
    for(const r of f.routines)add('Routine',r.title,r.steps.join(' · '),'focus:routine:'+r.id);
    const subscriptions=new Set(financeData(state).subscriptions.map(s=>s.billId));
    for(const b of state.bills){
      const date=nextBillDate(b,today)||b.date;
      add(subscriptions.has(b.id)?'Subscription bill':'Bill',b.title,dayName(date)+' · '+money(b.amount),'billView:'+b.id+':'+date,date+(b.directDebit?' direct debit':''));
    }
    for(const p of financeData(state).pots)add('Savings pot',p.title,p.archived?'Archived':'Savings','fin:pot:'+p.id);
    for(const p of financeData(state).payslips)add('Payslip',pretty(p.date,{day:'numeric',month:'long',year:'numeric'}),money(p.netCents),'fin:slip:'+p.id,p.date);
    for(const e of state.expenses)add('Expense',e.title,dayName(e.date)+' · '+money(e.amount)+' · '+e.category,'edit:expenses:'+e.id,e.date);
    for(const r of state.reminders.slice().sort((a,b)=>a.done-b.done || a.dueMs-b.dueMs)){
      const date=dateInZone(r.dueMs,state.settings.zone);
      add('Reminder',r.title,(r.done?'Done · ':'')+dayName(date)+' · '+clock(r.dueMs),'edit:reminders:'+r.id,[date,r.note,r.category].join(' '));
    }
    for(const date of state.settings.offDates||[])add('Rota','Day off',dayName(date),'day:'+date,date);
    for(const s of state.shifts.slice().sort((a,b)=>b.date.localeCompare(a.date)))
      add('Shift',s.title,dayName(s.date)+(s.start?' · '+s.start+'–'+s.end:''),'edit:shifts:'+s.id,s.date+' '+s.kind);
    const input=pop.querySelector('#findall');
    let limit=30;
    function results(){
      const words=input.value.trim().toLowerCase().split(/\s+/);
      const found=words[0]?data.filter(item=>words.every(q=>item.match.includes(q))):data.slice(0,7);
      const matches=pop.querySelector('#matches');
      matches.innerHTML=found.slice(0,limit).map(i=>row(i.action,i.title,i.detail)).join('')||
        '<p class="hint">Nothing matched. Try a shorter name or a date like 2027-01-30.</p>';
      if(found.length>limit){
        matches.insertAdjacentHTML('beforeend','<button type="button" class="btn quiet">Show more results</button>');
        matches.lastElementChild.onclick=()=>{limit+=30;results();};
      }
    }
    input.oninput=()=>{limit=30;results();};
    results();
    input.focus();
  }
  function review(first=nowDay()){
    const report=reviewWeek(getState(),first);
    const {last,shifts,reminders,bills}=report;
    const items=Array.from({length:7},(_,i)=>{
      const date=addDays(first,i);
      const state=getState();
      const lines=[
        ...state.shifts.filter(s=>s.date===addDays(date,-1)&&s.end<s.start&&s.end!=='00:00').map(s=>['00:00','edit:shifts:'+s.id,s.title,'Until '+s.end+' · From yesterday']),
        ...onDate(state.settings,date).map(e=>[e.start,'cal:open:'+e.id+':'+date,e.title,e.allDay?'All day':e.start+'–'+e.end]),
        ...scheduledTasks(state,date).map(t=>[t.time||'','focus:task:'+t.id,t.title,t.time||'Task']),
        ...shifts.filter(s=>s.date===date).map(s=>[s.start||'','edit:shifts:'+s.id,s.title,s.start?s.start+'–'+s.end:'Leave']),
        ...reminders.filter(r=>r.date===date).map(r=>[r.time,'edit:reminders:'+r.id,r.title,r.time+' · Reminder']),
        ...bills.filter(b=>b.date===date).map(b=>['24:00','billView:'+b.billId+':'+b.date,b.title,money(b.amount)+' · '+(b.status==='paid'?'Paid':b.directDebit?'Direct Debit':'Due')])
      ].sort(([a],[b])=>a.localeCompare(b));
      if(state.settings.offDates?.includes(date))lines.unshift(['','day:'+date,'Day off','']);
      if(!lines.length)lines.push(['','day:'+date,'Rota unconfirmed','Open day']);
      return `<section class="review-day"><h3>${pretty(date,{weekday:'long',day:'numeric',month:'short'})}</h3>
        ${lines.map(([,action,title,detail])=>row(action,title,detail)).join('')}</section>`;
    });
    show(`${dialogHead('Weekly review')}
      <div class="cardtop">${click('tools:review:'+addDays(first,-7),ico('left'),'icon','Previous seven days')}
        <strong>${pretty(first)} – ${pretty(last)}</strong>${click('tools:review:'+addDays(first,7),ico('right'),'icon','Next seven days')}</div>
      <div class="review-totals"><div>${hours(report.minutes)}<small>Paid work</small></div>
        <div>${money(report.due)}<small>Bills due</small></div><div>${reminders.length}<small>Reminders</small></div></div>
      ${items.join('')||'<p class="hint">You have a clear week.</p>'}`);
  }
  function snooze(id){
    const state=getState(), item=state.reminders.find(r=>r.id===id);
    const choices=[['ten','10 minutes'],['hour','An hour'],['tonight','This evening'],['tomorrow','Tomorrow morning'],['off','Next day off']];
    let noOff=false;
    const options=choices.map(([key,title])=>{
      try {
        const date=snoozeUntil(state,item,key,Date.now());
        return row('snooze:'+id+':'+key,title,dayName(dateInZone(date,state.settings.zone))+' · '+clock(date));
      } catch {if(key==='off')noOff=true;return '';}
    });
    show(`${dialogHead('Remind me later')}<p class="hint">${esc(item.title)}</p>${options.join('')}
      ${noOff?'<p class="hint">Mark a future day Off on the rota to snooze until then.</p>':''}
      ${item.shiftId?'<p class="hint">Snoozing unlinks this reminder from its shift.</p>':''}${formError}`);
  }
  const backupDate=b=>pretty(dateInZone(b.created,getState().settings.zone),{day:'numeric',month:'short',year:'numeric'})+' · '+clock(b.created);
  async function backupList(){
    const data=await api('backups');
    if(!data)return;
    show(`${dialogHead('Planner backups')}
      <p class="hint">Stored on your NAS. Keep a private copy elsewhere in case the drive fails. Downloads include all your planner data.</p>
      ${data.warning?'<p class="late">Automatic backup failed. Check free space and permissions.</p>':''}
      ${click('tools:backup','Back up now','btn primary')}${formError}
      <div class="backup-rows">${data.items.map(b=>`<div class="row"><span class="rowtext"><strong>${backupDate(b)}</strong>
        <small>${({undo:'Before restore',saved:'Manual',daily:'Automatic'})[b.kind]}</small></span>
        <a class="icon" download href="/api/backups/${esc(b.name)}" aria-label="Download ${backupDate(b)}">${ico('download')}</a>
        ${click('tools:confirm:'+b.name,'Restore','link')}</div>`).join('')}</div>`);
  }
  async function action(key,id) {
    if(key==='review')return review(id);
    if(key==='search')return search();
    if(key==='snooze')return snooze(id);
    if(preview)return toast('Available on your NAS.');
    if(key==='test'){
      const feedback=document.getElementById('test-status');
      feedback.textContent='Sending test…';
      try {
        if(await api('test-alert',{}))feedback.textContent='ntfy accepted the test. Check your iPhone for “A reminder is due.”';
      }catch(err){feedback.textContent=err.message;}
    }
    if(key==='backups')return backupList();
    if(key==='backup'){
      if(await api('backup',{}))await backupList();
    }
    if(key==='confirm'){
      const data=await api('backups');
      const b=data?.items.find(b=>b.name===id);
      if(!b)return;
      show(`${dialogHead('Restore this backup?')}<p>Replace your current planner with the copy from <strong>${backupDate(b)}</strong>?</p>
       <p class="hint">Your current planner will be saved as a separate backup first. Recent changes on all devices will be replaced.</p>
       ${formError}<div class="dialogfoot">${click('tools:backups','Cancel','btn plain')}${click('tools:restore:'+id,'Restore planner','btn destructive')}</div>`);
    }
    if(key==='restore')return restore(id);
  }
  return {action,search};
}
