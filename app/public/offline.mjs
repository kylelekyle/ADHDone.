// This module is also the locked offline viewer. Keep it independent of the
// live app, its API, and all other modules so it can open without the NAS.
const storageKey='adhdone-offline-v1';
const zoneDate=(ms,zone)=>{
  const f=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  return f.format(ms).split('/').reverse().join('-');
};
const dayAfter=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const dayLabel=day=>new Date(day+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});

export function snapshot(state,{onDate,scheduledTasks},now=Date.now()){
  const zone=state.settings.zone;
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const first=zoneDate(now,zone);
  const days=Array.from({length:14},(_,i)=>({date:dayAfter(first,i),items:[]}));
  const lookup=new Map(days.map(d=>[d.date,d.items]));
  function add(date,kind,title,start='',end=''){
    lookup.get(date)?.push({kind,title,start,end});
  }
  function span(date,kind,title,start,end){
    if(!start||!end)return add(date,kind,title);
    add(date,kind,title,start,end);
    if(end<start&&end!=='00:00')add(dayAfter(date,1),kind,title,'00:00',end);
  }
  // Whitelist display fields. Never copy state, notes, locations, paid amounts
  // or identifiers into the snapshot, even inside the encrypted document.
  for(const row of state.shifts)span(row.date,'Shift',row.title,row.start,row.end);
  for(const r of state.reminders){
    if(!r.done&&r.category!=='Bills')add(zoneDate(r.dueMs,zone),'Reminder',r.title,clock.format(r.dueMs));
  }
  for(const {date} of [{date:dayAfter(first,-1)},...days]){
    for(const e of onDate(state.settings,date)){
      if(e.allDay)add(date,'Event',e.title);
      else span(date,'Event',e.title,clock.format(e.startMs),clock.format(e.endMs));
    }
    for(const t of scheduledTasks(state,date))add(date,'Task',t.title,t.time);
    if(state.settings.offDates?.includes(date))add(date,'Rota','Day off');
  }
  for(const task of state.settings.focus?.tasks??[]){
    if(!task.done&&!task.date&&task.pinned===first)add(first,'Task',task.title);
  }
  for(const d of days)d.items.sort((a,b)=>a.start.localeCompare(b.start));
  return {days,saved:dayLabel(first)+' at '+clock.format(now),zone};
}

const encode=bytes=>{
  let raw='';
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
};
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const utf8=new TextEncoder();
async function derive(passphrase,salt){
  const material=await crypto.subtle.importKey('raw',utf8.encode(passphrase),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function seal(data,passphrase){
  if(passphrase.trim().length<12)throw new RangeError('Use at least 12 characters.');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await derive(passphrase,salt);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(JSON.stringify(data)));
  return JSON.stringify({salt:encode(salt),iv:encode(iv),data:encode(new Uint8Array(ciphertext))});
}
export async function unseal(raw,passphrase){
  const {salt,iv,data}=JSON.parse(raw);
  const key=await derive(passphrase,decode(salt));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv)},key,decode(data));
  return JSON.parse(new TextDecoder().decode(plain));
}

function available(){
  try{return !!localStorage.getItem(storageKey)}catch{return false}
}
async function removeCopy(){
  if(!confirm('Delete the offline copy on this device? Your planner on the NAS will stay unchanged.'))return false;
  localStorage.removeItem(storageKey);
  return true;
}

export function createOffline(ctx){
  const {show,dialogHead,pop,formError,saveBtn,field,input,toast}=ctx;
  async function remove(){
    if(await removeCopy()){
      if(pop.open)pop.close();
      toast('Offline copy deleted');
    }
  }
  function save(){
    if(ctx.preview||!globalThis.isSecureContext||!navigator.serviceWorker||!crypto.subtle){
      show(dialogHead('Offline copy')+'<p>Open the planner over trusted HTTPS on your home network to save a copy.</p>');
      return;
    }
    show(dialogHead('Save offline copy')+`
      <form method="dialog" autocomplete="off" data-snapshot>
        <p class="hint">Save 14 days of shift, appointment, task and reminder titles and times on this device. Bills, pay, notes and locations stay on the NAS.</p>
        <p class="hint">Use a separate passphrase. The copy stays encrypted after sign-out. Save it again at home to update it.</p>
        <div class="fields">
          ${field('Offline passphrase · 12+ characters',input('phrase','','required minlength="12" maxlength="256" autocomplete="new-password"','password'),'wide')}
          ${field('Repeat passphrase',input('repeat','','required minlength="12" maxlength="256" autocomplete="new-password"','password'),'wide')}
        </div>
        ${formError}
        <div class="dialogfoot"><span></span>${saveBtn(available()?'Replace copy':'Save copy')}</div>
      </form>`);
    const form=pop.querySelector('[data-snapshot]');
    const button=form.querySelector('[type=submit]');
    const feedback=form.querySelector('.error');
    const {phrase,repeat}=form.elements;
    pop.addEventListener('close',()=>form.reset(),{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();
      e.stopPropagation();
      if(button.disabled)return;
      if(phrase.value!==repeat.value||phrase.value.trim().length<12){
        feedback.textContent='Enter matching passphrases with at least 12 characters.';
        return;
      }
      button.disabled=true;
      button.textContent='Saving…';
      feedback.textContent='';
      try{
        const payload=await seal(snapshot(ctx.getState(),ctx),phrase.value);
        form.reset();
        if(!form.isConnected||!pop.open)return;
        await navigator.serviceWorker.register('/sw.mjs',{scope:'/',updateViaCache:'none'});
        let timer;
        try{
          await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(new Error('Worker unavailable')),15000);
          })]);
        }finally{clearTimeout(timer)}
        if(!form.isConnected||!pop.open)return;
        localStorage.setItem(storageKey,payload);
        show(dialogHead('Offline copy saved')+`<p class="hint">Open this planner on the same device and in the same browser or home screen app. While away, use your offline passphrase to view the saved days. Clearing site data removes the copy.</p>
          <a class="btn primary" href="/offline.html">Check saved copy</a>`);
      }catch{
        feedback.textContent='Couldn’t save the copy. Check available storage and your home connection.';
        form.reset();
        button.disabled=false;
        button.textContent='Try again';
      }
    };
  }
  return {save,remove,available};
}

function viewer(){
  const byId=id=>document.getElementById(id);
  const unlock=byId('unlock'), phrase=byId('phrase'), submit=byId('submit');
  const output=byId('days'), message=byId('message'), lockButton=byId('lock'), removeButton=byId('remove');
  let timer,sequence=0;
  function lock(){
    ++sequence;
    clearTimeout(timer);
    phrase.value='';
    submit.disabled=false;
    output.replaceChildren();
    lockButton.hidden=true;
    unlock.hidden=removeButton.hidden=!available();
    message.textContent=available()?'Enter your offline passphrase.':'No saved copy here. Connect to your home network and save one from the planner.';
  }
  function append(parent,tag,text){
    const element=document.createElement(tag);
    parent.appendChild(element);
    element.textContent=text;
    return element;
  }
  function display({days,saved,zone}){
    const today=zoneDate(Date.now(),zone);
    message.textContent='Saved '+saved+' · '+(zone==='Etc/GMT'?'GMT':'UK time')+' · Read only';
    unlock.hidden=true;
    lockButton.hidden=false;
    const current=days.filter(day=>day.date>=today);
    if(!current.length)append(output,'p','These dates have passed. Save a fresh copy at home.');
    for(const day of current){
      const section=append(output,'section','');
      append(section,'h2',(day.date===today?'Today · ':'')+dayLabel(day.date));
      if(!day.items.length)append(section,'p','No entries saved');
      for(const item of day.items){
        const row=append(section,'article','');
        const next=item.end&&item.end<item.start?' tomorrow':'';
        const time=item.start+(item.end?' – '+item.end+next:'');
        append(row,'small',item.kind+(time?' · '+time:''));
        append(row,'strong',item.title);
      }
    }
    timer=setTimeout(lock,180000);
  }
  unlock.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    const ticket=++sequence;
    try{
      const data=await unseal(localStorage.getItem(storageKey),phrase.value);
      if(ticket===sequence)display(data);
    }catch{
      if(ticket===sequence)message.textContent='Couldn’t open this copy. Check the offline passphrase.';
    }finally{phrase.value='';submit.disabled=false}
  };
  lockButton.onclick=lock;
  removeButton.onclick=async()=>{if(await removeCopy())lock()};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)lock()});
  addEventListener('pagehide',lock);
  addEventListener('storage',event=>{if(!event.key||event.key===storageKey)lock()});
  lock();
}
if(typeof document!=='undefined'&&document.querySelector('[data-offline-viewer]'))viewer();
