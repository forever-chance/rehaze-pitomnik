/*!
 * Питомник — рождественский тамагочи для rehaze.ru (тестовая сборка).
 *
 * Подключение: одна строка в «HTML низ» форума:
 *   <script src="https://cdn.jsdelivr.net/gh/forever-chance/rehaze-pitomnik@<версия>/pitomnik.js"></script>
 * Виджет появляется в любом посте, где написана метка:
 *   {{pitomnik:minutes}}  одна минута = одни сутки (отладка)
 *   {{pitomnik:days}}     сутки по Москве, как в игре
 *
 * Всё рисуется внутри Shadow DOM, поэтому стили форума виджет не трогают и наоборот.
 * Состояние хранится в личном хранилище форума (api.php storage), у каждого игрока своё.
 */
(function () {
  "use strict";
  if (window.__pitomnikLoaded) return;
  window.__pitomnikLoaded = true;

  var SCRIPT = document.currentScript;
  var BASE = SCRIPT && SCRIPT.src ? SCRIPT.src.replace(/[^/?#]*([?#].*)?$/, "") : "./";
  var MARK = /\{\{\s*pitomnik\s*:\s*(minutes|days)\s*\}\}/i;

  /* ---------- Настройки игры ---------- */
  var LAST_DAY = 31;
  // Официальный старт: 1 декабря 00:00 по Москве. Звери, заведённые раньше (тестовые),
  // в этот момент обнуляются: хозяин выбирает, оставить зверя или взять другого.
  var LAUNCH = +(window.PITOMNIK_LAUNCH || Date.UTC(2026, 10, 30, 21, 0, 0));
  var MINUTE_DAY_MS = 60000;
  // Финал (зверь наряжается и приносит подарок) — 31 декабря в 17:00 по Москве.
  // С полуночи до 17:00 31-го прогресс заморожен на итогах 30-го: беглеца ещё можно приманить постом,
  // остальным кормить и развлекать не нужно, а игрушки из достижений работают без лимита.
  var FINAL_AT = +(window.PITOMNIK_FINAL_AT || Date.UTC(2026, 11, 31, 14, 0, 0));
  var FREEZE_FROM = FINAL_AT - 17 * 3600000; // 31 декабря 00:00 по Москве
  // После старта дни считаются от 1 декабря у всех: поздний игрок начинает сразу с текущего дня.
  // Взять зверя можно до CLOSE_DAY декабря включительно.
  var CLOSE_DAY = 13;
  function launchDay() { return mskDayIndex(LAUNCH); }
  function calDay() { return mskDayIndex(Date.now()) - launchDay() + 1; }
  function adoptClosed(mode) { return mode === "days" && Date.now() >= LAUNCH && calDay() > CLOSE_DAY; }
  var MSK_OFFSET_MS = 3 * 3600000; // Москва: UTC+3 круглый год
  var CODES = { mys: "thought", zay: "claim", pst: "post", igr: "play" };
  var STALE = "old";
  // Где скрипт ищет каждое действие (суточная версия, настоящие ссылки)
  var SOURCES = {
    claimTopic: "44",                                  // тема заявок «разыскиваются»
    postForums: { "8": "House of wax", "9": "Ghost ship" },
    thoughtForum: "10",                                // Happy death day
    gameForum: "11"                                    // Truth or dare
  };
  // Раскладка на широком посте: "c" — колонка зверя по центру, журнал и соседи справа;
  // 2 — две колонки рядом; 1 — всегда одна колонка. Переопределить: window.PITOMNIK_LAYOUT = 1;
  var WIDE_LAYOUT = "c";
  var WIDE_FROM = { c: 900, 2: 820, 3: 940 }; // ширина поста, с которой включаются колонки
  // Общая таблица (Google Apps Script, см. apps-script/Code.gs). Адрес можно задать здесь
  // или в «HTML низ» строкой window.PITOMNIK_SHARED_URL = "…" до подключения скрипта. Пусто — таблица выключена.
  var SHARED_URL = "";
  var KIND_LABEL = { post: "игровой пост", claim: "заявка", thought: "мысль", play: "игра" };
  var FOOD = {
    thought: { label: "мысль", days: 1 },
    claim: { label: "заявка", days: 2 },
    post: { label: "игровой пост", days: 3 }
  };
  var PETS = {
    cat: {
      name: "Йольский кот", petted: "Мурчит и щурится", playing: "Гоняет клубок",
      idle: { normal: "Чинно сидит в шарфе", idle1: "Проверяет носки: у кого нет обновок", idle2: "Сбивает шар с ёлки", idle3: "Охотится за солнечным зайчиком" },
      short: { idle1: "носки", idle2: "ёлка", idle3: "зайчик" }, shift: 0,
      quirk: "Ласковый кусь", quirkPic: true // картинка: sprites/<зверь>/quirk.webp
    },
    yeti: {
      name: "Йети", petted: "Жмурится от удовольствия", playing: "Кубарем катится с горки в снежном коме",
      idle: { normal: "Стоит и улыбается клыками", idle1: "Любуется своим следом", idle2: "Лепит снеговика, похожего на себя", idle3: "Ловит снежинки языком" },
      short: { idle1: "след", idle2: "снеговик", idle3: "снежинки" }, shift: 2,
      quirk: "Отряхнулся снегом прямо на вас", quirkPic: true
    },
    haber: {
      name: "Хабергайс", petted: "Жмурится и звенит колокольчиком", playing: "Играет с бумажным фонариком",
      idle: { normal: "Стоит и позвякивает колокольчиком", idle1: "Ухает на луну с забора", idle2: "Щёлкает челюстью, как кастаньетами", idle3: "Висит вниз головой на ветке" },
      short: { idle1: "луна", idle2: "челюсть", idle3: "ветка" }, shift: 1,
      quirk: "Хохочет так, что щёлкает челюстью", quirkPic: true
    },
    pig: {
      name: "Золотой поросёнок", petted: "Хрюкает от удовольствия", playing: "Ловит свой хвостик-завитушку",
      idle: { normal: "Стоит и позвякивает колокольчиком", idle1: "Любуется своим отражением на стене", idle2: "Пересчитывает карповую чешую, как монетки", idle3: "Валяется в снегу и оставляет золотой отпечаток" },
      short: { idle1: "отражение", idle2: "чешуя", idle3: "снег" }, shift: 3,
      quirk: "Требует чесать пузико", quirkPic: true
    },
    fox: {
      name: "Огненная лиса", petted: "Жмурится и метёт хвостом", playing: "Охотится на шишку с бубенцом",
      idle: { normal: "Сидит, хвост переливается сиянием", idle1: "Ныряет мордой в сугроб", idle2: "Гоняется за своим хвостом", idle3: "Метёт хвостом снег, и вверх летят искры" },
      short: { idle1: "сугроб", idle2: "хвост", idle3: "искры" }, shift: 4,
      quirk: "Чихнул искрами", quirkPic: true
    },
    goose: {
      name: "Рождественский гусь", petted: "Млеет и розовеет", playing: "Дерётся со своим отражением в луже",
      idle: { normal: "Стоит и подозрительно щурится", idle1: "Гордо носит в клюве яблоко", idle2: "Прячется в корзине от противня", idle3: "Катается на пузе по замёрзшей луже" },
      short: { idle1: "яблоко", idle2: "корзина", idle3: "лёд" }, shift: 5,
      quirk: "Щипок", quirkPic: true
    }
  };
  var KEYS = ["normal", "hungry", "lonely", "petted", "playing", "full", "bored", "sick", "sulk", "idle1", "idle2", "idle3", "final", "runaway"];
  var LABELS = { quirk: "причуда", normal: "обычный", hungry: "голоден", lonely: "одинок", petted: "поглажен", playing: "играет", full: "не лезет", bored: "скучает", sick: "болеет", sulk: "обиделся", final: "финал", runaway: "побег" };

  /* ---------- Мелочи ---------- */
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hash(str) { // cyrb53: короткий отпечаток текста, чтобы помнить «уже съеденное»
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function mskDayIndex(t) { return Math.floor((t + MSK_OFFSET_MS) / 86400000); }
  function sprite(pet, key) { return BASE + "sprites/" + pet + "/" + key + ".webp"; }
  // Картинки, которых пока нет (игрушки): запоминаем 404 и больше не просим
  var missing = {};
  function art(pet, key, fb) { var u = sprite(pet, key); return missing[u] && fb ? sprite(pet, fb) : u; }
  function watchArt(root) {
    root.querySelectorAll("img[data-art]").forEach(function (img) {
      if (img.__art) return;
      img.__art = true;
      img.addEventListener("error", function () {
        missing[img.getAttribute("src")] = true;
        var fb = img.getAttribute("data-fb");
        if (fb && fb !== img.getAttribute("src")) img.setAttribute("src", fb); else img.remove();
        if (img.__onfb) img.__onfb();
      });
    });
  }

  /* ---------- Сеть ---------- */
  // Все запросы к форуму и общей таблице идут по одному и не чаще раза в секунду,
  // сколько бы виджетов ни было на странице: форум не должен чувствовать питомник.
  var NET_GAP_MS = 1000, netLast = 0, netChain = Promise.resolve();
  function net(url, opts) {
    var run = function () {
      var wait = Math.max(0, netLast + NET_GAP_MS - Date.now());
      return new Promise(function (ok) { setTimeout(ok, wait); }).then(function () {
        netLast = Date.now();
        return fetch(url, opts);
      });
    };
    var p = netChain.then(run, run);
    netChain = p.then(function () {}, function () {});
    return p;
  }

  /* ---------- Хранилище ---------- */
  var Store = {
    key: function (mode) { return "pitomnik_" + mode + "_v2"; },
    onForum: function () { return typeof window.ForumAPITicket === "string" && window.UserID > 1; },
    load: function (mode) {
      var k = this.key(mode);
      if (!this.onForum()) {
        try { return Promise.resolve(JSON.parse(localStorage.getItem(k) || "null")); } catch (e) { return Promise.resolve(null); }
      }
      return net("/api.php?method=storage.get&key=" + encodeURIComponent(k), { credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var raw = j && j.response && j.response.storage && j.response.storage.data && j.response.storage.data[k];
          return raw ? JSON.parse(raw) : null;
        })
        .catch(function () { return null; });
    },
    save: function (mode, data) {
      var k = this.key(mode), v = JSON.stringify(data);
      if (!this.onForum()) { try { localStorage.setItem(k, v); } catch (e) { /* нет хранилища: живём в памяти */ } return Promise.resolve(true); }
      var body = new URLSearchParams({ method: "storage.set", token: window.ForumAPITicket, key: k, value: v });
      return net("/api.php", { method: "POST", body: body, credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (j) { return !!(j && j.response); })
        .catch(function () { return false; });
    },
    remove: function (mode) {
      var k = this.key(mode);
      if (!this.onForum()) { try { localStorage.removeItem(k); } catch (e) { /* ок */ } return Promise.resolve(true); }
      var body = new URLSearchParams({ method: "storage.delete", token: window.ForumAPITicket, key: k });
      return net("/api.php", { method: "POST", body: body, credentials: "same-origin" }).then(function () { return true; }).catch(function () { return false; });
    }
  };

  /* ---------- Общая таблица: публичный снимок состояния каждого игрока ---------- */
  function randomKey() {
    var a = new Uint8Array(24); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function userName() { return (typeof window.UserLogin === "string" && window.UserLogin) || ("Игрок " + window.UserID); }
  var Shared = {
    url: function () { return String(window.PITOMNIK_SHARED_URL || SHARED_URL || ""); },
    on: function () { return /^https:\/\//.test(this.url()) && Store.onForum(); },
    push: function (mode, data) {
      if (!this.on() || !data || !data.key) return Promise.resolve(false);
      var st = {};
      Object.keys(data.s).forEach(function (k) { if (k !== "eaten" && k !== "log") st[k] = data.s[k]; });
      st.sitters = data.sitters || [];
      st.alts = data.alts || []; // твинки: петситтер — это игрок целиком, со всеми своими профилями
      // Токен форума сюда не попадает никогда: только ID, ник, зверь, секретный ключ виджета и состояние
      var body = JSON.stringify({ action: "push", mode: mode, user_id: String(window.UserID), name: userName(), pet: data.pet, key: data.key, state: JSON.stringify(st) });
      return net(this.url(), { method: "POST", body: body, headers: { "Content-Type": "text/plain;charset=utf-8" } })
        .then(function (r) { return r.json(); }).then(function (j) { return !!(j && j.ok); }).catch(function () { return false; });
    },
    // Петситтер относит зверю хозяина еду, игру или поглаживание. Таблица проверяет ключ ситтера
    // и то, что хозяин его назначил, и держит принесённое в очереди, пока хозяин не зайдёт.
    deliver: function (mode, data, owner, kind, itemKey) {
      if (!this.on() || !data || !data.key) return Promise.resolve({ ok: false, error: "no shared" });
      var body = JSON.stringify({ action: "deliver", mode: mode, sitter_id: String(window.UserID), name: userName(), key: data.key, owner_id: String(owner), kind: kind, item: itemKey });
      return net(this.url(), { method: "POST", body: body, headers: { "Content-Type": "text/plain;charset=utf-8" } })
        .then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: "network" }; });
    },
    ack: function (mode, data, ids) {
      if (!this.on() || !data || !data.key || !ids.length) return Promise.resolve(false);
      var body = JSON.stringify({ action: "ack", mode: mode, user_id: String(window.UserID), key: data.key, ids: ids });
      return net(this.url(), { method: "POST", body: body, headers: { "Content-Type": "text/plain;charset=utf-8" } })
        .then(function (r) { return r.json(); }).then(function (j) { return !!(j && j.ok); }).catch(function () { return false; });
    },
    list: function (mode) {
      if (!this.on()) return Promise.resolve(null);
      return net(this.url() + "?mode=" + encodeURIComponent(mode))
        .then(function (r) { return r.json(); }).then(function (j) { return j && j.ok ? j.pets : null; }).catch(function () { return null; });
    }
  };

  /* ---------- Часы: минуты или сутки по МСК ---------- */
  function Clock(mode) { this.mode = mode; }
  Clock.prototype.day = function (s) {
    if (this.mode === "days") return Math.min(LAST_DAY, mskDayIndex(Date.now()) - s.adoptDay + 1);
    var elapsed = (s.pausedAt || Date.now()) - s.start;
    return Math.min(LAST_DAY, Math.floor(elapsed / MINUTE_DAY_MS) + 1);
  };
  // Четверть суток: 0–3 (по 6 часов по Москве; в минутной отладке по 15 секунд)
  Clock.prototype.slot = function (s) {
    if (this.mode === "days") return Math.floor(((Date.now() + MSK_OFFSET_MS) % 86400000) / 21600000);
    var e = (s.pausedAt || Date.now()) - s.start;
    return Math.floor((e % MINUTE_DAY_MS) / (MINUTE_DAY_MS / 4));
  };
  Clock.prototype.msLeft = function (s) {
    if (this.mode === "days") {
      var now = Date.now();
      if (frozen(s)) return FINAL_AT - now; // 31-е: до финала
      return (mskDayIndex(now) + 1) * 86400000 - MSK_OFFSET_MS - now;
    }
    var elapsed = (s.pausedAt || Date.now()) - s.start;
    return MINUTE_DAY_MS - (elapsed % MINUTE_DAY_MS);
  };
  Clock.prototype.dateLabel = function (s) {
    var d;
    if (this.mode === "days") {
      d = new Date((s.adoptDay + s.day - 1) * 86400000);
      return cap(d.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }));
    }
    d = new Date(Date.UTC(2026, 11, s.day));
    return cap(d.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }));
  };

  /* ---------- Правила ---------- */
  function newPet(key, mode) {
    // до старта (тест) день 1 — день заселения; после старта счёт идёт от 1 декабря
    var real = mode === "days" && Date.now() >= LAUNCH;
    var d0 = real ? Math.max(1, Math.min(LAST_DAY, calDay())) : 1;
    var s = {
      pet: key, day: d0, fedUntil: d0, attnUntil: d0, gift: d0, streak: 0, bored: false, sick: null, runaway: null,
      reaction: null, staleGames: 0, sulkDay: null, eaten: [], log: [],
      start: Date.now(), pausedAt: null, adoptDay: real ? launchDay() : mskDayIndex(Date.now()), joinDay: d0, cal: mode === "days" ? "real" : "dec",
      ach: [], achNew: [], cnt: { full: 0, varied: 0, happy: 0, strokes: 0, posts: 0 }
    };
    say(s, "Зверь заведён в питомнике. Сегодня он сыт и доволен.", "");
    return s;
  }
  // Номер игрового дня → дата. В суточной версии даты настоящие, в минутной декабрьские.
  function dateOf(s, n, short) {
    var t = s.cal === "real" ? (s.adoptDay + n - 1) * 86400000 : Date.UTC(2026, 11, n);
    return new Date(t).toLocaleDateString("ru-RU", { day: "numeric", month: short ? "short" : "long", timeZone: "UTC" }).replace(/\.$/, "");
  }
  function say(s, text, tone) { s.log.push({ day: s.day, text: text, tone: tone || "" }); if (s.log.length > 60) s.log.splice(0, s.log.length - 60); return { text: text, tone: tone || "" }; }
  function hungerDay(s) { return s.day - s.fedUntil; }
  function lonelyDay(s) { return s.day - s.attnUntil; }
  // Запас выражен днями, включая текущий. На диете запасать еду нельзя.
  function foodCap(s) { return Math.min(LAST_DAY, s.day + (s.sick ? 0 : 2)); }
  function attentionCap(s) { return Math.min(LAST_DAY, s.day + 1); }
  // в минутной отладке финал наступает сразу на 31-й день
  function finalOpen(s) { return s.cal !== "real" || Date.now() >= FINAL_AT; }
  function isFinal(s) { return s.day >= LAST_DAY && !s.runaway && finalOpen(s); }
  // заморозка только по часам: с полуночи 31-го до 17:00, даже если счётчик дней где-то убежал вперёд
  function frozen(s) { return s.cal === "real" && s.day >= LAST_DAY && Date.now() >= FREEZE_FROM && Date.now() < FINAL_AT; }
  // Сообщение о финале — один раз, когда он наступил (в полночь или в 17:00 31-го)
  function finalLog(s) {
    if (s.finalLogged || s.day < LAST_DAY || !finalOpen(s)) return false;
    s.finalLogged = true;
    if (s.runaway) say(s, "Финал, " + dateOf(s, s.day) + ": зверь так и не вернулся, подарка не будет.", "bad");
    else say(s, "Финал, " + dateOf(s, s.day) + ": зверь вырос, нарядился и принёс подарок.", "good");
    return true;
  }
  var FROZEN_MSG = "Прогресс заморожен до финала в 17:00: кормить и развлекать больше не нужно. Можно играть с игрушками сколько угодно.";
  function result(ok, r) { r.ok = ok; return r; }

  /* ---------- Достижения и игрушки ---------- */
  // c — какой счётчик растёт, goal — сколько нужно. Серии считаются к концу дня:
  // день обиды пропускается, побег обнуляет все серии.
  var ACH = [
    { id: "first", name: "Антипасти", what: "Первая кормёжка" },
    { id: "week", name: "Сытая неделя", what: "7 дней подряд зверь сыт к концу дня", c: "full", goal: 7 },
    { id: "buffet", name: "Шведский стол", what: "11 дней подряд зверь не просит разнообразия", c: "varied", goal: 11 },
    { id: "strokes", name: "Гладильщик", what: "50 поглаживаний", c: "strokes", goal: 50 },
    { id: "horn", name: "Рог изобилия", what: "5 игровых постов", c: "posts", goal: 5 },
    { id: "dopamine", name: "Дофаминовый пик", what: "14 дней подряд зверь не скучает к концу дня", c: "happy", goal: 14 },
    { id: "doctor", name: "Доктор Айболит", what: "Вылечить несварение" },
    { id: "prodigal", name: "Блудный зверь", what: "Приманить сбежавшего зверя домой" }
  ];
  var ACH_BY = {}; ACH.forEach(function (a, i) { a.i = i; ACH_BY[a.id] = a; });
  // Игрушки в порядке ACH. Картинки: sprites/<зверь>/toy_<id>.webp (игра со зверем)
  // и icon_<id>.webp (иконка). Пока их нет, вместо иконки эмодзи, вместо игры — «поглажен».
  var TOYS = {
    cat: [["вязаная мышка", "🐭"], ["перо на палочке-дразнилке", "🪶"], ["пушистик Байла", "🐛"], ["шуршащий фантик", "🍬"],
      ["коробка от тостера", "📦"], ["ватная палочка", "☁️"], ["игрушка с мататаби", "🌿"], ["плюшевая рыбка-кикер", "🐟"]],
    yeti: [["снежок", "⚪"], ["санки", "🛷"], ["ведро", "🪣"], ["вязаные варежки", "🧤"],
      ["снегоступы", "🥾"], ["ледянка", "🧊"], ["грелка", "♨️"], ["кружка какао", "☕"]],
    haber: [["сноп овса", "🌾"], ["губная гармошка", "🎵"], ["калейдоскоп", "🔭"], ["перьевой веер", "🪶"],
      ["трещотка", "🪵"], ["ловец снов", "🕸️"], ["пучок мяты", "🌿"], ["плед с рукавами", "🧶"]],
    pig: [["грецкий орех", "🌰"], ["салфетка для полировки боков", "🧽"], ["пряник на ленточке", "🍪"], ["щётка для щетинки", "🧹"],
      ["ванночка с рыбкой", "🛁"], ["мячик с бубенцом", "🔔"], ["соломенная подушка", "🌾"], ["венок из сухоцвета", "💐"]],
    fox: [["косточка-погрызушка", "🦴"], ["бумажный фонарик", "🏮"], ["подсвечник-карусель", "🕯️"], ["берёзовое поленце", "🪵"],
      ["мыльные пузыри", "🫧"], ["снежный шар с северным сиянием", "🔮"], ["корзинка морошки", "🧺"], ["хрустальная призма", "💎"]],
    goose: [["золотой колокольчик", "🔔"], ["кусочек мела", "🖍️"], ["кочан капусты", "🥬"], ["соломенная косичка", "🌾"],
      ["деревянные бусы", "📿"], ["резиновая уточка", "🦆"], ["срезанный камыш", "🎋"], ["лошадка-качалка", "🎠"]]
  };
  function toyOf(pet, id) { var t = TOYS[pet][ACH_BY[id].i]; return { id: id, name: t[0], emoji: t[1] }; }
  function lc(t) { return t.charAt(0).toLowerCase() + t.slice(1); }
  function unlock(s, id) {
    if (s.ach.indexOf(id) !== -1) return;
    s.ach.push(id); s.achNew.push(id);
    say(s, "Достижение «" + ACH_BY[id].name + "»: " + lc(ACH_BY[id].what) + ". Новая игрушка: " + toyOf(s.pet, id).name + ".", "good");
  }
  function achCheck(s) { ACH.forEach(function (a) { if (a.goal && s.cnt[a.c] >= a.goal) unlock(s, a.id); }); }
  // Зверь, заведённый до появления достижений: что можно, восстанавливаем по журналу
  function achInit(s) {
    if (s.ach) return;
    s.ach = []; s.achNew = []; s.cnt = { full: 0, varied: 0, happy: 0, strokes: 0, posts: 0 };
    var log = s.log || [], has = function (re) { return log.some(function (e) { return re.test(e.text); }); };
    s.cnt.posts = log.filter(function (e) { return /^Съел: игровой пост|^Беглец пришёл/.test(e.text); }).length;
    if (s.fedUntil > 0) unlock(s, "first");
    if (has(/^Диета закончилась/)) unlock(s, "doctor");
    if (has(/^Беглец пришёл/)) unlock(s, "prodigal");
    achCheck(s);
  }
  // Итог дня для серий, вызывается перед сменой дня
  function achDay(s) {
    achInit(s);
    var d = s.day, c = s.cnt;
    if (s.sulkDay === d) return;
    if (s.runaway) { c.full = c.varied = c.happy = 0; return; }
    c.full = s.fedUntil >= d ? c.full + 1 : 0;
    c.varied = s.bored ? 0 : c.varied + 1;
    c.happy = s.attnUntil >= d ? c.happy + 1 : 0;
    achCheck(s);
  }

  function nextDay(s, quiet) {
    if (s.day >= LAST_DAY) return;
    achDay(s);
    s.day += 1;
    s.reaction = null;
    var log = quiet ? function () {} : function (t, tone) { say(s, t, tone); };
    var wasSulk = s.sulkDay === s.day - 1;
    if (wasSulk) {
      s.fedUntil += 1; s.attnUntil += 1; s.sulkDay = null;
      log("Обида прошла. День обиды не засчитан ни голоду, ни скуке.", "");
    }
    // Лечение: два дня подряд, в каждый — свежая мысль и поглаживание. День обиды не считается.
    if (s.sick && !wasSulk) {
      var k = s.sick, okDay = k.thought && k.scratch;
      k.ok = okDay ? (k.ok || 0) + 1 : 0;
      if (!okDay) log("Вчера на диете не хватило " + (!k.thought && !k.scratch ? "мысли и поглаживания" : !k.thought ? "мысли" : "поглаживания") + ": отсчёт лечения начинается заново.", "warn");
      k.thought = false; k.scratch = false;
      if (k.ok >= 2) { s.sick = null; log("Диета закончилась, зверь здоров.", "good"); unlock(s, "doctor"); }
    }
    if (!s.runaway) {
      var h = hungerDay(s), l = lonelyDay(s);
      if (h >= 3 || l >= 3) {
        s.runaway = { day: s.day, why: h >= 3 && l >= 3 ? "both" : h >= 3 ? "food" : "attn" }; s.sick = null;
        say(s, "Зверь сбежал от " + (h >= 3 && l >= 3 ? "голода и одиночества" : h >= 3 ? "голода" : "одиночества") + ". Приманить можно только игровым постом.", "bad");
      } else {
        if (h >= 1 && s.day < LAST_DAY) log("Голоден " + h + "-й день из двух.", "warn");
        if (l >= 1 && s.day < LAST_DAY) log("Скучает без внимания " + l + "-й день из двух.", "warn");
      }
    }
    if (s.day === LAST_DAY && !finalLog(s) && frozen(s)) {
      if (s.runaway) say(s, "Последний день: зверь в бегах. До 17:00 его ещё можно приманить свежим игровым постом, иначе подарка не будет.", "bad");
      else say(s, "Последний день: прогресс заморожен до финала в 17:00. Игрушки сегодня без лимита.", "good");
    }
  }

  // День выбора зверя: он сыт «в подарок», но первую кормёжку всё равно принимает
  function giftOpen(s) { return s.gift === s.day && !s.giftFed && s.fedUntil === s.day; }
  function feed(s, type, stale) {
    var f = FOOD[type];
    achInit(s);
    if (isFinal(s)) return result(false, say(s, "Финал: зверь уже принёс подарок.", ""));
    if (s.runaway) {
      if (type === "post" && !stale) {
        s.runaway = null; s.fedUntil = s.day; s.attnUntil = Math.max(s.attnUntil, s.day); s.streak = 0; s.bored = false; s.staleGames = 0; s.reaction = "returned";
        var r = say(s, "Беглец пришёл на запах игрового поста и вернулся. Сыт на сегодня.", "good");
        s.cnt.posts += 1; unlock(s, "first"); unlock(s, "prodigal"); achCheck(s);
        if (s.day === LAST_DAY) say(s, finalOpen(s) ? "Успел к финалу: зверь нарядился и принёс подарок." : "Успел к финалу: в 17:00 зверь нарядится и принесёт подарок.", "good");
        return result(true, r);
      }
      return result(false, say(s, "Беглеца приманивает только свежий игровой пост.", "warn"));
    }
    if (frozen(s)) return result(false, { text: FROZEN_MSG, tone: "" });
    if (s.sulkDay === s.day) return result(false, say(s, "Сидит спиной: обижен до полуночи и от еды отворачивается.", "warn"));
    if (s.fedUntil >= foodCap(s)) { s.reaction = "full"; return result(false, say(s, "Не лезет: сыт по " + dateOf(s, s.fedUntil) + ".", "warn")); }
    if (stale) {
      if (!s.sick) {
        s.sick = { since: s.day, thought: false, scratch: false, ok: 0 };
        s.fedUntil = Math.min(s.fedUntil, s.day - 1);
        s.reaction = null;
        return result(true, say(s, "Несвежая еда: несварение. Запас еды обнулён. Чтобы выздороветь, два дня подряд зверю нужны одна свежая мысль и поглаживание в день.", "bad"));
      }
      return result(false, say(s, "Несвежая еда не кормит, а зверь и так болеет.", "warn"));
    }
    if (s.sick && type !== "thought") return result(false, say(s, cap(f.label) + " не лезет: диета, только мысли.", "warn"));
    if (type === "thought" && s.bored && !s.sick) { s.reaction = "bored"; return result(false, say(s, "Мысли надоели. Нужна заявка или игровой пост.", "warn")); }
    s.fedUntil = Math.min(foodCap(s), (giftOpen(s) ? s.day - 1 : Math.max(s.fedUntil, s.day - 1)) + f.days);
    s.reaction = null; s.giftFed = true;
    var msg = "Съел: " + f.label + ". Сыт по " + dateOf(s, s.fedUntil) + ".";
    if (type === "thought") {
      s.streak += 1;
      if (s.sick) s.sick.thought = true;
      if (s.streak >= 10 && !s.bored) { s.bored = true; msg += s.sick ? " Это десятая мысль подряд: на диете он её съел, но после диеты попросит посущественнее." : " Это десятая мысль подряд, зверь заскучал."; }
      else if (s.bored && s.sick) msg += " Мысли надоели, но на диете он их ест.";
    } else { s.streak = 0; s.bored = false; }
    var fr = result(true, say(s, msg, "good"));
    unlock(s, "first");
    if (type === "post") { s.cnt.posts += 1; achCheck(s); }
    return fr;
  }

  function play(s, stale) {
    if (isFinal(s)) return result(false, say(s, "Финал: зверь уже принёс подарок.", ""));
    if (s.runaway) return result(false, say(s, "Играть не с кем: зверь в бегах.", "warn"));
    if (frozen(s)) return result(false, { text: FROZEN_MSG, tone: "" });
    if (s.sulkDay === s.day) return result(false, say(s, "Сидит спиной: обижен до полуночи и играть не хочет.", "warn"));
    if (s.attnUntil >= attentionCap(s)) return result(false, say(s, "Зверь доволен по " + dateOf(s, s.attnUntil) + ".", "warn"));
    if (stale) {
      s.staleGames += 1; s.reaction = null;
      if (s.staleGames >= 2) {
        s.runaway = { day: s.day, why: "games" }; s.sulkDay = null; s.sick = null;
        return result(true, say(s, "Вторая просроченная игра: зверь обиделся окончательно и сбежал. Приманить можно только игровым постом.", "bad"));
      }
      s.sulkDay = s.day;
      return result(true, say(s, "Игра просрочена: зверь обиделся и до полуночи сидит спиной. Этот день не засчитается ни голоду, ни скуке.", "bad"));
    }
    s.attnUntil = attentionCap(s);
    s.reaction = "playing";
    return result(true, say(s, "Поиграли. Внимания хватит по " + dateOf(s, s.attnUntil) + ".", "good"));
  }

  // toy — игра с игрушкой из достижений: работает как поглаживание, с теми же лимитами
  function scratch(s, toy) {
    if (isFinal(s)) return say(s, "Финал: зверь уже принёс подарок.", "");
    if (s.runaway) return say(s, (toy ? "Играть" : "Гладить") + " некого: зверь в бегах.", "warn");
    if (s.sulkDay === s.day) return say(s, "Сидит спиной: обижен до полуночи и " + (toy ? "играть не хочет" : "гладить себя не даёт") + ".", "warn");
    achInit(s);
    if (toy && s.ach.indexOf(toy) === -1) return { text: "Эта игрушка ещё не открыта.", tone: "warn" };
    if (toy && s.toyDay === s.day && !frozen(s)) return { text: "Сегодня уже играли. Одна игрушка в день, следующая завтра.", tone: "warn" };
    var extra = s.attnUntil >= s.day && !(s.sick && !s.sick.scratch); // внимание на сегодня уже есть
    s.attnUntil = Math.max(s.attnUntil, s.day);
    s.reaction = "petted";
    if (s.sick) s.sick.scratch = true;
    s.cnt.strokes += 1; achCheck(s);
    if (toy) {
      var tn = toyOf(s.pet, toy).name;
      s.reaction = "toy:" + toy;
      if (frozen(s)) return { text: "Играет: " + tn + ".", tone: "good" };
      s.toyDay = s.day;
      return say(s, "Поиграли: " + tn + ". Внимания хватит по " + dateOf(s, s.attnUntil) + ". Следующая игрушка завтра.", "good");
    }
    // Причуда: после 3–7 поглаживаний подряд зверь выкидывает своё (кот ласково кусает и т. п.)
    var Q = PETS[s.pet].quirk;
    if (Q) {
      if (!s.quirkAt) s.quirkAt = 3 + Math.floor(Math.random() * 5);
      s.strokes = (s.strokes || 0) + 1;
      if (s.strokes >= s.quirkAt) {
        s.strokes = 0; s.quirkAt = 3 + Math.floor(Math.random() * 5); s.reaction = "quirk";
        return extra ? { text: Q + "!", tone: "warn" } : say(s, "Поглажен. " + Q + "! Внимания хватит по " + dateOf(s, s.attnUntil) + ".", "good");
      }
    }
    if (extra) return { text: PETS[s.pet].petted + ".", tone: "good" }; // лишние поглаживания журнал не засоряют
    return say(s, "Поглажен. Внимания хватит по " + dateOf(s, s.attnUntil) + ".", "good");
  }

  /* ---------- Петситтеры: принесённое пока хозяина не было ---------- */
  // it = { id, sitter_id, sitter_name, day (индекс суток по МСК), kind, item }
  function sitterDo(s, it) {
    var n = (s.log || []).length, r;
    if (it.kind === "scratch") r = { ok: true, text: scratch(s).text };
    else if ((s.eaten || []).indexOf(it.item) !== -1) return { ok: false, text: "Это уже было." };
    else r = apply(s, it.kind, false, it.item);
    var who = "Петситтер " + (it.sitter_name || "профиль " + it.sitter_id) + ": ";
    for (var i = n; i < (s.log || []).length; i++) s.log[i].text = who + s.log[i].text.charAt(0).toLowerCase() + s.log[i].text.slice(1);
    return r;
  }
  // Дотянуть зверя до дня target, по дороге отдавая принесённое в тот день, когда его принесли.
  // Возвращает id отданного, чтобы хозяин мог убрать их из очереди.
  function replay(s, items, target, quiet) {
    var done = s.delDone || (s.delDone = []), used = [], guard = 0;
    var todo = (items || []).filter(function (it) { return it && it.id && done.indexOf(it.id) === -1; })
      .sort(function (a, b) { return a.day - b.day || String(a.at).localeCompare(String(b.at)); });
    var give = function () {
      while (todo.length && todo[0].day - s.adoptDay + 1 <= s.day) {
        var it = todo.shift();
        sitterDo(s, it); done.push(it.id); used.push(it.id);
      }
    };
    give();
    while (s.day < target && guard++ < LAST_DAY) { nextDay(s, quiet); give(); }
    if (done.length > 80) done.splice(0, done.length - 80);
    return used;
  }

  function receive(s, raw) {
    var text = raw.trim().replace(/\s+/g, " ");
    if (!text) return { text: "Вставь текст с меткой.", tone: "warn" };
    var low = text.toLowerCase();
    var found = Object.keys(CODES).filter(function (c) { return low.indexOf(c) !== -1; });
    if (found.length === 0) return { text: "В тексте нет метки: MYS, ZAY, PST или IGR.", tone: "warn" };
    if (found.length > 1) return { text: "Меток несколько (" + found.join(", ").toUpperCase() + "), оставь одну.", tone: "warn" };
    var h = hash(low);
    if (s.eaten.indexOf(h) !== -1) return { text: "Этот текст уже был: один текст работает один раз.", tone: "warn" };
    return apply(s, CODES[found[0]], low.indexOf(STALE) !== -1, h);
  }

  function apply(s, type, stale, key) {
    var r = type === "play" ? play(s, stale) : feed(s, type, stale);
    if (r.ok) { s.eaten.push(key); if (s.eaten.length > 300) s.eaten.splice(0, s.eaten.length - 300); }
    return r;
  }

  /* ---------- Проверка настоящей ссылки через API форума ---------- */
  function parsePid(raw) {
    var t = String(raw).trim();
    var m = t.match(/[?&]pid=(\d+)/i) || t.match(/#p(\d+)(?!\d)/i);
    return m ? m[1] : null;
  }
  function kindOf(p) {
    if (String(p.topic_id) === SOURCES.claimTopic) return "claim";
    var f = String(p.forum_id);
    if (SOURCES.postForums[f]) return "post";
    if (f === SOURCES.thoughtForum) return "thought";
    if (f === SOURCES.gameForum) return "play";
    return null;
  }
  function dayWord(postDay, today, masc) {
    if (postDay === today) return masc ? "сегодняшний" : "сегодняшняя";
    if (postDay === today - 1) return masc ? "вчерашний" : "вчерашняя";
    return "от " + new Date(postDay * 86400000).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
  }
  // Отдаёт { type, stale, key, label } или { error }
  // Твинки: номера профилей, чьи сообщения тоже кормят этого зверя
  function parseAlts(text) {
    var me = String(window.UserID), seen = {}, out = [];
    String(text || "").split(/[^0-9]+/).forEach(function (x) {
      if (!x || x === me || Number(x) <= 1 || seen[x] || out.length >= 10) return;
      seen[x] = true; out.push(x);
    });
    return out;
  }
  var altNames = {};
  function loadAltNames(ids) {
    var need = ids.filter(function (id) { return !altNames[id]; });
    if (!need.length || !Store.onForum()) return Promise.resolve();
    return net("/api.php?method=users.get&user_id=" + need.join(","), { credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var list = j && j.response && (Array.isArray(j.response) ? j.response : j.response.users);
        (list || []).forEach(function (u) { if (u && u.user_id && u.username) altNames[String(u.user_id)] = String(u.username); });
      })
      .catch(function () { /* без ников покажем номера */ });
  }
  function altLabel(id) { return altNames[id] || "профиль " + id; }

  function checkLink(raw, alts) {
    if (!String(raw).trim()) return Promise.resolve({ error: "Вставь ссылку на сообщение." });
    var pid = parsePid(raw);
    if (!pid) return Promise.resolve({ error: "Нужна ссылка на само сообщение: в конце у неё #p и номер поста." });
    if (!Store.onForum()) return Promise.resolve({ error: "Ссылки проверяются только на форуме, под своим аккаунтом." });
    return net("/api.php?method=post.get&post_id=" + pid + "&fields=id,user_id,username,posted,topic_id,forum_id", { credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var p = j && j.response && j.response[0];
        if (!p) return { error: "Такого сообщения нет, или оно в закрытом разделе." };
        var author = String(p.user_id), isAlt = (alts || []).indexOf(author) !== -1;
        if (author !== String(window.UserID) && !isAlt) return { error: "Это сообщение написал(а) " + p.username + ". Зверю можно приносить только свои сообщения и сообщения своих твинков." };
        if (isAlt && p.username) altNames[author] = String(p.username);
        var type = kindOf(p);
        if (!type) return { error: "Это сообщение не из игровых разделов, мыслей, игр или темы заявок. Такое зверь не ест." };
        var today = mskDayIndex(Date.now()), postDay = mskDayIndex(Number(p.posted) * 1000);
        // заявки и посты годятся сегодняшние и вчерашние, мысли и игры только сегодняшние
        var stale = (type === "post" || type === "claim") ? postDay < today - 1 : postDay < today;
        var where = type === "post" ? " из " + SOURCES.postForums[String(p.forum_id)] : "";
        return { type: type, stale: stale, key: "p" + pid, label: cap(KIND_LABEL[type]) + where + ", " + dayWord(postDay, today, type === "post") + (isAlt ? ", от твинка " + p.username : "") + "." };
      })
      .catch(function () { return { error: "Форум не ответил. Попробуй ещё раз." }; });
  }

  function sickNeeds(k) {
    var need = [];
    if (!k.thought) need.push("мысль");
    if (!k.scratch) need.push("погладить");
    return need.length ? ", сегодня ещё нужно: " + need.join(" и ") : ", на сегодня всё для лечения есть";
  }
  // Что сейчас могут кнопки: кормить, играть, гладить или уже нечего
  function buttonStates(s, hasText, petFree) {
    var day = s.day;
    if (isFinal(s)) return { send: { lock: true, text: "Подарок принесён" }, pet: { lock: true, text: "Подарок принесён" }, inputOff: true };
    if (s.runaway) return { send: { text: "Приманить постом" }, pet: { lock: true, text: "Погладить" } };
    if (frozen(s)) return { send: { lock: true, text: "Прогресс заморожен" }, pet: { text: "Погладить" }, inputOff: true };
    // день обиды: всё замирает, тексты те же, ссылкоприемник тоже неактивен
    if (s.sulkDay === day) return { send: { lock: true, text: "Отдать зверю" }, pet: { lock: true, text: "Погладить" }, inputOff: true };
    var fed = s.fedUntil >= foodCap(s);
    var gameHelps = s.attnUntil < attentionCap(s); // есть место для внимания на завтра
    var petHelps = petFree || s.attnUntil < day || !!(s.sick && !s.sick.scratch);
    return {
      // полный запас еды: кнопка бледная, пока поле пустое; вставили ссылку — снова «Отдать зверю»
      send: !fed || hasText ? { text: "Отдать зверю" } : { lock: true, text: "Зверь сыт", hint: gameHelps ? "Вставьте ссылку, чтобы поиграть" : "" },
      pet: petHelps ? { text: "Погладить" } : { lock: true, text: "Зверь доволен" }
    };
  }
  function meter(n, max, cls) {
    var out = '<span class="meter ' + (cls || "") + '" aria-hidden="true">';
    for (var i = 0; i < max; i++) out += '<i class="' + (i < n ? "on" : "") + '"></i>';
    return out + "</span>";
  }

  // Спокойное занятие сытого и довольного зверя: меняется каждые 6 часов, выбирается случайно,
  // но закреплённо — от зверя и времени, так что у хозяина и у соседей оно одинаковое
  var IDLE = ["normal", "idle1", "idle2", "idle3"];
  function idlePick(s, day, slot) {
    var seed = String(s.start || s.adoptDay || s.pet) + ":" + s.pet;
    var r = function (k) { return parseInt(hash(seed + ":" + k), 36); };
    var n = Math.max(0, (day - 1) * 4 + slot), cur = r(0) % IDLE.length;
    for (var k = 1; k <= n; k++) cur = (cur + 1 + r(k) % (IDLE.length - 1)) % IDLE.length; // каждый раз одно из трёх других
    return cur;
  }
  // Окно «Несварение»: один раз на каждую болезнь
  var SICK_WHY = "Вы принесли ему несвежую еду, и весь запас сытости пропал.";
  var SICK_HOW = "Теперь он на щадящей диете: заявки и посты не ест, только мысли, по одной в сутки. Чтобы выздороветь, два дня подряд ему нужно есть строго по одной мысли и быть поглаженным. Пока этого не случится, болезнь не пройдёт.";
  // Окно «Зверь сбежал»: показывается один раз на каждый побег
  var RUN_WHY = {
    food: "Два дня подряд он оставался голодным и на третий день ушёл искать еду сам.",
    attn: "Два дня подряд ему не хватало внимания, и на третий день он ушёл.",
    both: "Два дня подряд он оставался голодным и без внимания и на третий день ушёл.",
    games: "Вторая просроченная игра стала последней каплей: зверь обиделся окончательно и ушёл."
  };
  var RUN_HOW = "Приманить его обратно можно только свежим игровым постом. Такой пост накормит его только на сегодня — одно деление сытости вместо трёх, — а дальше всё пойдёт как обычно. Если 31 декабря зверь всё ещё будет в бегах, подарка он не принесёт, но вернуть его можно и в сам последний день.";
  var RUN_NOTE = {
    food: "Не оставляйте зверей надолго без еды",
    attn: "Не оставляйте зверей надолго без внимания",
    both: "Не оставляйте зверей надолго без еды и внимания",
    games: "Не давайте зверю просроченные игры!"
  };
  // Копия без забот: на 31-е до финала зверь не голоден, не скучает, не болеет
  function calm(s) { var c = Object.assign({}, s); c.calm = true; c.sick = null; c.sulkDay = null; c.fedUntil = Math.max(s.fedUntil, s.day); c.attnUntil = Math.max(s.attnUntil, s.day); return c; }
  function view(s, slot) {
    var P = PETS[s.pet];
    if (isFinal(s)) return { key: "final", text: gv(s.pet, "Вырос, нарядился и принёс подарок.", "Выросла, нарядилась и принесла подарок.") };
    if (s.runaway && s.day >= LAST_DAY && finalOpen(s)) return { key: "runaway", fb: "sulk", text: gv(s.pet, "Так и не вернулся домой: убежал в Лапландию.", "Так и не вернулась домой: убежала в Лапландию.") };
    if (s.runaway) return frozen(s)
      ? { key: "runaway", fb: "sulk", text: "В бегах с " + dateOf(s, s.runaway.day) + ". До 17:00 ещё можно приманить свежим игровым постом.", note: "Иначе подарка не будет" }
      : { key: "runaway", fb: "sulk", text: "В бегах с " + dateOf(s, s.runaway.day) + ". Приманить можно только игровым постом.", note: RUN_NOTE[s.runaway.why] || RUN_NOTE.both };
    if (frozen(s) && !s.calm) {
      var v = view(calm(s), slot);
      v.note = "Прогресс заморожен до финала в 17:00. Игрушки сегодня без лимита.";
      return v;
    }
    if (s.sulkDay === s.day) return { key: "sulk", text: "Обиделся и сидит спиной до полуночи", note: "Прогресс заморожен. Не давайте зверю просроченные игры!" };
    if (s.reaction === "petted") return { key: "petted", text: P.petted };
    if (s.reaction === "quirk") return { key: P.quirkPic ? "quirk" : "petted", text: P.quirk };
    if (s.reaction === "playing") return { key: "playing", text: P.playing };
    if (s.reaction && s.reaction.indexOf("toy:") === 0 && ACH_BY[s.reaction.slice(4)]) {
      var toy = toyOf(s.pet, s.reaction.slice(4));
      return { key: "toy_" + toy.id, fb: "petted", text: "Играет: " + toy.name };
    }
    if (s.reaction === "full") return { key: "full", text: "Больше не лезет" };
    if (s.reaction === "bored") return { key: "bored", text: "Мысли надоели, хочет заявку или пост" };
    if (s.reaction === "returned") return { key: "normal", text: "Вернулся и доедает пост в теме" };
    if (s.sick) {
      var kk = s.sick, needs = (!kk.thought ? ["одна свежая мысль"] : []).concat(!kk.scratch ? ["поглаживание"] : []);
      return { key: "sick", tone: needs.length ? "bad" : "",
        text: "Несварение, диета: " + ((kk.ok || 0) >= 1 ? "второй" : "первый") + " день лечения из двух",
        note: needs.length ? "Сегодня для лечения нужно: " + needs.join(" и ") : "На сегодня для лечения всё есть" };
    }
    var h = hungerDay(s), l = lonelyDay(s);
    if (h >= 1) return { key: "hungry", text: s.fedUntil === 0 ? "Ждёт первую кормёжку" : "Грустит у пустой миски, " + h + "-й день", tone: "bad",
      note: s.fedUntil === 0 ? "" : l >= 1
        ? "Покормите зверя и уделите ему внимание " + (Math.max(h, l) >= 2 ? "сегодня" : "сегодня или завтра") + ", иначе он сбежит"
        : "Покормите зверя " + (h >= 2 ? "сегодня" : "сегодня или завтра") + ", иначе он сбежит" };
    if (l >= 1) return { key: "lonely", text: "Скучает по хозяину, " + l + "-й день", tone: "bad",
      note: "Уделите зверю внимание " + (l >= 2 ? "сегодня" : "сегодня или завтра") + ", иначе он сбежит" };
    if (s.bored) return { key: "bored", text: "Мысли надоели, хочет заявку или пост" };
    var idle = IDLE[idlePick(s, s.day, slot || 0)];
    return { key: idle, text: P.idle[idle] };
  }

  // Запас только на сегодня: завтра зверь проголодается или заскучает
  function thinNote(s) {
    if (s.runaway || s.sick || s.sulkDay === s.day || isFinal(s) || s.day >= LAST_DAY) return "";
    var f = s.fedUntil === s.day, a = s.attnUntil === s.day;
    return f && a ? "Еды и внимания хватит только до конца дня" : f ? "Еды хватит только до конца дня" : a ? "Внимания хватит только до конца дня" : "";
  }

  /* ---------- Оформление ---------- */
  var CSS = [
    ":host { all: initial; display: block; max-width: 1248px; margin: 12px auto;",
    "  --paper: #f3ebe1; --stage: #fcf1e5; --ink: #2b1e25; --muted: #6c5a60; --line: #e2d3c3;",
    "  --crimson: #8f2235; --pine: #2f5243; --gold: #a8792a; --food: #a3283a; --attn: #3a7a4f; --good: #2f6b4a; --warn: #9a5f0f; --bad: #a3283a;",
    "  --display: 'Unbounded', 'Arial Black', system-ui, sans-serif; --body: 'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif; }",
    "* { box-sizing: border-box; }",
    "[hidden] { display: none !important; }",
    ".wrap { color: var(--ink); font: 15px/1.5 var(--body); display: flex; flex-direction: column; gap: 16px; text-align: left; }",
    ".panel, .colx:not(:empty) { background: var(--paper); border-radius: 16px; padding: 18px; }",
    ".wrap.panel { max-width: 400px; margin: 0 auto; }",
    "header { display: flex; flex-direction: column; gap: 2px; }",
    "h1 { font: 700 18px/1.25 var(--display); margin: 0; color: var(--ink); }",
    "h2 { font: 500 13px/1.3 var(--display); margin: 0; letter-spacing: .02em; text-transform: uppercase; color: var(--pine); }",
    ".sub { margin: 4px 0 0; color: var(--muted); font-size: 14px; }",
    ".cols { display: grid; gap: 16px; align-items: start; }",
    ".colx { display: flex; flex-direction: column; gap: 16px; min-width: 0; }",
    ".lay-1 { max-width: 400px; margin: 0 auto; }",
    ".lay-1 .cols { display: flex; gap: 10px; overflow-x: auto; scroll-snap-type: x mandatory; overscroll-behavior-x: contain; scrollbar-width: none; align-items: flex-start; }",
    ".lay-1 .cols::-webkit-scrollbar { display: none; }",
    ".lay-1 .colx { flex: 0 0 calc(100% - 24px); scroll-snap-align: start; scroll-snap-stop: always; }",
    "button.hop { flex: none; border: 0; background: none; padding: 4px 0; font: 500 13px/1.2 var(--body); color: var(--pine); cursor: pointer; }",
    "button.hop.back { align-self: flex-start; padding: 0; }",
    ".namehead { flex-direction: row; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 4px 10px; } .headtxt { min-width: 0; flex: 1 1 auto; }",
    ".headr { flex: none; display: flex; align-items: center; gap: 12px; min-height: 22px; margin-left: auto; }",
    "button.tour-link { border: 0; background: none; padding: 2px 0; font: 400 12px/1.2 var(--body); color: #a3949a; cursor: pointer; }",
    "button.tour-link:focus { outline: none; }",
    "button.tour-link:hover, button.tour-link:focus-visible { color: var(--muted); text-decoration: underline; text-underline-offset: 2px; }",
    ".launch .card { text-align: center; align-items: center; gap: 12px; } .launch h1 { margin: 0; }",
    ".pitbox { position: relative; }",
    ".launch-veil { position: absolute; inset: 0; z-index: 5; display: flex; justify-content: center; align-items: flex-start; padding: 24px 12px; background: rgba(243,235,225,.7); }",
    ".launch-veil > .launch { position: sticky; top: 16px; width: min(400px, 100%); }",
    ".launch-veil .card { box-shadow: 0 12px 36px rgba(43,30,37,.18); }",
    ".launch img { width: 200px; height: 200px; object-fit: contain; } .launch p { margin: 0; max-width: 34em; }",
    ".launch .altsfield { max-width: 300px; text-align: left; }",
    ".launch .card > p { align-self: stretch; text-align: justify; hyphens: manual; -webkit-hyphens: manual; }",
    ".launch .altsfield { align-self: stretch; max-width: none; }",
    ".launch .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }",
    ".cuthead { display: list-item; list-style: disclosure-closed inside; cursor: pointer; font: 500 13px/1.3 var(--display); letter-spacing: .02em; text-transform: uppercase; color: var(--pine); outline: none; }",
    ".cuthead[aria-expanded='true'] { list-style-type: disclosure-open; }",
    ".cuthead:focus-visible { text-decoration: underline; text-decoration-color: var(--gold); text-underline-offset: 4px; }",
    ".cuthead .count { color: var(--muted); font-family: var(--body); font-weight: 500; letter-spacing: 0; text-transform: none; }",
    ".avail { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); }",
    ".avail .lbl { margin-right: 2px; } .avail .none { font-size: 12.5px; }",
    ".toys { display: contents; }",
    ".ico { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none; width: 34px; height: 34px; border-radius: 8px; background: var(--stage); font-size: 18px; line-height: 1; font-style: normal; overflow: hidden; }",
    ".ico img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: var(--stage); max-width: none; border: 0; }",
    "button.toy { padding: 0; border: 1px solid var(--line); border-radius: 9px; background: none; line-height: 0; }",
    "button.toy:hover:not(:disabled) { border-color: var(--attn); }",
    "button.toy:disabled { opacity: .45; cursor: default; }",
    ".achlist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }",
    ".achlist li { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 6px 10px; border-radius: 8px; background: rgba(255, 255, 255, .45); color: var(--muted); font-size: 12.5px; line-height: 1.35; }",
    ".achlist li b { display: block; font-size: 13px; font-weight: 600; color: var(--muted); }",
    ".achlist .ico { width: 30px; height: 30px; border-radius: 7px; font-size: 15px; background: #efe5d8; }",
    ".achlist li:not(.got) .ico > * { filter: grayscale(1); opacity: .35; }",
    ".achlist li.got { background: #f1e2c4; color: var(--ink); } .achlist li.got b { color: var(--ink); } .achlist li.got .ico { background: #fffaf4; }",
    ".achlist .prog { font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--muted); }",
    ".achlist li.got .prog { color: var(--gold); font-weight: 600; }",
    ".pop { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(43, 30, 37, .45); }",
    ".popcard { width: 100%; max-width: 340px; max-height: 100%; overflow: auto; background: #fffaf4; border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 10px; text-align: center; box-shadow: 0 12px 40px rgba(0, 0, 0, .25); }",
    ".popcard .stage .badge { position: absolute; right: 10px; bottom: 14px; z-index: 1; width: 56px; height: 56px; border-radius: 50%; background: #fffaf4; box-shadow: 0 2px 8px rgba(0, 0, 0, .15); display: flex; align-items: center; justify-content: center; font-size: 30px; }",
    ".popcard p { margin: 0; } .popcard .got { font-size: 15px; line-height: 1.35; } .popcard .got b { font-weight: 600; }",
    ".popcard .grey { font-size: 12.5px; line-height: 1.4; color: var(--muted); }",
    ".popcard button { align-self: center; min-width: 120px; }",
    ".lay-c .cols { grid-template-columns: minmax(0, 1fr) minmax(0, 370px) minmax(0, 1fr); gap: 24px; }",
    ".lay-c .colx:first-child { max-width: 440px; width: 100%; justify-self: end; } .lay-c .colx:last-child { max-width: 440px; width: 100%; justify-self: start; container-type: inline-size; }",
    ".lay-c .others { grid-template-columns: repeat(2, minmax(0, 1fr)); }",
    ".lay-c .log { max-height: 720px; }",
    ".othersbox.drag { resize: vertical; overflow: hidden; min-height: 120px; margin-top: 10px; padding-bottom: 2px; }",
    ".othersbox.drag .others { margin-top: 0; }",
    ".altsfield { display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left; font-size: 13px; color: var(--ink); }",
    ".confirm .hint { margin: 0; font-size: 12px; color: var(--muted); text-align: left; align-self: stretch; }",
    ".altsline { color: var(--muted); } .altsline .hint { display: block; margin-top: 4px; }",
    ".ward { display: grid; grid-template-columns: 64px 1fr; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); } .ward:first-child { border-top: 0; }",
    ".ward img { width: 64px; height: 64px; object-fit: contain; border-radius: 10px; background: #f6ede2; } .ward img.scene { object-fit: cover; }",
    ".wbody { display: flex; flex-direction: column; gap: 3px; min-width: 0; } .wbody b { font: 600 14px/1.3 var(--display); }",
    ".wstat { font-size: 13px; color: var(--good); } .wstat.bad { color: var(--bad); }",
    ".wbody a { color: var(--attn); } .ward .result { margin: 2px 0 0; }",
    ".wrow { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; } .wrow input { flex: 1 1 160px; min-width: 0; }",
    "button.linkish { border: 0; background: none; padding: 0; font: inherit; color: var(--attn); text-decoration: underline; cursor: pointer; }",
    ".dragnote { margin: 1px 0 0; text-align: right; font-size: 10px; line-height: 1.2; color: var(--muted); opacity: .8; }",
    ".log li { background: rgba(255, 255, 255, .45); color: var(--muted); filter: saturate(.45); transition: filter .2s, background .2s, color .2s; }",
    ".log li:hover, .log li:focus { background: #fff; color: var(--ink); filter: none; outline: none; }",
    ".others li:focus { outline: none; }",
    "@container (min-width: 280px) { .lay-c .others { grid-template-columns: repeat(3, minmax(0, 1fr)); } }",
    "details > summary .count { color: var(--muted); font-family: var(--body); font-weight: 500; letter-spacing: 0; }",
    ".lay-2 { max-width: 824px; margin: 0 auto; } .lay-2 .cols { grid-template-columns: repeat(2, minmax(0, 400px)); gap: 24px; justify-content: center; }",
    ".lay-3 .cols { grid-template-columns: repeat(3, minmax(0, 1fr)); }",
    "button.more { display: block; margin: 10px auto 0; font-size: 13px; padding: 6px 14px; border-radius: 999px; background: #f6eee5; border-color: #f6eee5; color: var(--ink); }",
    ".choose { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }",
    ".choose button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px; background: var(--stage); }",
    ".choose img { width: 100%; aspect-ratio: 1; object-fit: contain; max-width: none; border: 0; }",
    ".choose b { font: 600 14px/1.3 var(--body); }",
    ".choose small { font-size: 12px; color: var(--muted); text-align: center; }",
    ".confirm { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }",
    ".confirm p { margin: 0; } .confirm .petname { font: 600 16px/1.3 var(--display); }",
    ".confirm .tour-text { align-self: stretch; text-align: left; font-size: 14px; line-height: 1.5; }",
    ".confirm img { width: 70%; aspect-ratio: 1; object-fit: contain; max-width: none; border: 0; }",
    ".col { display: flex; flex-direction: column; gap: 16px; }",
    ".card { background: #fffaf4; border: 1px solid var(--line); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }",
    ".feasting .recvcard, .feasting [data-id=wardsCard], .feasting .statscard, .feasting .achcard, .feasting .logcard { display: none; }",
    ".feast h3, .feast-stats h3 { margin: 4px 0 0; font: 600 13px/1.3 var(--body); color: var(--ink); }",
    ".feast p { margin: 0; }",
    ".av-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }",
    ".av { padding: 0; border: 2px solid transparent; border-radius: 10px; background: none; cursor: pointer; line-height: 0; overflow: hidden; }",
    ".av img { width: 100%; aspect-ratio: 1; display: block; border-radius: 8px; filter: grayscale(.85) brightness(1.04); opacity: .8; transition: filter .45s ease, opacity .45s ease; }",
    ".av:hover img, .av:focus-visible img, .av.on img { filter: none; opacity: 1; } .av.on { border-color: var(--food); } .av:hover:not(.on) { border-color: var(--line); }",
    ".av-big { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; } .av-big img { width: 180px; height: 180px; border-radius: 10px; box-shadow: 0 6px 18px rgba(43,30,37,.18); }",
    ".av-big figcaption { font-size: 12px; color: var(--muted); } .feast a { color: var(--pine); }",
    ".ic-row { display: flex; align-items: center; gap: 12px; } .ic { width: 60px; height: 60px; border-radius: 10px; background: var(--stage); border: 1px solid var(--line); }",
    ".ic-acts { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; font-size: 12px; } .ic-acts button { font-size: 13px; }",
    ".postcard { position: relative; display: grid; grid-template-columns: 42% 1fr; gap: 12px; padding: 12px; border-radius: 6px; background: #fbf4e8; border: 1px dashed #c9b59c; box-shadow: 0 6px 18px rgba(43,30,37,.12); transform: rotate(-1deg); }",
    ".pc-photo { background: #fff; padding: 6px 6px 18px; box-shadow: 0 2px 8px rgba(43,30,37,.18); transform: rotate(-3deg); align-self: start; } .pc-photo img { width: 100%; aspect-ratio: 1; object-fit: contain; background: var(--stage); display: block; }",
    ".pc-text { position: relative; font: italic 13px/1.45 Georgia, serif; color: #4a3640; padding-top: 46px; } .pc-text p { margin: 0 0 6px; } .pc-sign { text-align: right; }",
    ".pc-stamp { position: absolute; top: -4px; right: -2px; width: 36px; height: 42px; display: flex; align-items: center; justify-content: center; font-size: 22px; background: #fff; border: 2px dotted #c9b59c; transform: rotate(6deg); font-style: normal; }",
    ".fs-bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }",
    ".fs-bars li { display: grid; grid-template-columns: 28px minmax(0, 9em) 1fr 2em; align-items: center; gap: 6px; font-size: 12.5px; }",
    ".fs-bars img { width: 28px; height: 28px; } .fs-bars i { height: 8px; border-radius: 4px; background: var(--attn); width: var(--w); min-width: 2px; } .fs-bars b { text-align: right; font-weight: 600; }",
    ".fs { margin: 0; display: flex; flex-direction: column; gap: 6px; } .fs-row { display: grid; gap: 1px; } .fs dt { font-size: 12px; color: var(--muted); } .fs dd { margin: 0; font-size: 13px; }",
    ".when { display: flex; flex-wrap: nowrap; justify-content: space-between; align-items: baseline; gap: 8px; }",
    ".when .date { min-width: 0; } .when .clock { flex: none; white-space: nowrap; }",
    ".daynum { font: 400 13px var(--body); color: var(--muted); margin-left: 4px; white-space: nowrap; }",
    ".date { font: 500 15px var(--display); }",
    ".clock { display: flex; align-items: center; gap: 8px; color: var(--muted); font-variant-numeric: tabular-nums; font-size: 14px; }",
    ".stage { position: relative; aspect-ratio: 1; background: var(--stage); border-radius: 10px; overflow: hidden; border: 1px solid var(--line); }",
    ".stage::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 7%; background: linear-gradient(#efe1d200, #efe1d2); pointer-events: none; }",
    ".stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; max-width: none; border: 0; }",
    ".stage img.scene { object-fit: cover; }",
    ".caption { font-size: 15px; font-weight: 500; min-height: 1.5em; }",
    ".preview { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; background: #f4e6d4; border-radius: 8px; padding: 8px 10px; font-size: 14px; }",
    ".preview[hidden] { display: none; }",
    ".stats { display: grid; grid-template-columns: max-content 1fr; gap: 8px 14px; align-items: center; margin: 0; }",
    ".stats dt { color: var(--muted); font-size: 14px; }",
    ".stats dd { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }",
    ".pill { font-size: 13px; font-weight: 600; padding: 2px 9px; border-radius: 999px; background: #efe5d8; color: var(--ink); }",
    ".pill.good { background: #dcebdf; color: var(--good); } .pill.warn { background: #f6e5c8; color: var(--warn); } .pill.bad { background: #f6dade; color: var(--bad); }",
    ".meter { display: inline-flex; gap: 3px; } .meter i { width: 14px; height: 8px; border-radius: 2px; background: var(--line); }",
    ".meter.food i.on { background: var(--food); } .meter.attn i.on { background: var(--attn); } .meter.long { gap: 2px; } .meter.long i { width: 8px; }",
    ".stats dt.food::before, .stats dt.attn::before, .group::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; vertical-align: 1px; }",
    ".stats dt.food::before, .group.food::before { background: var(--food); } .stats dt.attn::before, .group.attn::before { background: var(--attn); }",
    ".hint { font-size: 13px; color: var(--muted); }",
    ".subcap { margin: -6px 0 0; font-size: 13px; line-height: 1.4; color: var(--muted); font-weight: 400; }",
    ".subcap.warn { color: var(--warn); } .subcap.bad { color: var(--bad); }",
    ".today { color: var(--warn); font-weight: 600; }",
    ".duo { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: start; }",
    ".half { display: flex; flex-direction: column; gap: 6px; min-width: 0; font-size: 13px; line-height: 1.4; color: var(--muted); }",
    ".half > button { align-self: stretch; padding-left: 6px; padding-right: 6px; }",
    ".half p { margin: 0; } .half .group { color: var(--ink); margin-top: 4px; } .half .group::before { display: none; }",
    ".result:empty { display: none; }",
    ".half ul.notes { margin: 0; padding-left: 14px; list-style: none; color: var(--ink); }",
    ".half ul.notes li { position: relative; line-height: 1.4; margin: 0 0 4px; }",
    ".half ul.notes li::before { content: ''; position: absolute; left: -13px; top: calc(.7em - 3px); width: 6px; height: 6px; border-radius: 50%; }",
    ".half ul.food li::before { background: var(--food); } .half ul.attn li::before { background: var(--attn); }",
    ".half details { background: #f6eee5; border-radius: 8px; padding: 6px 8px; margin-top: 2px; }",
    ".half details > summary { font: 500 13px/1.4 var(--body); text-transform: none; letter-spacing: 0; color: var(--muted); }",
    ".half details[open] > summary { margin-bottom: 4px; }",
    ".half details p { text-align: justify; hyphens: auto; -webkit-hyphens: auto; font-size: 12.5px; line-height: 1.45; }",
    ".half details p + p::before { content: ''; display: block; width: 36px; height: 1px; background: #d9c8b6; margin: 9px auto 8px; }",
    "button.info { display: inline-flex; align-items: center; justify-content: center; width: 10px; height: 10px; padding: 0; margin-left: 3px; vertical-align: baseline; border-radius: 50%; border: 1px solid #ddd0c5; background: transparent; color: #c2b3a8; font: italic 600 7px/1 Georgia, serif; cursor: help; }",
    "button.info { position: relative; top: -3.5px; } button.info::after { content: ''; position: absolute; inset: -9px; }",
    "button.info[aria-expanded='true'] { background: var(--attn); border-color: var(--attn); color: #fff; }",
    ".half.food button.info[aria-expanded='true'] { background: var(--food); border-color: var(--food); }",
    ".tip { display: block; margin-top: 5px; padding: 5px 8px; border-radius: 6px; background: #f6eee5; color: var(--muted); font-size: 12px; line-height: 1.4; }",
    ".half button.chip.limit { display: block; margin: 8px auto 0; white-space: nowrap; font-size: 12px; padding: 3px 11px; }",
    ".common { font-size: 13px; line-height: 1.4; color: var(--ink); border-top: 1px solid var(--line); padding-top: 8px; display: flex; flex-direction: column; gap: 4px; }",
    ".common p { margin: 0; }",
    "@media (max-width: 340px) { .duo { grid-template-columns: 1fr; } }",
    ".legend > p.legend { margin-top: 6px; }",
    ".group { margin: 4px 0 0; font-size: 13px; font-weight: 600; color: var(--ink); }",
    "ul.food li::marker { color: var(--food); } ul.attn li::marker { color: var(--attn); }",
    ".notes.tight { margin-top: 2px; }",
    ".others { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }",
    ".others li { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 6px 6px 8px; background: rgba(255, 255, 255, .45); border-radius: 8px; text-align: center; min-width: 0; font-size: 12px; line-height: 1.3; color: var(--muted); transition: background .2s; }",
    ".others li img, .others li .bars { opacity: .62; filter: saturate(.45); transition: opacity .2s, filter .2s; }",
    ".others li:hover, .others li:focus-within { background: #fff; color: var(--ink); } .others li:hover img, .others li:hover .bars, .others li:focus-within img, .others li:focus-within .bars { opacity: 1; filter: none; } .others li:hover small, .others li:focus-within small { color: var(--ink); }",
    ".others img { width: 100%; aspect-ratio: 1; object-fit: contain; background: var(--stage); border-radius: 6px; max-width: none; border: 0; margin-bottom: 3px; }",
    ".others img.scene { object-fit: cover; }",
    ".others a { color: var(--ink); font-weight: 600; font-size: 13px; opacity: .85; text-decoration: none; overflow-wrap: break-word; hyphens: auto; max-width: 100%; }",
    ".others .pet { color: var(--muted); } .others small { color: var(--muted); font-size: 11.5px; }",
    ".others .bars { display: flex; gap: 14px; justify-content: center; margin-top: auto; padding-top: 5px; } .others .meter { gap: 2px; } .others .meter i { width: 8px; }",
    "@media (max-width: 330px) { .others { grid-template-columns: repeat(2, minmax(0, 1fr)); } }",
    "label { font-weight: 500; }",
    "input[type='text'] { display: block; width: 100%; margin: 0; border: 1px solid var(--line); border-radius: 8px; padding: 9px 10px; font: 14px/1.4 var(--body); color: var(--ink); background: #fff; }",
    "textarea { width: 100%; min-height: 80px; resize: vertical; border: 1px solid var(--line); border-radius: 8px; padding: 10px; font: 14px/1.4 var(--body); color: var(--ink); background: #fff; }",
    ".row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }",
    "button { font: 500 14px var(--body); cursor: pointer; border-radius: 8px; padding: 8px 12px; border: 1px solid var(--line); background: #fff; color: var(--ink); line-height: 1.2; }",
    "button.primary { background: var(--crimson); border-color: var(--crimson); color: #fff; }",
    "button.pine { background: var(--pine); border-color: var(--pine); color: #fff; }",
    "button.attn { background: var(--attn); border-color: var(--attn); color: #fff; }",
    "button.chip { padding: 4px 10px; border-radius: 999px; font-size: 13px; background: #f7efe5; }",
    "button.danger { color: var(--bad); }",
    "button:disabled { opacity: .6; cursor: progress; }",
    "button.done:disabled { opacity: 1; cursor: default; }",
    "input:disabled, textarea:disabled { background: #f6eee5; color: var(--muted); cursor: not-allowed; }",
    "button.primary.done { background: #f4e1e3; border-color: #f4e1e3; color: var(--food); }",
    "button.attn.done { background: #dcebdf; border-color: #dcebdf; color: var(--attn); }",
    ".btnhint { margin: 0; font-size: 12px; line-height: 1.3; color: var(--attn); text-align: center; }",
    "button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }",
    "summary { outline: none; } summary:focus-visible { text-decoration: underline; text-decoration-color: var(--gold); text-underline-offset: 4px; }",
    ".legend { font-size: 13px; color: var(--muted); margin: 0; }",
    "code { font: 600 13px ui-monospace, Menlo, monospace; background: #f1e4d4; padding: 0 4px; border-radius: 4px; color: var(--ink); }",
    ".result { font-size: 14px; min-height: 1.4em; margin: 0; font-weight: 500; }",
    ".result.good { color: var(--good); } .result.warn { color: var(--warn); } .result.bad { color: var(--bad); }",
    ".log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow: auto; }",
    ".log li { display: grid; grid-template-columns: 64px 1fr; gap: 10px; padding: 6px 10px; border-left: 3px solid var(--line); background: #fff; border-radius: 0 6px 6px 0; font-size: 14px; }",
    ".log li.good { border-color: var(--good); } .log li.warn { border-color: var(--warn); } .log li.bad { border-color: var(--bad); }",
    ".log time { color: var(--muted); font-variant-numeric: tabular-nums; }",
    "details > summary { cursor: pointer; font: 500 13px/1.3 var(--display); letter-spacing: .02em; text-transform: uppercase; color: var(--pine); }",
    ".gallery { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }",
    ".gallery button { padding: 6px; display: flex; flex-direction: column; align-items: center; gap: 4px; background: var(--stage); }",
    ".gallery img { width: 100%; aspect-ratio: 1; object-fit: contain; max-width: none; border: 0; }",
    ".gallery span { font-size: 12px; color: var(--muted); }",
    ".gallery button[aria-pressed='true'] { border-color: var(--crimson); box-shadow: 0 0 0 1px var(--crimson); }",
    ".notes { font-size: 13px; color: var(--muted); margin: 10px 0 0; padding-left: 18px; }",
    ".msg { padding: 20px; text-align: center; color: var(--muted); }",
    ".saving { font-size: 12px; color: var(--muted); }",
    ".intro-tour { background: #fffaf4; border: 1px solid var(--line); border-radius: 12px; padding: 16px 16px 12px; display: flex; flex-direction: column; gap: 8px; font-size: 14px; line-height: 1.5; }",
    ".intro-tour p, .tour-card p { margin: 0; }",
    ".intro-tour p, .tour-copy p, .confirm .tour-text { text-align: justify; hyphens: manual; -webkit-hyphens: manual; }",
    ".tour-top { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 2px; }",
    ".intro-tour h2, .tour-card h2 { font: 600 15px/1.35 var(--display); letter-spacing: 0; text-transform: none; color: var(--ink); }",
    ".tour-count { flex: none; font: 400 12px/1.2 var(--body); color: #a3949a; font-variant-numeric: tabular-nums; white-space: nowrap; }",
    ".confirm .tour-count { align-self: flex-end; margin-bottom: -6px; }",
    "button.tour-skip { align-self: flex-start; border: 0; background: none; padding: 6px 0; font: 400 13px/1.2 var(--body); color: #a3949a; cursor: pointer; }",
    "button.tour-skip:hover, button.tour-skip:focus-visible { color: var(--muted); text-decoration: underline; text-underline-offset: 2px; outline: none; }",
    ".intro-tour button.tour-skip { margin-top: 2px; } .confirm button.tour-skip { align-self: center; margin-top: -4px; }",
    ".tour-layer { position: fixed; inset: 0; z-index: 2147483100; overflow: hidden; font: 14px/1.5 var(--body); color: var(--ink); text-align: left; }",
    ".tour-spot { position: absolute; border: 1.5px solid rgba(214,173,103,.95); border-radius: 14px; box-shadow: 0 0 0 9999px rgba(43,30,37,.58); pointer-events: none; transition: left .22s ease, top .22s ease, width .22s ease, height .22s ease; }",
    ".tour-layer.no-spot { background: rgba(43,30,37,.58); } .tour-layer.no-spot .tour-spot { display: none; }",
    ".tour-card { position: absolute; left: 50%; transform: translateX(-50%); width: min(400px, calc(100% - 24px)); max-height: 56vh; max-height: min(56dvh, 480px); overflow: auto; overscroll-behavior: contain; background: #fffaf4; border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px 12px; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 14px 40px rgba(30,18,24,.28); outline: none; transition: top .22s ease; }",
    ".tour-copy { display: flex; flex-direction: column; gap: 8px; }",
    ".tour-tip { border-bottom: 1px dotted var(--muted); cursor: help; outline: none; } .tour-tip:focus-visible { background: #f4e9dc; border-radius: 3px; }",
    ".tour-bubble { position: absolute; z-index: 2; max-width: min(240px, calc(100% - 16px)); padding: 7px 10px; border-radius: 8px; background: var(--ink); color: #fffaf4; font: 400 13px/1.4 var(--body); text-align: left; box-shadow: 0 6px 18px rgba(0,0,0,.22); pointer-events: none; }",
    ".tour-actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--line); }",
    ".tour-actions button { white-space: nowrap; } .tour-actions button.tour-skip { margin-right: auto; padding: 6px 0; }",
    ".tour-actions button[data-tour-prev] { background: none; margin-left: auto; } .tour-actions button[data-tour-next] { min-width: 92px; }",
    ".tour-card button:focus { outline: none; } .tour-card button:not(.tour-skip):focus-visible { outline: 2px solid rgba(168,121,42,.5); outline-offset: 2px; }",
    "@media (max-height: 480px) { .tour-card { max-height: 70vh; padding: 10px 14px; gap: 6px; } .tour-actions { padding-top: 8px; } }",
    "@media (prefers-reduced-motion: reduce) { .tour-spot, .tour-card { transition: none; } }"
  ].join("\n");

  function ensureFonts() {
    if (document.getElementById("pitomnik-fonts")) return;
    var l = document.createElement("link");
    l.id = "pitomnik-fonts"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Unbounded:wght@500;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap";
    document.head.appendChild(l);
  }

  var PET_BLURB = {
    cat: "Чёрный кот в шарфе, проверяет, у кого нет обновок",
    yeti: "Мохнатый детёныш с огромными ступнями",
    haber: "Ночной козлёнок-полусова с деревянной челюстью",
    pig: "Сияющий поросёнок из чешского сочельника",
    fox: "Песец с хвостом из северного сияния",
    goose: "Гусь в чепчике, который не доверяет духовке"
  };
  // Справочный кружок «i» после пункта списка; нажатие открывает подсказку под пунктом
  function tipItem(text, tip) {
    return "<li>" + text + '<button type="button" class="info" aria-label="Подсказка" aria-expanded="false" title="' + esc(tip) + '">i</button>' +
      '<span class="tip" hidden>' + esc(tip) + "</span></li>";
  }
  var TIP_THOUGHT = "Только сегодняшнее, иначе у зверя будет несварение и понадобится диета";
  var TIP_CLAIM = "Только сегодняшняя или вчерашняя, иначе у зверя будет несварение и понадобится диета";
  var TIP_POST = "Только сегодняшний или вчерашний, иначе у зверя будет несварение и понадобится диета";
  var TIP_GAME = "Только сегодняшнее, иначе зверь обидится и отвернётся на день";
  var TIP_PET = "Чтобы гладить бесконечно, откройте «Пояснения» и найдите кнопку «Отключить лимит»";
  function modeTitle(mode) { return mode === "minutes" ? "Питомник · отладка, минуты" : "Питомник"; }
  /* ---------- Обучение ---------- */
  var TOUR_WELCOME = ["До конца декабря мы предлагаем вам взять под опеку и заботиться об одном из шести рождественских зверей: кормить его, развлекать и добывать новые игрушки. Если к концу месяца зверик останется с вами, он принарядится и вернется к вам с новыми гостинцами.","У всех зверей одинаковые потребности, но разные характеры, причуды и игрушки."];
  var TOUR_CHOICE = "Выбрать зверика можно только один раз. Если вы ещё не определились, вернитесь к остальным обитателям питомника.";
  var TOUR_ALTS = "Если у вас есть твинки, можно указать номера их профилей. Тогда сообщения, написанные с этих аккаунтов, тоже можно будет приносить зверику. Сюда же можно вписать игрока-помощника на время лоу: ссылки на его сообщения тоже подойдут вашему зверику, приносить их нужно самим. Добавить или изменить список можно и после заселения. А можно не вносить и оставить за собой возможность завести за твинков других зверей, если достаточно верите в свои силы, что справитесь с двумя, тремя и более.";
  var TOUR_STEPS = [
  {
    "id": "clock",
    "title": "Знакомство со звериком",
    "sel": "[data-tour='stage']",
    "text": [
      "Игровые сутки совпадают с реальными и сменяются в полночь по Москве. Время идёт, даже когда вас нет на форуме. По таймеру можно узнать, сколько осталось до начала следующего дня.",
      "Здесь можно наблюдать за своим звериком. По его поведению вы сможете понять, голоден ли он, скучает, болеет или просто занимается своими звериными делами. В течение дня его занятия будут меняться."
    ],
    "debugText": [
      "В отладке одна минута равна одному игровому дню. Время идёт, даже когда страница закрыта. По таймеру можно узнать, сколько осталось до начала следующего дня.",
      "Здесь можно наблюдать за своим звериком. По его поведению вы сможете понять, голоден ли он, скучает, болеет или просто занимается своими звериными делами. В течение дня его занятия будут меняться."
    ]
  },
  {
    "id": "food",
    "title": "Сытость и мысли подряд",
    "sel": "[data-tour-row='food'],[data-tour-row='thoughts']",
    "fallback": "[data-tour='stage']",
    "text": [
      "Каждая заполненная ячейка — один день, в течение которого зверик будет сыт. Всего его желудок вмещает запас еды на три дня, включая сегодняшний. Пополнять запас можно, не дожидаясь, пока зверик проголодается, но обратите внимание, что запас желудка у него конечный.",
      "Звери не любят однообразное питание. После десяти [[мыслей|Это упрощение: годится любое сообщение во флудовом разделе.]] подряд ваш подопечный откажется от следующей и потребует заявку или игровой пост. Любое из этих двух блюд обнулит счётчик мыслей."
    ]
  },
  {
    "id": "attention",
    "title": "Шкала внимания",
    "sel": "[data-tour-row='attention']",
    "fallback": "[data-tour='stage']",
    "text": [
      "Зверику важно ваше общество. Поглаживания и игрушки занимают его только до конца сегодняшнего дня, а участие в форумных играх и интерактивах — до конца завтрашнего. Поглаживания не суммируются, а если вы сначала погладили, а потом донесли сообщение из интерактива, этого все равно хватит зверику на два дня."
    ]
  },
  {
    "id": "condition",
    "title": "Состояние и просрочки",
    "sel": "[data-id='statsCard']",
    "fallback": "[data-tour='stage']",
    "text": [
      "Здесь можно узнать, здоров ли зверик и не находится ли он в бегах. Счётчик просрочек показывает, сколько раз вы приносили ему просроченные игры. После второй такой игры зверик сбежит."
    ]
  },
  {
    "id": "link",
    "title": "Ссылкоприемник",
    "sel": "[data-id='text'],[data-id='send']",
    "text": [
      "Зверики питаются вашей активностью на форуме. Скопируйте ссылку на конкретное сообщение, которое хотите принести зверику, вставьте её сюда и нажмите «Отдать зверю». Скрипт сам определит, что вы ему принесли: еду или развлечение.",
      "Каждое сообщение можно использовать только один раз."
    ],
    "debugText": [
      "В отладке вместо ссылок можно использовать текстовые метки или кнопки-примеры. Скрипт сам определит, что вы ему принесли: еду или развлечение.",
      "Каждое сообщение можно использовать только один раз."
    ]
  },
  {
    "id": "menu",
    "title": "Чем кормить и когда",
    "sel": ".half.food ul.notes",
    "text": [
      "У разных блюд разная питательность. Мысль (или любое другое сообщение из флудового раздела) насыщает зверика на один день, заявка — на два, а игровой пост — на три. Можно сочетать блюда или кормить зверика несколькими одинаковыми, пока позволяет размер его желудка: например, три мысли в день (но тогда быстрее растет шкала мыслей), две заявки в день, один пост в день или одна мысль и одна заявка за день.",
      "Обращайте внимание на свежесть еды. Мысли должны быть написаны сегодня, а заявки и игровые посты — сегодня или вчера. Нажав на эти иконки, вы сможете освежить в памяти сроки годности каждого блюда."
    ]
  },
  {
    "id": "foodRules",
    "title": "Пояснения к кормлению",
    "sel": ".half.food details > summary",
    "open": ".half.food details",
    "text": [
      "Здесь собраны подробные правила кормления: что делать при несварении, почему зверику может надоесть еда и как избежать побега."
    ]
  },
  {
    "id": "pet",
    "title": "Погладить",
    "sel": "[data-id='scratch']",
    "text": [
      "Для поглаживаний не нужно ничего писать на форуме. Просто нажмите на эту кнопку, и зверику хватит вашего внимания до конца дня."
    ]
  },
  {
    "id": "attentionRules",
    "title": "Пояснения к вниманию",
    "sel": ".half.attn details > summary,[data-id='petLimit']",
    "open": ".half.attn details",
    "text": [
      "Здесь можно подробнее узнать о развлечениях, последствиях просроченных игр и отключить лимит поглаживаний, если одного раза в день вам категорически недостаточно."
    ]
  },
  {
    "id": "alts",
    "title": "Твинки и петситтеры",
    "sel": "[data-id='altsLine']",
    "onlyDays": true,
    "text": [
      "Здесь можно в любой момент изменить список персонажей, чьи сообщения принимает ваш зверик. Сюда же можно вписать игрока-помощника, если у вас лоу: ссылки на его сообщения тоже подойдут.",
      "Строкой ниже назначаются петситтеры: другие игроки со своими зверями. Пока вас нет, они смогут сами приносить вашему зверику свежие сообщения и гладить его раз в день, а когда вы вернётесь, всё принесённое засчитается в те дни, когда его принесли."
    ]
  },
  {
    "id": "ach",
    "title": "Достижения",
    "sel": "[data-id='achToggle'],.avail",
    "ach": true,
    "text": [
      "За заботу о зверике вы будете получать достижения. У каждого зверя восемь собственных игрушек, которые открываются по мере выполнения соответствующих условий. Нажмите на заголовок, чтобы посмотреть их список и свой прогресс. Каким вы оставите окно достижений, открытым или закрытым, таким оно и будет при следующих заходах в тему.",
      "Все заработанные игрушки появятся здесь. Нажмите на иконку игрушки, чтобы поиграть со звериком и увидеть его реакцию. Каждый день можно использовать одну игрушку на выбор."
    ]
  },
  {
    "id": "journal",
    "title": "Журнал",
    "sel": "[data-id='logCut'] > summary",
    "open": "[data-id='logCut']",
    "text": [
      "Здесь хранится история ваших взаимодействий со звериком: кормления, игры, достижения, болезни и прочие происшествия. Журнал тоже можно открыть или закрыть, и он запомнит это до следующего захода."
    ]
  },
  {
    "id": "others",
    "title": "Другие звери",
    "sel": "[data-id='othersCut'] > summary",
    "open": "[data-id='othersCut']",
    "shared": true,
    "text": [
      "Здесь можно наблюдать за другими обитателями питомника, узнавать, кто их приютил, чем они занимаются и насколько хорошо о них заботятся. Таблица, как и журнал, остаётся открытой или закрытой, какой вы её оставили."
    ]
  },
  {
    "id": "end",
    "title": "Всё готово!",
    "sel": "[data-tour='stage']",
    "text": [
      "Сегодня ваш зверь сыт и доволен. Не забывайте навещать его, и к концу декабря узнаете, каким он станет и что принесёт вам в подарок."
    ],
    "repeatText": [
      "Не забывайте навещать зверика, и к концу декабря узнаете, каким он станет и что принесёт вам в подарок."
    ]
  }
];
  // [[слово|подсказка]] в тексте обучения — слово с всплывающей подсказкой
  function tourParagraphs(paragraphs) {
    return paragraphs.map(function (p) {
      return "<p>" + esc(p).replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '<span class="tour-tip" tabindex="0" data-tip="$2">$1</span>') + "</p>";
    }).join("");
  }
  function tourSteps(mode, shared) { return TOUR_STEPS.filter(function (s) { return (!s.onlyDays || mode === "days") && (!s.shared || shared); }); }
  function chooserTemplate(mode, skipped) {
    var cards = Object.keys(PETS).map(function (k) {
      return '<button type="button" data-choose="' + k + '"><img src="' + sprite(k, "normal") + '" alt=""><b>' + PETS[k].name + "</b><small>" + PET_BLURB[k] + "</small></button>";
    }).join("");
    return '<div class="wrap panel lay-1" lang="ru"><header><h1>' + modeTitle(mode) + '</h1></header>' +
      '<div class="intro-tour" data-id="welcomeTour"' + (skipped ? " hidden" : "") + '><div class="tour-top"><h2>Добро пожаловать в питомник тамагочи!</h2><span class="tour-count">1 из ' + (tourSteps(mode, Shared.on()).length + 2) + '</span></div>' + tourParagraphs(TOUR_WELCOME) +
      '<button type="button" class="tour-skip" data-id="skipIntro">Пропустить обучение</button></div>' +
      '<div class="choose" data-id="choose">' + cards + "</div>" +
      '<div class="card confirm" data-id="confirm" hidden></div></div>';
  }
  // lay: 1 — одна колонка (телефон), 2 — две, 3 — три колонки на широком посте
  // Кличка: «Йольский кот Сеня». Даётся при заселении, хранится в состоянии зверя (s.nick).
  var NICK_MAX = 24;
  function cleanNick(v) { return String(v || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, NICK_MAX); }
  function petTitle(pet, nick) { return PETS[pet].name + (nick ? " " + nick : ""); }
  function nickField(val) {
    return '<label class="altsfield">Кличка, если хотите дать зверю имя' +
      '<input type="text" autocomplete="off" maxlength="' + NICK_MAX + '" data-id="nickInput" placeholder="например, Сеня" value="' + esc(val || "") + '"></label>';
  }
  function template(mode, petKey, lay, nick) {
    var debug = mode === "minutes";
    var title = debug
        ? "<h1>" + modeTitle(mode) + '</h1><p class="sub">' + esc(petTitle(petKey, nick)) + ". Одна минута здесь равна одному дню, весь цикл проходит за 31 минуту.</p>"
        : "<h1>" + esc(petTitle(petKey, nick)) + "</h1>";
    // обучение — тихая серая ссылка справа от имени; на телефоне рядом ещё переход к достижениям,
    // боковые блоки там уезжают во вторую колонку, которая листается вбок
    var phone = !lay || lay === "1";
    var header = '<header class="namehead"><div class="headtxt">' + title + '</div><div class="headr">' +
      '<button type="button" class="tour-link" data-id="tourStart">обучение</button>' +
      (phone ? '<button type="button" class="hop" data-id="toSide">Достижения →</button>' : "") + "</div></header>";
    var stage = '<section class="card" data-tour="stage">' +
      '<div class="when"><div class="date" data-id="date"></div><div class="clock"><span data-id="countdown"></span>' + (debug ? '<button type="button" data-id="pause">Пауза</button>' : "") + "</div></div>" +
      '<div class="stage"><img data-id="petimg" alt=""></div>' +
      '<div class="caption" data-id="caption"></div><p class="subcap" data-id="subcap" hidden></p>' +
      '<div class="preview" data-id="preview" hidden><span data-id="previewText"></span><button type="button" data-id="previewClose">Вернуться к игре</button></div>' +
      "</section>";
    var stats = '<section class="card statscard" data-id="statsCard"><h2>Показатели</h2><dl class="stats" data-id="stats"></dl></section>';
    var recv = '<section class="card recvcard"><h2>Ссылкоприемник</h2><form data-id="recv" class="col" style="gap:10px">' +
      (debug
        ? '<label>Текст вместо ссылки<textarea data-id="text" placeholder="Любой текст с меткой внутри, например: фываMYSолдж"></textarea></label>' +
          '<div class="row"><span class="legend">Примеры:</span>' +
          '<button type="button" class="chip" data-sample="mys">мысль</button><button type="button" class="chip" data-sample="zay">заявка</button>' +
          '<button type="button" class="chip" data-sample="pst">пост</button><button type="button" class="chip" data-sample="igr">игра</button>' +
          '<button type="button" class="chip" data-sample="pst" data-old="1">несвежий пост</button><button type="button" class="chip" data-sample="igr" data-old="1">просроченная игра</button></div>'
        : '<input type="text" inputmode="url" autocomplete="off" data-id="text" aria-label="Ссылка на сообщение" placeholder="Вставьте ссылку в ссылкоприемник">') +
      '<p class="result" data-id="result" role="status"></p>' +
      '<div class="duo">' +
      '<div class="half food"><button type="submit" class="primary" data-id="send">Отдать зверю</button>' +
      '<p class="btnhint" data-id="sendhint" hidden></p>' +
      '<p class="group">Что дает зверю насытиться:</p><ul class="notes tight food">' +
      (debug
        ? tipItem("<code>MYS</code> сообщение в разделе флуда — на 1 день", TIP_THOUGHT) + tipItem("<code>ZAY</code> заявка в «нужных» — на 2 дня", TIP_CLAIM) + tipItem("<code>PST</code> игровой пост — на 3 дня", TIP_POST)
        : tipItem("сообщение в разделе флуда — на 1 день", TIP_THOUGHT) + tipItem("заявка в «нужных» — на 2 дня", TIP_CLAIM) + tipItem("игровой пост — на 3 дня", TIP_POST)) +
      "</ul><details><summary>Пояснения</summary>" +
      "<p>Кормить зверика можно до трех раз в день, пока не заполнится шкала сытости. Размер желудка у него рассчитан максимум на три дня, включая сегодняшний. Если блюдо питательнее, чем требуется зверику, остаток пропадет.</p>" +
      "<p>Кормим только свежим: сообщениями в разделе флуда за сегодня, заявками и постами за сегодня или вчера. От несвежей еды у зверика начнётся несварение: весь запас еды обнулится, и два дня он пробудет на щадящей диете. На диете он ест только мысли, по одной в сутки, а чтобы выздороветь, два дня подряд ему нужно есть строго по одной мысли и быть поглаженным. Пока этого не случится, болезнь не пройдёт.</p>" +
      "<p>Одна кормежка — одна ссылка, второй раз она не сработает.</p>" +
      "<p>После 10 мыслей подряд зверику приедается однообразная еда, и он захочет чего-нибудь другого.</p>" +
      "<p>Если два дня подряд зверик оставался голодным, на третий он сбегает. Вернуть его можно только постом.</p></details></div>" +
      '<div class="half attn"><button type="button" class="attn" data-id="scratch">Погладить</button>' +
      '<p class="group">Что не дает зверю заскучать:</p><ul class="notes tight attn">' +
      tipItem("поглаживание — на 1 день", TIP_PET) +
      tipItem((debug ? "<code>IGR</code> " : "") + "сообщение в разделе игр и интерактивов — на 2 дня", TIP_GAME) +
      "</ul><details><summary>Пояснения</summary>" +
      "<p>Вам хватит одного поглаживания или игры с игрушкой из достижений, чтобы зверик был довольным до конца дня. Если хочется гладить его чаще, можно отключить лимит поглаживаний, но это только даст вам возможность гладить его чаще, а не продлит довольство от глажки." +
      '<button type="button" class="chip limit" data-id="petLimit">Отключить лимит</button></p>' +
      "<p>Сообщение в разделе игр и интерактивов продлевает довольство зверика до конца следующего дня, даже если сегодня вы его уже гладили или играли с игрушкой. Если шкала внимания заполнена, повторно принести игру не получится.</p>" +
      "<p>Если ссылка на сообщение в играх старее сегодняшней, зверик обижается и отворачивается на один день, отказываясь от знаков внимания и еды, но прогресс на этот день замораживается. Несите ему ссылки только на сегодняшние ответы в интерактивах. Вторая просроченная игра — последняя капля: зверик сбегает. Если вы его вернёте, счётчик просрочек начнётся заново.</p>" +
      "<p>Если два дня подряд зверику не хватало внимания, на третий он сбегает и приманивается обратно только на самое вкусное — пост.</p></details></div>" +
      "</div>" +
      '<div class="common"><p>Вставляем только свои сообщения.</p>' +
      (debug ? "" : '<p class="altsline" data-id="altsLine"></p><p class="altsline" data-id="sittersLine"></p>') +
      "<p>31 декабря ваш питомец нарядится и в знак благодарности принесет вам гостинец, а его изображение увековечится у вас в иконках.</p>" +
      (debug ? '<p class="legend">Отладка: метки в любом регистре, где угодно в тексте. <code>OLD</code> делает еду несвежей, а игру просроченной.</p>' : "") +
      '<span class="saving" data-id="saving"></span></div>' +
      "</form></section>";
    if (!debug) recv += '<section class="card" data-id="wardsCard" hidden><h2>Подопечные</h2><p class="legend">Звери, хозяева которых назначили петситтером вас или одного из ваших твинков. Приносите им свежие сообщения — свои, своих твинков или хозяина — и гладьте раз в день: хозяин получит всё, когда зайдёт.</p><div data-id="wards"></div></section>';
    var ctl = (debug ? '<section class="card"><h2>Отладка</h2><div class="row">' +
        '<button type="button" data-id="skip">Пропустить день</button><button type="button" data-id="auto">Идеальный уход до 31-го</button>' +
        '<button type="button" class="danger" data-id="reset">Начать заново с тем же зверем</button></div></section>' : "");
    var ach = '<section class="card achcard" data-id="achCard">' +
      '<div class="cuthead" role="button" tabindex="0" aria-expanded="false" data-id="achToggle">Достижения <span class="count" data-id="achCount"></span></div>' +
      '<div class="avail"><span class="lbl">Доступно:</span><span class="toys" data-id="toys"></span></div>' +
      '<ol class="achlist" data-id="achList" hidden></ol></section>';
    var back = '<button type="button" class="hop back" data-id="toMain">← К зверю</button>';
    var feast = '<section class="card feast" data-id="feastCard" hidden></section>';
    var fstats = '<section class="card side feast-stats" data-id="feastStats" hidden></section>';
    var log = '<section class="card logcard"><details data-id="logCut"><summary>Журнал</summary><ol class="log" data-id="log" style="margin-top:10px"></ol></details></section>';
    var others = '<section class="card side" data-id="othersCard" hidden><details data-id="othersCut"><summary>Другие звери <span class="count" data-id="othersCount"></span></summary><div data-id="others"></div></details></section>';
    var extras = (debug ? '<section class="card"><details><summary>Все картинки зверя</summary><div class="gallery" data-id="gallery"></div></details></section>' +
      '<section class="card"><details><summary>Что в тесте додумано</summary><ul class="notes">' +
      "<li>Новый зверь сразу ждёт первую кормёжку, внимание в день заведения уже засчитано.</li>" +
      "<li>Вернувшийся беглец получает сытость и внимание на один день.</li>" +
      "<li>Если за двое суток диеты не было мысли и поглаживания, болезнь тянется, пока они не появятся.</li>" +
      "<li>Вторая просроченная игра считается за весь цикл, а не за неделю.</li>" +
      "<li>На диете мысли кормят даже заскучавшего зверя, иначе ему нечего есть.</li>" +
      "<li>Зверь выбирается один раз и навсегда." + (debug ? " Кнопка сброса в отладке начинает всё сначала с тем же зверем." : "") + "</li>" +
      (debug ? "<li>Время идёт и при закрытой странице: вернёшься через десять минут, пройдёт десять дней.</li>" : "<li>Первый день — день, когда зверь заведён, даты в тесте настоящие, а не декабрьские.</li><li>Ссылка проверяется через API форума: автор, раздел и дата поста по Москве.</li>") +
      "<li>Прогресс хранится в личном хранилище форума: у каждого игрока свой, виден с любого устройства.</li>" +
      "</ul></details></section>" : "");
    var cols = lay === "c" ? [[ach, log], [header, stage, feast, stats, recv, ctl], [fstats, others, extras]]
      : lay === "3" ? [[header, stage, feast, stats], [recv, ctl], [fstats, ach, log, others, extras]]
      : lay === "2" ? [[header, stage, feast, stats, recv, ctl], [fstats, ach, log, others, extras]]
      : [[header, stage, feast, stats, recv, ctl], [back, fstats, ach, others, log, extras]];
    return '<div class="wrap lay-' + (lay || 1) + '" lang="ru"><div class="cols" data-id="cols">' +
      cols.map(function (c, i) { return '<div class="colx" data-col="' + i + '">' + c.join("") + "</div>"; }).join("") + "</div>" +
      '<div class="pop" data-id="pop" hidden></div></div>';
  }

  /* ---------- Один виджет ---------- */
  function Widget(host, mode) {
    this.mode = mode;
    this.clock = new Clock(mode);
    this.host = host;
    this.root = host.attachShadow({ mode: "open" });
    this.preview = null;
    this.data = null;
    this.saveTimer = null;
    var style = document.createElement("style");
    style.textContent = CSS;
    this.root.appendChild(style);
    var box = document.createElement("div");
    box.className = "pitbox";
    this.root.appendChild(box);
    this.box = box;
    if (window.UserID === 1) { box.innerHTML = '<div class="wrap panel"><p class="msg">Войди на форум, чтобы завести зверя.</p></div>'; return; }
    box.innerHTML = '<div class="wrap panel"><p class="msg">Питомник просыпается…</p></div>';
    var self = this;
    Store.load(mode).then(function (d) {
      // Сначала узнаём, что принесли петситтеры, чтобы пропущенные дни пересчитались вместе с этим
      if (!(d && d.key && mode === "days" && Shared.on())) return d;
      return Shared.list(mode).then(function (pets) { self.takeList(pets, d); return d; });
    }).then(function (d) {
      if (d && d.v === 2 && PETS[d.pet] && d.s) {
        self.data = d;
        if (!d.s.cal) d.s.cal = mode === "days" ? "real" : "dec";
        if (!d.s.ach) { achInit(d.s); self.queueSave(); }
        if (!d.key) { d.key = randomKey(); self.queueSave(); } else if (!needsLaunch(mode, d)) self.queuePush();
        if (needsLaunch(mode, d)) self.showLaunch(); else self.startGame();
      }
      else self.showChooser();
    });
  }
  function needsLaunch(mode, d) {
    return mode === "days" && !!d && !!d.s && !d.launched && Date.now() >= LAUNCH && d.s.adoptDay < mskDayIndex(LAUNCH);
  }
  // Плашка официального старта для тех, кто завёл зверя в тесте. Под ней — прежний экран
  // игрока, каким он был в последний день перед стартом, приглушённый и неактивный.
  Widget.prototype.showLaunch = function () {
    var self = this, d = this.data, P = PETS[d.pet];
    this.launchShown = true;
    if (!this.launchOrig) this.launchOrig = d.s;
    var snap = JSON.parse(JSON.stringify(this.launchOrig));
    var lastTest = Math.min(LAST_DAY, mskDayIndex(LAUNCH) - snap.adoptDay);
    while (snap.day < lastTest) nextDay(snap, true);
    snap.achNew = []; d.s = snap;
    this.lay = this.layoutFor(this.host.getBoundingClientRect().width);
    this.box.innerHTML = template(this.mode, d.pet, this.lay, this.launchOrig.nick);
    try { this.achSig = null; this.bindCuts(); this.renderAlts(); this.buildGallery(); this.render(); } catch (e) {}
    var game = this.box.firstElementChild;
    if (game) { game.inert = true; game.setAttribute("aria-hidden", "true"); }
    d.s = this.launchOrig;
    this.watchResize();
    var veil = document.createElement("div");
    veil.className = "launch-veil";
    veil.innerHTML = '<div class="wrap panel lay-1 launch" lang="ru" role="dialog" aria-modal="true" aria-labelledby="pitomnik-launch-title"><section class="card">' +
      '<h1 id="pitomnik-launch-title">Игра началась</h1><img src="' + sprite(d.pet, "normal") + '" alt="' + esc(petTitle(d.pet, this.launchOrig.nick)) + '">' +
      "<p>Это официальный старт игры, поэтому с сегодняшнего дня ваш прогресс обнуляется: дни, шкалы, журнал и достижения начинаются заново.</p>" +
      "<p><b>Оставить того же питомца или хотите сменить?</b></p>" + nickField(this.launchOrig.nick) +
      '<div class="row"><button type="button" class="primary" data-id="keepPet">Оставить: ' + esc(P.name) + '</button>' +
      '<button type="button" data-id="changePet">Сменить зверя</button></div></section></div>';
    this.box.appendChild(veil);
    this.$("keepPet").addEventListener("click", function () {
      var ni = self.$("nickInput");
      d.s = newPet(d.pet, self.mode); d.s.nick = cleanNick(ni && ni.value); d.launched = true;
      self.launchShown = false; self.launchOrig = null; self.queueSave(); self.startGame();
    });
    this.$("changePet").addEventListener("click", function () {
      d.launched = true; self.launchShown = false; self.launchOrig = null; self.skipIntro = true; self.lateOk = true; self.showChooser();
    });
  };
  Widget.prototype.showChooser = function () {
    var self = this;
    if (adoptClosed(this.mode) && !this.lateOk) {
      // Без своего зверя можно хотя бы посмотреть на чужих
      this.box.innerHTML = '<div class="wrap panel lay-1" lang="ru"><header><h1>' + modeTitle(this.mode) + '</h1></header>' +
        '<section class="card"><p class="msg">Заселение в питомник закрылось ' + CLOSE_DAY + ' декабря. Своего зверя уже не завести, но посмотреть на чужих можно.</p></section>' +
        (Shared.on() ? '<section class="card side" data-id="othersCard"><details data-id="othersCut" open><summary>Другие звери <span class="count" data-id="othersCount"></span></summary><div data-id="others"><p class="legend">Загружаю…</p></div></details></section>' : "") +
        "</div>";
      if (Shared.on()) {
        var guest = this;
        Shared.list(this.mode).then(function (pets) { guest.others = pets; guest.othersSig = null; guest.renderOthers(); });
      }
      return;
    }
    this.box.innerHTML = chooserTemplate(this.mode, this.skipIntro);
    var confirm = this.$("confirm"), grid = this.$("choose"), welcome = this.$("welcomeTour");
    this.$("skipIntro").addEventListener("click", function () { self.skipIntro = true; welcome.hidden = true; });
    this.root.querySelectorAll("[data-choose]").forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.dataset.choose;
        grid.hidden = true; welcome.hidden = true;
        confirm.hidden = false;
        confirm.innerHTML = (self.skipIntro ? "" : '<span class="tour-count">2 из ' + (tourSteps(self.mode, Shared.on()).length + 2) + '</span>') +
          '<img src="' + sprite(k, "normal") + '" alt=""><p class="petname">' + PETS[k].name + '</p><p class="tour-text">' + esc(TOUR_CHOICE) + "</p>" +
          nickField("") +
          (self.mode === "days" ? (self.skipIntro ? "" : '<p class="tour-text">' + esc(TOUR_ALTS) + '</p>') + '<label class="altsfield">Твинки или игрок-помощник, если хотите, чтобы их сообщения тоже кормили этого зверя' +
            '<input type="text" inputmode="numeric" autocomplete="off" data-id="altsInput" placeholder="номера профилей через запятую" value="' + esc(((self.data && self.data.alts) || []).join(", ")) + '"></label>' +
            '<p class="hint">Номер профиля — цифры в адресе профиля после <code>id=</code>. Можно оставить пустым и добавить потом.</p>' : "") +
          '<div class="row"><button type="button" class="primary" data-id="take">Взять</button><button type="button" data-id="back">Назад</button></div>' +
          (self.skipIntro ? "" : '<button type="button" class="tour-skip" data-id="skipConfirm">Пропустить обучение</button>');
        self.$("back").addEventListener("click", function () { confirm.hidden = true; grid.hidden = false; welcome.hidden = !!self.skipIntro; });
        var skip = self.$("skipConfirm");
        if (skip) skip.addEventListener("click", function () { self.skipIntro = true; skip.hidden = true; var count = confirm.querySelector(".tour-count"); if (count) count.hidden = true; });
        self.$("take").addEventListener("click", function () {
          var ai = self.$("altsInput"), ni = self.$("nickInput");
          var old = self.data || {}, ns = newPet(k, self.mode);
          ns.nick = cleanNick(ni && ni.value);
          self.data = { v: 2, pet: k, s: ns, key: old.key || randomKey(), alts: ai ? parseAlts(ai.value) : (old.alts || []), launched: true,
            ui: Object.assign({}, old.ui || {}, { tourDone: !!self.skipIntro, tourStep: 0, tourFirst: !self.skipIntro }) };
          self.queueSave();
          self.startGame();
        });
      });
    });
  };
  Widget.prototype.layoutFor = function (w) {
    var want = String(window.PITOMNIK_LAYOUT || WIDE_LAYOUT);
    return WIDE_FROM[want] && w >= WIDE_FROM[want] ? want : "1";
  };
  Widget.prototype.watchResize = function () {
    var self = this;
    if (this.resizeWatch || !window.ResizeObserver) return;
    this.resizeWatch = new ResizeObserver(function (en) {
      var lay = self.layoutFor(en[0].contentRect.width);
      if (lay === self.lay || !self.data) return;
      if (self.launchShown) { if (self.launchOrig) self.showLaunch(); }
      else if (self.box.querySelector(".cols")) self.startGame();
    });
    this.resizeWatch.observe(this.host);
  };
  Widget.prototype.startGame = function () {
    var self = this;
    var text = this.$("text"), kept = text ? text.value : "";
    this.lay = this.layoutFor(this.host.getBoundingClientRect().width);
    this.box.innerHTML = template(this.mode, this.data.pet, this.lay, this.data.s.nick);
    this.$("tourStart").addEventListener("click", function () { self.startTour(true); });
    this.achSig = null;
    if (kept) this.$("text").value = kept;
    this.bindCuts();
    this.renderAlts();
    if (this.data.alts && this.data.alts.length) loadAltNames(this.data.alts).then(function () { self.renderAlts(); });
    this.renderSitters();
    if (this.data.sitters && this.data.sitters.length) loadAltNames(this.data.sitters).then(function () { self.renderSitters(); });
    this.wardsSig = null; this.renderWards();
    this.watchResize();
    this.bind();
    this.tick();
    this.buildGallery();
    this.render();
    Remind.remember(this.mode, this.data);
    if (!this.timer) this.timer = setInterval(function () { self.tick(); }, 1000);
    if (Shared.on() && this.othersTimer) { this.$("othersCard").hidden = false; this.othersSig = null; this.renderOthers(); }
    if (Shared.on() && !this.othersTimer) {
      this.$("othersCard").hidden = false;
      this.loadOthers();
      this.othersTimer = setInterval(function () { self.loadOthers(); }, 5 * 60000);
      setInterval(function () { self.renderOthers(); }, 15000);
    }
    if (this.tourActive) { this.box.inert = true; this.renderTour(); }
    else if (this.data.ui && this.data.ui.tourFirst && !this.data.ui.tourDone) this.startTour(false);
  };

  /* ---------- Пошаговое знакомство с интерфейсом ---------- */
  Widget.prototype.startTour = function (repeat) {
    if (this.tourActive) return;
    var pop = this.$("pop");
    if (pop && !pop.hidden) return;
    var self = this, ui = this.data.ui || (this.data.ui = {});
    this.tourActive = true;
    this.tourRepeat = repeat;
    this.tourSteps = tourSteps(this.mode, Shared.on());
    this.tourIndex = repeat ? 0 : Math.max(0, Math.min(this.tourSteps.length - 1, Number(ui.tourStep) || 0));
    this.tourOriginal = { achOpen: !!ui.achOpen, logOpen: !!ui.logOpen, othersOpen: !!ui.othersOpen };
    this.tourDetails = [];
    this.tourPrevFocus = this.root.activeElement;
    this.box.inert = true;
    var layer = document.createElement("div");
    layer.className = "tour-layer"; layer.lang = "ru";
    layer.innerHTML = '<div class="tour-spot" aria-hidden="true"></div><div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="pitomnik-tour-title" tabindex="-1"><div class="tour-top"><h2 id="pitomnik-tour-title"></h2><span class="tour-count" data-tour-count></span></div><div class="tour-copy" data-tour-copy></div><div class="tour-actions"><button type="button" class="tour-skip" data-tour-skip>Пропустить обучение</button><button type="button" data-tour-prev>Назад</button><button type="button" class="primary" data-tour-next>Далее</button></div></div>';
    this.root.appendChild(layer); this.tourLayer = layer;
    var bubble = document.createElement("div");
    bubble.className = "tour-bubble"; bubble.setAttribute("role", "tooltip"); bubble.hidden = true;
    layer.appendChild(bubble);
    function showTip(el) {
      bubble.textContent = el.getAttribute("data-tip"); bubble.hidden = false; bubble.tipFor = el;
      var r = el.getBoundingClientRect(), bw = bubble.offsetWidth, bh = bubble.offsetHeight, vw = window.innerWidth;
      var x = Math.max(8, Math.min(vw - bw - 8, r.left + r.width / 2 - bw / 2));
      var y = r.top - bh - 6 >= 8 ? r.top - bh - 6 : r.bottom + 6;
      bubble.style.left = x + "px"; bubble.style.top = y + "px";
    }
    function hideTip() { bubble.hidden = true; bubble.tipFor = null; }
    this.tourHideTip = hideTip;
    layer.addEventListener("mouseover", function (e) { var el = e.target.closest && e.target.closest(".tour-tip"); if (el) showTip(el); });
    layer.addEventListener("mouseout", function (e) { var el = e.target.closest && e.target.closest(".tour-tip"); if (el && !el.contains(e.relatedTarget)) hideTip(); });
    layer.addEventListener("focusin", function (e) { if (e.target.classList && e.target.classList.contains("tour-tip")) showTip(e.target); });
    layer.addEventListener("focusout", function (e) { if (e.target.classList && e.target.classList.contains("tour-tip")) hideTip(); });
    layer.addEventListener("click", function (e) {
      var el = e.target.closest && e.target.closest(".tour-tip");
      if (el) { if (bubble.tipFor === el && !bubble.hidden) hideTip(); else showTip(el); } else hideTip();
    });
    layer.querySelector(".tour-card").addEventListener("scroll", hideTip);
    layer.querySelector("[data-tour-prev]").addEventListener("click", function () { self.moveTour(-1); });
    layer.querySelector("[data-tour-next]").addEventListener("click", function () { self.moveTour(1); });
    layer.querySelector("[data-tour-skip]").addEventListener("click", function () { self.endTour(); });
    layer.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); self.endTour(); return; }
      var onBtn = e.target && e.target.tagName === "BUTTON";
      if (e.key === "ArrowRight" || (e.key === "Enter" && !onBtn)) { e.preventDefault(); self.moveTour(1); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); self.moveTour(-1); return; }
      if (e.key !== "Tab") return;
      var buttons = Array.prototype.filter.call(layer.querySelectorAll("button"), function (b) { return !b.disabled; });
      if (!buttons.length) return;
      var first = buttons[0], last = buttons[buttons.length - 1], active = self.root.activeElement;
      if (e.shiftKey && (active === first || buttons.indexOf(active) < 0)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || buttons.indexOf(active) < 0)) { e.preventDefault(); first.focus(); }
    });
    layer.addEventListener("wheel", function (e) { if (!e.target.closest(".tour-card")) e.preventDefault(); }, { passive: false });
    this.tourPosition = function () { if (self.tourActive) self.placeTour(false); };
    window.addEventListener("resize", this.tourPosition);
    window.addEventListener("scroll", this.tourPosition, true);
    this.renderTour();
  };
  Widget.prototype.moveTour = function (delta) {
    if (!this.tourActive) return;
    var next = this.tourIndex + delta;
    if (next >= this.tourSteps.length) { this.endTour(); return; }
    if (next < 0) return;
    this.tourIndex = next;
    if (!this.tourRepeat) { this.data.ui.tourStep = next; this.queueSave(); }
    this.renderTour();
  };
  Widget.prototype.tourTargets = function (step) {
    var visible = function (el) { return el.getClientRects().length > 0 && !el.closest("[hidden]"); };
    var found = Array.prototype.filter.call(this.root.querySelectorAll(step.sel), visible);
    if (!found.length && step.fallback) found = Array.prototype.filter.call(this.root.querySelectorAll(step.fallback), visible);
    return found;
  };
  Widget.prototype.renderTour = function () {
    if (!this.tourActive || !this.tourLayer) return;
    var step = this.tourSteps[this.tourIndex], layer = this.tourLayer, ui = this.data.ui;
    // Раскрываем только текущий кат; временное раскрытие не должно менять предпочтения игрока.
    this.tourDetails.forEach(function (x) { if (x.el.isConnected) x.el.open = x.open; });
    this.tourDetails = [];
    if (step.open) {
      var detail = this.root.querySelector(step.open);
      if (detail) { this.tourDetails.push({ el: detail, open: detail.open }); detail.open = true; }
    }
    this.achSig = null;
    this.renderAch(!!(this.state().runaway || this.state().sulkDay === this.state().day || isFinal(this.state())));
    var offset = this.tourRepeat ? 0 : 2;
    layer.querySelector("[data-tour-count]").textContent = (this.tourIndex + 1 + offset) + " из " + (this.tourSteps.length + offset);
    layer.querySelector("h2").textContent = step.title;
    var copy = this.mode === "minutes" && step.debugText ? step.debugText : (this.tourRepeat && step.repeatText ? step.repeatText : step.text);
    if (this.tourHideTip) this.tourHideTip();
    layer.querySelector("[data-tour-copy]").innerHTML = tourParagraphs(copy);
    var last = this.tourIndex === this.tourSteps.length - 1;
    layer.querySelector("[data-tour-prev]").hidden = this.tourIndex === 0;
    layer.querySelector("[data-tour-skip]").hidden = last;
    var next = layer.querySelector("[data-tour-next]");
    next.textContent = last ? "Начать заботиться о зверике" : "Далее";
    layer.querySelector(".tour-card").scrollTop = 0;
    this.placeTour(true);
    // фокус на карточке, а не на «Далее»: без обводки у кнопки, Enter и стрелки листают шаги
    var card = layer.querySelector(".tour-card"), keep = this.root.activeElement;
    if (!keep || !card.contains(keep) || keep.hidden) { try { card.focus({ preventScroll: true }); } catch (e) { card.focus(); } }
  };
  Widget.prototype.placeTour = function (reveal) {
    if (!this.tourActive || !this.tourLayer) return;
    var layer = this.tourLayer, step = this.tourSteps[this.tourIndex], card = layer.querySelector(".tour-card"), spot = layer.querySelector(".tour-spot");
    var targets = this.tourTargets(step), vw = window.innerWidth, vh = window.innerHeight;
    function bounds() {
      var r = targets.map(function (t) { return t.getBoundingClientRect(); });
      return { left: Math.min.apply(null, r.map(function (x) { return x.left; })), right: Math.max.apply(null, r.map(function (x) { return x.right; })), top: Math.min.apply(null, r.map(function (x) { return x.top; })), bottom: Math.max.apply(null, r.map(function (x) { return x.bottom; })) };
    }
    if (reveal && targets.length) {
      var cols = this.$("cols"), col = targets[0].closest(".colx");
      if (this.lay === "1" && cols && col) {
        cols.scrollLeft = col.offsetLeft - cols.firstElementChild.offsetLeft;
      }
      var before = bounds(), room = Math.max(80, vh - card.offsetHeight - 36);
      var aim = Math.max(14, (room - Math.min(room, before.bottom - before.top)) / 2 + 8);
      window.scrollBy(0, before.top - aim);
    }
    var b = targets.length ? bounds() : null;
    var left = b ? Math.max(4, b.left - 6) : 0, right = b ? Math.min(vw - 4, b.right + 6) : 0;
    var top = b ? Math.max(4, b.top - 6) : 0, bottom = b ? Math.min(vh - 4, b.bottom + 6) : 0;
    var visible = b && right > left && bottom > top;
    layer.classList.toggle("no-spot", !visible);
    if (visible) { spot.style.left = left + "px"; spot.style.top = top + "px"; spot.style.width = (right-left) + "px"; spot.style.height = (bottom-top) + "px"; }
    var h = card.offsetHeight, y = Math.max(8, vh-h-12);
    if (visible && bottom+12+h <= vh-8) y = bottom+12;
    else if (visible && top-12-h >= 8) y = top-12-h;
    else if (!visible) y = Math.max(8, (vh-h)/2);
    card.style.top = y + "px";
  };
  Widget.prototype.endTour = function () {
    if (!this.tourActive) return;
    this.tourActive = false;
    var ui = this.data.ui || (this.data.ui = {});
    this.tourDetails.forEach(function (x) { if (x.el.isConnected) x.el.open = x.open; });
    ui.achOpen = this.tourOriginal.achOpen;
    ui.logOpen = this.tourOriginal.logOpen;
    ui.othersOpen = this.tourOriginal.othersOpen;
    var log = this.$("logCut"), others = this.$("othersCut");
    if (log) log.open = ui.logOpen;
    if (others) others.open = ui.othersOpen;
    ui.tourDone = true; ui.tourFirst = false; delete ui.tourStep;
    window.removeEventListener("resize", this.tourPosition);
    window.removeEventListener("scroll", this.tourPosition, true);
    this.tourLayer.remove(); this.tourLayer = null;
    this.box.inert = false; this.achSig = null;
    this.queueSave(); this.render();
    var stage = this.root.querySelector("[data-tour='stage']");
    if (this.lay === "1") { var cols = this.$("cols"); if (cols) cols.scrollLeft = 0; }
    if (stage) stage.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  // Каты журнала и соседей: по умолчанию закрыты, выбор игрока запоминается вместе со зверем
  Widget.prototype.bindCuts = function () {
    var self = this, ui = this.data.ui || (this.data.ui = {});
    [["logCut", "logOpen"], ["othersCut", "othersOpen"]].forEach(function (c) {
      var el = self.$(c[0]);
      if (!el) return;
      el.open = !!ui[c[1]];
      setTimeout(function () {
        el.addEventListener("toggle", function () {
          if (c[0] === "othersCut" && el.open) self.sizeOthers();
          if (self.tourActive || ui[c[1]] === el.open) return;
          ui[c[1]] = el.open;
          self.queueSave();
        });
      }, 0);
    });
  };
  // Окно с соседями на компьютере: по умолчанию 15 зверей; игрок тянет уголок,
  // окно прилипает к целым строкам, а число строк запоминается вместе со зверем
  Widget.prototype.sizeOthers = function () {
    var self = this, ob = this.root.querySelector(".othersbox.drag");
    if (!ob || ob.offsetParent === null) return;
    var ui = this.data ? (this.data.ui || (this.data.ui = {})) : (this.guestUi || (this.guestUi = {}));
    var rowBottoms = function () {
      var top = ob.getBoundingClientRect().top, seen = {}, out = [];
      ob.querySelectorAll(".others li").forEach(function (li) {
        var r = li.getBoundingClientRect(), key = Math.round(r.top - top);
        if (!seen[key]) { seen[key] = true; out.push(Math.ceil(r.bottom - top)); }
        else out[out.length - 1] = Math.max(out[out.length - 1], Math.ceil(r.bottom - top));
      });
      return out;
    };
    var setRows = function (n) {
      var b = rowBottoms();
      if (!b.length) return;
      n = Math.max(1, Math.min(n, b.length));
      var h = b[n - 1] + 2;
      self.autoH = h; ob.style.height = h + "px";
      return n;
    };
    var perRow = Math.max(1, Math.round(ob.clientWidth / Math.max(1, (ob.querySelector(".others li") || ob).getBoundingClientRect().width + 8)));
    setRows(ui.othersRows || Math.ceil(15 / perRow));
    if (window.ResizeObserver && !ob.__watched) {
      ob.__watched = true;
      new ResizeObserver(function () {
        var now = Math.round(ob.getBoundingClientRect().height);
        if (!now || Math.abs(now - (self.autoH || 0)) < 3) return;
        clearTimeout(self.dragSnap);
        self.dragSnap = setTimeout(function () {
          var b = rowBottoms(), n = 0;
          while (n < b.length && b[n] <= now + 2) n++;
          n = setRows(n || 1);
          if (n && n !== ui.othersRows) { ui.othersRows = n; delete ui.othersH; if (self.data) self.queueSave(); }
        }, 300);
      }).observe(ob);
    }
  };
  Widget.prototype.petFree = function () { return !!(this.data && this.data.ui && this.data.ui.petFree); };
  Widget.prototype.renderAlts = function () {
    var line = this.$("altsLine"), self = this;
    if (!line) return;
    var alts = this.data.alts || [];
    line.innerHTML = "Твинки и помощники, чьи сообщения тоже считаются: " + (alts.length ? alts.map(function (id) { return esc(altLabel(id)); }).join(", ") : "не указаны") +
      ' · <button type="button" class="linkish" data-id="altsEdit">' + (alts.length ? "изменить" : "добавить") + "</button>";
    this.$("altsEdit").addEventListener("click", function () {
      line.innerHTML = '<input type="text" inputmode="numeric" autocomplete="off" data-id="altsEditInput" placeholder="номера профилей через запятую" value="' + esc(alts.join(", ")) + '">' +
        '<span class="row" style="margin-top:6px"><button type="button" class="attn" data-id="altsSave">Сохранить</button><button type="button" data-id="altsCancel">Отмена</button></span>';
      self.$("altsEditInput").focus();
      self.$("altsCancel").addEventListener("click", function () { self.renderAlts(); });
      self.$("altsSave").addEventListener("click", function () {
        self.data.alts = parseAlts(self.$("altsEditInput").value);
        self.queueSave();
        loadAltNames(self.data.alts).then(function () { self.renderAlts(); });
      });
    });
  };
  // Петситтеры зверя: кто может приносить ему еду и внимание, пока хозяина нет
  Widget.prototype.renderSitters = function () {
    var line = this.$("sittersLine"), self = this;
    if (!line) return;
    if (!Shared.on()) { line.hidden = true; return; }
    var ids = this.data.sitters || [];
    line.innerHTML = "Петситтеры, которые присмотрят за зверем без вас: " + (ids.length ? ids.map(function (id) { return esc(altLabel(id)); }).join(", ") : "не назначены") +
      ' · <button type="button" class="linkish" data-id="sittersEdit">' + (ids.length ? "изменить" : "назначить") + "</button>";
    this.$("sittersEdit").addEventListener("click", function () {
      line.innerHTML = '<input type="text" inputmode="numeric" autocomplete="off" data-id="sittersInput" placeholder="номера профилей через запятую" value="' + esc(ids.join(", ")) + '">' +
        '<span class="hint">Номер профиля — цифры в адресе профиля после <code>id=</code>. Можно вписать любой профиль игрока: присматривать он сможет с того своего профиля, где у него зверь и где этот профиль записан в твинках.</span>' +
        '<span class="row" style="margin-top:6px"><button type="button" class="attn" data-id="sittersSave">Сохранить</button><button type="button" data-id="sittersCancel">Отмена</button></span>';
      self.$("sittersInput").focus();
      self.$("sittersCancel").addEventListener("click", function () { self.renderSitters(); });
      self.$("sittersSave").addEventListener("click", function () {
        var me = String(window.UserID);
        self.data.sitters = parseAlts(self.$("sittersInput").value).filter(function (id) { return id !== me; }).slice(0, 5);
        self.queueSave();
        loadAltNames(self.data.sitters).then(function () { self.renderSitters(); });
      });
    });
  };
  // Подопечные: звери других игроков, которым я петситтер
  Widget.prototype.wardState = function (p) {
    var st = JSON.parse(JSON.stringify(p.state));
    st.log = []; st.eaten = [];
    if (!st.cal) st.cal = "real";
    replay(st, p.pending || [], this.clock.day(st), true);
    return st;
  };
  Widget.prototype.renderWards = function () {
    var card = this.$("wardsCard"), box = this.$("wards"), self = this;
    if (!card || !box || this.mode !== "days") return;
    var wards = this.wards || [];
    card.hidden = !wards.length;
    if (!wards.length) return;
    var sig = JSON.stringify(wards.map(function (p) { return [p.user_id, p.updated, (p.pending || []).length]; })) + this.clock.day(this.data.s);
    if (sig === this.wardsSig) return;
    this.wardsSig = sig;
    var keep = {};
    box.querySelectorAll("input[data-ward]").forEach(function (i) { keep[i.dataset.ward] = i.value; });
    box.innerHTML = wards.map(function (p) {
      var st = self.wardState(p), v = view(st, self.clock.slot(st)), d = st.day;
      var food = st.runaway ? "в бегах" : st.fedUntil >= d ? "сыт по " + dateOf(st, st.fedUntil) : "голоден " + (d - st.fedUntil) + "-й день из 2";
      var attn = st.runaway ? "" : st.attnUntil >= d ? "внимания хватит по " + dateOf(st, st.attnUntil) : "скучает " + (d - st.attnUntil) + "-й день из 2";
      var bad = st.runaway || st.fedUntil < d || st.attnUntil < d;
      var oid = String(p.user_id);
      return '<div class="ward" data-owner="' + esc(oid) + '"><img data-art data-fb="' + sprite(p.pet, "normal") + '" src="' + art(p.pet, v.key, "normal") + '" alt=""' + (v.key === "runaway" ? ' class="scene"' : "") + ">" +
        '<div class="wbody"><b>' + esc(petTitle(p.pet, cleanNick(st.nick))) + '</b><span class="legend">хозяин: <a href="/profile.php?id=' + encodeURIComponent(oid) + '" target="_top">' + esc(String(p.name || "профиль " + oid)) + "</a></span>" +
        '<span class="wstat' + (bad ? " bad" : "") + '">' + esc(st.runaway ? "В бегах. Приманить можно свежим игровым постом." : cap(food) + (attn ? ", " + attn : "") + ".") + (st.sick ? " Несварение: только мысли" + sickNeeds(st.sick) + "." : "") + "</span>" +
        '<div class="wrow"><input type="text" inputmode="url" autocomplete="off" data-ward="' + esc(oid) + '" placeholder="Ссылка на сообщение" value="' + esc(keep[oid] || "") + '">' +
        '<button type="button" class="primary" data-wsend="' + esc(oid) + '">Отнести</button><button type="button" class="attn" data-wpet="' + esc(oid) + '">Погладить</button></div>' +
        '<p class="result" data-wres="' + esc(oid) + '" role="status"></p></div></div>';
    }).join("");
    watchArt(box);
    box.querySelectorAll("[data-wsend]").forEach(function (b) { b.addEventListener("click", function () { self.wardSend(b.dataset.wsend, false); }); });
    box.querySelectorAll("[data-wpet]").forEach(function (b) { b.addEventListener("click", function () { self.wardSend(b.dataset.wpet, true); }); });
    box.querySelectorAll("input[data-ward]").forEach(function (i) { i.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); self.wardSend(i.dataset.ward, false); } }); });
  };
  Widget.prototype.wardSend = function (oid, petting) {
    var self = this, p = (this.wards || []).filter(function (w) { return String(w.user_id) === oid; })[0];
    var res = this.root.querySelector('[data-wres="' + oid + '"]'), input = this.root.querySelector('input[data-ward="' + oid + '"]');
    var say2 = function (text, tone) { if (res) { res.textContent = text; res.className = "result " + (tone || ""); } };
    if (!p || this.wardBusy) return;
    var st = this.wardState(p), sim = JSON.parse(JSON.stringify(st));
    var send = function (kind, item, okText) {
      self.wardBusy = true; say2("Несу…", "");
      Shared.deliver(self.mode, self.data, oid, kind, item).then(function (j) {
        self.wardBusy = false;
        if (!j || !j.ok) {
          var why = { "not sitter": "Хозяин не назначил вас петситтером.", "duplicate": "Это уже приносили.", "scratched": "Сегодня зверя уже гладили.", "key mismatch": "Таблица не узнала ваш ключ: откройте своего зверя и попробуйте снова.", "no sitter row": "Сначала откройте своего зверя: таблица ещё не знает ваш ключ." }[j && j.error] || "Не получилось, попробуйте ещё раз.";
          say2(why, "warn"); return;
        }
        p.pending = (p.pending || []).concat([j.item]);
        if (input && !petting) input.value = "";
        self.wardsSig = null; self.renderWards(); say2Later(okText);
      });
    };
    var say2Later = function (text) { var r = self.root.querySelector('[data-wres="' + oid + '"]'); if (r) { r.textContent = text; r.className = "result good"; } };
    if (petting) {
      if (sim.runaway) return say2("Гладить некого: зверь в бегах.", "warn");
      if (sim.sulkDay === sim.day) return say2("Зверь обижен до полуночи.", "warn");
      if (sim.attnUntil >= sim.day && !(sim.sick && !sim.sick.scratch)) return say2("На сегодня внимания ему хватает.", "warn");
      return send("scratch", "", "Погладили. Хозяин увидит это в журнале.");
    }
    var raw = input ? input.value : "";
    // Нести можно своё, своих твинков, хозяина и его твинков
    var authors = [oid].concat((this.data.alts || []).map(String), ((p.state && p.state.alts) || []).map(String));
    checkLink(raw, authors).then(function (c) {
      if (c.error) return say2(c.error, "warn");
      if (c.stale) return say2("Петситтер приносит только свежее: " + c.label.toLowerCase(), "warn");
      var r = apply(sim, c.type, false, c.key);
      if (!r.ok) return say2(r.text, "warn");
      send(c.type, c.key, "Отнесено: " + c.label.charAt(0).toLowerCase() + c.label.slice(1) + " " + r.text);
    });
  };
  Widget.prototype.queuePush = function () {
    var self = this;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(function () { Shared.push(self.mode, self.data); }, 1500);
  };
  Widget.prototype.loadOthers = function () {
    var self = this;
    if (this.listFresh && Date.now() - this.listFresh < 30000) { this.renderOthers(); this.renderWards(); return; }
    Shared.list(this.mode).then(function (pets) { self.takeList(pets); self.renderOthers(); self.renderWards(); });
  };
  // Общий список: соседи, свои принесённые петситтером вещи и звери, за которыми я присматриваю
  Widget.prototype.takeList = function (pets, data) {
    var me = String(window.UserID);
    this.others = pets; this.othersSig = null; this.wardsSig = null; this.listFresh = pets ? Date.now() : 0;
    if (!pets) return;
    var mine = pets.filter(function (p) { return String(p.user_id) === me; })[0];
    this.myPending = (mine && mine.pending) || [];
    // Я петситтер, если хозяин вписал меня или любого из моих твинков
    var own = data || this.data, selves = [me].concat(((own && own.alts) || []).map(String));
    this.wards = pets.filter(function (p) {
      if (String(p.user_id) === me || !PETS[p.pet] || !p.state || typeof p.state !== "object") return false;
      var sit = (p.state.sitters || []).map(String);
      return selves.some(function (id) { return sit.indexOf(id) !== -1; });
    });
  };
  Widget.prototype.renderOthers = function () {
    var box = this.$("others");
    if (!box || this.others === undefined) return;
    if (this.others === null) { box.innerHTML = '<p class="legend">Общая таблица не ответила, попробую позже.</p>'; return; }
    var me = String(window.UserID), clock = this.clock, self = this;
    var rows = this.others.filter(function (p) { return String(p.user_id) !== me && PETS[p.pet] && p.state && typeof p.state === "object"; }).map(function (p) {
      var st = JSON.parse(JSON.stringify(p.state));
      st.log = []; st.eaten = [];
      if (!st.cal) st.cal = self.mode === "days" ? "real" : "dec";
      replay(st, p.pending || [], clock.day(st), true);
      var v = view(st, clock.slot(st)), away = !!st.runaway;
      var fed = away ? 0 : Math.max(0, Math.min(3, st.fedUntil - st.day + 1));
      var attn = away ? 0 : Math.max(0, Math.min(2, st.attnUntil - st.day + 1));
      return { id: String(p.user_id), name: String(p.name || "Игрок " + p.user_id), pet: p.pet, nick: cleanNick(st.nick), key: v.key, text: away ? "В бегах с " + dateOf(st, st.runaway.day) : v.text, fed: fed, attn: attn };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); });
    var sig = JSON.stringify(rows) + (this.othersAll ? "+all" : "");
    if (sig === this.othersSig) return;
    this.othersSig = sig;
    var cnt0 = this.$("othersCount"); if (cnt0) cnt0.textContent = rows.length ? "(" + rows.length + ")" : "";
    if (!rows.length) { box.innerHTML = '<p class="legend">Пока здесь пусто. Звери появятся, когда их хозяева откроют эту тему.</p>'; return; }
    var canDrag = !!(window.matchMedia && window.matchMedia("(pointer: fine)").matches && window.CSS && typeof window.CSS.supports === "function" && window.CSS.supports("resize", "vertical"));
    var total = rows.length, shown = canDrag || this.othersAll ? rows : rows.slice(0, 15);
    var cnt = this.$("othersCount"); if (cnt) cnt.textContent = total ? "(" + total + ")" : "";
    box.innerHTML = '<div class="othersbox' + (canDrag ? " drag" : "") + '"' + (canDrag ? ' title="Потяни за нижний правый уголок, чтобы показать больше или меньше"' : "") + '><ol class="others">' + shown.map(function (r) {
      return '<li tabindex="0"><img data-art data-fb="' + sprite(r.pet, "petted") + '" src="' + art(r.pet, r.key, "petted") + '" alt="' + esc(PETS[r.pet].name) + '" loading="lazy"' + (r.key === "runaway" ? ' class="scene"' : "") + ">" +
        '<a href="/profile.php?id=' + encodeURIComponent(r.id) + '" target="_top">' + esc(r.name) + '</a><span class="pet">' + esc(petTitle(r.pet, r.nick)) + "</span><small>" + esc(r.text) + "</small>" +
        '<div class="bars" title="Сытость и внимание">' + meter(r.fed, 3, "food") + meter(r.attn, 2, "attn") + "</div></li>";
    }).join("") + "</ol></div>" +
      (canDrag ? '<p class="dragnote">тяни за уголок ↗</p>' : "") +
      (!canDrag && total > 15 ? '<button type="button" class="more" data-id="othersMore">' + (this.othersAll ? "Свернуть" : "Показать всех (" + total + ")") + "</button>" : "");
    var more = box.querySelector('[data-id="othersMore"]');
    if (more) more.addEventListener("click", function () { self.othersAll = !self.othersAll; self.othersSig = null; self.renderOthers(); });
    watchArt(box);
    if (canDrag) this.sizeOthers();
  };
  Widget.prototype.$ = function (id) { return this.root.querySelector('[data-id="' + id + '"]'); };
  Widget.prototype.state = function () { return this.data.s; };
  Widget.prototype.queueSave = function () {
    var self = this;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(function () {
      var el = self.$("saving"); if (el) el.textContent = "сохраняю…";
      Store.save(self.mode, self.data).then(function (ok) { if (el) el.textContent = ok ? "" : "не сохранилось, попробую при следующем действии"; });
      Remind.remember(self.mode, self.data);
      self.queuePush();
    }, 1000);
  };
  Widget.prototype.tick = function () {
    if (this.launchShown || !this.data || !this.box.querySelector(".cols")) return;
    if (needsLaunch(this.mode, this.data)) { this.showLaunch(); return; }
    var changed = false, s = this.data.s, target = this.clock.day(s), mine = this.mode === "days" ? this.myPending || [] : [];
    if (s.day < target) changed = true;
    var used = replay(s, mine, target, false);
    if (finalLog(s)) changed = true;
    if (used.length) {
      changed = true; this.myPending = mine.filter(function (it) { return used.indexOf(it.id) === -1; });
      var self = this;
      Shared.ack(this.mode, this.data, used);
      this.showResult({ text: "Петситтер приходил: принесённое уже в журнале.", tone: "good" });
    }
    if (changed) this.queueSave();
    if (this.box.querySelector(".cols")) this.render();
  };
  Widget.prototype.showResult = function (r) { var el = this.$("result"); el.textContent = r.text; el.className = "result " + (r.tone || ""); };
  Widget.prototype.sample = function (code, old) {
    var abc = "абвгдеёжзийклмнопрстуфхцчшщыэюя";
    var rnd = function (n) { var s = ""; for (var i = 0; i < n; i++) s += abc[Math.floor(Math.random() * abc.length)]; return s; };
    return rnd(8 + Math.floor(Math.random() * 10)) + code.toUpperCase() + rnd(6) + (old ? "OLD" : "") + rnd(8);
  };
  Widget.prototype.bind = function () {
    var self = this;
    this.$("recv").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = self.$("text"), send = self.$("send");
      var done = function (r) {
        self.showResult(r);
        if (r.ok) input.value = "";
        self.preview = null; self.queueSave(); self.render();
      };
      var bs = buttonStates(self.state(), !!input.value.trim(), self.petFree());
      if (self.checking || bs.send.lock) return;
      if (self.mode === "minutes") { self.tick(); done(receive(self.state(), input.value)); return; }
      self.checking = true; send.disabled = true;
      self.showResult({ text: "Проверяю ссылку…", tone: "" });
      checkLink(input.value, self.data.alts).then(function (c) {
        self.checking = false; self.render();
        if (c.error) { self.showResult({ text: c.error, tone: "warn" }); return; }
        self.tick();
        var s = self.state();
        if (s.eaten.indexOf(c.key) !== -1) { self.showResult({ text: c.label + " Это сообщение уже было: каждое работает один раз.", tone: "warn" }); return; }
        var r = apply(s, c.type, c.stale, c.key);
        done({ ok: r.ok, text: c.label + " " + r.text, tone: r.tone });
      });
    });
    // Вставили ссылку — кнопка сразу оживает
    this.$("text").addEventListener("input", function () { self.render(); });
    // Enter в поле работает так же, как нажатие на «Отдать зверю»
    this.$("text").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.shiftKey || self.$("text").tagName === "TEXTAREA") return;
      e.preventDefault();
      var form = self.$("recv");
      if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true }));
    });
    this.root.querySelectorAll("[data-sample]").forEach(function (b) {
      b.addEventListener("click", function () { self.$("text").value = self.sample(b.dataset.sample, b.dataset.old); self.$("text").focus(); });
    });
    this.$("scratch").addEventListener("click", function () {
      if (self.$("scratch").disabled) return;
      self.tick(); self.showResult(scratch(self.state()));
 self.preview = null; self.queueSave(); self.render(); });
    this.$("previewClose").addEventListener("click", function () { self.preview = null; self.render(); });
    var petimg = this.$("petimg");
    petimg.addEventListener("error", function () {
      var src = petimg.getAttribute("src");
      if (src && !missing[src]) { missing[src] = true; self.render(); }
    });
    // Достижения: кат запоминается, игрушки работают как поглаживание
    var achToggle = this.$("achToggle");
    var flipAch = function () {
      var ui = self.data.ui || (self.data.ui = {});
      ui.achOpen = !ui.achOpen; self.queueSave(); self.render();
    };
    achToggle.addEventListener("click", flipAch);
    achToggle.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flipAch(); } });
    this.$("achCard").addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-toy]");
      if (!b || b.disabled) return;
      self.tick(); self.showResult(scratch(self.state(), b.getAttribute("data-toy")));
      self.preview = null; self.queueSave(); self.render();
      if (self.lay === "1") self.hop(0);
    });
    var toSide = this.$("toSide"), toMain = this.$("toMain");
    if (toSide) toSide.addEventListener("click", function () { self.hop(1); });
    if (toMain) toMain.addEventListener("click", function () { self.hop(0); });
    this.root.querySelectorAll("button.info").forEach(function (info) {
      info.addEventListener("click", function () {
        var tip = info.nextElementSibling;
        tip.hidden = !tip.hidden;
        info.setAttribute("aria-expanded", String(!tip.hidden));
      });
    });
    this.$("petLimit").addEventListener("click", function () {
      var ui = self.data.ui || (self.data.ui = {});
      ui.petFree = !ui.petFree;
      self.queueSave(); self.render();
    });
    var reset = this.$("reset"), armed = false;
    if (reset) reset.addEventListener("click", function () {
      if (!armed) { armed = true; reset.textContent = "Точно? Нажми ещё раз"; setTimeout(function () { armed = false; reset.textContent = "Начать заново с тем же зверем"; }, 4000); return; }
      armed = false; reset.textContent = "Начать заново с тем же зверем";
      self.data.s = newPet(self.data.pet, self.mode);
      self.preview = null; self.showResult({ text: "Всё сначала: зверь тот же, прогресс сброшен.", tone: "" }); self.queueSave(); self.render();
    });
    if (this.mode !== "minutes") return;
    this.$("pause").addEventListener("click", function () {
      var s = self.state();
      if (s.pausedAt) { s.start += Date.now() - s.pausedAt; s.pausedAt = null; } else s.pausedAt = Date.now();
      self.queueSave(); self.render();
    });
    this.$("skip").addEventListener("click", function () {
      var s = self.state();
      if (s.day >= LAST_DAY) return;
      var e = (s.pausedAt || Date.now()) - s.start;
      s.start -= (Math.floor(e / MINUTE_DAY_MS) + 1) * MINUTE_DAY_MS - e;
      self.tick();
    });
    this.$("auto").addEventListener("click", function () {
      var s = self.state(), from = s.day;
      if (s.runaway) feed(s, "post", false);
      while (s.day < LAST_DAY) {
        if (!s.sick && s.fedUntil < s.day) { s.fedUntil = Math.min(LAST_DAY, s.day + 2); s.streak = 0; s.bored = false; }
        if (s.sick) { if (s.fedUntil < s.day) s.fedUntil = s.day; s.sick.thought = true; s.sick.scratch = true; }
        s.sulkDay = null;
        s.attnUntil = Math.max(s.attnUntil, s.day);
        nextDay(s, true);
      }
      s.log.splice(s.log.length - 1, 0, { day: LAST_DAY, text: "Перемотка с " + dateOf(s, from) + " по " + dateOf(s, LAST_DAY) + ": пост раз в три дня и поглаживание каждый день.", tone: "" });
      s.start = (s.pausedAt || Date.now()) - (LAST_DAY - 1) * MINUTE_DAY_MS;
      self.showResult({ text: "Перемотано до последнего дня.", tone: "" });
      self.queueSave(); self.render();
    });
  };
  // Телефон: прокрутка ко второй колонке и обратно
  Widget.prototype.hop = function (i) {
    var cols = this.$("cols"), col = this.root.querySelector('[data-col="' + i + '"]');
    if (!cols || !col) return;
    var left = col.offsetLeft - cols.firstElementChild.offsetLeft;
    if (cols.scrollTo) cols.scrollTo({ left: left, behavior: "smooth" }); else cols.scrollLeft = left;
    var top = cols.getBoundingClientRect().top;
    if (top < 0 && window.scrollBy) window.scrollBy({ top: top - 12, behavior: "smooth" });
  };
  function toyIcon(pet, id) {
    var t = toyOf(pet, id), u = sprite(pet, "icon_" + id);
    return '<span class="ico" aria-hidden="true"><i>' + t.emoji + "</i>" + (missing[u] ? "" : '<img data-art src="' + u + '" alt="">') + "</span>";
  }
  Widget.prototype.renderAch = function (locked) {
    var s = this.state(), card = this.$("achCard");
    if (!card) return;
    achInit(s);
    var open = !!(this.data.ui && this.data.ui.achOpen) || !!(this.tourActive && this.tourSteps[this.tourIndex].ach);
    var played = s.toyDay === s.day && !frozen(s);
    locked = locked || played;
    var sig = s.ach.join() + "|" + JSON.stringify(s.cnt) + "|" + locked + "|" + played + "|" + open + "|" + Object.keys(missing).length;
    if (sig === this.achSig) return;
    this.achSig = sig;
    this.$("achToggle").setAttribute("aria-expanded", String(open));
    this.$("achCount").textContent = "(" + s.ach.length + " из " + ACH.length + ")";
    var got = ACH.filter(function (a) { return s.ach.indexOf(a.id) !== -1; });
    this.$("toys").innerHTML = got.length ? got.map(function (a) {
      var t = toyOf(s.pet, a.id);
      return '<button type="button" class="toy" data-toy="' + a.id + '" title="Поиграть: ' + esc(t.name) + '" aria-label="Поиграть: ' + esc(t.name) + '"' + (locked ? " disabled" : "") + ">" + toyIcon(s.pet, a.id) + "</button>";
    }).join("") + '<span class="none">' + (played ? "на сегодня наигрались, следующая завтра" : "одна игрушка в день") + "</span>"
      : '<span class="none">пока ничего, игрушки дают за достижения</span>';
    var list = this.$("achList");
    list.hidden = !open;
    list.innerHTML = ACH.map(function (a) {
      var has = s.ach.indexOf(a.id) !== -1, t = toyOf(s.pet, a.id);
      var prog = has ? "есть" : a.goal ? Math.min(s.cnt[a.c], a.goal) + " из " + a.goal : "";
      return '<li class="' + (has ? "got" : "") + '">' + toyIcon(s.pet, a.id) +
        "<span><b>" + esc(a.name) + "</b>" + esc(a.what) + ". Игрушка: " + esc(t.name) + "</span>" +
        '<span class="prog">' + prog + "</span></li>";
    }).join("");
    watchArt(card);
  };
  // Карточка «Достижение разблокировано», по одной на каждое новое достижение
  Widget.prototype.showPopup = function () {
    var s = this.state(), pop = this.$("pop"), self = this;
    if (this.tourActive || (this.data.ui && this.data.ui.tourFirst && !this.data.ui.tourDone) || !pop || !pop.hidden || this.preview) return;
    var runNew = !!(s.runaway && !s.runaway.seen);
    var sickNew = !runNew && !!(s.sick && !s.sick.seen);
    if (!runNew && !sickNew && (!s.achNew || !s.achNew.length)) return;
    if (sickNew) {
      pop.innerHTML = '<div class="popcard" role="dialog" aria-modal="true" aria-label="Несварение">' +
        '<div class="stage"><img data-art data-fb="' + sprite(s.pet, "hungry") + '" src="' + sprite(s.pet, "sick") + '" alt="' + esc(PETS[s.pet].name + ": несварение") + '"></div>' +
        '<p class="got"><b>У зверя несварение!</b><br>' + esc(SICK_WHY) + "</p>" +
        '<p class="grey">' + esc(SICK_HOW) + "</p>" +
        '<button type="button" class="primary" data-id="popOk">Понятно</button></div>';
    } else if (runNew) {
      pop.innerHTML = '<div class="popcard" role="dialog" aria-modal="true" aria-label="Зверь сбежал">' +
        '<div class="stage"><img class="scene" data-art data-fb="' + sprite(s.pet, "sulk") + '" src="' + sprite(s.pet, "runaway") + '" alt="' + esc(PETS[s.pet].name + ": сбежал") + '"></div>' +
        '<p class="got"><b>Ваш зверь сбежал!</b><br>' + esc(RUN_WHY[s.runaway.why] || RUN_WHY.both) + "</p>" +
        '<p class="grey">' + esc(RUN_HOW) + "</p>" +
        '<button type="button" class="primary" data-id="popOk">Понятно</button></div>';
    } else {
    var id = s.achNew[0], a = ACH_BY[id];
    if (!a) { s.achNew.shift(); return; }
    var t = toyOf(s.pet, id), u = sprite(s.pet, "toy_" + id), fb = sprite(s.pet, "petted"), have = !missing[u];
    pop.innerHTML = '<div class="popcard" role="dialog" aria-modal="true" aria-label="Достижение разблокировано">' +
      '<div class="stage"><img data-art data-fb="' + fb + '" src="' + (have ? u : fb) + '" alt="' + esc(PETS[s.pet].name + ": " + t.name) + '">' +
      '<span class="badge" aria-hidden="true"' + (have ? " hidden" : "") + ">" + t.emoji + "</span></div>" +
      '<p class="got">Достижение разблокировано: <b>' + esc(a.name) + "</b><br>" + esc(a.what) + "</p>" +
      '<p class="grey">Теперь раз в день вы можете играть с одной из игрушек вместо поглаживаний. Для этого нажмите на иконку с игрушкой, которая появится в строке «Доступно» блока достижений.</p>' +
      '<button type="button" class="primary" data-id="popOk">Здорово</button></div>';
    var img = pop.querySelector("img"), badge = pop.querySelector(".badge");
    img.__onfb = function () { badge.hidden = false; };
    }
    watchArt(pop);
    if (this.lay === "1") { var cols = this.$("cols"); if (cols) cols.scrollLeft = 0; }
    pop.hidden = false;
    // карточка встаёт так, чтобы её картинка легла ровно на картинку зверя
    var card = pop.querySelector(".popcard"), stage = this.$("petimg").parentNode;
    var place = function () {
      var r = stage.getBoundingClientRect();
      if (!r.width) { card.removeAttribute("style"); return; }
      var pad = parseFloat(getComputedStyle(card).paddingLeft) || 0;
      card.style.cssText = "position: fixed; margin: 0; max-width: none; max-height: none; overflow: visible; left: " + (r.left - pad) + "px; top: " + (r.top - pad) + "px; width: " + (r.width + 2 * pad) + "px;";
    };
    place();
    var cr = card.getBoundingClientRect(), vh = window.innerHeight;
    var dy = cr.height > vh - 16 || cr.top < 8 ? cr.top - 8 : cr.bottom > vh - 8 ? cr.bottom - (vh - 8) : 0;
    if (dy) window.scrollBy(0, dy);
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    var close = function () {
      window.removeEventListener("scroll", place); window.removeEventListener("resize", place);
      if (pop.hidden || !pop.isConnected) { document.removeEventListener("keydown", esc_); return; }
      pop.hidden = true; pop.innerHTML = "";
      document.removeEventListener("keydown", esc_);
      if (runNew) s.runaway.seen = true; else if (sickNew) s.sick.seen = true; else s.achNew.shift();
      self.queueSave(); self.render();
    };
    var esc_ = function (e) { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc_);
    pop.querySelector('[data-id="popOk"]').addEventListener("click", close);
    pop.onclick = function (e) { if (e.target === pop) close(); };
  };
  Widget.prototype.buildGallery = function () {
    var self = this, P = PETS[this.data.pet];
    var g = this.$("gallery");
    if (!g) return;
    g.innerHTML = KEYS.concat(P.quirkPic ? ["quirk"] : []).map(function (k) {
      return '<button type="button" data-key="' + k + '"><img src="' + sprite(self.data.pet, k) + '" alt="" loading="lazy"><span>' + (LABELS[k] || P.short[k]) + "</span></button>";
    }).join("");
    g.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () { self.preview = self.preview === b.dataset.key ? null : b.dataset.key; self.render(); });
    });
  };

  /* ---------- Пир: награды после финала ---------- */
  // Аватарки от администрации: rewards/<номер>/<файл>, по нику персонажа на форуме
  var REWARD_NAMES = {"01": "Alan Farmer", "02": "Amalia Hoffmann", "03": "Amara Bachelier", "04": "Ben Korban", "05": "Caspian Churcill", "06": "Christopher Mun", "07": "Emma Clark", "08": "Hayley Nolan", "09": "Josephine Sotomayor", "10": "June Leary", "11": "Kraven Morigan", "12": "Lee Ayen", "13": "Lorenzo Bachelier", "14": "Lucifer Cowie", "15": "Nickolas Mun", "16": "Petra Mathews", "17": "Rae Valdes", "18": "Rowan Fleming", "19": "Shane Smith", "20": "Wren Cipher", "21": "Zeke Evans"};
  var REWARD_FILES = [["01-Red-Hours.png", "Red Hours"], ["02-Bleu-nuit.png", "Bleu nuit"], ["03-Deja-vu.png", "Déjà vu"], ["04-Adieu.png", "Adieu"]];
  // Иконки 60×60 со зверем: icons/<зверь>/<картинка>.png
  var ICONS = {"cat": ["final", "normal", "idle1", "idle2", "idle3", "petted", "playing", "full", "quirk", "toy_first", "toy_week", "toy_buffet", "toy_strokes", "toy_horn", "toy_dopamine", "toy_doctor", "toy_prodigal"], "fox": ["final", "normal", "idle1", "idle2", "idle3", "petted", "playing", "full", "quirk", "toy_first", "toy_week", "toy_buffet", "toy_strokes", "toy_horn", "toy_dopamine", "toy_doctor", "toy_prodigal"], "goose": ["final", "normal", "idle1", "idle2", "idle3", "petted", "playing", "full", "quirk", "toy_first", "toy_week", "toy_buffet", "toy_strokes", "toy_horn", "toy_dopamine", "toy_doctor", "toy_prodigal"], "haber": ["final", "normal", "idle1", "idle2", "idle3", "petted", "playing", "full", "quirk", "toy_first", "toy_week", "toy_buffet", "toy_strokes", "toy_horn", "toy_dopamine", "toy_doctor", "toy_prodigal"], "pig": ["final", "normal", "idle1", "idle2", "idle3", "petted", "playing", "full", "quirk", "toy_first", "toy_week", "toy_buffet", "toy_strokes", "toy_horn", "toy_dopamine", "toy_doctor", "toy_prodigal"], "yeti": ["final", "normal", "idle1", "idle2", "idle3", "petted", "playing", "full", "quirk", "toy_first", "toy_week", "toy_buffet", "toy_strokes", "toy_horn", "toy_dopamine", "toy_doctor", "toy_prodigal"]};
  function feastOn(mode) { return mode === "days" && Date.now() >= FINAL_AT; }
  function normName(x) { return String(x || "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim(); }
  function lev(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) d[i] = [i];
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  // номер набора аватарок для ника; опечатки в одну-две буквы прощаем
  function rewardFor(login) {
    var me = normName(login), best = null, bestD = 3;
    if (!me) return null;
    Object.keys(REWARD_NAMES).forEach(function (num) {
      var d = lev(me, normName(REWARD_NAMES[num]));
      if (d < bestD) { bestD = d; best = num; }
    });
    return best ? { num: best, name: REWARD_NAMES[best] } : null;
  }
  function iconUrl(pet, key) { return BASE + "icons/" + pet + "/" + key + ".png"; }
  // Род для текстов пира: лиса — она, остальные звери — он
  function gv(pet, m, f) { return pet === "fox" ? f : m; }
  var POSTCARD = [
    "Привет из Лапландии! Снега тут по уши, оленей много, а постов совсем нет. Не грусти, я тебя помню.",
    "Пишу из Лапландии. Санта кормит хорошо, но гладит хуже, чем ты. Может, ещё увидимся следующей зимой.",
    "Лапландия — это как питомник, только без ссылкоприемника. Скучаю по нашим вечерам. Целую в нос."
  ];
  function pick(arr, seed) { var h = 0; String(seed).split("").forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; }); return arr[h % arr.length]; }

  // Статистика по общей таблице
  // В общей таблице ники лежат строчными — для итогов возвращаем заглавные
  function nameCase(s) { return String(s).replace(/(^|[\s\-'])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); }
  function feastStats(pets) {
    var rows = (pets || []).filter(function (p) { return PETS[p.pet] && p.state && typeof p.state === "object"; });
    if (!rows.length) return "";
    var byPet = {}, best = {}, ran = 0, back = 0, away = 0, sick = 0, cured = 0, posts = 0, strokes = 0, achCount = {};
    var top = function (field) {
      return rows.map(function (p) { return { name: nameCase(p.name || "Игрок " + p.user_id), n: (p.state.cnt && p.state.cnt[field]) || 0 }; })
        .filter(function (x) { return x.n > 0; }).sort(function (a, b) { return b.n - a.n; });
    };
    rows.forEach(function (p) {
      var st = p.state, ach = st.ach || [], nm = nameCase(p.name || "Игрок " + p.user_id);
      byPet[p.pet] = (byPet[p.pet] || 0) + 1;
      (best[ach.length] = best[ach.length] || []).push(nm);
      ach.forEach(function (a) { achCount[a] = (achCount[a] || 0) + 1; });
      var returned = ach.indexOf("prodigal") !== -1;
      if (st.runaway || returned) ran++;
      if (returned) back++;
      if (st.runaway) away++;
      var wasCured = ach.indexOf("doctor") !== -1;
      if (st.sick || wasCured) sick++;
      if (wasCured) cured++;
      posts += (st.cnt && st.cnt.posts) || 0; strokes += (st.cnt && st.cnt.strokes) || 0;
    });
    var kinds = Object.keys(PETS).map(function (k) { return { k: k, n: byPet[k] || 0 }; }).sort(function (a, b) { return b.n - a.n; });
    var maxN = kinds[0].n || 1;
    var bars = kinds.map(function (x) {
      return '<li><img src="' + iconUrl(x.k, "normal") + '" alt=""><span>' + esc(PETS[x.k].name) + '</span><i style="--w:' + Math.round(100 * x.n / maxN) + '%"></i><b>' + x.n + "</b></li>";
    }).join("");
    var writers = top("posts"), petters = top("strokes");
    var rare = ACH.slice().sort(function (a, b) { return (achCount[a.id] || 0) - (achCount[b.id] || 0); })[0];
    var line = function (t, v) { return '<div class="fs-row"><dt>' + t + "</dt><dd>" + v + "</dd></div>"; };
    var who = function (list) { return list.length ? list.map(esc).join(", ") : "никто"; };
    // лидеры с учётом ничьей
    var lead = function (list, one, few, many) {
      if (!list.length) return "—";
      var n = list[0].n, all = list.filter(function (x) { return x.n === n; });
      return all.map(function (x) { return esc(x.name); }).join(", ") + " — " + n + " " + plural(n, one, few, many);
    };
    var counts = Object.keys(best).map(Number).sort(function (a, b) { return b - a; });
    var full = best[ACH.length] || [], near = counts.filter(function (n) { return n < ACH.length && n > 0; })[0];
    var coll = full.length
      ? line("Вся коллекция", who(full)) + (near ? line("Были близко, " + near + " из " + ACH.length, who(best[near])) : "")
      : near ? line("Ближе всех к коллекции, " + near + " из " + ACH.length, who(best[near])) : "";
    return '<h2>Итоги питомника</h2><p class="legend">' + rows.length + " " + plural(rows.length, "зверь", "зверя", "зверей") + " в общей таблице.</p>" +
      '<h3>Каких зверей брали</h3><ul class="fs-bars">' + bars + "</ul>" +
      '<dl class="fs">' +
      coll +
      line("Побеги", ran + " " + plural(ran, "зверь сбегал", "зверя сбегали", "зверей сбегали") + " хотя бы раз, " + back + " " + plural(back, "вернулся", "вернулись", "вернулись") + " домой" + (away ? ", " + away + " " + plural(away, "остался", "остались", "остались") + " в Лапландии" : "")) +
      line("Несварение", sick + " " + plural(sick, "зверь болел", "зверя болели", "зверей болели") + (cured ? ", " + cured + " " + plural(cured, "вылечен", "вылечены", "вылечены") : "")) +
      line("Главный постописец", lead(writers, "игровой пост", "игровых поста", "игровых постов")) +
      line("Главный гладильщик", lead(petters, "поглаживание", "поглаживания", "поглаживаний")) +
      line("Самое редкое достижение", esc(rare.name) + " — " + (achCount[rare.id] || 0) + " из " + rows.length) +
      line("Всего за месяц", posts + " " + plural(posts, "игровой пост", "игровых поста", "игровых постов") + " и " + strokes + " " + plural(strokes, "поглаживание", "поглаживания", "поглаживаний")) +
      "</dl>";
  }
  // Личная статистика игрока на пиру
  function personalStats(fp, others) {
    var rows = (others || []).filter(function (p) { return p.state && typeof p.state === "object"; });
    var selves = [fp.uid].concat(fp.alts);
    var place = function (field) {
      var mine = fp.cnt[field] || 0, all = rows.filter(function (p) { return String(p.user_id) !== fp.uid; }).map(function (p) { return (p.state.cnt && p.state.cnt[field]) || 0; });
      if (!mine) return "";
      return ", " + (all.filter(function (n) { return n > mine; }).length + 1) + " место из " + (all.length + 1);
    };
    var names = function (ids) { return ids.length ? ids.length + ": " + ids.map(function (id) { return esc(altLabel(id)); }).join(", ") : "нет"; };
    var wards = rows.filter(function (p) { return (p.state.sitters || []).map(String).some(function (id) { return selves.indexOf(id) !== -1; }); })
      .map(function (p) { return esc(nameCase(p.name || "Игрок " + p.user_id)); });
    var had = function (id) { return fp.ach.indexOf(id) !== -1; };
    var posts = fp.cnt.posts || 0, strokes = fp.cnt.strokes || 0, n = fp.ach.length;
    var line = function (k, v) { return '<div class="fs-row"><dt>' + k + "</dt><dd>" + v + "</dd></div>"; };
    return "<h2>Твоя статистика</h2><dl class=\"fs\">" +
      line("Достижения", n + " из " + ACH.length + (n >= ACH.length ? ", вся коллекция игрушек" : "")) +
      (fp.eaten !== null ? line("Принесено в ссылкоприёмник", fp.eaten + " " + plural(fp.eaten, "сообщение", "сообщения", "сообщений")) : "") +
      line("Игровые посты", posts + place("posts")) +
      line("Поглаживания", strokes + place("strokes")) +
      line("Несварение", had("doctor") ? (fp.sick ? "вылечили, но снова прихватило" : "было, вылечили") : fp.sick ? "так и не прошло" : "ни разу") +
      line("Побеги", had("prodigal") ? (fp.runaway ? gv(fp.pet, "возвращался, но снова сбежал", "возвращалась, но снова сбежала") : gv(fp.pet, "сбегал и вернулся", "сбегала и вернулась")) : fp.runaway ? gv(fp.pet, "убежал в Лапландию", "убежала в Лапландию") : "ни разу") +
      line("Твинки", names(fp.alts)) +
      line("Петситтеры", names(fp.sitters)) +
      line("Подопечные", wards.length ? wards.length + ": " + wards.join(", ") : "нет") +
      "</dl>";
  }
  function plural(n, one, few, many) { var a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many; }

  // Чей зверь решает награду: свой, а у твинка — зверь основного профиля из общей таблицы
  Widget.prototype.feastPet = function () {
    var d = this.data, me = String(window.UserID);
    if (d && d.s && d.pet) return { pet: d.pet, nick: d.s.nick, runaway: !!d.s.runaway, sick: !!d.s.sick, ach: d.s.ach || [], cnt: d.s.cnt || {},
      eaten: (d.s.eaten || []).length, alts: (d.alts || []).map(String), sitters: (d.sitters || []).map(String), uid: me };
    var row = (this.others || []).filter(function (p) { return p.state && (p.state.alts || []).map(String).indexOf(me) !== -1; })[0];
    return row ? { pet: row.pet, nick: row.state.nick, runaway: !!row.state.runaway, sick: !!row.state.sick, ach: row.state.ach || [], cnt: row.state.cnt || {},
      eaten: null, alts: (row.state.alts || []).map(String), sitters: (row.state.sitters || []).map(String), uid: String(row.user_id) } : null;
  };
  // На пиру: достижения и журнал прячутся, на широком экране зверь и «Другие звери» уходят в левую колонку,
  // подарки остаются в центре. Переставляем готовые узлы, поэтому вызывать можно сколько угодно раз.
  Widget.prototype.feastLayout = function () {
    var wrap = this.box.querySelector(".wrap"), cols = this.box.querySelectorAll(".colx");
    var head = this.box.querySelector(".namehead"), stage = this.box.querySelector('[data-tour="stage"]'), card = this.$("feastCard");
    if (!wrap || !head || !stage || !card) return;
    if (wrap.classList.contains("lay-c") && cols[0] && head.parentNode !== cols[0]) {
      cols[0].insertBefore(stage, cols[0].firstChild); cols[0].insertBefore(head, stage);
    } else if (wrap.classList.contains("lay-3") && cols[1] && card.parentNode !== cols[1]) {
      cols[1].insertBefore(card, cols[1].firstChild);
    }
    var others = this.$("othersCard"), wide = wrap.classList.contains("lay-c") || wrap.classList.contains("lay-3");
    if (wide && others && stage.parentNode && others.previousElementSibling !== stage) stage.parentNode.insertBefore(others, stage.nextSibling);
    var hop = this.$("toSide"); if (hop) hop.textContent = "Итоги →";
  };
  Widget.prototype.renderFeast = function () {
    var card = this.$("feastCard"), stat = this.$("feastStats"), self = this;
    if (!card) return;
    var on = feastOn(this.mode);
    card.hidden = !on; if (stat) stat.hidden = !on;
    var ab0 = this.$("feastAch"); if (ab0 && !on) ab0.hidden = true;
    this.box.classList.toggle("feasting", on);
    if (!on) return;
    this.feastLayout();
    var fp = this.feastPet(), rw = rewardFor(window.UserLogin);
    if (fp && !this.feastNames && (fp.alts.length || fp.sitters.length)) {
      this.feastNames = true;
      loadAltNames(fp.alts.concat(fp.sitters)).then(function () { self.feastSig = null; self.renderFeast(); });
    }
    var sig = JSON.stringify([fp, fp ? fp.alts.concat(fp.sitters).map(altLabel) : 0, rw, this.iconKey, this.avatarPick, this.others ? this.others.length : -1]);
    if (sig === this.feastSig) return;
    this.feastSig = sig;
    try { localStorage.setItem("pitomnik_feast_seen_" + (window.UserID || 0), "1"); } catch (e) { /* ок */ }
    var html = "", achHtml = "";
    if (fp && fp.runaway) {
      var photo = this.iconKey || pick(ICONS[fp.pet].filter(function (k) { return k !== "final"; }), window.UserID + fp.pet);
      html += '<h2>Увы, зверь сбежал…</h2><p>…но прислал тебе открытку из Лапландии со своим фото!</p>' +
        '<div class="postcard"><div class="pc-photo"><img src="' + sprite(fp.pet, photo === "full" ? "playing" : photo) + '" alt=""></div>' +
        '<div class="pc-text"><p>' + esc(pick(POSTCARD, window.UserID)) + "</p><p class=\"pc-sign\">" + gv(fp.pet, "Твой ", "Твоя ") + esc(petTitle(fp.pet, fp.nick)) + '</p><span class="pc-stamp" aria-hidden="true">🦌</span></div></div>';
    } else if (fp) {
      html += "<h2>Пир в питомнике!</h2><p>" + esc(petTitle(fp.pet, fp.nick)) + gv(fp.pet, " вырос, нарядился и принёс", " выросла, нарядилась и принесла") + " тебе подарок.</p>";
    } else {
      html += "<h2>Пир в питомнике!</h2><p>Звери выросли и разнесли подарки.</p>";
    }
    if (rw && !(fp && fp.runaway)) { // сбежавшим аватарки не положены, только открытка и иконка
      var cur = this.avatarPick || 0;
      html += '<h3>Аватарки для ' + esc(rw.name) + '</h3><div class="av-row">' + REWARD_FILES.map(function (f, i) {
        return '<button type="button" class="av' + (i === cur ? " on" : "") + '" data-av="' + i + '" title="' + esc(f[1]) + '"><img src="' + BASE + "rewards/" + rw.num + "/" + f[0] + '" alt="' + esc(f[1]) + '"></button>';
      }).join("") + "</div>" +
        '<figure class="av-big"><img src="' + BASE + "rewards/" + rw.num + "/" + REWARD_FILES[cur][0] + '" alt="' + esc(REWARD_FILES[cur][1]) + '" width="180" height="180">' +
        '<figcaption>' + esc(REWARD_FILES[cur][1]) + ' · 180×180 · <a href="' + BASE + "rewards/" + rw.num + "/" + REWARD_FILES[cur][0] + '" target="_blank" rel="noopener">открыть картинку</a></figcaption></figure>';
    }
    if (fp) {
      var key = this.iconKey || (fp.runaway ? "normal" : "final");
      html += '<h3>Иконка с твоим зверем</h3><div class="ic-row"><img class="ic" src="' + iconUrl(fp.pet, key) + '" alt="" width="60" height="60">' +
        '<div class="ic-acts"><button type="button" data-id="iconRoll">Перемешать картинку</button>' +
        '<a href="' + iconUrl(fp.pet, key) + '" target="_blank" rel="noopener">открыть 60×60</a></div></div>';
      achHtml = personalStats(fp, this.others);
    }
    card.innerHTML = html;
    watchArt(card);
    // Личные достижения — отдельным блоком сразу под подарками
    var ab = this.$("feastAch");
    if (!ab) { ab = document.createElement("section"); ab.className = "card feast-ach"; ab.setAttribute("data-id", "feastAch"); }
    if (ab.previousElementSibling !== card) card.parentNode.insertBefore(ab, card.nextSibling);
    ab.hidden = !achHtml; ab.innerHTML = achHtml; watchArt(ab);
    card.querySelectorAll("[data-av]").forEach(function (b) {
      b.addEventListener("click", function () { self.avatarPick = +b.getAttribute("data-av"); self.renderFeast(); });
    });
    var roll = card.querySelector('[data-id="iconRoll"]');
    if (roll) roll.addEventListener("click", function () {
      var keys = ICONS[fp.pet].filter(function (k) { return k !== (self.iconKey || (fp.runaway ? "normal" : "final")); });
      self.iconKey = keys[Math.floor(Math.random() * keys.length)]; self.renderFeast();
    });
    if (stat) stat.innerHTML = this.others === undefined ? '<h2>Итоги питомника</h2><p class="legend">Загружаю…</p>' : (feastStats(this.others) || '<h2>Итоги питомника</h2><p class="legend">Общая таблица не ответила.</p>');
  };
  Widget.prototype.render = function () {
    var s = this.state(), P = PETS[s.pet], self = this;
    this.$("date").innerHTML = esc(dateOf(s, s.day)) + (frozen(s) ? ' <span class="daynum">финал в 17:00</span>' : "") + (this.mode === "minutes" ? ' <span class="daynum">день ' + s.day + " из " + LAST_DAY + "</span>" : "");
    var cd = this.$("countdown");
    if (s.day >= LAST_DAY && !frozen(s)) cd.textContent = "Цикл закончился";
    else if (s.pausedAt) cd.textContent = "Пауза";
    else {
      var sec = Math.ceil(this.clock.msLeft(s) / 1000);
      if (this.mode === "days") {
        var min = Math.ceil(sec / 60), hh = Math.floor(min / 60), mm = min % 60;
        cd.textContent = (frozen(s) ? "до финала " : "") + "осталось " + (hh ? hh + " ч." + (mm ? " " + mm + " мин." : "") : mm + " мин.");
      }
      else cd.textContent = "осталось " + Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
      cd.title = "До смены дня в полночь по Москве";
    }
    var pause = this.$("pause"); if (pause) pause.textContent = s.pausedAt ? "Дальше" : "Пауза";

    var v = view(s, this.clock.slot(s)), key = this.preview || v.key;
    var img = this.$("petimg"), want = this.preview ? sprite(s.pet, key) : art(s.pet, key, v.fb);
    if (img.getAttribute("src") !== want) img.setAttribute("src", want);
    img.className = key === "runaway" ? "scene" : "";
    img.alt = petTitle(s.pet, s.nick) + ": " + (this.preview ? (LABELS[key] || P.short[key]) : v.text);
    this.$("caption").textContent = v.text;
    var sub = this.$("subcap"), note = this.preview ? "" : (v.note || thinNote(s));
    sub.hidden = !note; if (sub.textContent !== note) sub.textContent = note;
    sub.className = "subcap" + (this.preview || !note ? "" : v.note ? (v.tone ? " " + v.tone : "") : " warn");
    // в бегах и в обиде показатели не нужны: после карточки сразу ссылкоприемник
    this.$("statsCard").hidden = !!(s.runaway || s.sulkDay === s.day) && !isFinal(s);
    this.$("preview").hidden = !this.preview;
    if (this.preview) this.$("previewText").textContent = "Просмотр картинки «" + (LABELS[this.preview] || P.short[this.preview]) + "»";

    var input = this.$("text"), bs = buttonStates(s, !!input.value.trim(), this.petFree()), send = this.$("send"), pet = this.$("scratch"), hint = this.$("sendhint");
    input.disabled = !!bs.inputOff;
    send.className = "primary" + (bs.send.lock ? " done" : "");
    if (send.textContent !== bs.send.text) send.textContent = bs.send.text;
    send.disabled = !!bs.send.lock || !!this.checking;
    hint.hidden = !bs.send.hint;
    if (bs.send.hint && hint.textContent !== bs.send.hint) hint.textContent = bs.send.hint;
    var lim = this.$("petLimit"), limText = this.petFree() ? "Включить лимит" : "Отключить лимит";
    if (lim && lim.textContent !== limText) lim.textContent = limText;
    pet.className = "attn" + (bs.pet.lock ? " done" : "");
    if (pet.textContent !== bs.pet.text) pet.textContent = bs.pet.text;
    pet.disabled = !!bs.pet.lock;
    this.renderAch(!!(s.runaway || (s.sulkDay === s.day && !frozen(s)) || isFinal(s)));
    this.renderFeast();
    this.showPopup();

    if (frozen(s) && !s.runaway) s = calm(s); // показатели на 31-е до финала — без голода и скуки
    var h = hungerDay(s), l = lonelyDay(s), rows = [];
    var pill = function (t, tone) { return '<span class="pill ' + (tone || "") + '">' + esc(t) + "</span>"; };
    if (s.runaway) rows.push(["Состояние", pill("в бегах с " + dateOf(s, s.runaway.day), "bad"), ""]);
    else rows.push(["Состояние", pill(isFinal(s) ? "дома, с подарком" : "дома", "good") + " " +
      (s.sick ? pill("несварение", "bad") + ' <span class="hint">с ' + dateOf(s, s.sick.since) + sickNeeds(s.sick) + "</span>" : pill("здоров", "good")), ""]);
    if (!s.runaway) rows.push(["Сытость", h < 1 ? meter(s.fedUntil - s.day + 1, 3, "food") + (s.fedUntil === s.day && thinNote(s) ? ' <span class="today">до конца дня</span>' : " по " + dateOf(s, s.fedUntil)) : pill("голоден " + h + "-й день из 2", h >= 2 ? "bad" : "warn"), "food"]);
    rows.push(["Мысли подряд", meter(s.streak, 10, "food long") + " " + s.streak + " из 10 " + (s.bored ? pill("скучает", "warn") : ""), "food"]);
    if (!s.runaway) rows.push(["Внимание", l < 1 ? meter(s.attnUntil - s.day + 1, 2, "attn") + (s.attnUntil === s.day && thinNote(s) ? ' <span class="today">до конца дня</span>' : " по " + dateOf(s, s.attnUntil)) : pill("скучает " + l + "-й день из 2", l >= 2 ? "bad" : "warn"), "attn"]);
    rows.push(["Просрочки", s.staleGames + " из 2 " + (s.sulkDay === s.day ? pill("обижен до полуночи", "bad") : ""), "attn"]);
    var tourRows = { "Состояние": "condition", "Сытость": "food", "Мысли подряд": "thoughts", "Внимание": "attention", "Просрочки": "overdue" };
    this.$("stats").innerHTML = rows.map(function (r) { var key = tourRows[r[0]]; return '<dt data-tour-row="' + key + '" class="' + r[2] + '">' + r[0] + '</dt><dd data-tour-row="' + key + '">' + r[1] + "</dd>"; }).join("");

    this.$("log").innerHTML = s.log.slice().reverse().map(function (e) {
      return '<li tabindex="0" class="' + e.tone + '"><time>' + dateOf(s, e.day, true) + "</time><span>" + esc(e.text) + "</span></li>";
    }).join("");

    this.root.querySelectorAll(".gallery button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.key === self.preview)); });
    if (this.tourActive) this.placeTour(false);
  };

  /* ---------- Напоминалки на остальных страницах форума ---------- */
  // Виджет оставляет в браузере короткую сводку о звере. На страницах без виджета скрипт
  // считает по ней, всё ли со зверем в порядке, и показывает карточку в углу.
  // К форуму идёт не больше одного запроса в час, и только когда зверю что-то нужно.
  var Remind = {
    key: function () { return "pitomnik_remind_v1_" + (window.UserID || 0); },
    hideKey: function () { return "pitomnik_remind_hide_" + (window.UserID || 0); },
    checkKey: function () { return "pitomnik_remind_check_" + (window.UserID || 0); },
    get: function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } },
    put: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* нет хранилища */ } },
    snap: function (d) {
      var s = d.s;
      return { pet: d.pet, nick: s.nick || "", fedUntil: s.fedUntil, attnUntil: s.attnUntil, day: s.day, runaway: !!s.runaway, final: isFinal(s),
        sick: s.sick ? { thought: !!s.sick.thought, scratch: !!s.sick.scratch } : null };
    },
    remember: function (mode, d) {
      if (mode !== "days" || !Store.onForum() || !d || !d.s || needsLaunch(mode, d)) return;
      var v = this.snap(d);
      v.url = location.href.split("#")[0]; v.at = Date.now();
      this.put(this.key(), v);
    },
    // что сказать игроку; пустой список — всё хорошо
    lines: function (v, today) {
      var out = [], h = today - v.fedUntil, l = today - v.attnUntil;
      if (today > LAST_DAY || (today === LAST_DAY && Date.now() >= FINAL_AT)) return []; // после финала напоминать не о чем
      if (v.runaway || h >= 3 || l >= 3) return [{ t: "Зверь сбежал. Приманите его свежим игровым постом.", tone: "bad", art: "runaway" }];
      if (v.final || today >= LAST_DAY) return [];
      if (v.sick) {
        var same = v.day === today, need = [];
        if (!same || !v.sick.thought) need.push("мысль");
        if (!same || !v.sick.scratch) need.push("поглаживание");
        if (need.length) out.push({ t: "Несварение: сегодня для лечения ещё нужно: " + need.join(" и ") + ".", tone: "bad", art: "sick" });
      }
      if (h >= 1) out.push({ t: "Голоден " + (h >= 2 ? "второй день: завтра сбежит." : "первый день."), tone: "bad", art: "hungry" });
      else if (h === 0 && !v.sick) out.push({ t: "Еды хватит только до конца дня.", tone: "warn", art: "normal" });
      if (l >= 1) out.push({ t: "Скучает " + (l >= 2 ? "второй день: завтра сбежит." : "первый день."), tone: "bad", art: "lonely" });
      else if (l === 0) out.push({ t: "Внимания хватит только до конца дня.", tone: "warn", art: "normal" });
      return out;
    },
    sig: function (lines) { return lines.map(function (x) { return x.t; }).join("|"); },
    run: function () {
      if (!Store.onForum() || Date.now() < LAUNCH || document.querySelector(".pitomnik-host, [data-pitomnik]")) return;
      var self = this, v = this.get(this.key());
      // Закрытое крестиком уведомление больше не показывается никогда
      var off = false; try { off = !!localStorage.getItem("pitomnik_remind_off_" + (window.UserID || 0)); } catch (e) { /* ок */ }
      if (off) return;
      if (feastOn("days")) {
        var seen = false; try { seen = !!localStorage.getItem("pitomnik_feast_seen_" + (window.UserID || 0)); } catch (e) { /* ок */ }
        var rw = rewardFor(window.UserLogin), url = (v && v.url) || window.PITOMNIK_TOPIC_URL;
        if (seen || (!v && !rw) || !url) return;
        var fv = { pet: v && PETS[v.pet] ? v.pet : "cat", nick: v ? v.nick : "", url: url, feast: true };
        this.show(fv, [{ t: v && v.runaway ? "Зверь так и не вернулся, но прислал тебе открытку из Лапландии. Загляни!" : "Звери выросли, нарядились и принесли подарки. Загляни за своей наградой!", tone: "good", art: v && v.runaway ? "runaway" : "final" }], calDay());
        return;
      }
      if (!v || !PETS[v.pet]) return;
      var today = calDay(), hide = this.get(this.hideKey());
      if (hide && hide.day === today) return;
      var lines = this.lines(v, today);
      if (!lines.length) return;
      // Сводка в этом браузере могла устареть: зверя кормили с другого устройства. Раз в час сверяемся с форумом.
      var chk = this.get(this.checkKey()) || 0;
      if (Date.now() - chk < 3600000) { this.show(v, lines, today); return; }
      this.put(this.checkKey(), Date.now());
      Store.load("days").then(function (d) {
        if (d && d.s && d.pet && !needsLaunch("days", d)) {
          var fresh = self.snap(d); fresh.url = v.url; fresh.at = Date.now();
          self.put(self.key(), fresh); v = fresh; lines = self.lines(v, today);
        }
        if (lines.length) self.show(v, lines, today);
      });
    },
    show: function (v, lines, today) {
      var self = this, host = document.createElement("div");
      host.className = "pitomnik-remind";
      [["position", "fixed"], ["right", "16px"], ["bottom", "16px"], ["z-index", "2147483000"], ["width", "min(300px, calc(100vw - 32px))"], ["margin", "0"], ["padding", "0"]]
        .forEach(function (d) { host.style.setProperty(d[0], d[1], "important"); });
      var root = host.attachShadow({ mode: "open" });
      var worst = lines.filter(function (x) { return x.tone === "bad"; })[0] || lines[0];
      root.innerHTML = "<style>" +
        ":host { all: initial; } .card { box-sizing: border-box; display: grid; grid-template-columns: 56px 1fr; gap: 10px; align-items: start; padding: 12px 12px 12px 10px; border-radius: 14px;" +
        " background: #fffaf4; border: 1px solid #e6d8c8; box-shadow: 0 10px 30px rgba(43,30,37,.22); font: 13px/1.4 Inter, system-ui, sans-serif; color: #2b1e25; position: relative; }" +
        " img { width: 56px; height: 56px; object-fit: contain; border-radius: 10px; background: #f6ede2; }" +
        " b { display: block; font: 600 14px/1.3 Unbounded, Inter, system-ui, sans-serif; padding-right: 18px; margin-bottom: 4px; }" +
        " p { margin: 0 0 6px; } .bad, .warn { padding: 6px 9px; border-radius: 9px; border: 1px solid; }" +
        " .good { padding: 6px 9px; border-radius: 9px; border: 1px solid #c8e0cf; background: #e3f1e7; color: #2f6b4a; } .bad { background: #f6dade; border-color: #ecc3ca; color: #a3283a; } .warn { background: #f6e5c8; border-color: #ead1a6; color: #9a5f0f; }" +
        " .note { margin: 2px 0 0; font-size: 12px; line-height: 1.35; color: #7d6b71; }" +
        " a { display: inline-block; margin-top: 10px; padding: 6px 14px; border-radius: 999px; background: #3a7a4f; color: #fff; font-weight: 600; text-decoration: none; }" +
        " a:hover, a:focus-visible { background: #2f6b4a; outline: none; box-shadow: 0 0 0 3px rgba(58,122,79,.25); }" +
        " button { position: absolute; top: 6px; right: 6px; width: 24px; height: 24px; border: 0; border-radius: 6px; background: none; color: #a3949a; font: 18px/1 system-ui, sans-serif; cursor: pointer; }" +
        " button:hover { background: #f3e8dc; color: #2b1e25; }" +
        " @media (prefers-reduced-motion: no-preference) { .card { animation: in .25s ease-out; } @keyframes in { from { transform: translateY(12px); opacity: 0; } } }" +
        "</style>" +
        '<div class="card" role="status"><img alt="" src="' + sprite(v.pet, worst.art) + '"><div><b>' + (v.feast ? "Пир в питомнике!" : esc(petTitle(v.pet, v.nick))) + "</b>" +
        lines.map(function (x) { return '<p class="' + x.tone + '">' + esc(x.t) + "</p>"; }).join("") +
        (lines.some(function (x) { return x.tone === "bad" && x.art !== "sick"; }) ? '<p class="note">Нет своих постов? Подойдут ссылки на сообщения твинков и игрока-помощника. А если вас не будет, назначьте петситтера: это делается в ссылкоприемнике.</p>' : "") +
        (v.url ? '<a href="' + esc(v.url) + '">' + (v.feast ? "За наградой →" : "К зверю →") + "</a>" : "") +
        '</div><button type="button" aria-label="Закрыть насовсем" title="Закрыть насовсем">×</button></div>';
      root.querySelector("img").addEventListener("error", function () { this.src = sprite(v.pet, "normal"); }, { once: true });
      root.querySelector("button").addEventListener("click", function () {
        try { localStorage.setItem("pitomnik_remind_off_" + (window.UserID || 0), "1"); } catch (e) { /* ок */ }
        host.remove();
      });
      (document.body || document.documentElement).appendChild(host);
    }
  };

  /* ---------- Поиск меток в постах ---------- */
  function mount(el, mode) {
    if (el.__pitomnik) return;
    el.__pitomnik = true;
    // Стили форума на хост-элемент действуют сильнее :host, поэтому рамки задаём инлайном.
    [["display", "block"], ["box-sizing", "border-box"], ["width", "100%"], ["max-width", "1248px"], ["margin", "12px auto"], ["padding", "0"], ["float", "none"], ["clear", "both"]]
      .forEach(function (d) { el.style.setProperty(d[0], d[1], "important"); });
    ensureFonts();
    new Widget(el, mode);
  }
  function scan(root) {
    root.querySelectorAll("[data-pitomnik]").forEach(function (el) { mount(el, el.getAttribute("data-pitomnik") === "days" ? "days" : "minutes"); });
    var areas = root.querySelectorAll(".post-content");
    if (!areas.length) areas = [root.body || root];
    Array.prototype.forEach.call(areas, function (area) {
      var walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT, null);
      var hits = [], node;
      while ((node = walker.nextNode())) if (MARK.test(node.nodeValue)) hits.push(node);
      hits.forEach(function (n) {
        var m = n.nodeValue.match(MARK);
        var after = n.splitText(m.index);
        after.nodeValue = after.nodeValue.slice(m[0].length);
        var host = document.createElement("div");
        host.className = "pitomnik-host";
        n.parentNode.insertBefore(host, after);
        mount(host, m[1].toLowerCase());
      });
    });
  }
  window.Pitomnik = { scan: function () { scan(document); }, version: "1.7.0" };
  function start() { scan(document); try { Remind.run(); } catch (e) { /* напоминалка не должна ломать страницу */ } }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
