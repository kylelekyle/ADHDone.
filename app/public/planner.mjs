import { addDays, calculateShift, dateInZone, timeInZone, wallTime } from './pay.mjs';
import { scheduledTasks } from './focus.mjs';

const minute=60000;
export const repeats={once:'Once',weekly:'Weekly',fortnightly:'Every two weeks',monthly:'Monthly',yearly:'Yearly'};
export function planData(settings){
  return {events:[],recovery:480,shower:10,dress:10,pack:5,from:'09:00',to:'18:00',follow:0,...settings.planner};
}
const requireThat=(value,message)=>{if(!value)throw new RangeError(message)};
const number=(n,max)=>{requireThat(Number.isInteger(n)&&n>=0&&n<=max,'Check the minutes entered.');return n;};
function day(d){
  requireThat(addDays(d,0)>='2000-01-01'&&d<='2099-12-31','Use dates between 2000 and 2099.');
  return d;
}
function text(value,max){
  requireThat(typeof value==='string'&&value.trim().length<=max&&!/[\x00-\x1f]/.test(value),'Check the name and location.');
  return value.trim();
}
export function occurs(event,date){
  if(date<event.date || (event.until&&date>event.until) || event.skip?.includes(date))return false;
  if(event.date===date)return true;
  if(event.repeat==='once')return false;
  if(event.repeat==='weekly'||event.repeat==='fortnightly')
    return ((Date.parse(date)-Date.parse(event.date))/86400000)%(event.repeat==='weekly'?7:14)===0;
  if(event.repeat==='yearly'&&date.slice(5,7)!==event.date.slice(5,7))return false;
  return date.slice(-2)===event.date.slice(-2)||(date.slice(-2)<event.date.slice(-2)&&addDays(date,1).endsWith('-01'));
}
// If a recurring time lands inside the spring clock gap, move that occurrence
// forward by the missing hour. New one-off times still require a valid clock.
function local(date,time,zone){
  try{return wallTime(date,time,zone)}catch(e){
    if(!e.message.includes('skipped'))throw e;
    return wallTime(date,'02'+time.slice(2),zone);
  }
}
export function appointment(event,date,zone) {
  const startMs=local(date,event.allDay?'00:00':event.start,zone);
  const last=event.allDay||event.end<event.start?addDays(date,1):date;
  let endMs=local(last,event.allDay?'00:00':event.end,zone);
  if(endMs<=startMs)endMs=startMs+(Date.parse(last+'T'+event.end+'Z')-Date.parse(date+'T'+event.start+'Z'));
  return {...event,date,startMs,endMs,leaveMs:startMs-event.travel*minute,backMs:endMs+event.travel*minute};
}
export function onDate(settings,date){
  return (settings.planner?.events||[]).filter(e=>occurs(e,date)).map(e=>appointment(e,date,settings.zone));
}
export function changePlanner(state,{action,data:d,id,date},makeId) {
  const p=planData(state.settings),zone=state.settings.zone;
  if(action==='prefs'){
    requireThat(wallTime('2026-01-01',d.from,zone)<wallTime('2026-01-01',d.to,zone),'Choose a later finish for Find time.');
    requireThat([0,15,30,60].includes(d.follow),'Select a follow-up time.');
    Object.assign(p,{recovery:number(d.recovery,1440),shower:number(d.shower,180),dress:number(d.dress,180),
      pack:number(d.pack,180),from:d.from,to:d.to,follow:d.follow});
  }else{
    const prior=p.events.find(e=>e.id===id);
    requireThat(!id||prior,'This event has changed. Reload to try again.');
    p.events=p.events.slice();
    if(action==='skip'||action==='single'){
      requireThat(prior&&prior.repeat!=='once'&&occurs(prior,day(date)),'Choose a date in this series.');
      p.events[p.events.indexOf(prior)]={...prior,skip:[...(prior.skip||[]),date]};
    }
    if(action==='delete'){
      requireThat(prior,'Choose an event to remove.');
      p.events=p.events.filter(e=>e!==prior);
    }else if(action==='save'||action==='single'){
      const single=action==='single',edit=prior&&!single;
      const event={id:edit?id:makeId(),date:day(d.date),title:text(d.title,80),location:text(d.location??'',120),
        allDay:d.allDay===true,repeat:single?'once':d.repeat,travel:0,start:'00:00',end:'00:00',notify:false};
      requireThat(event.title,'Give your event a name.');
      requireThat(Object.hasOwn(repeats,event.repeat),'Choose a repeat interval.');
      if(event.repeat!=='once'){
        if(d.until){event.until=day(d.until);requireThat(event.until>=event.date,'End the repeat on or after the first event.');}
        if(edit&&prior.skip)event.skip=prior.skip;
      }
      if(!event.allDay){
        requireThat(d.start!==d.end,'Choose a different finish time.');
        const start=wallTime(event.date,d.start,zone);
        const end=wallTime(d.end<d.start?addDays(event.date,1):event.date,d.end,zone);
        requireThat(end>start,'Check the end time.');
        event.start=d.start;event.end=d.end;event.travel=number(d.travel??0,720);
      }
      if(d.notify===true){
        requireThat(state.push||prior?.notify,'Set up phone alerts first.');
        event.notify=true;
      }
      if(edit)p.events[p.events.indexOf(prior)]=event;
      else {requireThat(p.events.length<3000,'Remove old events first.');p.events.push(event);}
    }else requireThat(action==='skip','Choose an event action.');
  }
  return {...state,settings:{...state.settings,planner:p}};
}
export function prepMinutes(settings){
  const p=planData(settings);return p.shower+p.dress+p.pack;
}
export function shiftWindow(s,settings){
  const {startMs,endMs,overnight}=calculateShift(s,settings);
  const commute=(settings.commuteMinutes??0)*minute;
  const recovery=overnight&&s.end!=='00:00'?planData(settings).recovery*minute:0;
  return {...s,startMs,endMs,leaveMs:startMs-commute,backMs:endMs+commute+recovery,overnight,shift:true};
}
// Use real instants for busy intervals, including journeys that straddle midnight.
export function busyTimes(state,date){
  const {settings}=state,prep=prepMinutes(settings)*minute;
  const min=addDays(date,-3),max=addDays(date,2);
  const blocks=state.shifts.filter(s=>(!s.kind||s.kind==='work')&&s.date>=min&&s.date<=max)
    .map(s=>shiftWindow(s,settings));
  for(let i=-2;i<=2;i++){
    const d=addDays(date,i);
    blocks.push(...onDate(settings,d).filter(e=>!e.allDay));
    for(const task of scheduledTasks(state,d)){
      if(!task.time)continue;
      const startMs=local(d,task.time,settings.zone),endMs=startMs+(task.minutes||30)*minute;
      blocks.push({...task,task:true,startMs,endMs,leaveMs:startMs,backMs:endMs});
    }
  }
  return blocks.map(b=>({...b,readyMs:b.leaveMs-(b.task?0:prep)})).sort((a,b)=>a.readyMs-b.readyMs);
}
export function clashes(state,entry){
  if(entry.allDay)return [];
  const from=entry.leaveMs-(entry.task?0:prepMinutes(state.settings)*minute);
  return busyTimes(state,entry.date).filter(b=>!(b.id===entry.id&&b.date===entry.date)&&
    from<b.backMs&&entry.backMs>b.readyMs).map(b=>({
      ...b,reason:b.startMs<entry.endMs&&b.endMs>entry.startMs?'Overlaps':'Too little travel, rest or preparation time around'
    }));
}
export function rotaKnown(state,date){
  return state.settings.offDates?.includes(date)||state.shifts.some(s=>s.date===date);
}
export function freeSlots(state,date,minMinutes=30,now=Date.now()){
  if(!rotaKnown(state,date)||state.shifts.some(s=>s.date===date&&s.kind==='ssp'))return [];
  const p=planData(state.settings),zone=state.settings.zone;
  const finish=local(date,p.to,zone);
  let cursor=Math.max(local(date,p.from,zone),Math.ceil(now/minute)*minute);
  const slots=[];
  if(cursor>=finish)return slots;
  for(const b of busyTimes(state,date)){
    if(b.readyMs>=finish)break;
    if(b.readyMs-cursor>=minMinutes*minute)slots.push({startMs:cursor,endMs:b.readyMs});
    cursor=Math.max(cursor,b.backMs);
  }
  if(finish-cursor>=minMinutes*minute)slots.push({startMs:cursor,endMs:finish});
  return slots;
}
export function phoneEvents(settings,now){
  const today=dateInZone(now,settings.zone),items=[];
  for(let i=-1;i<=1;i++){
    for(const e of onDate(settings,addDays(today,i))){
      if(!e.notify)continue;
      const due=e.allDay?wallTime(e.date,'09:00',settings.zone):e.leaveMs;
      if(due<=now&&now-due<3600000&&e.endMs>now)items.push({id:'event/'+e.id,due});
    }
  }
  return items;
}
export function nextDeparture(state,now=Date.now()){
  return busyTimes(state,dateInZone(now,state.settings.zone)).filter(b=>!b.task&&b.startMs>now)
    .sort((a,b)=>a.leaveMs-b.leaveMs).find(b=>b.leaveMs-now<=6*3600000);
}
export function readySteps(settings,entry){
  const p=planData(settings);
  let at=entry.leaveMs-prepMinutes(settings)*minute;
  const steps=[];
  for(const [name,n] of [['Shower',p.shower],['Get dressed',p.dress],['Pack up',p.pack]]){
    if(n)steps.push({name,at});
    at+=n*minute;
  }
  if(entry.startMs>entry.leaveMs)steps.push({name:'Leave',at:entry.leaveMs});
  steps.push({name:entry.title,at:entry.startMs});
  return steps.map(step=>({...step,time:timeInZone(step.at,settings.zone)}));
}
