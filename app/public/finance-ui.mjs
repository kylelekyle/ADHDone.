import { billFrequencies, nextBillDate } from './bills.mjs';
import { finances, fundsNextMonth } from './model.mjs';
import { financeData, warningDays, fundingPeriod, spendingPlan, earningsHistory, extraShift, potBalance, subscriptionSummary } from './budget.mjs';

export function createFinance(ctx) {
  const {getState, nowDay, pretty, dayName, money, hours, click, ico, esc, field, input, select, formError,
    saveBtn, dialogHead, pop, change, shell, show} = ctx;
  let planOffset = 0, historyYear;
  const records = () => financeData(getState());
  const plan = () => spendingPlan(getState(), nowDay(), planOffset);
  const yearDate = date => pretty(date, {day:'numeric', month:'short', year:'numeric'});
  const month = date => pretty(date, {month:'long'});
  const monthYear = date => pretty(date, {month:'short', year:'numeric'});
  const pence = value => value === '' ? null : Math.round(Number(value)*100);
  const pounds = value => value == null ? '' : (value/100).toFixed(2);
  const moneyField = (name, value, min=0, required=true) => input(name,pounds(value),
    `step="0.01" min="${min}" max="1000000" inputmode="decimal" placeholder="0.00" ${required?'required':''}`, 'number');
  const dateField = (value, future=false) => input('date',value,`required min="2000-01-01" max="${future?'2099-12-31':nowDay()}"`,'date');
  const line = (title,value) => `<div class="payline"><span>${title}</span><strong>${value}</strong></div>`;
  const diff = n => n === 0 ? 'Matches estimate' : money(Math.abs(n))+(n<0?' below':' above')+' estimate';
  const button = (key,label,cls='link',a11y='') => click('fin:'+key,label,cls,a11y);
  const add = (key,label) => button(key,ico('plus',16)+label,'btn quiet');
  const bar = (key, title, label) => `<details class="cash-fold" id="cash-${key}"><summary>${title}<small>${label}</small></summary>`;
  const warning = row => click('billView:'+row.bill.id+':'+row.next.date,
    `${ico('bell',15)}<span><b>${esc(row.bill.title)}</b> renewal · ${dayName(row.next.date)} · ${money(row.next.amount)}</span>`,'cash-warning');
  const slipKey = p => p.actual ? 'slip:'+p.actual.id : 'slip::'+p.first;
  const summary = p => {
    const logged = p.actual || p.pay.shifts.length;
    const short = logged && p.leftCents < 0;
    const when = p.first > nowDay() ? 'Forecast from '+pretty(p.first) : p.first === nowDay() ? 'Payday today' :
      p.days ? `${p.days} ${p.days===1?'day':'days'} until payday` : 'Past budget';
    return `<div class="cash-figure">
      <div class="eyebrow">${ico('wallet',16)}${short?'Shortfall':'Safe to spend'}</div>
      <div class="total ${short?'late':''}">${logged?money(Math.abs(p.leftCents)):'—'}</div>
      <p>${logged&&p.days&&!short?`<b>${money(p.dailyCents)} a day</b> · `:''}${when}</p>
      <small>${p.actual?'Based on actual pay':logged?'Based on estimated pay':'Enter your take-home pay to start'} · Next ${pretty(p.nextPayDate)}</small></div>`;
  };
  function today() {
    planOffset = 0;
    const p = spendingPlan(getState(),nowDay());
    const warnings = subscriptionSummary(getState(),nowDay()).rows.filter(r => r.warning);
    return `<section class="card cash-today"><div class="cash-head">${summary(p)}
      <div class="actions">${click('nav:money','Money'+ico('arrow',16),'link')}
      ${p.actual?'':button(slipKey(p),'Enter pay','btn quiet')}</div></div>
      ${warnings.length?warning(warnings[0]):''}
      ${warnings.length>1?button('renewals','See all '+warnings.length+' upcoming renewals'+ico('arrow',14)) : ''}</section>`;
  }

  function moneyPage() {
    const p = plan(), subs = subscriptionSummary(getState(),nowDay()), {pots} = records();
    const alerts = subs.rows.filter(r=>r.warning).length;
    const subLabel = alerts ? `<span class="late">${alerts} renewal${alerts===1?'':'s'} soon</span>` : money(subs.monthCents)+' in '+month(subs.first);
    const saved = pots.filter(r => !r.archived).reduce((total,pot) => total+potBalance(getState(),pot),0);
    const shift = (key, n, title) => button(key+':'+n,ico(n<0?'left':'right',17),'icon outline',title);
    const billText = fundsNextMonth(getState().settings) ? month(p.billFirst)+' bills' : 'Bills';
    const {first,last,purchases,billsPaid,billsDue,savedCents,actual,incomeCents} = p;
    const future = first > nowDay();
    return `<section class="card cash-budget" id="cash-budget">
      <div class="cardtop wrap"><div class="rangeline">
        ${shift('period',-1,'Previous payday')}<h2>${pretty(first)} – ${yearDate(last)}</h2>${shift('period',1,'Next payday')}
        ${planOffset?button('period:0','Current'):''}</div>
        ${button('calculator',ico('bag',16)+'Extra shift calculator','btn quiet')}
      </div>
      <div class="cash-overview"><div>${summary(p)}
        <div class="actions">${future?'':button(slipKey(p),actual?'Edit payslip':'Enter actual pay','btn quiet')}
        ${click('new:expenses:'+(planOffset?first:nowDay()),ico('plus',16)+'Expense','btn outline')}</div>
      </div><div class="cash-lines">
        ${line((actual?'Actual':'Estimated')+' pay · '+pretty(first),money(incomeCents))}
        ${line(click('billJump:'+p.billFirst,billText+ico('right',14),'link'),money(billsPaid+billsDue))}
        ${line(savedCents<0?'From savings':'To savings',money(Math.abs(savedCents)))}
        ${line('Other spending',money(purchases))}
        ${actual?`<small>${diff(actual.netCents-p.pay.netCents)} · ${button('slip:'+actual.id,'Compare')}</small>`:''}
      </div></div>
      <p class="hint">${getState().settings.cycle==='payday'?'':'Payday is assumed to be the last day of each work period. '}
      ${fundsNextMonth(getState().settings)?`Includes all ${billText}. `:''}Spending and savings run from payday through ${pretty(last)}. Uses your entries only.</p>
      ${bar('spending','Spending by category',money(purchases))}
        ${p.breakdown.map(({category,items,amount})=>`<details class="cash-category"><summary>${esc(category)} <small>${money(amount)}</small></summary>
          ${items.map(e=>click('edit:expenses:'+e.id,`<span class="rowtext"><strong>${esc(e.title)}</strong><small>${dayName(e.date)}</small></span><strong>${money(e.amount)}</strong>`,'row')).join('')}</details>`).join('')||'<p class="hint">Add an expense to see where your money went.</p>'}
      </details>
      ${bar('pots','Savings pots',money(saved)+' saved')}${potList(pots)}</details>
      ${bar('subscriptions','Subscriptions',subLabel)}${subscriptionList(subs)}</details>
      ${bar('history','Earnings &amp; payslips','Monthly and yearly')}${history()}</details>
    </section>`;
  }

  function potList(pots) {
    const archived = pots.filter(p => p.archived);
    return `<div class="cash-tools"><p>Record money set aside and money taken back.</p>${add('pot','Add pot')}</div>
      ${pots.filter(p => !p.archived).map(p=>{
        const balance = potBalance(getState(),p);
        return `<div class="cash-pot"><div class="payline">
          ${button('pot:'+p.id,esc(p.title)+ico('edit',14),'link','Edit '+p.title)}
          <strong>${money(balance)} / ${money(p.goalCents)}</strong></div>
          <progress value="${Math.min(balance,p.goalCents)}" max="${p.goalCents}" aria-label="${esc(p.title)} saved"></progress>
          <div class="cash-tools">${button('transfer:'+p.id,ico('plus',15)+'Add or withdraw','btn quiet')}
            ${button('transfers:'+p.id,'History'+ico('right',14))}
            <small>${balance>=p.goalCents?'Goal reached':money(p.goalCents-balance)+' to go'}</small></div></div>`;
      }).join('')}
      ${archived.length?`<details><summary>Archived pots (${archived.length})</summary>${archived.map(p=>line(esc(p.title),button('restore:'+p.id,'Restore'))).join('')}</details>`:''}`;
  }

  function subscriptionList(subs) {
    return `<div class="cash-tools"><p>Link a recurring bill to track its cost once.</p>${add('subscription','Add subscription')}</div>
      ${subs.rows.length?`<div class="cash-stats">${line(month(subs.first),money(subs.monthCents))}${line(monthYear(subs.first)+' – '+monthYear(subs.last),money(subs.yearCents))}
        ${line('Monthly average',money(Math.round(subs.yearCents/12)))}</div>
      <p class="hint">Includes scheduled and paid renewals. Tap a name for warning settings.</p>`:''}
      ${subs.rows.map(({bill:b,next,warning:soon,days})=>
        `<div class="row"><div class="rowtext">${button('subscription:'+b.id,esc(b.title)+ico('edit',14))}
        <small class="${soon?'late':''}">${soon?ico('bell',14):''}${billFrequencies[b.frequency]} · ${next?'Next '+dayName(next.date):'No upcoming charge'}</small>
        ${days?`<small>Warn ${days} ${days===1?'day':'days'} before</small>`:''}</div>
        ${click('billView:'+b.id+':'+(next?.date ?? nextBillDate(b,nowDay())),money(next?.amount??b.amount)+ico('right',14),'link','View bill for '+b.title)}</div>`).join('')}`;
  }

  function history() {
    const year = historyYear ?? +nowDay().slice(0,4);
    const h = earningsHistory(getState(),year);
    const changeYear = n => button('year:'+n,ico(n<0?'left':'right',17),'icon outline',n<0?'Previous year':'Next year');
    return `<div class="cash-tools"><div class="rangeline">${changeYear(-1)}<strong>${year}</strong>${changeYear(1)}</div>
      ${add('slip','Add payslip')}</div>
      <div class="cash-stats">${line('Gross',money(h.grossCents))}${line('Take-home',money(h.netCents))}</div>
      <p class="hint">By payday. Actual amounts replace estimates where entered. Logged future shifts are included.</p>
      ${h.months.map(m=>!m.pays.length?'':`<details class="cash-category"><summary>${month(m.first)} <small>${money(m.netCents)}</small></summary>
        ${line('Gross',money(m.grossCents))}
        ${m.pays.map(p=>`<div class="row"><span class="rowtext"><strong>${pretty(p.date)} · ${money(p.netCents)}</strong>
          <small>${p.actual?'Actual · '+diff(p.netCents-p.estimate.netCents):'Estimated'}</small></span>
          ${p.date<=nowDay()?button(p.actual?'slip:'+p.actual.id:'slip::'+p.date,p.actual?'Compare':'Enter pay','btn quiet'):''}</div>`).join('')}
        </details>`).join('')||`<p class="hint">No logged earnings for ${year}.</p>`}
      ${h.unmatched.length?`<p class="hint late">These payslips fall outside the current pay schedule and are excluded. Select one to review.</p>
      ${h.unmatched.map(p=>button('slip:'+p.id,yearDate(p.date)+' · '+money(p.netCents),'btn quiet')).join('')}`:''}`;
  }

  function editor(key, title, body, save, id='', other='') {
    show(`<form class="cash-form" data-finance="${key}" data-record="${esc(id)}">
      ${dialogHead(title)}${body}${formError}
      <div class="dialogfoot">${other}<span></span>
      ${click('close',save?'Cancel':'Close','btn plain')}${save?saveBtn(save):''}</div></form>`);
    updateForm(pop.querySelector('form[data-finance]'));
  }
  const lookup = (rows,id) => {
    const record = rows.find(row=>row.id===id);
    if (!record) throw new RangeError('Refresh your planner to see the latest entries.');
    return record;
  };
  const remove = (key,id) => button('confirm:'+key+':'+id,ico('trash',17),'icon danger','Remove entry');
  function slipDialog(id, date) {
    const p = id ? lookup(records().payslips,id) : null;
    const day = p?.date ?? date ?? fundingPeriod(getState().settings,nowDay()).payDate;
    editor('slip',p?'Compare payslip':'Enter actual pay',
      `<div class="fields">
        ${field('Scheduled payday',dateField(day),'wide')}
        ${field('Take-home (£)',moneyField('net',p?.netCents))}
        ${field('Gross (£, optional)',moneyField('gross',p?.grossCents,0,false))}
      </div><div class="cash-result" aria-live="polite"></div>
      <p class="hint">Take-home pay replaces the estimate in your budget. Your rota stays the same.</p>`,
      'Save payslip',id,p?remove('removeSlip',id):'');
  }
  function potDialog(id) {
    const p = id ? lookup(records().pots,id) : null;
    editor('pot',p?'Edit savings pot':'Add savings pot',
      `<div class="fields">
        ${field('Name',input('title',p?.title,'required maxlength="48" placeholder="e.g. Holiday"'),'wide')}
        ${field('Goal (£)',moneyField('goal',p?.goalCents,0.01))}
        ${field('Already saved (£)',moneyField('opening',p?.openingCents,0,false))}
      </div><p class="hint">Already saved is your starting balance. Use Add or withdraw to change the money available this payday.</p>
      ${p?line('Current balance',money(potBalance(getState(),p))):''}`,
      'Save pot',id,p?button((p.archived?'restore:':'archive:')+id,p.archived?'Restore':'Archive'):'');
  }
  function transfers(id) {
    const p = lookup(records().pots,id);
    const rows = records().transfers.filter(t=>t.potId===id).sort((a,b)=>b.date.localeCompare(a.date));
    editor('transfers',esc(p.title),
      `${line('Current balance',money(potBalance(getState(),p)))}
      ${rows.map(t=>button('transfer:'+id+':'+t.id,
        `<span class="rowtext"><strong>${t.amount<0?'Taken out':'Added'}</strong><small>${yearDate(t.date)}</small></span>
        <strong>${money(t.amount)}</strong>${ico('right',15)}`,'row')).join('')}
      ${line('Starting balance',money(p.openingCents))}`,null,id,add('transfer:'+id,'Add or withdraw'));
  }
  function transferDialog(id,entryId) {
    const p = lookup(records().pots,id);
    const t = entryId ? lookup(records().transfers,entryId) : null;
    editor('transfer',esc(p.title),
      `${line('Current balance',money(potBalance(getState(),p)))}
      <input type="hidden" name="pot" value="${esc(id)}">
      <div class="fields">
        ${field('Action',select('direction',[['add','Add to pot'],['withdraw','Withdraw']],t?.amount<0?'withdraw':'add'),'wide')}
        ${field('Amount (£)',moneyField('value',t?Math.abs(t.amount):null,0.01))}
        ${field('Date',dateField(t?.date ?? nowDay()))}
      </div><p class="hint">This updates your spending budget. No money moves between bank accounts.</p>`,
      'Save entry',entryId,t?remove('removeTransfer',entryId):'');
  }
  function subscriptionDialog(id) {
    const all = getState().bills;
    const existing = id ? lookup(all,id) : null;
    const tags = records().subscriptions;
    const available = all.filter(b=>!tags.some(t=>t.billId===b.id) && nextBillDate(b,nowDay()));
    const days = tags.find(t=>t.billId===id)?.days ?? 3;
    const addBill = `<div class="fields cash-new-bill">
      ${field('Subscription name',input('title','','required maxlength="80" placeholder="e.g. Music streaming"'),'wide')}
      ${field('Cost (£)',moneyField('cost',null,0.01))}
      ${field('Frequency',select('frequency',Object.entries(billFrequencies),'monthly'))}
      ${field('First payment',dateField(nowDay(),true),'wide')}
      <label class="checkline wide"><input type="checkbox" name="debit"> Direct Debit</label>
      <small class="wide">Creates a recurring bill. Direct Debits are marked paid automatically when due.</small></div>`;
    editor('subscription',existing?esc(existing.title):'Add subscription',
      `${existing?`<p class="hint">${billFrequencies[existing.frequency]} · ${money(existing.amount)} · ${click('billView:'+id+':'+nextBillDate(existing,nowDay()),'View bill','link')}</p>`:
        field('Track a bill',select('billId',[...available.map(b=>[b.id,b.title+' · '+money(b.amount)]),['','Create a new bill']],available[0]?.id??''))+addBill}
       ${field('Renewal warning',select('days',warningDays.map(n=>[n,n===0?'Off':n===1?'1 day before':n+' days before']),days))}
       <p class="hint">Warnings appear on Today and Money before each unpaid renewal. The cost is counted once in bills.</p>`,
       'Save',id,existing?button('confirm:untrack:'+id,'Stop tracking','link danger'):'');
  }
  function calculator() {
    editor('calculator','Extra shift calculator',
      `<div class="fields">
        ${field('Shift date',dateField(nowDay(),true),'wide')}
        ${field('Start',input('start','09:00','required','time'))}${field('End',input('end','17:00','required','time'))}
        ${field('Hourly rate (£)',moneyField('rate',getState().settings.rateCents||null))}
        ${field('Break (minutes)',input('pause','','min="0" max="1499" placeholder="Automatic"','number'))}
        ${field('Rate multiplier',input('factor',1,'required min="1" max="4" step="0.01"','number'))}
        ${field('After paid hours',input('threshold',0,'required min="0" max="25" step="0.01"','number'))}
      </div><div class="cash-result" aria-live="polite"></div>
      <p class="hint">Adds one shift to your estimates for that pay period. Your rota stays unchanged.</p>`);
  }
  function previewSlip(v) {
    if (!v.date) return '';
    const state = getState();
    const target = fundingPeriod(state.settings,v.date);
    if (target.payDate !== v.date) return `<p class="hint late">Choose a scheduled payday, such as ${yearDate(target.payDate)}.</p>`;
    const pay = finances(state,target.first);
    const compare = (label,actual,estimate) => line('Estimated '+label,money(estimate))+
      (actual===null?'':`<small>${diff(actual-estimate)}</small>`);
    const net = pence(v.net), gross = pence(v.gross);
    return `<small>Work from ${yearDate(pay.first)} to ${yearDate(pay.last)}</small>
      ${compare('take-home',net,pay.netCents)}${compare('gross',gross,pay.grossCents)}
      ${gross!==null&&net!==null?compare('deductions',gross-net,pay.grossCents-pay.netCents):''}`;
  }
  function previewShift(v) {
    if (!v.date || !v.rate || !v.start || !v.end) return '<p class="hint">Enter your hours and rate to see an estimate.</p>';
    const result = extraShift(getState(),{date:v.date,start:v.start,end:v.end,rateCents:pence(v.rate),
      breakMinutes:v.pause===''?null:Number(v.pause), ratePercent:Math.round(+v.factor*100), premiumAfter:Math.round(+v.threshold*60)});
    return `<div class="calc"><span>Extra take-home</span><strong>${money(result.netCents)}</strong>
      <small>${hours(result.paidMinutes)} paid · ${result.breakMinutes} min break · Payday ${yearDate(result.payDate)}</small></div>
      ${line('Extra gross',money(result.grossCents))}
      ${line('Extra tax and NI',money(result.taxCents+result.niCents))}`;
  }
  function updateForm(form) {
    const key = form.dataset.finance;
    if (key==='subscription') {
      const area = form.querySelector('.cash-new-bill');
      if (!area) return;
      area.hidden = Boolean(form.elements.billId.value);
      for (const control of area.querySelectorAll('select,input')) control.disabled = area.hidden;
      return;
    }
    if (key!=='slip' && key!=='calculator') return;
    const result = form.querySelector('.cash-result');
    const v = Object.fromEntries(new FormData(form));
    try {result.innerHTML = key==='slip'?previewSlip(v):previewShift(v);}
    catch (e) {result.textContent=e.message;}
  }
  function confirmRemove(key,id) {
    const messages = {
      untrack:['Stop tracking?','The recurring bill stays active. Its cost still counts in your budget.','Stop tracking'],
      removeTransfer:['Remove entry?','Your savings balance and spending budget will be recalculated.','Remove'],
      removeSlip:['Remove payslip?','The estimated pay from your rota will apply again.','Remove'],
    };
    const [title,message,label] = messages[key];
    editor(key,title,`<p>${message}</p>`,label,id);
  }
  function action(key,id,extra) {
    if (key==='renewals') {
      ctx.go('money');
      const panel = ctx.root.querySelector('#cash-subscriptions');
      panel.open = true;
      panel.scrollIntoView({block:'start'});
    } else if (key==='period') {
      planOffset = +id ? planOffset + Number(id) : 0;
      shell();
    } else if (key==='year') {
      historyYear = (historyYear ?? +nowDay().slice(0,4)) + Number(id);
      shell();
    } else if (key==='pot') potDialog(id);
    else if (key==='transfer') transferDialog(id,extra);
    else if (key==='transfers') transfers(id);
    else if (key==='slip') slipDialog(id,extra);
    else if (key==='calculator') calculator();
    else if (key==='subscription') subscriptionDialog(id);
    else if (key==='confirm') confirmRemove(id,extra);
    else if (key==='archive' || key==='restore') return change({type:'finance',action:key,id},key==='archive'?'Pot archived':'Pot restored');
  }
  function submit(form,v) {
    const key = form.dataset.finance, id = form.dataset.record || undefined;
    let data;
    if (key==='slip') {
      data = {date:v.date,netCents:pence(v.net),grossCents:pence(v.gross)};
      historyYear = +v.date.slice(0,4);
    } else if (key==='pot') data = {title:v.title,goalCents:pence(v.goal),openingCents:pence(v.opening)??0};
    else if (key==='transfer') data = {date:v.date,potId:v.pot,amount:pence(v.value)*(v.direction==='add'?1:-1)};
    else if (key==='subscription') {
      data = {days:+v.days,billId:id||v.billId};
      if (!data.billId) data.bill = {title:v.title,date:v.date,frequency:v.frequency,amount:pence(v.cost),directDebit:!!v.debit};
    } else if (!['removeSlip','removeTransfer','untrack'].includes(key)) return;
    const message = {slip:'Actual pay saved',pot:'Pot saved',transfer:'Savings updated',subscription:'Subscription saved',
      removeSlip:'Payslip removed',removeTransfer:'Entry removed',untrack:'Subscription removed from tracking'};
    return change({type:'finance',action:key,id,data},message[key]);
  }
  return {today,money:moneyPage,action,submit,input:el=>updateForm(el.form),
    reset(){planOffset=0;historyYear=undefined;}};
}
