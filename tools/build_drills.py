# -*- coding: utf-8 -*-
"""Генерирует drills.json — банк упражнений по правилам учебника.
Запуск: python3 -I tools/build_drills.py drills.json
Новые упражнения добавляй в списки ниже (id не менять!) и пересобирай.
Типы: choice (выбери вариант), build (собери предложение из слов), type (напиши сам).
mine=True — упражнение построено на реальной ошибке Сергея.
"""
import json, sys, re

D = []
_n = {}

def add(ch, typ, **kw):
    _n[ch] = _n.get(ch, 0) + 1
    d = {"id": "d%02d-%02d" % (ch, _n[ch]), "ch": ch, "type": typ}
    d.update(kw)
    D.append(d)

def C(ch, q, options, answer, why, mine=False, prompt=None, cat="rule"):
    # cat: rule — нарушено правило (глава ch); spell — ошибка в написании слова; word — выбор не того слова
    add(ch, "choice", q=q, options=options, answer=answer, why=why, mine=mine, cat=cat, **({"prompt": prompt} if prompt else {}))

def B(ch, ru, answer, extra, why, mine=False):
    add(ch, "build", ru=ru, answer=answer, extra=extra, why=why, mine=mine, cat="rule")

def T(ch, ru, answer, alts, why, mine=False, prompt=None):
    add(ch, "type", ru=ru, answer=answer, alts=alts, why=why, mine=mine, cat="rule", **({"prompt": prompt} if prompt else {}))

# ---------------- 1. Предложение и глагол ----------------
C(1, "My program ___ beautiful.", ["is", "are", "am", "be"], "is",
  "Один предмет (program): is. Глагол «быть» в английском обязателен, даже когда по-русски его нет.")
C(1, "I ___ a seller.", ["am", "is", "are", "be"], "am", "С I в настоящем времени глагол be имеет форму am: I am / I'm.")
C(1, "Sellers ___ busy.", ["are", "is", "am", "be"], "are", "Много предметов или людей (sellers): are.")
C(1, "Выбери верное предложение.",
  ["The software is beautiful.", "The software beautiful.", "The software be beautiful.", "The software are beautiful."],
  "The software is beautiful.", "Без глагола предложения нет: нужен is.", prompt="Какое предложение верное?")
T(1, "Я готовлю и ем.", "I cook and eat", ["I cook and eat."],
  "Два глагола подряд соединяем словом and: I cook and eat. Ошибка из занятия: «I cook eat».", mine=True,
  prompt="Исправь ошибку в «I cook eat»")
B(1, "Я проверяю продажи.", "I check sales", ["checks", "am"], "В обычном утверждении: подлежащее + сказуемое + дополнение. I check sales.")
C(1, "My software ___ all sales. (показывает)", ["shows", "makes", "does", "is"], "shows",
  "«Показывает» = shows. Делать (make) здесь не подходит по смыслу. Ошибка из занятия: «My software make it all».", mine=True)
C(1, "Какое предложение верное?",
  ["I'm working on software right now.", "I make now is software.", "I working now software.", "I am work now is software."],
  "I'm working on software right now.", "Для действия сейчас: I am + working. Здесь нужен am, а дополнительный is не нужен.", mine=True)

# ---------------- 2. Present Simple ----------------
C(2, "She ___ the app every day.", ["uses", "use", "using", "is use"], "uses", "she + привычка: к глаголу добавляем -s.")
C(2, "My software ___ sellers.", ["helps", "help", "helping", "to help"], "helps", "software = один предмет (it): help → helps.")
C(2, "I ___ sales every morning.", ["check", "checks", "am check", "checking"], "check", "С I глагол без изменений. every morning = привычка.")
C(2, "He ___ small bugs.", ["fixes", "fix", "fixs", "fixies"], "fixes", "Глагол на -x: добавляем -es.")
C(2, "She ___ English.", ["studies", "studys", "studyes", "study"], "studies", "Согласная + y: y меняем на ies.")
C(2, "My program ___ a lot of data.", ["has", "have", "haves", "is have"], "has", "have → has для he / she / it.")
T(2, "Я пользуюсь этим каждый день.", "I use it every day",
  ["I use this every day", "I use it daily", "I use this daily", "I use it every day."],
  "Привычка (every day): Present Simple, без -ing и без I'm.")
B(2, "Моя программа помогает продавцам.", "My software helps sellers", ["help", "is"],
  "software = it → helps; продавцов много → sellers.", mine=True)
C(2, "Какое предложение верное?", ["My software helps sellers.", "My software help sellers.", "My software helps seller.", "My software is help sellers."],
  "My software helps sellers.", "helps (с -s) и sellers (много продавцов).", mine=True)
C(2, "Do you ___ the app every day?", ["use", "uses", "using", "used"], "use", "После do глагол без -s.")

# ---------------- 3. Present Continuous ----------------
C(3, "Right now I ___ on the dictionary.", ["am working", "work", "working", "works"], "am working",
  "right now = прямо сейчас: am + working.")
C(3, "She ___ breakfast right now.", ["is cooking", "cooks", "cooking", "cook"], "is cooking", "she → is; прямо сейчас → -ing.")
C(3, "Как сказать о постоянной привычке?", ["I use it every day.", "I'm use it every day.", "I using it every day.", "I'm using it every day."],
  "I use it every day.", "every day = привычка. I'm + простой глагол всегда ошибка. Ошибка из занятия: «I'm use this every day».", mine=True)
C(3, "Какое предложение верное?", ["I'm working today.", "I working today.", "I am work today.", "I'm work today."],
  "I'm working today.", "Перед -ing нужен am / I'm. Ошибка из занятия: «I working today».", mine=True)
C(3, "make → ___ (добавь -ing)", ["making", "makeing", "makking", "maks"], "making", "Немое e на конце убираем: make → making.")
C(3, "run → ___", ["running", "runing", "runeing", "runs"], "running", "В run ударный слог заканчивается на одну гласную и одну согласную: run → running.")
C(3, "I ___ this app. (нравится)", ["like", "am liking", "'m like", "likeing"], "like",
  "like, want, need, know обычно без -ing.")
B(3, "Сейчас я работаю над словарём.", "Right now I'm working on a dictionary", ["work", "am"],
  "I'm + working; над = on; словарь один → a dictionary.")
T(3, "Я сейчас делаю словарь.", "I'm making a dictionary now",
  ["I am making a dictionary now", "I'm making a dictionary right now", "I am making a dictionary right now",
   "Now I'm making a dictionary", "Right now I'm making a dictionary", "Now I am making a dictionary", "Right now I am making a dictionary"],
  "Прямо сейчас: am + making; словарь один: a dictionary.")

# ---------------- 4. Past Simple ----------------
C(4, "Yesterday I ___ on the app.", ["worked", "work", "am work", "was work"], "worked", "yesterday = прошлое: work + ed.")
C(4, "Yesterday my day ___ normal.", ["was", "is", "were", "be"], "was", "Прошлое от «быть»: was (I, he, she, it) / were (we, you, they).")
C(4, "Today I ___ small bugs. (уже сделано)", ["fixed", "fix", "fixing", "fixs"], "fixed", "Действие закончилось: fix + ed.")
C(4, "The sellers ___ busy yesterday.", ["were", "was", "are", "is"], "were", "Много людей, прошлое: were.")
C(4, "I ___ it last week. (use)", ["used", "useed", "uses", "using"], "used", "Глагол на -e: добавляем только -d.")
C(4, "Какое предложение верное?", ["My day was normal.", "My day is normal yesterday.", "My day were normal.", "My day was normally."],
  "My day was normal.", "Здесь описываем прошедший день: My day was normal. В настоящем My day is normal тоже возможно.", mine=True)
T(4, "Сегодня я исправил небольшие баги.", "Today I fixed small bugs",
  ["I fixed small bugs today", "Today I fixed small mistakes and bugs", "Today I fixed small bugs and mistakes", "I fixed small mistakes and bugs today",
   "Today I fixed some small bugs", "I fixed some small bugs today", "Today I fixed the small bugs", "I fixed the small bugs today"],
  "fixed (прошлое), I с большой буквы, лишних is нет. Ошибка из занятия: «Today i fix is small mistakes and bags».", mine=True)
C(4, "Ошибка в программе по-английски: ___", ["bug", "bag", "back", "big"], "bug",
  "bug = ошибка в программе, bag = сумка. Ловушка на слух (глава 11).", mine=True, cat="word")

# ---------------- 5. Будущее: will ----------------
C(5, "Today I ___ work as a taxi driver.", ["will", "wills", "am will", "will to"], "will", "will + глагол без изменений: I will work.")
C(5, "Tomorrow I ___ the dictionary.", ["will finish", "will finishes", "finish will", "am will finish"], "will finish",
  "tomorrow = будущее: will + глагол без -s.")
C(5, "He will ___ it tomorrow.", ["fix", "fixes", "fixed", "fixing"], "fix", "После will никогда нет -s, -ed, -ing.")
C(5, "I will = ?", ["I'll", "I'l", "Ill'", "I'am"], "I'll", "Сокращение: I will → I'll.")
B(5, "Завтра я буду работать.", "Tomorrow I will work", ["works", "am"], "tomorrow → will + work.")
T(5, "Я проверю продажи завтра.", "I will check sales tomorrow",
  ["I'll check sales tomorrow", "Tomorrow I will check sales", "Tomorrow I'll check sales", "I will check the sales tomorrow",
   "I'll check the sales tomorrow", "Tomorrow I will check the sales", "Tomorrow I'll check the sales"],
  "will + check, без -s.")

# ---------------- 6. Вопросы ----------------
C(6, "___ you use the app every day?", ["Do", "Does", "Are", "Is"], "Do", "I / you / we / they: Do.")
C(6, "___ she usually work at 1 p.m.?", ["Does", "Do", "Is", "Did"], "Does", "he / she / it: Does.")
C(6, "Does it ___ profit?", ["show", "shows", "showing", "showed"], "show",
  "-s «переехало» в does, глагол без -s. Ошибка-ловушка из учебника.", mine=False)
C(6, "___ you fix the bug yesterday?", ["Did", "Do", "Does", "Are"], "Did", "Прошлое: Did + глагол без -ed.")
C(6, "Did you ___ it?", ["fix", "fixed", "fixes", "fixing"], "fix", "После did глагол в обычной форме.")
C(6, "___ the program beautiful?", ["Is", "Does", "Do", "Are"], "Is", "С глаголом «быть» меняем порядок: Is + предмет + ...?")
B(6, "Ты пользуешься этим каждый день?", "Do you use it every day", ["uses", "does"], "Do + you + глагол без -s.")
B(6, "Что ты делаешь утром?", "What do you do in the morning", ["does", "doing"], "Вопросительное слово + do + кто + глагол.")
T(6, "Почему ты работаешь?", "Why do you work", ["Why do you work?"],
  "Why + do + you + глагол.")

# ---------------- 7. Отрицание ----------------
C(7, "I ___ know.", ["don't", "doesn't", "am not", "not"], "don't", "I don't know = я не знаю. Ошибка из занятия: «I don't now» (now = сейчас, know = знать).", mine=True)
C(7, "She ___ use the app.", ["doesn't", "don't", "isn't", "not"], "doesn't", "he / she / it: doesn't + глагол без -s.")
C(7, "I ___ fix the bug yesterday.", ["didn't", "don't", "doesn't", "wasn't"], "didn't", "Прошлое: didn't + глагол без -ed.")
C(7, "The software ___ beautiful.", ["isn't", "doesn't", "don't", "not"], "isn't", "С глаголом «быть»: is + not = isn't.")
C(7, "I ___ work tomorrow. (отрицание с will)", ["won't", "don't", "didn't", "am not"], "won't", "Будущее отрицание: will not = won't.")
T(7, "Я не знаю.", "I don't know", ["I do not know", "I don't know."], "don't + know.", mine=True)

# ---------------- 8. Артикли ----------------
C(8, "I'm making ___ dictionary. (один из многих)", ["a", "an", "the", "—"], "a",
  "Один неконкретный словарь: a dictionary. Если речь об известном словаре, возможно the dictionary.", mine=True)
C(8, "It is ___ app. (одно из многих)", ["an", "a", "the", "—"], "an", "Один неконкретный предмет: an app (гласный звук). The app — конкретное известное приложение.")
C(8, "I found a bug. ___ bug is small.", ["The", "A", "An", "—"], "The", "Баг уже упоминали, он известен обоим: the.")
C(8, "I need ___ money. (деньги вообще, не конкретная сумма)", ["—", "a", "an", "the"], "—",
  "Money неисчисляемое: I need money. Если речь об известных деньгах, можно I need the money. A money в этом значении неверно.", mine=True)
C(8, "I check all ___ statistics. (конкретные данные)", ["the", "a", "an", "—"], "the",
  "Речь о конкретных данных: all the statistics. Без указания конкретного набора также возможно all statistics.", mine=True)
C(8, "I like ___ statistics. (вообще)", ["—", "the", "a", "an"], "—", "Говорим вообще: артикль не нужен.")
C(8, "He is ___ seller. (профессия)", ["a", "an", "the", "—"], "a", "Когда называем профессию, обычно a seller. The seller — конкретный продавец, о котором уже знают.")
C(8, "She works as ___ taxi driver.", ["a", "an", "the", "—"], "a", "Для профессии: as a taxi driver. The taxi driver может обозначать конкретного водителя, но здесь спрашивают о профессии.", mine=True)

# ---------------- 9. Сравнение ----------------
C(9, "The app is ___ than before. (cool; форма -er)", ["cooler", "more cool", "coolest", "most cool"], "cooler",
  "В этом упражнении тренируем обычную сравнительную форму cool → cooler.", mine=True)
C(9, "This chart is ___ than that one. (big)", ["bigger", "more big", "biggest", "bigger than"], "bigger", "big → bigger (согласную удваиваем).")
C(9, "This program is ___ than that one. (beautiful)", ["more beautiful", "beautifuler", "most beautiful", "beautifuller"],
  "more beautiful", "Длинное слово: more + слово.")
C(9, "good → ___", ["better", "gooder", "more good", "best"], "better", "Особая форма: good → better.")
C(9, "I like making software ___.", ["better", "good", "more good", "best"], "better", "Сделать лучше = better.")

# ---------------- 10. Полезные конструкции ----------------
C(10, "I like ___ software. (форма -ing)", ["making", "make", "to making", "makes"], "making", "Здесь тренируем like + -ing: making. Like to make тоже грамматически допустимо.")
C(10, "I want ___ add a new chart.", ["to", "—", "for", "-ing"], "to", "want + to + глагол.")
C(10, "I like it ___ it is convenient.", ["because", "because of", "why", "so"], "because", "because + целое предложение: потому что.")
C(10, "___ sales go down, I check all the statistics.", ["When", "Then", "What", "While of"], "When", "When = когда.")
C(10, "I check sales, stock, logistics, ___ ad spend.", ["and", "or if", "but also", "with"], "and", "Перед последним пунктом перечисления ставим and.")
C(10, "Ты сказал «Nice to meet you». Как ответить?", ["Nice to meet you too.", "See you too.", "Goodbye too.", "Thank you too."],
  "Nice to meet you too.", "See you = «до встречи» (прощание). При знакомстве: Nice to meet you. Ошибка из занятия: «See you too».", mine=True,
  prompt="Как ответить на «Nice to meet you»?")
T(10, "Мне это нравится, потому что это удобно.", "I like it because it is convenient",
  ["I like it because it's convenient", "I like it because it is convenient.", "I like this because it is convenient", "I like this because it's convenient"],
  "like + it + because + целое предложение.")
B(10, "Я хочу добавить новый график.", "I want to add a new chart", ["adding", "the"], "want + to + глагол без -ing.")
T(10, "Я готовлю сэндвичи на завтрак.", "I make sandwiches for breakfast",
  ["I cook sandwiches for breakfast", "For breakfast I make sandwiches", "For breakfast I cook sandwiches", "I make sandwiches for breakfast."],
  "На завтрак = for breakfast (не on). Ошибка из занятия: «I cook on breakfast».", mine=True)

# ---------------- 11. Предлоги и слова-ловушки ----------------
C(11, "Today I will work ___ a taxi driver.", ["as", "in", "on", "at"], "as",
  "As a taxi driver — в качестве водителя такси. In a taxi — находиться в такси; это не название профессии.", mine=True)
C(11, "I cook sandwiches ___ breakfast.", ["for", "on", "in", "at"], "for", "На завтрак / обед / ужин: for breakfast / lunch / dinner.", mine=True)
C(11, "Maybe at ___.", ["1 p.m.", "13 o'clock", "one hour", "on 13"], "1 p.m.",
  "o'clock говорим с 1–12. Для 13:00 естественнее 1 p.m. или 13:00.", mine=True, prompt="Как сказать «в час дня»?")
C(11, "I like the ___. (приложение на телефоне)", ["app", "software", "soft", "program of phone"], "app",
  "App — отдельное приложение на телефоне или компьютере. Software — программное обеспечение в более широком смысле.", cat="word")
C(11, "Imabu ___ shows sales. (выбери правильную форму слова software)", ["software", "softwares", "a software", "an software"], "software",
  "Software — неисчисляемое существительное: software или the software, но не a software и не softwares в этом значении.", cat="word")
C(11, "Как пишется «программа» (software)?", ["software", "softweare", "sowtware", "softwere"], "software", "soft + ware. Ошибка из занятия: «softweare».", mine=True, cat="spell")
C(11, "Как пишется «красивый»?", ["beautiful", "beautifull", "beutiful", "beatiful"], "beautiful", "В конце одна l: beautiful. Ошибка из занятия: «beautifull».", mine=True, cat="spell")
C(11, "Как пишется «сегодня»?", ["today", "tooday", "todai", "to day"], "today", "Одно o в середине. Ошибка из занятия: «tooday».", mine=True, cat="spell")
C(11, "I don't ___ the answer. (я не знаю)", ["know", "now", "no", "knew"], "know",
  "know = знать (k не читается). now = сейчас. Ловушка на слух. Ошибка из занятия: «I don't now».", mine=True, cat="word")
C(11, "I'm making ___. (английский словарь)", ["an English dictionary", "dictionary of English", "dictionary English", "a English dictionary"],
  "an English dictionary", "Определение ставим перед словом: English dictionary. English начинается с гласного звука: an.", mine=True,
  prompt="Как сказать «английский словарь»?")

# ---------------- 10. Количество, указательные слова и часть группы ----------------
C(10, "My software shows ___. (всё это)", ["all this","this all","all of these","of all this"], "all this", "All this и all of this — всё это. All стоит перед this в этой конструкции.", mine=True)
T(10, "Моя программа показывает всё это.", "My software shows all of this.", ["My software shows all this.","My software shows all of it.","My program shows all this.","My program shows all of this.","My program shows all of it.","My software shows everything.","My program shows everything."], "All this / all of this — оба варианта верны. All of it — всё это целиком, если речь о ранее упомянутом.", mine=True)
C(10, "I know ___. (некоторых из них)", ["some of them","some them","some of they","some they"], "some of them", "Some of + them — некоторые из них. После of личное местоимение имеет объектную форму.", mine=True)
C(10, "___ are ready. (мы все)", ["All of us","All of we","All us","All of I"], "All of us", "All of us — мы все. Также We are all ready.", mine=True)
T(10, "Мы оба готовы.", "Both of us are ready.", ["We are both ready.","We're both ready.","We both are ready."], "Both of us / we are both — мы оба.", mine=True)
C(10, "I need ___. (все эти книги)", ["all these books","all this books","all of this books","these all books"], "all these books", "These — множественное число. All these books и all of these books оба правильны.", mine=True)
C(10, "I like ___. (некоторые из этих песен)", ["some of these songs","some of songs","some this songs","some of this songs"], "some of these songs", "Some of + these songs — некоторые из этой конкретной группы.", mine=True)
T(10, "Большинство из них работают (обычно, не обязательно сейчас).", "Most of them work.", [], "Most of them — большинство из них. Present Simple: work.", mine=True)
C(10, "___ of them is mine. (ни один из них)", ["None","Both","All","Most"], "None", "None of them — ни один из них. Здесь подразумевается ни один предмет.", mine=True)
C(10, "___ of these phones is mine. (один)", ["One","All","Both","Many"], "One", "One of + these phones — один из этих телефонов. One is — единственное число.", mine=True)
C(10, "I like ___ people. (некоторых людей вообще)", ["some","some of","some of the","all of"], "some", "Some people — некоторая неопределённая группа. Some of the people — часть конкретной группы.", mine=True)
T(10, "Половина из них здесь.", "Half of them are here.", [], "Half of them — половина из них.", mine=True)
C(10, "___ of them has a ticket. (каждый из них)", ["Each","Both","All","Many"], "Each", "Each of them — каждый из них. Each в роли подлежащего обычно требует глагол единственного числа.", mine=True)
C(10, "___ are my keys. (эти, рядом)", ["These","This","That","It"], "These", "These — множественное число и близкий объект; those — множественное число и более далёкий объект.", mine=True)
C(10, "___ is my bag. (та, вдали)", ["That","These","Those","They"], "That", "That — один объект вдали; those — несколько объектов вдали.", mine=True)

out = sys.argv[1] if len(sys.argv) > 1 else "drills.json"
chapters = {
    1: "Предложение и глагол", 2: "Present Simple", 3: "Present Continuous", 4: "Past Simple", 5: "Будущее: will",
    6: "Вопросы", 7: "Отрицание", 8: "Артикли", 9: "Сравнение", 10: "Полезные конструкции", 11: "Предлоги и слова-ловушки",
}
ids = set()
for d in D:
    assert d["id"] not in ids, d["id"]
    ids.add(d["id"])
    if d["type"] == "choice":
        assert d["answer"] in d["options"], (d["id"], d["answer"])
        assert len(set(d["options"])) == len(d["options"]), (d["id"], "dup options")
        assert 2 <= len(d["options"]) <= 4
    if d["type"] == "build":
        assert len(d["answer"].split()) >= 3, d["id"]
json.dump({"version": 1, "updated": "2026-12-03", "chapters": {str(k): v for k, v in chapters.items()}, "drills": D},
          open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
from collections import Counter
print(len(D), "упражнений", dict(Counter(d["ch"] for d in D)), dict(Counter(d["type"] for d in D)))
