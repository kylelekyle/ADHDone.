import { expenseCategories, spendingPlan } from './budget.mjs';

export function createLimits(ctx) {
  const {getState, pretty, money, click, field, input, select, formError, saveBtn, dialogHead, pop, change, show} = ctx;
  const pounds = amount => amount == null ? '' : (amount/100).toFixed(2);
  const pence = value => Math.round(Number(value)*100);
  const dateLabel = date => pretty(date,{day:'numeric',month:'short',year:'numeric'});
  const moneyAttrs = 'step="0.01" max="1000000" inputmode="decimal"';
  function editor(key,date,title,body,save) {
    show(`<form class="cash-form" data-limits="${key}" data-date="${date}">
      ${dialogHead(title)}
      ${body}
      ${formError}<div class="dialogfoot"><span></span>
        ${click('close','Cancel','btn plain')}${saveBtn(save)}
      </div></form>`);
    return pop.querySelector('form[data-limits]');
  }

  function budgetDialog(plan) {
    const {first, nextPayDate, availableCents, openingCents, rollover} = plan;
    const manual = openingCents !== null;
    const form = editor('budget',first,'Budget settings',`
      <p class="hint">For the budget starting ${dateLabel(first)}.</p>
      <label class="checkline"><input type="checkbox" name="manual" ${manual?'checked':''}>Use an opening balance</label>
      <p class="hint">This replaces pay and any money carried in for this budget only. Your payslip stays the same.</p>
      <div data-balance ${manual?'':'hidden'}>
        ${field('Opening balance (£)',input('opening',pounds(availableCents),moneyAttrs+' min="0" required','number'))}
        <p class="hint">Enter the full amount before bills, spending and savings are deducted.</p>
      </div>
      <label class="checkline"><input type="checkbox" name="rollover" ${rollover?'checked':''}>Roll over leftover money</label>
      <p class="hint">Add any positive remainder to your next budget on ${dateLabel(nextPayDate)}. Continues each payday until switched off.</p>
      <div class="fields low-setting">${field('Warn me below (£)',input('low',pounds(plan.lowCents),moneyAttrs+' min="0.01" placeholder="Off"','number'),'wide')}</div>
      <p class="hint">Show a quiet warning on Today and Budget when less than this is available. Applies each payday. Leave blank to turn off.</p>`,
      'Save budget');
    const {manual:toggle,opening} = form.elements;
    const update = () => {
      form.querySelector('[data-balance]').hidden = opening.disabled = !toggle.checked;
    };
    toggle.onchange = () => {
      update();
      if (toggle.checked) {
        opening.focus();
        opening.select();
      }
    };
    update();
  }

  function categoryDialog(plan,selected) {
    const choices = expenseCategories.map(category=>[category,category]);
    const form = editor('category',plan.first,'Category budget',`
      <p class="hint">For everyday purchases from ${dateLabel(plan.first)}. Bills are counted separately.</p>
      <div class="fields">
        ${field('Category',select('category',choices,selected||choices[0][0]),'wide')}
        ${field('Limit per budget (£)',input('target','',moneyAttrs+' min="0.01" placeholder="e.g. 200"','number'),'wide')}
      </div>
      <p class="hint" data-progress></p>
      <p class="hint">The limit repeats each payday until you change it. Leave the amount blank to remove it.</p>`,
      'Save limit');
    const {category,target} = form.elements;
    const update = () => {
      const row = plan.breakdown.find(item=>item.category===category.value);
      target.value = pounds(row?.limitCents);
      form.querySelector('[data-progress]').textContent = money(row?.amount??0)+' spent this period.';
    };
    category.onchange = update;
    update();
  }
  function action(key,date,category) {
    const plan = spendingPlan(getState(),date);
    if (plan.first !== date) throw new RangeError('The pay schedule changed. Reopen your budget.');
    if (key==='budget') budgetDialog(plan);
    if (key==='category') categoryDialog(plan,category);
  }
  function submit(form,v) {
    const {limits:action,date} = form.dataset;
    const data = action==='budget' ?
      {date,openingCents:v.manual?pence(v.opening):null,rollover:!!v.rollover,lowCents:v.low===''?null:pence(v.low)} :
      {date,category:v.category,limitCents:v.target===''?null:pence(v.target)};
    return change({type:'finance',action,data},action==='budget'?'Budget saved':data.limitCents===null?'Limit removed':'Limit saved');
  }
  return {action,submit};
}
