import { createFocus } from './focus-ui.mjs';
import { createFinance } from './finance-ui.mjs';
import { createTools } from './tools.mjs';
import { expenseCategories, fundedBudget, fundingPeriod } from './budget.mjs';
import { addDays, dateInZone, timeInZone, wallTime, calculateShift, suggestedBreak } from './pay.mjs';
import { billFrequencies, billsBetween, firstUnpaidBill, nextBillDate } from './bills.mjs';
import { holidayRates, holidayPay } from './holiday.mjs';
import { automaticAlert, previousWeekDraft, rotaProgress } from './rota.mjs';
import { taxCodes, niCategories, periodOffset, payPeriodForMonth } from './tax.mjs';
import { defaults, fundsNextMonth, payBudget, spendingBetween, listPresets, groups, cycles, freshState, changeState, finances, reminderClock, monthPay, dailySSP, workDay, periodFor } from './model.mjs';

const savedTheme=()=>{try{return localStorage.getItem('adhdone-theme')}catch{return null}};
const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
function setTheme(mode,save=false) {
  const theme=mode==='auto'?(systemTheme.matches?'dark':'light'):mode;
  document.documentElement.classList.add('changing-theme');
  document.documentElement.dataset.theme=theme;
  requestAnimationFrame(()=>requestAnimationFrame(()=>document.documentElement.classList.remove('changing-theme')));
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#101718':'#f6f9f7';
  if(save)try{localStorage.setItem('adhdone-theme',mode)}catch{}
}
setTheme(['light','auto'].includes(savedTheme())?savedTheme():'dark');
systemTheme.addEventListener('change',()=>{if(savedTheme()==='auto')setTheme('auto')});
const preview = Boolean(globalThis.daymarkPreview);
let state, page='today', calendarDay, billMonth, offset=0, filter='open', busy=false, noticeTimer, lastRenderMinute;
const root=document.getElementById('root'), pop=document.getElementById('pop'), notice=document.getElementById('notice');
let shownWeek, recentDone, selectedPreset='night', rotaChanges={}, undoSteps=[];
const checkedToday=new Set();
const dirtyRota=()=>Object.keys(rotaChanges).length>0;
const due=document.getElementById('due'), dismissed=new Set();
function checkDue() {
  if(!state||document.hidden||pop.open){due.hidden=true;return}
  const now=Date.now();
  const item=openItems().find(r=>r.dueMs<=now && now-r.dueMs<3600000 && !dismissed.has(r.id+'-'+r.dueMs));
  if(!item || (page==='today'&&root.querySelector('.hero')?.dataset.reminder===item.id)){due.hidden=true;due.replaceChildren();return}
  const key=item.id+'-'+item.dueMs;
  if(!due.hidden&&due.dataset.key===key&&due.dataset.title===item.title)return;
  due.dataset.key=key;
  due.dataset.title=item.title;
  due.hidden=false;
  due.innerHTML=`<div class="cardtop"><div class="eyebrow">${ico('bell',17)}Due at ${clock(item.dueMs)}</div>${click('hideAlert',ico('close',18),'icon','Dismiss alert')}</div>
    <strong>${esc(item.title)}</strong><div class="actions">${click('toggle:'+item.id,ico('check',16)+'Done','btn primary')}${click('tools:snooze:'+item.id,'Snooze','btn outline')}</div>`;
}
const icons={
 search:'M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0ZM17 17l5 5',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4.2 4.2l1.4 1.4m12.8 12.8 1.4 1.4m0-15.6-1.4 1.4M5.6 18.4l-1.4 1.4',
 home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
 calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1',
 clock:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM12 6v6l4 2',
 bell:'M5 10a7 7 0 0 1 14 0q0 5 2 6v1H3v-1q2-1 2-6ZM10 20q2 3 4 0',
 wallet:'M20 9V6q0-2-2-2H5a2 2 0 0 0 0 4h14q2 0 2 2v8q0 2-2 2H5q-2 0-2-2V6m18 6h-5a2 2 0 0 0 0 4h5',
 settings:'m10 2-1 3-2 1-3-.2-2 4L4 12l-2 2.2 2 4 3-.2 2 1 1 3h4l1-3 2-1 3 .2 2-4-2-2.2 2-2.2-2-4-3 .2-2-1-1-3ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
 bag:'M9 7V5q0-2 2-2h2q2 0 2 2v2M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2ZM3 12q9 4 18 0m-9 1v3',
 plus:'M12 5v14M5 12h14',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',down:'m6 9 6 6 6-6',
 arrow:'M4 12h16m-6-6 6 6-6 6',close:'m6 6 12 12M6 18 18 6',check:'m4 12 5 5L20 6',
 logout:'M10 4H5a2 2 0 0 0-2 2v12q0 2 2 2h5m-1-8h12m-6-6 6 6-6 6',
 trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
 lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm1 0V7a5 5 0 0 1 10 0v3m-5 4v3',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2Zm4 16h2',
 repeat:'M4 11V9q0-3 3-3h12m-4-4 4 4-4 4m5 3v2q0 3-3 3H5m4-4-4 4 4 4',
 moon:'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 4v-5m0-3h.01',
 edit:'m4 15 12-12 5 5-12 12-6 1Zm9-9 5 5',
 list:'m3 6 2 2 3-4m3 2h10M3 13l2 2 3-4m3 2h10M3 20h5m3 0h10',
};
const ico=(name,size=20)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={today:'Today',calendar:'Calendar',shifts:'Rota',money:'Money',reminders:'Reminders',settings:'Settings',focus:'Focus'};
const kinds={shifts:'shift',reminders:'reminder',expenses:'expense'};
const navIcons={today:'home',calendar:'calendar',shifts:'bag',money:'wallet',reminders:'bell',settings:'settings'};
const nowDay=()=>dateInZone(Date.now(),state.settings.zone);
const clock=ms=>timeInZone(ms,state.settings.zone);
const money=amount=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(amount/100);
const hours=min=>[min>=60?Math.floor(min/60)+'h':'',min%60 || !min?min%60+'m':''].filter(Boolean).join(' ');
const pretty=(day,fmt={day:'numeric',month:'short'})=>new Date(day+'T12:00:00Z').toLocaleDateString('en-GB',{...fmt,timeZone:'UTC'});
const dayName=day=>day===nowDay()?'Today':day===addDays(nowDay(),1)?'Tomorrow':pretty(day,{weekday:'short',day:'numeric',month:'short',...(day.slice(0,4)!==nowDay().slice(0,4)?{year:'numeric'}:{})});
const days=(start,count)=>Array.from({length:count},(_,i)=>addDays(start,i));
const monday=date=>addDays(date,-((new Date(date).getUTCDay()+6)%7));
const dated=r=>reminderClock(r,state.settings);
const byTime=(a,b)=>a.dueMs-b.dueMs;
const byDate=(a,b)=>a.date.localeCompare(b.date)||(a.start||'').localeCompare(b.start||'');
const openItems=()=>state.reminders.filter(r=>!r.done).sort(byTime);
const click=(action,body,classes='btn',title='')=>`<button type="button" data-act="${esc(action)}" class="${classes}" ${title?'aria-label="'+esc(title)+'" title="'+esc(title)+'"':''}>${body}</button>`;
const addBtn=(kind,text,date)=>click('new:'+kind+(date?':'+date:''),ico('plus',18)+text,'btn primary');
const jump=(to,text='View all')=>click('nav:'+to,text+ico('arrow',16),'link');
const mark=()=>`<div class="brand"><img src="./mark.svg" width="35" height="32" alt="">ADHDone.</div>`;
const opts=(pairs,value)=>pairs.map(([v,name])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(name)}</option>`).join('');
function navButton(key){
  const utility=['reminders','settings','calendar'].includes(key);
  const badge=key==='reminders'&&openItems().some(r=>r.dueMs<=Date.now());
  return `<button type="button" class="navitem${utility?' utility':''}${badge?' pending':''}" data-act="nav:${key}"
    ${page===key?'aria-current="page"':''} ${utility?'aria-label="'+labels[key]+'" title="'+labels[key]+'"':''}>${utility?ico(navIcons[key],19):labels[key]}</button>`;
}
function addMenu(){
  return `<div class="addwrap">
    <button type="button" class="btn quiet addnew" data-act="menu" aria-expanded="false" aria-controls="newactions" aria-label="Add new">${ico('plus',18)}<span>Add new</span></button>
    <div class="menu" id="newactions" hidden>${click('focus:add',ico('edit')+'Brain dump','menuitem')}${click('new:reminders',ico('bell')+'Add a reminder','menuitem')}
    ${click('new:shifts',ico('bag')+'Add a shift','menuitem')}${click('week:'+nowDay(),ico('calendar')+'Add a week','menuitem')}
    ${click('new:expenses',ico('wallet')+'Add an expense','menuitem')}${click('billAdd',ico('repeat')+'Add a bill','menuitem')}</div></div>`;
}
function showMenu(visible){
  const menu=root.querySelector('.menu');
  if(!menu)return;
  menu.hidden=!visible;
  root.querySelector('.addnew').setAttribute('aria-expanded',String(visible));
}
function toast(text) {
  clearTimeout(noticeTimer);
  notice.textContent=text;
  noticeTimer=setTimeout(()=>notice.textContent='',3500);
}
function shell(){
  if(!state)return;
  const s=state.settings, today=nowDay(), time=clock(Date.now());
  const openPanels=[...root.querySelectorAll('details[open][id]')].map(d=>d.id);
  lastRenderMinute=Math.floor(Date.now()/60000);
  document.title=labels[page]+(preview?' preview':'')+' · ADHDone.';
  const hour=Number(time.slice(0,2));
  const greeting='Good '+(hour<12?'morning':hour<18?'afternoon':'evening')+(s.name?', '+esc(s.name):'');
  const titles={today:greeting,shifts:'Weekly rota',money:'Money'};
  const heads={today:pretty(today,{weekday:'long',day:'numeric',month:'long'})+' · '+time,
    calendar:'Shifts, bills and reminders',focus:'Tasks, routines and timer',money:'Budget and estimated pay'+(preview?' · Sample figures':''),
    shifts:rotaDateLabel(),reminders:'Things to remember',settings:'Personal details, pay and notifications'};
  const action=page==='money'?click('billJump:'+today,'Bills'+ico('down',16),'btn quiet','Go to recurring bills'):
    page==='shifts'?weekControls():page==='today'?addMenu():page==='calendar'?click('tools:review','Weekly review','btn quiet'):'';
  root.innerHTML=`<div class="top"><div class="topbar">
   ${mark()}<nav aria-label="Planner">${['today','focus','shifts','money'].map(navButton).join('')}</nav>
   <div class="utilities">${click('tools:search',ico('search',19),'navitem utility','Search')}${['calendar','reminders','settings'].map(navButton).join('')}</div>
   </div></div>
   <main class="inner">
   <header><div><h1>${titles[page]||labels[page]}</h1><div class="subtitle">${heads[page]}</div></div>${action}</header>
   ${({today:dashboard,focus:focus.page,shifts:shiftPage,money:moneyPage,calendar:calendarPage,settings:settingsPage,reminders:reminderPage})[page]()}
   ${preview?'<footer>Sample planner · Changes reset when you reload</footer>':''}
   </main>`;
  for(const id of openPanels){const panel=document.getElementById(id);if(panel)panel.open=true;}
  if(page==='settings')sspHint(root.querySelector('#settings'));
  checkDue();
}

// Merge the real schedule into one timeline, including a shift continuing after midnight.
function agenda(){
  const now=Date.now(), today=nowDay(), yesterday=addDays(today,-1);
  const entries=state.reminders.filter(r=>!r.done||r.id===recentDone||checkedToday.has(r.id)).map(r=>({
    r, date:dated(r).date, at:r.dueMs, time:clock(r.dueMs)
  }));
  for(const shift of state.shifts.filter(s=>s.date>=yesterday&&workDay(s))){
    const t=calculateShift(shift,state.settings);
    if(t.endMs>now)entries.push({shift,t,date:shift.date,at:t.startMs,time:shift.start});
  }
  entries.sort((a,b)=>a.at-b.at);
  const open=entries.filter(e=>!e.r?.done);
  const lead=entries.find(e=>e.r?.done&&e.r.id===recentDone)
    ||open.find(e=>e.r&&e.at<=now&&e.at>now-3600000)
    ||open.find(e=>e.at>=now&&e.date===today)
    ||open.find(e=>e.shift&&e.at<now)
    ||open.find(e=>e.at>=now)
    ||open.find(e=>e.r);
  return {lead,rest:entries.filter(e=>e!==lead)};
}
function timeLabel(e){
  const minutes=Math.floor(e.at/60000)-Math.floor(Date.now()/60000);
  const date=e.date===nowDay()?'':dayName(e.date)+' · ';
  if(e.shift&&minutes<=0)return 'On shift · Until '+e.shift.end;
  if(minutes<0)return date+e.time+' · Overdue';
  if(!minutes)return e.time+' · Now';
  const distance=minutes<60?minutes+' min':hours(minutes);
  return date+e.time+(minutes<=1440?' · In '+distance:'');
}
function nextCard(e){
  let tag,title,meta,actions;
  if(!e){
    const setup=!state.settings.configured;
    tag='Today';
    title=setup?'Set up ADHDone.':'Your day is open';
    meta=setup?'Save your tax code, hourly rate and break once.':'Add a reminder or plan your next shift.';
    actions=setup?click('nav:settings','Set up pay'+ico('arrow',16),'btn primary')+click('new:reminders','Add reminder','btn quiet'):
      addBtn('reminders','Add reminder')+click('nav:shifts','Plan week','btn quiet');
  }else if(e.r){
    const r=e.r;
    const snoozed=state.settings.lastSnooze?.id===r.id&&r.dueMs>Date.now();
    tag=r.done?'Completed':timeLabel(e);
    title=click('edit:reminders:'+r.id,esc(r.title),'heroedit','Edit '+r.title);
    meta=esc(r.note||r.category+' reminder');
    actions=r.done?click('toggle:'+r.id,'Undo','btn quiet')+click('next','Next'+ico('arrow',16),'btn primary'):
      click('toggle:'+r.id,ico('check',16)+'Done','btn primary')+
      (snoozed?click('unsnooze:'+r.id,'Undo snooze','btn quiet'):click('tools:snooze:'+r.id,'Snooze','btn quiet'));
  }else{
    const {shift,t}=e;
    tag=timeLabel(e);title=esc(shift.title);
    meta=shift.start+'–'+shift.end+(t.overnight?' (+1 day)':'')+' · '+hours(t.paidMinutes)+' paid · '+money(t.grossCents)+' gross';
    actions=click('edit:shifts:'+shift.id,'View shift','btn primary')+click('new:reminders','Add reminder','btn quiet');
  }
  return `<section class="hero" data-reminder="${e?.r?.id||''}"><div class="eyebrow">${tag}</div>
    <h2>${title}</h2><p>${meta}</p><div class="actions">${actions}</div></section>`;
}
function agendaRow(e){
  const {r,shift,t}=e;
  const title=r?r.title:shift.title+' · until '+shift.end;
  const action=r?'edit:reminders:'+r.id:'edit:shifts:'+shift.id;
  const later=e.date>nowDay();
  const detail=shift?hours(t.paidMinutes)+' paid · '+money(t.grossCents)+' gross':'';
  const caption=[later?dayName(e.date):'',detail].filter(Boolean).join(' · ');
  return `<div class="row agenda${r?.done?' complete':''}">
    <span class="clock">${e.at<Date.now()&&shift?'Now':e.time}</span>
    <button type="button" data-act="${action}" class="rowtext">${esc(title)}${caption?' <small>'+caption+'</small>':''}</button>
    ${r?click('toggle:'+r.id,r.done?ico('check',15):'','tick',(r.done?'Reopen ':'Complete ')+title):click('rotaDate:'+shift.date,ico('arrow',16),'icon link','Open rota')}
    </div>`;
}
function laterCard(rest,lead){
  const now=Date.now(), today=nowDay();
  const past=rest.filter(e=>e.r&&!e.r.done&&e.at<now);
  const future=rest.filter(e=>!e.r||e.r.done||e.at>=now);
  const remaining=future.filter(e=>e.date<=today);
  const next=remaining.length?remaining:future;
  const heading=remaining.some(e=>e.date<=today&&e.at<now)?'Today':remaining.length?'Later today':'Coming up';
  return `<section class="card remcard"><div class="cardtop"><h2>${heading}</h2>${next.length>4?jump('calendar','Calendar'):''}</div>
  ${past.length?click('nav:reminders',past.length+' overdue'+ico('arrow',15),'link late'):''}
  ${next.length?next.slice(0,4).map(agendaRow).join(''):'<p class="free">Nothing else planned.</p>'+(lead?.r?click('new:reminders',ico('plus',16)+'Add reminder','link'):click('nav:calendar',ico('calendar',16)+'Open calendar','link'))}
  </section>`;
}
function symbols(date,hasBill) {
  const work=state.shifts.some(s=>workDay(s)&&(s.date===date || (s.date===addDays(date,-1)&&s.end<s.start&&s.end!=='00:00')));
  const leave=state.shifts.some(s=>!workDay(s)&&s.date===date);
  const reminder=state.reminders.some(r=>!r.done&&dated(r).date===date);
  return `<span class="dots">${work?'<i class="dot green" title="Shift"></i>':''}${leave?'<i class="dot blue" title="Leave"></i>':''}${reminder?'<i class="dot orange" title="Reminder"></i>':''}${hasBill?'<i class="dot bill-dot" title="Bill"></i>':''}</span>`;
}
function reminderRow(item,compact=false){
  const {date,time}=dated(item);
  const late=!item.done && item.dueMs<Date.now();
  const status={sent:'Sent to ntfy',pending:state.push?'Phone alert set':'Phone disconnected',missed:'Phone alert missed',failed:'Phone alert failed',sending:'Sending alert'};
  const showError=['missed','failed'].includes(item.smsStatus)||(!state.push&&item.smsStatus==='pending');
  return `<div class="row reminder ${item.done?'complete':''}">
   ${click('toggle:'+item.id,item.done?ico('check',15):'','tick',item.done?'Reopen '+item.title:'Complete '+item.title)}
   <button type="button" class="rowbody" data-act="edit:reminders:${item.id}">
    <span class="rowtext"><strong>${esc(item.title)}</strong>${item.note?`<small>${esc(item.note)}</small>`:''}
     <small class="${late?'late':''}">${late?'Overdue · ':''}${dayName(date)}, ${time}${item.series?ico('repeat',14):''}${item.sms?ico('phone',14):''}</small>
     ${item.sms&&(!compact||showError)&&!item.done?`<small class="${showError?'late':''}">${status[item.smsStatus]}</small>`:''}</span>
    <span class="chip ${item.category}">${item.category}</span>
   </button>${!compact&&state.settings.lastSnooze?.id===item.id&&item.dueMs>Date.now()?click('unsnooze:'+item.id,'Undo snooze','btn mini'):!compact&&late?click('tools:snooze:'+item.id,'Snooze','btn mini'):''}</div>`;
}
function emptyBlock(icon,title,sub){
  return `<div class="empty"><span class="bubble">${ico(icon,23)}</span><strong>${title}</strong><p>${sub}</p></div>`;
}
function payCard(fin,full=false){
  const {grossCents:g,taxCents:t,niCents:n,netCents:net}=fin;
  const name=state.settings.cycle==='monthly'?'This month’s pay':state.settings.cycle==='weekly'?'This week’s pay':'This pay period';
  const stat=(key,value,colour)=>`<div class="stat">${colour?'<i class="dot '+colour+'"></i>':''}<span>${key}</span><strong>${value}</strong></div>`;
  const width=v=>g?v/g*100:0;
  return `<section class="card paycard">
  <div class="cardtop"><h2>${full?'Pay breakdown':name}</h2>${full?click('nav:settings',esc(state.settings.taxCode)+ico('edit',15),'link','Edit pay settings'):jump('money','Details')}</div>
  <p class="faint">Estimated take-home</p><div class="total">${money(net)}</div>
  <svg class="bar" width="100%" height="10" aria-hidden="true"><rect width="100%" height="10" fill="${g?'#abc0db':'#e9efec'}"/><rect width="${width(net+t)}%" height="10" fill="#ffa467"/><rect width="${width(net)}%" height="10" fill="#268368"/></svg>
  ${stat('Gross pay',money(g),'green')}${stat('Income tax',(t?'−':'')+money(t),'orange')}${stat('National Insurance',(n?'−':'')+money(n),'blue')}
  ${full?`<div class="totalrow">${fin.holiday||fin.ssp?stat('Work pay',money(g-fin.holiday-fin.ssp)):''}${fin.holiday?stat('Holiday pay',money(fin.holiday)):''}${fin.ssp?stat('Statutory sick pay',money(fin.ssp)):''}${stat('Paid work',hours(fin.minutes))}${stat('Unpaid breaks',hours(fin.breaks))}</div>`:''}
  </section>`;
}
function payMonths(){
  return [monthPay(state,nowDay()),monthPay(state,nowDay(),1)];
}
function balanceLabel(month){
  if(!fundsNextMonth(state.settings))return '';
  const {billFirst,leftCents,purchases,savedCents}=fundedBudget(state,month);
  return `<small class="month-balance">${money(leftCents)} after ${pretty(billFirst,{month:'short'})} bills${purchases?' &amp; expenses':''}${savedCents?' &amp; savings':''}</small>`;
}
function monthsCard(){
  return `<section class="card months"><div class="cardtop"><h2>Take-home pay</h2>${jump('money','Details')}</div>
  ${payMonths().map((m,i)=>{
    const actual=m.payDate&&fundedBudget(state,m).actual;
    return `<div class="row monthpay"><div class="rowtext">${i?'Next month':'This month'}<small>${m.payDate?'Payday '+pretty(m.payDate):pretty(m.first,{month:'long'})} · ${actual?'actual':m.count?'estimate':'no entries'}</small>${balanceLabel(m)}</div>
    <span class="amt">${money(actual?.netCents??m.netCents)}</span></div>`;
  }).join('')}${upcomingBill()}</section>`;
}
function dashboard(){
  const {lead,rest}=agenda();
  return nextCard(lead)+`<div class="columns todaycards">
    <div class="today-stack">${focus.today()}${laterCard(rest,lead)}${click('tools:review',ico('calendar',17)+'Weekly review','btn quiet')}</div>
    <div class="today-stack">${finance.today()}${monthsCard()}</div></div>`;
}
function reminderPage(){
  const items=state.reminders.filter(r=>filter==='done'?r.done:!r.done&&(filter==='open'||dated(r).date===nowDay())).sort(byTime);
  if(filter==='done')items.reverse();
  const seen=new Set(),later=[];
  const visible=items.filter(r=>{
    if(filter!=='open'||!r.series||r.dueMs<Date.now())return true;
    if(seen.has(r.series)){later.push(r);return false;}
    seen.add(r.series);
    return true;
  });
  return `<section class="card"><div class="cardtop wrap"><div class="tabs">${[['open','Open'],['today','Today'],['done','Done']].map(([k,t])=>click('filter:'+k,t,'tab'+(k===filter?' selected':''))).join('')}</div>${addBtn('reminders','Add reminder')}</div>
  ${visible.length?visible.map(r=>reminderRow(r)).join(''):emptyBlock('check','Nothing here',filter==='done'?'Completed reminders will appear here.':'No reminders to show.')}
  ${later.length?`<details id="more-reminders" class="bill-group"><summary>Later repeats (${later.length})</summary>
    <p class="hint">Ongoing series add more dates automatically, six weeks ahead.</p>${later.map(r=>reminderRow(r)).join('')}</details>`:''}
  </section>${click('nav:settings',ico('phone',17)+(state.push?'Phone alerts configured':'Set up phone alerts')+ico('right',15),'link under')}`;
}
function rangeBar(fin){
  const s=state.settings;
  const text=s.cycle==='monthly'&&s.monthStart===1?pretty(fin.first,{month:'long',year:'numeric'}):pretty(fin.first)+' – '+pretty(fin.last,{day:'numeric',month:'short',year:'numeric'});
  return `<div class="rangeline">${click('period:-1',ico('left'),'icon','Previous pay period')}<h2>${text}</h2>${click('period:1',ico('right'),'icon','Next pay period')}${offset?click('period:0','Current','link'):''}</div>`;
}
const usesAverage=r=>r.kind==='holiday'&&!!r.autoHoliday;
const leaveLabel=s=>({average:'Shift average',fallback:'Fallback rate',pending:'Needs shifts'})[s.holidaySource]||'Day rate';

// Use the draft as it will be saved, including a work shift changed to a day off.
// Delay building the history until the view actually contains an automatic holiday.
function draftRates(rows=[]){
  let rates;
  return date=>{
    if(!rates){
      const replaced=new Set(rows.filter(r=>r.id).map(r=>r.id));
      const shifts=state.shifts.filter(s=>!replaced.has(s.id));
      for(const row of rows){
        if(row.kind!=='work'||row.rateCents==null)continue;
        try{
          const work={...row};
          if(work.autoBreak)work.breakMinutes=suggestedBreak(work,state.settings);
          calculateShift(work,state.settings);
          shifts.push(work);
        }catch{ /* The weekly editor flags incomplete work entries separately. */ }
      }
      rates=holidayRates(shifts,state.settings);
    }
    return rates(date);
  };
}
function previewLeave(row,rates){
  return usesAverage(row)?{...row,...holidayPay(rates(row.date),state.settings.holidayCents)}:row;
}
function sampleSize(rate){
  if(!rate.days)return 'No earlier paid shifts';
  const weeks=rate.partial?'First week · provisional':rate.weeks+' of 52 paid weeks';
  return weeks+' · '+rate.days+' day'+(rate.days===1?'':'s')+' worked';
}
function holidaySummary(rate,fallback){
  const {leaveCents,holidaySource}=holidayPay(rate,fallback);
  const text=holidaySource==='pending'?'Awaiting shifts':money(leaveCents)+' / day';
  const label=holidaySource==='fallback'?'Fallback rate':'Holiday estimate';
  return `<span>${label}</span><strong>${text}</strong><small>${sampleSize(rate)}${rate.weeklyCents==null?'':' · '+money(rate.weeklyCents)+'/week'}</small>`;
}
function shiftRow(s){
  const t=calculateShift(s,state.settings);
  if(!workDay(s))return `<button type="button" class="row shift leave" data-act="edit:shifts:${s.id}">
    <span class="calbox"><small>${pretty(s.date,{month:'short'})}</small><b>${+s.date.slice(8)}</b></span>
    <span class="rowtext"><strong>${esc(s.title)}</strong><small>${s.kind==='holiday'?'Annual leave':'Sick leave'}</small></span>
    <span class="rowtext end"><strong>${s.holidaySource==='pending'?'Pending':money(t.grossCents)}</strong><small>${leaveLabel(s)}</small></span>${ico('right',17)}</button>`;
  return `<button type="button" class="row shift" data-act="edit:shifts:${s.id}">
    <span class="calbox"><small>${pretty(s.date,{month:'short'})}</small><b>${+s.date.slice(8)}</b></span>
    <span class="rowtext"><strong>${esc(s.title)}</strong><small>${s.start} – ${s.end}${t.overnight?' (+1 day) '+ico('moon',13):''}${s.series?ico('repeat',14):''}${premiumLabel(s)}</small></span>
    <span class="rowtext secondary"><strong>${money(s.rateCents)}/hr</strong><small>${s.breakMinutes} min break</small></span>
    <span class="rowtext end"><strong>${money(t.grossCents)}</strong><small>${hours(t.paidMinutes)} paid</small></span>${ico('right',17)}</button>`;
}
function periodDate(fin){return offset?(fin.payDate||fin.first):nowDay();}
function download(kind){
  return `<a href="/api/${kind==='shifts'?'shifts.csv':'calendar.ics'}" class="link under" ${preview?'data-act="sampleexport"':''}>${ico('download',16)}${kind==='shifts'?'All shifts (CSV)':'Calendar (ICS)'}</a>`;
}
const presetByKey=key=>listPresets(state.settings).find(p=>p.key===key&&!p.hidden);
const leaveNames={holiday:'Holiday',ssp:'SSP'};
const weekStart=()=>shownWeek||monday(nowDay());
const rotaDay=()=>weekStart()===monday(nowDay())?nowDay():weekStart();
function rotaDateLabel(){
  const first=weekStart(),last=addDays(first,6);
  const start=first.slice(0,7)===last.slice(0,7)?+first.slice(8):pretty(first,{day:'numeric',month:'short',...(last.slice(0,4)!==first.slice(0,4)?{year:'numeric'}:{})});
  return `<label class="datejump">${start} – ${pretty(last,{day:'numeric',month:'long',year:'numeric'})} ${ico('down',14)}
    ${input('rotajump',rotaDay(),'aria-label="Choose a week" min="2000-01-03" max="2099-12-27"','date')}</label>`;
}
function weekControls(){
  return `<div class="actions weeknav">${click('rotaStep:-1',ico('left',18),'icon outline','Previous week')}
    ${weekStart()!==monday(nowDay())?click('rotaStep:0','This week','link'):''}
    ${click('rotaStep:1',ico('right',18),'icon outline','Next week')}</div>`;
}
function entryFromPreset(preset,date){
  const saved=state.shifts.filter(s=>s.date===date);
  if(saved.length>1)throw new RangeError('This day has multiple shifts. Edit them separately in the shift log.');
  const row={date,id:saved[0]?.id};
  const {kind,name,start,end,rateCents}=preset;
  if(kind==='clear'||kind==='off')return {...row,off:kind==='off'};
  if(kind!=='work'){
    const title=name===leaveNames[kind]?typeNames[kind]:name;
    return {...row,kind,title,autoHoliday:kind==='holiday'&&state.settings.autoHoliday,leaveCents:state.settings[kind+'Cents']};
  }
  const work={...row,title:name,kind,start,end,ratePercent:preset.ratePercent??100,premiumAfter:preset.premiumAfter??0,
    autoBreak:true,rateCents:rateCents??(state.settings.rateCents||null)};
  const alert=automaticAlert(work,preset,state.settings);
  if(alert.sms&&!state.push){
    alert.sms=false;
    toast('Phone alerts unavailable. Added an in-app reminder.');
  }
  if(alert.alertMinutes===-1)toast('Reminder time has passed. No new alert added.');
  return {...work,breakMinutes:suggestedBreak(work,state.settings),...alert};
}
function premiumLabel(s){
  return s.ratePercent>100?' · '+(s.ratePercent/100)+'×'+(s.premiumAfter?' after '+hours(s.premiumAfter):''):'';
}
function alarmOptions(){
  return [[-1,'Off'],['commute','Leave for work · '+(state.settings.commuteMinutes??30)+' min'],[0,'At start'],[15,'15 min before'],[30,'30 min before'],[60,'1 hour before'],[120,'2 hours before']];
}
const alarmValue=v=>v==='commute'?v:Number(v);
function shiftAlarm(value=-1,phone=false){
  return field('Shift reminder',select('alertMinutes',alarmOptions(),value))+
    `<label class="checkline alertphone" ${value!==-1&&(state.push||phone)?'':'hidden'}><input type="checkbox" name="sms" ${phone?'checked':''}> Alert my phone</label>`;
}
function premiumInputs(s={}){
  const multiplier=input('multiplier',(s.ratePercent??100)/100,'min="1" max="4" step="0.01" inputmode="decimal" required','number');
  const after=input('afterHours',(s.premiumAfter??0)/60,'min="0" max="25" step="any" inputmode="decimal" required','number');
  return field('Pay multiplier (×)',multiplier)+field('After paid hours',after)+
    '<small class="wide">Use 1 for standard pay or 1.5 for time and a half. Start at 0 for the whole shift. Unpaid breaks don’t count towards overtime.</small>';
}
function premiumFields(s={}){
  return `<details class="premium-block wide" ${s.ratePercent>100?'open':''}><summary>Overtime &amp; enhanced pay</summary><div class="fields">${premiumInputs(s)}</div></details>`;
}
function shiftExtras(v){
  const alertMinutes=alarmValue(v.alertMinutes);
  return {ratePercent:Math.round(Number(v.multiplier)*100),premiumAfter:Math.round(Number(v.afterHours)*60),alertMinutes,sms:alertMinutes!==-1&&!!v.sms};
}
function presetInfo(preset){
  if(!preset)return 'Choose a preset or tap a day to edit the week.';
  const {kind,start,end,rateCents}=preset;
  const leave=state.settings[kind+'Cents'];
  let text;
  if(kind==='off')text='Mark a day off';
  else if(kind==='clear')text='Clear a day from your rota';
  else if(kind==='holiday'&&state.settings.autoHoliday)text='Shift average · Calculated for each date';
  else if(kind!=='work')text=(kind==='ssp'?'Sick leave':'Paid leave')+' · '+(leave==null?'Set a day rate':money(leave)+' per day');
  else{
    const shift={date:weekStart(),start,end,rateCents:rateCents??(state.settings.rateCents||null),ratePercent:preset.ratePercent,premiumAfter:preset.premiumAfter};
    try{
      shift.breakMinutes=suggestedBreak(shift,state.settings);
      text=start+'–'+end+' · '+shift.breakMinutes+' min break · '+(shift.rateCents===null?'Set an hourly rate':money(calculateShift(shift,state.settings).grossCents)+' gross');
      text+=premiumLabel(preset);
      if(preset.alertMinutes!=null&&preset.alertMinutes!==-1)text+=' · '+alarmOptions().find(([key])=>key===preset.alertMinutes)[1]+(preset.sms?' · Phone':'');
    }catch(e){text=e.message;}
  }
  return `<span>${esc(text)}</span>${click('presetEdit',ico('edit',14)+'Edit preset','link')}`;
}
function presetColours(selected){
  const colours={early:'Green',late:'Orange',night:'Purple',holiday:'Blue',ssp:'Pink'};
  const options=Object.entries(colours).map(([value,name])=>`<label class="swatch p-${value}" title="${name}">
    <input type="radio" name="colour" value="${value}" aria-label="${name}" ${selected===value?'checked':''}>
    <span>${ico('check',16)}</span></label>`);
  return `<fieldset class="palette wide"><legend>Colour</legend><div>${options.join('')}</div></fieldset>`;
}
function restoreOptions(){
  const hidden=listPresets(state.settings).filter(p=>p.hidden);
  if(!hidden.length)return '';
  const buttons=hidden.map(p=>click('presetRestore:'+p.key,ico('plus',14)+esc(p.name),'btn outline','Restore '+p.name));
  return `<div class="restore-presets"><strong>Add back</strong><div>${buttons.join('')}</div></div>`;
}
function presetEditor(preset,needsRate=false){
  const adding=!preset;
  const {key='',name='',kind,colour,start,end,rateCents}=preset||{kind:'work',colour:'early',start:'09:00',end:'17:00'};
  const s=state.settings;
  let fields=field('Preset name',input('name',name,'required maxlength="32" autocomplete="off" placeholder="e.g. Midday"'),'wide');
  let hint;
  if(kind==='work'){
    fields+=field('Start time',input('start',start,'required','time'))+field('End time',input('end',end,'required','time'))+
      field('Hourly rate (£)',amount('rate',poundField(rateCents),needsRate),'wide')+premiumFields(preset)+
      shiftAlarm(preset?.alertMinutes,preset?.sms)+presetColours(colour);
    hint=needsRate?'Enter an hourly rate to use this preset.':s.rateCents?'Leave the rate blank to use your usual '+money(s.rateCents)+'/hr.':'You can set an hourly rate here or in Settings.';
    hint+=' Breaks and travel time use your settings. Reminders apply to new shifts with a future alert time.';
  }else if(kind==='holiday'){
    fields+=holidayDefaults('leave',needsRate);
    hint='The fallback also applies to automatic holidays without earlier shifts. Fixed amounts stay unchanged.';
  }else if(kind==='ssp'){
    fields+=field('SSP per day (£)',amount('leave',poundField(s.sspCents),needsRate),'wide');
    hint=(needsRate?'Enter a day rate to use this preset.':'This sets the amount for new sick days.')+' Estimate it in Settings → Paid leave using your qualifying days.';
  }else{
    hint=kind==='off'?'Marks a day off on your rota.':'Clears a shift, leave entry or day off when you save the week.';
  }
  const remove=adding?'':click('presetRemove:'+key,ico('trash',16)+'Remove','btn danger remove-preset','Remove preset');
  pop.innerHTML=`<form id="presetform" data-key="${esc(key)}" data-needs-rate="${needsRate}">${dialogHead(adding?'Add preset':'Edit preset')}
    <div class="fields">${fields}</div><p class="hint">${hint}</p>
    ${formError}<div class="dialogfoot">${remove}<span></span>${click('close','Cancel','btn plain')}${saveBtn(adding?'Add preset':'Save preset')}</div>
    ${adding?restoreOptions():''}</form>`;
  pop.showModal();
  pop.scrollTop=0;
  const form=pop.querySelector('form');
  (needsRate?(form.elements.rate||form.elements.leave):form.elements.namedItem('name')).focus();
}
function confirmPresetRemoval(key){
  const preset=presetByKey(key);
  pop.innerHTML=`${dialogHead('Remove preset?')}
    <p class="removal-text">Remove <strong>${esc(preset.name)}</strong> from your presets? Your shifts and unsaved week stay as they are.</p>
    <p class="hint">${preset.builtin?'You can bring this button back from Add preset.':'This deletes the custom preset.'}</p>${formError}
    <div class="dialogfoot"><span></span>${click('close','Cancel','btn plain')}${click('presetDelete:'+key,'Remove preset','btn destructive')}</div>`;
  pop.querySelector('.plain').focus();
}
function savePreset(form,values){
  const key=form.dataset.key;
  const data={name:values.name,action:key?'edit':'add'};
  if(key)data.key=key;
  if(values.start!=null)Object.assign(data,{start:values.start,end:values.end,colour:values.colour,rateCents:pence(values.rate),...shiftExtras(values)});
  if(key==='ssp'||key==='holiday')data.leaveCents=pence(values.leave);
  if(key==='holiday')data.autoHoliday=!!values.autoHoliday;
  return change({type:'preset',data},key?'Preset saved':'Preset added');
}
// Use the recorded title, so two presets at the same time stay distinct and
// renaming or removing a shortcut never renames shifts already on the rota.
function rotaBadge(rows,off,presets){
  if(!rows.length)return off?{name:presets.find(p=>p.kind==='off').name,colour:'off'}:{name:'Empty',colour:'clear'};
  if(rows.length>1)return {name:rows.length+' shifts',colour:'multi'};
  const [shift]=rows;
  if(!workDay(shift))return {name:shift.title===typeNames[shift.kind]?leaveNames[shift.kind]:shift.title,colour:shift.kind};
  const sameHours=presets.filter(p=>p.kind==='work'&&p.start===shift.start&&p.end===shift.end);
  const preset=sameHours.find(p=>p.name===shift.title);
  if(preset)return preset;
  // Older versions appended “ shift” to the three original button names.
  const original=sameHours.find(p=>p.builtin&&p.name.toLowerCase()===p.key&&p.name+' shift'===shift.title);
  return original||{name:shift.title,colour:'work'};
}
function rotaGrid(presets,selected){
  const rates=draftRates(Object.values(rotaChanges));
  let gross=0,minutes=0,count=0,leave=0;
  const cells=days(weekStart(),7).map(date=>{
    const change=rotaChanges[date];
    const rows=change?(change.off===undefined?[change]:[]):state.shifts.filter(s=>s.date===date);
    const off=change?change.off:state.settings.offDates?.includes(date);
    const {name:label,colour}=rotaBadge(rows,off,presets);
    let dayGross=0,pending=false;
    for(const entry of rows){
      const row=previewLeave(entry,rates);
      pending ||= row.holidaySource==='pending';
      const t=calculateShift(row,state.settings);
      dayGross+=t.grossCents;
      minutes+=t.paidMinutes;
      workDay(row)?count++:leave++;
    }
    gross+=dayGross;
    const info=rows.map(r=>r.title+(workDay(r)?' '+r.start+'–'+r.end:'')).join(', ')||label;
    const desc=pretty(date,{weekday:'long',day:'numeric',month:'long'})+', '+info+(selected?'. Apply '+selected.name:'. Edit week');
    return click('slot:'+date,`<small>${pretty(date,{weekday:'short'})}</small><strong>${+date.slice(8)}</strong><span class="shiftname">${esc(label)}</span><small>${pending?'Pending':rows.length?money(dayGross):'—'}</small>`,
      'slot p-'+colour+(change?' changed':''),desc);
  });
  return `<div class="slots">${cells.join('')}</div>
    <div class="weekTotal" aria-live="polite">
    <div><small>Paid work</small><b>${hours(minutes)}</b><small>${count} work shift${count===1?'':'s'} · ${leave} leave day${leave===1?'':'s'}</small></div>
    <div><small>Weekly gross</small><strong>${money(gross)}</strong></div></div>${workProgress()}`;
}
function workProgress(){
  const contract=state.settings.contractMinutes, allowance=state.settings.leaveDays;
  if(contract==null&&allowance==null)return '';
  const {worked,planned,year,taken,booked,remaining}=rotaProgress(state,weekStart(),rotaChanges);
  const difference=planned-contract;
  const position=difference?hours(Math.abs(difference))+(difference>0?' over':' under')+' contract':'Matches contract';
  const fmt=d=>pretty(d,{day:'numeric',month:'short',year:'numeric'});
  return `<div class="rota-progress" aria-live="polite">
    ${contract==null?'':`<div><small>Weekly contract · ${hours(contract)}</small>
      <b>${hours(worked)} worked · ${hours(planned)} planned</b>
      <small>${contract===0?'Zero-hours contract':position+' on this rota'}. Worked counts finished shifts.</small></div>`}
    ${allowance==null?'':`<div><small>Holiday · ${fmt(year.first)} – ${fmt(year.last)}</small>
      <b>${remaining<0?Math.abs(remaining)+' days over allowance':remaining+' of '+allowance+' days left'}</b>
      <small>${taken} taken · ${booked} booked</small></div>`}
    </div>`;
}
function copyWeek(){
  const modal=pop.querySelector('#weekform');
  const first=modal?weekRows[0].date:weekStart();
  const edits=modal?Object.fromEntries(weekRows.filter(r=>r.changed).map(r=>[r.date,
    ['off','empty'].includes(r.kind)?{date:r.date,off:r.kind==='off'}:r])):rotaChanges;
  const {entries,skipped,muted}=previousWeekDraft(state,first,edits);
  const n=Object.keys(entries).length;
  if(n){
    if(modal){
      weekRows.forEach((row,i)=>{
        if(entries[row.date])setDay(i,{...row,...entries[row.date],kind:entries[row.date].off?'off':entries[row.date].kind,changed:true});
      });
      weekTotals();
    }else{
      undoSteps.push(rotaChanges);
      rotaChanges={...rotaChanges,...entries};
      shell();
    }
  }
  const msg=(n?'Copied '+n+' day'+(n===1?'':'s')+' into the draft.':skipped.length?'No empty days to fill.':'No entries in the previous week.')+
    (skipped.length?' Skipped '+skipped.length+' occupied, overlapping or split days.':'')+
    (muted.length?' Some alerts were past or disconnected.':'');
  if(modal)modal.querySelector('.copyresult').textContent=msg;
  else toast(msg);
}
function shiftPage(){
  const fin=finances(state,nowDay(),offset);
  const presets=listPresets(state.settings),visible=presets.filter(p=>!p.hidden);
  const selected=visible.find(p=>p.key===selectedPreset)||visible.find(p=>p.kind==='work');
  selectedPreset=selected?.key;
  const buttons=visible.map(({key,name,colour})=>`<button type="button" class="btn preset p-${colour}" data-act="preset:${key}" aria-pressed="${key===selectedPreset}"><i></i><span>${esc(name)}</span>${key===selectedPreset?ico('check',14):''}</button>`);
  return `<section class="card rotaboard"><div class="cardtop"><h2>Shift presets</h2><button type="button" data-act="undoSlot" class="link" ${undoSteps.length?'':'disabled'}>↶ Undo</button></div>
  <div class="presets" role="group" aria-label="Shift presets">${buttons.join('')}
    ${click('presetAdd',ico('plus',16)+'Add preset','btn add-preset')}</div>
  <div class="presetinfo">${visible.length?presetInfo(selected):'Add a preset or tap a day to edit the week.'}</div>
  ${rotaGrid(presets,selected)}
  ${dirtyRota()?`<div class="savebar"><small>Unsaved changes</small><div class="actions">${click('discardRota','Discard','btn plain')}${click('applyRota','Save week','btn primary')}</div></div><p class="error" role="alert"></p>`:''}
  </section>
  <div class="rotatools"><div class="actions">${click('week:'+rotaDay(),ico('calendar',16)+'Edit week','btn quiet')}${click('copyweek',ico('repeat',16)+'Copy previous week','btn outline')}${click('new:shifts:'+rotaDay(),ico('plus',16)+'Add shift','btn outline')}</div>
  ${click('nav:settings',ico('settings',16)+'Hours, leave &amp; pay','link')}</div>
  <details class="fold" id="shiftlog"><summary>Shift log by pay period</summary>
    ${rangeBar(fin)}<section class="card"><div class="cardtop wrap"><h2>${fin.worked} work shift${fin.worked===1?'':'s'} · ${hours(fin.minutes)} paid</h2><strong>${money(fin.grossCents)} gross</strong></div>
    ${fin.shifts.length?fin.shifts.sort(byDate).map(shiftRow).join(''):emptyBlock('bag','No shifts this period','Add your hours to see your pay estimate.')}</section>
    ${download('shifts')}</details>`;
}
function resetRota(){
  rotaChanges={};undoSteps=[];
}
function discardRota(){
  if(dirtyRota()&&!confirm('Discard your unsaved rota changes?'))return false;
  resetRota();
  return true;
}
function pickWeek(date){
  const first=monday(date);
  if(first<'1999-12-27'||first>'2099-12-28')throw new RangeError('Choose a week between 2000 and 2099.');
  shownWeek=first;
  offset=periodOffset(nowDay(),rotaDay(),state.settings);
}
function paintDay(date){
  const preset=presetByKey(selectedPreset);
  if(!preset){weekEditor(date);return;}
  const row=entryFromPreset(preset,date);
  if(row.off!==undefined){
    if(!row.id&&!rotaChanges[date]&&row.off===!!state.settings.offDates?.includes(date))return;
  }else if(!usesAverage(row)){
    if((workDay(row)?row.rateCents:row.leaveCents)==null){presetEditor(preset,true);return;}
    calculateShift(row,state.settings);
  }
  if(JSON.stringify(rotaChanges[date])===JSON.stringify(row))return;
  undoSteps.push(rotaChanges);
  rotaChanges={...rotaChanges,[date]:row};
  if(row.off!==undefined&&!row.id&&row.off===!!state.settings.offDates?.includes(date))delete rotaChanges[date];
}
async function commitWeek(start,entries){
  if(!entries.length)throw new RangeError('Add or edit at least one day first.');
  const removed=entries.filter(e=>e.id&&e.off!==undefined);
  const unlink=entries.some(e=>e.id&&e.kind&&e.kind!=='work'&&state.reminders.some(r=>r.shiftId===e.id));
  if(removed.length&&!confirm('Remove '+removed.length+' saved '+(removed.length===1?'entry':'entries')+' and any linked reminders?'))return;
  if(unlink&&!confirm('Changing work to paid leave will remove the linked shift reminders. Save these changes?'))return;
  await change({type:'week',data:{start,entries}},'Week saved');
}

const billMonthFor=(date,offset=0)=>periodFor(date,{cycle:'monthly',monthStart:1},offset);
const billFor=id=>state.bills.find(b=>b.id===id);
const billOn=(id,date)=>billsBetween(state,date,date).find(b=>b.billId===id);
const billDay=date=>pretty(date,{day:'numeric',month:'short',year:'numeric'});
function billLabel(bill){
  if(bill.autoPaid)return 'Auto-paid';
  if(bill.status==='paid')return 'Paid';
  if(bill.directDebit&&bill.status==='due')return bill.date>nowDay()?'Scheduled':'Unpaid';
  if(bill.status==='skipped')return 'Skipped';
  if(bill.date<nowDay())return 'Overdue';
  return bill.date===nowDay()?'Due today':'Due';
}
function billRow(bill){
  const {billId,date,status,title,amount,frequency,phone}=bill;
  const ref=billId+':'+date,paid=status==='paid',skip=status==='skipped';
  const scheduled=bill.directDebit&&!skip&&!paid&&date>nowDay();
  const tick=skip?click((bill.directDebit?'billAuto:':'billDue:')+ref,ico('repeat',15),'icon link','Restore '+title):
    scheduled?click('billView:'+ref,ico('repeat',16),'icon bill-automatic','Scheduled Direct Debit · '+title):
    click((paid?'billDue:':'billPaid:')+ref,paid?ico('check',15):'','tick',(paid?'Mark unpaid':'Mark paid')+' · '+title+' · '+billDay(date));
  const caption=billLabel(bill)+(date===nowDay()&&status==='due'&&!bill.directDebit?'':' · '+dayName(date));
  return `<div class="row bill-row ${status}">${tick}
    <button type="button" class="rowbody" data-act="billView:${ref}">
      <span class="rowtext"><strong>${esc(title)}</strong><small class="${status==='due'&&date<nowDay()?'late':''}">${caption} · ${bill.directDebit?'Direct Debit':billFrequencies[frequency]}${phone&&status==='due'?ico('phone',13):''}</small></span>
      <strong>${money(amount)}</strong>${ico('right',16)}
    </button></div>`;
}
function upcomingBill(){
  const next=firstUnpaidBill(state);
  if(!next)return '';
  return `<button type="button" class="row next-bill" data-act="billView:${next.billId}:${next.date}">
    <span class="rowtext"><small class="${next.date<nowDay()?'late':''}">${ico('repeat',14)}${next.date<nowDay()?'Overdue bill':next.directDebit?'Next Direct Debit':'Next bill'} · ${dayName(next.date)}</small>
    <strong>${esc(next.title)}</strong></span><strong>${money(next.amount)}</strong>${ico('right',16)}</button>`;
}
function scheduleList(){
  const today=nowDay();
  const active=state.bills.map(b=>({bill:b,date:nextBillDate(b,today)})).filter(e=>e.date).sort(byDate);
  if(!active.length)return '';
  return `<details class="bill-group" id="schedules"><summary>All bill schedules (${active.length})</summary>
    ${active.map(({bill:b,date})=>`<button class="row" type="button" data-act="billView:${b.id}:${date}">
      <span class="rowtext"><strong>${esc(b.title)}</strong><small>${b.directDebit?'Direct Debit · ':''}${billFrequencies[b.frequency]} · ${dayName(date)}</small></span>
      <strong>${money(b.amount)}</strong>${ico('right',16)}</button>`).join('')}</details>`;
}
function billsCard(){
  const {first,last}=billMonthFor(billMonth||nowDay());
  const {bills,billsPaid,billsDue}=spendingBetween(state,first,last);
  const pending=bills.filter(b=>b.status==='due'),closed=bills.filter(b=>b.status!=='due');
  const today=nowDay(),current=today>=first&&today<=last,earliest=firstUnpaidBill(state);
  const stat=(label,n)=>`<div><small>${label}</small><strong>${money(n)}</strong></div>`;
  const jumpBack=current&&earliest&&earliest.date<first?click('billJump:'+earliest.date,ico('left',14)+'Earlier unpaid bills','link late'):'';
  const date=current?today:first;
  const source=fundsNextMonth(state.settings)?payPeriodForMonth(first,state.settings,-1).payDate:null;
  return `<section class="card bills" id="bills"><div class="cardtop wrap"><h2>Recurring bills</h2>${click('billAdd:'+date,ico('plus',16)+'Add bill','btn primary')}</div>
    <div class="bill-bar"><div class="bill-range">
      ${click('billMonth:-1',ico('left',17),'icon outline','Previous bill month')}
      <strong>${pretty(first,{month:'long',year:'numeric'})}</strong>
      ${click('billMonth:1',ico('right',17),'icon outline','Next bill month')}
      ${current?'':click('billMonth:0','This month','link')}</div>${jumpBack}</div>
    ${source?`<p class="bill-source">${ico('wallet',15)}Budgeted from your ${billDay(source)} pay</p>`:''}
    ${bills.length?`<div class="bill-stats" aria-live="polite">${stat('Still due',billsDue)}${stat('Paid',billsPaid)}${stat('Total bills',billsPaid+billsDue)}</div>`:''}
    ${pending.map(billRow).join('')}
    ${pending.length?'':`<p class="bill-empty">${bills.length?ico('check',18)+' All sorted for this month.':state.bills.length?'No bills due this month.':'Add a regular payment like rent or your phone bill. Direct Debits are marked paid automatically.'}</p>`}
    ${closed.length?`<details class="bill-group" id="billclosed"><summary>Paid or skipped (${closed.length})</summary>${closed.map(billRow).join('')}</details>`:''}
    ${scheduleList()}</section>`;
}
function monthBudget(month){
  const {billFirst,billsPaid,billsDue,committed,purchases,leftCents,savedCents,actual}=month.payDate?fundedBudget(state,month):payBudget(state,month);
  const next=fundsNextMonth(state.settings);
  if(!committed&&!next&&!savedCents&&!actual)return '';
  const label=month.payDate&&!next?'Bills from '+pretty(billFirst):pretty(billFirst,{month:'long'})+' bills';
  return `${actual?`<div class="payline"><span>Actual take-home</span><strong>${money(actual.netCents)}</strong></div>`:''}
    ${billsPaid+billsDue||next?`<div class="payline">${click('billJump:'+billFirst,label+ico('right',14),'link','View bills for '+pretty(billFirst,{month:'long',year:'numeric'}))}<strong>${money(billsPaid+billsDue)}</strong></div>`:''}
    ${purchases?`<div class="payline"><span>${month.payDate?'Spending from '+pretty(month.payDate):'Other expenses'}</span><strong>${money(purchases)}</strong></div>`:''}
    ${savedCents?`<div class="payline"><span>Net savings</span><strong>${money(savedCents)}</strong></div>`:''}
    <div class="payline budget-left"><span>${savedCents?'Left after savings':'After bills &amp; expenses'}</span><strong class="${leftCents<0?'late':''}">${money(leftCents)}</strong></div>`;
}
function billDialog(content){
  pop.innerHTML=content;
  if(!pop.open)pop.showModal();
  pop.scrollTop=0;
}
function billEditor(date,id){
  const bill=id?billFor(id):null;
  const s=bill||{title:'',frequency:'monthly'};
  const canNotify=state.push||s.phone;
  billDialog(`<form id="billform" data-id="${id||''}" data-date="${date}">
    ${dialogHead(id?'Edit recurring bill':'Add recurring bill')}
    ${id?`<p class="hint">Applies from ${billDay(date)} onwards. Earlier payments stay unchanged.</p>`:''}
    <div class="fields">
      ${field('Bill name',input('title',s.title,'required maxlength="80" placeholder="e.g. Broadband"'),'wide')}
      ${field('Amount (£)',amount('amount',poundField(s.amount)))}
      ${field('Repeat',select('frequency',Object.entries(billFrequencies),s.frequency))}
      ${field(id?'Next due date':'First due date',dateInput(date))}
      ${field('End date (optional)',input('until',s.until||'','min="2000-01-01" max="2099-12-31"','date'))}
    </div>
    <label class="checkline end-month"><input type="checkbox" name="monthEnd" ${s.monthEnd?'checked':''}>Always use the last day of the month</label>
    <div class="bill-preview" aria-live="polite"></div>
    <label class="checkline"><input type="checkbox" name="directDebit" ${s.directDebit?'checked':''} aria-describedby="debit-hint">Direct Debit</label>
    <p class="hint" id="debit-hint">Automatically mark this bill as paid on each due date, without checking your bank or sending a phone alert.</p>
    <div class="bill-alert">
      <label class="checkline"><input type="checkbox" name="phone" ${s.phone?'checked':''} ${canNotify?'':'disabled'}>Alert my phone at 09:00 on the due date</label>
      <p class="hint">${state.push?'Only unpaid bills send a generic reminder. The name and amount stay on your planner.':'Set up ntfy on your planner server to receive phone alerts.'}</p>
    </div>
    ${formError}<div class="dialogfoot"><span></span>${click('close','Cancel','btn plain')}${saveBtn(id?'Save schedule':'Add bill')}</div>
  </form>`);
  const form=pop.querySelector('form');
  updateBillPreview(form);
  form.elements.title.focus();
}
function updateBillPreview(form){
  const {frequency,date,until,monthEnd,directDebit}=form.elements;
  form.querySelector('.bill-alert').hidden=directDebit.checked;
  const eligible=['monthly','quarterly'].includes(frequency.value);
  form.querySelector('.end-month').hidden=!eligible;
  if(!eligible)monthEnd.checked=false;
  const box=form.querySelector('.bill-preview');
  box.textContent='';
  if(!date.value||!date.validity.valid||date.value.length!==10)return;
  if(monthEnd.checked){
    if(date.value!==date.dataset.adjusted){
      date.dataset.chosen=date.value;
      date.dataset.adjusted=billMonthFor(date.value).last;
      date.value=date.dataset.adjusted;
    }
  }else if(date.dataset.chosen){
    if(date.value===date.dataset.adjusted)date.value=date.dataset.chosen;
    delete date.dataset.chosen;
    delete date.dataset.adjusted;
  }
  until.min=date.value;
  if(!until.validity.valid){box.textContent='Choose an end date on or after the first payment.';return;}
  const old=billFor(form.dataset.id);
  const keep=old&&old.frequency===frequency.value&&form.dataset.date===date.value&&!old.monthEnd;
  const sample={date:date.value,frequency:frequency.value,until:until.value||null,monthEnd:monthEnd.checked,
    anchorDay:keep?old.anchorDay:+date.value.slice(-2)};
  const dates=[];
  for(let d=date.value;d&&dates.length<3;d=nextBillDate(sample,addDays(d,1)))dates.push(billDay(d));
  box.innerHTML=`<strong>${dates.length===1?'Payment date':'Upcoming dates'}</strong><div>${dates.join(' · ')}</div>`;
}
function billDetails(id,date){
  const info=billOn(id,date),rule=billFor(id);
  if(!info)throw new RangeError('This bill has changed. Refresh and try again.');
  const paid=info.status==='paid',skip=info.status==='skipped',ref=id+':'+date;
  const mark=paid?'Mark unpaid':skip?'Restore payment':info.directDebit&&date>nowDay()?'Mark paid early':'Mark paid';
  const mainAction=skip&&info.directDebit?'billAuto:':paid||skip?'billDue:':'billPaid:';
  const future=paid?nextBillDate(rule,addDays(date,1)):date;
  const seriesRef=id+':'+future;
  const cadence=billFrequencies[rule.frequency]+(rule.monthEnd?' · Month end':'');
  let debitNote='ADHDone. marks payments paid on their due dates without checking your bank.';
  if(info.autoPaid)debitNote='Marked paid automatically on the due date. If the payment failed, mark it unpaid for this date only.';
  else if(skip)debitNote='This payment is skipped. Future payments stay automatic.';
  else if(!paid&&date<=nowDay())debitNote='You marked this payment unpaid. Future payments stay automatic.';
  billDialog(`${dialogHead(esc(info.title))}
    <p class="bill-meta">${billLabel(info)} · ${billDay(date)} · ${cadence}${rule.until?' · Ends '+billDay(rule.until):''}</p>
    <div class="total">${money(info.amount)}</div>
    ${info.directDebit?`<p class="debit-info">${ico('repeat',16)}Direct Debit</p>
      <p class="hint">${debitNote}</p>`:''}
    ${rule.phone?`<p class="hint">${ico('phone',14)} ${state.push?'09:00 alert on unpaid due dates':'Phone alerts disconnected'}</p>`:''}
    <div class="bill-options">
      ${click(mainAction+ref,ico(paid||skip?'repeat':'check',16)+mark,'btn primary')}
      ${!paid&&!skip?click('billSkip:'+ref,'Skip this payment','btn outline'):''}
    </div>
    ${info.directDebit&&info.status==='due'&&date<=nowDay()?click('billAuto:'+ref,ico('repeat',15)+'Restore automatic status','link'):''}
    ${!paid&&!skip?`<details class="single-bill"><summary>Change this payment’s amount</summary>
      <form id="billamount" data-id="${id}" data-date="${date}">
        ${field('Amount (£)',amount('amount',poundField(info.amount)))}${saveBtn('Save amount')}
      </form><p class="hint">Usual amount · ${money(rule.amount)}. Other payments stay the same.</p></details>`:''}
    ${future?`<div class="series-actions"><p>${paid?'From '+billDay(future):'This and future payments'}</p>
      ${click('billEdit:'+seriesRef,ico('edit',16)+'Edit schedule','link')}
      ${click('billStop:'+seriesRef,ico('close',16)+'Stop bill','link danger')}</div>`:'<p class="hint">Last scheduled payment.</p>'}
    ${formError}`);
}
function confirmBillStop(id,date){
  billDialog(`${dialogHead('Stop recurring bill?')}
    <p class="removal-text">Remove <strong>${esc(billFor(id).title)}</strong> from ${billDay(date)} onwards? Earlier payments stay in your history.</p>
    ${formError}<div class="dialogfoot"><span></span>${click('close','Cancel','btn plain')}${click('billEnd:'+id+':'+date,'Stop bill','btn destructive')}</div>`);
  pop.querySelector('.plain').focus();
}
async function billAction(act,key,date){
  if(act==='billAdd')return billEditor(key||nowDay());
  if(act==='billView')return billDetails(key,date);
  if(act==='billEdit')return billEditor(date,key);
  if(act==='billStop')return confirmBillStop(key,date);
  if(act==='billMonth'||act==='billJump'){
    const target=act==='billJump'?key:+key?billMonthFor(billMonth||nowDay(),+key).first:nowDay();
    if(target<'2000-01-01'||target>'2099-12-31')return;
    billMonth=target.slice(0,7)===nowDay().slice(0,7)?null:target;
    shell();
    if(act==='billJump'){
      const card=root.querySelector('#bills');
      card.scrollIntoView({block:'start'});
      card.querySelector('.cardtop button').focus({preventScroll:true});
    }
    return;
  }
  if(act==='billEnd')return change({type:'bill',action:'stop',id:key,date},'Bill stopped');
  const status={billPaid:'paid',billDue:'due',billSkip:'skipped',billAuto:'auto'}[act];
  if(status)return change({type:'bill',action:'status',id:key,date,data:{status}},
    {paid:'Marked paid',due:'Marked unpaid',skipped:'Payment skipped',auto:'Automatic status restored'}[status]);
}
function saveBill(form,v){
  const {id,date}=form.dataset;
  if(form.id==='billamount'){
    const value=pence(v.amount);
    return change({type:'bill',action:'amount',id,date,data:{amount:value===billFor(id).amount?null:value}},'Payment updated');
  }
  const data={title:v.title,date:v.date,amount:pence(v.amount),until:v.until||null,
    frequency:v.frequency,monthEnd:!!v.monthEnd,directDebit:!!v.directDebit,phone:!v.directDebit&&!!v.phone};
  return change({type:'bill',action:id?'edit':'add',id:id||undefined,date,data},id?'Bill updated':'Bill added');
}
function monthlyBreakdown(m,i){
  const stat=(label,n)=>`<div class="payline"><span>${label}</span><strong>${money(n)}</strong></div>`;
  return `<section class="card estimate">
  <h2>${pretty(m.payDate||m.first,{month:'long'})}${m.payDate?'<span class="paywhen">'+ico('calendar',14)+' Payday '+pretty(m.payDate)+'</span>':''}</h2>
  ${m.payDate?`<p class="payrange">${pretty(m.first)} – ${pretty(m.last)} · ${m.count} ${m.count===1?'entry':'entries'}</p>`:''}
  <small>Estimated take-home</small>
  <div class="total">${money(m.netCents)}</div>
  ${stat('Gross pay',m.grossCents)}
  ${monthBudget(m)}
  ${state.shifts.some(s=>s.holidaySource==='pending'&&s.date>=m.first&&s.date<=m.last)?'<p class="hint">Pending holiday pay is excluded. Add earlier shifts or enter a day rate.</p>':''}
  <details id="month-${i}"><summary>Show deductions</summary>${stat('Income tax',m.taxCents)}${stat('National Insurance',m.niCents)}</details>
  </section>`;
}
function moneyPage(){
  const fin=finances(state,nowDay(),offset);
  const {spent,expenses,billsPaid,billsDue,billFirst,leftCents,savedCents,actual,first,last}=fin.payDate?fundedBudget(state,fin):payBudget(state,fin,{byPeriod:true});
  const next=fundsNextMonth(state.settings);
  const months=payMonths();
  const outside=months[0].first<'2026-04-06'||months[1].last>'2027-04-05';
  return `${finance.money()}<div class="columns finance">${months.map(monthlyBreakdown).join('')}</div>
    ${outside?'<p class="hint late">These estimates use 2026/27 rates, including for dates outside that tax year.</p>':''}
    <div class="rotatools"><div class="actions">${click('new:expenses:'+periodDate(fin),ico('plus',16)+'Add expense','btn quiet')}${click('nav:shifts','Edit rota','btn outline')}${click('payDates',ico('calendar',16)+(state.settings.cycle==='payday'?'Edit pay dates':'Set pay dates'),'btn outline')}${click('nav:settings',ico('settings',16)+'Pay settings','link')}</div></div>
    ${billsCard()}
    <details class="fold" id="periodpay"><summary>Pay period &amp; spending</summary>${rangeBar(fin)}${fin.payDate?`<p class="payrange">Payday ${pretty(fin.payDate,{day:'numeric',month:'long',year:'numeric'})}</p>`:''}<div class="columns finance">${payCard(fin,true)}
    <section class="card"><div class="cardtop"><h2>Spending</h2>${click('new:expenses:'+periodDate(fin),ico('plus',17)+'Expense','link')}</div>
    <p class="faint">${next?'After '+pretty(billFirst,{month:'long'})+' bills &amp; spending':billsPaid+billsDue?'After bills &amp; expenses':'After recorded expenses'}</p><div class="total">${money(leftCents)}</div>
    ${fin.payDate?`<p class="hint">${pretty(first)} – ${pretty(last)} · ${actual?'Actual pay '+money(actual.netCents):'Estimated pay'}${savedCents?' · Net savings '+money(savedCents):''}</p>`:''}
    <p class="subtle">${money(spent)} spent${billsPaid?' including '+money(billsPaid)+' in paid bills':''}${billsDue?' · '+money(billsDue)+' still due':''}</p>
    ${expenses.length?expenses.sort(byDate).reverse().map(e=>`<button class="row expense" type="button" data-act="edit:expenses:${e.id}"><span class="rowtext"><strong>${esc(e.title)}</strong><small>${dayName(e.date)}</small></span><strong>${money(e.amount)}</strong>${ico('right',16)}</button>`).join(''):emptyBlock('wallet','No other expenses','Record individual purchases here.')}</section></div></details>
  <details class="fold notes" id="assumptions"><summary>How pay is estimated</summary>
  <p>${state.settings.cycle==='payday'?'This month and next month show the full pay due on each payday. A shift counts on the day it starts, including overnight work. The cutoff day is included. Pay period &amp; spending opens on the period you are working in today.':'The two monthly figures use each shift’s start date. When a pay period spans two months, each month gets its share of take-home pay based on gross earnings. Open Pay period &amp; spending for your full pay cycle.'}</p>
  <p>${next?'With payday on the last day, each pay covers the next calendar month’s bills.':'For custom paydays, bills are counted from one payday to the day before the next. Other monthly estimates use calendar months.'} Safe to spend counts purchases and savings from payday until the next payday. Paid bills count once, unpaid bills are set aside and skipped payments are excluded.</p>
  ${state.settings.cycle==='custom'&&![7,14,28].includes(state.settings.cycleDays)?'<p>For this custom interval, PAYE and NI thresholds are estimated in proportion to a 365-day year.</p>':''}
  ${fin.first<'2026-04-06'||fin.last>'2027-04-05'?'<p class="late">This period includes dates outside the 2026/27 tax year. The figures use 2026/27 rates.</p>':''}
  <p>${state.settings.cycle==='custom'?'Every '+state.settings.cycleDays+' days':cycles[state.settings.cycle]} · Tax code ${esc(state.settings.taxCode)} · NI category ${state.settings.ni}. Pay includes ${fin.worked} work shifts and ${fin.shifts.length-fin.worked} leave days, including future entries. The current settings apply to every period.</p>
  <p>Each estimate uses <a href="https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027" target="_blank" rel="noreferrer">2026/27 HMRC rates</a> independently. It excludes previous pay and tax, allowance tapering, pensions and student loans. Check your payslip for actual deductions.</p>
  ${jump('shifts','See shifts')}</details>`;
}


function calendarPage(){
  const date=calendarDay||nowDay(),month=date.slice(0,7);
  const start=monday(month+'-01');
  const dates=days(start,42);
  while(dates.at(-7).slice(0,7)>month)dates.splice(-7);
  const billDates=billsBetween(state,dates[0],dates.at(-1));
  const billDays=new Set(billDates.filter(b=>b.status!=='skipped').map(b=>b.date));
  const bills=billDates.filter(b=>b.date===date);
  const reminders=state.reminders.filter(r=>dated(r).date===date).sort(byTime);
  const shifts=state.shifts.filter(s=>s.date===date||(s.date===addDays(date,-1)&&s.end<s.start&&s.end!=='00:00')).sort(byDate);
  return `<div class="columns calgrid"><section class="card month">
    <div class="cardtop"><h2>${pretty(date,{month:'long',year:'numeric'})}</h2>
    <div class="actions">${click('month:-1',ico('left'),'icon','Previous month')}${click('day:'+nowDay(),'Today','link')}${click('month:1',ico('right'),'icon','Next month')}</div></div>
    <div class="monthgrid">${['M','T','W','T','F','S','S'].map(d=>'<span>'+d+'</span>').join('')}
    ${dates.map(d=>click('day:'+d,`<b>${+d.slice(-2)}</b>${symbols(d,billDays.has(d))}`,'day'+(d===date?' selected':d===nowDay()?' current':d.slice(0,7)!==month?' outside':''),pretty(d,{weekday:'long',day:'numeric',month:'long'}))).join('')}</div>
    <div class="legend"><i class="dot green"></i>Shift<i class="dot blue"></i>Leave<i class="dot orange"></i>Reminder<i class="dot bill-dot"></i>Bill</div></section>
    <section class="card schedule"><div class="cardtop"><h2>${pretty(date,{weekday:'long',day:'numeric',month:'long'})}</h2></div>
    ${state.settings.offDates?.includes(date)?'<p class="offday">Day off</p>':''}
    ${shifts.length||reminders.length||bills.length?shifts.map(s=>(s.date!==date?'<small>Continues from yesterday</small>':'')+shiftRow(s)).join('')+bills.map(billRow).join('')+reminders.map(r=>reminderRow(r,true)).join(''):state.settings.offDates?.includes(date)?'':emptyBlock('calendar','Nothing planned','Choose what to add below.')}
    <div class="actions">${addBtn('shifts','Shift',date)}${click('new:reminders:'+date,ico('plus',17)+'Reminder','btn outline')}${click('billAdd:'+date,ico('plus',17)+'Bill','btn outline')}</div></section></div>
    ${download('calendar')}`;
}
const field=(text,contents,cls='')=>`<label class="field ${cls}"><span>${text}</span>${contents}</label>`;
const input=(name,value='',attrs='',type='text')=>`<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}>`;
const dateInput=(value,name='date')=>input(name,value,'required min="2000-01-01" max="2099-12-31"','date');
const select=(name,pairs,value)=>`<select name="${name}">${opts(pairs,value)}</select>`;
const amount=(name,v,required=true)=>input(name,v,'step="0.01" inputmode="decimal" min="'+(name==='amount'?'0.01':'0')+'" max="'+(name==='amount'?1000000:100000)+'" '+(required?'required':'')+' placeholder="0.00"','number');
function rateFields(s){
  return field('Hourly rate (£)',amount('rate',s.rateCents?(s.rateCents/100).toFixed(2):'',s.rateCents!==0||'date' in s))+
    field('Unpaid break (min)',input('breakMinutes',s.breakMinutes,'min="0" max="1439" required inputmode="numeric"','number'));
}
const formError='<p class="error" role="alert"></p>';
const saveBtn=label=>`<button type="submit" class="btn primary">${label}</button>`;
const poundField=v=>Number.isInteger(v)?(v/100).toFixed(2):'';
const pence=v=>v===''||v==null?null:Math.round(Number(v)*100);
function ordinal(n){
  return n+([11,12,13].includes(n)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th'));
}
function payDateFields(s){
  const days=Array.from({length:31},(_,i)=>[i+1,ordinal(i+1)]);
  const dates=[...days.slice(0,30),[31,'Last day']];
  const end=s.cutoffDay||defaults.cutoffDay;
  return `<div class="paydates wide" ${s.cycle!=='payday'?'hidden':''}>
    <div class="fields">
      ${field('Starts on',select('periodStart',days,end%31+1))}
      ${field('Cutoff · inclusive',select('cutoffDay',dates,end))}
      ${field('Payday',select('payDay',dates,s.payDay||defaults.payDay),'wide')}
    </div>
    <p class="hint">Start and cutoff move together so every shift counts once. Short months use their last day.</p>
    <div class="paypreview" aria-live="polite">${payDatePreview({...s,cycle:'payday',cutoffDay:end,payDay:s.payDay||defaults.payDay})}</div>
  </div>`;
}
function payDatePreview(s){
  const show=d=>pretty(d,{day:'numeric',month:'short'});
  return [0,1].map(i=>{
    const {first,last,payDate}=payPeriodForMonth(nowDay(),s,i);
    return `<div><span>${show(first)} – ${show(last)}</span><b>Paid ${show(payDate)}</b></div>`;
  }).join('')+`<small>${s.payDay<s.cutoffDay?'Paid the month after cutoff.':'Paid in the cutoff month.'} Dates follow the calendar, including weekends.${fundsNextMonth(s)?' Each payday covers the following month’s bills.':''}</small>`;
}
function updatePayDates(form,changed){
  const {periodStart,cutoffDay,payDay}=form.elements;
  if(changed==='periodStart')cutoffDay.value=Number(periodStart.value)-1||31;
  else if(changed==='cutoffDay')periodStart.value=Number(cutoffDay.value)%31+1;
  form.querySelector('.paypreview').innerHTML=payDatePreview({cycle:'payday',cutoffDay:+cutoffDay.value,payDay:+payDay.value});
}
function editPayDates(){
  const s=state.settings;
  pop.innerHTML=`<form id="payDates">${dialogHead('Monthly pay dates')}
    ${payDateFields({...s,cycle:'payday'})}
    ${s.cycle==='payday'?'':'<p class="hint">Saving switches your pay cycle to Custom monthly dates.</p>'}
    ${formError}<div class="dialogfoot"><span></span>${click('close','Cancel','btn plain')}${saveBtn('Save pay dates')}</div></form>`;
  pop.showModal();
}
function cycleHint(settings){
  try{
    const {first,last}=periodFor(nowDay(),settings);
    return 'Current pay period · '+pretty(first,{day:'numeric',month:'short',year:'numeric'})+' – '+pretty(last,{day:'numeric',month:'short',year:'numeric'});
  }catch{return 'Enter a valid pay period.'}
}
function sspHint(form,apply=false){
  const avg=pence(form.elements.average.value), days=+form.elements.qualifyingDays.value;
  const target=form.querySelector('.ssp-suggestion');
  target.textContent='';
  if(avg===null||!form.elements.average.validity.valid||!form.elements.qualifyingDays.validity.valid)return;
  const suggested=dailySSP(avg,days);
  target.innerHTML=`<span>Estimated day rate <b>${money(suggested)}</b></span>${click('useSSP','Use this rate','link')}`;
  if(apply)form.elements.sspRate.value=poundField(suggested);
}
function holidayToggle(enabled,label){
  return `<label class="checkline holiday-toggle wide"><input name="autoHoliday" type="checkbox" ${enabled?'checked':''}>${label}</label>`;
}
const holidayRateLabel=auto=>auto?'Fallback per day (£)':'Holiday per day (£)';
function holidayDefaults(name,needsRate=false){
  const s=state.settings;
  return `${holidayToggle(s.autoHoliday,'Calculate new holidays from shifts')}
    <div class="holiday-estimate calc wide" aria-live="polite" ${s.autoHoliday?'':'hidden'}>${holidaySummary(draftRates()(nowDay()),s.holidayCents)}</div>
    ${field(holidayRateLabel(s.autoHoliday),amount(name,poundField(s.holidayCents),needsRate&&!s.autoHoliday),'holiday-default')}`;
}
function updateHolidayDefaults(form){
  const enabled=form.elements.autoHoliday.checked,field=form.querySelector('.holiday-default');
  field.querySelector('span').textContent=holidayRateLabel(enabled);
  const amount=field.querySelector('input'),box=form.querySelector('.holiday-estimate');
  amount.required=form.dataset.needsRate==='true'&&!enabled;
  box.hidden=!enabled;
  if(enabled)box.innerHTML=holidaySummary(draftRates()(nowDay()),amount.validity.valid?pence(amount.value):null);
}
function settingsPage(){
  const s=state.settings,other=!taxCodes.some(([c])=>c===s.taxCode);
  return `<form id="settings" class="columns settings"><div class="card">
    <h2>Personal settings</h2>
    <div class="fields">
    ${field('First name',input('name',s.name,'maxlength="30" placeholder="Optional" autocomplete="given-name"'))}
    ${field('Clock',select('zone',[['Etc/GMT','GMT all year'],['Europe/London','UK local (GMT / BST)']],s.zone))}
    </div><h2 class="subhead">Pay period &amp; tax</h2><div class="fields">
    ${field('Tax code',select('taxList',[...taxCodes.map(([k,v])=>[k,k+' · '+v.replace('Standard · England and Northern Ireland','England / NI').replace('Standard · ','')]),['other','Enter my own code…']],other?'other':s.taxCode),'wide')}
    <div class="wide custom" ${other?'':'hidden'}>${field('Code on your payslip',input('taxCode',other?s.taxCode:'','maxlength="20" placeholder="e.g. 1100L or K475"'))}</div>
    ${field('NI category',select('ni',niCategories.map(([k,v])=>[k,k+' · '+v]),s.ni))}
    ${field('Pay cycle',select('cycle',Object.entries(cycles),s.cycle))}
    ${payDateFields(s)}
    <div class="wide anchor" ${['monthly','payday'].includes(s.cycle)?'hidden':''}>${field('First day of a known pay period',dateInput(s.anchor,'anchor'))}</div>
    <div class="wide monthstart" ${s.cycle!=='monthly'?'hidden':''}>${field('Start day of each month',select('monthStart',Array.from({length:31},(_,i)=>[i+1,i===0?'1 · Calendar month':String(i+1)]),s.monthStart))}</div>
    <div class="wide interval" ${s.cycle!=='custom'?'hidden':''}>${field('Number of days per cycle',input('cycleDays',s.cycleDays,'min="1" max="366" required inputmode="numeric"','number'))}</div>
    </div>
    <div class="cyclehint" ${s.cycle==='payday'?'hidden':''}>${cycleHint(s)}</div>
    <p class="hint">Use the code and NI letter on your payslip. Pay settings apply to all estimates. Short months use their last day if needed.</p>
    <h2 class="subhead">Shift defaults</h2>
    <div class="fields">${rateFields(s)}
    ${field('Apply break at or above (hours)',input('breakHours',s.breakAfterMinutes/60,'min="0" max="24" step="0.25" required inputmode="decimal"','number'),'wide')}
    ${field('Contracted hours / week',input('contractHours',s.contractMinutes==null?'':s.contractMinutes/60,'min="0" max="168" step="any" placeholder="Optional" inputmode="decimal"','number'))}
    ${field('Commute (minutes)',input('commuteMinutes',s.commuteMinutes??30,'min="0" max="1440" required inputmode="numeric"','number'))}</div>
    <p class="hint">A 5-hour threshold includes shifts lasting exactly 5 hours. Set break minutes to 0 to switch it off, or override the break on any day.</p>
    <p class="hint">Enter 0 for a zero-hours contract. Choose “Leave for work” on a shift or preset for a reminder when it’s time to set off.</p>
    <h2 class="subhead">Paid leave</h2>
    <div class="fields">
    ${field('Holiday days per year',input('leaveDays',s.leaveDays??'','min="0" max="366" step="0.01" placeholder="Optional" inputmode="decimal"','number'))}
    ${field('Leave year starts',dateInput(s.leaveStart||nowDay().slice(0,4)+'-01-01','leaveStart'))}</div>
    <p class="hint">Enter your agreed allowance to track it on the rota. The start date repeats each year. Each holiday entry uses one day, including future bookings.</p>
    <div class="fields">${holidayDefaults('holidayRate')}
    ${field('SSP per day (£)',amount('sspRate',poundField(s.sspCents),false))}</div>
    <p class="hint">The optional fallback covers dates with no earlier shifts. You can override any day on the rota.</p>
    <details class="ssptool"><summary>How holiday pay is estimated</summary>
    <p class="hint">For each holiday, we divide gross shift pay after unpaid breaks by the number of days worked. Split shifts count as one day. Overnight shifts count on their start date.</p>
    <p class="hint">We use up to 52 paid Sunday–Saturday weeks from the last 104. We skip weeks without work, holidays and SSP. During your first week we use finished shifts provisionally.</p>
    <p class="hint">Future estimates update as you work. Your employer may count other pay or calculate a day differently. <a href="https://www.gov.uk/holiday-entitlement-rights/holiday-pay" rel="noreferrer" target="_blank">UK holiday pay guide</a></p></details>
    <details class="ssptool"><summary>Estimate my SSP daily rate</summary>
    <div class="fields">${field('Avg. weekly pay (£)',amount('average',poundField(s.averageCents),false))}
    ${field('Qualifying days / week',select('qualifyingDays',Array.from({length:7},(_,i)=>[i+1,String(i+1)]),s.qualifyingDays))}</div>
    <div class="ssp-suggestion"></div>
    <p class="hint">For an eligible day in 2026/27, use the lower of 80% of average weekly earnings and £123.25, divided by qualifying days. Weekly rounding can differ. <a href="https://www.gov.uk/guidance/statutory-sick-pay-manually-calculate-your-employees-payments" rel="noreferrer" target="_blank">HMRC guide</a></p></details>
    ${formError}<div class="actions">${saveBtn('Save settings')}<a href="https://www.gov.uk/tax-codes/what-your-tax-code-means" target="_blank" rel="noreferrer">Tax code guide</a></div>
    </div><div class="stack"><section class="card notes"><h2>Appearance</h2>
    ${field('Theme on this device',select('themeChoice',[['dark','Dark'],['light','Light'],['auto','Follow device']],savedTheme()||'dark'))}
    <p class="hint">On iPhone, open ADHDone. in Safari on your home Wi-Fi. Tap Share → Add to Home Screen. Turn on Open as Web App and tap Add. The planner still needs access to your NAS.</p></section>
    <section class="card notes"><h2>Phone reminders</h2>
    <p class="statusline"><i class="dot ${state.push?'green':'orange'}"></i> ${state.push?'ntfy configured':'In-app reminders only'}</p>
    <p>${state.push?'Select “Alert my phone” when adding a reminder. In the ntfy iPhone app, subscribe on ntfy.sh using the secret topic from planner.env.':'Set NTFY_TOPIC in planner.env to a new random 32-character code, then redeploy the Docker project.'}</p>
    <p>${preview?'Phone alerts are unavailable in this sample.':'Your NAS sends only “A reminder is due.” to ntfy.sh. Keep the topic secret. Anyone who knows it can read and send alerts.'}</p>
    ${state.push&&!preview?click('tools:test','Send test notification','btn quiet')+'<p id="test-status" role="status"></p>':''}
    </section><section class="card notes"><h2>Your data</h2>
    <p>${preview?'Sample data resets on reload. The NAS version saves your changes.':'Your planner is stored on this server. Downloads include private information.'}</p>
    <div class="footlinks">${download('shifts')}${download('calendar')}</div>
    ${preview?'':`<p>Automatic backups keep the latest 14 days on this NAS. You can also save five manual copies.</p>
      ${click('tools:backups',ico('download',17)+'Back up or restore','btn quiet')}`}</section>
    ${!preview?click('logout',ico('logout',17)+'Sign out','btn outline') :''}</div></form>`;
}
function repeatFields(existing,reminder){
  if(reminder){
    const choices=[[1,'Daily'],[7,'Weekly'],[14,'Fortnightly'],[28,'Every 4 weeks'],['monthly','Monthly']];
    if(existing){
      const rule=state.settings.reminderPlans?.find(p=>p.id===existing.series);
      if(rule)return `<div class="fields repeat">${field('Change',select('scope',[['single','This reminder'],['future','This and future reminders']],'single'))}
        <div class="future-repeat" hidden>${field('Repeat',select('every',choices,rule.every))}</div></div>
        <p class="hint">Repeats ${choices.find(([key])=>key===rule.every)[1].toLowerCase()} until stopped. Use Delete to stop the series.</p>`;
    }else return `<div class="fields repeat">${field('Repeat',select('every',[[0,'Once'],...choices],0))}
      <div class="repeat-end" hidden>${field('Ends',select('ends',[['never','Until I stop it'],['count','After a set number']],'never'))}</div>
      <div class="copies" hidden>${field('Total entries',input('copies',4,'min="2" max="52" disabled required','number'))}</div></div>`;
  }
  if(existing)return existing.series?'<p class="hint">Changes apply only to this entry.</p>':'';
  return `<div class="fields repeat">${field('Repeat',select('every',[[0,'Once'],[1,'Daily'],[7,'Weekly'],[14,'Fortnightly'],[28,'Every 4 weeks']],0))}<div class="copies" hidden>${field('Total entries',input('copies',4,'min="2" max="52" required','number'))}</div></div>`;
}
function dialogHead(title){
  return `<div class="cardtop"><h2 id="dialogtitle">${title}</h2>${click('close',ico('close'),'icon','Close')}</div>`;
}
function editor(collection,id,date){
  const record=state[collection].find(x=>x.id===id);
  const isShift=collection==='shifts',rem=collection==='reminders';
  const next=Math.ceil((Date.now()+10*60000)/900000)*900000;
  const defaultDate=date||((page==='calendar'&&calendarDay)||
    (offset&&['money','shifts'].includes(page)&&!rem?periodFor(nowDay(),state.settings,offset).first:null)||
    (rem?dateInZone(next,state.settings.zone):nowDay()));
  const s=record?rem?{...record,...dated(record)}:record:
    {...state.settings,title:isShift?'Work shift':'',date:defaultDate,start:'09:00',end:'17:00',time:clock(next),category:'Personal'};
  if(isShift)return dayEditor(record||initialDay(defaultDate));
  const title=field(rem?'Remind me to':isShift?'Shift name':'Expense name',input('title',s.title,'required maxlength="80" placeholder="'+(rem?'e.g. Book dentist appointment':isShift?'e.g. Night shift':'e.g. Groceries')+'"'),'wide');
  const timeField=(key,t)=>field(t,input(key,s[key],'required','time'));
  const dateField=field('Date',dateInput(s.date),isShift?'wide':'');
  let fields='';
  if(rem)fields=`<div class="fields">${title}${field('Note (optional)',input('note',s.note,'maxlength="240" placeholder="e.g. Keys, lunch and your staff pass"'),'wide')}${dateField}${timeField('time','Time')}${field('Category',select('category',groups.map(g=>[g,g]),s.category),'wide')}</div>
    <label class="checkline"><input type="checkbox" name="sms" ${s.sms?'checked':''} ${state.push||s.sms?'':'disabled'}> Alert my phone</label>
    ${state.push?'':'<p class="hint">Set the ntfy topic in planner.env and redeploy to enable phone alerts.</p>'}
    ${record?.shiftId?'<p class="hint">Saving this reminder separately or snoozing it will unlink it from the shift.</p>':''}
    ${record?.done?'<p class="hint">Changing the date or time reopens this reminder.</p>':''}`;
  if(collection==='expenses')fields=`<div class="fields">${title}${dateField}${field('Amount (£)',amount('amount',s.amount?(s.amount/100).toFixed(2):''))}
    ${field('Category',select('category',expenseCategories.map(c=>[c,c]),s.category||'Other'),'wide')}</div>`;
  pop.innerHTML=`<form id="entry" data-kind="${collection}" data-id="${id||''}">${dialogHead((record?'Edit ':'Add ')+kinds[collection])}${fields}
    ${repeatFields(record,rem)}${rem&&record&&!record.done?click('tools:snooze:'+id,ico('clock',15)+'Snooze','link'):''}
    ${formError}<div class="dialogfoot">${record?click('remove:'+collection+':'+id,ico('trash',18),'icon danger','Delete '+kinds[collection]):''}
    <span></span>${click('close','Cancel','btn plain')}${saveBtn(record?'Save changes':'Add '+kinds[collection])}</div></form>`;
  if(!pop.open)pop.showModal();
  pop.querySelector('[name=title]').focus();

}
function entryValues(form) {
  if(form.dataset.kind==='shifts')return singleValues(form);
  const val=Object.fromEntries(new FormData(form));
  const every=val.every==='monthly'?'monthly':Number(val.every||0);
  const data={title:val.title,date:val.date,every,copies:every&&val.copies?+val.copies:1};
  if(form.dataset.kind==='reminders')Object.assign(data,{note:val.note,time:val.time,category:val.category,sms:!!val.sms,
    forever:!!every&&(val.ends==='never'||val.scope==='future')});
  if(form.dataset.kind==='expenses')Object.assign(data,{amount:Math.round(+val.amount*100),category:val.category});
  return data;
}
const payTypes=[['work','Work'],['holiday','Holiday'],['ssp','SSP']];
const typeNames={work:'Work shift',holiday:'Holiday pay',ssp:'Statutory sick pay'};
const typeLabel=k=>k==='ssp'?'SSP':'Holiday pay';
const autoEnabled=row=>row.autoBreak===true||row.autoBreak===1;
function initialDay(date,kind='work'){
  const s=state.settings;
  return {kind,date,title:typeNames[kind],start:'09:00',end:'17:00',rateCents:s.rateCents||null,
    autoBreak:true,breakMinutes:s.breakMinutes,autoHoliday:kind==='holiday'&&s.autoHoliday,leaveCents:kind==='ssp'?s.sspCents:s.holidayCents};
}
function scopeToggle(weekly){
  return `<div class="tabs scope">${click('scope:day','One day','tab'+(weekly?'':' selected'))}${click('scope:week','Whole week','tab'+(weekly?' selected':''))}</div>`;
}
function dayEditor(source){
  const s={...source,kind:source.kind||'work'},work=workDay(s);
  const linked=s.id?state.reminders.find(r=>r.shiftId===s.id):null;
  const reminder=s.alertMinutes??(linked?.commute?'commute':linked?.leadMinutes??-1);
  const phone=s.sms??linked?.sms;
  pop.innerHTML=`<form id="entry" data-kind="shifts" data-id="${s.id||''}">${dialogHead(s.id?'Edit shift':'Add shift')}
  ${scopeToggle(false)}
  <div class="fields">
   ${field('Date',dateInput(s.date))}${field('Pay type',select('kind',payTypes,s.kind))}
   ${work?field('Shift name',input('title',s.title,'required maxlength="80"'),'wide')+field('Start time',input('start',s.start,'required','time'))+
     field('End time',input('end',s.end,'required','time'))+
     field('Hourly rate (£)',amount('rate',poundField(s.rateCents)))+field('Unpaid break (min)',input('breakMinutes',s.breakMinutes,'required min="0" max="1439" inputmode="numeric"','number'))+premiumFields(s):
     input('title',s.title,'','hidden')+(s.kind==='holiday'?holidayToggle(usesAverage(s),'Use my shift average'):'')+
     field(typeLabel(s.kind)+' for this day (£)',amount('leave',poundField(usesAverage(s)&&s.holidaySource==='pending'?null:s.leaveCents)),'wide manual-leave')}
  </div>
  ${work?`<label class="checkline auto"><input name="autoBreak" type="checkbox" ${autoEnabled(s)?'checked':''}>Auto break · ${state.settings.breakMinutes} min at ${hours(state.settings.breakAfterMinutes)} or more</label>`:
    s.kind==='ssp'?'<p class="hint">Enter the gross amount, or estimate it in Settings → Paid leave.</p>':
    '<p class="hint holiday-note"></p>'}
  <div class="calc" aria-live="polite"></div>
  <div class="fields repeatblock">
  ${work?shiftAlarm(reminder,phone):''}
  ${s.id?'':field('Repeat',select('every',[[0,'Once'],[1,'Daily'],[7,'Weekly'],[14,'Fortnightly'],[28,'Every 4 weeks']],s.every||0))}
  ${s.id?'':`<div class="copies" ${s.every?'':'hidden'}>${field('Total entries',input('copies',s.copies>1?s.copies:4,'min="2" max="52" required','number'))}</div>`}
  </div>
  ${s.series?'<p class="hint">Changes apply only to this entry.</p>':''}
  ${formError}<div class="dialogfoot">${s.id?click('remove:shifts:'+s.id,ico('trash',18),'icon danger','Delete shift'):''}<span></span>
   ${click('close','Cancel','btn plain')}${saveBtn(s.id?'Save changes':work?'Add shift':'Add leave')}</div></form>`;
  if(!pop.open)pop.showModal();
  pop.scrollTop=0;
  calcPreview(pop.querySelector('form'));
}
function singleValues(form){
  const v=Object.fromEntries(new FormData(form));
  const data={date:v.date,kind:v.kind,title:v.title||typeNames[v.kind],every:+v.every||0,copies:+v.every?+v.copies:1};
  if(!workDay(data))return {...data,autoHoliday:v.kind==='holiday'&&!!v.autoHoliday,leaveCents:pence(v.leave)};
  return {...data,...shiftExtras(v),start:v.start,end:v.end,breakMinutes:+v.breakMinutes,rateCents:pence(v.rate),autoBreak:!!v.autoBreak};
}
function updateDayKind(form){
  const current=singleValues(form);
  const next=initialDay(current.date,current.kind);
  const saved=state.shifts.find(s=>s.id===form.dataset.id);
  if(saved?.kind===next.kind)Object.assign(next,saved,{date:current.date});
  dayEditor({...next,id:form.dataset.id,series:saved?.series,every:current.every,copies:current.copies});
}
function calcPreview(form){
  const box=form.querySelector('.calc');
  if(!box)return;
  try {
    const toggle=form.elements.autoHoliday;
    if(toggle){
      form.querySelector('.manual-leave').hidden=form.elements.leave.disabled=toggle.checked;
      form.querySelector('.holiday-note').textContent=toggle.checked?
        'Each date updates from earlier shifts. Untick to enter a fixed amount.':'Enter the gross pay for this day. It will stay fixed.';
    }
    const data=singleValues(form);
    if(usesAverage(data)){
      const rate=draftRates([{...data,id:form.dataset.id}])(data.date);
      box.innerHTML=holidaySummary(rate,state.settings.holidayCents);
      return;
    }
    if(data.autoBreak){
      data.breakMinutes=suggestedBreak(data,state.settings);
      form.elements.breakMinutes.value=data.breakMinutes;
    }
    const t=calculateShift({...data,rateCents:data.rateCents??0,leaveCents:data.leaveCents??0},state.settings);
    const noRate=workDay(data)?data.rateCents==null:data.leaveCents==null;
    box.innerHTML=`<span>${workDay(data)?(t.overnight?ico('moon',15)+' Overnight · ':'')+hours(t.paidMinutes)+' paid':typeLabel(data.kind)}</span><strong>${noRate?'Enter a rate':money(t.grossCents)+' gross'}</strong>`;
  }catch(e){box.textContent=e.message}
}

let weekRows=[],focusDate='';
pop.addEventListener('close',()=>{
  if(!pop.open){pop.replaceChildren();weekRows=[];focusDate='';}
});
function weekEditor(date,draft=null){
  const first=monday(date),last=addDays(first,6);
  focusDate=date;
  weekRows=days(first,7).map(d=>{
    const saved=state.shifts.filter(x=>x.date===d);
    const row={...initialDay(d),kind:state.settings.offDates?.includes(d)?'off':'empty',date:d,changed:false};
    if(saved.length>1)return {...row,kind:'multi',saved};
    if(saved.length===1)Object.assign(row,saved[0],{kind:saved[0].kind||'work'});
    if(rotaChanges[d]){
      const edit=rotaChanges[d];
      if(edit.off!==undefined)Object.assign(row,{kind:edit.off?'off':'empty',changed:true});
      else Object.assign(row,edit,{changed:true});
    }
    if(draft&&date===d&&(!saved.length||saved[0].id===draft.id))Object.assign(row,draft,{changed:true});
    return row;
  });
  pop.innerHTML=`<form id="weekform" data-start="${first}">${dialogHead('Weekly rota')}
   <div class="weektools">${scopeToggle(true)}<div class="weekmove">
    ${click('stepweek:-1',ico('left',17),'icon','Previous week')}
    <label class="datejump">${ico('calendar',17)} ${pretty(first)} – ${pretty(last,{day:'numeric',month:'short',year:'numeric'})}${input('weekjump',first,'aria-label="Choose a date in the week"','date')}</label>
    ${click('stepweek:1',ico('right',17),'icon','Next week')}</div></div>
   <div class="weekintro"><p>Breaks apply from ${hours(state.settings.breakAfterMinutes)}. Edit minutes to override.</p>
    <div class="actions">${click('copyweek','Copy previous week','link')}${click('fillwork','Fill empty weekdays','link')}</div></div>
   <p class="copyresult" role="status"></p>
   <div class="rotalabels"><span>Day</span><span>Type</span><span>Start</span><span>End</span><span>£ / hour</span><span>Break (min)</span><span>Gross</span><span></span></div>
   <div class="rotalist">${weekRows.map(rotaRow).join('')}</div>
   <div class="calc weekcalc" aria-live="polite"></div>${formError}
   <div class="dialogfoot">${click('close','Cancel','btn plain')}${saveBtn('Save week')}</div></form>`;
  if(!pop.open)pop.showModal();
  pop.scrollTop=0;
  weekTotals();
}
function rotaRow(r,i){
  const day=pretty(r.date,{weekday:'short'}),d=`<div class="rotaday">${day} <small>${+r.date.slice(-2)}</small></div>`;
  if(r.kind==='multi')return `<div class="rotarow multi" data-index="${i}">${d}<small>${r.saved.length} saved shifts · Edit these separately in the shift log.</small></div>`;
  const kind=field(day+' pay type',select('kind',[['empty','Empty'],['off','Day off'],...payTypes],r.kind),'rotatype');
  const price=(name,value,label,cls)=>field(label,amount(name,poundField(value)),cls);
  const copy=i===6?'':click('copyday:'+i,ico('down',18),'icon copyday','Copy '+day+' to the next day');
  const time=(n,t)=>field(t,input(n,r[n],'required','time'),'rt'+n);
  let slots='';
  if(r.kind==='work'){
    slots=time('start','Start')+time('end','End')+price('rate',r.rateCents,'£ / hour','rtrate')+
      field('Break (min)',input('breakMinutes',r.breakMinutes,'min="0" max="1439" required inputmode="numeric"','number'),'rtbreak');
  }else if(r.kind==='holiday'){
    const mode=select('holidayMode',[['auto','Shift average'],['manual','Fixed rate']],usesAverage(r)?'auto':'manual');
    slots=`<div class="rtleave holiday-controls">${field(day+' holiday pay',mode)}
      ${usesAverage(r)?'<small class="holiday-sample"></small>':price('leave',r.leaveCents,'Gross (£)','')}</div>`;
  }else if(r.kind==='ssp')slots=price('leave',r.leaveCents,typeLabel(r.kind)+' (£)','rtleave');
  const linked=r.id?state.reminders.find(a=>a.shiftId===r.id):null;
  const mode=r.alertMinutes??(linked?.commute?'commute':linked?.leadMinutes??-1);
  const extras=r.kind==='work'?`<details class="weekextras wide"><summary>Overtime &amp; reminder<span></span></summary>
    <div class="fields">${premiumInputs(r)}${shiftAlarm(mode,r.sms??linked?.sms)}</div></details>`:'';
  return `<div class="rotarow ${r.kind}" data-index="${i}">${d}${kind}${slots||`<small class="offnote">${r.id?'Will remove this entry':r.kind==='off'?'Day off':'No shift'}</small>`}
    <div class="rowtotal"></div>${r.kind==='empty'?'':copy}${extras}</div>`;
}
function weekTotals(){
  const form=pop.querySelector('#weekform');
  const rates=draftRates(weekRows.filter(r=>r.changed));
  let gross=0,paid=0,work=0,leave=0,missing=0;
  for(const [i,r] of weekRows.entries()){
    if(r.kind==='off'||r.kind==='empty')continue;
    const box=form.querySelector('[data-index="'+i+'"]');
    if(r.kind==='work'){
      const option=box.querySelector('[name="alertMinutes"]');
      box.querySelector('.weekextras summary span').textContent=premiumLabel(r)+(option.value==='-1'?'':' · '+option.selectedOptions[0].text);
    }
    for(const item of r.saved||[r]){
      try{
        if(item.changed&&workDay(item)&&item.autoBreak){
          item.breakMinutes=suggestedBreak(item,state.settings);
          box.querySelector('[name=breakMinutes]').value=item.breakMinutes;
        }
        const priced=previewLeave(item,rates);
        if(!r.saved&&usesAverage(item))box.querySelector('.holiday-sample').textContent=sampleSize(rates(item.date));
        const t=calculateShift(priced,state.settings);
        gross+=t.grossCents;
        paid+=t.paidMinutes;
        workDay(item)?work++:leave++;
        if(!r.saved)box.querySelector('.rowtotal').innerHTML=`<strong>${usesAverage(r)&&priced.holidaySource==='pending'?'Pending':money(t.grossCents)}</strong><small>${workDay(r)?(t.overnight?'+1 day · ':'')+hours(t.paidMinutes):usesAverage(r)?(priced.holidaySource==='fallback'?'Fallback':'Auto'):'Leave'}</small>`;
      }catch{
        missing++;
        if(!r.saved)box.querySelector('.rowtotal').textContent='—';
      }
    }
  }
  form.querySelector('.weekcalc').innerHTML=`<span>${work} shift${work===1?'':'s'} · ${hours(paid)} paid${leave?' · '+leave+' leave day'+(leave===1?'':'s'):''}</span><strong>${missing?'Check daily entries':money(gross)+' gross'}</strong>`;
}
function setDay(i,r){
  weekRows[i]=r;
  pop.querySelector('[data-index="'+i+'"]').outerHTML=rotaRow(r,i);
}
function changeDay(el){
  const box=el.closest('.rotarow'),i=+box.dataset.index,r=weekRows[i];
  if(el.name==='kind'){
    const original=state.shifts.find(s=>s.id===r.id);
    const base=original&&original.kind===el.value?original:initialDay(r.date,el.value);
    setDay(i,{...base,kind:el.value,id:r.id,changed:true});
  }else if(el.name==='holidayMode'){
    const {holidaySource,...draft}=r;
    if(usesAverage(r)&&holidaySource==='pending')draft.leaveCents=null;
    setDay(i,{...draft,autoHoliday:el.value==='auto',changed:true});
  }else{
    if(el.name==='breakMinutes'){r.autoBreak=false;r.breakMinutes=+el.value;}
    else if(el.name==='rate')r.rateCents=pence(el.value);
    else if(el.name==='multiplier')r.ratePercent=Math.round(Number(el.value)*100);
    else if(el.name==='afterHours')r.premiumAfter=Math.round(Number(el.value)*60);
    else if(el.name==='alertMinutes'||el.name==='sms'){
      r.alertMinutes=alarmValue(box.querySelector('[name=alertMinutes]').value);
      const phone=box.querySelector('[name=sms]');
      r.sms=r.alertMinutes!==-1&&phone.checked;
      box.querySelector('.alertphone').hidden=r.alertMinutes===-1||(!state.push&&!phone.checked);
    }
    else if(el.name==='leave')r.leaveCents=pence(el.value);
    else if(['start','end'].includes(el.name))r[el.name]=el.value;
    r.changed=true;
  }
  weekTotals();
}
function copiedDay(source,target){
  const {alertMinutes,sms,...data}=source;
  const copy={...data,date:target.date,id:target.id,changed:true};
  if(copy.kind!=='work')return copy;
  const linked=source.id?state.reminders.find(r=>r.shiftId===source.id):null;
  const mode=alertMinutes??(linked?.commute?'commute':linked?.leadMinutes);
  const phone=!!(sms??linked?.sms);
  const alert=automaticAlert(copy,{alertMinutes:mode,sms:phone&&state.push},state.settings);
  if(alert.alertMinutes===-1||phone&&!state.push)
    pop.querySelector('.copyresult').textContent='Some alerts were past or disconnected.';
  return {...copy,...alert};
}
function copyDay(i){
  const source=weekRows[i],target=weekRows[i+1];
  if(target.kind==='multi')throw new RangeError('Edit that day in the shift log.');
  if(target.kind!=='empty'&&!confirm('Replace the next day’s entry in this draft?'))return;
  setDay(i+1,copiedDay(source,target));
  weekTotals();
}
function fillWeekdays(){
  const base=weekRows.find(r=>r.kind==='work')||initialDay(focusDate);
  for(let i=0;i<5;i++){
    const r=weekRows[i];
    if(r.kind==='empty'&&!r.id)setDay(i,copiedDay(base,r));
  }
  weekTotals();
}
function moveWeek(date){
  if(!date)return;
  if(weekRows.some(d=>d.changed)&&!confirm('Discard unsaved changes and open another week?')){
    pop.querySelector('[name=weekjump]').value=weekRows[0].date;
    return;
  }
  if(dirtyRota()){resetRota();shell();}
  weekEditor(date);
}
function switchScope(tab){
  if(tab==='week'&&pop.querySelector('#entry')){
    const form=pop.querySelector('form'), draft=singleValues(form);
    if(!form.elements.date.reportValidity())return;
    if(form.dataset.id&&state.shifts.find(r=>r.id===form.dataset.id)?.date!==draft.date)throw new RangeError('Save the new date before changing to a week.');
    if(state.shifts.some(s=>s.date===draft.date&&s.id!==form.dataset.id))
      throw new RangeError('This day already has another shift. Save this entry individually to keep both shifts.');
    if(draft.copies>1&&!confirm('Use just this day in the weekly draft and drop the repeat?'))return;
    weekEditor(draft.date,{...draft,id:form.dataset.id||undefined});
  }else if(tab==='day'&&pop.querySelector('#weekform')){
    const day=weekRows.find(r=>r.date===focusDate);
    if(weekRows.some(r=>r.changed&&r!==day)&&!confirm('Keep only the selected day and discard the other unsaved changes?'))return;
    if(dirtyRota()){resetRota();shell();}
    dayEditor(['off','empty','multi'].includes(day.kind)?initialDay(day.date):day);
  }
}
async function saveWeek(){
  const entries=weekRows.filter(r=>r.changed).map(r=>{
    if(r.kind==='off'||r.kind==='empty')return {id:r.id,date:r.date,off:r.kind==='off'};
    const {id,date,title,kind,start,end,breakMinutes,rateCents,leaveCents,alertMinutes,sms}=r;
    return {id,date,title,kind,start,end,breakMinutes,rateCents,leaveCents,alertMinutes,sms,ratePercent:r.ratePercent??100,premiumAfter:r.premiumAfter??0,autoBreak:autoEnabled(r),autoHoliday:usesAverage(r)};
  });
  await commitWeek(weekRows[0].date,entries);
}

function askDelete(kind,id){
  const r=state[kind].find(x=>x.id===id);
  pop.innerHTML=`${dialogHead('Delete this '+kinds[kind]+'?')}<p>${esc(r.title)} will be removed permanently.${kind==='shifts'?' This also removes linked reminders.':''}</p>
   ${r.series?'<label class="checkline"><input id="future" type="checkbox"> Also delete later entries in this series</label>':''}
   ${formError}<div class="dialogfoot"><span></span>${click('edit:'+kind+':'+id,'Cancel','btn plain')}${click('delete:'+kind+':'+id,'Delete','btn destructive')}</div>`;
}


function login(message=''){
  state=null;
  resetRota();checkedToday.clear();shownWeek=null;billMonth=null;recentDone=null;selectedPreset='night';
  due.hidden=true;
  due.replaceChildren();
  delete due.dataset.title;
  dismissed.clear();
  if(pop.open)pop.close();
  document.title='Sign in · ADHDone.';
  root.innerHTML=`<div class="login"><div class="signin"><div class="banner">${mark()}</div><form id="login">
    <h1>Sign in</h1><p>Open your personal planner.</p>
    ${field('Password',input('password','','required autocomplete="current-password" autofocus','password'))}
    <p class="error" role="alert">${esc(message)}</p>${saveBtn('Sign in')}</form></div></div>`;
}
async function api(path,data) {
  const res=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json','X-Daymark':'1'},body:JSON.stringify(data)}:{cache:'no-store'});
  const value=await res.json();
  if(!res.ok){
    if(res.status===401&&path!=='login'){login();return null;}
    throw new Error(value.error);
  }
  return value;
}
function fail(e){
  const box=(pop.open?pop:root).querySelector('.error');
  const text=e instanceof TypeError?'Couldn’t reach your planner. Check your connection and retry.':e.message;
  if(box){box.textContent=text;box.scrollIntoView({block:'nearest'});}else toast(text);
}
let serial=0;
const sampleId=()=> 'sample-'+(++serial);
async function change(command,message) {
  if(busy)return;
  busy=true;
  try{
    const updated=preview?changeState(state,command,sampleId):await api('change',{...command,revision:state.revision});
    if(!updated)return;
    if(command.type==='preset'){
      const {key,action}=command.data;
      selectedPreset=action==='add'?listPresets(updated.settings).find(p=>!p.builtin&&!state.settings.presets?.[p.key])?.key:key;
    }
    state=updated;
    const toggled=command.type==='toggle'&&page==='today'?state.reminders.find(r=>r.id===command.id):null;
    if(toggled){
      if(toggled.done&&root.querySelector('.hero')?.dataset.reminder===toggled.id)recentDone=toggled.id;
      else if(toggled.done)checkedToday.add(toggled.id);
      else{
        checkedToday.delete(toggled.id);
        if(recentDone===toggled.id)recentDone=null;
      }
    }else recentDone=null;
    if(pop.open)pop.close();
    if(command.type==='bill'&&['add','edit'].includes(command.action)){
      const when=command.data.date;
      if(page==='calendar')calendarDay=when;
      if(page==='money')billMonth=when.slice(0,7)===nowDay().slice(0,7)?null:when;
    }
    if(command.type==='payDates'){offset=0;finance.reset();}
    if(command.type==='settings'){page='today';offset=0;window.scrollTo(0,0);}
    if(command.type==='week'){
      const d=command.data.entries[0].date;
      resetRota();
      if(page==='shifts')pickWeek(d);
      if(page==='calendar')calendarDay=d;
      if(page==='shifts'||page==='money')offset=periodOffset(nowDay(),d,state.settings);
    }
    if(command.type==='save') {
      const d=command.data.date;
      if(page==='shifts'&&command.collection==='shifts'){resetRota();pickWeek(d);}
      if(page==='calendar')calendarDay=d;
      if(page==='reminders'&&command.collection==='reminders')filter='open';
      if(page==='shifts'||page==='money'){
        const workDate=command.collection==='expenses'&&state.settings.cycle==='payday'?fundingPeriod(state.settings,d).first:d;
        offset=periodOffset(nowDay(),workDate,state.settings);
      }
    }
    shell();
    if(page==='money'&&command.collection==='expenses')root.querySelector('#periodpay').open=true;
    toast(message);
  }catch(e){fail(e)}finally{busy=false}
}
document.addEventListener('click',async e=>{
  const hit=e.target.closest('[data-act]');
  const menu=root.querySelector('.menu');
  if(hit)notice.textContent='';
  if(menu&&hit?.dataset.act!=='menu')showMenu(false);
  if(!hit)return;
  e.preventDefault();
  if(busy)return;
  const [act,k,id,extra]=hit.dataset.act.split(':');
  try{
    if(act==='tools'){
      if(['search','review'].includes(k)&&dirtyRota()){
        if(!discardRota())return;
        shell();
      }
      return await plannerTools.action(k,id);
    }
    if(act==='focus')return await focus.action(k,id,extra);
    if(act==='fin')return await finance.action(k,id,extra);
    if(act==='billJump'&&page!=='money')go('money');
    if(act.startsWith('bill')){await billAction(act,k,id);return}
    if(act==='payDates'){editPayDates();return}
    if(act==='useSSP'){sspHint(hit.form,true);return}
    if(act==='hideAlert'){dismissed.add(due.dataset.key);checkDue();return}
    if(act==='menu'){showMenu(menu.hidden);return}
    if(act==='next'){recentDone=null;shell();return}
    if(act==='presetAdd'){presetEditor();return}
    if(act==='presetEdit'){presetEditor(presetByKey(selectedPreset));return}
    if(act==='presetRemove'){confirmPresetRemoval(k);return}
    if(act==='presetDelete'||act==='presetRestore'){
      const restore=act==='presetRestore';
      await change({type:'preset',data:{key:k,action:restore?'restore':'remove'}},restore?'Preset restored':'Preset removed');
      return;
    }
    if(act==='applyRota'){await commitWeek(weekStart(),Object.values(rotaChanges));return}
    if(act==='copyweek'){copyWeek();return}
    if(['preset','slot','undoSlot','discardRota'].includes(act)){
      if(act==='preset')selectedPreset=k;
      if(act==='slot')paintDay(k);
      if(pop.open)return;
      if(act==='undoSlot'&&undoSteps.length)rotaChanges=undoSteps.pop();
      if(act==='discardRota'&&!discardRota())return;
      const ref=hit.dataset.act;
      shell();
      const target=root.querySelector('[data-act="'+ref+'"]');
      if(target&&!target.disabled)target.focus({preventScroll:true});
      return;
    }
    if(['nav','rotaStep','rotaDate','new','edit'].includes(act)&&!pop.open&&dirtyRota()){
      if(!discardRota())return;
      if(act==='new'||act==='edit')shell();
    }
    if(act==='rotaStep'){pickWeek(+k?addDays(weekStart(),Number(k)*7):nowDay());shell();return}
    if(act==='rotaDate'){pickWeek(k);page='shifts';window.scrollTo(0,0);shell();return}
    if(act==='close'){pop.close();return}
    if(act==='sampleexport'){toast('Downloads are available in the NAS version.');return}
    if(act==='week'){weekEditor(k||nowDay());return}
    if(act==='scope'){switchScope(k);return}
    if(act==='fillwork'){fillWeekdays();return}
    if(act==='copyday'){copyDay(+k);return}
    if(act==='stepweek'){moveWeek(addDays(weekRows[0].date,7*Number(k)));return}
    if(act==='new'){editor(k,null,id);return}
    if(act==='edit'){editor(k,id);return}
    if(act==='remove'){askDelete(k,id);return}
    if(act==='delete'){await change({type:'delete',collection:k,id,future:!!document.getElementById('future')?.checked},'Deleted');return}
    if(act==='toggle'||act==='snooze'||act==='unsnooze'){
      const item=state.reminders.find(x=>x.id===k);
      await change({type:act,collection:'reminders',id:k,choice:id},act==='snooze'?'Snoozed':act==='unsnooze'?'Original time restored':item.done?'Reopened':'Marked as done');
      return;
    }
    if(act==='logout'){await api('logout',{});login();return}
    if(act==='nav')return go(k);
    if(act==='period')offset=+k?offset+(+k):0;
    if(act==='filter')filter=k;
    if(act==='day'){if(pop.open)pop.close();page='calendar';calendarDay=k;}
    if(act==='month'){
      const dt=new Date(calendarDay.slice(0,7)+'-01T12:00:00Z');
      dt.setUTCMonth(dt.getUTCMonth()+Number(k));calendarDay=dt.toISOString().slice(0,10);
    }
    shell();
  }catch(e){fail(e)}
});
document.addEventListener('keydown',e=>{
  if(state&&!pop.open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();root.querySelector('[data-act="tools:search"]')?.click();return;
  }
  const menu=root.querySelector('.menu');
  if(e.key==='Escape'&&menu&&!menu.hidden){showMenu(false);root.querySelector('.addnew').focus();}
});
document.addEventListener('input',e=>{
  const el=e.target, form=el.form;
  if(!form)return;
  if(form.hasAttribute('data-finance'))return finance.input(el);
  if(el.name==='themeChoice')return setTheme(el.value,true);
  if(form.dataset.kind==='reminders'&&['every','ends','scope'].includes(el.name)){
    if(form.elements.scope){
      form.querySelector('.future-repeat').hidden=form.elements.scope.value!=='future';
    }else{
      const once=form.elements.every.value==='0';
      form.querySelector('.repeat-end').hidden=once;
      form.querySelector('.copies').hidden=form.elements.copies.disabled=once||form.elements.ends.value!=='count';
    }
    return;
  }
  if(form.id==='billform'){
    if(['date','frequency','monthEnd','until','directDebit'].includes(el.name))updateBillPreview(form);
    return;
  }
  if(form.id==='weekform'){
    const err=form.querySelector('.error');if(err)err.textContent='';
    if(el.closest('.rotarow'))changeDay(el);
    return;
  }
  if(form.id==='entry'&&form.dataset.kind==='shifts'){
    if(el.name==='kind'){updateDayKind(form);return}
    if(el.name==='breakMinutes')form.elements.autoBreak.checked=false;
  }
  if(['settings','presetform'].includes(form.id)&&form.elements.autoHoliday&&['autoHoliday','holidayRate','leave'].includes(el.name))updateHolidayDefaults(form);
  if(el.name==='taxList')form.querySelector('.custom').hidden=el.value!=='other';
  if(['settings','payDates'].includes(form.id)&&el.closest('.paydates'))updatePayDates(form,el.name);
  if(form.id==='settings'){
    const v=Object.fromEntries(new FormData(form));
    for(const [cls,hidden] of [['anchor',['monthly','payday'].includes(v.cycle)],['paydates',v.cycle!=='payday'],['interval',v.cycle!=='custom'],['monthstart',v.cycle!=='monthly']]){
      const box=form.querySelector('.'+cls);
      box.hidden=hidden;
      for(const item of box.querySelectorAll('input,select'))item.disabled=hidden;
    }
    form.querySelector('.cyclehint').hidden=v.cycle==='payday';
    if(v.cycle!=='payday')form.querySelector('.cyclehint').textContent=cycleHint({cycle:v.cycle,anchor:form.elements.anchor.value,monthStart:+form.elements.monthStart.value,cycleDays:+form.elements.cycleDays.value});
    if(['average','qualifyingDays'].includes(el.name))sspHint(form);
  }
  if(el.name==='alertMinutes')form.querySelector('.alertphone').hidden=el.value==='-1'||(!state.push&&!form.elements.sms.checked);
  if(el.name==='every')form.querySelector('.copies').hidden=el.value==='0';
  if(form.id==='entry')calcPreview(form);
});
document.addEventListener('change',e=>{
  if(e.target.name==='weekjump')moveWeek(e.target.value);
  if(e.target.name==='rotajump'&&e.target.value&&e.target.validity.valid){
    if(discardRota())pickWeek(e.target.value);
    shell();
  }
});
document.addEventListener('submit',async e=>{
  e.preventDefault();
  if(busy)return;
  const f=e.target, val=Object.fromEntries(new FormData(f));
  try{
    if(f.hasAttribute('data-focus'))return await focus.submit(f,val);
    if(f.hasAttribute('data-finance'))return await finance.submit(f,val);
    if(f.id==='login'){
      busy=true;
      try{state=await api('login',val);page='today';offset=0;filter='open';shell();}finally{busy=false;}
    }
    if(f.id==='payDates'){
      await change({type:'payDates',data:{cutoffDay:+val.cutoffDay,payDay:+val.payDay}},'Pay dates saved');
      return;
    }
    if(f.id==='settings'){
      const data={...val,cutoffDay:+(val.cutoffDay||state.settings.cutoffDay),payDay:+(val.payDay||state.settings.payDay),rateCents:Math.round(+val.rate*100),breakMinutes:+val.breakMinutes,taxCode:val.taxList==='other'?val.taxCode:val.taxList,
        breakAfterMinutes:Math.round(+val.breakHours*60),cycleDays:+(val.cycleDays||state.settings.cycleDays),monthStart:+(val.monthStart||state.settings.monthStart),anchor:val.anchor||state.settings.anchor,
        contractMinutes:val.contractHours===''?null:Math.round(+val.contractHours*60),commuteMinutes:+val.commuteMinutes,
        leaveStart:val.leaveStart,leaveDays:val.leaveDays===''?null:+val.leaveDays,
        autoHoliday:!!val.autoHoliday,holidayCents:pence(val.holidayRate),sspCents:pence(val.sspRate),averageCents:pence(val.average),qualifyingDays:+val.qualifyingDays};
      await change({type:'settings',data},'Settings saved');
    }
    if(f.id==='billform'||f.id==='billamount'){await saveBill(f,val);return}
    if(f.id==='presetform'){await savePreset(f,val);return}
    if(f.id==='weekform'){await saveWeek();return}
    if(f.id==='entry'){
      const data=entryValues(f);
      await change({type:'save',collection:f.dataset.kind,id:f.dataset.id||undefined,data},data.copies>1?data.copies+' entries added':f.dataset.id?'Changes saved':kinds[f.dataset.kind][0].toUpperCase()+kinds[f.dataset.kind].slice(1)+' added');
    }
  }catch(err){fail(err)}
});
function go(target){
  if(pop.open)pop.close();
  if(target==='money')finance.reset();
  page=target;filter='open';recentDone=null;checkedToday.clear();offset=0;shownWeek=null;billMonth=null;
  if(page==='calendar')calendarDay=nowDay();
  shell();
  window.scrollTo(0,0);
}
async function restore(name){
  busy=true;
  try{
    const updated=await api('restore',{name,revision:state.revision,confirm:true});
    if(!updated)return;
    state=updated;
    resetRota();dismissed.clear();selectedPreset='night';
    go('today');
    toast('Planner restored');
  }finally{busy=false;}
}
const ctx={getState:()=>state,nowDay,clock,pretty,dayName,money,hours,click,ico,esc,opts,field,input,amount,select,formError,
  saveBtn,dialogHead,pop,root,change,toast,shell,preview,go,show:billDialog,api,restore};
const focus=createFocus(ctx), finance=createFinance(ctx), plannerTools=createTools(ctx);
async function refresh(){
  if(root.querySelector('input:focus,textarea:focus,select:focus'))return;
  if(!state||busy||document.hidden||pop.open||dirtyRota()||page==='settings'||root.querySelector('.menu:not([hidden])'))return;
  const ref=state;
  try{
    const updated=preview?state:await api('state');
    if(!updated||ref!==state||busy||pop.open||dirtyRota()||page==='settings'||root.querySelector('input:focus,textarea:focus,select:focus'))return;
    if(JSON.stringify(updated)!==JSON.stringify(state)||Math.floor(Date.now()/60000)!==lastRenderMinute){
      state=updated;shell();
    }
  }catch{toast('Connection lost. Retrying…');}
}
window.addEventListener('beforeunload',e=>{
  if(!dirtyRota())return;
  e.preventDefault();e.returnValue=true;
});
async function start(){
  try{
    state=preview?globalThis.daymarkPreview({changeState,freshState,sampleId,addDays,dateInZone,timeInZone}):await api('state');
    if(state)shell();
    setInterval(refresh,30000);
    setInterval(checkDue,5000);
    setInterval(()=>{if(state)focus.tick();},1000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  }catch(e){login('Couldn’t open your planner. Reload to retry.');console.error(e)}
}
start();
