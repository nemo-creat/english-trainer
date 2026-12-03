'use strict';
const assert = require('node:assert/strict');
const p = require('../app.js');
const cards = require('../cards.json').cards;
const drills = require('../drills.json').drills;
assert.equal(new Set(cards.map(c=>c.id)).size,cards.length);
assert.equal(new Set(drills.map(d=>d.id)).size,drills.length);
for(const d of drills) if(d.type==='choice') {assert.ok(d.options.includes(d.answer)); assert.equal(new Set(d.options).size,d.options.length);}
for(const [given,target,want] of [
['I do not know',"I don't know",'ok'],["I'd like a coffee",'I would like a coffee','ok'],['I cannot swim',"I can't swim",'ok'],['She use the app','She uses the app','bad'],['I do not know','I know','bad'],['You do work','Do you work','bad'],['I use it daily','I use it every day','ok']]) assert.equal(p.checkText(given,[target],false),want,given);
assert.equal(p.wordDiff('I like coffee','I do not like coffee').exact,false);
assert.equal(p.wordDiff('Do you work','You do work').exact,false);
assert.equal(p.wordDiff("I don't know",'I do not know').exact,true);
assert.equal(p.applyRating(null,'good','2026-12-03').due,'2026-12-04');
assert.equal(p.applyRating({stage:4},'again','2026-12-03').stage,0);
assert.equal(p.addDays('2028-02-28',1),'2028-02-29');
assert.equal(p.checkBuild(['I','check','sales'],'I check sales',false),true);
assert.equal(p.checkBuild(['sales','I','check'],'I check sales',false),false);
assert.deepEqual(p.normalizeState({train:{a:{ok:1,bad:0}}}).sentence,{});
console.log('English Trainer regression tests passed');

const tasks=p.sentenceTasks(cards,{cards:{}},{});
assert.ok(tasks.length>500);
assert.equal(new Set(tasks.map(t=>t.id)).size,tasks.length);
for(const t of tasks){
 assert.ok(t.answer && t.ru && t.wordIds.every(id=>cards.some(c=>c.id===id)));
 assert.equal(p.checkText(t.answer,[t.answer].concat(t.alts),false),'ok');
 if(t.form==='question') assert.ok(/^(Do|Does) /.test(t.answer) && t.answer.endsWith('?'));
 if(t.form==='negative') assert.ok(/\b(do|does) not\b/.test(t.answer));
}
const picked=p.selectSentenceTasks(tasks,{generated:{},weak:{}},10,()=>0.4);
assert.equal(picked.length,10);
assert.equal(new Set(picked.map(t=>p.canon(t.answer))).size,10);
assert.equal(new Set(picked.map(t=>t.form)).size,3);
const frame=tasks.find(t=>t.id==='gen:tr-w-breakfast:have:he:positive');
assert.equal(frame.answer,'He has breakfast at eight.');
assert.equal(tasks.find(t=>t.id==='gen:tr-w-breakfast:have:he:question').answer,'Does he have breakfast at eight?');
const disabled=p.sentenceTasks(cards,{cards:{}},{travel1:false});
assert.ok(disabled.every(t=>!t.wordIds.some(id=>id.startsWith('tr-'))));
const old=p.normalizeState({cards:{a:{stage:2}},train:{a:{ok:1,bad:0}}});
assert.equal(old.cards.a.stage,2);
assert.deepEqual(old.generated,{});
assert.deepEqual(old.generatedBuild,{});
assert.deepEqual(old.generatedType,{});
console.log('Generated sentence tests passed');

const st=p.normalizeState({cards:{old:{stage:2}},train:{old:{ok:1,bad:0}}});
assert.equal(st.cards.old.stage,2);
assert.equal(st.train.old.ok,1);
assert.deepEqual(st.activity,{});
assert.deepEqual(st.journal,{});
p.markActivity(st,'2026-12-03','grammar','d01-01',false);
p.markActivity(st,'2026-12-03','grammar','d01-01',true);
assert.equal(p.countActivity(st,'2026-12-03','grammar'),1);
assert.equal(st.activity['2026-12-03'].grammar['d01-01'].tries,2);
assert.equal(p.countActivity(st,'2026-12-04','grammar'),0);
assert.equal(p.lessonFocus(drills,st),1);
st.weak['r:7']={bad:3,ok:0};
assert.equal(p.lessonFocus(drills,st),7);
assert.equal(p.recommendedSentenceMode(st),'generatedBuild');
for(let i=0;i<8;i++)st.generatedBuild['x'+i]={ok:1,bad:0};
assert.equal(p.recommendedSentenceMode(st),'generatedType');
assert.equal(p.skillSummary({}).accuracy,null);
assert.equal(p.skillSummary({x:{ok:2,bad:1}}).accuracy,67);
for(const scene of p.DIALOGUES){
 const items=p.dialogueItems(cards,st,{},scene.id);
 assert.equal(items.length,scene.turns.length);
 for(const it of items)assert.equal(p.checkText(it.answer,[it.answer].concat(it.alts),false),'ok');
}
assert.equal(p.dialogueItems(cards,st,{travel1:false},'cafe').length,0);
const route=p.dailyRoute(st,'2026-12-03',cards,drills,{},10);
assert.equal(route.length,6);
assert.equal(route.find(r=>r.kind==='grammar').done,1);
assert.equal(route.find(r=>r.kind==='sentences').train,'generatedType');
console.log('Daily lesson and dialogue tests passed');

const phone=cards.filter(c=>c.pack==='samsung1');
assert.ok(phone.length>=90);
assert.equal(new Set(cards.filter(c=>c.en).map(c=>p.norm(c.en))).size,new Set(cards.filter(c=>c.en&&c.pack!=='samsung1').map(c=>p.norm(c.en))).size+phone.length);
for(const c of phone) assert.ok(c.en&&c.ru&&c.ex&&c.exRu);
const phoneTasks=p.sentenceTasks(cards,{cards:{}},{}).filter(t=>t.card.pack==='samsung1');
assert.equal(phoneTasks.length,360);
assert.ok(p.sentenceTasks(cards,{cards:{}},{samsung1:false}).every(t=>t.card.pack!=='samsung1'));
assert.equal(phoneTasks.find(t=>t.id==='gen:sam-w-turn-on:wifi:he:positive').answer,'He turns on Wi-Fi every morning.');
assert.equal(phoneTasks.find(t=>t.id==='gen:sam-w-turn-on:wifi:he:question').answer,'Does he turn on Wi-Fi every morning?');
console.log('Samsung interface vocabulary tests passed');

const uiRows=[{kind:'review',complete:true},{kind:'listen',complete:false},{kind:'dialogue',complete:false}];
assert.equal(p.nextLessonStep(uiRows,{listen:false}).kind,'dialogue');
assert.equal(p.nextLessonStep(uiRows,{listen:false,dialogue:false}),null);
assert.equal(p.nextLessonStep(uiRows,{}).kind,'listen');
assert.equal(p.nextLessonStep([],{}),null);
console.log('Next lesson navigation tests passed');

const cs=p.normalizeState({cards:{old:{stage:2}},days:{'2026-12-03':4}});
assert.equal(cs.cards.old.stage,2);
assert.ok(p.COACH_TOPICS.agreement.rule.includes('единственного числа'));
assert.equal(p.coachTopic({card:{id:'c-shows'}},[]),'agreement');
assert.equal(p.coachTopic({d:{id:'d06-03'}},[]),'question');
assert.equal(p.coachTopic({card:{id:'unrelated'}},[{t:'word',got:'seller',want:'sellers'}]),null);
assert.equal(p.diagnose('seller',['sellers'],{}).issues[0].t,'word');
const immediate=p.scheduleCoach(cs,'agreement','2026-12-03','c-shows');
assert.ok(immediate.exercise);
assert.equal(p.dueCoach(cs,'2026-12-03'),null);
cs.days['2026-12-03']=8;
const due=p.dueCoach(cs,'2026-12-03');
assert.equal(due.topic,'agreement');
const transfer=p.coachExercise('agreement',due.used,0);
assert.ok(transfer.id!==immediate.exercise.id);
p.markCoach(cs,'agreement',true,'2026-12-03',true,transfer.id);
assert.equal(p.dueCoach(cs,'2026-12-03'),null);
assert.equal(p.dueCoach(cs,'2026-12-04').topic,'agreement');
p.markCoach(cs,'agreement',true,'2026-12-04',true,'agreement:2');
assert.equal(p.dueCoach(cs,'2026-12-04'),null);
assert.equal(cs.coachStats.agreement.ok,2);
for(const t of Object.values(p.COACH_TOPICS)){assert.ok(t.tasks.length>=3);for(const q of t.tasks)assert.ok(q[2].includes(q[3]));}
console.log('Coach transfer and delayed review tests passed');

const gday='2026-12-03';
assert.equal(p.ratingDays({stage:0},'good',gday),1);
assert.equal(p.ratingDays({stage:0},'easy',gday),3);
assert.equal(p.ratingDays({stage:2},'good',gday),7);
assert.equal(p.ratingDays({stage:2},'easy',gday),14);
assert.equal(p.ratingDays({stage:5},'easy',gday),30);
assert.equal(p.ratingDays({stage:5},'again',gday),0);
assert.equal(p.intervalLabel(1),'Через 1 день');
assert.equal(p.intervalLabel(3),'Через 3 дня');
assert.equal(p.intervalLabel(14),'Через 14 дней');
assert.equal(p.resultProgress(0,5,true),1);
assert.equal(p.resultProgress(0,5,false),0);
assert.equal(p.resultProgress(5,5,true),5);
assert.ok(p.lookupWord('My',cards).some(x=>x.ru.includes('мой')));
assert.ok(p.lookupWord('software',cards).some(x=>x.ru.includes('программа')));
assert.ok(p.lookupWord('shows',cards).some(x=>x.ru.includes('показывать')));
assert.ok(p.lookupWord('sales',cards).some(x=>x.ru.includes('продажи')));
assert.ok(p.lookupWord("doesn't",cards).some(x=>x.ru.includes('does not')));
assert.equal(p.lookupWord('zzunknown',cards).length,0);
assert.ok(p.COACH_COMPARE.agreement.every(x=>x.length===2&&x[1]));
console.log('Glossary, answer progress and review interval tests passed');
