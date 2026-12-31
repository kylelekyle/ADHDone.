import { billFrequencies, nextBillDate } from './bills.mjs';
import { expenseCategories, warningDays } from './budget.mjs';
import { addDays } from './pay.mjs';
import { suggestedCategory } from './expense.mjs';

const dateAttrs='min="2000-01-01" max="2099-12-31"';
const check=(name,label,checked=false)=>`<label class="checkline"><input type="checkbox" name="${name}" ${checked?'checked':''}>${label}</label>`;
const reveal=(box,active)=>{
  box.hidden=!active;
  box.disabled=!active;
};

export function createExpense(ctx) {
  const {getState,nowDay,pretty,click,ico,esc,field,input,select,formError,saveBtn,dialogHead,pop,show,change}=ctx;
  function open(date,expenseId,billId,defaults={}) {
    const state=getState();
    const original=expenseId && state.expenses.find(e=>e.id===expenseId);
    const bill=billId && state.bills.find(b=>b.id===billId);
    if ((expenseId&&!original)||(billId&&!bill)) throw new RangeError('Refresh to find this payment.');
    const item=original||bill||{};
    const subscription=state.settings.finance?.subscriptions?.find(t=>t.billId===billId);
    const isSub=!!(subscription || defaults.subscription);
    const isBill=!!(bill || defaults.bill || isSub);
    const title=bill?'Edit bill':original?'Edit expense':isBill?'Add bill':'Add expense';
    const value=item.amount?(item.amount/100).toFixed(2):'';
    const when=original?.date||date||nowDay();
    const frequency=bill?.frequency||'monthly';
    const endDate=bill?.until && frequency!=='once'?bill.until:'';
    const currentCategory=item.category || (isSub?'Subscriptions':'');
    const warningChoices=warningDays.map(n=>[n,n?n+(n===1?' day before':' days before'):'Off']);
    const canNotify=state.push || bill?.phone;
    show(`<form data-expense="${bill?'editBill':'save'}" data-record="${esc(billId||expenseId||'')}" data-date="${esc(when)}">
      ${dialogHead(title)}
      ${bill?`<p class="hint">Changes apply from ${pretty(when,{day:'numeric',month:'short',year:'numeric'})} onwards.</p>`:''}
      <div class="fields">
        ${field('Amount (£)',input('amount',value,'inputmode="decimal" min="0.01" max="1000000" step="0.01" required placeholder="0.00" autocomplete="off"','number'),'wide entry-amount')}
        ${field('What was it? (optional)',input('title',item.title||'','maxlength="80" autocomplete="off" placeholder="e.g. Lunch"'),'wide entry-title')}
        ${field('Category',select('category',[['','Uncategorised'],...expenseCategories.filter(c=>c!=='Other').map(c=>[c,c])],currentCategory==='Other'?'':currentCategory),'entry-category')}
        ${field('Date',input('date',when,dateAttrs+' required','date'),'entry-date')}
      </div>
      ${bill?'':check('bill','This is a bill',isBill)}
      <fieldset class="bill-fields" hidden>
        ${field('Repeats',select('frequency',Object.entries(billFrequencies),frequency))}
        <p class="expense-dates" aria-live="polite"></p>
        ${original?'<p class="hint">This purchase becomes the first paid bill. It will only count once.</p>':''}
        ${check('directDebit','Direct Debit',bill?.directDebit)}
        <p class="expense-debit hint" hidden>Marked paid on the due date, without checking your bank.</p>
        <fieldset class="expense-sub">
          ${check('subscription','Subscription',isSub)}
          <fieldset class="expense-warning">
            ${field('Renewal warning in app',select('days',warningChoices,subscription?.days??3))}
          </fieldset>
        </fieldset>
        ${check('variable','Amount varies',bill?.variable)}
        <p class="expense-variable hint" hidden>Budget this estimate. You can enter the actual amount for each payment.</p>
        <details class="bill-more">
          <summary>More options</summary>
          ${!original&&!bill?check('paid','First payment already paid'):''}
          ${canNotify?check('phone','Remind me by phone at 09:00 on the due date',bill?.phone):''}
          ${check('monthEnd','Always use the last day of the month',bill?.monthEnd)}
          ${field('End date (optional)',input('until',endDate,dateAttrs,'date'),'entry-end')}
        </details>
      </fieldset>
      ${original||bill?'':`<fieldset class="expense-repeat">
        <details><summary>More options</summary>
          <div class="fields">${field('Repeat expense',select('every',[[0,'Once'],[1,'Daily'],[7,'Weekly'],[14,'Every 2 weeks'],[28,'Every 4 weeks']],0))}
          ${field('Total entries',input('copies',4,'min="2" max="52" required','number'),'entry-count')}</div>
        </details></fieldset>`}
      ${formError}
      <div class="dialogfoot">
        ${original?click('remove:expenses:'+original.id,ico('trash',17),'icon danger','Delete expense'):''}
        <span></span>${click('close','Cancel','btn plain')}${saveBtn('Save expense')}
      </div>
    </form>`);
    const form=pop.querySelector('form[data-expense]');
    update(form);
    form.elements.amount.focus();
  }

  function update(form,el) {
    const state=getState(), e=form.elements;
    const edit=form.dataset.expense==='editBill';
    const original=!edit && form.dataset.record;
    const tag=e.category;
    if (el===tag) {
      tag.dataset.chosen='1';
      if (tag.value==='Subscriptions' && !edit) {
        e.bill.checked=true;
        e.subscription.checked=true;
        if (e.frequency.value==='once') e.frequency.value='monthly';
      }
    }
    if (el===e.title && !tag.dataset.chosen && !form.dataset.record) {
      const suggestion=suggestedCategory(state,e.title.value);
      tag.value=suggestion==='Other'?'':suggestion;
    }
    const bill=edit || e.bill.checked;
    const converting=!!(bill && original);
    const repeated=e.frequency.value!=='once';
    if (!edit && !original) form.querySelector('#dialogtitle').textContent=bill?'Add bill':'Add expense';
    form.querySelector('.entry-title span').textContent=bill?'Bill name':'What was it? (optional)';
    e.title.placeholder=bill?'e.g. Broadband':'e.g. Lunch';
    e.title.required=bill;
    form.querySelector('.entry-date span').textContent=converting?'Paid on':!bill?'Date':!repeated?'Due date':edit?'Next due':'First payment';
    form.querySelector('.entry-amount span').textContent=bill && e.variable.checked?'Estimate (£)':'Amount (£)';
    form.querySelector('[type=submit]').textContent=edit?'Save schedule':bill?(converting?'Convert to bill':'Save bill'):original?'Save changes':'Save expense';
    if (e.every) {
      reveal(form.querySelector('.expense-repeat'),!bill);
      form.querySelector('.entry-count').hidden=e.copies.disabled=e.every.value==='0';
    }
    if (converting) e.date.value=form.dataset.date;
    e.date.disabled=converting;
    reveal(form.querySelector('.bill-fields'),bill);
    const endAvailable=bill && ['monthly','quarterly'].includes(e.frequency.value);
    e.monthEnd.closest('label').hidden=e.monthEnd.disabled=!endAvailable;
    if (!endAvailable) e.monthEnd.checked=false;
    const dt=e.date;
    if (e.monthEnd.checked && !converting && dt.value && dt.validity.valid && dt.value!==dt.dataset.adjusted) {
      dt.dataset.chosen=dt.value;
      dt.dataset.adjusted=new Date(Date.UTC(+dt.value.slice(0,4),+dt.value.slice(5,7),0)).toISOString().slice(0,10);
      dt.value=dt.dataset.adjusted;
    } else if (!e.monthEnd.checked && dt.dataset.adjusted) {
      if (dt.value===dt.dataset.adjusted) dt.value=dt.dataset.chosen;
      delete dt.dataset.chosen;
      delete dt.dataset.adjusted;
    }
    if (!bill) return;

    const debit=e.directDebit.checked;
    form.querySelector('.expense-debit').hidden=!debit;
    form.querySelector('.expense-variable').hidden=!e.variable.checked;
    reveal(form.querySelector('.expense-sub'),repeated);
    reveal(form.querySelector('.expense-warning'),repeated && e.subscription.checked);
    if (e.phone) e.phone.closest('label').hidden=e.phone.disabled=debit;
    e.until.min=dt.value;
    e.until.closest('label').hidden=e.until.disabled=!repeated;
    if (converting && endAvailable) {
      const last=addDays(dt.value,1).endsWith('-01');
      e.monthEnd.closest('label').hidden=e.monthEnd.disabled=!last;
      if (!last)e.monthEnd.checked=false;
    }
    form.querySelector('.bill-more').hidden=!repeated && !e.paid && (!e.phone || debit);
    const dates=form.querySelector('.expense-dates');
    dates.textContent='';
    if (!repeated || !dt.value || !dt.validity.valid) return;
    if (!e.until.validity.valid) {
      form.querySelector('.bill-more').open=true;
      dates.textContent='Choose an end date on or after the first payment.';
      return;
    }
    const prior=edit && state.bills.find(b=>b.id===form.dataset.record);
    const keep=prior && prior.frequency===e.frequency.value && form.dataset.date===dt.value && !prior.monthEnd;
    const sample={date:dt.value,frequency:e.frequency.value,until:e.until.value||null,monthEnd:e.monthEnd.checked,
      anchorDay:keep?prior.anchorDay:+dt.value.slice(-2)};
    const following=nextBillDate(sample,addDays(dt.value,1));
    dates.textContent=following?'Then '+pretty(following,{day:'numeric',month:'short',year:'numeric'}):'One payment before the end date';
  }

  function submit(form,v) {
    const action=form.dataset.expense;
    const id=form.dataset.record || undefined;
    const bill=action==='editBill'||!!v.bill;
    const data={bill,title:v.title,amount:Math.round(Number(v.amount)*100),category:v.category||'Other',date:v.date||form.dataset.date};
    if (bill) Object.assign(data,{frequency:v.frequency,until:v.until||null,monthEnd:!!v.monthEnd,directDebit:!!v.directDebit,
      subscription:!!v.subscription,days:Number(v.days??3),phone:!!v.phone,paid:!!v.paid,variable:!!v.variable});
    else if (Number(v.every)) Object.assign(data,{every:Number(v.every),copies:Number(v.copies)});
    const message=action==='editBill'?'Schedule saved':bill?id?'Expense converted to bill':'Bill added':id?'Expense updated':'Expense added';
    return change({type:'expense',action,id,date:form.dataset.date,data},message);
  }
  function action(key,id) {
    if (key==='undo') return change({type:'expense',action:'undo',id:id??getState().settings.expenseUndo?.id},'Undone');
  }
  return {open,submit,action,input:el=>update(el.form,el)};
}
