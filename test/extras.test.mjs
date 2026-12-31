import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState, changeState, finances } from '../app/public/model.mjs';
import { overtime, rotationPreview } from '../app/public/extras.mjs';
import { annualTargets, checkPayslip, spendingPlan, spendingTrend } from '../app/public/budget.mjs';

const now=Date.parse('2027-01-04T03:00:00Z');
let serial=0;
const save=(s,c,at=now)=>changeState(s,c,()=>String(++serial),at);
const finance=(s,action,data)=>save(s,{type:'finance',action,data});
const apply=(s,data)=>save(s,{type:'extras',action:'rotation',data});
const first='2027-01-04';
const input={start:first,end:'2027-01-12',pattern:['early','late','night','off']};
function planner() {
  const s=freshState();
  Object.assign(s.settings,{rateCents:1600,cutoffDay:25,cycle:'payday',payDay:31});
  return s;
}

test('rotation preview and apply advance through occupied dates, skipped dates and week boundaries',()=>{
  const s=planner();
  s.settings.offDates=[first];
  s.shifts=[{date:'2027-01-05',title:'Kept',kind:'holiday',leaveCents:3950,id:'orig'}];
  const p=rotationPreview(s,input,now);
  assert.equal(p.shifts,5);
  assert.equal(p.entries.length,7);
  assert.equal(p.minutes,5*450);
  const next=apply(s,input);
  assert.deepEqual(next.settings.offDates,[first,'2027-01-07','2027-01-11']);
  assert.equal(next.shifts[0].title,'Kept');
  assert.deepEqual(next.shifts.slice(1).map(x=>x.title),['Night','Early','Late','Night','Early']);
  assert.equal(next.shifts[1].breakMinutes,30);
  assert.equal(next.shifts.at(-1).date,'2027-01-12');
  assert.deepEqual(next.settings.extras.pattern,input.pattern);
  assert.throws(()=>apply(next,input),/No free dates/);
  assert.equal(s.shifts.length,1);
  assert.deepEqual(s.settings.offDates,[first]);
  const edited=save(next,{type:'settings',section:'profile',data:{name:'Sam'}});
  assert.deepEqual(edited.settings.extras,next.settings.extras);
});

test('rotation respects adjacent overnight shifts and honours renamed presets, alarms and optional gaps',()=>{
  const s=planner();
  s.settings.presets={early:{name:'Opening',alertMinutes:'commute',sms:true,rateCents:2000}};
  s.shifts=[{date:'2027-01-03',id:'late',start:'23:00',end:'07:00',rateCents:1400,breakMinutes:30}];
  const data={start:first,end:'2027-01-08',pattern:['early','blank']};
  const p=rotationPreview(s,data,now);
  assert.equal(p.rows[0].skip,'Overlaps a shift');
  assert.equal(p.rows[1].skip,'Left empty');
  assert.equal(p.muted,2);
  const next=apply(s,data);
  assert.equal(next.shifts.length,3);
  assert.equal(next.shifts[1].title,'Opening');
  assert.equal(next.shifts[1].rateCents,2000);
  assert.equal(next.reminders[0].shiftId,next.shifts[1].id);
  assert.equal(next.reminders[0].sms,0);
  assert.equal(next.reminders[0].dueMs,Date.parse('2027-01-06T05:30:00Z'));
  assert.equal(next.reminders[1].commute,1);
});

test('rotation rejects invalid input or removed presets and never uses client-supplied entries',()=>{
  const s=planner();
  s.settings.presets={early:{hidden:true}};
  for (const patch of [{pattern:[]},{pattern:['early']},{pattern:['off',{}]},{pattern:['clear']},
    {pattern:Array(57).fill('off')},{start:'2027-01-20'},{end:'2028-01-05'},{pattern:['blank']}]) {
    assert.throws(()=>apply(s,{...input,...patch}),RangeError);
  }
  const next=apply(s,{...input,end:first,pattern:['off'],entries:[{date:first,kind:'work'}]});
  assert.equal(next.shifts.length,0);
  assert.deepEqual(next.settings.offDates,[first]);
  s.settings.rateCents=0;
  assert.throws(()=>apply(s,{...input,pattern:['late']}),/hourly rate/);
});

test('overtime separates completed and planned contract excess from enhanced pay',()=>{
  const s=planner();
  s.settings.presets={early:{ratePercent:150,premiumAfter:300}};
  const rota=apply(s,{...input,end:'2027-01-06',pattern:['early']});
  rota.settings.contractMinutes=600;
  const report=overtime(rota,first,Date.parse('2027-01-05T18:00:00Z'));
  assert.deepEqual(report,{first,last:'2027-01-10',total:1350,worked:900,workedOver:300,plannedOver:750,enhanced:450,premium:6000});
  rota.settings.contractMinutes=0;
  assert.equal(overtime(rota,first).workedOver,null);
  assert.equal(overtime(rota,first).plannedOver,null);
});

test('a full year can be applied from a midweek date in one change without backfilling alarms',()=>{
  const s=planner();
  s.settings.presets={late:{alertMinutes:15,sms:true}};
  s.push=true;
  s.settings.lastSnooze={id:'old'};
  const next=apply(s,{start:'2026-01-07',end:'2027-01-07',pattern:['late','off']});
  assert.equal(next.shifts.length,183);
  assert.equal(next.settings.offDates.length,183);
  assert.equal(next.reminders.every(r=>r.dueMs>now && r.sms===1),true);
  assert.equal(next.reminders.length,2);
  assert.equal(next.settings.lastSnooze,undefined);
  assert.equal(s.shifts.length,0);
});

test('low balance warnings are opt-in, apply only to a funded current budget and respect the chosen threshold',()=>{
  const s=planner(), date='2026-12-31';
  const budget=(state,lowCents)=>finance(state,'budget',{date,openingCents:5000,rollover:false,lowCents});
  const plan=(state,offset=0)=>spendingPlan(state,first,offset,now);
  assert.equal(plan(budget(s,5000)).lowBalance,false);
  const current=budget(s,5001);
  assert.equal(plan(current).lowBalance,true);
  assert.equal(plan(current,1).lowBalance,false);
  assert.equal(plan(budget(current,null)).lowBalance,false);
  assert.throws(()=>budget(s,-1),RangeError);
  assert.throws(()=>budget(s,0.5),RangeError);
});

test('spending trends use six payday windows through today, including an empty budget and excluding bills',()=>{
  const s=planner();
  s.expenses=[{date:'2026-12-30',amount:500},{date:'2026-12-31',amount:50},{date:first,amount:150},{date:'2027-01-05',amount:9000}];
  s.bills=[{date:first,amount:180000,frequency:'monthly'}];
  const rows=spendingTrend(s,first);
  assert.equal(rows.length,6);
  assert.deepEqual(rows.map(r=>r.amount),[0,0,0,0,500,200]);
  assert.deepEqual(rows.at(-1),{first:'2026-12-31',last:first,amount:200,days:5});
});

test('annual targets observe paid, skipped and custom amounts and track one pot without reserving money twice',()=>{
  let s=planner();
  s.bills=[{id:'annual',title:'Car',date:first,amount:12000,frequency:'yearly',directDebit:1},
    {id:'month',title:'Phone',date:first,amount:1900,frequency:'monthly'}];
  s.billEvents=[{id:'e',billId:'annual',date:'2028-01-04',status:'skipped'},
    {id:'f',billId:'annual',date:'2029-01-04',status:'due',amount:14001}];
  const [entry]=annualTargets(s,first);
  assert.equal(entry.bill.date,'2029-01-04');
  assert.equal(entry.monthly,1167);
  const previous=spendingPlan(s,first,0,now).leftCents;
  const pot={title:'Car pot',goalCents:14001,billId:'annual',openingCents:3000};
  s=finance(s,'pot',pot);
  assert.equal(annualTargets(s,first)[0].needed,11001);
  assert.equal(spendingPlan(s,first,0,now).leftCents,previous);
  assert.throws(()=>finance(s,'pot',{...pot,title:'Another pot'}),/already/);
  assert.throws(()=>finance(s,'pot',{...pot,title:'Phone',billId:'month'}),/annual/);
  s=finance(s,'transfer',{date:first,potId:s.settings.finance.pots[0].id,amount:7000});
  assert.equal(annualTargets(s,first)[0].needed,4001);
  assert.equal(spendingPlan(s,first,0,now).leftCents,previous-7000);
});

test('payslip checks isolate actual deductions from gross differences and suggest matching shift amounts',()=>{
  const s=apply(planner(),{...input,end:first,pattern:['early']});
  const pay=finances(s,first);
  assert.equal(pay.grossCents,12000);
  const check=checkPayslip(s,pay,0,0);
  assert.equal(check.grossGap,-12000);
  assert.equal(check.deductionGap,0);
  assert.equal(check.matches[0].date,first);
  assert.equal(checkPayslip(s,pay,11000,12000).deductionGap,1000);
  assert.deepEqual(checkPayslip(s,pay,12000,null),{netGap:0});
});
