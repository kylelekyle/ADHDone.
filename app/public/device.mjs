import { createOffline } from './offline.mjs';

export function createDevice(ctx){
  const {api,preview,dialogHead,show,pop,formError,click,esc,toast}=ctx;
  const offline=createOffline(ctx);
  const button=(id,label)=>click('device:'+id,label,'btn quiet');
  function menu(feed={}){
    if(preview)return show(dialogHead('On my phone')+'<p>Use the NAS version to save a private 14-day offline copy or set up a read-only Apple Calendar subscription.</p>');
    const url=feed.path?location.origin+feed.path:'';
    show(`${dialogHead('Apple Calendar')}<div class="device-info"><div>
      <b>${feed.enabled?'Private link active':'No active link'}</b>
      <p>Read-only shifts and events from last month through the next year. Anyone with the link who can reach your NAS can see their names and times. Keep it private.</p>
      <p>Refreshes need your home network and trusted HTTPS. Choose a device-only calendar if offered. Synced accounts may copy the link or events to other devices.</p>
      ${url?`<label class="field"><span>Private URL · shown once</span><input readonly id="feed-url" value="${esc(url)}"></label>${button('copy','Copy link')}
      <p>In Apple Calendar, open Calendars → Add Calendar → Add Subscription Calendar. Paste the link and tap Find.</p>`:''}
      <div class="actions">${button('create',feed.enabled?'Replace link':'Create private link')}${feed.enabled?button('revoke','Revoke link'):''}</div>
      <p>Revoking prevents future downloads. Remove any saved copies separately.</p></div>${formError}</div>`);
    if(url)pop.addEventListener('close',()=>pop.querySelector('#feed-url')?.remove(),{once:true});
  }
  async function action(key){
    if(preview)return menu();
    if(key==='menu')return show(`${dialogHead('On my phone')}<div class="device-info">
      <p>Save 14 days of plans for when you’re away from home. Update your copy after making changes.</p>
      <div class="actions">${button('save',offline.available()?'Update offline copy':'Save offline copy')}
      ${offline.available()?'<a class="link" href="/offline.html">Open copy</a>'+button('remove','Remove copy'):''}</div>
      ${button('manage','Apple Calendar subscription')}
      <a class="link" href="/api/calendar.ics">Download calendar with reminders (.ics)</a>${formError}</div>`);
    if(key==='save')return offline.save();
    if(key==='remove'){await offline.remove();return action('menu');}
    if(key==='copy'){
      const box=pop.querySelector('#feed-url');
      box.select();
      try{await navigator.clipboard.writeText(box.value);toast('Link copied');}
      catch{toast('Copy the selected address.');}
      return;
    }
    if(key==='create'&&!confirm('Create a private calendar link? Any previous link will stop working.'))return;
    if(key==='revoke'&&!confirm('Stop all calendar subscriptions to this planner?'))return;
    const response=await api('feed',{action:key});
    if(response)menu(response);
  }
  return {action};
}
