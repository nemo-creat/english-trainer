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
