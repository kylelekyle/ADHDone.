import { addDays, dateInZone, wallTime } from './pay.mjs';
import { planData, shiftWindow, repeats, onDate, freeSlots, clashes, nextDeparture, readySteps, prepMinutes, changePlanner, appointment, occurs } from './planner.mjs';
import { scheduledTasks, shiftKind } from './focus.mjs';
import { listPresets, fundsNextMonth, workDay, periodFor } from './model.mjs';
import { payPeriodForMonth } from './tax.mjs';
import { billsBetween } from './bills.mjs';

export function createCalendar(ctx){
  const {getState,nowDay,clock,pretty,hours,click,ico,esc,field,input,select,formError,saveBtn,dialogHead,pop,root,change,shell,show,
    monday,days,calendarDate,setCalendarDate,reminderRow,billRow,shiftRow,openBudget}=ctx;
  let view='week',duration=60;
  const mobile=matchMedia('(max-width:760px)');
  const filters={work:true,personal:true,money:true,reminders:true};
  const button=(key,body,cls='link',title)=>click('cal:'+key,body,cls,title);
  const dateInput=(name,d,required=true)=>input(name,d,(required?'required ':'')+'min="2000-01-01" max="2099-12-31"','date');
  const check=(name,label,value)=>`<label class="checkline"><input type="checkbox" name="${name}" ${value?'checked':''}>${label}</label>`;
  const time=(name,value)=>input(name,value,'required','time');
  const range=s=>s.start+' – '+s.end+(s.end<s.start?' next day':'');
  const schedule=(date,state=getState())=>{
    const {settings:s}=state,prev=addDays(date,-1);
    const shifts=filters.work?state.shifts.filter(r=>r.date===date).sort((a,b)=>(a.start||'').localeCompare(b.start||'')):[];
    const carried=filters.work?state.shifts.filter(r=>r.date===prev&&workDay(r)&&r.end<r.start&&r.end!=='00:00'):[];
    const off=filters.work&&s.offDates?.includes(date);
    const reminders=filters.reminders?state.reminders.filter(r=>dateInZone(r.dueMs,s.zone)===date).sort((a,b)=>a.dueMs-b.dueMs):[];
    const renewals=filters.personal?(s.life?.renewals||[]).filter(r=>r.date===date):[];
    const events=filters.personal?[...onDate(s,prev).filter(e=>!e.allDay&&e.end<e.start&&e.end!=='00:00'),...onDate(s,date)].sort((a,b)=>a.startMs-b.startMs):[];
    const tasks=filters.personal?scheduledTasks(state,date):[];
    const bills=filters.money?billsBetween(state,date,date):[];
    const custom=filters.money&&s.cycle==='payday';
    const pay=custom&&payPeriodForMonth(date,s).payDate===date;
    const cutoff=custom&&periodFor(date,s).last===date;
    const slots=view==='gaps'?freeSlots(state,date,duration):[];
    return {shifts,off,carried,reminders,events,tasks,bills,pay,cutoff,slots,date,renewals};
  };
  function summary(day){
    const {shifts,carried,off,reminders,events,tasks,bills,pay,cutoff,slots,date}=day;
    const shift=shifts[0],carry=carried[0];
    const important=events.map(e=>(e.allDay?'':e.date!==date?'Until '+e.end+' ':e.start+' ')+e.title)
      .concat(tasks.map(t=>[t.time,t.title].filter(Boolean).join(' ')),reminders.filter(r=>!r.done).map(r=>clock(r.dueMs)+' '+r.title));
    important.push(...day.renewals.map(r=>r.title+' due'));
    const financial=[pay?'Payday':'',cutoff?'Pay cutoff':'',...bills.filter(b=>b.status==='due').map(b=>b.title)].filter(Boolean);
    const details=[];
    const s=getState().settings;
    let title,colour='',short='';
    if(shift){
      const preset=listPresets(s).find(p=>p.name===shift.title)||listPresets(s).find(p=>p.start===shift.start&&p.end===shift.end);
      colour=workDay(shift)?preset?.colour||shiftKind(shift,s):shift.kind;
      title=shift.title;
      short=preset?.name||title;
      if(workDay(shift))details.push(range(shift));
      if(shifts.length>1)details.push('+'+(shifts.length-1)+' shift');
      if(carry)details.push('Earlier finish '+carry.end);
    }else if(carry){title='Finish at '+carry.end;short='Ends '+carry.end;colour='night';details.push('From yesterday'+(off?' · Off after':''));
    }else if(off){title='Day off';short='Off';colour='early';}
    if(view==='gaps'){
      const best=[...slots].sort((a,b)=>(b.endMs-b.startMs)-(a.endMs-a.startMs))[0];
      const status=best?clock(best.startMs)+' – '+clock(best.endMs):date<nowDay()?'Day ended':
        !getState().shifts.some(r=>r.date===date)&&!s.offDates?.includes(date)?'Check your rota':'No gap found';
      return {title:status,colour:best?'early':'',desc:title||important[0]||'No confirmed plans',short};
    }
    if(!title)title=important.shift()||financial.shift()||(filters.work?'Rota unconfirmed':'No plans shown');
    if(carry&&!shift)short=carry.end;
    if(!short)short=pay?'Payday':cutoff?'Cutoff':events.length?'Event':tasks.length?'Task':reminders.some(r=>!r.done)?'Alert':bills.some(b=>b.status==='due')?'Bill':day.renewals.length?'Renew':'';
    if(important.length)details.push(important[0]);
    if(financial.length)details.push(financial[0]);
    const more=Math.max(0,important.length-1)+Math.max(0,financial.length-1);
    if(more)details.push('+'+more);
    const desc=details.join(' · ')||(filters.work&&!shift&&!off&&!carry&&title!=='Rota unconfirmed'?'No shift entered':off?'No plans':'');
    if(title==='Rota unconfirmed')colour='unknown';
    return {title,short,desc,colour,personal:!!(day.renewals.length||events.length||tasks.length||reminders.some(r=>!r.done)),money:!!(pay||cutoff||bills.some(b=>b.status==='due'))};
  }
  const slotText=slot=>clock(slot.startMs)+' – '+clock(slot.endMs);
  const miniRow=(action,title,detail)=>click(action,`<span class="rowtext"><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${ico('right',16)}`,'row');
  function detail(day,sheet=false){
    const {date,shifts,carried,off,reminders,events,tasks,bills,pay,cutoff,slots}=day;
    const state=getState(),s=state.settings;
    const heading=pretty(date,{weekday:'long',day:'numeric',month:'long'});
    const action=button('add:'+date,ico('plus',17)+'Add','btn primary');
    const budget=fundsNextMonth(s)?'Funds '+pretty(addDays(date,1),{month:'long'})+' bills':'View budget';
    let html=(pay?miniRow('cal:budget:'+date,'Payday',budget):'')+(cutoff?miniRow('settings:pay','Pay cutoff','Last day included in this pay period'):'');
    for(const r of day.renewals)html+=miniRow('life:renewal:'+r.id,r.title,'Renewal due');
    if(off)html+='<div class="cal-off"><b>Day off</b>'+button('clearOff:'+date,'Unmark')+'</div>';
    const timed=[];
    const put=(at,content)=>timed.push({at,content});
    for(const r of [...carried,...shifts]){
      if(!workDay(r)){html+=shiftRow(r);continue;}
      const w=shiftWindow(r,s);
      const continues=r.date!==date;
      const body=continues?miniRow('edit:shifts:'+r.id,'Finish at '+r.end,r.title+' from yesterday'):shiftRow(r);
      put(w.startMs,body+(continues&&planData(s).recovery?`<p class="cal-note">Travel and rest until ${clock(w.backMs)}</p>`:'')+
        (!continues&&w.startMs>Date.now()?readyLink(w):''));
    }
    for(const e of events){
      const conflicts=clashes(state,e);
      const text=[e.allDay?'All day':e.date!==date?'Until '+e.end+' · From yesterday':range(e),e.location,e.repeat!=='once'?repeats[e.repeat]:''].filter(Boolean).join(' · ');
      put(e.startMs,miniRow('cal:open:'+e.id+':'+e.date,e.title,text)+
        (conflicts.length?`<p class="cal-note late">${esc(conflicts[0].reason+' '+conflicts[0].title)}</p>`:'')+
        (!e.allDay&&e.startMs>Date.now()?readyLink(e):''));
    }
    for(const t of tasks)put(t.time?wallTime(date,t.time,s.zone):0,miniRow('focus:task:'+t.id,t.title,[t.time,'Task',t.minutes?hours(t.minutes):''].filter(Boolean).join(' · ')));
    for(const r of reminders)put(r.dueMs,reminderRow(r,true));
    html+=timed.sort((a,b)=>a.at-b.at).map(r=>r.content).join('')+bills.map(billRow).join('');
    const free=slots.length?`<div class="cal-slots"><b>Available time</b>${slots.map(g=>button('gap:'+date+':'+g.startMs,slotText(g)+ico('plus',15),'btn quiet')).join('')}</div>`:'';
    return `<section class="cal-detail ${sheet?'':'card'}">${sheet?dialogHead(heading):'<div class="cardtop"><h2>'+heading+'</h2>'+action+'</div>'}
      ${free}${html||'<p class="free">Nothing planned here.</p>'}
      ${filters.work&&!shifts.length&&!off?'<div class="cal-off">No shift confirmed '+button('off:'+date,'Mark day off')+'</div>':''}
      ${sheet?'<div class="dialogfoot">'+action+'</div>':''}${formError}</section>`;
  }
  function readyLink(e){
    const at=readySteps(getState().settings,e)[0];
    const when=dateInZone(at.at,getState().settings.zone);
    return button('ready:'+e.id+':'+e.date,ico('clock',15)+'Get ready '+(when!==e.date?pretty(when)+' ':'')+at.time+' · '+(e.leaveMs===e.startMs?'Start ':'Leave ')+clock(e.leaveMs),'link cal-ready');
  }
  function departure(){
    const e=nextDeparture(getState());
    if(!e)return '';
    const n=Math.ceil((e.leaveMs-Date.now())/60000);
    const label=n>0?hours(n)+' until '+(e.startMs===e.leaveMs?'start':'you leave'):'Time to leave';
    return button('ready:'+e.id+':'+e.date,ico('clock',17)+'<span>'+esc(label)+' · '+esc(e.title)+'</span>'+ico('right',16),'cal-count');
  }
  function weekRow(day){
    const {date}=day,today=date===nowDay(),active=date===calendarDate();
    const {title,desc,colour}=summary(day);
    return button('day:'+date,`<span class="cal-stamp ${today?'is-today':''}"><small>${today?'Today':pretty(date,{weekday:'short'})}</small><b>${+date.slice(-2)}</b></span>
      <span class="rowtext"><strong class="cal-${colour}">${esc(title)}</strong>${desc?'<small>'+esc(desc)+'</small>':''}</span>${ico('right',16)}`,
      'cal-weekday'+(active?' picked':''));
  }
  function monthCell(day){
    const {date}=day;
    const {short,title,desc,personal,money,colour}=summary(day);
    const classes=['day',calendarDate()===date?'selected':date===nowDay()?'current':'',date.slice(0,7)!==calendarDate().slice(0,7)?'outside':''].join(' ');
    return button('day:'+date,`<b>${+date.slice(-2)}</b><small class="cal-${colour}">${esc(short)}</small><span class="dots">${personal?'<i class="dot orange"></i>':''}${money?'<i class="dot bill-dot"></i>':''}</span>`,classes,pretty(date,{weekday:'long',day:'numeric',month:'long'})+' · '+title+' '+desc);
  }
  const tabs=()=>`<div class="tabs cal-tabs">${[['week','Week'],['month','Month'],['gaps','Find time']].map(([k,t])=>button('view:'+k,t,'tab'+(view===k?' selected':''))).join('')}</div>`;
  function page(){
    const date=calendarDate(),month=view==='month',first=monday(month?date.slice(0,7)+'-01':date);
    const dates=days(first,month?42:7);
    if(month)while(dates.at(-7).slice(0,7)>date.slice(0,7))dates.splice(-7);
    const label=month?pretty(date,{month:'long',year:'numeric'}):pretty(first)+' – '+pretty(dates.at(-1))+(date.slice(0,4)!==nowDay().slice(0,4)?' '+date.slice(0,4):'');
    const rows=dates.map(d=>schedule(d)),p=planData(getState().settings);
    const filterN=Object.values(filters).filter(v=>!v).length;
    return `<div class="cal-bar"><label class="datejump">${label} ${ico('down',15)}${input('caljump',date,'aria-label="Go to date" min="2000-01-01" max="2099-12-31"','date')}</label>
      <div class="actions">${button('step:-1',ico('left'),'icon','Previous '+(month?'month':'week'))}${button('step:0','Today')}${button('step:1',ico('right'),'icon','Next '+(month?'month':'week'))}</div></div>
      ${view==='gaps'?`<div class="gap-mode"><span>Longest gaps from ${p.from} to ${p.to}, allowing for travel, prep and rest. Only confirmed days count.</span>
       ${select('calminutes',[[15,'15 min'],[30,'30 min'],[60,'1 hour'],[90,'90 min'],[120,'2 hours'],[180,'3 hours']],duration)}</div>`:''}
      <div class="cal-layout"><div><section class="card ${month?'month cal-month':'cal-week'}">
        ${month?'<div class="monthgrid">'+[...'MTWTFSS'].map(d=>'<span>'+d+'</span>').join('')+rows.map(monthCell).join('')+'</div><div class="legend"><i class="dot orange"></i>Plans<i class="dot bill-dot"></i>Money</div>':rows.map(weekRow).join('')}
        </section></div>${detail(rows.find(r=>r.date===date))}</div>
      <div class="cal-foot">${button('filters','Filters'+(filterN?' · '+filterN+' hidden':''))}${click('tools:review:'+monday(date),'Weekly review','link')}
      ${button('prefs',ico('settings',16)+'Planning')}${click('device:menu',ico('phone',16)+'On my phone','link')}</div>`;
  }
  function prefs(){
    const p=planData(getState().settings);
    const mins=(key,max=180)=>input(key,p[key],'min="0" max="'+max+'" required inputmode="numeric"','number');
    show(`<form data-cal="prefs">${dialogHead('Planning preferences')}
      <div class="fields">
      ${field('Find time from',time('from',p.from))}${field('Until',time('to',p.to))}
      ${field('Rest after a night shift (hours)',input('rest',p.recovery/60,'min="0" max="24" step="0.5" required','number'),'wide')}
      <p class="hint wide">Getting ready before work or an appointment. Set any step to zero to skip it.</p>
      ${field('Shower (min)',mins('shower'))}${field('Get dressed (min)',mins('dress'))}${field('Pack up (min)',mins('pack'))}
      ${field('Phone follow-up',select('follow',[[0,'Off'],[15,'After 15 min'],[30,'After 30 min'],[60,'After 1 hour']],p.follow))}
      </div><p class="hint">Send one extra alert for a phone reminder still open after the selected delay. Requires ntfy.</p>
      ${formError}<div class="dialogfoot">${saveBtn('Save preferences')}</div></form>`);
  }
  function editor(date,original,single=false,slot){
    const e=original||{date,start:slot?clock(slot):'10:00',end:slot?clock(slot+duration*60000):'11:00',repeat:'once',travel:0};
    show(`<form data-cal="${single?'single':'save'}" data-id="${esc(e.id)}" data-day="${date}">
      ${dialogHead(original?(single?'Edit this date':e.repeat==='once'?'Edit event':'Edit entire series'):'New event')}
      <div class="fields">
      ${field('What’s happening?',input('title',e.title,'required maxlength="80" placeholder="e.g. Dentist" autofocus'),'wide')}
      ${field('Date',dateInput('date',single?date:e.date))}${check('allDay','All day',e.allDay)}
      <fieldset class="wide fields event-time">
      ${field('Starts',time('start',e.start))}${field('Ends',time('end',e.end))}
      ${field('Travel each way (min)',input('travel',e.travel,'required min="0" max="720" inputmode="numeric"','number'))}
      ${field('Location',input('location',e.location,'maxlength="120" placeholder="Optional"'))}</fieldset>
      ${single?'':field('Repeat',select('repeat',Object.entries(repeats),e.repeat))+field('Last date (optional)',dateInput('until',e.until,false),'event-until')}
      </div>
      ${getState().push||e.notify?check('notify','Alert my phone when I leave',e.notify):''}
      <p class="hint event-hint"></p><p class="event-warning" role="status"></p>${formError.replace('class="error"','class="error event-error"')}
      <div class="dialogfoot">${original?button((single?'skip:':'remove:')+original.id+':'+date,ico('trash',18),'icon danger',single?'Skip this date':'Delete event'):'<span></span>'}
        ${click('close','Cancel','btn plain')}${saveBtn('Save event')}</div></form>`);
    const form=pop.querySelector('[data-cal]');
    form.oninput=()=>update(form);
    update(form);
  }
  const readForm=f=>{
    const d=Object.fromEntries(new FormData(f));
    return {...d,travel:+d.travel,notify:!!d.notify,allDay:!!d.allDay};
  };
  function update(f){
    const a=f.elements.allDay.checked;
    const timing=f.querySelector('.event-time');
    timing.hidden=timing.disabled=a;
    if(f.elements.until)f.elements.until.disabled=f.querySelector('.event-until').hidden=f.elements.repeat.value==='once';
    if(f.elements.notify)f.elements.notify.nextSibling.textContent=a?'Alert my phone at 09:00':'Alert my phone when I leave';
    const d=readForm(f),hint=f.querySelector('.event-hint'),warning=f.querySelector('.event-warning');
    warning.textContent=hint.textContent='';
    if(a||!d.start||!d.end||!d.date||d.start===d.end)return;
    try{
      const s=getState().settings;
      const e=appointment({...d,id:f.dataset.id},d.date,s.zone);
      hint.textContent=(d.end<d.start?'Ends tomorrow. ':'')+'Get ready at '+readySteps(s,e)[0].time+' · Leave at '+clock(e.leaveMs);
      const problems=clashes(getState(),e);
      if(problems.length)warning.textContent=problems[0].reason+' '+problems[0].title+'. You can still save.';
    }catch{hint.textContent='Check the date and times.';}
  }
  async function submit(f){
    const {cal:action,id,day:date}=f.dataset;
    if(action==='filters'){
      for(const k in filters)filters[k]=f.elements[k].checked;
      pop.close();shell();return;
    }
    const data=readForm(f);
    if(action==='prefs')Object.assign(data,{shower:+data.shower,pack:+data.pack,dress:+data.dress,recovery:+data.rest*60,follow:+data.follow});
    const command={type:'planner',action,data,date,id:id||undefined};
    if(action!=='prefs'){
      const state=getState();
      const revised=changePlanner(state,command,()=> 'preview');
      const candidate=revised.settings.planner.events.find(e=>e.id===(id&&action==='save'?id:'preview'));
      if(!candidate.allDay){
        const prior=state.settings.planner?.events||[];
        const others={...state,settings:{...state.settings,planner:{...state.settings.planner,events:action==='single'?
          revised.settings.planner.events.filter(e=>e!==candidate):prior.filter(e=>e.id!==id)}}};
        const stop=addDays(data.date,366);
        for(let d=data.date;d<=stop;d=addDays(d,1)){
          if(!occurs(candidate,d))continue;
          const conflict=clashes(others,appointment(candidate,d,state.settings.zone))[0];
          if(conflict){
            if(!confirm(pretty(d)+' · '+conflict.reason+' '+conflict.title+'. Save anyway?'))return;
            break;
          }
          if(candidate.repeat==='once')break;
        }
      }
    }
    return change(command,action==='prefs'?'Planning preferences saved':'Event saved');
  }
  function action(key,id,date){
    const state=getState(),s=state.settings,day=calendarDate();
    const e=s.planner?.events?.find(r=>r.id===id);
    if(key==='open'||key==='edit'||key==='single'){
      if(!e)throw new RangeError('Event changed. Refresh and try again.');
      if(key==='open'&&e.repeat!=='once'){
        show(`${dialogHead(esc(e.title))}<p>${pretty(date)} · ${repeats[e.repeat]}</p><div class="week-menu">
          ${button('single:'+id+':'+date,'Edit this date','menuitem')}${button('edit:'+id+':'+date,'Edit entire series','menuitem')}
          ${button('skip:'+id+':'+date,'Skip this date','menuitem danger')}${button('remove:'+id+':'+date,'Delete series','menuitem danger')}</div>${formError}`);return;
      }
      return editor(date,e,key==='single');
    }
    if(key==='remove'||key==='skip'){
      if(!confirm(key==='skip'?'Skip this date?':e.repeat==='once'?'Delete this event?':'Delete this entire series?'))return;
      return change({type:'planner',action:key==='remove'?'delete':'skip',id,date},'Removed');
    }
    if(key==='gap'){
      const start=+date,prep=prepMinutes(s);
      const gap=freeSlots(state,id,duration).find(g=>g.startMs===start);
      if(!gap){shell();return ctx.toast('This time just changed. Choose another gap.');}
      const fits=gap.endMs-start>=(prep+duration)*60000;
      return show(`${dialogHead(pretty(id)+' · '+slotText(gap))}
        <p>Plan ${hours(duration)} in this gap.</p><div class="week-menu">
        ${button('task:'+id+':'+start,ico('check',17)+'Task at '+clock(start),'menuitem')}
        ${fits?button('book:'+id+':'+(start+prep*60000),ico('calendar',17)+'Event at '+clock(start+prep*60000),'menuitem'):''}</div>
        <p class="hint">${fits?'Event times allow for getting ready. Add travel in the editor.':'Try a shorter duration to leave time to get ready for an event.'}</p>`);
    }
    if(key==='task')return ctx.planSlot(id,clock(+date),duration);
    if(key==='new'||key==='book')return editor(id||nowDay(),null,false,date?+date:null);
    if(key==='off'||key==='clearOff')return change({type:'week',data:{start:monday(id),entries:[{date:id,off:key==='off'}]}},key==='off'?'Day marked off':'Day off removed');
    if(key==='budget')return openBudget(id);
    if(key==='prefs')return prefs();
    if(key==='ready'){
      const item=e?appointment(e,date,s.zone):shiftWindow(state.shifts.find(r=>r.id===id),s);
      const steps=readySteps(s,item);
      const refresh=()=>{
        const now=Date.now(),current=steps.findLast(t=>t.at<=now);
        const n=Math.ceil((item.leaveMs-now)/60000);
        show(`${dialogHead('Getting ready')}<p>${esc(item.title)} · ${n>0?hours(n)+' until '+(item.leaveMs===item.startMs?'start':'you leave'):'Time to go'}</p>
          <div id="ready-list">${steps.map(t=>`<div class="row ${t===current?'ready-current':''}"><b>${dateInZone(t.at,s.zone)!==date?pretty(dateInZone(t.at,s.zone))+' ':''}${t.time}</b><span>${esc(t.name)}</span></div>`).join('')}</div>
          ${button('prefs','Adjust timings','link under')}`);
      };
      refresh();
      const timer=setInterval(()=>{if(!pop.open||!pop.querySelector('#ready-list'))clearInterval(timer);else refresh()},30000);
      pop.addEventListener('close',()=>clearInterval(timer),{once:true});return;
    }
    if(key==='filters')return show(`<form data-cal="filters">${dialogHead('Show on calendar')}
      ${Object.entries({work:'Shifts and days off',personal:'Events and tasks',reminders:'Reminders',money:'Bills and pay dates'}).map(([k,v])=>check(k,v,filters[k])).join('')}
      <p class="hint">Find time always checks all your plans.</p><div class="dialogfoot">${saveBtn('Apply filters')}</div></form>`);
    if(key==='add')return show(`${dialogHead('Add to '+pretty(id))}<div class="week-menu">
      ${[['cal:new','Event or appointment','calendar'],['focus:plan','Task','check'],['new:reminders','Reminder','bell'],['new:shifts','Shift or leave','bag'],['billAdd','Bill','wallet']].map(([act,t,icon])=>click(act+':'+id,ico(icon,17)+t,'menuitem')).join('')}</div>`);
    if(key==='view')view=id;
    if(key==='day')setCalendarDate(id);
    if(key==='step'){
      let target=nowDay();
      if(+id&&view==='month'){
        const dt=new Date(day.slice(0,7)+'-01T12:00:00Z');
        dt.setUTCMonth(dt.getUTCMonth()+Number(id));target=dt.toISOString().slice(0,10);
      }else if(+id)target=addDays(day,Number(id)*7);
      setCalendarDate(target);
    }
    shell();
    if(key==='day'&&mobile.matches)show(detail(schedule(id),true));
    else if(key==='day')root.querySelector('[data-act="cal:day:'+id+'"]')?.focus({preventScroll:true});
  }
  function control(el){
    if(el.name==='caljump'&&el.value&&el.validity.valid){setCalendarDate(el.value);shell();}
    if(el.name==='calminutes'){duration=+el.value;shell();}
  }
  return {page,tabs,action,submit,control,departure};
}
