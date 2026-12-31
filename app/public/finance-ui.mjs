import { payPeriodForMonth, periodOffset } from './tax.mjs';
import { billFrequencies, nextBillDate } from './bills.mjs';
import { finances, fundsNextMonth } from './model.mjs';
import { financeData, warningDays, fundingPeriod, spendingPlan, earningsHistory, extraShift, potBalance, subscriptionSummary } from './budget.mjs';
import { annualTargets, checkPayslip, spendingTrend } from './budget.mjs';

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
  const warning = row => click('billView:'+(row.next.billId??row.bill.id)+':'+row.next.date,
    `${ico('bell',15)}<span><b>${esc(row.bill.title)}</b> renewal · ${dayName(row.next.date)} · ${money(row.next.amount)}</span>`,'cash-warning');
  const slipKey = p => p.actual ? 'slip:'+p.actual.id : 'slip::'+p.first;
  let tab='budget';
  function tabs(){
    const options=[['budget','Budget'],['bills','Bills'],['pay','Pay']];
    return `<div class="tabs budget-tabs" role="group" aria-label="Budget views">${options.map(([key,label])=>
      `<button class="tab${tab===key?' selected':''}" type="button" data-act="fin:tab:${key}" aria-pressed="${tab===key}">${label}</button>`).join('')}</div>`;
  }
  function pickDate(date,bill=false){
    const s=getState().settings;
    const current=fundingPeriod(s,nowDay());
    const target=bill&&fundsNextMonth(s)?payPeriodForMonth(date,s,-1):fundingPeriod(s,date);
    planOffset=periodOffset(current.first,target.first,s);
  }
  function heading(){
    if(tab==='pay')return '<h1>Pay &amp; earnings</h1>';
    const p=plan();
    const s=getState().settings;
    const label=fundsNextMonth(s)?pretty(p.billFirst,{month:'long',year:'numeric'}):pretty(p.first)+' – '+yearDate(p.last);
    const detail=fundsNextMonth(s)?'From '+pretty(p.first)+' pay':'Paid '+pretty(p.first);
    return `<div class="budget-period">
      <div class="range-picker">${button('period:-1',ico('left',17),'icon','Previous budget')}
        <h1>${label}</h1>${button('period:1',ico('right',17),'icon','Next budget')}</div>
      ${planOffset?button('period:0','Current budget','link'):`<small>${detail}</small>`}</div>`;
  }
  const funded=p=>p.openingCents!=null||p.carryCents||p.actual||p.pay.shifts.length;
  function balance(p,compact=false) {
    const known=funded(p),short=p.leftCents<0;
    const label=short?(known?'Shortfall':'Expenses to cover'):'Available to spend';
    const when=p.first>nowDay()?'From '+pretty(p.first):p.days? p.days+' '+(p.days===1?'day':'days')+' left':'Period ended';
    const status=p.openingCents!=null?'Opening balance':p.actual?'Actual pay':'Estimated pay';
    const sub=known?(!short&&p.days?`<b>${money(p.dailyCents)} a day</b> · `:'')+when+(p.days&&p.first<=nowDay()?' · Payday '+pretty(p.nextPayDate):''):'Enter pay or set an opening balance';
    const percent=p.availableCents?Math.min(100,Math.max(0,Math.round(p.leftCents/p.availableCents*100))):0;
    return `<div class="cash-figure">
      <div class="eyebrow">${compact?ico('wallet',16):''}${label}</div>
      <div class="total${short?' late':''}">${known||short?money(Math.abs(p.leftCents)):'—'}</div>
      <p>${sub}</p>
      ${p.lowBalance&&!short?`<small class="late">Low balance · below ${money(p.lowCents)}</small>`:''}
      ${!compact&&known&&p.availableCents>0?`<progress value="${percent}" max="100" aria-label="${percent}% of your budget left"></progress>`:''}
      ${compact&&known&&!p.actual&&p.openingCents==null?`<small>${status}</small>`:''}</div>`;
  }
  function today(){
    const p=spendingPlan(getState(),nowDay());
    const warnings=subscriptionSummary(getState(),nowDay()).rows.filter(r=>r.warning);
    return `<section class="card cash-today"><div class="cash-head">${balance(p,true)}
      <div class="actions">${click('nav:money','Budget'+ico('arrow',15),'link')}
      ${click('new:expenses',ico('plus',16)+'Expense','btn quiet','Add expense')}</div></div>
      ${warnings.length?warning(warnings[0]):''}
      ${warnings.length>1?button('renewals','All renewals'+ico('right',14)):''}</section>`;
  }
  function budgetLine(action,title,value){
    return click(action,`<span>${title} ${ico('right',14)}</span><strong>${value}</strong>`,'budget-line');
  }
  const deduction=value=>(value>0?'−':value<0?'+':'')+money(Math.abs(value));
  function budget(p){
    const {actual,first,last,openingCents,carryCents}=p;
    const opening=openingCents!=null;
    const incomeLabel=opening?'Opening balance':actual?'Income':funded(p)?'Estimated income':'Add income';
    const incomeAction=opening?'limits:budget:'+first:first>nowDay()?'fin:tab:pay':'fin:'+slipKey(p);
    const reserved=p.billsPaid+p.billsDue;
    const due=p.bills.filter(b=>b.status==='due');
    const purchases=p.expenses.slice().reverse().sort((a,b)=>b.date.localeCompare(a.date)||(b.createdMs??0)-(a.createdMs??0));
    const recent=purchases.slice(0,4).map(purchaseRow).join('');
    const name=first<=nowDay()&&last>=nowDay()?'Recent spending':'Spending';
    return `<section class="card budget-summary" id="cash-budget">
      <div class="budget-hero">${balance(p)}
        <div class="budget-math">
          ${budgetLine(incomeAction,incomeLabel,money(opening?openingCents:p.incomeCents))}
          ${carryCents?budgetLine('limits:budget:'+first,'Rolled over','+'+money(carryCents)):''}
          ${budgetLine('fin:tab:bills','Bills',deduction(reserved))}
          ${budgetLine('fin:spending','Spending',deduction(p.purchases))}
          ${budgetLine('fin:pots','Savings',deduction(p.savedCents))}
        </div>
      </div>
      <div class="budget-controls">
        ${click('new:expenses:'+(planOffset?first:nowDay()),ico('plus',18)+'Add expense','btn primary')}
        ${click('limits:budget:'+first,ico('settings',16)+'Budget settings','link','Budget settings')}
      </div>
    </section>
    <div class="columns budget-lists">
      <section class="card"><div class="cardtop"><h2>${due[0]?.date<nowDay()?'Bills due':'Upcoming bills'}</h2>${button('tab:bills','See all'+ico('right',14))}</div>
        ${due.length?due.slice(0,3).map(b=>click('billView:'+b.billId+':'+b.date,
          `<span class="rowtext"><strong>${esc(b.title)}</strong><small class="${b.date<nowDay()?'late':''}">${b.date<nowDay()?'Overdue · ':''}${dayName(b.date)}${b.directDebit?' · Direct Debit':''}</small></span>
          <strong>${b.estimated?'~':''}${money(b.amount)}</strong>`,'row')).join(''):`<p class="budget-empty">${p.bills.length?'All sorted for this budget.':'No bills due in this budget.'}</p>`}
      </section>
      <section class="card"><div class="cardtop"><h2>${name}</h2>${button('spending','See all'+ico('right',14))}</div>
        ${recent||'<p class="budget-empty">Your purchases will appear here.</p>'}
        <div class="cash-tools">${button('categories','Category budgets'+ico('right',14),'link category-link')}
          ${button('trend','Trends'+ico('right',14),'link category-link')}</div>
      </section>
    </div>`;
  }
  function purchaseRow(e){
    return click('edit:expenses:'+e.id,`<span class="rowtext"><strong>${esc(e.title)}</strong><small>${dayName(e.date)}${e.category&&e.category!=='Other'?' · '+esc(e.category):''}</small></span><strong>${money(e.amount)}</strong>`,'row');
  }
  function trend() {
    const rows=spendingTrend(getState(),nowDay());
    const max=Math.max(...rows.map(r=>r.amount),1);
    show(`${dialogHead('Spending trends')}
      <p class="hint">Purchases from your last six budgets, excluding bills and savings. The current budget runs through today.</p>
      ${rows.map((r,i)=>`<div class="target-line">
        ${line(i===5?'Since '+pretty(r.first):pretty(r.first)+' – '+pretty(r.last),money(r.amount))}
        <progress max="${max}" value="${r.amount}" aria-label="Spending from ${yearDate(r.first)}"></progress>
        <small>${money(Math.round(r.amount/r.days))} per day · ${r.days} ${r.days===1?'day':'days'}</small>
      </div>`).join('')}
      <p class="hint">Only logged purchases appear here. A blank period may mean you have no entries yet.</p>`);
  }
  function spending(categories){
    const p=plan(),items=p.expenses.slice().reverse().sort((a,b)=>b.date.localeCompare(a.date)||(b.createdMs??0)-(a.createdMs??0));
    const category=({category,amount,items,limitCents,remainingCents})=>{
      const capped=limitCents!=null;
      return `<div class="target-line"><div class="payline">${click('limits:category:'+p.first+':'+category,esc(category)+ico('edit',14),'link')}<strong>${money(amount)}${capped?' / '+money(limitCents):''}</strong></div>
        ${capped?`<progress max="${limitCents}" value="${Math.min(amount,limitCents)}" aria-label="${esc(category)} spending"></progress>
          <small class="${remainingCents<0?'late':''}">${money(Math.abs(remainingCents))} ${remainingCents<0?'over budget':'left'}</small>`:''}
        ${items.length?`<details><summary>${items.length} purchase${items.length===1?'':'s'}</summary>${items.map(purchaseRow).join('')}</details>`:''}</div>`;
    };
    show(`${dialogHead(categories?'Category budgets':'Spending')}
      <p class="hint">${pretty(p.first)} – ${yearDate(p.last)} · ${money(p.purchases)} spent</p>
      <div class="cash-tools">${categories?click('limits:category:'+p.first,ico('plus',16)+'Set a budget','btn quiet')+button('spending','All spending'):button('categories','Category budgets'+ico('right',14))}</div>
      ${(categories?p.breakdown.map(category):items.map(purchaseRow)).join('')||'<p class="budget-empty">No purchases yet.</p>'}`);
  }
  function moneyPage(){
    if(tab==='pay')return ctx.payPage()+`<section class="card history-card"><h2>Earnings &amp; payslips</h2>${history()}</section>`;
    const p=plan();
    if(tab==='budget')return budget(p);
    const subs=subscriptionSummary(getState(),nowDay()>=p.billFirst&&nowDay()<=p.billLast?nowDay():p.billFirst), alerts=subs.rows.filter(r=>r.warning).length;
    const label=alerts?alerts+' renewals soon':money(subs.monthCents)+' in '+month(subs.first);
    const annual=annualTargets(getState(),nowDay());
    return ctx.billsCard(p)+`<section class="card subscription-list">${bar('subscriptions','Subscriptions',label)}${subscriptionList(subs)}</details></section>`+
      (annual.length?`<section class="card subscription-list">${bar('annual','Annual bills',money(annual.reduce((sum,row)=>sum+row.monthly,0))+' / month')}${annualList(annual)}</details></section>`:'');
  }

  function annualList(rows) {
    return `<p class="hint">Monthly targets divide each upcoming bill by 12. You may need more if it’s due soon. Withdraw the savings when the bill falls due to cover it in that budget.</p>
      ${rows.map(({bill,pot,monthly,needed})=>`<div class="annual-target">
        ${line(esc(bill.title),money(monthly)+' / month')}
        <small>${money(bill.amount)} due ${yearDate(bill.date)}${pot?' · '+(needed?money(needed)+' left to save':'Fully saved'):''}</small>
        ${pot?button('transfer:'+pot.id,esc(pot.title)+' · Add or withdraw'+ico('right',14)):button('pot::'+bill.billId,ico('plus',15)+'Start a savings pot')}
      </div>`).join('')}`;
  }

  function potList(pots) {
    const archived = pots.filter(p => p.archived);
    const annual=annualTargets(getState(),nowDay());
    return `<div class="cash-tools"><p>Record money set aside and money taken back.</p>${add('pot','Add pot')}</div>
      ${annual.length?`<details><summary>Annual bills</summary>${annualList(annual)}</details>`:''}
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
        ${click('billView:'+(next?.billId??b.id)+':'+(next?.date??nextBillDate(b,subs.first)??b.date),money(next?.amount??b.amount)+ico('right',14),'link','View bill for '+b.title)}</div>`).join('')}`;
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
  function potDialog(id, billId) {
    const p = id ? lookup(records().pots,id) : null;
    const choices=annualTargets(getState(),nowDay()).filter(row=>!row.pot||row.pot.id===id);
    const selected=billId??p?.billId;
    const suggested=choices.find(row=>row.bill.billId===selected)?.bill;
    const targets=[['','No link'],...choices.map(({bill,monthly})=>[bill.billId,bill.title+' · '+money(monthly)+'/month'])];
    if (selected && !suggested) targets.push([selected,'No upcoming payment']);
    editor('pot',p?'Edit savings pot':'Add savings pot',
      `<div class="fields">
        ${field('Name',input('title',p?.title??suggested?.title.slice(0,48).replace(/[\uD800-\uDBFF]$/,''),'required maxlength="48" placeholder="e.g. Holiday"'),'wide')}
        ${field('Goal (£)',moneyField('goal',p?.goalCents??suggested?.amount,0.01))}
        ${field('Already saved (£)',moneyField('opening',p?.openingCents,0,false))}
        ${targets.length>1?field('Annual bill (optional)',select('billId',targets,selected??''),'wide'):''}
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
    const available = all.filter(b=>b.frequency!=='once'&&!tags.some(t=>t.billId===b.id) && nextBillDate(b,nowDay()));
    const days = tags.find(t=>t.billId===id)?.days ?? 3;
    if (!existing && !available.length) return ctx.addSubscription();
    editor('subscription',existing?esc(existing.title):'Track a subscription',
      `${existing?`<p class="hint">${billFrequencies[existing.frequency]} · ${money(existing.amount)}</p>`:
        field('Existing bill',select('billId',available.map(b=>[b.id,b.title+' · '+money(b.amount)]),available[0].id))}
       ${field('Renewal warning',select('days',warningDays.map(n=>[n,n===0?'Off':n===1?'1 day before':n+' days before']),days))}
       <p class="hint">Warnings appear in the planner. The bill is counted once.</p>
       ${!existing?button('newSubscription',ico('plus',16)+'Create a new bill'):''}`,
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
    const notes=[];
    if (net!==null && net>=0 && (gross===null || gross>=0)) {
      const check=checkPayslip(state,pay,net,gross);
      if (gross===null) {
        if (check.netGap) notes.push('Enter gross pay to check earnings and deductions separately.');
      } else {
        if (check.grossGap) {
          notes.push('Check shifts near the cutoff, overtime rates, leave and unpaid breaks.');
          if (check.matches.length) notes.push('The gross difference matches the value of '+check.matches.slice(0,3).map(r=>esc(r.title)+' on '+pretty(r.date)).join(' or ')+'. This is a clue only.');
        }
        if (check.deductionGap) notes.push('At your actual gross pay, deductions are '+money(Math.abs(check.deductionGap))+(check.deductionGap>0?' higher':' lower')+' than estimated. Check tax, NI and other payslip adjustments.');
        if (!check.grossGap && !check.deductionGap) notes.push('Gross and take-home pay match your rota estimate.');
      }
    }
    return `<small>Work from ${yearDate(pay.first)} to ${yearDate(pay.last)}</small>
      ${compare('take-home',net,pay.netCents)}${compare('gross',gross,pay.grossCents)}
      ${gross!==null&&net!==null?compare('deductions',gross-net,pay.grossCents-pay.netCents):''}
      ${notes.length?`<div class="slip-check"><strong>Payslip check</strong>${notes.map(note=>'<p>'+note+'</p>').join('')}</div>`:''}`;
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
    if (key==='tab') {
      tab=id;
      shell();
      window.scrollTo(0,0);
    } else if(key==='trend')trend();
    else if(key==='categories'||key==='spending')spending(key==='categories');
    else if(key==='pots'){
      const pots=records().pots;
      show(`${dialogHead('Savings pots')}${potList(pots)}${formError}`);
    } else if (key==='renewals') {
      ctx.go('money');tab='bills';shell();
      const panel = ctx.root.querySelector('#cash-subscriptions');
      panel.open = true;
      panel.scrollIntoView({block:'start'});
    } else if (key==='period') {
      planOffset = +id ? planOffset + Number(id) : 0;
      shell();
    } else if (key==='year') {
      historyYear = (historyYear ?? +nowDay().slice(0,4)) + Number(id);
      shell();
    } else if (key==='pot') potDialog(id,extra);
    else if (key==='transfer') transferDialog(id,extra);
    else if (key==='transfers') transfers(id);
    else if (key==='slip') slipDialog(id,extra);
    else if (key==='calculator') calculator();
    else if (key==='newSubscription')return ctx.addSubscription();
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
    } else if (key==='pot') data = {title:v.title,goalCents:pence(v.goal),openingCents:pence(v.opening)??0,billId:v.billId||null};
    else if (key==='transfer') data = {date:v.date,potId:v.pot,amount:pence(v.value)*(v.direction==='add'?1:-1)};
    else if (key==='subscription') {
      data = {days:+v.days,billId:id||v.billId};

    } else if (!['removeSlip','removeTransfer','untrack'].includes(key)) return;
    const message = {slip:'Actual pay saved',pot:'Pot saved',transfer:'Savings updated',subscription:'Subscription saved',
      removeSlip:'Payslip removed',removeTransfer:'Entry removed',untrack:'Subscription removed from tracking'};
    return change({type:'finance',action:key,id,data},message[key]);
  }
  return {tabs,heading,pickDate,today,money:moneyPage,period:plan,action,submit,input:el=>updateForm(el.form),
    reset(target='budget'){planOffset=0;historyYear=undefined;tab=target;}};
}
