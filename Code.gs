/***** SPENDS — personal UPI expense tracker *****
 * 1. Change SECRET below to a long random string (letters + digits only).
 * 2. Run setup() once from the editor and authorize.
 * 3. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 *    After any code change: Deploy > Manage deployments > Edit > Version: New version.
 */
const SECRET = 'CHANGE_ME_to_a_long_random_string';

const TX = 'Transactions';
const RULES = 'Rules';
const CATS = 'Categories';
const IGNORE = 'Not a spend';
const HEADERS = ['ref', 'bank', 'amount', 'payee', 'txnTime', 'loggedAt', 'category', 'suggested', 'label', 'balance', 'raw'];
const DEFAULT_CATS = [
  ['Food', '🍜'], ['Groceries', '🛒'], ['Transport', '🛺'], ['Shopping', '🛍️'], ['Bills', '🧾'],
  ['Fun', '🎬'], ['Travel', '✈️'], ['Health', '💊'], ['People', '🤝'], ['Other', '📦'],
];

// Starter keyword suggestions, matched against the payee (uppercase, symbols stripped).
// The app also learns from you: once you sort a payee, it remembers the category and name.
const KEYWORDS = {
  SWIGGY: 'Food', ZOMATO: 'Food', EATCLUB: 'Food', BOX8: 'Food',
  ZEPTO: 'Groceries', BLINKIT: 'Groceries', BIGBASKET: 'Groceries', INSTAMART: 'Groceries', DMART: 'Groceries',
  UBER: 'Transport', RAPIDO: 'Transport', NAMMAYATRI: 'Transport', BMRCL: 'Transport', OLACABS: 'Transport',
  CLEARTRIP: 'Travel', MAKEMYTRIP: 'Travel', IRCTC: 'Travel', INDIGO: 'Travel', REDBUS: 'Travel',
  AMAZON: 'Shopping', FLIPKART: 'Shopping', MYNTRA: 'Shopping', NYKAA: 'Shopping',
  AIRTEL: 'Bills', JIO: 'Bills', BESCOM: 'Bills', ACTFIBERNET: 'Bills',
  NETFLIX: 'Fun', SPOTIFY: 'Fun', BOOKMYSHOW: 'Fun', PVR: 'Fun',
  PHARMEASY: 'Health', APOLLO: 'Health', NETMEDS: 'Health',
};

const MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/* ---------- setup ---------- */
function setup() { ensureSheets(); }

function ensureSheets() {
  const ss = SpreadsheetApp.getActive();
  const make = (name, header, seed) => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(header);
      sh.setFrozenRows(1);
      if (seed) seed.forEach(r => sh.appendRow(r));
    }
    return sh;
  };
  make(TX, HEADERS);
  make(RULES, ['payee', 'category', 'label']);
  make(CATS, ['name', 'emoji'], DEFAULT_CATS);
}

/* ---------- SMS parsing ---------- */
function parseSms(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || /will be debited|requested money|has requested/i.test(t)) return null;

  // YES BANK: "...debited for INR 60.00 on 04DEC26 19:28. UPI:600000000001/ To:paytm.s10mdse@pta. Bal INR 12,345.67..."
  let m = t.match(/debited for INR ([\d,]+(?:\.\d{1,2})?) on (\d{2})([A-Z]{3})(\d{2}) (\d{2}):(\d{2})\.?\s*UPI:(\d+)\/?\s*To:(\S+?)\.?\s+Bal INR ([\d,]+(?:\.\d{1,2})?)/i);
  if (m) {
    return {
      bank: 'YES', amount: num(m[1]),
      time: new Date(2000 + +m[4], MONTHS[m[3].toUpperCase()], +m[2], +m[5], +m[6]),
      ref: m[7], payee: m[8], balance: num(m[9]), raw: t,
    };
  }

  // ICICI: "ICICI Bank Acct XX999 debited for Rs 315.00 on 04-Dec-26; kettoorg credited. UPI:600000000003..."
  m = t.match(/debited for Rs\.? ?([\d,]+(?:\.\d{1,2})?) on (\d{2})-([A-Za-z]{3})-(\d{2}); (.+?) credited\.? ?UPI:(\d+)/i);
  if (m) return { bank: 'ICICI', amount: num(m[1]), time: null, ref: m[6], payee: m[5].trim(), balance: '', raw: t };

  // Fallback: anything else that clearly looks like a debit, so nothing silently disappears.
  m = t.match(/debited[^\d]{0,30}?(?:Rs\.?|INR|₹)\s?([\d,]+(?:\.\d{1,2})?)/i) ||
      t.match(/(?:Rs\.?|INR|₹)\s?([\d,]+(?:\.\d{1,2})?)[^.]{0,40}?debited/i);
  if (m) {
    const ref = (t.match(/UPI[:\s]*(\d{9,})/i) || [])[1] || 'h' + hash(t);
    return { bank: 'Other', amount: num(m[1]), time: null, ref: ref, payee: 'Unknown (see SMS)', balance: '', raw: t };
  }

  // Couldn't read it at all: keep the message so you can log it yourself in the app.
  return { bank: 'Unparsed', amount: 0, time: null, ref: 'h' + hash(t), payee: 'Unknown (see SMS)', balance: '', raw: t };
}

function num(s) { return Number(String(s).replace(/,/g, '')); }
function hash(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s)
    .map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('').slice(0, 12);
}

/* ---------- webhook from the iPhone Shortcut ---------- */
function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { body = e.parameter || {}; }
  return logSms(body.token, body.sms);
}

// Shared by doPost and the GET route (?token=...&sms=...), which is what the iPhone Shortcut uses.
function logSms(token, sms) {
  if (token !== SECRET) return out({ ok: false, error: 'bad token' });

  const p = parseSms(sms);
  if (!p) return out({ ok: true, skipped: true });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ensureSheets();
    const tx = sheet(TX);
    if (findRow(tx, p.ref) > 0) return out({ ok: true, duplicate: true });
    const now = new Date();
    tx.appendRow(["'" + p.ref, p.bank, p.amount, p.payee, p.time || now, now, '', keywordSuggest(p.payee), '', p.balance, p.raw]);
    return out({ ok: true, logged: p.amount, payee: p.payee });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- the phone app ---------- */
function doGet(e) {
  const q = (e && e.parameter) || {};
  if (q.token !== undefined) return logSms(q.token, q.sms); // SMS logging from the Shortcut
  if (q.k !== SECRET) return HtmlService.createHtmlOutput('Not found.');
  const t = HtmlService.createTemplateFromFile('Index');
  t.key = SECRET; // printed into an HTML attribute, never into JS
  return t.evaluate()
    .setTitle('Spends')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
}

function getConfig(k) {
  auth(k);
  ensureSheets();
  return { categories: listCats() };
}

// Today's spends + anything older that still needs sorting.
function getFeed(k) {
  auth(k);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const rules = rulesMap();
  return rows()
    .filter(r => r.t >= start || !r.category)
    .sort((a, b) => b.t - a.t)
    .map(r => serialize(r, rules));
}

function categorize(k, ref, category, label, amount) {
  auth(k);
  const tx = sheet(TX);
  const row = findRow(tx, ref);
  if (row < 1) throw new Error('Transaction not found');
  if (amount !== undefined && amount !== null && amount !== '') tx.getRange(row, 3).setValue(Number(amount));
  tx.getRange(row, 7).setValue(category);
  tx.getRange(row, 9).setValue(label || '');
  const payee = String(tx.getRange(row, 4).getValue());
  const bank = String(tx.getRange(row, 2).getValue());
  if (bank !== 'Cash' && payee && !/^Unknown/.test(payee)) learn(payee, category, label);
  return true;
}

function addManual(k, amount, label, category) {
  auth(k);
  const now = new Date();
  sheet(TX).appendRow(["'M" + now.getTime(), 'Cash', Number(amount), label || 'Cash', now, now, category, '', label || '', '', 'manual']);
  return true;
}

function addCategory(k, name, emoji) {
  auth(k);
  name = String(name || '').trim();
  if (!name) throw new Error('Give it a name');
  if (name === IGNORE || listCats().some(c => c.name.toLowerCase() === name.toLowerCase())) throw new Error('That category already exists');
  sheet(CATS).appendRow([name, String(emoji || '').trim() || '•']);
  return listCats();
}

function deleteCategory(k, name) {
  auth(k);
  const sh = sheet(CATS);
  const vals = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]) === name) sh.deleteRow(i + 2);
  return listCats(); // past spends keep their old category name in the sheet
}

function getMonth(k, year, month) {
  auth(k);
  const days = new Date(year, month + 1, 0).getDate();
  const byDay = new Array(days).fill(0);
  const byCat = {}, catCount = {};
  const byTime = [['Morning', 0], ['Afternoon', 0], ['Evening', 0], ['Late night', 0]];
  let total = 0, count = 0, pending = 0;
  rows().forEach(r => {
    if (r.t.getFullYear() !== year || r.t.getMonth() !== month || r.category === IGNORE) return;
    total += r.amount; count++;
    if (!r.category) pending++;
    byDay[r.t.getDate() - 1] += r.amount;
    const c = r.category || 'Unsorted';
    byCat[c] = (byCat[c] || 0) + r.amount;
    catCount[c] = (catCount[c] || 0) + 1;
    const h = r.t.getHours();
    byTime[h >= 5 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 22 ? 2 : 3][1] += r.amount;
  });
  return {
    total: Math.round(total), count: count, pending: pending,
    byDay: byDay.map(Math.round),
    byCat: Object.keys(byCat).map(c => [c, Math.round(byCat[c]), catCount[c]]).sort((a, b) => b[1] - a[1]),
    byTime: byTime.map(([n, v]) => [n, Math.round(v)]),
  };
}

/* ---------- helpers ---------- */
function auth(k) { if (k !== SECRET) throw new Error('unauthorized'); }
function sheet(name) { return SpreadsheetApp.getActive().getSheetByName(name); }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function listCats() {
  const sh = sheet(CATS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .filter(r => r[0] !== '')
    .map(r => ({ name: String(r[0]), emoji: String(r[1] || '•') }));
}

function findRow(sh, ref) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  const refs = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < refs.length; i++) if (String(refs[i][0]) === String(ref)) return i + 2;
  return -1;
}

function rows() {
  const sh = sheet(TX);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, HEADERS.length).getValues().map(v => ({
    ref: String(v[0]), bank: String(v[1]), amount: Number(v[2]) || 0, payee: String(v[3]),
    t: v[4] instanceof Date ? v[4] : new Date(v[5]), category: String(v[6] || ''),
    suggested: String(v[7] || ''), label: String(v[8] || ''), raw: String(v[10] || ''),
  }));
}

function serialize(r, rules) {
  const rule = rules[r.payee.toLowerCase()] || {};
  return {
    ref: r.ref, bank: r.bank, amount: r.amount, payee: r.payee, time: r.t.toISOString(),
    category: r.category, suggested: rule.category || r.suggested, label: r.label || rule.label || '',
    // Only send the full SMS for messages the parser wasn't sure about.
    raw: (r.bank === 'Other' || r.bank === 'Unparsed') ? r.raw : '',
  };
}

function rulesMap() {
  const sh = sheet(RULES);
  const map = {};
  if (sh.getLastRow() < 2) return map;
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(([p, c, l]) => {
    map[String(p).toLowerCase()] = { category: String(c || ''), label: String(l || '') };
  });
  return map;
}

function keywordSuggest(payee) {
  const flat = String(payee).toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const kw in KEYWORDS) if (flat.indexOf(kw) !== -1) return KEYWORDS[kw];
  return '';
}

function learn(payee, category, label) {
  const sh = sheet(RULES);
  const key = payee.toLowerCase();
  const n = sh.getLastRow() - 1;
  if (n > 0) {
    const vals = sh.getRange(2, 1, n, 1).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).toLowerCase() === key) {
        sh.getRange(i + 2, 2, 1, 2).setValues([[category, label || sh.getRange(i + 2, 3).getValue()]]);
        return;
      }
    }
  }
  sh.appendRow([payee, category, label || '']);
}

/* ---------- run from the editor to check parsing ---------- */
function testParse() {
  [
    'YES BANK Ac X1234 debited for INR 60.00 on 04DEC26 19:28. UPI:600000000001/ To:paytm.s10mdse@pta. Bal INR 12,345.67. Not U? SMS BLKMB <CustID> to 9800000000',
    'ICICI Bank Acct XX999 debited for Rs 10007.00 on 05-Dec-26; CLEARTRIP PRIVA credited. UPI:100000000002. Call 18000000 for dispute.',
    'CLEARTRIP PRIVATE LIMITED has requested money through Google-pay. On approval, Rs 10007.00 will be debited from your Bank Account-ICICI Bank.',
  ].forEach(s => Logger.log(JSON.stringify(parseSms(s))));
}
