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
