'use strict';
const assert = require('node:assert/strict');
const lex = require('../lexicon.json');
const cards = require('../cards.json').cards;
const norm = s => String(s).toLowerCase().replace(/[’‘`]/g,"'").replace(/[.,!?;:"“”()]/g,' ').replace(/\\s+/g,' ').trim().replace(/^to /,'');
const all = new Set();
for(const e of [...lex.entries,...lex.phrases]) { assert.ok(e.id); assert.ok(!all.has(e.id), 'Duplicate ID: '+e.id); all.add(e.id); }
const keys = new Set([...lex.entries.map(e=>norm(e.lemma)), ...cards.filter(c=>c.en&&['word','phrase'].includes(c.type)).map(c=>norm(c.en)), ...lex.phrases.filter(p=>p.familyBatch!=='2026-12-05').map(p=>norm(p.en))]);
let n=0; for(const p of lex.phrases.filter(p=>p.familyBatch==='2026-12-05')) {assert.ok(p.en.trim()&&p.ru.trim()&&p.topic);assert.ok(!keys.has(norm(p.en)), 'Duplicate family expression: '+p.en); keys.add(norm(p.en)); n++;}
assert.ok(n>=494); console.log('Conversational vocabulary checks passed: '+n);
