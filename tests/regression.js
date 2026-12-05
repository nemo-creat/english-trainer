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

const personalDay='2026-12-03', pst=p.normalizeState({cards:{'w-show':{stage:4,due:'2027-01-01',reps:9,lapses:1}}});
assert.ok(p.vocabSearch(cards,'показывать').some(x=>x.card.id==='w-show'&&x.score===0));
assert.ok(p.vocabSearch(cards,'show').some(x=>x.card.id==='w-show'&&x.score===0));
p.focusWord(pst,'w-show',personalDay);
assert.equal(pst.cards['w-show'].stage,4);
assert.equal(pst.cards['w-show'].reps,9);
assert.equal(pst.cards['w-show'].due,personalDay);
assert.equal(p.focusRating(pst.cards['w-show'],'good',personalDay,pst.focus['w-show']).due,'2026-12-04');
assert.equal(p.buildQueue(cards,pst,personalDay,10,()=>true).due[0].id,'w-show');
const duplicate=p.makePersonalCard(pst,cards,{en:'show',ru:'показывать'},personalDay);
assert.equal(duplicate.duplicate.id,'w-show');
const added=p.makePersonalCard(pst,cards,{en:'charger',ru:'зарядное устройство',ex:'I need a charger.',exRu:'Мне нужно зарядное устройство.'},personalDay).card;
assert.ok(added.personal);
const combined=p.combinedCards(cards,pst);
assert.equal(combined.length,cards.length+1);
assert.equal(p.buildQueue(combined,pst,personalDay,10,()=>true).fresh[0].id,added.id);
assert.equal(p.makePersonalCard(pst,combined,{en:'Charger',ru:'зарядка'},personalDay).duplicate.id,added.id);
assert.equal(p.combinedCards(cards,p.normalizeState(JSON.parse(JSON.stringify(pst)))).length,combined.length);
assert.equal(p.normalizeState({cards:{}}).personalSeq,0);
console.log('Personal vocabulary, deduplication, priority and backup tests passed');

const lexData=require('../lexicon.json'), lx=p.lexiconCards(lexData);
assert.equal(new Set(lx.map(x=>x.id)).size,lx.length);
assert.equal(lx.length,lexData.entries.length+lexData.phrases.length);
const ls=p.normalizeState({cards:{'w-show':{stage:3,reps:9,due:'2027-01-01'}}});
const ref=p.lexReference(cards,ls,lx);
const study=p.lexStudyCards(ref,ls,12);
assert.equal(study.filter(c=>c.lexicon).length,12);
assert.ok(ref.length>study.length);
assert.ok(p.vocabSearch(ref,'went').some(x=>x.card.en.toLowerCase().replace(/^to /,'')==='go'&&x.score===0));
assert.ok(p.lookupWord('went',ref).some(x=>x.ru.includes('идти')));
assert.ok(p.vocabSearch(ref,'зарядное устройство').some(x=>x.card.en==='charger'));
assert.ok(p.vocabSearch(ref,'children').some(x=>x.card.en==='child'));
assert.ok(p.vocabSearch(ref,'better').some(x=>x.score===0));
const charger=p.vocabSearch(ref,'charger')[0].card;
p.focusWord(ls,charger.id,'2026-12-03');
assert.ok(p.lexStudyCards(ref,ls,12).some(x=>x.id===charger.id));
assert.equal(ls.cards['w-show'].reps,9);
assert.equal(p.extendedSentenceTasks(study,ls,{},drills,ref).length,0);
const ready=p.normalizeState({});for(const d of drills)ready.drills[d.id]={ok:1,bad:0,last:'2026-12-03'};
const practice=p.lexReference(cards,ready,lx);
for(const c of practice)if(c.type==='word')ready.cards[c.id]={stage:2,due:'2026-12-03'};
const advanced=p.extendedSentenceTasks(practice,ready,{},drills,practice);
assert.ok(advanced.length>0);
assert.equal(new Set(advanced.map(t=>t.id)).size,advanced.length);
assert.ok(advanced.some(t=>t.answer==='She is reading a book now.'));
assert.ok(advanced.some(t=>t.answer==='Did she drink tea yesterday?'));
assert.ok(advanced.some(t=>t.answer==='I will work at home tomorrow.'));
for(const t of advanced){assert.ok(t.ru&&t.coach&&t.wordIds.length>=2);assert.ok(!/\b(undefined|null)\b/.test(t.answer));}
console.log('Lexicon, morphology, controlled grammar progression passed');

assert.ok(lexData.entries.length>=1400);
assert.ok(lexData.phrases.length>=400);
assert.equal(new Set(lexData.entries.map(e=>e.lemma.toLowerCase())).size,lexData.entries.length);
assert.equal(new Set(lexData.phrases.map(e=>e.id)).size,lexData.phrases.length);
for(const e of lexData.entries){assert.ok(e.senses.length&&e.senses.every(z=>z.ru&&z.pos));assert.ok(Number.isInteger(e.tier));if(e.forms.past){assert.ok(e.forms.third&&e.forms.participle&&e.forms.ing);}}
for(const word of ['receipt','scooter','rash','earbud','marketplace','headache','boarding','permission','refund'])assert.ok(p.vocabSearch(ref,word).some(x=>x.score===0));
assert.ok(p.vocabSearch(ref,'withdrew').some(x=>x.card.en==='withdraw'));
assert.ok(p.vocabSearch(ref,'shelves').some(x=>x.card.en==='shelf'));
assert.ok(p.vocabSearch(ref,'Could you say that again?').some(x=>x.score===0));
const advancedWord=ref.find(c=>c.en==='marketplace');assert.ok(advancedWord);assert.ok(!study.some(c=>c.id===advancedWord.id));p.focusWord(ls,advancedWord.id,'2026-12-03');assert.ok(p.lexStudyCards(ref,ls,12).some(c=>c.id===advancedWord.id));
console.log('Situation vocabulary and tier checks passed');

const imabuCard=cards.find(c=>c.id==='p-workingnow');
const imabuTargets=[imabuCard.en,...imabuCard.alts];
for(const answer of ["I'm working on the imabu software now","I am working on the Imabu software right now","I'm working on Imabu now","I'm currently working on the Imabu software"])assert.equal(p.checkText(answer,imabuTargets,false),'ok');
for(const answer of ["I'm working on a Imabu software now","I'm working on a software now","I'm working on an Imabu software now","I work on the Imabu software yesterday","I'm not working on the Imabu software now"])assert.equal(p.checkText(answer,imabuTargets,false),'bad');
const statsCard=cards.find(c=>c.id==='p-whensalesdown');
assert.equal(p.checkText("When sales go down, I check all statistics.",[statsCard.en,...statsCard.alts],false),'ok');
assert.equal(p.checkText("I need a money",["I need money"],false),'bad');
assert.equal(p.checkText("I found bug",["I found a bug"],false),'bad');
assert.ok(p.COACH_TOPICS.article.rule.includes('Неисчисляемые'));
for(const c of cards.filter(c=>c.recommendation))assert.ok(c.recommendation.en&&c.recommendation.why);
console.log('Contextual article alternatives and natural speech recommendations passed');

const qa=cards.find(c=>c.id==='p-showsall'),qt=[qa.en,...qa.alts];
for(const a of ['My software shows all this.','My software shows all of this.','My software shows all of it.'])assert.equal(p.checkText(a,qt,false),'ok');
const qi=p.diagnose('My software shows this all',qt,{}).issues;
assert.equal(qi[0].topic,'quantifiers');assert.equal(qi[0].ch,10);assert.equal(p.coachTopic({card:qa},qi),'quantifiers');
assert.equal(p.coachTopic({card:qa},[]),'quantifiers');
assert.equal(p.diagnose('I know some them',['I know some of them'],{}).issues[0].topic,'quantifiers');
assert.equal(p.diagnose('All of we are ready',['All of us are ready'],{}).issues[0].topic,'quantifiers');
assert.ok(!p.diagnose('My software show this all',qt,{}).issues.some(i=>i.topic==='quantifiers'));
assert.equal(p.checkText('I know some them',['I know some of them'],false),'bad');
assert.equal(p.checkText('My software shows this all',qt,false),'bad');
assert.ok(p.COACH_TOPICS.quantifiers.tasks.length>=12);
assert.ok(p.vocabSearch(ref,'most of them').some(x=>x.score===0));
for(const id of ["d10-10","d10-11","d10-12","d10-13","d10-14","d10-15","d10-16","d10-17","d10-18","d10-19","d10-20","d10-21","d10-22","d10-23","d10-24"])assert.equal(p.coachTopic({d:drills.find(d=>d.id===id)},[]),'quantifiers');
console.log('Quantifier-specific feedback, alternatives, and exercises passed');

const silent=p.silentTiles('What do you do when sales go down?',()=>0);
assert.equal(silent.tiles.length,8);assert.equal(silent.tiles.filter(w=>w==='do').length,2);
assert.equal(silent.byLetters,false);
for(const w of 'What do you do when sales go down?'.split(' '))silent.picked.push(silent.tiles.findIndex((x,i)=>x===w&&!silent.picked.includes(i)));
assert.equal(p.silentAnswer(silent),'What do you do when sales go down?');
assert.equal(p.checkText(p.silentAnswer(silent),['What do you do when sales go down?'],false),'ok');
assert.equal(p.silentTiles('apple',()=>0).byLetters,true);
assert.equal(p.silentTiles('I',()=>0).byLetters,false);
console.log('Quiet recall tiles and duplicate tokens passed');

const e0=p.normalizeEngagement(null),t0=new Date(2026,11,3,12,0,0).getTime();
assert.equal(p.visitTouch(e0,t0),true);
assert.equal(p.visitTouch(e0,t0+10000),false);
assert.equal(p.visitTouch(e0,t0+30*60000+10000),true);
assert.equal(p.engagementSummary(e0,'2026-12-03').totalVisits,2);
assert.equal(p.recordStudyTime(e0,t0,t0+5000,t0,true),5000);
assert.equal(p.recordStudyTime(e0,t0+85000,t0+95000,t0,true),5000);
assert.equal(p.recordStudyTime(e0,t0+95000,t0+100000,t0,true),0);
assert.equal(p.recordStudyTime(e0,t0,t0+5000,t0,false),0);
assert.equal(p.recordStudyTime(e0,t0,t0+60000,t0,true),0);
assert.equal(p.engagementSummary(e0,'2026-12-03').todayMs,10000);
const midnight=new Date(2026,11,4,0,0,0).getTime();
assert.equal(p.recordStudyTime(e0,midnight-3000,midnight+2000,midnight-3000,true),5000);
assert.equal(e0.days['2026-12-03'].ms,13000);
assert.equal(e0.days['2026-12-04'].ms,2000);
assert.equal(p.engagementSummary(e0,'2026-12-04').weekMs,15000);
assert.equal(p.timeLabel(61*60000),'1 ч 1 мин');
assert.equal(p.studyMilestones(p.engagementSummary(e0,'2026-12-04'))[0].done,true);
assert.equal(p.studyMilestones(p.engagementSummary(e0,'2026-12-04'))[1].done,false);
assert.deepEqual(p.normalizeState(JSON.parse(JSON.stringify({engagement:e0}))).engagement,e0);
assert.equal(p.engagementSummary(p.normalizeState({days:{'2026-12-01':50}}).engagement,'2026-12-03').totalMs,0);
console.log('Active study time, visits, idle cutoff, midnight and backup tests passed');

assert.deepEqual(p.trainingTotals({ok:1,bad:1}),{correct:1,close:0,wrong:1,total:2});
assert.deepEqual(p.trainingTotals({ok:2,bad:1,close:1}),{correct:1,close:1,wrong:1,total:3});
assert.deepEqual(p.uniqueExplanations('Правило.',[{note:'Правило.'},{note:'Другое.'}]),['Правило.','Другое.']);
assert.equal(p.generatedSpeechTip({form:'negative',answer:'You do not buy food every day.'}).en,"You don't buy food every day.");
assert.equal(p.generatedSpeechTip({form:'negative',tense:'past',answer:'She did not work yesterday.'}).en,"She didn't work yesterday.");
assert.equal(p.generatedSpeechTip({form:'positive',answer:'I work.'}),null);
console.log('Completion totals, duplicate feedback and conversational contractions passed');


 // Natural alternatives in free-form travel dialogues; keep meaning and grammar strict.
const coffee = cards.find(c=>c.id==='tr-p-coffee');
for(const phrase of ['Can I have a cold coffee without sugar','Can I have an iced coffee without sugar, please?','Could I have a cold coffee without sugar?','I would like a cold coffee without sugar.'])
 assert.equal(p.checkText(phrase,[coffee.en].concat(coffee.alts),false),'ok',phrase);
for(const phrase of ['Can I have a cold coffee with sugar?','Can I have a hot coffee without sugar?','Can I has a cold coffee without sugar?','Can I have a cold coffee?'])
 assert.equal(p.checkText(phrase,[coffee.en].concat(coffee.alts),false),'bad',phrase);
assert.equal(p.checkText('Can I pay by card please',['Can I pay by card?'],false),'ok');
assert.equal(p.checkText('Can I pay by cash please',['Can I pay by card?'],false),'bad');

 
// Dedicated vocabulary selection: no grammar, stable progress IDs, daily cap and hotel context.
const vs=p.normalizeState({cards:{'lex-floor':{stage:2,due:'2026-12-05',first:'2026-12-04'},'lex-towel':{stage:1,due:'2026-12-06',first:'2026-12-05'},'r-ing':{stage:1,due:'2026-12-05',first:'2026-12-05'}},weak:{'w:floor':{k:'w',w:'floor',bad:1,ok:0,last:'2026-12-05'}}});
const vday='2026-12-05';
const vh=p.vocabularySelection(cards,vs,vday,5,{},'hotel');
assert.equal(vh.room,3);
assert.ok(vh.active.length>=30);
assert.ok(vh.active.every(c=>c.lesson==='2026-12-05'&&c.pack==='travel1'&&(c.type==='word'||c.type==='phrase')));
assert.deepEqual(vh.due.map(c=>c.id),['lex-floor']);
assert.ok(vh.quiz.every(c=>vs.cards[c.id]));
assert.ok(vh.fresh.every(c=>!vs.cards[c.id]));
assert.ok(p.vocabularySelection(cards,vs,vday,5,{},'weak').quiz.some(c=>c.id==='lex-floor'));
assert.ok(p.vocabularySelection(cards,vs,vday,5,{},'known').active.every(c=>vs.cards[c.id]));
assert.equal(p.vocabularySelection(cards,vs,vday,2,{},'all').room,0);
assert.ok(p.vocabularySelection(cards,vs,vday,5,{travel1:false},'hotel').fresh.length===0);
console.log('Vocabulary filters and shared daily allowance passed');

const v21=p.normalizeState({});
const unit=cards.find(c=>c.en==='I need to');assert.equal(p.vocabularyUnit(unit,v21),'pattern');
const sentence=cards.find(c=>c.en==='The floor is slippery when wet.');assert.equal(p.vocabularyUnit(sentence,v21),'');
assert.ok(p.vocabularyMatches('leaving',p.lexReference(cards,v21,lx)).some(c=>c.en==='leave'));
assert.deepEqual(p.vocabularyTokens("I'm looking for a shop."),["I'm","looking","for","a","shop"]);
let vm=p.vocabularyMemory(null,'learn','ok','2026-12-05');assert.equal(vm.stage,0);assert.equal(vm.due,'2026-12-05');
vm=p.vocabularyMemory(vm,'type','ok','2026-12-05');assert.equal(vm.stage,1);assert.equal(vm.due,'2026-12-06');
vm=p.vocabularyMemory(vm,'type','ok','2026-12-05');assert.equal(vm.stage,1);
vm=p.vocabularyMemory(vm,'recognize','ok','2026-12-06');assert.equal(vm.stage,1);
vm=p.vocabularyMemory(vm,'type','assisted','2026-12-07');assert.equal(vm.stage,0);assert.equal(vm.memory.recall.assisted,1);
p.focusWord(v21,unit.id,'2026-12-05');const vp=p.vocabularySelection(cards,v21,'2026-12-05',3,{},'all');
assert.ok(p.smartVocabulary(vp,v21,'2026-12-05').some(c=>c.id===unit.id));assert.ok(p.smartVocabulary(vp,v21,'2026-12-05').length<=3);
console.log('Vocabulary units, morphology, adaptive recall and hint handling passed');

const legacy=p.normalizeState({cards:{'lex-leave':{stage:2,first:'2026-12-04',due:'2026-12-06',reps:3}}});
const enriched=p.lexReference(cards,legacy,lx).find(c=>c.id==='lex-leave');assert.ok(enriched.forms&&enriched.forms.ing==='leaving');
const dups=p.vocabularySelection([{id:'a',en:'leave',ru:'уходить',type:'word'},{id:'lex-leave',en:'leave',ru:'уходить',type:'word'}],legacy,'2026-12-05',10,{},'all');assert.equal(dups.active.length,1);assert.equal(dups.active[0].id,'lex-leave');
const sm=p.smartVocabulary(p.vocabularySelection(cards,p.normalizeState({}),'2026-12-05',3,{},'all'),p.normalizeState({}),'2026-12-05');assert.ok(sm.some(c=>c.unit));assert.ok(sm.some(c=>c.type==='word'));
console.log('Unified daily lesson, active ID deduplication and lexical variety passed');
