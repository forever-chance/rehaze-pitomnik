/**
 * Питомник: общая таблица зверей.
 *
 * Веб-приложение Google Apps Script. Хранит публичный снимок состояния каждого зверя,
 * чтобы виджет мог показать игрокам чужих зверей. Таблица создаётся сама при первом запросе.
 *
 * GET  ?mode=days|minutes      → { ok, pets: [{ user_id, name, pet, state, updated }] }
 * POST (text/plain, JSON)      → { action: "push", mode, user_id, name, pet, key, state }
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
  var pets = rows.filter(function (r) { return r[0] === mode; }).map(function (r) {
    return { user_id: String(r[1]), name: String(r[2]), pet: String(r[3]), state: parse_(r[5]), updated: r[6] };
  });
  var out = JSON.stringify({ ok: true, pets: pets });
  cache.put('list_' + mode, out, 20);
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var b = parse_(e && e.postData && e.postData.contents);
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
