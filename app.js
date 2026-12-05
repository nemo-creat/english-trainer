'use strict';
/* English Trainer — карточки с интервальными повторами. Данные: cards.json, прогресс: localStorage. */
(function () {
  var INTERVALS = [0, 1, 3, 7, 14, 30]; // дней до следующего показа по ступеням (stage)
  var MAX_AGAIN = 3;                    // сколько раз за сессию возвращаем ошибочную карточку
  var LS = { progress: 'et_progress_v1', cards: 'et_cards_v1', settings: 'et_settings_v1', drills: 'et_drills_v1', beforeImport:'et_before_import_v2' };

  /* ---------- чистые функции (экспортируются для тестов) ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return fmtDate(new Date()); }
  function addDays(ds, n) {
    var p = ds.split('-').map(Number);
    return fmtDate(new Date(p[0], p[1] - 1, p[2] + n));
  }
  function daysBetween(a, b) {
    var pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
  }

  function applyRating(rec, rating, day) {
    var r = Object.assign({ stage: 0, due: day, lapses: 0, reps: 0, first: day }, rec || {});
    r.reps += 1;
    r.last = day;
    var top = INTERVALS.length - 1;
    if (rating === 'again') {
      r.stage = 0;
      r.lapses += 1;
      r.due = day;
    } else {
      r.stage = Math.min(top, r.stage + (rating === 'easy' ? 2 : 1));
      r.due = addDays(day, INTERVALS[r.stage]);
    }
    return r;
  }

  function norm(s) {
    return String(s).toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[.,!?;:"“”()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function lev(a, b) {
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  // Каноническая форма для сравнения: I'm = I am, don't = do not, right now = now, every day = daily
  function canon(s) {
    return expandContractions(norm(s))
      .replace(/\bright now\b/g, 'now').replace(/\bat the moment\b/g, 'now')
      .replace(/\bevery day\b/g, 'daily')
      .replace(/\s+/g, ' ').trim();
  }
  function expandContractions(t) {
    return t.replace(/\bwon't\b/g, 'will not').replace(/\bcan't\b/g, 'can not').replace(/\bcannot\b/g, 'can not')
      .replace(/\b(i|you|he|she|we|they|it)'d like\b/g, '$1 would like')
      .replace(/\b(\w+)n't\b/g, '$1 not')
      .replace(/\bi'm\b/g, 'i am').replace(/\b(\w+)'re\b/g, '$1 are').replace(/\b(\w+)'ll\b/g, '$1 will')
      .replace(/\b(he|she|it|that|there|what)'s\b/g, '$1 is').replace(/\b(\w+)'ve\b/g, '$1 have');
  }

  var knownRef = null; // известные приложению слова: отличает опечатку от другого слова
  function setKnown(m) { knownRef = m; }

  // 'ok' | 'close' (опечатка в слове, ответ по смыслу верный) | 'bad' | 'empty'
  function checkText(input, targets, allowTypo) {
    var g = norm(input);
    if (!g) return 'empty';
    var gc = canon(input);
    var list = [];
    targets.forEach(function (t) {
      var n = norm(t);
      list.push(n);
      if (n.indexOf('to ') === 0) list.push(n.slice(3));
    });
    if (list.indexOf(g) !== -1) return 'ok';
    // Courtesy is optional in free-form requests; preserve the requested item and modifiers.
    function courtesy(t) {
      return canon(t).replace(/^please (?!$)/, '').replace(/ please$/, '');
    }
    var polite = /^(?:please )?(?:can|could|may) (?:i|we|you) |^(?:please )?i would like /;
    if (polite.test(canon(input)) && list.some(function(t) {
      return polite.test(canon(t)) && courtesy(t) === courtesy(input);
    })) return 'ok';
    for (var k = 0; k < list.length; k++) if (canon(list[k]) === gc) return 'ok';
    if (allowTypo) {
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        if (t.length >= 6 && t.indexOf(' ') === -1 && g.indexOf(' ') === -1 && lev(g, t) <= 1 && !(knownRef && knownRef[g])) return 'close';
      }
      // предложение: верно по смыслу, но в 1–2 словах опечатка
      if (gc.indexOf(' ') !== -1) {
        var d = diagnose(input, targets, knownRef);
        if (d.issues.length >= 1 && d.issues.length <= 2 && d.issues.every(function (x) { return x.t === 'spell'; })) return 'close';
      }
    }
    return 'bad';
  }

  function wordDiff(target, heard) {
    var t = expand(target);
    var pool = expand(heard);
    var exact = t.join(' ') === pool.join(' ') && t.length > 0;
    var missing = [];
    t.forEach(function (w) {
      var i = pool.indexOf(w);
      if (i >= 0) pool.splice(i, 1); else missing.push(w);
    });
    return { missing: missing, extra: pool, exact: exact, score: exact ? 1 : (t.length ? Math.min(0.99, (t.length - missing.length) / t.length) : 0) };
  }

  function hash(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  function streak(days, day) {
    var n = 0;
    var d = days[day] ? day : addDays(day, -1);
    while (days[d]) { n++; d = addDays(d, -1); }
    return n;
  }

  // Пакет включён, если у карточки нет пакета или он не выключен в настройках
  function packOn(card, packs) {
    return !card.pack || !packs || packs[card.pack] !== false;
  }

  var LADDER = ['Новое', 'Увидел', 'Узнаю', 'Вспомню', 'Соберу', 'Закреплено'];
  // Ступень слова 0..5. «Соберу» и выше — только если слово использовано в собранных предложениях
  function ladder(card, rec, usedN) {
    if (!rec) return 0;
    if (rec.stage <= 0) return 1;
    if (rec.stage === 1) return 2;
    if (rec.stage >= 4 && (usedN || 0) >= 2) return 5;
    if (rec.stage >= 2 && (usedN || 0) >= 1) return 4;
    return 3;
  }
  function ladderCounts(cards, state, packs) {
    var res = [0, 0, 0, 0, 0, 0];
    cards.forEach(function (c) {
      if ((c.type !== 'word' && c.type !== 'phrase') || !packOn(c, packs)) return;
      res[ladder(c, state.cards[c.id], (state.used || {})[c.id])]++;
    });
    return res;
  }


  // Local personal vocabulary lives in the progress backup, never in the downloaded cards cache.
  function vocabKey(v){return norm(v||'').replace(/ё/g,'е').replace(/^to /,'');}
  function vocabSearch(cards,query){
    var q=vocabKey(query);if(!q)return [];
    var ru=/[а-яё]/i.test(q);
    return cards.filter(function(c){return (c.type==='word'||c.type==='phrase')&&c.en&&c.ru;}).map(function(c){
      var en=[c.en].concat(c.alts||[]).concat(lexForms(c)).map(vocabKey), r=[vocabKey(c.ru)].concat(c.ru.split(/[,;\/]/).map(vocabKey)).concat((c.senses||[]).flatMap(function(z){return z.ru.split(/[,;]/).map(vocabKey);}));
      var keys=ru?r:en, score=keys.indexOf(q)>=0?0:keys.some(function(k){return k.indexOf(q)>=0;})?1:99;
      if(score===99&&q.length>=4&&!q.includes(' ')&&keys.some(function(k){return !k.includes(' ')&&lev(q,k)<=1;}))score=2;
      return {card:c,score:score};
    }).filter(function(x){return x.score<99;}).sort(function(a,b){return a.score-b.score||a.card.en.localeCompare(b.card.en);}).slice(0,30);
  }
  function focusWord(st,id,day){
    var f=st.focus[id]||{requests:0};f.requests=(f.requests||0)+1;f.remaining=2;f.last=day;st.focus[id]=f;
    if(st.cards[id])st.cards[id]=Object.assign({},st.cards[id],{due:day});
  }
  function focused(st,id){return !!(st.focus&&st.focus[id]&&st.focus[id].remaining>0);}
  function focusRating(rec,rating,day,focus){
    var next=applyRating(rec,rating,day);
    if(focus&&focus.remaining>0&&rating!=='again'){
      var days=Math.min(daysBetween(day,next.due),focus.remaining>=2?1:3);
      next.due=addDays(day,days);
    }
    return next;
  }
  function makePersonalCard(st,cards,entry,day){
    var en=String(entry.en||'').trim(),ru=String(entry.ru||'').trim(),ex=String(entry.ex||'').trim(),exRu=String(entry.exRu||'').trim();
    if(!en||!ru||!/[A-Za-z]/.test(en)||/[А-Яа-яЁё]/.test(en)||!/[А-Яа-яЁё]/.test(ru)||en.length>240||ru.length>400||ex.length>500||exRu.length>500||!!ex!==!!exRu)throw Error('Укажи английское слово и русский перевод. Пример и его перевод заполняются парой.');
    var existing=cards.find(function(c){return (c.type==='word'||c.type==='phrase')&&[c.en].concat(c.alts||[]).some(function(v){return vocabKey(v)===vocabKey(en);});});
    if(existing)return {duplicate:existing};
    var id='personal-'+(st.personalSeq+1);while(cards.some(function(c){return c.id===id;})||st.personal[id]){st.personalSeq++;id='personal-'+(st.personalSeq+1);}
    st.personalSeq++;
    var type=entry.type==='phrase'?'phrase':'word';
    var c={id:id,type:type,en:en,ru:ru,lesson:day,personal:true};
    if(ex){c.ex=ex;c.exRu=exRu;}
    st.personal[id]=c;focusWord(st,id,day);return {card:c};
  }
  function combinedCards(base,st){
    var ids=new Set(base.map(function(c){return c.id;}));
    return base.concat(Object.values(st.personal||{}).filter(function(c){return c&&/^personal-\d+$/.test(c.id)&&!ids.has(c.id)&&typeof c.en==='string'&&typeof c.ru==='string'&&(c.type==='word'||c.type==='phrase');}));
  }
  function personalPriority(st,c){return focused(st,c.id)?0:c.personal?1:2;}


  function lexForms(c){return Object.values(c.forms||{}).flatMap(function(v){return typeof v==='string'?v.split('/'):[];}).map(norm).filter(Boolean);}
  function lexiconCards(data){
    if(!data||data.schema!==1||!Array.isArray(data.entries)||!Array.isArray(data.phrases))return [];
    var result=[],ids=new Set();
    data.entries.forEach(function(x){
      if(!x||!/^lex-/.test(x.id)||ids.has(x.id)||typeof x.lemma!=='string'||!Array.isArray(x.senses)||!x.senses.length)return;
      var meanings=x.senses.filter(function(z){return z&&typeof z.ru==='string'&&typeof z.pos==='string';});if(!meanings.length)return;
      ids.add(x.id);result.push({id:x.id,type:'word',en:x.lemma,ru:meanings.map(function(z){return z.ru;}).join('; '),senses:meanings,forms:x.forms||{},lexicon:true,lexOrder:x.order||99999,tier:x.tier||1,topics:x.topics||[],priority:x.priority||3,family:x.family||'',ex:x.example&&x.example.en,exRu:x.example&&x.example.ru});
    });
    data.phrases.forEach(function(x){if(x&&/^lexp-/.test(x.id)&&!ids.has(x.id)&&typeof x.en==='string'&&typeof x.ru==='string'){ids.add(x.id);result.push({id:x.id,type:'phrase',unit:x.unit,en:x.en,ru:x.ru,lexicon:true,lexOrder:100000,tier:x.tier||1,topics:x.topic?[x.topic]:[],priority:x.priority||3,family:x.family||'',ex:x.example&&x.example.en,exRu:x.example&&x.example.ru,note:x.note});}});
    return result;
  }
  function lexReference(base,st,lex){
    var current=combinedCards(base,st),byKey=new Map(),ids=new Set();
    current.forEach(function(c){if(c.en&&(c.type==='word'||c.type==='phrase')){var k=vocabKey(c.en);if(!byKey.has(k))byKey.set(k,c);}ids.add(c.id);});
    var extra=[];
    (lex||[]).forEach(function(c){
      var k=vocabKey(c.en),old=byKey.get(k);
      if(old&&(old.id===c.id||!(st.cards[c.id]||st.focus[c.id]))){
        // Keep the existing card ID/translation; enrich dictionary lookup with separate senses.
        var i=current.indexOf(old);var merged=Object.assign({},old,{unit:old.unit||c.unit,forms:c.forms||{},senses:c.senses||[],lexRef:c.id,topics:c.topics||[],family:old.family||c.family||'',ex:old.ex||c.ex,exRu:old.ex?old.exRu:c.exRu,note:old.note||c.note});current[i]=merged;byKey.set(k,merged);return;
      }
      if(!ids.has(c.id)){extra.push(c);ids.add(c.id);}
    });
    return current.concat(extra);
  }
  function lexStudyCards(reference,st,limit){
    var base=reference.filter(function(c){return !c.lexicon||st.cards[c.id]||st.focus[c.id];});
    var familiar=base.filter(function(c){return (c.type==='word'||c.type==='phrase')&&st.cards[c.id]&&st.cards[c.id].stage>=2;}).length;
    var maxTier=familiar>=3000?4:familiar>=1500?3:familiar>=750?2:1;
    var fresh=reference.filter(function(c){return c.lexicon&&!st.cards[c.id]&&!st.focus[c.id]&&c.tier<=maxTier;});
    // Rotate in small groups without admitting the entire reference dictionary to the exercises.
    var n=Math.max(0,Math.min(30,limit||12)),words=fresh.filter(function(c){return c.type==='word';}),phrases=fresh.filter(function(c){return c.type==='phrase';});
    var p=Math.min(3,Math.floor(n/4),phrases.length);
    function balanced(items,count){
      var picked=[],used=new Set(),topicCounts=Object.create(null);
      var ranked=items.slice().sort(function(a,b){
        var ap=a.lexOrder<=75?0:a.priority||3,bp=b.lexOrder<=75?0:b.priority||3;
        return ap-bp||a.lexOrder-b.lexOrder;
      });
      for(var i=0;i<ranked.length&&picked.length<count;i++){
        var c=ranked[i],t=(c.topics||[])[0]||'base';
        // Core functional vocabulary remains first; later groups are mixed.
        if(c.lexOrder>75&&topicCounts[t]>=3)continue;
        picked.push(c);used.add(c.id);topicCounts[t]=(topicCounts[t]||0)+1;
      }
      for(var j=0;j<ranked.length&&picked.length<count;j++)if(!used.has(ranked[j].id))picked.push(ranked[j]);
      return picked;
    }
    return base.concat(balanced(words,n-p),balanced(phrases,p));
  }
  function interleaveFresh(pool,st){
    var first=pool.filter(function(c){return personalPriority(st,c)<2;});
    var original=pool.filter(function(c){return personalPriority(st,c)===2&&!c.lexicon;});
    var lex=pool.filter(function(c){return personalPriority(st,c)===2&&c.lexicon;});
    var out=first.slice();
    while(original.length||lex.length){if(original.length)out.push(original.shift());if(lex.length)out.push(lex.shift());}
    return out;
  }

  function buildQueue(cards, state, day, newLimit, isOn) {
    var rec = function (c) { return state.cards[c.id]; };
    var newToday = cards.filter(function (c) { return rec(c) && rec(c).first === day; }).length;
    var due = cards.filter(function (c) { return rec(c) && rec(c).due <= day; });
    due.sort(function (a, b) {
      return Number(focused(state,b.id))-Number(focused(state,a.id)) || rec(a).due.localeCompare(rec(b).due) || rec(a).stage - rec(b).stage;
    });
    var room = Math.max(0, newLimit - newToday);
    var pool = cards.filter(function (c) { return !rec(c) && (focused(state,c.id)||!isOn||isOn(c)); });
    pool=interleaveFresh(pool,state);
    return { due: due, fresh: pool.slice(0, room), newToday: newToday, newLeft: pool.length };
  }

  function modeFor(card, rec, day, ttsOk) {
    if (card.type === 'rule') return 'flash';
    if (card.type === 'cloze') return 'cloze';
    if (!rec) return 'learn';
    if (rec.stage === 0) return 'flash';
    if (rec.stage >= 3 && ttsOk && hash(card.id + day) % 2 === 0) return 'listen';
    return 'type';
  }


  var STUDY_IDLE_MS=90000,VISIT_GAP_MS=30*60*1000,STUDY_TICK_MS=5000,STUDY_GOAL_MS=15*60000;
  function normalizeEngagement(value){
    var out={days:{},lastSeen:0};
    if(!value||typeof value!=='object')return out;
    if(Number.isFinite(value.lastSeen)&&value.lastSeen>0)out.lastSeen=value.lastSeen;
    Object.keys(value.days||{}).forEach(function(k){
      var x=value.days[k];if(!/^\d{4}-\d{2}-\d{2}$/.test(k)||!x||typeof x!=='object')return;
      out.days[k]={ms:Math.max(0,Math.min(86400000,Number(x.ms)||0)),visits:Math.max(0,Math.min(2880,Math.floor(Number(x.visits)||0)))};
    });
    return out;
  }
  function engagementDay(e,day){return e.days[day]||(e.days[day]={ms:0,visits:0});}
  function visitTouch(e,now){
    if(!Number.isFinite(now)||now<=0)return false;
    var newVisit=!e.lastSeen||now-e.lastSeen>=VISIT_GAP_MS;
    if(newVisit)engagementDay(e,fmtDate(new Date(now))).visits++;
    // A clock correction must not create another visit or freeze the counter in the future.
    e.lastSeen=now;
    return newVisit;
  }
  function recordStudyTime(e,start,end,lastInteraction,eligible){
    if(!eligible||!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(lastInteraction)||end<=start||end-start>15000)return 0;
    // Do not count a delayed timer after a frozen tab or device sleep.
    var until=Math.min(end,lastInteraction+STUDY_IDLE_MS);
    if(until<=start)return 0;
    var cur=start;
    while(cur<until){
      var d=new Date(cur),day=fmtDate(d),mid=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime();
      var next=Math.min(until,mid);if(next<=cur)break;
      var row=engagementDay(e,day);row.ms=Math.min(86400000,row.ms+next-cur);cur=next;
    }
    return cur-start;
  }
  function timeLabel(ms){
    var minutes=Math.floor(Math.max(0,ms||0)/60000);
    if(!minutes)return ms>0?'меньше 1 мин':'0 мин';
    var hours=Math.floor(minutes/60);return hours?hours+' ч '+(minutes%60)+' мин':minutes+' мин';
  }
  function engagementSummary(e,day){
    var rows=e.days||{},total=0,visits=0,studyDays=0;
    Object.keys(rows).forEach(function(k){var x=rows[k];total+=x.ms;visits+=x.visits;if(x.ms>=60000)studyDays++;});
    var week=[];
    for(var i=6;i>=0;i--){var key=addDays(day,-i),r=rows[key]||{ms:0,visits:0};week.push({day:key,ms:r.ms,visits:r.visits});}
    var today=rows[day]||{ms:0,visits:0},weekMs=week.reduce(function(n,r){return n+r.ms;},0);
    return {totalMs:total,totalVisits:visits,studyDays:studyDays,todayMs:today.ms,todayVisits:today.visits,week:week,weekMs:weekMs};
  }
  function studyMilestones(a){
    return [
      {title:'Первый шаг',hint:'Первое посещение',done:a.totalVisits>=1},
      {title:'15 минут для себя',hint:'15 минут занятий всего',done:a.totalMs>=15*60000},
      {title:'Час английского',hint:'1 час занятий всего',done:a.totalMs>=60*60000},
      {title:'Формирую привычку',hint:'3 дня занятий (от 1 минуты)',done:a.studyDays>=3},
      {title:'10 возвращений',hint:'10 посещений',done:a.totalVisits>=10},
      {title:'Пять часов практики',hint:'5 часов занятий всего',done:a.totalMs>=5*60*60000},
      {title:'Моя неделя',hint:'7 дней занятий (от 1 минуты)',done:a.studyDays>=7}
    ];
  }

  function normalizeState(s) {
    return {
      v: 1,
      engagement:normalizeEngagement(s&&s.engagement),
      cards: (s && s.cards) || {},
      days: (s && s.days) || {},
      extra: (s && s.extra) || {},
      drills: (s && s.drills) || {},   // прогресс упражнений по правилам: id -> {ok, bad, last}
      train: (s && s.train) || {},
      sentence: (s && s.sentence) || {},
      generated: (s && s.generated) || {},
      generatedBuild: (s && s.generatedBuild) || {},
      generatedType: (s && s.generatedType) || {},
      activity: (s && s.activity) || {},
      dialogue: (s && s.dialogue) || {},
      journal: (s && s.journal) || {},
      personal:(s&&s.personal)||{},focus:(s&&s.focus)||{},pending:(s&&s.pending)||{},personalSeq:Math.max(0,Number(s&&s.personalSeq)||0),
      reinforce:(s && s.reinforce)||{},coachStats:(s && s.coachStats)||{}, // отдельный прогресс сборки предложений     // прогресс тренажёров слов: id -> {ok, bad, last}
      weak: (s && s.weak) || {},       // слабые места: 'r:<глава>' или 'w:<слово>' -> {k, ch, w, bad, ok, last, ex}
      used: (s && s.used) || {}        // сколько раз слово использовано в собранных предложениях: id -> n
    };
  }

  /* Portable backup: legacy v1 state remains readable by old web versions. */
  var BACKUP_MAX=10*1024*1024;
  function backupObject(v){return !!v&&typeof v==='object'&&!Array.isArray(v);}
  function cleanBackupSettings(s,fallback){
    var base=Object.assign({newPerDay:10,rate:0.9,packs:{},quiet:false},fallback||{});
    if(!backupObject(s))return base;
    if([5,10,15,20].indexOf(s.newPerDay)>=0)base.newPerDay=s.newPerDay;
    if(typeof s.rate==='number'&&Number.isFinite(s.rate)&&s.rate>=0.5&&s.rate<=1.2)base.rate=s.rate;
    if(typeof s.quiet==='boolean')base.quiet=s.quiet;
    if(backupObject(s.packs)){base.packs={};Object.keys(s.packs).forEach(function(k){if(!['__proto__','constructor','prototype'].includes(k)&&typeof s.packs[k]==='boolean')base.packs[k]=s.packs[k];});}
    return base;
  }
  function buildBackup(progress,prefs){
    return Object.assign({},normalizeState(progress),{backupVersion:2,settings:cleanBackupSettings(prefs)});
  }
  function parseBackup(raw,currentSettings){
    if(typeof raw!=='string'||raw.length>BACKUP_MAX)throw Error('size');
    var data=JSON.parse(raw,function(k,v){if(['__proto__','constructor','prototype'].includes(k))throw Error('unsafe key');return v;});
    if(!backupObject(data)||!backupObject(data.cards)||(data.backupVersion!=null&&data.backupVersion!==2)||(data.v!=null&&data.v!==1))throw Error('format');
    ['days','extra','drills','train','sentence','generated','generatedBuild','generatedType','activity','dialogue','journal','reinforce','coachStats','weak','used','personal','focus','pending','engagement'].forEach(function(k){if(data[k]!=null&&!backupObject(data[k]))throw Error('format');});
    Object.keys(data.cards).forEach(function(k){var c=data.cards[k];if(!backupObject(c)||!Number.isInteger(c.stage)||c.stage<0||c.stage>=INTERVALS.length||typeof c.due!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(c.due))throw Error('card format');});
    if(data.backupVersion===2&&!backupObject(data.settings))throw Error('settings format');
    return {state:normalizeState(data),settings:cleanBackupSettings(data.backupVersion===2?data.settings:null,currentSettings)};
  }

  /* ---------- тренажёры: чистые функции ---------- */
  function shuffle(arr, rng) {
    rng = rng || Math.random;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // Выбор n элементов: сначала те, где больше ошибок и меньше верных ответов, новые тоже в приоритете
  function pickWeighted(items, prog, n, rng) {
    rng = rng || Math.random;
    var scored = items.map(function (it) {
      var r = prog && prog[it.id];
      var score = r ? (r.bad * 2 - r.ok * 0.7) : 1.5;
      return { it: it, s: score + rng() * 2 };
    });
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, n).map(function (x) { return x.it; });
  }

  // 4 варианта ответа: верный + 3 неверных из pool (без повторов текста)
  function makeChoices(card, pool, field, rng) {
    var right = card[field];
    var same = pool.filter(function (c) { return c.id !== card.id && c.type === card.type && c[field] !== right; });
    var others = same.length >= 3 ? same : pool.filter(function (c) { return c.id !== card.id && c[field] !== right; });
    var seen = {}; seen[right] = 1;
    var wrong = [];
    shuffle(others, rng).forEach(function (c) {
      if (wrong.length < 3 && !seen[c[field]]) { seen[c[field]] = 1; wrong.push(c[field]); }
    });
    return shuffle([right].concat(wrong), rng);
  }

  // Плитки для сборки: слова предложения (+ лишние) или буквы слова. Порядок не должен совпадать с верным.
  function makeTiles(answer, extra, byLetters, rng) {
    var base = byLetters ? answer.toLowerCase().split('') : answer.split(/\s+/);
    var tiles = base.concat(extra || []);
    var out = shuffle(tiles, rng);
    for (var k = 0; k < 6 && tiles.length > 1 && out.join(' ') === base.join(' '); k++) out = shuffle(tiles, rng);
    return out;
  }

  function silentTiles(text,rng){
    var clean=String(text||'').trim(),byLetters=/^[a-z]+$/i.test(clean)&&clean.length>1&&clean.length<=18;
    return {tiles:makeTiles(clean,[],byLetters,rng),picked:[],byLetters:byLetters};
  }
  function silentAnswer(ex){return ex.picked.map(function(i){return ex.tiles[i];}).join(ex.byLetters?'':' ');}
  function checkBuild(tokens, answer, byLetters) {
    var joined = tokens.join(byLetters ? '' : ' ');
    return checkText(joined, [answer], false) === 'ok';
  }


  /* Present Simple: проверенные лексические рамки лежат в самих карточках.
     Генератор меняет лицо, форму глагола и тип предложения, не склеивая произвольные слова. */
  var SENTENCE_SUBJECTS = [
    ['I','я',0,false], ['you','ты',1,false], ['he','он',2,true],
    ['she','она',2,true], ['we','мы',3,false], ['they','они',4,false]
  ];
  function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function sentenceTasks(pool, progress, packs) {
    var available = Object.create(null);
    pool.forEach(function(c){ available[c.id] = c; });
    var tasks = [];
    pool.forEach(function(c) {
      if (!packOn(c,packs) && !(progress.cards || {})[c.id]) return;
      (c.sentenceFrames || []).forEach(function(f) {
        if (!f.id || !f.verb || !f.third || !Array.isArray(f.ruVerb) || f.ruVerb.length !== 5) return;
        var deps = [c.id].concat(f.requires || []);
        if (!deps.every(function(id){return available[id] && (packOn(available[id],packs) || (progress.cards || {})[id]);})) return;
        var fresh = deps.some(function(id){return !(progress.cards || {})[id];});
        SENTENCE_SUBJECTS.forEach(function(sub) {
          ['positive','negative','question'].forEach(function(form) {
            var aux = sub[3] ? 'does' : 'do', third = sub[3] ? f.third : f.verb;
            var en = form === 'positive' ? sub[0] + ' ' + third : form === 'negative' ? sub[0] + ' ' + aux + ' not ' + f.verb : aux + ' ' + sub[0] + ' ' + f.verb;
            en = capitalize(en + (f.tail ? ' ' + f.tail : '')) + (form === 'question' ? '?' : '.');
            var ru = capitalize(sub[1] + ' ' + (form === 'negative' ? 'не ' : '') + f.ruVerb[sub[2]] + (f.ruTail ? ' ' + f.ruTail : '')) + (form === 'question' ? '?' : '.');
            var ch = form === 'question' ? 6 : form === 'negative' ? 7 : 2;
            var why = form === 'question' ? 'Вопрос: Do/Does + подлежащее + глагол без -s.' : form === 'negative' ? 'Отрицание: подлежащее + do/does not + глагол без -s.' : sub[3] ? 'Present Simple: с he/she к глаголу добавляем -s/-es (или особую форму).' : 'Present Simple: с I/you/we/they глагол в обычной форме.';
            var alts = [];
            if (form === 'negative') alts.push(en.replace(/\bdo not\b/,"don't").replace(/\bdoes not\b/,"doesn't"));
            if (/ every day\.$/.test(en)) alts.push(en.replace(/ every day\.$/,' daily.'));
            tasks.push({id:'gen:'+c.id+':'+f.id+':'+sub[0]+':'+form,card:c,answer:en,ru:ru,form:form,ch:ch,why:why,alts:alts,fresh:fresh,wordIds:deps});
          });
        });
      });
    });
    return tasks;
  }

  var ADVANCED_FRAMES=[["work","at home","дома",["работаю","работаешь","работает","работаем","работают"],["работал","работала","работали"],"работать"],["cook","dinner","ужин",["готовлю","готовишь","готовит","готовим","готовят"],["готовил","готовила","готовили"],"готовить"],["read","a book","книгу",["читаю","читаешь","читает","читаем","читают"],["читал","читала","читали"],"читать"],["drink","tea","чай",["пью","пьёшь","пьёт","пьём","пьют"],["пил","пила","пили"],"пить"],["check","sales","продажи",["проверяю","проверяешь","проверяет","проверяем","проверяют"],["проверял","проверяла","проверяли"],"проверять"],["learn","English","английский",["учу","учишь","учит","учим","учат"],["учил","учила","учили"],"учить"],["write","a message","сообщение",["пишу","пишешь","пишет","пишем","пишут"],["писал","писала","писали"],"писать"],["watch","a movie","фильм",["смотрю","смотришь","смотрит","смотрим","смотрят"],["смотрел","смотрела","смотрели"],"смотреть"],["wait","for a taxi","такси",["жду","ждёшь","ждёт","ждём","ждут"],["ждал","ждала","ждали"],"ждать"],["play","the guitar","на гитаре",["играю","играешь","играет","играем","играют"],["играл","играла","играли"],"играть"],["study","English","английский",["изучаю","изучаешь","изучает","изучаем","изучают"],["изучал","изучала","изучали"],"изучать"],["walk","in the park","в парке",["гуляю","гуляешь","гуляет","гуляем","гуляют"],["гулял","гуляла","гуляли"],"гулять"]];
  function extendedSentenceTasks(pool,progress,packs,drills,reference){
    var ready=new Set(grammarRoute(drills||[],progress).filter(function(x){return x.ready;}).map(function(x){return x.ch;}));
    if(!ready.has(2))return [];
    var words=new Map();
    pool.filter(function(c){return c.type==='word'&&progress.cards[c.id]&&progress.cards[c.id].stage>=2;}).forEach(function(c){words.set(vocabKey(c.en),c);});
    var source=new Map((reference||pool).filter(function(c){return c.type==='word'&&c.forms&&c.forms.past;}).map(function(c){return [vocabKey(c.en),c];}));
    var tasks=[];
    ADVANCED_FRAMES.forEach(function(f,idx){
      var v=f[0],anchor=words.get(v),m=source.get(v);
      if(!anchor||!m)return;
      // Require every non-function content word in the object to have been studied.
      var deps=f[1].split(' ').map(norm).filter(function(w){return !['a','the','at','in','for'].includes(w);});
      if(!deps.every(function(w){return words.has(w);}))return;
      var ids=[anchor.id].concat(deps.map(function(w){return words.get(w).id;}));
      var tenses=[];if(ready.has(3))tenses.push('continuous');if(ready.has(4))tenses.push('past');if(ready.has(5))tenses.push('future');
      tenses.forEach(function(tense){
        // Use explicit subject translations to avoid invented Russian agreement. I/you past gender stays masculine in the prompt.
        SENTENCE_SUBJECTS.forEach(function(sub){
          ['positive','negative','question'].forEach(function(form){
            var neg=form==='negative',q=form==='question',person=sub[0],base=v,tail=' '+f[1],en,ru,why,ch,coach,alts=[];
            if(tense==='continuous'){
              var be=person==='I'?'am':sub[3]?'is':'are',ing=m.forms.ing.split('/')[0];
              en=q?be+' '+person+' '+ing+tail+' now':person+' '+be+(neg?' not':'')+' '+ing+tail+' now';
              ru=sub[1]+' сейчас '+(neg?'не ':'')+f[3][sub[2]]+' '+f[2];why='Действие прямо сейчас: am/is/are + форма -ing; в вопросе be перед подлежащим.';ch=3;coach='continuous';
            }else if(tense==='past'){
              var past=m.forms.past.split('/')[0],rPast=f[4][person==='she'?1:person==='we'||person==='they'?2:0];
              en=q?'did '+person+' '+base+tail+' yesterday':person+' '+(neg?'did not '+base:past)+tail+' yesterday';
              ru=sub[1]+' вчера '+(neg?'не ':'')+rPast+' '+f[2];why=q||neg?'Did / did not + основная форма глагола.':'Past Simple: прошедшая форма глагола '+past+'.';ch=q?6:neg?7:4;coach=q?'did':neg?'pastnegative':'past';
            }else{
              en=q?'will '+person+' '+base+tail+' tomorrow':person+' will '+(neg?'not ':'')+base+tail+' tomorrow';
              var ruFuture=['буду','будешь','будет','будем','будут'][sub[2]];
              ru=sub[1]+' завтра '+(neg?'не ':'')+ruFuture+' '+f[5]+' '+f[2];why='Will + основная форма глагола; в вопросе will перед подлежащим.';ch=5;coach='future';
            }
            en=capitalize(en)+(q?'?':'.');ru=capitalize(ru)+(q?'?':'.');
            if(neg)alts.push(en.replace(/\bdid not\b/,"didn't").replace(/\bwill not\b/,"won't").replace(/\bis not\b/,"isn't").replace(/\bare not\b/,"aren't"));
            tasks.push({id:'gen2:'+v+':'+idx+':'+tense+':'+person+':'+form,card:anchor,answer:en,ru:ru,form:form,ch:ch,tense:tense,coach:coach,why:why,alts:alts,fresh:false,wordIds:ids});
          });
        });
      });
    });
    return tasks;
  }

  function selectSentenceTasks(tasks, progress, n, rng) {
    rng = rng || Math.random;
    var history = progress.generated || {}, weak = progress.weak || {}, selected = [], used = Object.create(null), anchors = Object.create(null);
    function score(t) {
      var r = history[t.id], w = weak['r:'+t.ch], wr = weak['w:'+t.card.en.toLowerCase()];
      return (r ? r.bad*2-r.ok*0.7 : 1.5) + Math.max(0,w ? w.bad*2-w.ok : 0)*0.25 + Math.max(0,wr ? wr.bad*2-wr.ok : 0)*0.2 + rng()*2;
    }
    var ranked = tasks.map(function(t){return {t:t,s:score(t)};}).sort(function(a,b){return b.s-a.s;}).map(function(x){return x.t;});
    var forms = ['positive','negative','question'];
    function take(fresh,form,distinct) {
      var t = ranked.find(function(t){return t.fresh===fresh && (!form || t.form===form) && !used[canon(t.answer)] && (!distinct || !anchors[t.card.id]);});
      if (!t) return false;
      selected.push(t); used[canon(t.answer)]=true; anchors[t.card.id]=true; return true;
    }
    var reviewN = Math.max(0,n-Math.min(3,n));
    for(var i=0;i<reviewN;i++) if(!take(false,forms[i%3],true) && !take(false,null,true) && !take(false,forms[i%3],false) && !take(false,null,false)) break;
    for(var j=selected.length;j<n;j++) if(!take(true,forms[j%3],true) && !take(true,null,true) && !take(true,forms[j%3],false) && !take(true,null,false)) break;
    while(selected.length<n && (take(false,null,true)||take(false,null,false)||take(true,null,true)||take(true,null,false))) {}
    return shuffle(selected,rng);
  }


  /* Учебный маршрут: фактические попытки и самоотчёт живого общения не смешиваются. */
  var LESSON_ORDER = [1,2,6,7,3,4,5,8,10,11,9];
  var DAILY_GOALS = {review:5,fresh:5,grammar:5,sentences:5,listen:3,dialogue:3};
  function activityDay(state, day) { return (state.activity || {})[day] || {}; }
  function markActivity(state,day,kind,id,ok) {
    if (!Object.prototype.hasOwnProperty.call(DAILY_GOALS,kind) && kind!=='errors') return;
    var activity=state.activity || (state.activity={}), d=activity[day] || (activity[day]={});
    var group=d[kind] || (d[kind]={});
    var item=group[id] || (group[id]={tries:0,ok:0});
    item.tries++; if(ok) item.ok++;
  }
  function countActivity(state,day,kind) { return Object.keys(activityDay(state,day)[kind] || {}).length; }
  function skillSummary(records) {
    var result={attempts:0,correct:0,distinct:0,solved:0,accuracy:null};
    Object.values(records || {}).forEach(function(r){
      if(!r || typeof r!=='object')return;
      var ok=Number(r.ok)||0,bad=Number(r.bad)||0;
      if(ok+bad<=0)return;
      result.attempts+=ok+bad;result.correct+=ok;result.distinct++;if(ok>0)result.solved++;
    });
    if(result.attempts)result.accuracy=Math.round(100*result.correct/result.attempts);
    return result;
  }
  function grammarRoute(drills,state) {
    var stats=chapterStats(drills,state.drills || {}), weak=state.weak || {};
    return LESSON_ORDER.filter(function(ch){return stats[ch];}).map(function(ch){
      var st=stats[ch], rows=drills.filter(function(d){return d.ch===ch;});
      var correct=rows.filter(function(d){var r=(state.drills||{})[d.id];return r&&r.ok>0;}).length;
      var acc=st.ok+st.bad?Math.round(100*st.ok/(st.ok+st.bad)):null;
      var w=weak['r:'+ch], outstanding=w?Math.max(0,weakScore(w)):0;
      var ready=correct>=Math.min(5,st.total)&&acc!==null&&acc>=80&&outstanding===0;
      return {ch:ch,total:st.total,seen:st.seen,correct:correct,accuracy:acc,weak:outstanding,ready:ready};
    });
  }
  function lessonFocus(drills,state) {
    var route=grammarRoute(drills,state);
    var weak=route.filter(function(r){return r.weak>0;}).sort(function(a,b){return b.weak-a.weak;});
    return (weak[0] || route.find(function(r){return !r.ready;}) || route[0] || {}).ch || 1;
  }
  function recommendedSentenceMode(state) {
    var build=skillSummary(state.generatedBuild);
    return build.solved>=8 && build.accuracy>=80?'generatedType':'generatedBuild';
  }
  var DIALOGUES = [
    {id:'cafe',title:'В кафе',turns:[
      ['order','Good morning! What would you like?','Закажи холодный кофе без сахара.','tr-p-coffee'],
      ['milk','Would you like milk with that?','Попроси без молока.','tr-p-milk'],
      ['ice','Would you like ice?','Попроси со льдом.','tr-p-ice'],
      ['finish','Anything else?','Скажи, что это всё, и поблагодари.','tr-p-thatsall'],
      ['pay','How would you like to pay?','Спроси, можно ли оплатить картой.','tr-p-pay']
    ]},
    {id:'shop',title:'В магазине',turns:[
      ['bananas','Hello! Can I help you?','Попроси бананов.','tr-p-bananas'],
      ['finish','Anything else?','Скажи, что это всё, и поблагодари.','tr-p-thatsall'],
      ['pay','Will that be cash or card?','Спроси, можно ли оплатить картой.','tr-p-pay']
    ]},
    {id:'directions',title:'Ориентируемся в городе',turns:[
      ['atm','Hello! How can I help you?','Уточни, есть ли поблизости банкомат.','tr-p-atm'],
      ['pharmacy','Is there anything else you need?','Спроси, где ближайшая аптека.','tr-p-pharmacy'],
      ['supermarket','What else are you looking for?','Спроси, где ближайший супермаркет.','tr-p-supermarket'],
      ['restaurant','Are you looking for somewhere to eat?','Уточни, есть ли поблизости хороший ресторан.','tr-p-restaurant']
    ]},
    {id:'help',title:'Когда не понимаешь собеседника',turns:[
      ['slow','Hello, could you tell me where you are staying and how long you will be here?','Попроси говорить медленнее.','tr-p-slowly'],
      ['repeat','Sure. Are you staying here for a week?','Попроси повторить.','tr-p-repeat'],
      ['understand','I mean, how many days are you staying?','Скажи, что не понимаешь.','tr-p-dontunderstand']
    ]}
  ];
  function dialogueItems(cards, state, packs, topic) {
    var byId=Object.create(null);cards.forEach(function(c){byId[c.id]=c;});
    var scene=DIALOGUES.find(function(d){return d.id===topic;});
    if(!scene)return [];
    return scene.turns.filter(function(t){var c=byId[t[3]];return c&&(packOn(c,packs)||(state.cards||{})[c.id]);}).map(function(t){
      var c=byId[t[3]];
      return {id:'dlg:'+scene.id+':'+t[0],store:'dialogue',origKind:'dialogue',kind:'type',card:c,
        dialogue:true,tag:'Диалог · '+scene.title,prompt:'Ответь собеседнику',partner:t[1],ru:t[2],answer:c.en,alts:c.alts||[],why:c.note||''};
    });
  }
  function dailyRoute(state,day,cards,drills,packs,newLimit) {
    var v=vocabularySelection(cards,state,day,newLimit,packs,'all'),queue={due:v.due,fresh:v.fresh.slice(0,v.room)};
    var reviewed=countActivity(state,day,'review'), fresh=countActivity(state,day,'fresh');
    var focus=lessonFocus(drills,state), mode=recommendedSentenceMode(state);
    var row=function(kind,title,target,action,extra){
      var done=countActivity(state,day,kind);
      return Object.assign({kind:kind,title:title,target:target,done:done,complete:done>=target,action:action},extra||{});
    };
    return [
      row('review','Повтори знакомое',Math.min(DAILY_GOALS.review,reviewed+queue.due.filter(function(c){return !(activityDay(state,day).review||{})[c.id];}).length),'daily-review'),
      row('fresh','Познакомься с новыми словами',Math.min(DAILY_GOALS.fresh,fresh+queue.fresh.length),'daily-fresh'),
      row('grammar','Пойми грамматику',DAILY_GOALS.grammar,'tstart',{train:'chapter',ch:focus}),
      row('sentences','Применяй: предложения',DAILY_GOALS.sentences,'tstart',{train:mode}),
      row('listen','Послушай и распознай',DAILY_GOALS.listen,'tstart',{train:'listen'}),
      row('dialogue','Ответь в ситуации',DAILY_GOALS.dialogue,'dialogues')
    ];
  }

  function nextLessonStep(rows, availability) {
    availability=availability || {};
    return rows.find(function(r){return !r.complete && availability[r.kind]!==false;}) || null;
  }

  var COACH_TOPICS={"agreement":{"ch":2,"title":"Окончание глагола","rule":"В утвердительном Present Simple с he, she, it (3-е лицо единственного числа) обычный смысловой глагол получает -s/-es. С I, you, we, they — основная форма.","examples":["I show — я показываю.","She shows — она показывает.","They show — они показывают."],"tasks":[["She ___ sales every day.","Она проверяет продажи каждый день.",["check","checks"],"checks"],["They ___ coffee every morning.","Они пьют кофе каждое утро.",["drinks","drink"],"drink"],["He ___ the app every day.","Он использует приложение каждый день.",["use","uses"],"uses"],["My phone ___ notifications.","Мой телефон показывает уведомления.",["shows","show"],"shows"]]},"be":{"ch":1,"title":"Глагол be","rule":"В настоящем времени: I am; he/she/it is; you/we/they are. Be нужен, например, чтобы описать состояние или профессию.","examples":["I am ready.","She is busy.","They are here."],"tasks":[["She ___ busy.","Она занята.",["is","are"],"is"],["I ___ ready.","Я готов.",["is","am"],"am"],["They ___ here.","Они здесь.",["is","are"],"are"]]},"order":{"ch":1,"title":"Порядок слов","rule":"В обычном утверждении: сначала кто/что, затем действие, затем объект.","examples":["I drink tea.","She checks sales."],"tasks":[["Я пью чай.","",["I drink tea.","Drink I tea."],"I drink tea."],["Они проверяют продажи.","",["They sales check.","They check sales."],"They check sales."],["Она любит кофе.","",["She likes coffee.","Likes she coffee."],"She likes coffee."]]},"continuous":{"ch":3,"title":"Действие прямо сейчас","rule":"Present Continuous: am/is/are + форма -ing. I am; he/she/it is; you/we/they are.","examples":["I am working now.","She is reading now."],"tasks":[["She ___ cooking now.","Она сейчас готовит.",["is","are"],"is"],["I am ___ now.","Я сейчас работаю.",["work","working"],"working"],["They ___ eating now.","Они сейчас едят.",["is","are"],"are"]]},"past":{"ch":4,"title":"Действие в прошлом","rule":"В Past Simple для завершённого действия употребляем прошедшую форму. Правильные глаголы получают -ed/-d; неправильные запоминаем отдельно.","examples":["I work every day.","I worked yesterday."],"tasks":[["Yesterday I ___ sales.","Вчера я проверил продажи.",["check","checked"],"checked"],["She ___ the app last week.","Она использовала приложение на прошлой неделе.",["used","use"],"used"],["He ___ bugs yesterday.","Он исправил баги вчера.",["fixes","fixed"],"fixed"]]},"future":{"ch":5,"title":"Будущее с will","rule":"После will ставим основную форму глагола, без -s/-ed. Will одинаков для всех лиц.","examples":["I will work.","She will work."],"tasks":[["She will ___ tomorrow.","Она будет работать завтра.",["work","works"],"work"],["I will ___ sales tomorrow.","Я проверю продажи завтра.",["checked","check"],"check"],["He will ___ the app.","Он будет использовать приложение.",["use","uses"],"use"]]},"question":{"ch":6,"title":"Вопросы с do/does","rule":"В Present Simple: Do + I/you/we/they; Does + he/she/it. После do/does — основная форма.","examples":["Do you work?","Does she work?"],"tasks":[["___ she drink coffee?","Она пьёт кофе?",["Do","Does"],"Does"],["Does he ___ English?","Он говорит по-английски?",["speak","speaks"],"speak"],["___ they work here?","Они здесь работают?",["Does","Do"],"Do"]]},"did":{"ch":6,"title":"Вопросы о прошлом","rule":"Did + подлежащее + основная форма смыслового глагола.","examples":["Did you work yesterday?","Did she check sales?"],"tasks":[["Did she ___ sales yesterday?","Она проверяла продажи вчера?",["check","checked"],"check"],["___ you work yesterday?","Ты работал вчера?",["Does","Did"],"Did"],["Did he ___ the app?","Он использовал приложение?",["used","use"],"use"]]},"negative":{"ch":7,"title":"Отрицание с do/does not","rule":"I/you/we/they do not (don't); he/she/it does not (doesn't). Далее основная форма глагола.","examples":["I don't work.","She doesn't work."],"tasks":[["She ___ drink coffee.","Она не пьёт кофе.",["don't","doesn't"],"doesn't"],["He doesn't ___ the app.","Он не использует приложение.",["use","uses"],"use"],["They ___ work here.","Они здесь не работают.",["doesn't","don't"],"don't"]]},"pastnegative":{"ch":7,"title":"Отрицание в прошлом","rule":"Did not (didn't) + основная форма смыслового глагола.","examples":["I didn't work yesterday."],"tasks":[["She didn't ___ yesterday.","Она не работала вчера.",["work","worked"],"work"],["I ___ check sales yesterday.","Я не проверял продажи вчера.",["don't","didn't"],"didn't"],["They didn't ___ the app.","Они не использовали приложение.",["used","use"],"use"]]},"article":{"ch":8,"title":"Артикли a/an/the","rule":"A/an — один неконкретный исчисляемый предмет (a перед согласным звуком, an перед гласным). The — конкретный или известный предмет, вещество или набор данных. Неисчисляемые и множественные существительные в общем смысле часто без артикля, но с the, когда речь о конкретном. Имена продуктов обычно без артикля.","examples":["a phone / an app","I found a bug. The bug is small."],"tasks":[["It is ___ app.","Это одно из приложений.",["a","an"],"an"],["I need ___ phone.","Мне нужен телефон (любой).",["an","a"],"a"],["I found a bug. ___ bug is small.","Я нашёл баг. Этот баг небольшой.",["A","The"],"The"],["I develop ___. (ПО вообще)","Я разрабатываю программное обеспечение.",["software","a software"],"software"],["I installed some software. Now I'll update ___ software. (то же ПО)","Я установил ПО. Сейчас обновлю это ПО.",["a","the"],"the"]]},"compare":{"ch":9,"title":"Сравнительная форма","rule":"Многие короткие прилагательные получают -er; с beautiful используем more. Good → better.","examples":["small → smaller","good → better","beautiful → more beautiful"],"tasks":[["good → ___","Сравнительная форма.",["gooder","better"],"better"],["This phone is ___ than that one.","Этот телефон меньше.",["smaller","small"],"smaller"],["This app is ___ than that one. (beautiful)","Это приложение красивее.",["beautifuler","more beautiful"],"more beautiful"]]},"like":{"ch":10,"title":"Глагол после like","rule":"После like возможны like doing и like to do. Здесь тренируем форму -ing.","examples":["I like reading.","I like to read."],"tasks":[["I like ___ English. (форма -ing)","Мне нравится изучать английский.",["learn","learning"],"learning"],["She likes ___ tea. (форма -ing)","Ей нравится пить чай.",["drinking","drink"],"drinking"],["I like ___ food. (форма -ing)","Мне нравится готовить еду.",["cooking","cook"],"cooking"]]},"infinitive":{"ch":10,"title":"Want/need + to","rule":"Когда после want/need идёт действие, часто употребляем to + основная форма глагола.","examples":["I want to drink.","I need to work."],"tasks":[["I want ___ drink water.","Я хочу пить воду.",["to","—"],"to"],["She needs to ___ sales.","Ей нужно проверить продажи.",["check","checks"],"check"],["They want ___ learn English.","Они хотят учить английский.",["—","to"],"to"]]},"breakfast":{"ch":11,"title":"For breakfast","rule":"For breakfast — на завтрак; for lunch — на обед; for dinner — на ужин.","examples":["I drink tea for breakfast."],"tasks":[["I eat eggs ___ breakfast.","Я ем яйца на завтрак.",["for","on"],"for"],["She drinks tea ___ breakfast.","Она пьёт чай на завтрак.",["on","for"],"for"],["We eat fish ___ dinner.","Мы едим рыбу на ужин.",["for","on"],"for"]]},"quantifiers":{"ch":10,"title":"Всё это и часть группы: all / some / both / most + of","rule":"All this / all of this — всё это; all that / all of that — всё то. Перед личным местоимением в таком сочетании употребляем of: all of us, some of them, most of it. С конкретной группой: some of these books, both of my friends. All и both перед this/these/the/my могут употребляться и без of. Some people — некоторые люди вообще; some of the people — некоторые из конкретной группы. This/that — единственное число или неисчисляемое; these/those — множественное.","examples":["all this / all of this — всё это","all that / all of that — всё то","all these books — все эти книги","all of them — все они / их всех","some people / some of the people — некоторые люди вообще / некоторые из конкретной группы","both of us — мы оба","none of them — никто из них / ни один из них"],"tasks":[["My software shows ___.","Моя программа показывает всё это.",["all this","this all"],"all this"],["I want ___.","Я хочу всё это.",["all of it","all it"],"all of it"],["___ are ready. (личное местоимение)","Мы все готовы.",["All of us","All of we"],"All of us"],["I know ___. (некоторых из них)","Я знаю некоторых из них.",["some them","some of them"],"some of them"],["___ are here. (оба из них)","Они оба здесь.",["Both of them","Both of they"],"Both of them"],["___ work. (большинство из них)","Большинство из них работают.",["Most them","Most of them"],"Most of them"],["I need ___. (эти книги, мн. число)","Мне нужны все эти книги.",["all this books","all these books"],"all these books"],["___ is correct. (ничто из этого)","Ничто из этого не верно.",["None of this","None this"],"None of this"],["I like ___. (некоторые из этих песен)","Мне нравятся некоторые из этих песен.",["some of these songs","some of songs"],"some of these songs"],["___ is different. (каждый из них)","Каждый из них отличается.",["Each of them","Each of they"],"Each of them"],["I bought ___. (две, обе книги из набора)","Я купил обе книги.",["both of the books","both of books"],"both of the books"],["___ of these phones is mine. (один)","Один из этих телефонов мой.",["One","All"],"One"]]}};
  var COACH_DRILLS={"d01-01":"be","d01-02":"be","d01-03":"be","d01-04":"be","d01-06":"order","d01-07":"agreement","d02-01":"agreement","d02-02":"agreement","d02-03":"agreement","d02-04":"agreement","d02-05":"agreement","d02-06":"agreement","d02-08":"agreement","d02-09":"agreement","d01-08":"continuous","d03-01":"continuous","d03-02":"continuous","d03-04":"continuous","d03-08":"continuous","d03-09":"continuous","d04-01":"past","d04-03":"past","d04-05":"past","d04-07":"past","d05-01":"future","d05-02":"future","d05-03":"future","d05-05":"future","d05-06":"future","d02-10":"question","d06-01":"question","d06-02":"question","d06-03":"question","d06-07":"question","d06-08":"question","d06-09":"question","d06-04":"did","d06-05":"did","d07-01":"negative","d07-02":"negative","d07-06":"negative","d07-03":"pastnegative","d08-01":"article","d08-02":"article","d08-03":"article","d08-05":"article","d08-07":"article","d08-08":"article","d09-01":"compare","d09-02":"compare","d09-03":"compare","d09-04":"compare","d09-05":"compare","d10-01":"like","d10-02":"infinitive","d10-08":"infinitive","d10-09":"breakfast","d11-02":"breakfast","d10-10":"quantifiers","d10-11":"quantifiers","d10-12":"quantifiers","d10-13":"quantifiers","d10-14":"quantifiers","d10-15":"quantifiers","d10-16":"quantifiers","d10-17":"quantifiers","d10-18":"quantifiers","d10-19":"quantifiers","d10-20":"quantifiers","d10-21":"quantifiers","d10-22":"quantifiers","d10-23":"quantifiers","d10-24":"quantifiers"};
  var COACH_CARDS={"c-shows":"agreement","c-helps":"agreement","c-uses":"agreement","c-working":"continuous","c-fixed":"past","c-worked":"past","c-does":"question","c-thestats":"article","c-making":"like","c-cooler":"compare","c-better":"compare"};
  function coachTopic(item,issues){
    if((issues||[]).some(function(i){return i.topic==='quantifiers';}))return 'quantifiers';
    if(item.card&&item.card.id==='p-showsall'&&!(issues||[]).length)return 'quantifiers';
    if(item.card&&COACH_CARDS[item.card.id])return COACH_CARDS[item.card.id];
    if(item.d&&COACH_DRILLS[item.d.id])return COACH_DRILLS[item.d.id];
    if(item.task&&item.task.coach)return item.task.coach;
    if(item.task&&(issues||[]).some(function(i){return i.t==='rule'||(i.got&&i.want&&sameStem(i.got,i.want));})){
      return item.task.form==='question'?'question':item.task.form==='negative'?'negative':'agreement';
    }
    var r=(issues||[]).find(function(i){return i.t==='rule';});
    if(!r)return null;
    if(r.ch===1&&/порядок/.test(r.note||''))return 'order';
    if(r.ch===1&&/am \/ is \/ are/.test(r.note||''))return 'be';
    if(r.ch===3)return 'continuous';
    if(r.ch===5)return 'future';
    if(r.ch===8)return 'article';
    if(r.ch===9)return 'compare';
    return null;
  }
  function coachExercise(topic,avoid,offset){
    var def=COACH_TOPICS[topic];if(!def)return null;
    var candidates=def.tasks.map(function(t,i){return {id:topic+':'+i,topic:topic,q:t[0],ru:t[1],options:t[2].slice(),answer:t[3]};}).filter(function(t){return (avoid||[]).indexOf(t.id)<0;});
    if(!candidates.length)return coachExercise(topic,[],offset);
    return candidates[Math.abs(Number(offset)||0)%candidates.length];
  }
  function scheduleCoach(state,topic,day,source){
    var ex=coachExercise(topic,[],(state.coachStats[topic]||{}).tries||0);
    if(!ex)return null;
    var old=state.reinforce[topic];
    if(!old)state.reinforce[topic]={topic:topic,source:source,created:day,dueDay:day,dueAt:(state.days[day]||0)+4,stage:0,used:[ex.id]};
    else {old.source=source;old.used=Array.from(new Set((old.used||[]).concat(ex.id)));}
    return {exercise:ex,selected:null};
  }
  function dueCoach(state,day){
    return Object.values(state.reinforce||{}).filter(function(r){return r&&COACH_TOPICS[r.topic]&&(day>r.dueDay||(day===r.dueDay&&(r.stage===1||(state.days[day]||0)>=r.dueAt)));}).sort(function(a,b){return a.dueDay.localeCompare(b.dueDay)||a.dueAt-b.dueAt;})[0]||null;
  }
  function markCoach(state,topic,correct,day,delayed,exerciseId){
    var r=state.coachStats[topic]||(state.coachStats[topic]={tries:0,ok:0,delayed:0});
    r.tries++;if(correct)r.ok++;if(delayed)r.delayed++;
    var q=state.reinforce[topic];
    if(delayed&&q){
      q.used=Array.from(new Set((q.used||[]).concat(exerciseId)));
      if(q.stage===1&&correct)delete state.reinforce[topic];
      else {q.stage=1;q.dueDay=addDays(day,1);q.dueAt=0;}
      if(correct)noteOkTo(state.weak,'r:'+COACH_TOPICS[topic].ch);
    }
  }


  var BASIC_GLOSS={"i":"я","you":"ты; вы","he":"он","she":"она","it":"это; оно; он/она о предмете","we":"мы","they":"они","my":"мой, моя, моё, мои","your":"твой; ваш","his":"его","her":"её; ей","our":"наш","their":"их","me":"меня; мне","him":"его; ему","us":"нас; нам","them":"их; им","this":"этот; это","that":"тот; то; что","these":"эти","those":"те","a":"неопределённый артикль перед согласным звуком","an":"неопределённый артикль перед гласным звуком","the":"определённый артикль: конкретное или известное","am":"форма be с I: быть","is":"форма be с he/she/it: быть","are":"форма be с you/we/they: быть","be":"быть","was":"был, была, было","were":"были; был/была с you","do":"делать; вспомогательный глагол в вопросах и отрицаниях","does":"делает; вспомогательный глагол с he/she/it","did":"делал; вспомогательный глагол прошедшего времени","not":"не","no":"нет; никакой","yes":"да","will":"вспомогательный глагол будущего времени","can":"мочь; уметь","could":"мог; вежливое «могли бы»","would":"бы; в вежливых просьбах","should":"следует; стоило бы","have":"иметь; иногда вспомогательный глагол","has":"имеет; форма have с he/she/it","had":"имел; прошедшая форма have","i'm":"I am — я (форма be)","you're":"you are — ты/вы (форма be)","he's":"he is / he has — зависит от контекста","she's":"she is / she has — зависит от контекста","it's":"it is / it has — зависит от контекста","we're":"we are — мы (форма be)","they're":"they are — они (форма be)","don't":"do not — не (I/you/we/they)","doesn't":"does not — не (he/she/it)","didn't":"did not — не (прошедшее время)","isn't":"is not — не является","aren't":"are not — не являются","can't":"cannot — не могу/не может","won't":"will not — не буду/не будет","i'll":"I will — я буду","i'd":"I would / I had — зависит от контекста","that's":"that is / that has — зависит от контекста","where's":"where is — где находится","and":"и","or":"или","but":"но","because":"потому что","if":"если","when":"когда","where":"где; куда","what":"что; какой","why":"почему","how":"как","who":"кто","which":"который; какой","in":"в; внутри","on":"на; в (с днями и датами)","at":"в; у; в точке или в указанное время","to":"к; в; показатель инфинитива","from":"из; от","with":"с","without":"без","for":"для; на; в течение","by":"у; посредством; к сроку","of":"из; принадлежность или связь","about":"о; около","as":"как; в качестве","into":"внутрь; в","than":"чем (в сравнении)","before":"до; перед; раньше","after":"после","some":"немного; несколько","any":"какой-либо; любой","all":"все; весь","every":"каждый","many":"много (исчисляемое)","much":"много (неисчисляемое)","more":"больше; более","less":"меньше; менее","one":"один","two":"два","three":"три","eight":"восемь","day":"день","days":"дни","today":"сегодня","yesterday":"вчера","tomorrow":"завтра","now":"сейчас","right":"правый; правильный; прямо (right now)","morning":"утро","night":"ночь","week":"неделя","last":"прошлый; последний","home":"дом; домой","here":"здесь; сюда","there":"там; туда; there is/are сообщает о наличии","please":"пожалуйста","thanks":"спасибо","thank":"благодарить","very":"очень","too":"тоже; слишком","again":"снова","just":"просто; только что","only":"только","always":"всегда","never":"никогда","ready":"готовый","busy":"занятой","normal":"обычный, нормальный","good":"хороший","cool":"крутой; прохладный","big":"большой","new":"новый","old":"старый","small":"маленький","nearest":"ближайший","near":"рядом; близко","like":"нравиться; как, подобно","likes":"нравится (форма like с he/she/it)","make":"делать, создавать","makes":"делает, создаёт","making":"форма -ing от make — делать, создавать","use":"использовать; использование","uses":"использует (форма use с he/she/it)","using":"форма -ing от use — использовать","used":"использовал; использованный","open":"открывать; открытый","close":"закрывать; близкий","change":"изменять; изменение","stay":"оставаться; проживать","go":"идти; ехать","goes":"идёт; едет","went":"пошёл; поехал","get":"получать; добираться","know":"знать","knows":"знает","find":"находить","found":"нашёл","see":"видеть","meet":"встречать; знакомиться","take":"брать; делать (в устойчивых сочетаниях)","give":"давать","repeat":"повторять","say":"говорить; сказать","tell":"рассказывать; сообщать","ask":"спрашивать; просить","choose":"выбирать","select":"выбирать","set":"установить; настроить","check":"проверять","show":"показывать","help":"помогать","fix":"исправлять","cook":"готовить еду","cooking":"форма -ing от cook — готовить","read":"читать","reading":"читать, чтение (форма -ing)","learn":"изучать","study":"учиться; изучать","work":"работать; работа","phone":"телефон","program":"программа","computer":"компьютер","screen":"экран","button":"кнопка","file":"файл","language":"язык","dictionary":"словарь","word":"слово","words":"слова","sentence":"предложение","answer":"ответ; отвечать","question":"вопрос","money":"деньги","data":"данные","milk":"молоко","sugar":"сахар","ice":"лёд","cold":"холодный","hot":"горячий","bananas":"бананы","banana":"банан","eggs":"яйца","egg":"яйцо","fish":"рыба; рыбачить","sandwiches":"сэндвичи","sandwich":"сэндвич","lunch":"обед","dinner":"ужин","taxi":"такси","driver":"водитель","people":"люди","time":"время","place":"место","way":"способ; путь","thing":"вещь; дело","things":"вещи; дела","else":"ещё; другой","anything":"что-нибудь; что-либо","something":"что-то","slowly":"медленно","slower":"медленнее","available":"доступный; имеющийся","default":"по умолчанию","settings":"настройки","wi-fi":"Wi-Fi, беспроводная сеть","bluetooth":"Bluetooth, беспроводная связь"};
  var COACH_COMPARE={"agreement":[["I show.","Я показываю."],["She shows.","Она показывает."],["They show.","Они показывают."]],"be":[["I am ready.","Я готов."],["She is busy.","Она занята."],["They are here.","Они здесь."]],"order":[["I drink tea.","Я пью чай."],["She checks sales.","Она проверяет продажи."]],"continuous":[["I work every day.","Я работаю каждый день."],["I am working now.","Я сейчас работаю."]],"past":[["I work every day.","Я работаю каждый день."],["I worked yesterday.","Я работал вчера."]],"future":[["I will work.","Я буду работать."],["She will work.","Она будет работать."]],"question":[["Do you work?","Ты работаешь?"],["Does she work?","Она работает?"]],"did":[["Did you work yesterday?","Ты работал вчера?"],["Did she check sales?","Она проверяла продажи?"]],"negative":[["I don't work.","Я не работаю."],["She doesn't work.","Она не работает."]],"pastnegative":[["I worked yesterday.","Я работал вчера."],["I didn't work yesterday.","Я не работал вчера."]],"article":[["a phone / an app","один неконкретный телефон / приложение"],["I found a bug. The bug is small.","Я нашёл баг. Этот баг небольшой."],["I develop software.","Я разрабатываю ПО вообще."],["I update the software.","Я обновляю конкретное ПО."]],"compare":[["small → smaller","маленький → меньше"],["good → better","хороший → лучше"],["beautiful → more beautiful","красивый → красивее"]],"like":[["I like reading.","Мне нравится читать."],["I like to read.","Мне нравится читать."]],"infinitive":[["I want to drink.","Я хочу пить."],["I need to work.","Мне нужно работать."]],"breakfast":[["I drink tea for breakfast.","Я пью чай на завтрак."],["I eat fish for dinner.","Я ем рыбу на ужин."]],"quantifiers":[["all this / all of this","всё это"],["all that / all of that","всё то"],["all these books","все эти книги"],["all of them","все они / их всех"],["some people / some of the people","некоторые люди вообще / некоторые из конкретной группы"],["both of us","мы оба"],["none of them","никто из них / ни один из них"]]};
  function lookupWord(word,cards){
    var key=norm(word),all=cards||[],out=[],seen=Object.create(null);
    if(!key||key.indexOf(' ')!==-1)return [];
    function add(base,ru,detail){if(!ru||seen[ru])return;seen[ru]=true;out.push({base:base,ru:ru,detail:detail});}
    all.forEach(function(c){if(c.type==='word'&&c.en&&norm(c.en).replace(/^to /,'')===key)add(c.en,c.ru,'Из словаря');});
    all.forEach(function(c){if(c.type!=='word'||!c.en)return;var base=norm(c.en).replace(/^to /,'');if(key===base||lexForms(c).includes(key)){(c.senses||[]).forEach(function(z){var pos=({"verb":"глагол","noun":"существительное","adj":"прилагательное","adv":"наречие","pron":"местоимение","det":"определитель","prep":"предлог","conj":"союз","modal":"модальный глагол","article":"артикль","interj":"междометие","num":"числительное"})[z.pos]||z.pos;add(c.en,z.ru,key===base?'Общий словарь · '+pos:'Словоформа · '+pos);});}});
    if(Object.prototype.hasOwnProperty.call(BASIC_GLOSS,key))add(key,BASIC_GLOSS[key],'Базовое значение');
    // Only known lexical frames, not fuzzy matches, supply definitions of inflected verbs.
    all.forEach(function(c){(c.sentenceFrames||[]).forEach(function(fr){
      var v=norm(fr.verb||''),third=norm(fr.third||'');
      if(!v||v.indexOf(' ')!==-1||key!==third||third===v)return;
      var vc=all.find(function(x){return x.type==='word'&&x.en&&norm(x.en).replace(/^to /,'')===v;});
      add(v,vc?vc.ru:BASIC_GLOSS[v],'Форма глагола с he/she/it');
    });});
    var explicit={worked:'work',working:'work',checked:'check',checking:'check',fixed:'fix',fixing:'fix',helped:'help',helping:'help',shown:'show',showing:'show',studies:'study',studied:'study',studying:'study',drinking:'drink',drank:'drink',eating:'eat',ate:'eat',bought:'buy',buying:'buy',paid:'pay',paying:'pay',spoke:'speak',speaking:'speak',learned:'learn',learning:'learn',wanted:'want',needed:'need',walked:'walk',walking:'walk',running:'run',running:'run',sellers:'seller',bugs:'bug',apps:'app',phones:'phone',notifications:'notification'};
    if(!out.length&&Object.prototype.hasOwnProperty.call(explicit,key)){
      var base=explicit[key],c=all.find(function(c){return c.type==='word'&&c.en&&norm(c.en).replace(/^to /,'')===base;});
      add(base,c?c.ru:BASIC_GLOSS[base],'Основное слово; форма зависит от контекста');
    }
    return out.slice(0,4);
  }
  function ratingDays(rec,rating,day){return daysBetween(day,applyRating(rec,rating,day).due);}
  function intervalLabel(n){if(n===0)return 'Сегодня';if(n===1)return 'Через 1 день';return 'Через '+n+' '+(n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'дня':'дней');}
  function resultProgress(done,total,completed){return Math.min(total,done+(completed?1:0));}

  function chapterStats(drills, prog) {
    var res = {};
    drills.forEach(function (d) {
      var s = res[d.ch] || (res[d.ch] = { total: 0, seen: 0, ok: 0, bad: 0 });
      s.total++;
      var r = prog && prog[d.id];
      if (r) { s.seen++; s.ok += r.ok; s.bad += r.bad; }
    });
    return res;
  }

  /* ---------- диагностика ошибок: слово или правило ---------- */
  var SETS = {
    be: ['am', 'is', 'are', 'was', 'were', 'be', 'been'],
    aux: ['do', 'does', 'did'],
    art: ['a', 'an', 'the'],
    prep: ['in', 'on', 'at', 'for', 'as', 'of', 'with', 'by', 'from', 'about'],
    cmp: ['more', 'most', 'than'],
    conj: ['and', 'because', 'when', 'but', 'or', 'to'],
    will: ['will']
  };
  function setOf(w) {
    for (var k in SETS) if (SETS[k].indexOf(w) !== -1) return k;
    return null;
  }

  function expand(s) {
    return canon(s).split(' ').filter(Boolean);
  }

  function stem(w) {
    var s = w;
    if (s.length > 4 && /(ies|ied)$/.test(s)) s = s.slice(0, -3) + 'y';
    else s = s.replace(/(ing|est|er|ed|es|s)$/, '');
    if (s.length >= 3 && /(.)\1$/.test(s)) s = s.slice(0, -1);
    return s.replace(/e$/, '');
  }
  function suffixKind(w) {
    if (/ing$/.test(w)) return 'ing';
    if (/ed$/.test(w)) return 'ed';
    if (/(est|er)$/.test(w)) return 'er';
    if (/(ies|es|s)$/.test(w)) return 's';
    return '';
  }
  function sameStem(a, b) { return a !== b && a.length >= 3 && b.length >= 3 && stem(a) === stem(b); }

  var INFL = {
    s: [2, 'У смысловых глаголов и существительных окончание -s выполняет разные функции.'],
    ed: [4, 'У правильных глаголов прошедшая форма обычно -ed/-d; у неправильных — особая форма.'],
    ing: [3, 'Для действия сейчас: am/is/are + глагол-ing. Форма -ing встречается и в других конструкциях.'],
    er: [9, 'сравнение: короткое слово + -er, длинное: more + слово']
  };
  var CTX_AFTER = { do: [6, 'после do / does глагол без окончаний'], does: [6, 'после do / does глагол без окончаний'],
    did: [6, 'после did глагол в обычной форме'], will: [5, 'после will глагол без окончаний'],
    to: [10, 'В конструкции to + инфинитив используется основная форма глагола'] };

  function pairIssue(g, w, prevW, known, auxCtx) {
    if((w===g+'s'||g===w+'s'||w===g+'es'||g===w+'es') && Math.min(g.length,w.length)>=3 && !auxCtx)return {t:'word',got:g,want:w,note:'Нужна форма «'+w+'», а не «'+g+'». У существительных и глаголов окончание -s выполняет разные функции.'};
    if (sameStem(g, w)) {
      var kw = suffixKind(w), kg = suffixKind(g);
      var ctxw = prevW === 'to' ? 'to' : auxCtx;
      if (!kw && ctxw && CTX_AFTER[ctxw]) return { t: 'rule', ch: CTX_AFTER[ctxw][0], note: CTX_AFTER[ctxw][1], got: g, want: w };
      var k = kw || kg;
      if (k && INFL[k] && k !== 's') return { t: 'rule', ch: INFL[k][0], note: INFL[k][1], got: g, want: w };
    }
    var sg = setOf(g), sw = setOf(w);
    if (sg && sw && (sg === sw || (sg === 'conj' || sw === 'conj'))) return fnIssue(sw, w, g);
    if (sg && sw) return fnIssue(sw, w, g);
    var maxLen = Math.max(g.length, w.length);
    if (Math.min(g.length, w.length) >= 3 && lev(g, w) <= (maxLen >= 7 ? 2 : 1)) {
      return known && known[g] ? { t: 'word', got: g, want: w } : { t: 'spell', got: g, want: w };
    }
    return { t: 'word', got: g, want: w };
  }

  // ошибка со служебным словом (артикль, предлог, am/is/are, do/does/did, will, and/because/to)
  function fnIssue(set, w, g, ctx) {
    var x = w || g;
    if (set === 'be') {
      if (/^(was|were)$/.test(x) || /^(was|were)$/.test(g || '')) return { t: 'rule', ch: 4, note: 'прошедшее время от «быть»: was / were', got: g || '', want: w || '' };
      if (ctx === 'ing') return { t: 'rule', ch: 3, note: 'В Present Continuous: am/is/are + форма -ing. В утвердительном Present Simple смысловой глагол обычно без am/is/are.', got: g || '', want: w || '' };
      return { t: 'rule', ch: 1, note: 'глагол «быть»: am / is / are', got: g || '', want: w || '' };
    }
    if (set === 'aux') return { t: 'rule', ch: 6, note: 'do / does / did в вопросах и отрицании', got: g || '', want: w || '' };
    if (set === 'art') return { t: 'rule', ch: 8, note: 'артикли a / an / the', got: g || '', want: w || '' };
    if (set === 'prep') return { t: 'rule', ch: 11, note: 'предлог', got: g || '', want: w || '' };
    if (set === 'cmp') return { t: 'rule', ch: 9, note: 'сравнение прилагательных', got: g || '', want: w || '' };
    if (set === 'will') return { t: 'rule', ch: 5, note: 'будущее: will + глагол', got: g || '', want: w || '' };
    return { t: 'rule', ch: 10, note: 'связки: and / because / when / to', got: g || '', want: w || '' };
  }

  // Разбор ответа по словам. Возвращает {issues:[{t:'rule'|'spell'|'word', ch?, note?, got, want}], target}

  function quantifierIssue(given,targets){
    var g=canon(given), pairs=[];
    ['this','that','these','those'].forEach(function(d){
      pairs.push([d+' all','all '+d],[d+' all','all of '+d],['of all '+d,'all of '+d]);
    });
    ['all','some','most','both','none','each','one','many','few','half','any','neither','either'].forEach(function(q){
      ['us','them','it','you','me','him','her'].forEach(function(pr){pairs.push([q+' '+pr,q+' of '+pr]);});
      ['we','they','he','she','i'].forEach(function(pr,i){pairs.push([q+' of '+pr,q+' of '+['us','them','him','her','me'][i]]);});
      ['this','that','these','those','the','my','your','his','her','our','their'].forEach(function(d){
        if(q!=='all'&&q!=='both'&&q!=='half')pairs.push([q+' '+d,q+' of '+d]);
      });
    });
    pairs.push(['all this books','all these books'],['all that books','all those books']);
    for(var i=0;i<targets.length;i++){
      var t=canon(targets[i]);
      for(var j=0;j<pairs.length;j++){
        var a=pairs[j][0],b=pairs[j][1];
        // Word boundaries by padding spaces; do not rewrite an accepted answer.
        if((' '+g+' ').indexOf(' '+a+' ')!==-1&&(' '+g+' ').replace(' '+a+' ',' '+b+' ').trim()===t)
          return {t:'rule',ch:10,topic:'quantifiers',note:'Здесь сравни сочетания «'+a+'» и «'+b+'». Остальная часть предложения совпадает с допустимым вариантом.',got:a,want:b};
      }
    }
    return null;
  }

  function diagnose(given, targets, known) {
    var specific=quantifierIssue(given,targets);if(specific)return {issues:[specific],target:targets.find(function(t){return (' '+canon(given)+' ').replace(' '+specific.got+' ',' '+specific.want+' ').trim()===canon(t);})||targets[0]};
    var g = expand(given), best = null;
    targets.forEach(function (t) {
      var w = expand(t);
      var ops = alignOps(g, w);
      if (!best || ops.cost < best.cost) best = { cost: ops.cost, ops: ops.list, target: t, w: w };
    });
    if (!best) return { issues: [], target: '' };
    var issues = [];
    var auxCtx = best.w.filter(function (x) { return x === 'do' || x === 'does' || x === 'did' || x === 'will'; })[0] || '';
    var sortedEq = g.slice().sort().join(' ') === best.w.slice().sort().join(' ');
    if (sortedEq && g.join(' ') !== best.w.join(' ')) {
      return { issues: [{ t: 'rule', ch: 1, note: 'Проверь порядок слов в образце: в утверждении обычно подлежащее + сказуемое; в вопросе порядок может отличаться.', got: g.join(' '), want: best.w.join(' ') }], target: best.target };
    }
    best.ops.forEach(function (o) {
      if (o.op === 's') issues.push(pairIssue(o.g, o.w, o.pw, known, auxCtx));
      else if (o.op === 'i') { // лишнее слово в ответе
        var s = setOf(o.g);
        if (s === 'be' && o.g === 'am') issues.push({ t: 'rule', ch: 3, note: 'I\'m + простой глагол — ошибка: для привычки просто I + глагол', got: o.g, want: '' });
        else if (s === 'be' && !/^(was|were)$/.test(o.g)) issues.push({ t: 'rule', ch: 1, note: 'В данном образце is/are лишнее. Несколько глаголов возможны, если образуют подходящую конструкцию.', got: o.g, want: '' });
        else if (s) issues.push(fnIssue(s, '', o.g, ''));
        else issues.push({ t: 'word', got: o.g, want: '', note: 'лишнее слово «' + o.g + '»' });
      } else if (o.op === 'd') { // слово пропущено
        var s2 = setOf(o.w);
        if (s2) issues.push(fnIssue(s2, o.w, '', /ing$/.test(o.nw || '') ? 'ing' : ''));
        else issues.push({ t: 'word', got: '', want: o.w, note: 'пропущено слово «' + o.w + '»' });
      }
    });
    return { issues: issues, target: best.target };
  }

  function alignOps(g, w) {
    var n = g.length, m = w.length, D = [], i, j;
    function sub(a, b) {
      if (a === b) return 0;
      if (sameStem(a, b) || lev(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 4))) return 0.4;
      var sa = setOf(a);
      if (sa && sa === setOf(b)) return 0.6;
      return 1.6;
    }
    for (i = 0; i <= n; i++) { D[i] = []; for (j = 0; j <= m; j++) D[i][j] = 0; }
    for (i = 1; i <= n; i++) D[i][0] = i;
    for (j = 1; j <= m; j++) D[0][j] = j;
    for (i = 1; i <= n; i++) for (j = 1; j <= m; j++) {
      D[i][j] = Math.min(D[i - 1][j - 1] + sub(g[i - 1], w[j - 1]), D[i - 1][j] + 1, D[i][j - 1] + 1);
    }
    var list = [];
    i = n; j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + sub(g[i - 1], w[j - 1]))) < 1e-9) {
        if (g[i - 1] !== w[j - 1]) list.push({ op: 's', g: g[i - 1], w: w[j - 1], pw: w[j - 2] || '', nw: w[j] || '' });
        i--; j--;
      } else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-9) {
        list.push({ op: 'i', g: g[i - 1], nw: g[i] || '' }); i--;
      } else {
        list.push({ op: 'd', w: w[j - 1], nw: w[j] || '' }); j--;
      }
    }
    list.reverse();
    return { cost: D[n][m], list: list };
  }

  // ключ «слабого места»: правило по главе или слово
  function issueKey(is) {
    if (is.t === 'rule') return 'r:' + is.ch;
    var w = (is.want || '').toLowerCase();
    return w ? 'w:' + w : null;
  }
  function weakScore(e) { return e.bad * 2 - e.ok; }
  function noteIssuesTo(weak, issues, day) {
    var done = {};
    (issues || []).forEach(function (is) {
      var key = issueKey(is);
      if (!key) return;
      if (done[key]) return;
      done[key] = 1;
      var e = weak[key] || (weak[key] = { k: is.t === 'rule' ? 'r' : 'w', ch: is.ch, w: is.t === 'rule' ? undefined : is.want, bad: 0, ok: 0, last: day, ex: [] });
      e.bad++; e.last = day;
      var ex = is.got || is.want ? { got: is.got || '', want: is.want || '', t: is.t } : null;
      if (ex) { e.ex.push(ex); if (e.ex.length > 3) e.ex.shift(); }
    });
  }
  function noteOkTo(weak, key) {
    var e = weak[key];
    if (e) e.ok = Math.min(e.ok + 1, e.bad * 2); // счёт не уходит ниже нуля: новая ошибка сразу вернёт тему в слабые
  }
  function weakList(weak) {
    return Object.keys(weak || {}).map(function (k) { var e = weak[k]; return { key: k, e: e, score: weakScore(e) }; })
      .filter(function (x) { return x.score > 0; })
      .sort(function (a, b) { return b.score - a.score || b.e.last.localeCompare(a.e.last); });
  }

  // Текст «Отчёт для бади»: его вставляют в чат в начале урока
  function buildReport(o) {
    var st = o.state, day = o.day, cards = o.cards, L = [];
    var words = cards.filter(function (c) { return (c.type === 'word' || c.type === 'phrase') && packOn(c, o.packs); });
    var counts = ladderCounts(cards, st, o.packs);
    var due = cards.filter(function (c) { return st.cards[c.id] && st.cards[c.id].due <= day; }).length;
    var active = words.filter(function (c) { return ladder(c, st.cards[c.id], (st.used || {})[c.id]) >= 3; })
      .sort(function (a, b) { return (st.cards[b.id].first || '').localeCompare(st.cards[a.id].first || ''); }).slice(0, 30);
    var days7 = 0, d0 = new Date(day + 'T00:00:00');
    for (var i = 0; i < 7; i++) {
      var dd = new Date(d0.getTime() - i * 86400000), key = dd.getFullYear() + '-' + ('0' + (dd.getMonth() + 1)).slice(-2) + '-' + ('0' + dd.getDate()).slice(-2);
      if ((st.days || {})[key]) days7++;
    }
    L.push('ОТЧЁТ ТРЕНАЖЁРА · ' + day);
    L.push('Серия: ' + streak(st.days || {}, day) + ' дн. подряд; за последние 7 дней занимался в ' + days7 + ' из 7.');
    L.push('Слова по ступеням: ' + LADDER.map(function (n, i) { return n + ' ' + counts[i]; }).join(' | ') + '.');
    L.push('К повтору сегодня: ' + due + '.');
    var eng=engagementSummary(st.engagement||normalizeEngagement(null),day);
    L.push('Активное время (с момента включения счётчика): сегодня '+timeLabel(eng.todayMs)+', за 7 дней '+timeLabel(eng.weekMs)+', всего '+timeLabel(eng.totalMs)+'. Посещений: сегодня '+eng.todayVisits+', всего '+eng.totalVisits+'.');
    var personal=cards.filter(function(c){return c.personal||(st.focus||{})[c.id];});
    if(personal.length)L.push('Мои слова (последние до 40): '+personal.slice(-40).map(function(c){return c.en+' — '+c.ru+(focused(st,c.id)?' [приоритет]':'');}).join('; ')+'.');
    var mem=words.filter(function(c){return st.cards[c.id]&&st.cards[c.id].memory;});if(mem.length)L.push('Словарная память: '+mem.length+' единиц с наблюдениями; требуют самостоятельного воспроизведения: '+(mem.filter(function(c){var m=st.cards[c.id].memory;return !m.recall||!m.recall.ok||st.cards[c.id].stage===0;}).slice(0,30).map(function(c){return c.en;}).join('; ')||'—')+'.');
    var pending=Object.values(st.pending||{});if(pending.length)L.push('Нужно разобрать и перевести: '+pending.slice(-40).map(function(x){return x.query;}).join('; ')+'.');
    var wl = weakList(st.weak || {});
    var rules = wl.filter(function (x) { return x.e.k === 'r'; }).slice(0, 5);
    var wds = wl.filter(function (x) { return x.e.k === 'w'; }).slice(0, 8);
    L.push('');
    ['generatedBuild','generatedType'].forEach(function(k){var recs=Object.values(st[k] || {}), ok=0,bad=0;recs.forEach(function(r){ok+=r.ok;bad+=r.bad;});L.push((k==='generatedBuild'?'Сборка новых предложений':'Самостоятельный ввод')+': '+ok+' верно / '+bad+' ошибок.');});
    var coachRows=Object.keys(st.coachStats||{}).map(function(k){var v=st.coachStats[k];return (COACH_TOPICS[k]?COACH_TOPICS[k].title:k)+': '+v.ok+'/'+v.tries;});
    if(coachRows.length)L.push('Мини-закрепления: '+coachRows.join('; ')+'.');
    L.push('Отложенных правил: '+Object.keys(st.reinforce||{}).length+'.');
    L.push('Слабые правила (по главам учебника):');
    if (!rules.length) L.push('  — пока нет данных.');
    rules.forEach(function (x) {
      var ex = (x.e.ex || []).slice(-2).map(function (e) { return (e.got || '—') + ' → ' + (e.want || '—'); }).join('; ');
      L.push('  — гл. ' + x.e.ch + ' ' + ((o.chapters || {})[x.e.ch] || '') + ': ошибок ' + x.e.bad + (ex ? ' (' + ex + ')' : ''));
    });
    L.push('Слабые слова:');
    if (!wds.length) L.push('  — пока нет данных.');
    wds.forEach(function (x) {
      var last = (x.e.ex || []).slice(-1)[0];
      L.push('  — ' + x.e.w + ': ошибок ' + x.e.bad + (last && last.got ? ' (' + (last.t === 'spell' ? 'написание' : 'не то слово') + ': ' + last.got + ' → ' + last.want + ')' : ''));
    });
    L.push('');
    L.push('Активные слова (ступень «Вспомню» и выше, последние ' + active.length + '): ' + (active.map(function (c) { return c.en; }).join('; ') || '—'));
    var packs = o.packMeta || {};
    var pk = Object.keys(packs).map(function (id) {
      var all = cards.filter(function (c) { return c.pack === id; });
      var on = !o.packs || o.packs[id] !== false;
      var seen = all.filter(function (c) { return st.cards[c.id]; }).length;
      return packs[id].title + (on ? '' : ' (выключен)') + ': ' + seen + '/' + all.length;
    });
    if (pk.length) L.push('Пакеты: ' + pk.join('; ') + '.');
    L.push('');
    var focus=lessonFocus(o.drills||[],st), entry=(st.journal||{})[day]||{};
    L.push('План грамматики: глава '+focus+' '+((o.chapters||{})[focus]||'')+'.');
    L.push('Сегодня выполнено разных заданий: '+Object.keys(DAILY_GOALS).map(function(k){return k+' '+countActivity(st,day,k);}).join('; ')+'.');
    L.push('Диалоги (письменные): '+skillSummary(st.dialogue).solved+' разных реплик решено. Живой разговор сегодня: '+(entry.live?'отмечен, '+(entry.minutes||0)+' мин':'не отмечен')+'.');
    var latest=Object.keys(st.journal||{}).sort().reverse().slice(0,3);latest.forEach(function(d){var j=st.journal[d];if(j.note)L.push('Заметка '+d+': '+j.note);});
    L.push('Прошу: будь моим преподавателем и разговорным бади. Сначала короткое повторение, 3–5 новых слов в контексте, одно правило, затем живой диалог. Исправляй важные ошибки по ходу, остальные после. В конце дай краткую запись урока для журнала и материал для повторения. Не считай проценты тестов доказательством свободной речи.');
    return L.join('\n');
  }


  function uniqueExplanations(why,issues){
    var list=[],seen=new Set();
    function add(v){if(!v)return;var key=norm(v);if(key&&!seen.has(key)){seen.add(key);list.push(v);}}
    add(why);(issues||[]).forEach(function(i){add(i.note||(i.got&&i.want?i.got+' → '+i.want:''));});
    return list;
  }
  function generatedSpeechTip(task){
    if(!task||task.form!=='negative')return null;
    var text=task.answer,rule='';
    if(!task.tense||task.tense==='simple'){
      text=text.replace(/\bdo not\b/g,"don't").replace(/\bdoes not\b/g,"doesn't");
      rule="В разговорном Present Simple обычно сокращают do not до don't и does not до doesn't. После них — основная форма смыслового глагола. Полная форма тоже правильная.";
    }else if(task.tense==='past'){text=text.replace(/\bdid not\b/g,"didn't");rule="В обычном разговоре did not часто сокращают до didn't. Далее основная форма глагола.";}
    else if(task.tense==='future'){text=text.replace(/\bwill not\b/g,"won't");rule="В обычном разговоре will not часто сокращают до won't.";}
    else if(task.tense==='continuous'){text=text.replace(/^I am not\b/,"I'm not").replace(/\bis not\b/g,"isn't").replace(/\bare not\b/g,"aren't");rule="В обычном разговоре отрицательные формы be часто сокращают.";}
    return text!==task.answer?{en:text,why:rule}:null;
  }
  function trainingTotals(stats){
    var close=Math.min(stats.ok||0,stats.close||0);
    return {correct:(stats.ok||0)-close,close:close,wrong:stats.bad||0,total:(stats.ok||0)+(stats.bad||0)};
  }

  function vocabularyUnit(c,st){
    if(!c||!c.en||!c.ru)return '';
    if(c.type==='word')return 'word';
    if(c.type!=='phrase')return '';
    if(['chunk','pattern','phrase'].includes(c.unit))return c.unit;
    return norm(c.en).split(' ').length<=8&&(c.personal||(st&&st.focus&&st.focus[c.id]&&st.focus[c.id].selected))?'phrase':'';
  }
  function vocabularyMatches(text,all){
    var k=vocabKey(text),exact=all.filter(function(c){return (c.type==='word'||c.type==='phrase')&&c.en&&c.ru&&[c.en].concat(c.alts||[]).some(function(v){return vocabKey(v)===k;});});
    return exact.length||k.includes(' ')?exact:all.filter(function(c){return c.type==='word'&&c.en&&c.ru&&lexForms(c).some(function(x){return vocabKey(x)===k;});});
  }
  function vocabularyTokens(text){return String(text||'').match(/[A-Za-z]+(?:['’][A-Za-z]+)*(?:-[A-Za-z]+)*/g)||[];}
  function vocabularyRecallMode(rec,day,tts){
    if(!rec)return 'learn';var m=rec.memory||{};
    if(!m.recall||!m.recall.ok||rec.stage===0||m.lastMode==='recognize'||m.lastMode==='listen')return 'type';
    if(tts&&rec.stage>=2&&(!m.listen||!m.listen.ok||hash(day+String(rec.reps))%3===0))return 'listen';
    if(!m.recognize||!m.recognize.ok||hash(day+String(rec.reps))%3===1)return 'flash';
    return 'type';
  }
  function vocabularyMemory(rec,mode,outcome,day,focus){
    var old=rec||null,r=Object.assign({stage:0,due:day,lapses:0,reps:0,first:day},rec||{});
    var m=Object.assign({},r.memory||{}),skill=mode==='type'?'recall':mode==='flash'?'recognize':mode;
    var p=Object.assign({ok:0,bad:0,assisted:0},m[skill]||{});
    p[outcome==='ok'?'ok':outcome==='assisted'?'assisted':'bad']++;p.last=day;m[skill]=p;m.lastMode=skill;
    if(mode==='learn'){r.due=day;r.last=day;}
    else if(outcome!=='ok'){r=applyRating(r,'again',day);}
    else if(skill==='recall'&&(!old||old.due<=day)){
      r=applyRating(r,'good',day);
      if(focus&&focus.remaining>0)r.due=addDays(day,Math.min(daysBetween(day,r.due),focus.remaining>=2?1:3));
    }else{r.reps++;r.last=day;if(old&&old.due<=day)r.due=addDays(day,1);}
    r.memory=m;return r;
  }
  function smartVocabulary(v,st,day){
    var chosen=[],ids=new Set();
    function add(list,n){var used=0;list.forEach(function(c){if(used<n&&chosen.length<10&&!ids.has(c.id)){ids.add(c.id);chosen.push(c);used++;}});}
    add(v.fresh.filter(function(c){return focused(st,c.id);}),Math.min(v.room,1));
    add(v.due,10-chosen.length);
    var newUsed=chosen.filter(function(c){return !st.cards[c.id];}).length;
    var allowance=Math.max(0,Math.min(v.room,v.due.length>=8?1:3)-newUsed);
    if(allowance>=2&&!chosen.some(function(c){return !st.cards[c.id]&&vocabularyUnit(c,st)!=='word';})){
      var before=chosen.length;add(v.fresh.filter(function(c){return vocabularyUnit(c,st)!=='word';}),1);allowance-=chosen.length-before;
    }
    add(v.fresh,allowance);
    if(!chosen.length)add(v.seen.filter(function(c){return st.cards[c.id].last!==day;}),3);
    return chosen;
  }

  function vocabularyFamilies(all,st){
    var groups=new Map();all.forEach(function(c){if(!c.family||!vocabularyUnit(c,st))return;var group=groups.get(c.family)||{name:c.family,ids:new Set(),seen:new Set()};var k=vocabKey(c.en);group.ids.add(k);if(st.cards[c.id])group.seen.add(k);groups.set(c.family,group);});
    return Array.from(groups.values()).map(function(g){return {name:g.name,total:g.ids.size,seen:g.seen.size};}).sort(function(a,b){return a.name.localeCompare(b.name);});
  }

  // Explicit vocabulary filters; daily allowance is shared with the lesson.
  function vocabularySelection(all, st, day, limit, packs, scope) {
    var byKey=new Map();all.filter(function(c){return vocabularyUnit(c,st)&&(packOn(c,packs)||c.personal||focused(st,c.id)||st.cards[c.id]);}).forEach(function(c){var k=vocabKey(c.en),old=byKey.get(k);function rank(x){return (focused(st,x.id)?100000:0)+(st.cards[x.id]?1000+(Number(st.cards[x.id].reps)||0):0);}if(!old||rank(c)>rank(old))byKey.set(k,c);});var vocab=Array.from(byKey.values());
    var weakKeys=new Set(weakList(st.weak).filter(function(x){return x.e.k==='w';}).map(function(x){return vocabKey(x.e.w);}));
    var active=vocab.filter(function(c){
      if(scope&&scope.indexOf('family:')===0)return c.family===scope.slice(7);
      if(scope==='known')return !!st.cards[c.id];
      if(scope==='mine')return !!(c.personal||st.focus[c.id]);
      if(scope==='units')return vocabularyUnit(c,st)!=='word';
      if(scope==='weak')return focused(st,c.id)||weakKeys.has(vocabKey(c.en))||!!(st.cards[c.id]&&st.cards[c.id].stage===0);
      if(scope==='hotel')return c.lesson==='2026-12-05'&&c.pack==='travel1';
      if(scope&&scope.indexOf('pack:')===0)return c.pack===scope.slice(5);
      return true;
    });
    var seen=active.filter(function(c){return !!st.cards[c.id];});
    var due=seen.filter(function(c){return st.cards[c.id].due<=day;}).sort(function(a,b){return Number(focused(st,b.id))-Number(focused(st,a.id))||st.cards[a.id].due.localeCompare(st.cards[b.id].due)||st.cards[a.id].stage-st.cards[b.id].stage;});
    var fresh=interleaveFresh(active.filter(function(c){return !st.cards[c.id]&&(packOn(c,packs)||c.personal||focused(st,c.id));}),st);
    var used=all.filter(function(c){return st.cards[c.id]&&st.cards[c.id].first===day;}).length;
    return {active:active,seen:seen,due:due,fresh:fresh,room:Math.max(0,limit-used),quiz:scope==='weak'?active:seen};
  }

  var pure = {
    buildBackup:buildBackup,parseBackup:parseBackup,cleanBackupSettings:cleanBackupSettings,
    vocabularyFamilies:vocabularyFamilies,vocabularySelection:vocabularySelection,vocabularyUnit:vocabularyUnit,vocabularyMatches:vocabularyMatches,vocabularyTokens:vocabularyTokens,vocabularyMemory:vocabularyMemory,vocabularyRecallMode:vocabularyRecallMode,smartVocabulary:smartVocabulary,
    uniqueExplanations:uniqueExplanations,generatedSpeechTip:generatedSpeechTip,trainingTotals:trainingTotals,
    shuffle: shuffle, pickWeighted: pickWeighted, makeChoices: makeChoices, makeTiles: makeTiles,silentTiles:silentTiles,silentAnswer:silentAnswer,
    sentenceTasks: sentenceTasks, extendedSentenceTasks:extendedSentenceTasks, selectSentenceTasks: selectSentenceTasks,
    markActivity:markActivity,countActivity:countActivity,skillSummary:skillSummary,grammarRoute:grammarRoute,lessonFocus:lessonFocus,recommendedSentenceMode:recommendedSentenceMode,dialogueItems:dialogueItems,dailyRoute:dailyRoute,nextLessonStep:nextLessonStep,DIALOGUES:DIALOGUES,COACH_TOPICS:COACH_TOPICS,coachTopic:coachTopic,coachExercise:coachExercise,scheduleCoach:scheduleCoach,dueCoach:dueCoach,markCoach:markCoach,lookupWord:lookupWord,ratingDays:ratingDays,intervalLabel:intervalLabel,resultProgress:resultProgress,COACH_COMPARE:COACH_COMPARE,
    checkBuild: checkBuild, chapterStats: chapterStats,
    packOn: packOn, ladder: ladder, ladderCounts: ladderCounts, LADDER: LADDER, buildReport: buildReport,
    diagnose: diagnose, setKnown: setKnown, canon: canon, noteIssuesTo: noteIssuesTo, noteOkTo: noteOkTo, weakList: weakList, issueKey: issueKey, expand: expand, stem: stem,
    normalizeEngagement:normalizeEngagement,visitTouch:visitTouch,recordStudyTime:recordStudyTime,engagementSummary:engagementSummary,timeLabel:timeLabel,studyMilestones:studyMilestones,
    INTERVALS: INTERVALS, addDays: addDays, daysBetween: daysBetween, applyRating: applyRating,
    norm: norm, lev: lev, checkText: checkText, wordDiff: wordDiff, streak: streak,
    buildQueue: buildQueue, modeFor: modeFor, normalizeState: normalizeState, fmtDate: fmtDate,vocabKey:vocabKey,vocabSearch:vocabSearch,focusWord:focusWord,focused:focused,focusRating:focusRating,makePersonalCard:makePersonalCard,combinedCards:combinedCards,lexiconCards:lexiconCards,lexReference:lexReference,lexStudyCards:lexStudyCards,lexForms:lexForms
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof document === 'undefined') return;

  /* ---------- состояние приложения ---------- */
  var root = document.getElementById('app');
  var cards = [], baseCards=[], referenceCards=[], lexData=null, lexCards=[];
  var meta = {};
  var state = normalizeState(loadJSON(LS.progress, null));
  var settings = Object.assign({ newPerDay: 10, rate: 0.9, packs: {}, quiet:false }, loadJSON(LS.settings, {}));
  if (!settings.packs || typeof settings.packs !== 'object') settings.packs = {};
  function isOn(c) { return c.personal||focused(state,c.id)||packOn(c, settings.packs); }
  var view = 'home';
  var session = null;
  var libQuery = '', personalQuery='', personalDraft=null, personalNotice='', pendingKey=null;
  var drillData = { chapters: {}, drills: [] };
  var ts = null; // сессия тренажёра
  var vocabularyScope='all';


  // Track only foreground, recently-interacted-with study screens. Render never resets the idle clock.
  var engagementTracker=null;
  function studyScreen(){
    return (view==='session'&&session&&session.queue.length>0)||(view==='tsession'&&ts&&ts.items.length>0)||view==='coach'||view==='library'||view==='personal'||view==='words';
  }
  function visibleNow(){return document.visibilityState!=='hidden';}
  function flushEngagement(now,allowVisit){
    var t=engagementTracker;if(!t)return;
    var changed=recordStudyTime(state.engagement,t.lastTick,now,t.interaction,t.visible&&t.study)>0;
    if(allowVisit&&t.visible&&now-t.interaction<=STUDY_IDLE_MS){
      visitTouch(state.engagement,now);changed=true;
    }
    t.lastTick=now;
    if(changed)saveJSON(LS.progress,state);
  }
  function trackInteraction(){
    var t=engagementTracker;if(!t||!visibleNow())return;
    var now=Date.now();flushEngagement(now,false);
    t.visible=true;t.interaction=now;t.study=!!studyScreen();
    visitTouch(state.engagement,now);saveJSON(LS.progress,state);
  }
  function trackVisibility(visible){
    var t=engagementTracker;if(!t)return;
    var now=Date.now();flushEngagement(now,false);t.visible=visible;
    if(visible){t.interaction=now;visitTouch(state.engagement,now);saveJSON(LS.progress,state);}
    t.study=!!studyScreen();
  }
  function updateTrackedView(){
    if(!engagementTracker)return;
    flushEngagement(Date.now(),false);engagementTracker.study=!!studyScreen();engagementTracker.visible=visibleNow();
  }
  function resetTracking(){
    if(!engagementTracker)return;
    var now=Date.now();engagementTracker.lastTick=now;engagementTracker.interaction=now;
    engagementTracker.study=!!studyScreen();engagementTracker.visible=visibleNow();
    if(engagementTracker.visible){visitTouch(state.engagement,now);saveJSON(LS.progress,state);}
  }
  function initTracking(){
    if(!document.addEventListener||typeof window.setInterval!=='function'||engagementTracker)return;
    var now=Date.now();
    engagementTracker={lastTick:now,interaction:now,visible:visibleNow(),study:!!studyScreen()};
    if(engagementTracker.visible){visitTouch(state.engagement,now);saveJSON(LS.progress,state);}
    ['pointerdown','keydown','input','touchstart'].forEach(function(type){document.addEventListener(type,trackInteraction,{capture:true,passive:true});});
    document.addEventListener('visibilitychange',function(){trackVisibility(visibleNow());});
    window.addEventListener('pagehide',function(){trackVisibility(false);});
    window.addEventListener('pageshow',function(){if(visibleNow())trackVisibility(true);});
    window.setInterval(function(){var t=engagementTracker;if(!t)return;if(t.visible!==visibleNow()){trackVisibility(visibleNow());return;}flushEngagement(Date.now(),true);},STUDY_TICK_MS);
  }

  function loadJSON(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key));
      return v === null || v === undefined ? fallback : v;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); }
    catch (e) { toast('Не удалось сохранить прогресс в браузере'); }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function escBr(s) { return esc(s).replace(/\n/g, '<br>'); }

  var toastTimer;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------- озвучка и распознавание речи ---------- */
  var ttsOk = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  var voice = null;
  function pickVoice() {
    if (!ttsOk) return;
    var vs = speechSynthesis.getVoices();
    voice = vs.filter(function (v) { return /^en[-_]US/i.test(v.lang); })[0] ||
            vs.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }
  if (ttsOk) {
    pickVoice();
    if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', pickVoice);
  }
  function speak(text, rate) {
    if (!ttsOk || !text) return;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      if (voice) u.voice = voice;
      u.rate = rate || settings.rate;
      speechSynthesis.speak(u);
    } catch (e) { /* озвучка необязательна */ }
  }
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  function sayText(card) {
    if (card.type === 'cloze') return card.text.replace('___', card.answer);
    if (card.type === 'rule') return '';
    return card.en;
  }

  /* ---------- загрузка карточек ---------- */

  function refreshStudyCards(){
    referenceCards=lexReference(baseCards,state,lexCards);
    cards=lexStudyCards(referenceCards,state,12);
  }
  function loadLexicon(){
    return fetch('lexicon.json',{cache:'no-cache'}).then(function(r){if(!r.ok)throw Error('lexicon');return r.json();}).then(function(d){
      if(!d||d.schema!==1||!Array.isArray(d.entries)||!Array.isArray(d.phrases))throw Error('lexicon format');
      saveJSON('et_lexicon_v1',d);return d;
    }).catch(function(){return loadJSON('et_lexicon_v1',null);});
  }
  function setLexicon(d){lexData=d;lexCards=lexiconCards(d);refreshStudyCards();}

  function loadCards() {
    return fetch('cards.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.cards)) throw new Error('bad cards.json');
        saveJSON(LS.cards, data);
        return data;
      })
      .catch(function (err) {
        var cached = loadJSON(LS.cards, null);
        if (cached && Array.isArray(cached.cards)) return cached;
        throw err;
      });
  }

  function loadDrills() {
    return fetch('drills.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.drills)) throw new Error('bad drills.json');
        saveJSON(LS.drills, data);
        return data;
      })
      .catch(function () {
        var cached = loadJSON(LS.drills, null);
        return cached && Array.isArray(cached.drills) ? cached : { chapters: {}, drills: [] };
      });
  }

  /* ---------- шаблоны ---------- */
  function speakBtn(text, slow) {
    if (!ttsOk || !text) return '';
    return '<button class="icon-btn" data-act="' + (slow ? 'slow' : 'speak') + '" data-text="' + esc(text) +
      '" aria-label="' + (slow ? 'Медленно' : 'Озвучить') + '">' + (slow ? '🐢' : '🔊') + '</button>';
  }
  function micBtn(target) {
    var h='<div class="rehearsal"><div class="coach-kicker">ЗАКРЕПИ ФРАЗУ</div>';
    if(SR&&!settings.quiet)h+='<button class="btn small ghost" data-act="say" data-text="'+esc(target)+'">🎤 Повтори вслух</button><div id="say-result" class="small muted"></div>';
    h+='<p class="small muted">'+(settings.quiet?'Тихий режим: без микрофона и автоматической озвучки.':'Неудобно говорить? Выбери другой способ.')+'</p><div class="row"><button class="btn small ghost" data-act="silent-build">Собрать из слов</button><button class="btn small ghost" data-act="silent-type">Написать самому</button></div></div>';
    return h;
  }
  function stageDots(stage) {
    var s = '';
    for (var i = 1; i < INTERVALS.length; i++) s += i <= stage ? '●' : '○';
    return s;
  }
  function dueLabel(rec, day) {
    if (!rec) return 'новая';
    var d = daysBetween(day, rec.due);
    if (d <= 0) return 'сегодня';
    if (d === 1) return 'завтра';
    return 'через ' + d + ' дн.';
  }

  function answerBlock(card, interactive) {
    var h = '';
    if (card.type === 'rule') {
      h += '<div class="ru">' + escBr(card.back) + '</div>';
    } else if (card.type === 'cloze') {
      var full = card.text.replace('___', card.answer);
      h += '<div class="line"><div class="big">' + esc(full) + '</div>' + speakBtn(full) + '</div>';
      if (card.ru) h += '<div class="ru muted">' + esc(card.ru) + '</div>';
    } else {
      h += '<div class="line"><div class="big">' + (interactive?tappableWords(card.en):esc(card.en)) + '</div><div>' + speakBtn(card.en) + '</div></div>';
      h += '<div class="ru">' + esc(card.ru) + '</div>';
      if (card.ex) {
        h += '<div class="ex"><div class="line"><div>' + (interactive?tappableWords(card.ex):esc(card.ex)) + '</div>' + speakBtn(card.ex) + '</div>' +
          (card.exRu ? '<div class="muted small">' + esc(card.exRu) + '</div>' : '') + '</div>';
      }
    }
    if(card.family) h+='<div class="small muted">Семейство: '+esc(card.family)+'</div>';
    if(card.forms&&Object.keys(card.forms).length) h+='<div class="small muted">Формы: '+esc(Object.values(card.forms).filter(Boolean).join(' · '))+'</div>';
    if (card.note) h += '<div class="note">' + escBr(card.note) + '</div>';
    return h;
  }

  function ladderHTML() {
    var c = ladderCounts(cards, state, settings.packs);
    var total = c.reduce(function (a, b) { return a + b; }, 0);
    if (!total) return '';
    var bar = '', cols = ['#33445f', '#3b6d8c', '#2f8fb5', '#2fb39a', '#7cc66d', '#e0b84c'];
    c.forEach(function (n, i) { if (n) bar += '<i style="width:' + (n / total * 100) + '%;background:' + cols[i] + '"></i>'; });
    var h = '<div class="ladder"><div class="ladder-bar">' + bar + '</div><div class="ladder-legend">';
    c.forEach(function (n, i) { h += '<span><b style="color:' + cols[i] + '">●</b> ' + LADDER[i] + ' ' + n + '</span>'; });
    return h + '</div></div>';
  }



  var UI_ICONS = {
    home:'<path d="m3 10 9-7 9 7v10H5V10"/><path d="M9 20v-6h6v6"/>',
    practice:'<path d="M6 8v8m-3-6v4m15-6v8m3-6v4M6 12h12"/><path d="M6 7h3v10H6zm9 0h3v10h-3z"/>',
    book:'<path d="M12 6c-3-2-6-3-10-2v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7 0-10 2zm0 0v15"/>',
    chart:'<path d="M3 3v18h18M8 16v-5m5 5V7m5 9v-3"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/><circle cx="12" cy="12" r="8"/>',
    flame:'<path d="M12 22c-5 0-8-4-7-8 1-3 3-4 3-7 2 1 3 3 3 4 2-3 3-6 2-9 5 4 7 8 7 12 0 5-3 8-8 8Z"/><path d="M12 22c-3-2-3-5 0-8 0 2 4 4 2 7"/>',
    arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
    repeat:'<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
    spark:'<path d="m12 2 2.6 6.4L21 11l-6.4 2.6L12 20l-2.6-6.4L3 11l6.4-2.6L12 2ZM20 15v6m-3-3h6"/>',
    puzzle:'<path d="M3 3h7v4a2 2 0 1 0 4 0V3h7v7h-4a2 2 0 1 0 0 4h4v7h-7v-4a2 2 0 1 0-4 0v4H3v-7h4a2 2 0 1 0 0-4H3Z"/>',
    chat:'<path d="M21 4H3v13h5l-2 4 6-4h9V4Z"/><path d="M7 9h10m-10 4h6"/>',
    phone:'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 5h4m-3 14h2"/>',
    target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    journal:'<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M2 7h5M2 12h5M2 17h5m3-9h6m-6 4h6m-6 4h4"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    keyboard:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/>'
  };
  function uiIcon(name) {
    return '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+(UI_ICONS[name]||'')+'</svg>';
  }
  function bottomNavHTML() {
    var group=({home:'home',plan:'home',personal:'library',train:'train',words:'train',grammar:'train',dialogues:'train',phone:'train',sentences:'train',library:'library',skills:'skills',journal:'skills',report:'skills',settings:'home'})[view];
    if(!group)return '';
    return '<nav class="bottom-nav" aria-label="Основная навигация"><div class="nav-inner">'+[
      ['home','home','Урок'],['train','practice','Практика'],['library','book','Словарь'],['skills','chart','Прогресс']
    ].map(function(item){return '<button type="button" data-act="'+item[0]+'" class="nav-tab'+(group===item[0]?' active':'')+'"'+(group===item[0]?' aria-current="page"':'')+'>'+uiIcon(item[1])+'<span>'+item[2]+'</span></button>';}).join('')+'</div></nav>';
  }
  function lessonAvailability() {
    var pool=wordPool();
    return {grammar:!!(drillData.drills||[]).length,sentences:sentenceTasks(pool,state,settings.packs).length>0,listen:ttsOk&&pool.length>0,dialogue:DIALOGUES.some(function(d){return dialogueItems(cards,state,settings.packs,d.id).length>0;})};
  }
  function recommendation() { return nextLessonStep(routeRows(),lessonAvailability()); }
  function continueLesson() {
    if(openDueCoach())return;
    var r=recommendation();
    if(!r){view='plan';session=null;ts=null;render();return;}
    if(r.action==='daily-review')startSession('review');
    else if(r.action==='daily-fresh')startSession('fresh');
    else if(r.kind==='dialogue'){
      var done=activityDay(state,today()).dialogue||{};
      var topics=DIALOGUES.map(function(d){return {id:d.id,n:dialogueItems(cards,state,settings.packs,d.id).filter(function(it){return !done[it.id];}).length};}).filter(function(t){return t.n>0;}).sort(function(a,b){return b.n-a.n;});
      if(topics.length)startTraining('dialogue',topics[0].id,r.target-r.done);
      else {view='dialogues';render();}
    } else if(r.train)startTraining(r.train,r.ch,r.target-r.done);
    else {view='plan';render();}
  }
  function shortcut(icon,title,sub,action,kind,disabled) {
    return '<button type="button" class="shortcut shortcut-'+icon+'" data-act="'+action+'"'+(kind?' data-kind="'+kind+'"':'')+(disabled?' disabled':'')+'><span class="shortcut-icon">'+uiIcon(icon)+'</span><span class="shortcut-title">'+esc(title)+'</span><span class="shortcut-sub">'+esc(sub)+'</span></button>';
  }
  function phonePanelHTML() {
    var phone=wordPool().filter(function(c){return c.pack==='samsung1';});
    return '<div class="panel"><h2>Samsung / Android</h2><p class="muted small">Английский интерфейс телефона · '+phone.length+' доступных карточек. Изучение учитывает дневной лимит новых слов.</p><div class="stack"><button class="btn primary" data-act="pack-learn" data-packid="samsung1"'+(settings.packs.samsung1===false?' disabled':'')+'>Изучить и повторить · до 5</button><button class="btn" data-act="tstart" data-kind="packReview" data-ch="samsung1"'+(!phone.length?' disabled':'')+'>Узнай перевод · 10</button><button class="btn" data-act="tstart" data-kind="packType" data-ch="samsung1"'+(!phone.length?' disabled':'')+'>Напиши по-английски · 10</button><button class="btn" data-act="tstart" data-kind="packSentence" data-ch="samsung1"'+(!phone.length?' disabled':'')+'>Собери фразы · 10</button></div></div>';
  }
  function sentencesPageHTML() {
    return headerPage('Предложения')+'<div class="panel"><h2>Строю предложение</h2><p class="muted small">Новые комбинации из словаря: утверждения, отрицания, вопросы в Present Simple.</p><div class="stack"><button class="btn primary" data-act="tstart" data-kind="generatedBuild">'+uiIcon('puzzle')+' Собрать из слов</button><button class="btn" data-act="tstart" data-kind="generatedType">'+uiIcon('keyboard')+' Написать самостоятельно</button><button class="btn" data-act="tstart" data-kind="sentence">Собрать готовые фразы</button></div></div>';
  }

  function vocabularyData(scope){
    var selected=scope||vocabularyScope;
    return vocabularySelection(selected.indexOf('family:')===0?referenceCards:cards,state,today(),settings.newPerDay+(state.extra[today()]||0),settings.packs,selected);
  }
  function wordsPageHTML(){
    var v=vocabularyData(),all=vocabularyData('all'),weak=vocabularyData('weak'),mine=vocabularyData('mine'),scopes=[['all','Все'],['mine','Мои слова'],['weak','Проблемные'],['units','Конструкции'],['known','Знакомые'],['hotel','Отель']];
    Object.keys(meta.packs||{}).forEach(function(k){scopes.push(['pack:'+k,meta.packs[k].title]);});
    var families=vocabularyFamilies(referenceCards,state),familyName=vocabularyScope.indexOf('family:')===0?vocabularyScope.slice(7):'',selectedScope=scopes.find(function(s){return s[0]===vocabularyScope;});
    var smart=smartVocabulary(v,state,today());
    var h=headerPage('Слова')+quietToggleHTML()+'<section class="vocab-hero"><div class="eyebrow">ПЕРСОНАЛЬНЫЙ СЛОВАРЬ</div><h2>Вспоминай, а не угадывай</h2><p class="small muted">Слова и речевые блоки. Программа сама подбирает повторения.</p><div class="vocab-stats"><div><strong>'+all.due.length+'</strong><span>К повторению</span></div><div><strong>'+weak.active.length+'</strong><span>Проблемных</span></div><div><strong>'+mine.active.length+'</strong><span>Мои слова</span></div></div><button class="btn primary" data-act="word-learn" data-mode="smart"'+(!smart.length?' disabled':'')+'>Начать тренировку · '+smart.length+'</button><p class="small muted vocab-foot">'+esc(selectedScope?selectedScope[1]:familyName||'Все')+' · новые и повторения по сроку</p></section>';
    h+='<div class="panel"><h2>Что учим?</h2><div class="vocab-filters" role="group" aria-label="Набор слов">';
    scopes.forEach(function(s){h+='<button class="vocab-chip" data-act="word-scope" data-scope="'+esc(s[0])+'" aria-pressed="'+(vocabularyScope===s[0]?'true':'false')+'">'+esc(s[1])+'</button>';});
    h+='</div><p class="small muted vocab-foot">'+v.active.length+' единиц · '+v.seen.length+' встречались · '+v.fresh.length+' новых</p></div>';
    if(families.length){h+='<details class="panel vocab-more"'+(familyName?' open':'')+'><summary>Семейства слов · '+families.length+'</summary><p class="small muted">Словоформы, производные слова и разговорные сочетания. Выбор семейства не отменяет дневной лимит.</p><div class="vocab-filters" role="group" aria-label="Семейства слов">';families.forEach(function(f){h+='<button class="vocab-chip" data-act="word-scope" data-scope="'+esc('family:'+f.name)+'" aria-pressed="'+(familyName===f.name?'true':'false')+'">'+esc(f.name)+' · '+f.seen+'/'+f.total+'</button>';});h+='</div></details>';}
    var selected=v.active.filter(function(c){return focused(state,c.id);}).slice(0,6);
    if(selected.length){h+='<div class="panel"><h2>В приоритете</h2>';selected.forEach(function(c){h+='<div class="vocab-list-row"><div><b>'+esc(c.en)+'</b><small>'+esc(c.ru)+'</small></div>'+speakBtn(c.en)+'</div>';});h+='</div>';}
    h+='<button class="personal-quick" data-act="personal"><span class="personal-plus">+</span><span><b>Добавить слово или конструкцию</b><small>Или нажми на слово в английском тексте задания</small></span>'+uiIcon('arrow')+'</button>';
    h+='<details class="panel vocab-more"><summary>Другие режимы</summary><div class="stack"><button class="btn split" data-act="word-learn" data-mode="fresh"'+(!v.fresh.length||!v.room?' disabled':'')+'><span>Новые слова</span><span class="chip">'+Math.min(5,v.fresh.length,v.room)+'</span></button><button class="btn split" data-act="word-learn" data-mode="due"'+(!v.due.length?' disabled':'')+'><span>Повторить сегодня</span><span class="chip">'+v.due.length+'</span></button><button class="btn" data-act="word-learn" data-mode="seen"'+(!v.seen.length?' disabled':'')+'>Повторить знакомые сейчас</button>';
    if(!v.room&&v.fresh.length)h+='<button class="btn ghost small" data-act="extra">+ Ещё 10 новых сегодня</button>';
    h+='<p class="small muted">Проверка навыков · '+v.quiz.length+' единиц.</p>';
    WORD_KINDS.filter(function(k){return k.kind!=='sentence'&&(!k.needTts||ttsOk);}).forEach(function(k){var n=k.kind==='assemble'?v.quiz.filter(assembleOk).length:v.quiz.length;h+='<button class="btn" data-act="word-quiz" data-kind="'+k.kind+'"'+(n<(k.kind==='pairs'?3:1)?' disabled':'')+'>'+k.icon+' '+esc(k.title)+'</button>';});
    return h+'</div></details><button class="btn ghost" data-act="library">Открыть общий словарь</button>';
  }
  function startVocabulary(mode){
    var v=vocabularyData(),day=today(),chosen=mode==='smart'?smartVocabulary(v,state,day):mode==='fresh'?v.fresh.slice(0,Math.min(5,v.room)):mode==='due'?v.due.slice(0,10):mode==='seen'?pickWeighted(v.seen,state.train,10):[];
    if(!chosen.length){toast('В выбранном наборе пока нет карточек для этого режима');return;}
    session={queue:chosen.map(function(c){return {card:c,mode:vocabularyRecallMode(state.cards[c.id],day,ttsOk),tries:0,activityKind:state.cards[c.id]?'review':'fresh',vocab:true};}),total:chosen.length,done:0,step:'ask',result:null,stats:{good:0,easy:0,again:0},back:'words'};
    view='session';render();
  }

  function headerPage(title) {return '<div class="topbar"><button class="icon-btn" data-act="home" aria-label="Назад">←</button><h2 style="margin:0">'+esc(title)+'</h2><span></span></div>';}
  function routeRows() {
    return dailyRoute(state,today(),cards,drillData.drills,settings.packs,settings.newPerDay+(state.extra[today()]||0));
  }
  function dailyPlanHTML() {
    var rows=routeRows(), done=rows.filter(function(r){return r.complete;}).length, j=state.journal[today()]||{};
    var h=headerPage('Мой урок')+'<div class="panel"><h2>Сегодня · '+esc(today())+'</h2><p class="muted small">Ориентир: 30 минут вместе с живым разговором. Счётчики показывают выполненные разные задания, а не время и не уровень владения.</p><div class="progress"><i style="width:'+Math.round(done/rows.length*100)+'%"></i></div><p class="small muted">'+done+' из '+rows.length+' блоков · '+(j.live?'разговор отмечен':'живой разговор ещё не отмечен')+'</p>';
    rows.forEach(function(r){
      var details=r.kind==='grammar'?' · '+chName(r.ch):r.kind==='sentences'?' · '+(r.train==='generatedType'?'самостоятельный ввод':'сборка из слов'):r.kind==='listen'&&!ttsOk?' · озвучка недоступна':'';
      var disabled=r.kind==='listen'&&!ttsOk;
      h+='<div class="list-item"><div class="line"><b>'+esc(r.title)+'</b><span class="chip">'+r.done+'/'+r.target+'</span></div><div class="small muted">'+esc(details.replace(/^ · /,''))+'</div>';
      h+='<button class="btn small '+(r.complete?'ghost':'')+'" data-act="'+r.action+'"'+(r.train?' data-kind="'+esc(r.train)+'"':'')+(r.ch?' data-ch="'+r.ch+'"':'')+(disabled||(!r.target&&(r.kind==='review'||r.kind==='fresh'))?' disabled':'')+'>'+ (r.complete?'✓ Повторить':'Начать')+'</button></div>';
    });
    var queue=buildQueue(cards,state,today(),settings.newPerDay+(state.extra[today()]||0),isOn);
    h+='</div>'+(dueCoach(state,today())?'<div class="panel"><h2>Пора закрепить правило</h2><button class="btn primary" data-act="continue">Повторить слабую конструкцию</button></div>':'')+'<div class="panel"><h2>Дополнительная практика</h2><p class="muted small">Все карточки на сегодня: '+(queue.due.length+queue.fresh.length)+'.</p><div class="stack"><button class="btn" data-act="start"'+(!queue.due.length&&!queue.fresh.length?' disabled':'')+'>Все карточки на сегодня</button>'+(queue.newLeft>queue.fresh.length?'<button class="btn ghost small" data-act="extra">+ Ещё 10 новых ('+(queue.newLeft-queue.fresh.length)+' осталось)</button>':'')+'</div></div><div class="panel"><h2>Живой разговор с бади</h2><p class="muted small">Перенеси отчёт в чат с преподавателем. Поговорите 10 минут; после урока отметь его и запиши, что разобрали. Приложение не оценивает живую речь автоматически.</p><div class="stack"><button class="btn" data-act="report">Скопировать отчёт для урока</button><button class="btn" data-act="journal">'+(j.live?'Запись разговора':'Записать урок')+'</button></div></div>';
    h+='<div class="panel"><h2>Закрепление ошибок</h2><p class="muted small">Разобрано сегодня: '+countActivity(state,today(),'errors')+' разных заданий. '+visibleWeak().length+' слабых мест с материалом для повторения.</p><button class="btn" data-act="tstart" data-kind="weak"'+(!visibleWeak().length?' disabled':'')+'>Отработать слабые места</button></div><button class="btn" data-act="skills">Мои навыки и учебный маршрут</button>';
    return h;
  }
  function skillsHTML() {
    var h=headerPage('Мои навыки')+timeStatsHTML(true)+'<div class="panel"><h2>Что получается</h2><p class="muted small">Точность — доля правильных попыток; это не оценка CEFR и не доказательство владения словом в речи.</p>';
    h+='<div class="list-item"><b>Словарь по ступеням</b>'+ladderHTML()+'</div>';
    var groups=[['Грамматика',state.drills],['Сборка готовых фраз',state.sentence],['Новые предложения: сборка',state.generatedBuild],['Новые предложения: самостоятельный ввод',state.generatedType],['Ситуационные диалоги: письменные ответы',state.dialogue]];
    groups.forEach(function(g){var q=skillSummary(g[1]);h+='<div class="list-item"><div class="line"><b>'+esc(g[0])+'</b><span class="chip">'+(q.accuracy===null?'нет данных':q.accuracy+'%')+'</span></div><div class="small muted">'+q.solved+' разных заданий с верным ответом · '+q.attempts+' попыток</div></div>';});
    var liveDays=Object.values(state.journal).filter(function(j){return j&&j.live;}).length;
    h+='<div class="list-item"><b>Живое общение</b><div class="small muted">'+liveDays+' дней с самостоятельно отмеченным разговором. Качество речи оцениваем на уроке, не по кнопке.</div></div></div>';
    h+='<div class="panel"><h2>Маршрут грамматики</h2><p class="muted small">Готовность к следующему шагу: не менее 5 разных решённых задач (или все, если их меньше), точность от 80% и нет накопленных слабых мест по главе. Это ориентир, а не экзамен.</p>';
    grammarRoute(drillData.drills,state).forEach(function(g){h+='<div class="list-item"><div class="line"><b>'+esc(chName(g.ch))+'</b><span class="chip">'+(g.ready?'готов к следующему шагу':g.accuracy===null?'новое':g.accuracy+'%')+'</span></div><div class="small muted">'+g.correct+'/'+g.total+' разных заданий решено</div><button class="btn small ghost" data-act="tstart" data-kind="chapter" data-ch="'+g.ch+'">Практика</button></div>';});
    return h+'</div><div class="home-links"><button class="btn" data-act="journal">Журнал занятий</button><button class="btn" data-act="report">Отчёт для бади</button></div><button class="btn primary" data-act="plan">К плану дня</button>';
  }
  function dialoguesHTML() {
    var h=headerPage('Диалоги')+'<div class="panel"><h2>Практика ситуаций</h2><p class="muted small">Читай или слушай реплику, затем напиши ответ по заданному смыслу. Это сценарии с подготовленными вариантами, не свободный разговор с ИИ. Возможны другие правильные ответы — обсудим их с бади.</p>';
    DIALOGUES.forEach(function(d){var items=dialogueItems(cards,state,settings.packs,d.id);h+='<div class="list-item"><div class="line"><b>'+esc(d.title)+'</b><span class="chip">'+items.length+' реплик</span></div><button class="btn small" data-act="tstart" data-kind="dialogue" data-ch="'+d.id+'"'+(!items.length?' disabled':'')+'>Начать</button></div>';});
    return h+'</div><button class="btn ghost" data-act="plan">К плану дня</button>';
  }
  function journalHTML() {
    var day=today(), j=state.journal[day]||{}, h=headerPage('Журнал занятий')+'<div class="panel"><h2>'+esc(day)+'</h2><form data-form="journal"><label class="pack"><input id="journal-live" type="checkbox"'+(j.live?' checked':'')+'><span>Сегодня был живой разговор с бади</span></label><label class="field" for="journal-min">Минут разговора (самооценка)</label><input id="journal-min" type="number" min="0" max="180" value="'+esc(j.minutes||0)+'"><label class="field" for="journal-note">Что прошли, что было трудно, что повторить</label><textarea id="journal-note" rows="5" maxlength="1500" placeholder="Например: вопросы с do/does; в кафе...">'+esc(j.note||'')+'</textarea><button class="btn primary" type="submit" style="margin-top:10px">Сохранить запись</button></form></div><div class="panel"><h2>Последние занятия</h2>';
    var dates=Object.keys(state.journal).concat(Object.keys(state.activity)).filter(function(d,i,a){return a.indexOf(d)===i;}).sort().reverse().slice(0,14);
    dates.forEach(function(d){var rec=state.journal[d]||{}, a=activityDay(state,d);var n=Object.keys(a).reduce(function(sum,k){return sum+Object.keys(a[k]||{}).length;},0);h+='<div class="list-item"><b>'+esc(d)+'</b><div class="small muted">'+n+' выполненных заданий по блокам'+(rec.live?' · разговор '+(rec.minutes||0)+' мин':'')+'</div>'+(rec.note?'<div>'+escBr(rec.note)+'</div>':'')+'</div>';});
    return h+'</div><button class="btn ghost" data-act="plan">К плану дня</button>';
  }


  function motivationText(a){
    if(a.todayMs>=STUDY_GOAL_MS)return 'Сегодня ты уже выделил 15 минут на английский. Отличная работа!';
    if(a.todayMs>=60000)return 'Даже несколько минут сегодня — шаг к свободному разговору.';
    if(a.totalMs>=60000)return 'Продолжай в своём темпе. Регулярность важнее скорости.';
    return 'Начни с нескольких минут. Главное — возвращаться к английскому.';
  }
  function timeStatsHTML(detail){
    var a=engagementSummary(state.engagement,today()),pct=Math.min(100,Math.round(a.todayMs/STUDY_GOAL_MS*100)),h='<section class="panel study-time"><div class="section-heading"><h2>Мой ритм обучения</h2>'+(detail?'':'<button class="text-link" data-act="skills">Подробнее '+uiIcon('arrow')+'</button>')+'</div>';
    h+='<div class="time-stat-grid"><div><span>Сегодня</span><strong>'+timeLabel(a.todayMs)+'</strong></div><div><span>Всего занятий</span><strong>'+timeLabel(a.totalMs)+'</strong></div><div><span>Посещений сегодня / всего</span><strong>'+a.todayVisits+' / '+a.totalVisits+'</strong></div></div>';
    h+='<div class="time-goal"><div class="line"><span>Ориентир · 15 минут в день</span><b>'+Math.min(15,Math.floor(a.todayMs/60000))+' / 15</b></div><div class="hero-progress" role="progressbar" aria-label="Минуты занятий" aria-valuemin="0" aria-valuemax="15" aria-valuenow="'+Math.min(15,Math.floor(a.todayMs/60000))+'"><i style="width:'+pct+'%"></i></div><p>'+esc(motivationText(a))+'</p></div>';
    var awards=studyMilestones(a),earned=awards.filter(function(x){return x.done;}),next=awards.find(function(x){return !x.done;});
    if(!detail){
      if(earned.length)h+='<div class="study-achievement">'+uiIcon('spark')+'<span><b>'+esc(earned[earned.length-1].title)+'</b><small>'+earned.length+' из '+awards.length+' достижений</small></span></div>';
      return h+'</section>';
    }
    var max=Math.max(STUDY_GOAL_MS,Math.max.apply(null,a.week.map(function(x){return x.ms;})));
    h+='<div class="time-week"><div class="line"><b>Последние 7 дней</b><span class="muted small">'+timeLabel(a.weekMs)+'</span></div><div class="time-bars">';
    a.week.forEach(function(r){var mm=Math.floor(r.ms/60000),label=r.day.slice(8)+'.'+r.day.slice(5,7);h+='<div class="time-bar-col"><span class="small">'+mm+'</span><div class="time-bar-track" role="img" aria-label="'+esc(label+': '+timeLabel(r.ms))+'"><i style="height:'+Math.round(r.ms/max*100)+'%"></i></div><span class="small muted">'+label+'</span></div>';});
    h+='</div><p class="small muted">Дней с занятиями от 1 минуты: '+a.studyDays+'. Серия выполненных учебных дней: '+streak(state.days,today())+'.</p></div>';
    h+='<div class="time-awards"><h3>Мои достижения · '+earned.length+'/'+awards.length+'</h3>';
    awards.forEach(function(x){h+='<div class="study-achievement'+(x.done?' earned':' locked')+'">'+uiIcon(x.done?'check':'spark')+'<span><b>'+esc(x.title)+'</b><small>'+esc(x.hint)+'</small></span><span class="small muted">'+(x.done?'Получено':'Впереди')+'</span></div>';});
    h+='</div><p class="small muted">Время — оценка активных занятий в открытом приложении: упражнения, словарь, личная лексика. Пауза после 90 секунд без действий; свёрнутые вкладки и долгие остановки таймера не учитываются. Новое посещение — после перерыва не менее 30 минут. Статистика начинается с версии 17; прежнее время неизвестно.</p>';
    return h+'</section>';
  }

  function homeHTML() {
    var day=today(), limit=settings.newPerDay+(state.extra[day]||0), queue=buildQueue(cards,state,day,limit,isOn);
    var counts=ladderCounts(cards,state,settings.packs), familiar=counts.slice(2).reduce(function(a,b){return a+b;},0);
    var rows=routeRows(), done=rows.filter(function(r){return r.complete;}).length, next=recommendation();
    var weak=visibleWeak().length, live=(state.journal[day]||{}).live;
    var h='<main class="home-screen"><header class="home-head"><div><div class="eyebrow">ENGLISH TRAINER</div><h1>Let’s learn!</h1><p class="muted small">Твой английский · каждый день</p></div><div class="head-actions"><span class="streak-pill" aria-label="Дней подряд: '+streak(state.days,day)+'">'+uiIcon('flame')+streak(state.days,day)+'</span><button class="head-settings" data-act="settings" aria-label="Настройки">'+uiIcon('gear')+'</button></div></header>';
    h+=quietToggleHTML();
    var headline=next?'Шаг за шагом к разговорному английскому':done===rows.length?'План практики выполнен!':'Продолжим в удобном темпе';
    h+='<section class="lesson-hero"><div class="hero-top"><span class="eyebrow">УРОК НА СЕГОДНЯ</span><span class="hero-pill">'+done+'/'+rows.length+' блоков</span></div><h2>'+headline+'</h2><div class="hero-progress" role="progressbar" aria-label="Блоки урока" aria-valuemin="0" aria-valuemax="'+rows.length+'" aria-valuenow="'+done+'"><i style="width:'+Math.round(done/rows.length*100)+'%"></i></div><div class="hero-next">'+(next?'Следующий шаг: '+esc(next.title):!live?'Живой разговор и журнал доступны в плане.':'Можно разобрать ошибки или повторить материал.')+'</div><button class="btn primary hero-cta" data-act="continue">'+(next?'Продолжить обучение':'Открыть план дня')+uiIcon('arrow')+'</button>'+(next?'<button class="hero-link" data-act="plan">Весь план дня</button>':'')+'</section>';
    h+='<div class="section-heading"><h2>Что учим?</h2></div><div class="shortcut-grid">'+
      shortcut('book','Слова',vocabularyData('all').due.length+' к повторению · учить новые','words')+
      shortcut('puzzle','Предложения','Собирай и пиши','sentences')+
      shortcut('practice','Грамматика','Правила и упражнения','grammar')+
      shortcut('chat','Диалоги','Реальные ситуации','dialogues')+'</div>';
    h+='<button class="personal-quick" data-act="personal"><span class="personal-plus">+</span><span><b>Мне не хватило слова</b><small>Добавить или вернуть в повторение</small></span>'+uiIcon('arrow')+'</button>';
    h+='<div class="section-heading"><h2>Твой прогресс</h2><button data-act="skills" class="text-link">Подробнее '+uiIcon('arrow')+'</button></div><div class="mini-stats">'+[
      ['book',familiar,'Знакомых слов и фраз'],['repeat',queue.due.length,'К повторению'],['spark',queue.fresh.length,'Новых сегодня']
    ].map(function(x){return '<div class="mini-stat">'+uiIcon(x[0])+'<strong>'+x[1]+'</strong><span>'+x[2]+'</span></div>';}).join('')+'</div>';
    h+=timeStatsHTML(false);
    h+='<div class="home-links"><button class="btn ghost small" data-act="phone">Samsung / Android</button><button class="btn ghost small" data-act="tstart" data-kind="weak"'+(!weak?' disabled':'')+'>Мои ошибки · '+weak+'</button></div>';
    h+='<div class="home-links"><button class="btn ghost small" data-act="journal">'+uiIcon('journal')+' Журнал занятий</button><button class="btn ghost small" data-act="report">Отчёт для бади</button></div></main>';
    return h;
  }


  var coachView=null,coachBack='home';
  function prepareCoach(result,item,issues){
    var topic=coachTopic(item,issues);
    if(topic){result.coach=scheduleCoach(state,topic,today(),item.card?item.card.id:item.id);saveState();}
  }
  function activeCoach(){
    if(view==='coach')return coachView;
    if(view==='session'&&session&&session.result)return session.result.coach;
    if(view==='tsession'&&ts&&ts.items[0]&&ts.items[0].result)return ts.items[0].result.coach;
    return null;
  }
  function openDueCoach(){
    var q=dueCoach(state,today());if(!q||view==='coach')return false;
    var ex=coachExercise(q.topic,q.used,(state.coachStats[q.topic]||{}).tries||0);if(!ex)return false;
    coachBack=view;coachView={exercise:ex,selected:null,delayed:true,topic:q.topic};view='coach';render();return true;
  }
  function coachPick(i){
    var c=activeCoach();if(!c||c.selected!==null||!Number.isInteger(i)||i<0||i>=c.exercise.options.length)return;
    c.selected=i;markCoach(state,c.exercise.topic,c.exercise.options[i]===c.exercise.answer,today(),!!c.delayed,c.exercise.id);saveState();render();
  }
  function coachFinish(){if(view!=='coach')return;view=coachBack;coachView=null;render();}
  function coachPracticeHTML(c){
    if(!c)return '';
    var ex=c.exercise,selected=c.selected!==null,ok=selected&&ex.options[c.selected]===ex.answer;
    var h='<section class="coach-practice"><div class="coach-kicker">'+(c.delayed?'ВОЗВРАЩАЕМСЯ К ПРАВИЛУ':'ЗАКРЕПИМ ПРАВИЛО')+'</div><p class="coach-question">'+esc(ex.q)+'</p>'+(ex.ru?'<p class="coach-translation">'+esc(ex.ru)+'</p>':'')+'<div class="coach-options">';
    ex.options.forEach(function(o,i){h+='<button class="btn coach-option'+(selected&&o===ex.answer?' correct':selected&&i===c.selected?' incorrect':'')+'" data-act="coach-pick" data-i="'+i+'"'+(selected?' disabled':'')+'>'+esc(o)+'</button>';});
    h+='</div>';
    if(selected)h+='<div class="coach-response '+(ok?'positive':'')+'">'+(ok?'Верно!':'Правильно: '+esc(ex.answer))+(!c.delayed?' Вернёмся к правилу через несколько заданий.':'')+'</div>';
    return h+'</section>';
  }
  function explanationHTML(issues,why,c){
    var def=c&&COACH_TOPICS[c.exercise.topic],h='';
    if(def){
      h+='<section class="coach-explain"><h3>Почему?</h3><p>'+esc(def.rule)+'</p>';
      if(why&&why!==def.rule)h+='<p class="coach-context">'+escBr(why)+'</p>';
      h+=comparisonHTML(c.exercise.topic)+'</section>';
    }else if(why||(issues&&issues.length)){
      h+='<section class="coach-explain"><h3>Разбор ответа</h3>'+(why?'<p>'+escBr(why)+'</p>':'')+((issues||[]).map(function(i){return '<div class="coach-detail">'+esc(i.note||((i.got||'—')+' → '+(i.want||'—')))+'</div>';}).join(''))+'</section>';
    }return h;
  }
  function feedbackHTML(status,given,answer){
    var good=status==='ok',close=status==='close',variant=good&&given&&norm(given)!==norm(answer);
    return '<div class="coach-feedback '+(good?'positive':close?'near':'learn')+'"><div class="feedback-heading">'+uiIcon(good?'check':close?'spark':'book')+'<strong>'+(good?(variant?'Твой вариант тоже верный!':'Отлично!'):close?'Почти верно':'Разберём вместе')+'</strong></div>'+(given&&(!good||variant)?'<div class="feedback-row"><span>Твой ответ</span><span class="'+(good?'accepted-answer':'given-answer')+'">'+esc(given)+'</span></div>':'')+(!good?'<div class="feedback-row"><span>Правильный вариант</span><b>'+esc(answer)+'</b></div>':'')+'</div>';
  }
  function coachPageHTML(){
    var c=coachView,def=COACH_TOPICS[c.exercise.topic];
    return '<div class="topbar"><div><div class="eyebrow">ПОВТОРЕНИЕ</div><h2>'+esc(def.title)+'</h2></div></div><div class="panel exercise-card">'+coachPracticeHTML(c)+(c.selected!==null?explanationHTML([],null,c):'')+'</div><button class="btn primary" data-act="coach-finish">'+(c.selected===null?'Пропустить пока':'Продолжить')+'</button>';
  }


  function tappableWords(text,highlight){
    var str=String(text||''),re=/[A-Za-z]+(?:['’][A-Za-z]+)*(?:-[A-Za-z]+)*/g,last=0,h='',m,i=0;
    while((m=re.exec(str))){var w=m[0];h+=esc(str.slice(last,m.index))+'<button type="button" class="gloss-word'+(highlight?' highlighted':'')+'" data-act="word-gloss" data-word="'+esc(w)+'" data-context="'+esc(str)+'" data-token="'+(i++)+'" aria-label="'+esc(w+' — перевод и изучение')+'">'+esc(w)+'</button>';last=m.index+w.length;}
    return h+esc(str.slice(last));
  }
  function glossHint(){return '<p class="gloss-hint">'+uiIcon('book')+' Нажми на слово: перевод или добавить фрагмент в изучение</p>';}
  var glossPick=null;
  function openWordGloss(word,context,index){
    if(!word)return;
    if(view==='session'&&session&&session.step==='ask'&&session.queue[0]&&session.queue[0].mode!=='learn')session.queue[0].assisted=true;
    if(view==='tsession'&&ts&&ts.step==='ask'&&ts.items[0])ts.items[0].assisted=true;
    var tokens=vocabularyTokens(context||word),i=Number.isInteger(index)&&index>=0&&index<tokens.length?index:0;if(!tokens.length)return;
    glossPick={tokens:tokens,left:i,right:i,context:context||word};renderWordGloss();
  }
  function renderWordGloss(){
    if(!glossPick)return;var old=document.getElementById('word-gloss-dialog');if(old)old.remove();
    var g=glossPick,word=g.tokens.slice(g.left,g.right+1).join(' '),matches=vocabularyMatches(word,referenceCards),defs=matches.length?[]:lookupWord(word,referenceCards);
    var h='<dialog id="word-gloss-dialog" class="word-gloss-dialog" aria-labelledby="word-gloss-title"><div class="gloss-sheet"><div class="gloss-head"><div><div class="eyebrow">МОЙ СЛОВАРЬ</div><h2 id="word-gloss-title">'+esc(word)+'</h2></div><button type="button" class="icon-btn" data-act="word-close" aria-label="Закрыть">✕</button></div>';
    if(g.tokens.length>1)h+='<div class="vocab-select-tokens" aria-label="Выбрать фрагмент">'+g.tokens.map(function(t,i){return '<button type="button" class="vocab-token" data-act="word-range" data-i="'+i+'" aria-pressed="'+(i>=g.left&&i<=g.right?'true':'false')+'">'+esc(t)+'</button>';}).join('')+'</div><p class="small muted">Нажми соседнее слово, чтобы выделить сочетание. Нажми выделенное, чтобы начать заново.</p>';
    if(matches.length)matches.slice(0,5).forEach(function(c){h+='<div class="gloss-definition"><div class="gloss-base">'+esc(c.en)+'</div><b>'+esc(c.ru)+'</b><button class="btn primary" data-act="gloss-save" data-id="'+esc(c.id)+'">'+(focused(state,c.id)?'✓ В приоритете · повторять':'＋ В изучение')+'</button></div>';});
    else{
      defs.slice(0,4).forEach(function(d){h+='<div class="gloss-definition"><div class="gloss-base">'+esc(d.base)+'</div><b>'+esc(d.ru)+'</b></div>';});
      h+='<p class="small muted">Готовой карточки нет. Добавь проверенный перевод или запиши для разбора с бади.</p><form data-form="gloss-add"><label class="field" for="gloss-ru">Перевод</label><input id="gloss-ru" maxlength="400" value="'+esc(defs.length===1?defs[0].ru:'')+'" placeholder="Русский перевод" required><button type="submit" class="btn primary" style="margin-top:8px">＋ В изучение</button></form><button class="btn ghost small" data-act="gloss-pending">Не знаю перевод · разобрать с бади</button>';
    }
    h+=ttsOk?'<div class="row"><button class="btn ghost" data-act="speak" data-text="'+esc(word)+'">Прослушать</button><button class="btn ghost" data-act="slow" data-text="'+esc(word)+'">Медленно</button></div>':'';
    h+='<button class="btn ghost small" data-act="word-close">Вернуться к заданию</button></div></dialog>';
    root.insertAdjacentHTML('beforeend',h);var dlg=document.getElementById('word-gloss-dialog');if(!dlg)return;
    dlg.addEventListener('close',function(){dlg.remove();});dlg.addEventListener('click',function(e){if(e.target===dlg)closeWordGloss();});
    if(typeof dlg.showModal==='function')dlg.showModal();else dlg.setAttribute('open','');
  }
  function closeWordGloss(){var dlg=document.getElementById('word-gloss-dialog');glossPick=null;if(dlg){if(typeof dlg.close==='function'&&dlg.open)dlg.close();else dlg.remove();}}
  function selectGlossRange(i){
    if(!glossPick||!Number.isInteger(i)||i<0||i>=glossPick.tokens.length)return;
    var g=glossPick;if(i>=g.left&&i<=g.right){g.left=i;g.right=i;}else{var left=Math.min(g.left,i),right=Math.max(g.right,i);if(right-left>=8){toast('Выбери до 8 слов');return;}g.left=left;g.right=right;}renderWordGloss();
  }
  function saveGloss(id){
    var card=referenceCards.find(function(c){return c.id===id;});if(!card)return;
    focusWord(state,card.id,today());state.focus[card.id].selected=true;
    if(glossPick)state.focus[card.id].context=glossPick.context.slice(0,500);
    refreshStudyCards();saveState();closeWordGloss();toast(card.en+' — добавлено в изучение');
  }
  function saveGlossPending(){
    if(!glossPick)return;var word=glossPick.tokens.slice(glossPick.left,glossPick.right+1).join(' ');
    state.pending['q:'+vocabKey(word)]={query:word,day:today(),context:glossPick.context.slice(0,500)};saveState();closeWordGloss();toast('Записано для разбора с бади');
  }
  function addGlossTranslation(){
    if(!glossPick)return;var en=glossPick.tokens.slice(glossPick.left,glossPick.right+1).join(' '),input=document.getElementById('gloss-ru');if(!input)return;
    try{var made=makePersonalCard(state,referenceCards,{en:en,ru:input.value,type:en.includes(' ')?'phrase':'word'},today());
      if(made.duplicate){saveGloss(made.duplicate.id);return;}refreshStudyCards();saveGloss(made.card.id);
    }catch(e){toast(e.message);}
  }
  function ratingButton(card,rating,label,cls){
    var item=session&&session.queue[0];if(item&&item.vocab)return '<button class="btn rating-btn '+cls+'" data-act="rate" data-rating="'+rating+'"><span>'+esc(label)+'</span></button>';
    return '<button class="btn rating-btn '+cls+'" data-act="rate" data-rating="'+rating+'"><span>'+esc(label)+'</span><small>'+esc(intervalLabel(daysBetween(today(),focusRating(state.cards[card.id],rating,today(),state.focus[card.id]).due)))+'</small></button>';
  }
  function comparisonHTML(topic){
    var rows=COACH_COMPARE[topic];if(!rows)return '';
    return '<div class="coach-examples"><div class="coach-kicker">СРАВНИ</div>'+rows.map(function(r){return '<div class="compare-row"><div class="compare-en">'+tappableWords(r[0])+'</div><div class="coach-translation">'+esc(r[1])+'</div></div>';}).join('')+'</div>';
  }
  function naturalHTML(card){
    var rec=card&&card.recommendation;
    if(!rec||!rec.en||!rec.why)return '';
    return '<section class="coach-explain natural-tip"><h3>Как обычно говорят</h3><div class="line"><div class="compare-en">'+tappableWords(rec.en)+'</div>'+speakBtn(rec.en)+'</div><p class="coach-context">'+esc(rec.why)+'</p><div class="small muted">Рекомендация по употреблению, а не дополнительное требование к ответу.</div></section>';
  }
  function correctRecap(item,why){
    var topic=coachTopic(item,[]);if(!topic&&item.card&&item.card.id==='p-workingnow')topic='continuous';if(!topic&&item.task)topic=item.task.form==='question'?'question':item.task.form==='negative'?'negative':'agreement';
    var def=COACH_TOPICS[topic];
    if(!def)return why?'<p class="coach-context">'+escBr(why)+'</p>':'';
    return '<section class="coach-explain"><h3>Почему правильно?</h3>'+(why?'<p class="coach-context">'+escBr(why)+'</p>':'')+'<p>'+esc(def.rule)+'</p>'+comparisonHTML(topic)+'</section>';
  }

  function quietToggleHTML(){
    return '<button class="btn small ghost quiet-toggle" data-act="quiet-toggle" aria-pressed="'+(settings.quiet?'true':'false')+'">'+(settings.quiet?'🔇 Тихий режим включён':'🔇 Тихий режим')+'</button>';
  }
  function toggleQuiet(){
    settings.quiet=!settings.quiet;saveJSON(LS.settings,settings);
    if(settings.quiet){try{if(ttsOk)speechSynthesis.cancel();}catch(e){}}
    render();
  }
  function beginSilent(kind){
    var item=view==='session'&&session&&session.queue[0];
    if(!item||!item.card.en||!(item.mode==='learn'||(item.mode==='flash'&&session.step==='result')))return;
    item.mode=kind==='build'?'silentBuild':'type';item.silent=kind;
    if(kind==='build')item.exercise=silentTiles(item.card.en);
    session.step='ask';session.result=null;render();
  }
  function silentPick(i,remove){
    var item=session&&session.queue[0],ex=item&&item.exercise;
    if(view!=='session'||!ex||item.mode!=='silentBuild'||session.step!=='ask'||!Number.isInteger(i))return;
    if(remove){if(i>=0&&i<ex.picked.length)ex.picked.splice(i,1);}
    else if(i>=0&&i<ex.tiles.length&&!ex.picked.includes(i))ex.picked.push(i);
    render();
  }
  function silentCheck(){
    var item=session&&session.queue[0];
    if(view!=='session'||!item||item.mode!=='silentBuild'||session.step!=='ask')return;
    if(!item.exercise.picked.length){toast('Сначала собери ответ');return;}
    submitAnswer(silentAnswer(item.exercise));
  }
  function silentHTML(item){
    var ex=item.exercise,h='<div class="tag">'+(ex.byLetters?'Собери из букв':'Собери из слов')+'</div><p class="ru">'+esc(item.card.ru)+'</p><p class="muted small">Вспомни английский вариант. Нажимай на элементы; чтобы убрать выбранный — нажми на него ещё раз.</p><div class="ans-line'+(ex.byLetters?' letters':'')+'">';
    if(!ex.picked.length)h+='<span class="muted small">Твой ответ</span>';
    ex.picked.forEach(function(i,pos){h+='<button class="tile picked" data-act="silent-remove" data-i="'+pos+'">'+esc(ex.tiles[i])+'</button>';});
    h+='</div><div class="tiles'+(ex.byLetters?' letters':'')+'">';
    ex.tiles.forEach(function(w,i){h+='<button class="tile" data-act="silent-pick" data-i="'+i+'"'+(ex.picked.includes(i)?' disabled':'')+'>'+esc(w)+'</button>';});
    return h+'</div><button class="btn primary" data-act="silent-check">Проверить</button><button class="btn ghost small" data-act="silent-switch">Лучше написать самому</button><button class="btn ghost small" data-act="idk">Не знаю</button>';
  }
  function sessionHTML() {
    var item = session.queue[0];
    if (!item) return doneHTML();
    var card = item.card, mode = item.mode;
    var answered=session.step==='result'&&session.result&&(session.result.status==='ok'||session.result.status==='close');
    var complete=resultProgress(session.done,session.total,!!answered);
    var pct = Math.round((complete / session.total) * 100);
    var h = '<div class="topbar"><button class="icon-btn" data-act="'+(session.back||'home')+'" aria-label="Выйти">✕</button>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="badge" aria-label="Завершено карточек">' + complete + '/' + session.total + '</div></div>';

    var asking = session.step === 'ask';
    h += '<div class="panel">';

    if (mode === 'learn') {
      h += '<div class="tag">Новое</div>'+quietToggleHTML() + answerBlock(card,true) + glossHint() + '<div class="stack" style="margin-top:14px">' + micBtn(card.en) + '</div></div>';
      h += item.vocab?'<button class="btn primary" data-act="rate" data-rating="good">Запомнил · проверим по памяти</button>':'<div class="row">'+ratingButton(card,'easy','Уже знаю','ghost')+ratingButton(card,'good','Запомню','primary')+'</div>';
      return h;
    }

    if (mode === 'flash') {
      if (card.type === 'rule') {
        h += '<div class="tag">Правило</div><div class="big">' + escBr(card.front) + '</div>';
      } else {
        h += '<div class="tag">Вспомни перевод</div><div class="line"><div class="big">' + tappableWords(card.en) + '</div>' + speakBtn(card.en) + '</div>';
      }
      if (asking) {
        h += '</div><button class="btn primary" data-act="reveal">Показать ответ</button>';
      } else {
        h += '<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">';
        if (card.type === 'rule') {
          h += '<div class="ru">' + escBr(card.back) + '</div>' + (card.note ? '<div class="note">' + escBr(card.note) + '</div>' : '');
        } else {
          h += '<div class="ru">' + esc(card.ru) + '</div>';
          if (card.ex) h += '<div class="ex"><div class="line"><div>' + tappableWords(card.ex) + '</div>' + speakBtn(card.ex) + '</div>' +
            (card.exRu ? '<div class="muted small">' + esc(card.exRu) + '</div>' : '') + '</div>';
          if (card.note) h += '<div class="note">' + escBr(card.note) + '</div>';
          h += '<div class="stack" style="margin-top:12px">' + micBtn(card.en) + '</div>';
        }
        h += '</div><div class="row rating-row">'+ratingButton(card,'again','Не помню','ghost')+ratingButton(card,'good','Помню','primary')+ratingButton(card,'easy','Легко','ghost')+'</div>';
      }
      return h;
    }

    // type / listen / cloze — ввод ответа
    if (mode === 'type') {
      h += '<div class="tag">Напиши по-английски</div><div class="ru" style="margin-top:0">' + esc(card.ru) + '</div>';
    } else if (mode === 'listen') {
      h += '<div class="tag">Послушай и напиши</div>'+(settings.quiet?'<p class="muted small">Звук только по нажатию. Если сейчас слушать неудобно, выбери письменный перевод.</p><button class="btn small ghost" data-act="listen-to-type">Перевести письменно вместо аудио</button>':'')+'<div class="row" style="margin-top:6px">' +
        speakBtn(card.en) + speakBtn(card.en, true) + '</div>';
    } else if (mode === 'cloze') {
      var parts = card.text.split('___');
      h += '<div class="tag">Вставь слово</div><div class="big">' + tappableWords(parts[0]) + '<span class="blank"></span>' + tappableWords(parts.slice(1).join('___')) + '</div>';
      if (card.hint) h += '<div class="muted" style="margin-top:6px">' + esc(card.hint) + '</div>';
      if (card.ru) h += '<div class="muted small">' + esc(card.ru) + '</div>';
    }

    if(asking&&mode==='silentBuild')return h+silentHTML(item)+'</div>';
    if (asking) {
      h += '<form data-form="answer" style="margin-top:14px"><input type="text" id="ans" autocomplete="off" autocapitalize="off" ' +
        'autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="Твой ответ">' +
        '<button class="btn primary" type="submit" style="margin-top:10px">Проверить</button></form>' +
        '<button class="btn ghost small" data-act="idk" style="margin-top:8px">Не знаю</button></div>';
    } else {
      var r=session.result,ans=mode==='cloze'?card.answer:card.en,full=mode==='cloze'?card.text.replace('___',card.answer):card.en;
      var alternative=r.status==='ok'&&r.given&&norm(r.given)!==norm(ans);
      h='<div class="topbar exercise-top"><button class="icon-btn" data-act="'+(session.back||'home')+'" aria-label="Выйти">✕</button><div class="progress"><i style="width:'+pct+'%"></i></div><div class="badge" aria-label="Завершено карточек">'+complete+'/'+session.total+'</div></div><div class="panel exercise-card"><div class="tag">'+(mode==='cloze'?'Вставь слово':mode==='listen'?'Аудирование':'Перевод')+'</div>'+
      '<div class="line"><div class="exercise-answer">'+(mode==='cloze'?tappableWords(card.text.split('___')[0])+tappableWords(card.answer,true)+tappableWords(card.text.split('___').slice(1).join('___')):tappableWords(full))+'</div>'+speakBtn(full)+'</div>'+
      (card.ru?'<p class="coach-translation">'+esc(card.ru)+'</p>':'')+glossHint()+feedbackHTML(r.status,r.given,ans)+(item.assisted?'<p class="small muted">С подсказкой · повторим без неё</p>':'');
      if(r.status==='ok'){h+=correctRecap(item,card.note);if(card.ex)h+='<div class="ex"><div class="line"><div>'+tappableWords(card.ex)+'</div>'+speakBtn(card.ex)+'</div><div class="coach-translation">'+esc(card.exRu||'')+'</div></div>';}
      else h+=explanationHTML(r.diag&&r.diag.issues,card.note,r.coach);
      h+=naturalHTML(mode==='cloze'?null:card)+coachPracticeHTML(r.coach)+'</div>';
      if(r.status==='ok')h+='<div class="row">'+ratingButton(card,'good','Продолжить','primary')+ratingButton(card,'easy','Было легко','ghost')+'</div>';
      else if(r.status==='close')h+='<div class="stack">'+ratingButton(card,'good','Продолжить','primary')+ratingButton(card,'again','Повторить написание','ghost')+'</div>';
      else h+='<div class="stack">'+ratingButton(card,'again','Продолжить · повторим','primary')+((r.status==='bad'&&mode==='type'&&!r.coach&&!(r.diag&&r.diag.issues.some(function(x){return x.t==='rule';})))?'<button class="btn ghost small" data-act="rate" data-rating="good">Другой допустимый перевод (самооценка)</button>':'')+'</div>';
    }
    return h;
  }

  function doneHTML() {
    var day=today(),tomorrow=addDays(day,1),todayCount=0,tomorrowCount=0,stats=session.stats;
    cards.forEach(function(c){var r=state.cards[c.id];if(!r)return;if(r.due<=day)todayCount++;else if(r.due<=tomorrow)tomorrowCount++;});
    return summaryHero('Карточки пройдены','Каждое повторение помогает запоминать.',[[session.done,'Карточек'],[stats.good+stats.easy,'Успешных оценок'],[stats.again,'Повторных попыток']])+
      '<section class="panel"><h2>Следующие повторения</h2><div class="line"><span>Осталось на сегодня</span><b>'+todayCount+'</b></div><div class="line"><span>Добавятся завтра</span><b>'+tomorrowCount+'</b></div><p class="small muted">Одна карточка может повторяться несколько раз. Оценки включают и самооценку при изучении новых слов.</p></section>'+
      '<div class="stack">'+(session.back==='words'?'<button class="btn primary" data-act="words">Продолжить изучение слов '+uiIcon('arrow')+'</button>':'<button class="btn primary" data-act="continue">Продолжить обучение '+uiIcon('arrow')+'</button>')+'<button class="btn ghost" data-act="home">На главную</button><button class="btn ghost small" data-act="plan">К плану дня</button></div>';
  }

  function personalHTML(){
    var list=vocabSearch(referenceCards,personalQuery), h=headerPage('Мои слова')+'<div class="panel"><h2>Мне не хватило слова</h2><p class="muted small">Введи слово или фразу по-русски или по-английски. Найденное слово можно вернуть в частое повторение.</p><form data-form="personal-search"><input id="personal-q" type="search" maxlength="240" value="'+esc(personalQuery)+'" placeholder="Например: зарядное устройство" required><button class="btn primary" type="submit" style="margin-top:8px">Найти в словаре</button></form></div>';
    if(personalNotice)h+='<div class="personal-notice" role="status">'+esc(personalNotice)+'</div>';
    if(personalQuery&&!personalDraft){
      h+='<div class="panel"><h2>Результаты поиска</h2>';
      if(list.length)list.forEach(function(x){var c=x.card;h+='<div class="list-item"><div class="line"><b>'+esc(c.en)+'</b>'+speakBtn(c.en)+'</div><p class="small muted">'+esc(c.ru)+'</p><div class="small muted">'+(x.score===0?'Точное совпадение или словоформа':x.score===2?'Возможная опечатка':'Похожее слово или выражение')+'</div><button class="btn small" data-act="personal-focus" data-id="'+esc(c.id)+'">'+(state.cards[c.id]?'Вернуть в повторение':'Добавить в обучение')+'</button></div>';});
      else h+='<p class="muted">В базе нет совпадений.</p>';
      h+='<div class="stack"><button class="btn" data-act="personal-create">+ Создать новую карточку</button><button class="btn ghost small" data-act="personal-pending">Сохранить для разбора с бади</button></div></div>';
    }
    if(personalDraft){
      var d=personalDraft;
      h+='<div class="panel"><h2>Новая карточка</h2><p class="muted small">Проверь оба языка. Перевод из локального словаря — только подсказка. Для незнакомого слова можно сохранить запрос вместо заполнения.</p><form data-form="personal-add"><label class="field" for="p-en">По-английски</label><input id="p-en" maxlength="240" value="'+esc(d.en||'')+'" required><label class="field" for="p-ru">По-русски</label><input id="p-ru" maxlength="400" value="'+esc(d.ru||'')+'" required><label class="field" for="p-type">Тип материала</label><select id="p-type"><option value="word"'+(d.type==='word'?' selected':'')+'>Слово или термин</option><option value="phrase"'+(d.type==='phrase'?' selected':'')+'>Разговорная фраза</option></select><label class="field" for="p-ex">Пример на английском (необязательно)</label><input id="p-ex" maxlength="500" value="'+esc(d.ex||'')+'"><label class="field" for="p-exru">Перевод примера</label><input id="p-exru" maxlength="500" value="'+esc(d.exRu||'')+'"><button class="btn primary" type="submit" style="margin-top:12px">Добавить в обучение</button></form><button class="btn ghost small" data-act="personal-pending">Не знаю перевод — сохранить для бади</button><button class="btn ghost small" data-act="personal-cancel">Отмена</button></div>';
    }
    var pending=Object.entries(state.pending);
    if(pending.length){h+='<div class="panel"><h2>Разобрать с бади · '+pending.length+'</h2><p class="small muted">Запросы включаются в отчёт. Пока нет перевода, они не считаются учебными карточками.</p>';pending.forEach(function(p){h+='<div class="list-item"><b>'+esc(p[1].query)+'</b><button class="btn small ghost" data-act="personal-resolve" data-id="'+esc(p[0])+'">Заполнить перевод</button></div>';});h+='<button class="btn" data-act="report">Отчёт для бади</button></div>';}
    var own=referenceCards.filter(function(c){return c.personal||state.focus[c.id];}).sort(function(a,b){return personalPriority(state,a)-personalPriority(state,b);});
    h+='<div class="panel"><h2>Моя лексика · '+own.length+'</h2><p class="muted small">Данные хранятся на этом устройстве и входят в резервную копию прогресса.</p>';
    if(own.length){h+='<button class="btn primary" data-act="personal-practice">Повторить мои слова · до 10</button>';own.forEach(function(c){h+='<div class="list-item"><div class="line"><b>'+esc(c.en)+'</b>'+speakBtn(c.en)+'</div><p class="small muted">'+esc(c.ru)+'</p><p class="small muted">'+(focused(state,c.id)?'Приоритет · осталось '+state.focus[c.id].remaining+' успешных повторений':esc(dueLabel(state.cards[c.id],today())))+'</p><div class="row"><button class="btn small" data-act="personal-single" data-id="'+esc(c.id)+'">Учить сейчас</button><button class="btn small ghost" data-act="personal-focus" data-id="'+esc(c.id)+'">Повторять чаще</button></div></div>';});}
    else h+='<p class="muted">Добавь первое слово из повседневной жизни.</p>';
    return h+'</div>';
  }
  function bringBack(id){
    var c=referenceCards.find(function(c){return c.id===id&&(c.type==='word'||c.type==='phrase');});if(!c)return;
    focusWord(state,id,today());refreshStudyCards();saveState();personalDraft=null;
    if(pendingKey){delete state.pending[pendingKey];pendingKey=null;saveState();}
    personalNotice=c.en+' — в приоритете. История обучения сохранена.';if(view==='library')view='personal';render();
  }
  function preparePersonal(){
    var q=personalQuery.trim();if(!q)return;
    var ru=/[а-яё]/i.test(q), defs=ru?[]:lookupWord(q,referenceCards);
    personalDraft={en:ru?'':q,ru:ru?q:(defs.length===1?defs[0].ru:''),type:'word',ex:'',exRu:''};personalNotice='';render();
  }
  function savePending(){
    var q=personalQuery.trim();if(!q)return;
    var key='q:'+vocabKey(q);state.pending[key]={query:q,day:today()};saveState();personalDraft=null;pendingKey=null;personalNotice='Записано для разбора с бади.';render();
  }
  function resolvePending(id){
    if(!state.pending[id])return;
    pendingKey=id;personalQuery=state.pending[id].query;preparePersonal();
  }
  function submitPersonal(){
    var val=function(id){return document.getElementById(id).value;};
    var d={en:val('p-en'),ru:val('p-ru'),type:val('p-type'),ex:val('p-ex'),exRu:val('p-exru')};personalDraft=d;
    try{
      var made=makePersonalCard(state,referenceCards,d,today());
      if(made.duplicate){personalQuery=made.duplicate.en;personalDraft=null;personalNotice='Такое английское слово уже есть. Выбери карточку, чтобы вернуть её в повторение. Если нужно другое значение, разбери его с бади.';render();return;}
      if(pendingKey)delete state.pending[pendingKey];delete state.pending['q:'+vocabKey(personalQuery)];pendingKey=null;refreshStudyCards();saveState();personalQuery='';personalDraft=null;personalNotice=made.card.en+' — добавлено в обучение.';render();
    }catch(e){personalNotice=e.message;render();}
  }
  function practicePersonal(id){
    var own=referenceCards.filter(function(c){return (c.personal||state.focus[c.id])&&(!id||c.id===id);});
    own.sort(function(a,b){return personalPriority(state,a)-personalPriority(state,b);});
    var day=today(),chosen=own.slice(0,10);
    if(!chosen.length){toast('Сначала добавь слово');return;}
    session={queue:chosen.map(function(c){var vocab=!!vocabularyUnit(c,state);return {card:c,mode:vocab?vocabularyRecallMode(state.cards[c.id],day,ttsOk):modeFor(c,state.cards[c.id],day,ttsOk),vocab:vocab,tries:0,activityKind:state.cards[c.id]?'review':'fresh'};}),total:chosen.length,done:0,step:'ask',result:null,stats:{good:0,easy:0,again:0}};
    view='session';render();
  }

  function libraryHTML() {
    var day = today();
    var q = norm(libQuery);
    var list = (q?referenceCards:cards).filter(function (c) {
      if (!q) return true;
      var hay = norm([c.en, c.ru, c.front, c.back, c.text, c.answer,c.family,lexForms(c).join(' '),(c.senses||[]).map(function(z){return z.ru;}).join(' ')].join(' '));
      return hay.indexOf(q) !== -1;
    });
    var h = '<div class="topbar"><button class="icon-btn" data-act="home" aria-label="Назад">←</button><h2 style="margin:0">Все карточки</h2><div class="badge">' + list.length + '</div></div>';
    h += '<div class="panel lex-summary"><h2>Общий словарь</h2><p><b>'+((lexData&&lexData.entries.length)||0)+'</b> базовых слов · <b>'+((lexData&&lexData.phrases.length)||0)+'</b> выражений</p><p class="muted small">Весь словарь доступен через поиск. В уроки новые слова поступают небольшими порциями.</p></div><button class="btn primary" data-act="personal" style="margin-bottom:12px">+ Мои слова · добавить или повторить</button>';
    h += '<input type="search" id="lib-q" placeholder="Поиск" value="' + esc(libQuery) + '" autocomplete="off" autocapitalize="off">';
    h += '<div class="panel" style="margin-top:12px">';
    list.slice(0,120).forEach(function (c) {
      var rec = state.cards[c.id];
      var title = c.type === 'rule' ? c.front : c.type === 'cloze' ? c.text.replace('___', '[' + c.answer + ']') : c.en;
      var sub = c.type === 'rule' ? c.back : c.ru || '';
      h += '<div class="list-item"><div class="line"><div class="en">' + esc(title) + '<span class="chip">' + esc(c.type) + '</span></div>' +
        '<div class="small muted">' + (c.type === 'word' || c.type === 'phrase' ? esc(LADDER[ladder(c, rec, state.used[c.id])]) + ' · ' : '') + esc(dueLabel(rec, day)) + '</div></div>' +
        '<div class="muted small">' + esc(String(sub).replace(/\n/g, ' ')) + '</div>' +
        (c.family?'<button class="btn small ghost" data-act="family-open" data-family="'+esc(c.family)+'">Семейство: '+esc(c.family)+'</button>':'')+(c.forms&&Object.keys(c.forms).length?'<div class="small muted">Формы: '+esc(Object.values(c.forms).filter(Boolean).join(' · '))+'</div>':'')+'<div class="dots">' + stageDots(rec ? rec.stage : 0) + '</div>'+(c.lexicon?'<button class="btn small" data-act="personal-focus" data-id="'+esc(c.id)+'">В обучение</button>':'')+'</div>';
    });
    if(list.length>120)h+='<p class="muted small">Показано 120 из '+list.length+'. Уточни поиск.</p>';
    if (!list.length) h += '<p class="muted center">Ничего не найдено</p>';
    return h + '</div>';
  }

  function packsPanelHTML() {
    var packs = meta.packs || {}, ids = Object.keys(packs);
    if (!ids.length) return '';
    var h = '<div class="panel"><h2>Пакеты слов</h2><p class="muted small">Выключенный пакет не даёт новых карточек (уже начатые повторяются). Включай по одному, чтобы не перегружаться.</p>';
    ids.forEach(function (id) {
      var all = cards.filter(function (c) { return c.pack === id; });
      var seen = all.filter(function (c) { return state.cards[c.id]; }).length;
      h += '<label class="pack"><input type="checkbox" data-pack="' + esc(id) + '"' + (settings.packs[id] !== false ? ' checked' : '') + '>' +
        '<span><b>' + esc(packs[id].title) + '</b> <span class="chip">' + seen + '/' + all.length + '</span><br><span class="muted small">' + esc(packs[id].desc || '') + '</span></span></label>';
    });
    return h + '</div>';
  }

  function reportText() {
    return buildReport({ state: state, day: today(), cards: cards, packs: settings.packs, packMeta: meta.packs || {}, chapters: drillData.chapters || {}, drills:drillData.drills });
  }
  function reportHTML() {
    return '<div class="topbar"><button class="icon-btn" data-act="home" aria-label="Назад">←</button><h2 style="margin:0">Отчёт для бади</h2><span></span></div>' +
      '<div class="panel"><p class="muted small">Нажми «Скопировать» и вставь в чат с ChatGPT или Claude в начале урока. Так преподаватель увидит твои слабые места, прогресс и записи.</p>' +
      '<textarea id="report" readonly rows="16" style="width:100%">' + esc(reportText()) + '</textarea>' +
      '<button class="btn primary" data-act="copyreport" style="margin-top:10px">Скопировать</button></div>';
  }
  function copyReport() {
    var text = reportText();
    function fallback() {
      var ta = document.getElementById('report');
      if (!ta) return;
      ta.focus(); ta.select();
      try { document.execCommand('copy'); toast('Скопировано'); } catch (e) { toast('Выдели текст и скопируй вручную'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Скопировано'); }, fallback);
    } else fallback();
  }

  function settingsHTML() {
    var h = '<div class="topbar"><button class="icon-btn" data-act="home" aria-label="Назад">←</button><h2 style="margin:0">Настройки</h2><span></span></div>';
    h += '<div class="panel"><label class="field" for="set-new">Новых карточек в день</label><select id="set-new">';
    [5, 10, 15, 20].forEach(function (n) {
      h += '<option value="' + n + '"' + (settings.newPerDay === n ? ' selected' : '') + '>' + n + '</option>';
    });
    h += '</select>';
    if (ttsOk) {
      h += '<label class="field" for="set-rate">Скорость озвучки: <span id="rate-val">' + settings.rate.toFixed(2) + '</span></label>' +
        '<input type="range" id="set-rate" min="0.5" max="1.2" step="0.05" value="' + settings.rate + '">' +
        '<button class="btn small ghost" data-act="speak" data-text="Hello! Nice to meet you." style="margin-top:8px">🔊 Проверить голос</button>';
    } else {
      h += '<p class="muted small" style="margin-top:12px">Озвучка в этом браузере недоступна.</p>';
    }
    h += '</div>';
    h += '<div class="panel"><h2>Тихий режим</h2><p class="muted small">Отключает автоматическое воспроизведение и кнопку микрофона. Озвучка по твоему нажатию остаётся доступной.</p>'+quietToggleHTML()+'</div>';
    h += packsPanelHTML();
    h += '<div class="panel"><h2>Прогресс</h2><p class="muted small">Прогресс хранится на этом устройстве. При очистке данных или удалении приложения он может пропасть. Копия включает прогресс и настройки; сохраняй её вне приложения.</p>' +
      '<div class="stack"><button class="btn" data-act="report">📋 Отчёт для бади</button><button class="btn" data-act="export">Сохранить копию прогресса</button>' +
      '<label class="btn" style="cursor:pointer">Загрузить копию<input type="file" id="imp" accept="application/json,.json" hidden></label>' +
      '<button class="btn ghost small" data-act="backup-text">Перенос через текст JSON</button>'+(loadJSON(LS.beforeImport,null)?'<button class="btn ghost small" data-act="backup-undo">Восстановить состояние до импорта</button>':'')+
      '<button class="btn ghost" data-act="reload">Проверить новые карточки</button>' +
      '<button class="btn bad small" data-act="reset">Сбросить весь прогресс</button></div></div>';
    h += '<p class="muted small center">Карточек: ' + cards.length + ' · обновлено ' + esc(meta.updated || '—') + '</p>';
    return h;
  }

  /* ---------- отрисовка ---------- */
  function render() {
    updateTrackedView();
    if (view === 'home') root.innerHTML = homeHTML();
    else if (view === 'session') { root.innerHTML = sessionHTML(); afterSessionRender(); }
    else if(view==='coach')root.innerHTML=coachPageHTML();
    else if (view === 'plan') root.innerHTML = dailyPlanHTML();
    else if (view === 'skills') root.innerHTML = skillsHTML();
    else if (view === 'phone') root.innerHTML = headerPage('Samsung / Android')+phonePanelHTML();
    else if (view === 'sentences') root.innerHTML = sentencesPageHTML();
    else if (view === 'dialogues') root.innerHTML = dialoguesHTML();
    else if (view === 'journal') root.innerHTML = journalHTML();
    else if (view === 'library') root.innerHTML = libraryHTML();
    else if (view === 'personal') root.innerHTML = personalHTML();
    else if (view === 'settings') root.innerHTML = settingsHTML();
    else if (view === 'report') root.innerHTML = reportHTML();
    else if (view === 'train') root.innerHTML = trainHTML();
    else if (view === 'grammar') root.innerHTML = trainHTML(true);
    else if (view === 'words') root.innerHTML = wordsPageHTML();
    else if (view === 'tsession') { root.innerHTML = tsessionHTML(); afterTsessionRender(); }
    var nav=bottomNavHTML(); if(nav)root.innerHTML+=nav;
    if(root.classList)root.classList.toggle('has-nav',!!nav);
    try { window.scrollTo(0, 0); } catch (e) { /* не критично */ }
  }

  function afterSessionRender() {
    var item = session.queue[0];
    if (!item) return;
    var inp = document.getElementById('ans');
    if (inp) setTimeout(function () { inp.focus(); }, 60);
    if (!settings.quiet&&(item.mode==='listen'||item.mode==='learn')&&session.step==='ask')setTimeout(function(){if(!settings.quiet&&view==='session'&&session&&session.queue[0]===item&&session.step==='ask'&&(item.mode==='listen'||item.mode==='learn'))speak(item.card.en);},200);
  }

  /* ---------- сессия ---------- */
  function startSession(part, packId) {
    var day = today();
    var limit = settings.newPerDay + (state.extra[day] || 0);
    var plan = buildQueue(cards, state, day, limit, function(c){return isOn(c) && (!packId || c.pack===packId);});
    if(part==='review'||part==='fresh'||packId){var v=vocabularySelection(cards,state,day,limit,settings.packs,packId?'pack:'+packId:'all');plan={due:v.due,fresh:v.fresh.slice(0,v.room)};}
    var a=activityDay(state,day), reviewed=a.review||{}, fresh=a.fresh||{};
    var chosen = packId ? plan.due.filter(function(c){return c.pack===packId;}).concat(plan.fresh).slice(0,5) : part==='review' ? plan.due.filter(function(c){return !reviewed[c.id];}).slice(0,Math.max(1,5-Object.keys(reviewed).length)) : part==='fresh' ? plan.fresh.slice(0,Math.max(1,5-Object.keys(fresh).length)) : plan.due.concat(plan.fresh);
    var items = chosen.map(function (c) {
      var vocab=!!vocabularyUnit(c,state);return { card:c,mode:vocab?vocabularyRecallMode(state.cards[c.id],day,ttsOk):modeFor(c,state.cards[c.id],day,ttsOk),vocab:vocab,tries:0,activityKind:state.cards[c.id]?'review':'fresh' };
    });
    if (!items.length) {toast(packId?'Нет карточек к повторению или исчерпан дневной лимит новых. Попробуй тематический тренажёр.':'На сегодня здесь всё выполнено');return;}
    session = { queue: items, total: items.length, done: 0, step: 'ask', result: null, stats: { good: 0, easy: 0, again: 0 } };
    view = 'session';
    render();
  }

  function rate(rating) {
    var item = session.queue.shift();
    var day = today();
    var res = session.result;
    if(item.vocab){rateVocabulary(item,rating,day,res);return;}
    if(item.assisted)rating='again';
    if(res&&res.status==='close'&&rating==='easy')rating='good';
    if(res&&(res.status==='bad'||res.status==='skip')&&(item.mode==='cloze'||res.coach||(res.diag&&res.diag.issues.some(function(i){return i.t==='rule';}))))rating='again';
    var isWord = item.card.type === 'word' || item.card.type === 'phrase';
    if (res && res.diag && (rating === 'again' || res.status === 'close')) noteIssues(res.diag.issues);
    else if (rating === 'again' && isWord) noteIssues([wordIssue(item.card)]);
    else if (isWord && rating !== 'again') noteOk('w:' + item.card.en.toLowerCase());
    var focus=state.focus[item.card.id];
    state.cards[item.card.id] = focusRating(state.cards[item.card.id], rating, day, focus);
    if(focus&&focus.remaining>0&&rating!=='again'&&(!res||res.status!=='close'))focus.remaining--;
    markActivity(state,day,item.activityKind || 'review',item.card.id,rating!=='again');
    if(item.mode==='listen')markActivity(state,day,'listen',item.card.id,rating!=='again');
    state.days[day] = (state.days[day] || 0) + 1;
    saveJSON(LS.progress, state);
    session.stats[rating]++;
    if (rating === 'again' && item.tries < MAX_AGAIN) {
      item.assisted=false;
      if(item.mode==='silentBuild')item.exercise=silentTiles(item.card.en);
      item.tries++;
      session.queue.splice(Math.min(3, session.queue.length), 0, item);
    } else {
      session.done++;
    }
    session.step = 'ask';
    session.result = null;
    refreshStudyCards();if(!openDueCoach())render();
  }

  function rateVocabulary(item,rating,day,res){
    var id=item.card.id,rec=state.cards[id],focus=state.focus[id],mode=item.mode==='silentBuild'?'assemble':item.mode;
    var outcome=item.assisted?'assisted':mode==='learn'?'ok':rating==='again'||(res&&res.status!=='ok')?'bad':'ok';
    state.cards[id]=vocabularyMemory(rec,mode,outcome,day,focus);
    if(mode==='learn'){
      item.mode='type';item.assisted=false;session.queue.splice(Math.min(3,session.queue.length),0,item);
    }else{
      if(outcome==='ok'&&mode==='type'&&focus&&focus.remaining>0&&focus.lastSuccess!==day){focus.remaining--;focus.lastSuccess=day;}
      if(outcome!=='ok')noteIssues([wordIssue(item.card)]);else if(mode==='type')noteOk('w:'+item.card.en.toLowerCase());
      markActivity(state,day,item.activityKind,id,outcome==='ok');if(mode==='listen')markActivity(state,day,'listen',id,outcome==='ok');
      session.stats[outcome==='ok'?'good':'again']++;
      if(outcome!=='ok'&&item.tries<MAX_AGAIN){item.tries++;item.mode='type';item.assisted=false;session.queue.splice(Math.min(3,session.queue.length),0,item);}else session.done++;
    }
    state.days[day]=(state.days[day]||0)+1;saveState();session.step='ask';session.result=null;refreshStudyCards();render();
  }
  function submitAnswer(text) {
    var item = session.queue[0];
    var card = item.card;
    var targets = item.mode === 'cloze' ? [card.answer].concat(card.alts || []) : [card.en].concat(card.alts || []);
    known();
    var status = checkText(text, targets, item.mode !== 'cloze'&&item.mode!=='silentBuild');
    if (status === 'empty') { toast('Напиши ответ или нажми «Не знаю»'); return; }
    var diag = null;
    if (status !== 'ok') {
      diag = diagnose(text, targets, known());
      var topic=COACH_CARDS[card.id];
      if(item.mode==='cloze'&&topic&&status==='bad')diag.issues=[{t:'rule',ch:COACH_TOPICS[topic].ch,note:COACH_TOPICS[topic].rule,got:text.trim(),want:card.answer}];
      if (!diag.issues.length) diag.issues = [wordIssue(card)];
    }
    session.step = 'result';
    session.result = { status: status, given: text.trim(), diag: diag };
    if(status==='bad')prepareCoach(session.result,item,diag&&diag.issues);
    render();
  }

  /* ---------- слабые места: учёт и показ ---------- */
  var knownCache = null;
  function known() {
    if (knownCache && knownCache.cards === cards && knownCache.drills === drillData.drills) { setKnown(knownCache.map); return knownCache.map; }
    var map = Object.create(null);
    function add(s) { expand(String(s || '')).forEach(function (w) { map[w] = 1; }); }
    cards.forEach(function (c) { add(c.en); add(c.ex); if (c.type === 'cloze') add(c.text.replace('___', c.answer)); (c.alts || []).forEach(add); });
    (drillData.drills || []).forEach(function (d) { if (d.q && d.q.indexOf('___') !== -1) add(d.q.replace('___', d.answer)); add(d.answer); (d.alts || []).forEach(add); });
    knownCache = { cards: cards, drills: drillData.drills, map: map };
    setKnown(map);
    return map;
  }
  function chName(ch) { return drillData.chapters && drillData.chapters[ch] ? drillData.chapters[ch] : ''; }

  function issueText(is) {
    if (is.t === 'rule') return '📐 Правило · гл. ' + is.ch + (chName(is.ch) ? ' «' + chName(is.ch) + '»' : '') + (is.note ? ': ' + is.note : '');
    if (is.t === 'spell') return '🔤 Написание слова: ' + is.got + ' → ' + is.want;
    if (is.note) return '📖 ' + is.note;
    if (is.got && is.want) return '📖 Другое слово: ' + is.got + ' → ' + is.want;
    return '📖 Слово: ' + (is.want || is.got);
  }
  function diagHTML(issues) {
    if (!issues || !issues.length) return '';
    var hasRule = issues.some(function (i) { return i.t === 'rule'; });
    var hasWord = issues.some(function (i) { return i.t !== 'rule'; });
    var head = hasRule && hasWord ? 'Ошибки и в правиле, и в слове' : hasRule ? 'Ошибка в правиле' : 'Ошибка в слове';
    return '<div class="diag"><div class="diag-h">' + head + '</div>' +
      issues.map(function (i) { return '<div class="diag-i">' + esc(issueText(i)) + '</div>'; }).join('') + '</div>';
  }

  function saveState() { saveJSON(LS.progress, state); }
  function noteIssues(issues) {
    noteIssuesTo(state.weak, issues, today());
    (issues||[]).filter(function(x){return x.t==='word'||x.t==='spell';}).forEach(function(x){var hits=vocabularyMatches(x.want,referenceCards).filter(function(c){return vocabularyUnit(c,state);});if(hits.length===1){var id=hits[0].id;if(!focused(state,id))focusWord(state,id,today());}});
    saveState();
  }
  function noteOk(key) {
    if (!key) return;
    noteOkTo(state.weak, key);
    saveState();
  }
  function wordIssue(card) {
    var en = card.en || card.answer;
    return { t: 'word', want: en, got: '', note: 'Слово: ' + en + (card.ru ? ' = ' + card.ru : '') };
  }

  /* ---------- тренажёры ---------- */
  var WORD_KINDS = [
    { kind: 'en2ru', icon: '🇬🇧', title: 'Выбери перевод', sub: 'слово по-английски → выбери русский перевод' },
    { kind: 'ru2en', icon: '🇷🇺', title: 'Выбери слово', sub: 'слово по-русски → выбери английское' },
    { kind: 'sentence', icon: '🧩', title: 'Собери предложение', sub: 'пример с твоей фразой: собери из слов по русскому' },
    { kind: 'assemble', icon: '🔤', title: 'Собери слово или фразу', sub: 'из букв и слов по русской подсказке' },
    { kind: 'typeword', icon: '⌨️', title: 'Напиши слово', sub: 'русское слово → напиши по-английски (проверка написания)' },
    { kind: 'listen', icon: '🎧', title: 'Аудио-квиз', sub: 'послушай и выбери, что услышал', needTts: true },
    { kind: 'pairs', icon: '🔗', title: 'Пары', sub: 'найди перевод для каждого слова' }
  ];

  function wordPool() {
    return cards.filter(function (c) { return (c.type === 'word' || c.type === 'phrase') && c.en && c.ru && (isOn(c) || state.cards[c.id]); });
  }
  // Тренируем слова, которые ты уже видел в приложении; если их мало — берём все
  function wordSource() {
    var all = wordPool();
    var seen = all.filter(function (c) { return state.cards[c.id]||focused(state,c.id); });
    return seen.length >= 8 ? seen : all;
  }
  function chapterLabel(ch) {
    return 'Глава ' + ch + (drillData.chapters && drillData.chapters[ch] ? ' · ' + drillData.chapters[ch] : '');
  }

  function drillItem(d) {
    var it = {
      id: d.id, store: 'drills', kind: d.type, d: d, tag: chapterLabel(d.ch), mine: !!d.mine,
      q: d.q, prompt: d.prompt, ru: d.ru, answer: d.answer, alts: d.alts || [], why: d.why
    };
    if (d.type === 'choice') it.options = shuffle(d.options);
    if (d.type === 'build') { it.tiles = makeTiles(d.answer, d.extra, false); it.picked = []; it.byLetters = false; }
    return it;
  }

  function assembleOk(c) {
    return /^[a-z]+$/i.test(c.en) ? (c.en.length >= 4 && c.en.length <= 12) : (c.en.split(/\s+/).length >= 2 && c.en.split(/\s+/).length <= 8);
  }

  function wordItem(kind, c, pool) {
    var it = { id: c.id, store: 'train', kind: 'choice', origKind: kind, card: c, tag: 'Слова', answer: c.en };
    if (kind === 'en2ru') {
      it.q = c.en; it.speak = c.en; it.prompt = 'Выбери перевод'; it.answer = c.ru; it.options = makeChoices(c, pool, 'ru');
    } else if (kind === 'ru2en') {
      it.q = c.ru; it.prompt = 'Выбери по-английски'; it.options = makeChoices(c, pool, 'en');
    } else if (kind === 'listen') {
      it.q = '🔊'; it.speak = c.en; it.autoSpeak = true; it.prompt = 'Послушай и выбери, что услышал'; it.options = makeChoices(c, pool, 'en');
    } else if (kind === 'sentence') {
      it.kind = 'build'; it.store = 'sentence'; it.ru = c.exRu || c.ru; it.answer = c.ex || c.en; it.byLetters = false;
      it.alts = c.ex ? [] : (c.alts || []);
      var foreign = pool.filter(function (x) { return x.id !== c.id && x.ex; });
      var extraTok = [];
      if (foreign.length) {
        var toks = foreign[Math.floor(Math.random() * foreign.length)].ex.replace(/[.,!?]/g, '').split(/\s+/).filter(function (w) { return expand(it.answer).indexOf(norm(w)) === -1; });
        if (toks.length) extraTok = [toks[Math.floor(Math.random() * toks.length)]];
      }
      it.tiles = makeTiles(it.answer, extraTok, false); it.picked = [];
      it.prompt = 'Собери предложение по переводу';
    } else if (kind === 'typeword') {
      it.kind = 'type'; it.ru = c.ru; it.alts = c.alts || []; it.prompt = 'Напиши по-английски';
    } else if (kind === 'assemble') {
      it.kind = 'build'; it.ru = c.ru;
      it.byLetters = /^[a-z]+$/i.test(c.en);
      it.tiles = makeTiles(c.en, [], it.byLetters); it.picked = [];
      it.prompt = it.byLetters ? 'Собери слово из букв' : 'Собери фразу из слов';
    }
    return it;
  }

  function pairsItem(group) {
    return {
      kind: 'pairs', store: 'train', tag: 'Слова', pairs: group,
      left: shuffle(group), right: shuffle(group), matched: {}, bad: {}, sel: null, flash: null, id: 'pairs'
    };
  }

  // Чем отрабатывать слабое слово: упражнения на написание / карточка. Без материала слово не показываем.
  function weakMaterial(w) {
    var pool = wordPool().filter(function(c){return vocabularyUnit(c,state);});
    var dl = (drillData.drills || []).filter(function (d) {
      return (d.cat === 'spell' || d.cat === 'word') && expand(d.answer).indexOf(w) !== -1;
    });
    var card = pool.filter(function (c) { return c.en.toLowerCase() === w; })[0] ||
      pool.filter(function (c) { return expand(c.en).indexOf(w) !== -1; })[0] ||
      pool.filter(function (c) { return stem(c.en.toLowerCase()) === stem(w); })[0];
    return { dl: dl, card: card };
  }
  function visibleWeak() {
    return weakList(state.weak).filter(function (x) {
      if (x.e.k === 'r') return true;
      var m = weakMaterial(x.e.w);
      return m.dl.length > 0 || !!m.card;
    });
  }

  // Сессия по слабым местам: самые проблемные правила (по главам) + самые проблемные слова
  function buildWeakItems() {
    var wl = visibleWeak(), items = [];
    var rules = wl.filter(function (x) { return x.e.k === 'r'; }).slice(0, 3);
    var words = wl.filter(function (x) { return x.e.k === 'w'; }).slice(0, 5);
    var pool = wordPool();
    rules.forEach(function (x) {
      var list = (drillData.drills || []).filter(function (d) { return d.ch === x.e.ch && (d.cat || 'rule') === 'rule'; });
      pickWeighted(list, state.drills, 4).forEach(function (d) { items.push(drillItem(d)); });
    });
    words.forEach(function (x) {
      var m = weakMaterial(x.e.w), dl = m.dl, card = m.card;
      if (dl.length) items.push(drillItem(pickWeighted(dl, state.drills, 1)[0]));
      if (card) items.push(wordItem('typeword', card, pool));
    });
    return shuffle(items).slice(0, 14);
  }


  function generatedItem(task, kind) {
    var it = {id:task.id, store:'generated', origKind:kind, task:task, card:task.card,
      kind:kind==='generatedBuild'?'build':'type', ru:task.ru, answer:task.answer,
      alts:task.alts, why:task.why, tag:({continuous:'Present Continuous',past:'Past Simple',future:'Future Simple'}[task.tense]||'Present Simple')+' · '+({positive:'утверждение',negative:'отрицание',question:'вопрос'}[task.form]),
      prompt:kind==='generatedBuild'?'Собери предложение':'Напиши предложение по-английски'};
    if (task.fresh) it.tag += ' · новая лексика';
    if (it.kind==='build') {
      // Берём раздельное do/does not: плитки всегда позволяют собрать эталон.
      var extra = task.form==='positive'||task.tense ? [] : [task.answer.toLowerCase().indexOf('does')!==-1?'do':'does'];
      it.tiles=makeTiles(task.answer,extra,false);it.picked=[];it.byLetters=false;
    }
    return it;
  }

  function startTraining(kind, ch, remaining) {
    var items = [], list, daily=Number.isFinite(remaining)&&remaining>0, goal=daily?Math.min(10,Math.ceil(remaining)):10;
    var group=kind==='chapter'?'grammar':kind==='generatedBuild'||kind==='generatedType'?'sentences':kind==='listen'?'listen':kind==='dialogue'?'dialogue':null;
    var doneToday=group&&daily?(activityDay(state,today())[group]||{}):{};
    function untried(list){return list.filter(function(it){return !doneToday[it.id];});}
    if (kind==='listen' && !ttsOk){toast('Озвучка в этом браузере недоступна');return;}
    if (kind === 'packReview' || kind === 'packType' || kind === 'packSentence') {
      var packPool=wordPool().filter(function(c){return c.pack===ch;});
      var source=packPool, mode=kind==='packReview'?'en2ru':kind==='packType'?'typeword':'sentence';
      if(mode==='sentence')source=source.filter(function(c){return c.ex&&c.exRu || c.type==='phrase';});
      var history=mode==='sentence'?state.sentence:state.train, unique=Object.create(null);
      items=pickWeighted(source,history,source.length).filter(function(c){var key=canon(mode==='sentence'?(c.ex||c.en):c.en);if(unique[key])return false;unique[key]=true;return true;}).slice(0,10).map(function(c){return wordItem(mode,c,packPool);});
    } else if (kind === 'dialogue') {
      items=untried(dialogueItems(cards,state,settings.packs,ch));if(daily)items=items.slice(0,goal);
    } else if (kind === 'generatedBuild' || kind === 'generatedType') {
      var pool=wordPool(),basic=untried(sentenceTasks(pool,state,settings.packs)),advanced=untried(extendedSentenceTasks(pool,state,settings.packs,drillData.drills,referenceCards));
      var harder=selectSentenceTasks(advanced,state,Math.min(3,goal));
      var reserved=new Set(harder.map(function(t){return canon(t.answer);}));
      items=selectSentenceTasks(basic.filter(function(t){return !reserved.has(canon(t.answer));}),state,goal-harder.length).concat(harder).map(function(t){return generatedItem(t,kind);});
    } else if (kind === 'weak') {
      items = buildWeakItems();
      if (!items.length) { toast(visibleWeak().length ? 'Для этих слабых мест пока нет упражнений' : 'Слабых мест пока нет 👍'); return; }
    } else if (kind === 'rules' || kind === 'mistakes' || kind === 'chapter') {
      list = drillData.drills;
      if (kind === 'mistakes') list = list.filter(function (d) { return d.mine; });
      if (kind === 'chapter') list = list.filter(function (d) { return String(d.ch) === String(ch); });
      var eligible=untried(list);if(daily&&!eligible.length&&kind==='chapter')eligible=untried(drillData.drills);items = pickWeighted(eligible, state.drills, goal).map(drillItem);
    } else {
      var scoped=typeof ch==='string'&&ch.indexOf('words:')===0;
      var src = scoped?vocabularyData(ch.slice(6)).quiz:wordSource(), pool = scoped&&ch.indexOf('words:family:')===0?vocabularyData(ch.slice(6)).active:wordPool();
      if(kind!=='sentence'){src=src.filter(function(c){return vocabularyUnit(c,state);});pool=pool.filter(function(c){return vocabularyUnit(c,state);});}
      if (kind === 'assemble') src = src.filter(assembleOk);
      if (kind === 'sentence') {
        src = pool.filter(function (c) { return (c.ex && c.exRu) || c.type === 'phrase'; });
        var seenSrc = src.filter(function (c) { return state.cards[c.id]; });
        var freshSrc = src.filter(function (c) { return !state.cards[c.id] && isOn(c); });
        var ordered = pickWeighted(seenSrc, state.sentence, 7)
          .concat(pickWeighted(freshSrc, state.sentence, 3))
          .concat(pickWeighted(src, state.sentence, src.length));
        var seenExamples = Object.create(null), seenIds = Object.create(null);
        items = ordered.filter(function (c) {
          var key = canon(c.ex || c.en);
          if (seenExamples[key] || seenIds[c.id]) return false;
          seenExamples[key] = seenIds[c.id] = true; return true;
        }).slice(0, 10).map(function (c) { return wordItem(kind, c, pool); });
      }
      if (kind === 'sentence') { /* items already selected */ }
      else if (kind === 'pairs') {
        var pk = pickWeighted(src, state.train, 12);
        for (var i = 0; i < pk.length; i += 6) if (pk.length - i >= 3) items.push(pairsItem(pk.slice(i, i + 6)));
      } else {
        var eligible=untried(src);if(daily&&kind==='listen'&&eligible.length<goal)eligible=untried(pool);items = pickWeighted(eligible, state.train, goal).map(function (c) { return wordItem(kind, c, pool); });
      }
    }
    if (!items.length) { toast('Пока нет материала для этого тренажёра'); if(daily){view='plan';render();}return; }
    ts = { kind: kind, ch: ch, items: items, total: items.length, done: 0, step: 'ask', stats: { ok: 0, bad: 0 }, wrong: [] };
    view = 'tsession';
    render();
  }

  function record(it, ok) {
    if (it.counted) return;
    it.counted = true;
    var day = today();
    var store = state[it.store];
    var r = store[it.id] || (store[it.id] = { ok: 0, bad: 0, last: day });
    if(it.assisted){r.assisted=(r.assisted||0)+1;}else if (ok) r.ok++; else r.bad++;
    if(it.store==='train'&&it.card&&vocabularyUnit(it.card,state)&&['en2ru','ru2en','typeword','assemble','listen'].includes(it.origKind)){
      var mode=it.origKind==='typeword'?'type':it.origKind==='listen'?'listen':it.origKind==='assemble'?'assemble':'recognize';
      var id=it.card.id,focus=state.focus[id],outcome=it.assisted?'assisted':ok&&!it.result?.close?'ok':'bad';
      // Only already introduced units enter scheduled reviews through quizzes.
      if(state.cards[id]){state.cards[id]=vocabularyMemory(state.cards[id],mode,outcome,day,focus);if(mode==='type'&&outcome==='ok'&&focus&&focus.remaining>0&&focus.lastSuccess!==day){focus.remaining--;focus.lastSuccess=day;}}
      else if(outcome!=='ok'){focusWord(state,id,day);}
    }
    r.last = day;
    var activityKind=it.dialogue?'dialogue':it.task||it.origKind==='sentence'?'sentences':it.store==='drills'?'grammar':it.origKind==='listen'?'listen':null;
    if(activityKind&&!it.assisted)markActivity(state,day,activityKind,it.id,ok&&!it.result?.close);
    if(!it.assisted&&(ts.kind==='weak'||ts.kind==='mistakes'||ts.retry))markActivity(state,day,'errors',it.id,ok);
    if (it.task&&!it.assisted) {
      var skills = state[it.origKind], skill = skills[it.id] || (skills[it.id] = {ok:0,bad:0,last:day});
      if (ok) skill.ok++; else skill.bad++;
      skill.last=day;
    }
    state.days[day] = (state.days[day] || 0) + 1;
    saveJSON(LS.progress, state);
    if(it.assisted){ts.stats.ok++;ts.stats.close=(ts.stats.close||0)+1;(ts.near||(ts.near=[])).push(it);return;}
    if (ok) {ts.stats.ok++;if(it.result&&it.result.close){ts.stats.close=(ts.stats.close||0)+1;(ts.near||(ts.near=[])).push(it);}} else { ts.stats.bad++; ts.wrong.push(it); }
  }

  function diagForItem(it, ok, given) {
    if (ok) return null;
    var d = it.d, issues = [];
    if (it.task) {
      if (given) issues=diagnose(given,[it.answer].concat(it.alts || []),known()).issues;
      issues=issues.map(function(i){if(i.t==='rule' && (i.ch===1 || i.ch===6) && it.task.form!=='positive') return Object.assign({},i,{ch:it.task.ch,note:it.why});return i;});
      if (!issues.length) issues=[{t:'rule',ch:it.task.ch,note:it.why,got:given||'',want:it.answer}];
    } else if (it.store === 'drills') {
      var cat = d.cat || 'rule';
      if (it.kind === 'choice') {
        issues = cat === 'rule' ? [{ t: 'rule', ch: d.ch, note: '', got: given, want: it.answer }]
          : [{ t: cat, got: given, want: it.answer }];
      } else if (given) {
        issues = diagnose(given, [it.answer].concat(it.alts || []), known()).issues;
      }
      if (!issues.length) issues = cat === 'rule' ? [{ t: 'rule', ch: d.ch, note: '', got: '', want: '' }] : [{ t: cat, got: '', want: it.answer }];
    } else {
      var c = it.card;
      if (it.kind === 'build' || it.kind === 'type') {
        if (given) issues = diagnose(given, [it.answer].concat(it.alts || []), known()).issues;
      }
      if (!issues.length) issues = [wordIssue(c)];
    }
    return issues;
  }

  function finishItem(it, ok, given, idx, close) {
    it.result = { ok: ok, given: given, idx: idx, close: !!close, assisted:!!it.assisted };
    if (close) {
      var targets = [it.answer].concat(it.alts || []);
      it.diag = diagnose(given, targets, known()).issues.filter(function (i) { return i.t === 'spell'; });
      if (!it.counted && it.diag.length) noteIssues(it.diag);
    } else {
      it.diag = diagForItem(it, ok, given);
      if (!it.counted&&!it.assisted) {
        if (!ok) noteIssues(it.diag);
        else if (it.task) { noteOk('r:'+it.task.ch); noteOk('w:'+it.card.en.toLowerCase()); }
        else noteOk(it.store === 'drills' ? ((it.d.cat || 'rule') === 'rule' ? 'r:' + it.d.ch : 'w:' + String(it.answer).toLowerCase())
          : 'w:' + it.card.en.toLowerCase());
      }
    }
    if(!ok&&!it.counted)prepareCoach(it.result,it,it.diag);
    if (ok && !close && !it.assisted && (it.origKind === 'sentence' || it.task) && !it.counted) { state.used[it.card.id] = (state.used[it.card.id] || 0) + 1; saveState(); }
    record(it, ok);
    ts.step = 'result';
    render();
  }

  function tPick(i) {
    var it = ts && ts.items[0];
    if (!it || ts.step !== 'ask' || it.kind !== 'choice') return;
    finishItem(it, it.options[i] === it.answer, it.options[i], i);
  }
  function tTypeSubmit(text) {
    var it = ts && ts.items[0];
    if (!it || ts.step !== 'ask') return;
    known();
    var status = checkText(text, [it.answer].concat(it.alts || []), true);
    if (status === 'empty') { toast('Напиши ответ или нажми «Не знаю»'); return; }
    finishItem(it, status !== 'bad', text.trim(), undefined, status === 'close');
  }
  function tTile(i) {
    var it = ts && ts.items[0];
    if (!it || ts.step !== 'ask' || it.kind !== 'build') return;
    if (it.picked.indexOf(i) === -1) it.picked.push(i);
    render();
  }
  function tUntile(pos) {
    var it = ts && ts.items[0];
    if (!it || ts.step !== 'ask' || it.kind !== 'build') return;
    it.picked.splice(pos, 1);
    render();
  }
  function tokensOf(it) { return it.picked.map(function (i) { return it.tiles[i]; }); }
  function tCheckBuild() {
    var it = ts && ts.items[0];
    if (!it || ts.step !== 'ask' || it.kind !== 'build') return;
    if (!it.picked.length) { toast('Нажимай на слова внизу, чтобы собрать ответ'); return; }
    var toks = tokensOf(it);
    finishItem(it, checkBuild(toks, it.answer, it.byLetters) || (it.alts || []).some(function (a) { return checkBuild(toks, a, it.byLetters); }),
      toks.join(it.byLetters ? '' : ' '));
  }
  function tGiveUp() {
    var it = ts && ts.items[0];
    if (!it || ts.step !== 'ask') return;
    finishItem(it, false, '');
  }
  function tNext() {
    refreshStudyCards();
    if (!ts) return;
    ts.items.shift();
    ts.done++;
    ts.step = 'ask';
    if(!openDueCoach())render();
  }
  function tRetry() {
    if (!ts || !ts.wrong.length&&!(ts.near||[]).length) return;
    var pool = wordPool();
    if(/^pack/.test(ts.kind))pool=pool.filter(function(c){return c.pack===ts.ch;});
    var items = ts.wrong.concat(ts.near||[]).map(function (it) {
      if (it.store === 'drills') return drillItem(it.d);
      if (it.task) return generatedItem(it.task,it.origKind);
      if (it.dialogue) {var clean=Object.assign({},it);delete clean.counted;delete clean.result;delete clean.diag;delete clean.assisted;return clean;}
      return wordItem(it.origKind === 'assemble' && !assembleOk(it.card) ? 'en2ru' : (it.origKind || 'en2ru'), it.card, pool);
    });
    ts = { kind: ts.kind, ch: ts.ch, items: items, total: items.length, done: 0, step: 'ask', stats: { ok: 0, bad: 0 }, wrong: [], retry:true };
    render();
  }

  function tPair(side, id) {
    var it = ts && ts.items[0];
    if (!it || it.kind !== 'pairs' || it.flash || it.matched[id]) return;
    if (!it.sel || it.sel.side === side) { it.sel = { side: side, id: id }; render(); return; }
    var other = it.sel;
    it.sel = null;
    if (other.id === id) {
      it.matched[id] = true;
      var c = it.pairs.filter(function (p) { return p.id === id; })[0];
      if (c&&!settings.quiet) speak(c.en);
      if (Object.keys(it.matched).length === it.pairs.length) {
        it.pairs.forEach(function (p) {
          var okp = !it.bad[p.id];
          if (okp) noteOk('w:' + p.en.toLowerCase()); else noteIssues([wordIssue(p)]);
          record({ id: p.id, store: 'train', card: p, origKind: 'en2ru', kind: 'choice', answer:p.ru,q:p.en, pairReview:true, diag: okp ? null : [wordIssue(p)] }, okp);
        });
        ts.step = 'result';
        it.result = { ok: Object.keys(it.bad).length === 0 };
      }
      render();
    } else {
      it.bad[id] = 1; it.bad[other.id] = 1;
      it.flash = { a: other.side + ':' + other.id, b: side + ':' + id };
      render();
      setTimeout(function () { if (ts && ts.items[0] === it) { it.flash = null; render(); } }, 650);
    }
  }

  function weakPanelHTML() {
    var wl = visibleWeak();
    if (!wl.length) return '';
    var rules = wl.filter(function (x) { return x.e.k === 'r'; }).slice(0, 4);
    var words = wl.filter(function (x) { return x.e.k === 'w'; }).slice(0, 6);
    var h = '<div class="panel"><h2>🎯 Слабые места</h2><p class="muted small">Собрано из твоих ошибок. Каждый верный ответ уменьшает счёт.</p>';
    if (rules.length) {
      h += '<div class="small muted" style="margin:8px 0 4px">В правилах:</div>';
      rules.forEach(function (x) {
        var last = x.e.ex && x.e.ex.length ? x.e.ex[x.e.ex.length - 1] : null;
        h += '<div class="list-item"><div class="line"><div class="en">📐 Глава ' + x.e.ch + ' · ' + esc(chName(x.e.ch)) + '</div>' +
          '<span class="chip">ошибок: ' + x.e.bad + '</span></div>' +
          (last && (last.got || last.want) ? '<div class="small muted">' + esc(last.got || '—') + ' → ' + esc(last.want || '—') + '</div>' : '') + '</div>';
      });
    }
    if (words.length) {
      h += '<div class="small muted" style="margin:10px 0 4px">В словах:</div><div>';
      words.forEach(function (x) {
        h += '<span class="chip wchip">' + (x.e.ex && x.e.ex.length && x.e.ex[x.e.ex.length - 1].t === 'spell' ? '🔤 ' : '📖 ') + esc(x.e.w) + ' · ' + x.e.bad + '</span>';
      });
      h += '</div>';
    }
    h += '<button class="btn primary" style="margin-top:14px" data-act="tstart" data-kind="weak">Отработать слабые места</button></div>';
    return h;
  }

  function trainHTML(grammarOnly) {
    var h = '<div class="topbar"><button class="icon-btn" data-act="home" aria-label="Назад">←</button>' +
      '<div style="flex:1"><h1>'+(grammarOnly?'Грамматика':'Тренажёры')+'</h1><div class="muted small">Отдельно от карточек: прогресс карточек не меняется</div></div></div>';

    if(!grammarOnly)h+='<div class="shortcut-grid">'+shortcut('book','Слова','Учить и повторять','words')+shortcut('puzzle','Предложения','Собрать и написать','sentences')+shortcut('practice','Грамматика','Правила','grammar')+shortcut('chat','Диалоги','Практика общения','dialogues')+'</div>';
    if(!grammarOnly)h += weakPanelHTML();
    h += '<button class="btn" data-act="report" style="margin-bottom:12px">📋 Отчёт для бади</button>';
    var drills = drillData.drills || [];
    var cs = chapterStats(drills, state.drills);
    var mineCount = drills.filter(function (d) { return d.mine; }).length;
    h += '<div class="panel"><h2>Правила</h2>';
    if (!drills.length) {
      h += '<p class="muted">Упражнения пока не загрузились. Открой приложение с интернетом один раз.</p></div>';
    } else {
      h += '<div class="stack"><button class="btn primary" data-act="tstart" data-kind="rules">Смешанная тренировка · 10 упражнений</button>' +
        '<button class="btn" data-act="tstart" data-kind="mistakes">Мои ошибки с занятий · ' + mineCount + '</button></div>' +
        '<p class="muted small" style="margin:14px 0 6px">По главам учебника:</p><div class="stack">';
      Object.keys(drillData.chapters || {}).sort(function (a, b) { return a - b; }).forEach(function (k) {
        var s = cs[k];
        if (!s) return;
        var acc = (s.ok + s.bad) ? Math.round(s.ok / (s.ok + s.bad) * 100) + '%' : 'новое';
        h += '<button class="btn split" data-act="tstart" data-kind="chapter" data-ch="' + esc(k) + '"><span>' + k + '. ' +
          esc(drillData.chapters[k]) + '</span><span class="chip">' + s.total + ' упр. · ' + acc + '</span></button>';
      });
      h += '</div></div>';
    }

    if(grammarOnly)return h;
    h += '<div class="panel"><h2>Строю предложение</h2><p class="muted small">Новые комбинации из словаря. Present Simple: утверждения, отрицания, вопросы. Приоритет знакомым словам и ошибкам; добавляем новую лексику.</p><div class="stack">' +
      '<button class="btn primary" data-act="tstart" data-kind="generatedBuild">🧩 Собрать из слов</button>' +
      '<button class="btn" data-act="tstart" data-kind="generatedType">⌨️ Написать самостоятельно</button></div></div>';
    if(meta.packs && meta.packs.samsung1)h+=phonePanelHTML();
    var src = wordSource().filter(function(c){return vocabularyUnit(c,state);}), all = wordPool().filter(function(c){return vocabularyUnit(c,state);});
    h += '<div class="panel"><h2>Слова</h2><p class="muted small">Берём слова, которые ты уже видел в приложении (' +
      src.length + ' из ' + all.length + '). Чаще попадаются те, где были ошибки.</p><div class="stack">';
    WORD_KINDS.forEach(function (k) {
      if (k.needTts && !ttsOk) return;
      h += '<button class="btn split" data-act="tstart" data-kind="' + k.kind + '"><span>' + k.icon + ' ' + esc(k.title) +
        '</span></button><div class="muted small" style="margin-top:-4px">' + esc(k.sub) + '</div>';
    });
    h += '</div></div>';
    return h;
  }

  function resultBlock(it){
    var r=it.result,h=feedbackHTML(r.close?'close':r.ok?'ok':'bad',r.given,it.answer)+(r.assisted?'<p class="small muted">Ответ с подсказкой · не засчитан как самостоятельное знание</p>':'');
    var answer=it.kind==='choice'&&it.q&&it.q.indexOf('___')!==-1?it.q.replace('___',it.answer==='—'?'':it.answer):it.answer;
    if(/[A-Za-z]/.test(answer)&&!/[А-Яа-яЁё]/.test(answer))h+='<div class="line"><div class="exercise-answer">'+tappableWords(answer)+'</div>'+speakBtn(answer)+'</div>'+glossHint();
    else if(it.kind==='type'||it.kind==='build')h+='<div class="exercise-answer">'+esc(it.answer)+'</div>';
    if(!r.ok||r.close)h+=explanationHTML(it.diag,it.why||(it.card&&it.card.note),r.coach);
    else h+=correctRecap(it,it.why);
    if(it.card&&!it.task&&!it.dialogue&&it.card.ex)h+='<div class="ex"><div class="line"><div>'+tappableWords(it.card.ex)+'</div>'+speakBtn(it.card.ex)+'</div><div class="coach-translation">'+esc(it.card.exRu||'')+'</div></div>';
    return h+naturalHTML(it.task?{recommendation:generatedSpeechTip(it.task)}:it.kind==='type'||it.kind==='build'?(it.card&&canon(it.answer)===canon(it.card.en||'')?it.card:null):null)+coachPracticeHTML(r.coach);
  }

  function tsessionHTML() {
    var it = ts.items[0];
    if (!it) return tdoneHTML();
    var asking = ts.step === 'ask';
    var complete=resultProgress(ts.done,ts.total,!asking);
    var pct = Math.round((complete / ts.total) * 100);
    var h = '<div class="topbar"><button class="icon-btn" data-act="'+(String(ts.ch||'').indexOf('words:')===0?'words':'train')+'" aria-label="Выйти">✕</button>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="badge" aria-label="Выполнено заданий">' + complete + '/' + ts.total + '</div></div>';

    if (it.kind === 'pairs') {
      h += '<div class="panel"><div class="tag">Найди пары</div><p class="muted small">Нажми слово слева, потом его перевод справа.</p><div class="pairs"><div class="stack">';
      it.left.forEach(function (p) {
        var cls = 'btn small pair' + (it.matched[p.id] ? ' done' : '') + (it.sel && it.sel.side === 'en' && it.sel.id === p.id ? ' sel' : '') +
          (it.flash && it.flash.a === 'en:' + p.id || it.flash && it.flash.b === 'en:' + p.id ? ' flash' : '');
        h += '<button class="' + cls + '" data-act="tpair" data-side="en" data-id="' + esc(p.id) + '">' + esc(p.en) + '</button>';
      });
      h += '</div><div class="stack">';
      it.right.forEach(function (p) {
        var cls = 'btn small pair' + (it.matched[p.id] ? ' done' : '') + (it.sel && it.sel.side === 'ru' && it.sel.id === p.id ? ' sel' : '') +
          (it.flash && it.flash.a === 'ru:' + p.id || it.flash && it.flash.b === 'ru:' + p.id ? ' flash' : '');
        h += '<button class="' + cls + '" data-act="tpair" data-side="ru" data-id="' + esc(p.id) + '">' + esc(p.ru) + '</button>';
      });
      h += '</div></div></div>';
      if (!asking) {
        h += '<div class="res ' + (it.result.ok ? 'ok' : 'close') + '">' + (it.result.ok ? '✅ Все пары без ошибок!' : '🟡 Все пары найдены. Ошибки запомнил — эти слова будут попадаться чаще.') +
          '</div><button class="btn primary" data-act="tnext">Дальше</button>';
      }
      return h;
    }

    h += '<div class="panel"><div class="tag">' + esc(it.tag) + '</div>' + (it.mine ? '<div><span class="chip" style="margin-left:0">из твоих ошибок</span></div>' : '');

    if (it.kind === 'choice') {
      h += '<div class="muted" style="margin-top:4px">' + esc(it.prompt || 'Выбери правильный вариант') + '</div>';
      if (it.q) {
        var parts = it.q.split('___');
        h += '<div class="line" style="margin-top:8px"><div class="big">' + (parts.length > 1
          ? tappableWords(parts[0]) + '<span class="blank"></span>' + tappableWords(parts.slice(1).join('___')) : tappableWords(it.q)) + '</div>' + speakBtn(it.speak) + '</div>';
      }
      h += '<div class="stack" style="margin-top:14px">';
      it.options.forEach(function (o, i) {
        var cls = 'btn opt';
        if (!asking) {
          if (o === it.answer) cls += ' ok';
          else if (it.result.idx === i) cls += ' bad';
        }
        h += '<button class="' + cls + '" data-act="tpick" data-i="' + i + '"' + (asking ? '' : ' disabled') + '>' +
          (o === '—' ? '— (артикль не нужен)' : esc(o)) + '</button>';
      });
      h += '</div>';
      if (!asking) h += resultBlock(it);
      h += '</div>';
    } else if (it.kind === 'type') {
      if(it.dialogue) h+='<div class="ex"><div class="muted small">Собеседник</div><div class="line"><b>'+tappableWords(it.partner)+'</b>'+speakBtn(it.partner)+speakBtn(it.partner,true)+'</div></div>';
      h += '<div class="muted" style="margin-top:4px">' + esc(it.prompt || 'Переведи на английский') + '</div>' +
        '<div class="ru" style="margin-top:6px">' + esc(it.ru) + '</div>';
      if (asking) {
        h += '<form data-form="tanswer" style="margin-top:14px"><input type="text" id="tans" autocomplete="off" autocapitalize="off" ' +
          'autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="Твой ответ">' +
          '<button class="btn primary" type="submit" style="margin-top:10px">Проверить</button></form>' +
          '<button class="btn ghost small" data-act="tidk" style="margin-top:8px">Не знаю</button></div>';
      } else {
        h += resultBlock(it) + '</div>';
      }
    } else if (it.kind === 'build') {
      h += '<div class="muted" style="margin-top:4px">' + esc(it.prompt || 'Собери предложение') + '</div>' +
        '<div class="ru" style="margin-top:6px">' + esc(it.ru) + '</div>';
      h += '<div class="ans-line' + (it.byLetters ? ' letters' : '') + '">';
      if (!it.picked.length && asking) h += '<span class="muted small">Здесь появится твой ответ</span>';
      it.picked.forEach(function (ti, pos) {
        h += '<button class="tile on" data-act="tuntile" data-i="' + pos + '"' + (asking ? '' : ' disabled') + '>' + esc(it.tiles[ti]) + '</button>';
      });
      h += '</div>';
      if (asking) {
        h += '<div class="tiles' + (it.byLetters ? ' letters' : '') + '">';
        it.tiles.forEach(function (t, i) {
          h += '<button class="tile' + (it.picked.indexOf(i) !== -1 ? ' used' : '') + '" data-act="ttile" data-i="' + i + '">' + esc(t) + '</button>';
        });
        h += '</div><div class="stack" style="margin-top:14px"><button class="btn primary" data-act="tcheck">Проверить</button>' +
          '<button class="btn ghost small" data-act="tidk">Не знаю</button></div></div>';
      } else {
        h += resultBlock(it) + '</div>';
      }
    }

    if (!asking) h += '<button class="btn primary" data-act="tnext">Продолжить</button>';
    return h;
  }

  function summaryHero(title,sub,counts){
    return '<section class="panel finish-hero"><div class="finish-symbol">'+uiIcon('check')+'</div><div class="eyebrow">ТРЕНИРОВКА ЗАВЕРШЕНА</div><h2>'+esc(title)+'</h2><p class="muted small">'+esc(sub)+'</p><div class="finish-counts">'+counts.map(function(x){return '<div><strong>'+x[0]+'</strong><span>'+esc(x[1])+'</span></div>';}).join('')+'</div></section>';
  }
  function summaryError(it){
    var r=it.result||{},ans=it.answer||(it.card&&it.card.en)||'',left=it.task||it.dialogue?it.ru:it.store==='drills'?(it.q||it.ru||''):(it.ru||it.q||(it.card&&it.card.ru)||'');
    var full=it.kind==='choice'&&it.q&&it.q.indexOf('___')>=0?it.q.replace('___',ans==='—'?'':ans):ans;
    var english=/[A-Za-z]/.test(full)&&!/[А-Яа-яЁё]/.test(full);
    var topic=r.coach&&r.coach.exercise.topic||coachTopic(it,it.diag),def=COACH_TOPICS[topic];
    var lines=uniqueExplanations(it.why,it.diag);
    if(def)lines=lines.filter(function(x){return norm(x)!==norm(def.rule);});
    var tip=it.task?generatedSpeechTip(it.task):it.card&&canon(ans)===canon(it.card.en||'')?it.card.recommendation:null;
    var h='<article class="panel summary-error"><div class="coach-kicker">'+(r.close?'ПРОВЕРИМ НАПИСАНИЕ':'ПОВТОРИМ')+'</div>'+(left?'<p class="coach-translation">'+esc(left)+'</p>':'');
    h+='<div class="line"><div class="summary-answer">'+(english?tappableWords(full):esc(full))+'</div>'+(english?speakBtn(full):'')+'</div>';
    h+='<div class="summary-given"><span>Твой ответ</span><b>'+esc(it.pairReview?'Была ошибка при выборе пары':r.given||'Ответ не введён')+'</b></div>';
    h+='<div class="coach-explain summary-explain"><h3>'+esc(def?def.title:'Разбор')+'</h3>';
    if(def)h+='<p>'+esc(def.rule)+'</p>';
    lines.slice(0,3).forEach(function(x){h+='<p>'+escBr(x)+'</p>';});
    if(!def&&!lines.length)h+='<p>Сравни свой ответ с образцом и попробуй снова.</p>';
    if(def){var ex=COACH_COMPARE[topic]||[];if(ex.length)h+='<div class="summary-compare"><b>Сравни</b>'+ex.slice(0,2).map(function(x){return '<div>'+tappableWords(x[0])+'<div class="small muted">'+esc(x[1])+'</div></div>';}).join('')+'</div>';}
    h+='</div>';
    if(tip)h+=naturalHTML({recommendation:tip});
    return h+'</article>';
  }
  function tdoneHTML() {
    var a=trainingTotals(ts.stats),review=ts.wrong.concat(ts.near||[]),pairs=ts.kind==='pairs';
    var h=summaryHero((pairs?'Найдено пар: ':'Выполнено заданий: ')+a.total,review.length?'Ошибки — часть обучения. Закрепим то, что пока трудно.':'Хорошая работа! Продолжай в своём темпе.',[[a.correct,'Без подсказки'],[a.close,'Почти / с подсказкой'],[a.wrong,'На повторение']]);
    h+='<div class="stack finish-actions">'+(review.length?'<button class="btn primary" data-act="tretry">Закрепить ошибки · '+review.length+'</button><button class="btn" data-act="continue">Продолжить обучение '+uiIcon('arrow')+'</button>':'<button class="btn primary" data-act="continue">Продолжить обучение '+uiIcon('arrow')+'</button>')+'</div>';
    if(review.length){h+='<div class="section-heading"><h2>Над чем поработать</h2></div>';review.forEach(function(it){h+=summaryError(it);});}
    h+='<div class="stack"><button class="btn ghost" data-act="tstart" data-kind="'+esc(ts.kind)+'" data-ch="'+esc(ts.ch||'')+'">Новая тренировка этого типа</button><button class="btn ghost" data-act="'+(String(ts.ch||'').indexOf('words:')===0?'words':'train')+'">'+(String(ts.ch||'').indexOf('words:')===0?'К словам':'В меню тренажёров')+'</button><button class="btn ghost small" data-act="plan">К плану дня</button></div>';
    return h;
  }

  function afterTsessionRender() {
    var it = ts && ts.items[0];
    if (!it) return;
    var inp = document.getElementById('tans');
    if (inp) setTimeout(function () { inp.focus(); }, 60);
    if (!settings.quiet&&it.autoSpeak&&ts.step==='ask')setTimeout(function(){if(!settings.quiet&&view==='tsession'&&ts&&ts.items[0]===it&&ts.step==='ask')speak(it.speak);},200);
  }

  /* ---------- события ---------- */
  root.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    switch (act) {
      case 'start': startSession(); break;
      case 'continue': continueLesson(); break;
      case 'personal': view='personal';personalDraft=null;personalNotice='';pendingKey=null;render();break;
      case 'personal-focus': bringBack(el.getAttribute('data-id'));break;
      case 'personal-create': preparePersonal();break;
      case 'personal-cancel': personalDraft=null;pendingKey=null;personalNotice='';render();break;
      case 'personal-pending': savePending();break;
      case 'personal-resolve': resolvePending(el.getAttribute('data-id'));break;
      case 'personal-practice': practicePersonal();break;
      case 'personal-single': practicePersonal(el.getAttribute('data-id'));break;
      case 'coach-pick': coachPick(parseInt(el.getAttribute('data-i'),10)); break;
      case 'coach-finish': coachFinish(); break;
      case 'word-gloss': openWordGloss(el.getAttribute('data-word'),el.getAttribute('data-context'),parseInt(el.getAttribute('data-token'),10)); break;
      case 'word-range': selectGlossRange(parseInt(el.getAttribute('data-i'),10)); break;
      case 'gloss-save': saveGloss(el.getAttribute('data-id')); break;
      case 'gloss-pending': saveGlossPending(); break;
      case 'word-close': closeWordGloss(); break;
      case 'daily-review': startSession('review'); break;
      case 'daily-fresh': startSession('fresh'); break;
      case 'word-scope': vocabularyScope=el.getAttribute('data-scope')||'all'; render(); break;
      case 'family-open': vocabularyScope='family:'+el.getAttribute('data-family');view='words';session=null;ts=null;render();break;
      case 'word-learn': startVocabulary(el.getAttribute('data-mode')); break;
      case 'word-quiz': startTraining(el.getAttribute('data-kind'),'words:'+vocabularyScope); break;
      case 'pack-learn': startSession('pack',el.getAttribute('data-packid')); break;
      case 'plan': case 'skills': case 'dialogues': case 'journal': case 'phone': case 'sentences': case 'words': case 'grammar': view=act; session=null; ts=null; render(); break;
      case 'extra':
        state.extra[today()] = (state.extra[today()] || 0) + 10;
        saveJSON(LS.progress, state);
        render();
        break;
      case 'home': view = 'home'; session = null; ts = null; render(); break;
      case 'train': view = 'train'; ts = null; render(); break;
      case 'report': view = 'report'; render(); break;
      case 'copyreport': copyReport(); break;
      case 'tstart': startTraining(el.getAttribute('data-kind'), el.getAttribute('data-ch')); break;
      case 'tpick': tPick(parseInt(el.getAttribute('data-i'), 10)); break;
      case 'ttile': tTile(parseInt(el.getAttribute('data-i'), 10)); break;
      case 'tuntile': tUntile(parseInt(el.getAttribute('data-i'), 10)); break;
      case 'tcheck': tCheckBuild(); break;
      case 'tidk': tGiveUp(); break;
      case 'tnext': tNext(); break;
      case 'tretry': tRetry(); break;
      case 'tpair': tPair(el.getAttribute('data-side'), el.getAttribute('data-id')); break;
      case 'library': view = 'library'; render(); break;
      case 'settings': view = 'settings'; render(); break;
      case 'reveal': session.step = 'result'; render(); break;
      case 'rate': rate(el.getAttribute('data-rating')); break;
      case 'idk': session.step = 'result'; var skipped=session.queue[0]; session.result = { status: 'skip', given: '', diag: { issues: [wordIssue(skipped.card)] } }; prepareCoach(session.result,skipped,session.result.diag.issues); render(); break;
      case 'speak': speak(el.getAttribute('data-text')); break;
      case 'slow': speak(el.getAttribute('data-text'), 0.6); break;
      case 'say': startListening(el.getAttribute('data-text')); break;
      case 'quiet-toggle': toggleQuiet();break;
      case 'silent-build': beginSilent('build');break;
      case 'silent-type': beginSilent('type');break;
      case 'silent-pick': silentPick(parseInt(el.getAttribute('data-i'),10),false);break;
      case 'silent-remove': silentPick(parseInt(el.getAttribute('data-i'),10),true);break;
      case 'silent-check': silentCheck();break;
      case 'listen-to-type': if(view==='session'&&session&&session.step==='ask'&&session.queue[0].mode==='listen'){session.queue[0].mode='type';session.queue[0].silent='type';render();}break;
      case 'silent-switch': if(view==='session'&&session&&session.step==='ask'&&session.queue[0].mode==='silentBuild'){session.queue[0].mode='type';session.queue[0].silent='type';render();}break;
      case 'export': exportProgress(); break;
      case 'backup-text': showBackupText(); break;
      case 'backup-copy': copyBackupText(); break;
      case 'backup-undo': restoreBeforeImport(); break;
      case 'reload':
        Promise.all([loadCards(), loadDrills(),loadLexicon()]).then(function (data) {
          baseCards = data[0].cards; meta = data[0]; drillData = data[1];setLexicon(data[2]);
          toast('Карточек: ' + cards.length + ' · упражнений: ' + drillData.drills.length); render();
        }).catch(function () { toast('Нет связи — остались старые карточки'); });
        break;
      case 'reset':
        if (window.confirm('Сбросить весь прогресс? Это нельзя отменить.')) {
          var kept=state.personal, pending=state.pending, seq=state.personalSeq;
          state = normalizeState(null);state.personal=kept;state.pending=pending;state.personalSeq=seq;resetTracking();refreshStudyCards();
          saveJSON(LS.progress, state);
          toast('Прогресс сброшен');
          render();
        }
        break;
    }
  });

  root.addEventListener('submit', function (e) {
    if(e.target.closest('[data-form="backup-import"]')){e.preventDefault();var t=document.getElementById('backup-input');if(t)applyBackup(t.value);return;}
    if(e.target.closest('[data-form="gloss-add"]')){e.preventDefault();addGlossTranslation();return;}
    if(e.target.closest('[data-form="personal-search"]')){e.preventDefault();personalQuery=document.getElementById('personal-q').value.trim().slice(0,240);personalDraft=null;personalNotice='';pendingKey=null;render();return;}
    if(e.target.closest('[data-form="personal-add"]')){e.preventDefault();submitPersonal();return;}
    if(e.target.closest('[data-form="journal"]')){e.preventDefault();var live=document.getElementById('journal-live').checked;var mins=Math.max(0,Math.min(180,Math.round(Number(document.getElementById('journal-min').value)||0)));state.journal[today()]={live:live,minutes:live?mins:0,note:document.getElementById('journal-note').value.slice(0,1500)};saveState();toast('Запись сохранена');render();return;}
    var tform = e.target.closest('[data-form="tanswer"]');
    if (tform) { e.preventDefault(); tTypeSubmit(document.getElementById('tans').value); return; }
    var form = e.target.closest('[data-form="answer"]');
    if (!form) return;
    e.preventDefault();
    submitAnswer(document.getElementById('ans').value);
  });

  root.addEventListener('input', function (e) {
    if (e.target.id === 'lib-q') {
      libQuery = e.target.value;
      var pos = e.target.selectionStart;
      render();
      var inp = document.getElementById('lib-q');
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (err) { /* ok */ } }
    } else if (e.target.id === 'set-rate') {
      settings.rate = parseFloat(e.target.value);
      saveJSON(LS.settings, settings);
      var v = document.getElementById('rate-val');
      if (v) v.textContent = settings.rate.toFixed(2);
    }
  });

  root.addEventListener('change', function (e) {
    if (e.target.id === 'set-new') {
      settings.newPerDay = parseInt(e.target.value, 10);
      saveJSON(LS.settings, settings);
      toast('Сохранено');
    } else if (e.target.getAttribute && e.target.getAttribute('data-pack')) {
      settings.packs[e.target.getAttribute('data-pack')] = e.target.checked;
      saveJSON(LS.settings, settings);
      toast(e.target.checked ? 'Пакет включён' : 'Пакет выключен');
    } else if (e.target.id === 'imp') {
      importProgress(e.target.files && e.target.files[0]);
    }
  });

  /* ---------- распознавание речи ---------- */
  function startListening(target) {
    var out = document.getElementById('say-result');
    if (!SR||settings.quiet) return;
    var rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    if (out) out.textContent = '🎙 Говори…';
    rec.onresult = function (ev) {
      var alts = Array.prototype.map.call(ev.results[0], function (a) { return a.transcript; });
      var best = alts[0], bestDiff = wordDiff(target, alts[0]);
      alts.forEach(function (a) { var d = wordDiff(target, a); if (d.score > bestDiff.score) { best = a; bestDiff = d; } });
      if (!out) return;
      out.textContent = bestDiff.exact
        ? '✅ Фраза распознана верно: «' + best + '»'
        : 'Услышал: «' + best + '». ' + (bestDiff.missing.length ? 'Не расслышал: ' + bestDiff.missing.join(', ') + '. ' : '') +
          (bestDiff.extra.length ? 'Лишние слова: ' + bestDiff.extra.join(', ') + '. ' : '') +
          (!bestDiff.missing.length && !bestDiff.extra.length ? 'Проверь порядок слов. ' : '') + 'Попробуй ещё раз.';
    };
    rec.onerror = function (ev) {
      if (out) out.textContent = ev.error === 'not-allowed' ? 'Нет доступа к микрофону — разреши в настройках сайта.' : 'Не получилось распознать (' + ev.error + ').';
    };
    try { rec.start(); } catch (err) { if (out) out.textContent = 'Микрофон занят, попробуй ещё раз.'; }
  }

  /* ---------- экспорт / импорт ---------- */
  function backupText(){
    flushEngagement(Date.now(),false);
    return JSON.stringify(buildBackup(state,settings),null,1);
  }
  function exportProgress() {
    var blob = new Blob([backupText()], {type:'application/json'}),a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download='english-trainer-progress-'+today()+'.json';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(function(){URL.revokeObjectURL(a.href);},3000);
    toast('Запрошено сохранение файла. Проверь папку загрузок.');
  }
  function showBackupText(){
    var old=document.getElementById('backup-panel');if(old){old.remove();return;}
    root.insertAdjacentHTML('beforeend','<section id="backup-panel" class="panel"><h2>Перенос между устройствами</h2><p class="small muted">Скопируй JSON в безопасное место. Он содержит личный словарь и историю; не публикуй его.</p><textarea id="backup-output" readonly rows="5"></textarea><button class="btn" data-act="backup-copy">Скопировать копию</button><form data-form="backup-import"><label class="field" for="backup-input">Вставь JSON с другого устройства</label><textarea id="backup-input" rows="5" required></textarea><button type="submit" class="btn primary">Проверить и импортировать</button></form></section>');
    document.getElementById('backup-output').value=backupText();
    document.getElementById('backup-panel').scrollIntoView({block:'start'});
  }
  function copyBackupText(){
    var t=document.getElementById('backup-output');if(!t)return;
    function fallback(){t.focus();t.select();try{if(document.execCommand('copy')){toast('Копия скопирована');return;}}catch(e){}toast('Выдели и скопируй текст вручную');}
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t.value).then(function(){toast('Копия скопирована');},fallback);else fallback();
  }
  function applyBackup(raw){
    var next;try{next=parseBackup(raw,settings);}catch(e){toast('Копия не подходит. Прежний прогресс сохранён.');return false;}
    var count=Object.keys(next.state.cards).length;
    if(!window.confirm('Импортировать '+count+' записей прогресса? Текущая копия останется доступна для восстановления.'))return false;
    flushEngagement(Date.now(),false);
    var previous=buildBackup(state,settings),oldState=JSON.stringify(state),oldSettings=JSON.stringify(settings);
    try{
      localStorage.setItem(LS.beforeImport,JSON.stringify(previous));
      localStorage.setItem(LS.progress,JSON.stringify(next.state));
      localStorage.setItem(LS.settings,JSON.stringify(next.settings));
    }catch(e){
      try{localStorage.setItem(LS.progress,oldState);localStorage.setItem(LS.settings,oldSettings);}catch(err){}
      toast('Не удалось записать копию. Не удаляй исходный файл.');return false;
    }
    state=next.state;settings=next.settings;view='home';session=null;ts=null;
    resetTracking();refreshStudyCards();render();toast('Прогресс и настройки загружены');return true;
  }
  function restoreBeforeImport(){
    var previous=loadJSON(LS.beforeImport,null);if(previous)applyBackup(JSON.stringify(previous));
    else toast('Предыдущей копии нет');
  }
  function importProgress(file){
    if(!file)return;
    if(file.size>BACKUP_MAX){toast('Файл слишком большой');return;}
    var reader=new FileReader();reader.onload=function(){applyBackup(String(reader.result));};
    reader.onerror=function(){toast('Не удалось прочитать файл');};reader.readAsText(file);
  }

  /* ---------- запуск ---------- */
  initTracking();
  loadDrills().then(function (d) { drillData = d; if (view === 'train'||view==='grammar') render(); });
  loadCards()
    .then(function (data) { baseCards=data.cards; refreshStudyCards(); meta = data; render(); return loadLexicon(); })
    .then(function(d){if(d){setLexicon(d);if(view==='home'||view==='library'||view==='personal'||view==='words')render();}})
    .catch(function () {
      root.innerHTML = '<div class="panel center"><h2>Нет карточек</h2><p class="muted">Не удалось загрузить cards.json. Открой приложение с интернетом один раз.</p></div>';
    });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(function(reg){return reg.update();}).catch(function () { /* офлайн-режим необязателен */ }); });
  }
})();
