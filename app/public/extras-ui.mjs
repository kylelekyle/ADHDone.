import { addDays } from './pay.mjs';
import { clashes, shiftWindow } from './planner.mjs';
import { rotationPresets, rotationPreview, overtime } from './extras.mjs';

export function createExtras(ctx) {
  const {getState,nowDay,pretty,money,hours,click,ico,esc,field,input,formError,saveBtn,dialogHead,pop,change,show}=ctx;
  const btn=(action,label,cls='link',title='')=>click('extras:'+action,label,cls,title);
  const fmt=d=>pretty(d,{weekday:'short',day:'numeric',month:'short'});
  const rota=first=>btn('pattern:'+first,ico('repeat')+'Shift pattern','menuitem')+
    btn('overtime:'+first,ico('clock')+'Overtime','menuitem');
  let data;
  function editor() {
    const bound='required min="2000-01-03" max="2099-12-31"';
    const options=rotationPresets(getState().settings);
    show(`<form data-extras="pattern" class="rotation">${dialogHead('Shift pattern')}
      <div class="fields">
        ${field('Day one',input('start',data.start,bound,'date'))}
        ${field('Repeat through',input('end',data.end,bound,'date'))}
      </div>
      <p class="hint">Tap presets in order. The pattern repeats from day one, skipping any dates already planned.</p>
      <div class="rotation-choices">${options.map(p=>btn('add:'+p.key,'<i class="dot p-'+p.colour+'"></i>'+esc(p.name),'btn outline')).join('')}</div>
      <div class="rotation-order" aria-live="polite"></div>${formError}
      <div class="dialogfoot">${btn('clear','Start over')}<span></span>${saveBtn('Preview pattern')}</div>
    </form>`);
    order();
  }
  function order() {
    const options=rotationPresets(getState().settings);
    const target=pop.querySelector('.rotation-order');
    target.innerHTML=data.pattern.length?data.pattern.map((key,i)=>{
      const preset=options.find(p=>p.key===key);
      const title=preset?.name??'Removed preset';
      return btn('drop:'+i,`<small>${i+1}</small>${esc(title)}${ico('close',14)}`,'btn quiet','Remove day '+(i+1)+' · '+title);
    }).join(''):'<small>Choose the first day of your pattern.</small>';
  }
  function preview() {
    const {entries,rows,minutes,shifts,muted}=rotationPreview(getState(),data);
    const daysOff=entries.length-shifts;
    const skipped=rows.length-entries.length;
    const count=(n,title)=>n+' '+title+(n===1?'':'s');
    const state=getState();
    const work=entries.filter(row=>!row.off);
    const proposed={...state,shifts:[...state.shifts,...work]};
    const conflicts=new Map();
    for (const item of work) {
      const [block]=clashes(proposed,shiftWindow(item,state.settings));
      if (block) conflicts.set(item.date,block.reason+' '+block.title);
    }
    show(`<form data-extras="apply" class="rotation">${dialogHead('Review rota')}
      <p>${fmt(data.start)} – ${fmt(data.end)}</p>
      <div class="payline"><strong>${count(shifts,'shift')} · ${daysOff} off</strong><b>${hours(minutes)} paid</b></div>
      ${skipped?`<p class="hint">${count(skipped,'date')} unchanged. The rotation keeps its place.</p>`:''}
      ${muted?`<p class="hint late">${count(muted,'alert')} in the past or unavailable on your phone.</p>`:''}
      ${conflicts.size?`<p class="hint late">Check ${count(conflicts.size,'day')} for a clash before applying.</p>`:''}
      <div tabindex="0" class="rotation-review" aria-label="Daily changes">${rows.map(r=>`<div class="payline"><span>${fmt(r.date)}</span>${r.skip?`<small>${r.skip}</small>`:`<div><b>${esc(r.name)}</b>${r.time?`<small>${r.time}</small>`:''}${conflicts.has(r.date)?`<small class="late">${esc(conflicts.get(r.date))}</small>`:''}</div>`}</div>`).join('')}</div>
      <p class="hint">${rows.length>4?'Scroll the list to check all '+rows.length+' dates. ':''}Applying saves these dates to your rota. You can edit each one separately.</p>
      ${formError}<div class="dialogfoot">${btn('back','Back','btn plain')}<span></span>${entries.length?saveBtn('Apply pattern'):''}</div>
    </form>`);
  }
  function report(first) {
    const state=getState(),contract=state.settings.contractMinutes;
    const line=(name,value)=>`<div class="payline"><span>${name}</span><strong>${value}</strong></div>`;
    const week=(n)=>{
      const w=overtime(state,addDays(first,n*7));
      return `<section class="overtime-period"><h2>${pretty(w.first)} – ${pretty(w.last)}</h2>
        ${line('Worked / planned',hours(w.worked)+' / '+hours(w.total))}
        ${contract>0?line('Over contract',hours(w.workedOver)+' / '+hours(w.plannedOver)):''}
        ${line('Enhanced hours',hours(w.enhanced))}
        ${line('Extra gross pay',money(w.premium))}</section>`;
    };
    show(`${dialogHead('Overtime')}
      <p class="hint">${contract>0?'Weekly contract · '+hours(contract):contract===0?'Zero-hours contract. Hours have no automatic premium.':'Add weekly hours in Shift defaults to check hours over contract.'} Worked hours count finished shifts only.</p>
      ${week(0)}<p class="hint">Enhanced hours and extra gross pay include all saved shifts with a pay multiplier, even if you’re under contract.</p>
      <details><summary>Previous three weeks</summary>${[-1,-2,-3].map(week).join('')}</details>`);
  }
  function handle([key,id]) {
    if (key==='overtime') return report(id);
    if (key==='pattern') {
      if (ctx.dirtyRota()) throw new RangeError('Save or discard this week’s draft before applying a pattern.');
      const start=id<=nowDay() && addDays(id,6)>=nowDay()?nowDay():id;
      const end=addDays(start,27);
      data={start,end:end>'2099-12-31'?'2099-12-31':end,pattern:[...(getState().settings.extras?.pattern??[])]};
      return editor();
    }
    if (key==='back') return editor();
    if (key==='add') {
      if (data.pattern.length>=56) throw new RangeError('A rotation can contain up to 56 days.');
      data.pattern.push(id);
    } else if (key==='clear') data.pattern=[];
    else if (key==='drop') data.pattern.splice(+id,1);
    pop.querySelector('.error').textContent='';
    order();
  }
  function submit(form) {
    if (form.dataset.extras==='pattern') {
      Object.assign(data,Object.fromEntries(new FormData(form)));
      return preview();
    }
    return change({type:'extras',action:'rotation',data},'Shift pattern applied');
  }
  return {rota,handle,submit};
}
