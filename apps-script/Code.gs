/**
 * Питомник: общая таблица зверей.
 *
 * Веб-приложение Google Apps Script. Хранит публичный снимок состояния каждого зверя,
 * чтобы виджет мог показать игрокам чужих зверей. Таблица создаётся сама при первом запросе.
 *
 * GET  ?mode=days|minutes      → { ok, pets: [{ user_id, name, pet, state, updated, pending }] }
 * POST (text/plain, JSON)      → { action: "push", mode, user_id, name, pet, key, state }
 *                               { action: "deliver", mode, sitter_id, name, key, owner_id, kind, item }
 *                               { action: "ack", mode, user_id, key, ids }
 *
 * Петситтеры. Хозяин перечисляет их в state.sitters. Подходит и твинк ситтера: запрос
 * принимается от профиля со зверем, если назначен он сам или любой из его state.alts. Ситтер приносит зверю хозяина еду,
 * игру или поглаживание: запрос подписан ключом ситтера, а хозяин должен его назначить.
 * Принесённое ждёт в листе deliveries (pending у зверя в списке), пока виджет хозяина
 * не зачтёт его в нужные дни и не пришлёт ack.
 *
 * Защита: первый запрос от игрока запоминает хеш его секретного ключа (ключ живёт
 * в личном хранилище форума и больше нигде). Дальше запись принимается только с тем же ключом.
 * Токен форума сюда не приходит никогда.
 */

var SHEET_NAME = 'pets';
// Любой зверь из виджета: латинское имя из 2–16 букв, чтобы новые звери не требовали правки скрипта
var PET_RE = /^[a-z]{2,16}$/;
var MODES = ['days', 'minutes'];
var HEADER = ['mode', 'user_id', 'name', 'pet', 'key_hash', 'state', 'updated'];
var DEL_SHEET = 'deliveries';
var DEL_HEADER = ['mode', 'owner_id', 'id', 'sitter_id', 'sitter_name', 'day', 'kind', 'item', 'at'];
var KINDS = ['thought', 'claim', 'post', 'play', 'scratch'];
var MAX_PENDING = 60;

function sheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : null;
  if (!ss) {
    ss = SpreadsheetApp.create('Питомник: общая таблица');
    props.setProperty('SHEET_ID', ss.getId());
  }
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.getSheets()[0];
    sh.setName(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function delSheet_() {
  var ss = sheet_().getParent();
  var sh = ss.getSheetByName(DEL_SHEET);
  if (!sh) {
    sh = ss.insertSheet(DEL_SHEET);
    sh.getRange(1, 1, 1, DEL_HEADER.length).setValues([DEL_HEADER]);
    sh.setFrozenRows(1);
  }
  return sh;
}

// Номер суток по Москве, как в виджете
function mskDay_() { return Math.floor((Date.now() + 3 * 3600000) / 86400000); }

function delItem_(r) {
  return { id: String(r[2]), sitter_id: String(r[3]), sitter_name: String(r[4]), day: Number(r[5]), kind: String(r[6]), item: String(r[7]), at: r[8] instanceof Date ? r[8].toISOString() : String(r[8]) };
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hash_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}

// Текст, который Таблицы могли бы принять за формулу, пишем как текст
function text_(s) {
  s = String(s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function parse_(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

function doGet(e) {
  var mode = (e && e.parameter && e.parameter.mode) || 'days';
  if (MODES.indexOf(mode) === -1) return json_({ ok: false, error: 'bad mode' });
  var cache = CacheService.getScriptCache();
  var hit = cache.get('list_' + mode);
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
  var rows = sheet_().getDataRange().getValues().slice(1);
  var pend = {};
  delSheet_().getDataRange().getValues().slice(1).forEach(function (r) {
    if (r[0] !== mode) return;
    var o = String(r[1]);
    (pend[o] = pend[o] || []).push(delItem_(r));
  });
  var pets = rows.filter(function (r) { return r[0] === mode; }).map(function (r) {
    var uid = String(r[1]);
    return { user_id: uid, name: String(r[2]), pet: String(r[3]), state: parse_(r[5]), updated: r[6], pending: pend[uid] || [] };
  });
  var out = JSON.stringify({ ok: true, pets: pets });
  cache.put('list_' + mode, out, 20);
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var b = parse_(e && e.postData && e.postData.contents);
  if (b && b.action === 'deliver') return deliver_(b);
  if (b && b.action === 'ack') return ack_(b);
  if (!b || b.action !== 'push') return json_({ ok: false, error: 'bad request' });
  var uid = String(b.user_id || '');
  if (MODES.indexOf(b.mode) === -1) return json_({ ok: false, error: 'bad mode' });
  if (!/^\d{1,9}$/.test(uid) || Number(uid) <= 1) return json_({ ok: false, error: 'bad user' });
  if (typeof b.pet !== 'string' || !PET_RE.test(b.pet)) return json_({ ok: false, error: 'bad pet' });
  if (typeof b.key !== 'string' || b.key.length < 32 || b.key.length > 128) return json_({ ok: false, error: 'bad key' });
  if (typeof b.state !== 'string' || b.state.length > 4000 || !parse_(b.state)) return json_({ ok: false, error: 'bad state' });
  var name = String(b.name || ('Игрок ' + uid)).slice(0, 60);

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = sheet_();
    var data = sh.getDataRange().getValues();
    var h = hash_(b.key);
    var row = [text_(name), b.pet, h, b.state, new Date()];
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] === b.mode && String(data[i][1]) === uid) {
        if (data[i][4] !== h) return json_({ ok: false, error: 'key mismatch' });
        sh.getRange(i + 1, 3, 1, row.length).setValues([row]);
        CacheService.getScriptCache().remove('list_' + b.mode);
        return json_({ ok: true });
      }
    }
    sh.appendRow([b.mode, uid].concat(row));
    CacheService.getScriptCache().remove('list_' + b.mode);
    return json_({ ok: true, created: true });
  } finally {
    lock.releaseLock();
  }
}

// Строка зверя игрока: [номер строки, значения] или null
function petRow_(data, mode, uid) {
  for (var i = 1; i < data.length; i++) if (data[i][0] === mode && String(data[i][1]) === uid) return [i, data[i]];
  return null;
}

function deliver_(b) {
  var sid = String(b.sitter_id || ''), oid = String(b.owner_id || '');
  if (MODES.indexOf(b.mode) === -1) return json_({ ok: false, error: 'bad mode' });
  if (!/^\d{1,9}$/.test(sid) || !/^\d{1,9}$/.test(oid) || sid === oid) return json_({ ok: false, error: 'bad user' });
  if (typeof b.key !== 'string' || b.key.length < 32 || b.key.length > 128) return json_({ ok: false, error: 'bad key' });
  if (KINDS.indexOf(b.kind) === -1) return json_({ ok: false, error: 'bad kind' });
  var day = mskDay_();
  var item = b.kind === 'scratch' ? 'scratch:' + day : String(b.item || '');
  if (!/^[a-z0-9:]{2,40}$/i.test(item)) return json_({ ok: false, error: 'bad item' });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var data = sheet_().getDataRange().getValues();
    var srow = petRow_(data, b.mode, sid);
    if (!srow) return json_({ ok: false, error: 'no sitter row' });
    if (srow[1][4] !== hash_(b.key)) return json_({ ok: false, error: 'key mismatch' });
    var orow = petRow_(data, b.mode, oid);
    var st = orow && parse_(orow[1][5]);
    var sitters = (st && st.sitters || []).map(String);
    // Петситтер — игрок целиком: хозяин мог вписать любой его профиль, в том числе твинка без зверя
    var sst = parse_(srow[1][5]), selves = [sid].concat((sst && sst.alts || []).map(String));
    if (!selves.some(function (id) { return sitters.indexOf(id) !== -1; })) return json_({ ok: false, error: 'not sitter' });
    var dsh = delSheet_(), rows = dsh.getDataRange().getValues().slice(1).filter(function (r) { return r[0] === b.mode && String(r[1]) === oid; });
    if (rows.length >= MAX_PENDING) return json_({ ok: false, error: 'queue full' });
    if (rows.some(function (r) { return String(r[7]) === item; })) return json_({ ok: false, error: b.kind === 'scratch' ? 'scratched' : 'duplicate' });
    var id = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    var row = [b.mode, oid, id, sid, text_(String(b.name || ('Игрок ' + sid)).slice(0, 60)), day, b.kind, item, new Date()];
    dsh.appendRow(row);
    CacheService.getScriptCache().remove('list_' + b.mode);
    return json_({ ok: true, item: delItem_(row) });
  } finally {
    lock.releaseLock();
  }
}

function ack_(b) {
  var uid = String(b.user_id || '');
  if (MODES.indexOf(b.mode) === -1 || !/^\d{1,9}$/.test(uid)) return json_({ ok: false, error: 'bad request' });
  if (typeof b.key !== 'string' || !Array.isArray(b.ids)) return json_({ ok: false, error: 'bad request' });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var orow = petRow_(sheet_().getDataRange().getValues(), b.mode, uid);
    if (!orow || orow[1][4] !== hash_(b.key)) return json_({ ok: false, error: 'key mismatch' });
    var ids = b.ids.map(String), dsh = delSheet_(), data = dsh.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (data[i][0] === b.mode && String(data[i][1]) === uid && ids.indexOf(String(data[i][2])) !== -1) dsh.deleteRow(i + 1);
    }
    CacheService.getScriptCache().remove('list_' + b.mode);
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}
