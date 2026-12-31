import { addDays, dateInZone } from './pay.mjs';
import { expenseCategories } from './budget.mjs';
import { lifeData, lifeKinds, listTotals } from './life.mjs';

export function createLife(ctx){
  const {getState,nowDay,clock,pretty,money,click,ico,esc,field,input,select,formError,saveBtn,
    dialogHead,pop,change,show}=ctx;
  const records=()=>lifeData(getState());
  const button=(action,title,cls='link',tip='')=>click('life:'+action,title,cls,tip);
  const add=(action,title)=>button(action,ico('plus',16)+title,'btn primary');
  const fullDate=d=>pretty(d,{day:'numeric',month:'short',year:'numeric'});
  const dateField=(value,max='2099-12-31')=>input('date',value,'min="2000-01-01" required max="'+max+'"','date');
  const titleField=(value,example,required=true)=>input('title',value,'maxlength="64" '+(required?'required ':'')+'placeholder="'+example+'"');
  const pounds=value=>value==null?'':(value/100).toFixed(2);
  const price=(name,value,required=false)=>input(name,pounds(value),'inputmode="decimal" step="0.01" max="1000000" '+(required?'required min="0.01"':'min="0" placeholder="Optional"'),'number');
  const back=action=>button(action,ico('left',16)+'Back','btn plain');
  const remove=(action,title)=>button(action,ico('trash',18),'icon danger',title);
  function row(action,title,detail,alert=false){
    return button(action,`<span class="rowtext"><strong>${esc(title)}</strong><small class="${alert?'late':''}">${esc(detail)}</small></span>${ico('right',16)}`,'row');
  }
  function edit(action,id,heading,body,goBack,save,trash='',extra=''){
    show(`<form data-life="${action}" data-id="${esc(id)}" data-extra="${esc(extra)}">
      ${dialogHead(esc(heading))}${body}${formError}
      <div class="dialogfoot">${trash}<span></span>${back(goBack)}${saveBtn(save)}</div>
    </form>`);
    if(action==='list'||action==='item')pop.querySelector('[name=title]').focus();
  }
  function links(){
    return `<div class="life-links">${button('admin',ico('calendar',16)+'Life admin','btn quiet')}
      ${button('shop',ico('list',16)+'Shopping lists','btn quiet')}</div>`;
  }

  const alarmFor=item=>getState().reminders.find(r=>r.id===item?.reminderId);
  function admin(){
    const dates=records().renewals.slice().sort((a,b)=>a.date.localeCompare(b.date));
    const rows=dates.map(d=>{
      const alarm=alarmFor(d);
      const status=!alarm?'No reminder':alarm.done?'Reminder done':'Reminder '+pretty(dateInZone(alarm.dueMs,getState().settings.zone));
      return row('renewal:'+d.id,d.title,'Due '+fullDate(d.date)+' · '+status,d.date<nowDay());
    });
    show(dialogHead('Life admin')+(rows.join('')||'<p class="hint">Keep track of your MOT, insurance, passport, driving licence or next prescription.</p>')+
      `<div class="life-add">${add('renewal','Add renewal')}</div>`);
  }
  function renewal(id,renewed=false){
    const item=records().renewals.find(r=>r.id===id), alarm=alarmFor(item);
    const options=lifeKinds.map(k=>[k,k]);
    const example=item?.kind==='Other'?'Name this renewal':'Leave blank to use the type';
    const phone=getState().push||alarm?.sms;
    edit('renewal',id,renewed?'Next renewal':item?'Edit renewal':'Add renewal',`
      ${item&&!renewed?`<div class="space-life"><p>Due ${fullDate(item.date)}</p>${button('renew:'+id,'Renewed?')}</div>`:''}
      <div class="fields">
        ${field('Type',select('kind',options,item?.kind??'MOT'),'wide')}
        ${field('Name',titleField(item&&(item.kind!==item.title||item.kind==='Other')?item.title:'',example,false),'wide')}
        ${field(renewed?'Next due date':'Due date',dateField(renewed?'':item?.date??''),'wide')}
        ${field('Days before',input('lead',item?.lead??14,'required min="0" max="365" inputmode="numeric"','number'))}
        ${field('Remind me at',input('time',item?.time??'09:00','required','time'))}
      </div>
      <p class="hint" aria-live="polite" data-alarm></p>
      ${phone?`<label class="checkline"><input name="sms" type="checkbox" ${alarm?.sms?'checked':''}>Alert my phone</label>`:''}`,
      'admin',renewed?'Set next date':'Save',item&&!renewed?remove('forget:'+id,'Delete renewal'):'');
    const form=pop.querySelector('form');
    const e=form.elements;
    if(renewed)e.date.min=addDays(item.date,1);
    form.oninput=()=>{
      e.title.required=e.kind.value==='Other';
      e.title.placeholder=e.title.required?'Name this renewal':'Leave blank to use the type';
      const chosen=e.date.value&&e.date.validity.valid&&e.lead.validity.valid;
      const when=chosen?addDays(e.date.value,-Number(e.lead.value)):null;
      const note=when?'Reminder on '+fullDate(when)+' at '+e.time.value+'.':'Use 0 days for a reminder on the due date.';
      const past=when&&(when<nowDay()||when===nowDay()&&e.time.value<=clock(Date.now()));
      form.querySelector('[data-alarm]').textContent=note+(past?' This is in the past.':'');
    };
    form.oninput();
  }
  function shop(){
    const rows=records().lists.map(list=>{
      const t=listTotals(list);
      const status=list.purchase?'Added to Budget':t.count+' of '+list.items.length+' ticked';
      return row('open:'+list.id,list.title,status+(t.all?' · '+money(t.all)+' estimate':''));
    });
    show(dialogHead('Shopping lists')+(rows.join('')||'<p class="hint">Tick items as you shop and reuse the same list next time. Add the receipt to Budget if you like.</p>')+
      `<div class="life-add">${add('list','New list')}</div>`);
  }
  const getList=id=>records().lists.find(l=>l.id===id);
  function listForm(id){
    const list=getList(id);
    edit('list',id,list?'Edit list':'New shopping list',field('List name',titleField(list?.title??'','e.g. Weekly shop')),
      id?'open:'+id:'shop',id?'Save':'Create list',list?remove('deleteList:'+id,'Delete list'):'');
  }
  function open(id){
    const list=getList(id), t=listTotals(list), paid=list.purchase;
    const unpriced=list.items.filter(i=>i.price==null).length;
    const total=unpriced===list.items.length?'Prices optional':
      money(t.all)+' estimate'+(unpriced?' · '+unpriced+' unpriced':'');
    const items=list.items.map(item=>{
      const title=(item.quantity>1?item.quantity+' × ':'')+item.title;
      const body=`<strong>${esc(title)}</strong>${item.price!=null?'<small>'+money(item.price*item.quantity)+'</small>':''}`;
      return `<div class="row shop-item${item.checked?' complete':''}">
        ${paid?ico(item.checked?'check':'bag',16):button('tick:'+id+':'+item.id,item.checked?ico('check',15):'','tick',(item.checked?'Untick ':'Tick ')+title)}
        ${paid?'<span class="rowtext">'+body+'</span>':button('item:'+id+':'+item.id,body,'rowtext','Edit '+title)}
      </div>`;
    }).join('');
    show(`<section class="life-list">${dialogHead(esc(list.title))}
      <div class="space-life">${button('shop',ico('left',16)+'All lists')}${button('list:'+id,'Edit list')}</div>
      ${list.items.length?`<p class="hint">${t.count} of ${list.items.length} ticked · ${total}</p>`:''}
      ${paid?`<p class="life-paid">Added ${money(paid.amount)} to Budget on ${fullDate(paid.date)}.</p>`:''}
      ${items}${formError}
      <div class="life-add">${paid?'':add('item:'+id,'Add item')}
        ${!paid&&t.count?button('checkout:'+id,'Add to Budget','btn outline'):''}
        ${list.items.length?button('reuse:'+id,'Reuse list',paid?'btn primary':'btn plain'):''}
      </div></section>`);
  }
  function itemForm(id,itemId){
    const item=getList(id).items.find(i=>i.id===itemId);
    edit('item',id,item?'Edit item':'Add item',`<div class="fields">
      ${field('Item',titleField(item?.title??'','e.g. Bread'),'wide')}
      ${field('Quantity',input('quantity',item?.quantity??1,'min="1" max="999" required inputmode="numeric"','number'))}
      ${field('Price each (£)',price('price',item?.price))}
    </div>`,'open:'+id,item?'Save':'Add item',item?remove('removeItem:'+id+':'+item.id,'Remove item'):'',itemId);
  }
  function checkout(id){
    const list=getList(id),t=listTotals(list);
    edit('checkout',id,'Add to Budget',`<p class="hint">${t.count} ticked · ${money(t.ticked)} estimated. ${t.missing?'Some prices are missing. ':''}Enter the receipt total to save one purchase for ${esc(list.title)}.</p>
      <div class="fields">
      ${field('Amount paid (£)',price('amount',t.missing?null:t.ticked||null,true),'wide')}
      ${field('Date',dateField(nowDay(),nowDay()),'wide')}
      ${field('Category',select('category',expenseCategories.map(c=>[c,c]),'Groceries'),'wide')}
      </div>`,'open:'+id,'Add to Budget','',list.run);
  }

  async function commit(command,message,after){
    const before=getState();
    await change({type:'life',...command},message);
    if(getState()&&getState()!==before)after();
  }
  async function handle([action,id,itemId]){
    if(action==='admin')return admin();
    if(action==='renewal'||action==='renew')return renewal(id,action==='renew');
    if(action==='shop')return shop();
    if(action==='list')return listForm(id);
    if(action==='open')return open(id);
    if(action==='item')return itemForm(id,itemId);
    if(action==='checkout')return checkout(id);
    const questions={
      forget:'Remove this renewal and its linked reminder?',
      deleteList:'Delete this list? Any purchases already added to Budget will stay there.',
      removeItem:'Remove this item from the list?',
      reuse:'Start a new shop with these items and prices? All ticks will be cleared. Previous Budget entries stay unchanged.'
    };
    if(questions[action]&&!confirm(questions[action]))return;
    const scroll=pop.scrollTop;
    return commit({action,id,itemId,run:getList(id)?.run},'',()=>{
      if(action==='forget')return admin();
      if(action==='deleteList')return shop();
      open(id);
      if(action==='tick'){
        pop.scrollTop=scroll;
        const tick=[...pop.querySelectorAll('.tick')].find(b=>b.dataset.act==='life:tick:'+id+':'+itemId);
        tick?.focus({preventScroll:true});
      }
    });
  }
  async function submit(form){
    const {life:action,id,extra}=form.dataset;
    const data=Object.fromEntries(new FormData(form));
    const command={action,id:id||undefined,data};
    if(action==='renewal'){
      data.lead=Number(data.lead);
      data.sms=data.sms==='on';
    }
    if(action==='item'){
      command.itemId=extra||undefined;
      data.quantity=Number(data.quantity);
      data.price=data.price===''?null:Math.round(Number(data.price)*100);
    }
    if(action==='checkout'){
      command.run=extra;
      data.amount=Math.round(Number(data.amount)*100);
    }
    return commit(command,'',()=>{
      if(action==='renewal')return admin();
      open(id||records().lists.at(-1).id);
      if(action==='item'&&!extra)pop.scrollTop=pop.scrollHeight;
    });
  }
  return {links,handle,submit};
}
