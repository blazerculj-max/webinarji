// Preizkus Apps Script zaledja brez Googla: Code.gs teče v Node z nadomestki
// za Sheets, Koledar, Mail, Properties, Cache, Lock in Utilities.
// Zagon: node tools/test-zaledje.mjs   (neobvezno: --mail <pot.html> shrani primer maila)

import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const koda = fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

/* ── nadomestki ── */

const FORMULA = Symbol('formula');
function vCelico(v) {
  if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);   // Sheets: apostrof = besedilo
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return { [FORMULA]: v };
  return v;
}

class Obseg {
  constructor(list, r, c, nr, nc) { Object.assign(this, { list, r, c, nr, nc }); }
  getValues() {
    return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => {
      const v = (this.list.celice[this.r - 1 + i] || [])[this.c - 1 + j];
      return v === undefined ? '' : v;
    }));
  }
  getValue() { return this.getValues()[0][0]; }
  setValues(vr) {
    vr.forEach((vrstica, i) => vrstica.forEach((v, j) => {
      const r = this.r - 1 + i;
      while (this.list.celice.length <= r) this.list.celice.push([]);
      this.list.celice[r][this.c - 1 + j] = vCelico(v);
    }));
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  setFontWeight() { return this; }
  setNumberFormat() { return this; }
}

class List {
  constructor(ime) { this.ime = ime; this.celice = []; }
  getRange(r, c, nr = 1, nc = 1) { return new Obseg(this, r, c, nr, nc); }
  getDataRange() {
    const nr = Math.max(1, this.celice.length);
    const nc = Math.max(1, ...this.celice.map(v => v.length));
    return new Obseg(this, 1, 1, nr, nc);
  }
  appendRow(v) { this.celice.push(v.map(vCelico)); }
  getLastRow() { return this.celice.length; }
  getMaxRows() { return 1000; }
  setFrozenRows() {}
  deleteRow(r) { this.celice.splice(r - 1, 1); }
}

const listi = {};
const lastnosti = {};
const predpomnilnik = {};
const izhodna = [];
const dogodki = {};
const opozorila = [];
let kvota = 100;
let prviGetBrezMeet = true;

const podpisani = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));

const sandbox = {
  Date, console,
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ({
      getSheetByName: ime => listi[ime] || null,
      insertSheet: ime => (listi[ime] = new List(ime)),
      setSpreadsheetTimeZone() {},
    }),
    flush() {},
    getUi: () => ({ alert: (...a) => opozorila.push(a.join(' | ')), ButtonSet: {}, Button: {} }),
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: k => (k in lastnosti ? lastnosti[k] : null),
      setProperty: (k, v) => { lastnosti[k] = String(v); },
      setProperties: o => Object.entries(o).forEach(([k, v]) => { lastnosti[k] = String(v); }),
    }),
  },
  CacheService: {
    getScriptCache: () => ({
      get: k => predpomnilnik[k] ?? null,
      put: (k, v) => { predpomnilnik[k] = v; },
      remove: k => { delete predpomnilnik[k]; },
    }),
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    getUuid: () => crypto.randomUUID(),
    computeDigest: (alg, s) => podpisani(crypto.createHash(alg).update(s, 'utf8').digest()),
    computeHmacSha256Signature: (s, k) => podpisani(crypto.createHmac('sha256', k).update(s, 'utf8').digest()),
    formatDate(d, tz, vzorec) {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(d).map(x => [x.type, x.value]));
      return vzorec.replace('yyyy', p.year).replace('HH', p.hour.padStart(2, '0')).replace('mm', p.minute).replace(/\bM\b/, String(+p.month)).replace(/\bd\b/, String(+p.day));
    },
    sleep() {},
    newBlob: (podatki, tip, ime) => ({ podatki, tip, ime }),
  },
  Calendar: {
    Calendars: { get: () => ({ id: 'primary' }) },
    Events: {
      insert(vir, kol, opts) {
        assert.equal(opts.conferenceDataVersion, 1);
        const id = 'ev' + Object.keys(dogodki).length;
        dogodki[id] = { ...vir, id };
        return { id };               // prvi odgovor še brez Meet povezave (kot »pending«)
      },
      get(kol, id) {
        if (!dogodki[id]) throw new Error('Not Found');
        if (prviGetBrezMeet) { prviGetBrezMeet = false; return { id }; }
        return { ...dogodki[id], hangoutLink: 'https://meet.google.com/abc-defg-' + id };
      },
      patch(vir, kol, id) { if (!dogodki[id]) throw new Error('Not Found'); Object.assign(dogodki[id], vir); return dogodki[id]; },
      remove(kol, id) { delete dogodki[id]; },
    },
  },
  MailApp: {
    sendEmail(m) { if (kvota < 1) throw new Error('Service invoked too many times for one day: email.'); kvota--; izhodna.push(m); },
    getRemainingDailyQuota: () => kvota,
  },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: s => ({ setMimeType() { return this; }, vsebina: s }),
  },
  ScriptApp: {
    getProjectTriggers: () => [],
    deleteTrigger() {},
    newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }),
  },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'organizator@gmail.com' }) },
};

const ctx = vm.createContext(sandbox);
vm.runInContext(koda, ctx, { filename: 'Code.gs' });

const post = obj => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(obj) } }).vsebina);
const get = p => JSON.parse(ctx.doGet({ parameter: p }).vsebina);
const realNow = Date.now;
const naCas = ms => { Date.now = () => ms; };
const nazajNaCas = () => { Date.now = realNow; };

let testov = 0;
function test(ime, fn) {
  fn();
  testov++;
  console.log('  ✓ ' + ime);
}

console.log('Zaledje:');

test('namestitev pripravi liste in preveri Meet', () => {
  ctx.namesti();
  assert.ok(listi.Webinarji && listi.Prijave);
  assert.match(opozorila.at(-1), /deluje ✓/);
  assert.equal(Object.keys(dogodki).length, 0, 'preizkusni dogodek mora biti izbrisan');
});

test('prijava v admin pred nastavitvijo gesla jasno pove, kaj manjka', () => {
  const r = post({ akcija: 'prijavaAdmin', ime: 'x', geslo: 'y' });
  assert.equal(r.ok, false);
  assert.match(r.napaka, /ni nastavljeno/);
});

ctx.shraniAdmina('Blaz', 'zelo-dolgo-geslo-123');
let zeton;

test('napačno geslo zavrne, pravilno vrne žeton', () => {
  assert.equal(post({ akcija: 'prijavaAdmin', ime: 'blaz', geslo: 'narobe' }).koda, 401);
  const r = post({ akcija: 'prijavaAdmin', ime: ' blaz ', geslo: 'zelo-dolgo-geslo-123' });
  assert.equal(r.ok, true);
  zeton = r.zeton;
  assert.match(zeton, /^\d+\.[0-9a-f]{64}$/);
  assert.equal(lastnosti.ADMIN_HASH.includes('zelo'), false);
});

test('admin dejanja brez/s ponarejenim/poteklim žetonom zavrne', () => {
  assert.equal(post({ akcija: 'seznam' }).koda, 401);
  assert.equal(post({ akcija: 'seznam', zeton: zeton.slice(0, -1) + (zeton.endsWith('0') ? '1' : '0') }).koda, 401);
  const [cas, podpis] = zeton.split('.');
  assert.equal(post({ akcija: 'seznam', zeton: (Number(cas) + 1) + '.' + podpis }).koda, 401);
  naCas(Number(cas) + 1000);
  assert.equal(post({ akcija: 'seznam', zeton }).koda, 401);
  nazajNaCas();
  assert.equal(post({ akcija: 'seznam', zeton }).ok, true);
});

const cez5dni = new Date(Date.now() + 5 * 864e5);
cez5dni.setUTCHours(17, 0, 0, 0);
let w;

test('ustvari webinar: dogodek z Meet povezavo in vrstica v Sheetu', () => {
  assert.match(post({ akcija: 'ustvari', zeton, naslov: 'X', zacetek: new Date(Date.now() - 1e5).toISOString(), trajanje: 60, kapaciteta: 10, opomnik: 24 }).napaka, /prihodnosti/);
  assert.match(post({ akcija: 'ustvari', zeton, naslov: 'X', zacetek: cez5dni.toISOString(), trajanje: 60, kapaciteta: 10, opomnik: 5 }).napaka, /opomnika/);
  const r = post({
    akcija: 'ustvari', zeton, naslov: '2026', opis: 'Prva vrstica\n\nDruga, s podpičjem; in vejico',
    zacetek: cez5dni.toISOString(), trajanje: 60, kapaciteta: 3, opomnik: 24, stran: 'https://primer.github.io/webinarji/admin.html',
  });
  assert.equal(r.ok, true, r.napaka);
  w = r.webinar;
  assert.match(w.id, /^[a-z]{8}$/);
  assert.match(w.meet, /^https:\/\/meet\.google\.com\//);
  assert.equal(w.naslov, '2026', 'naslov iz samih številk ostane besedilo');
  assert.equal(w.stanje, 'odprt');
  const ev = dogodki[Object.keys(dogodki)[0]];
  assert.equal(ev.start.timeZone, 'Europe/Ljubljana');
  assert.match(ev.description, /Prijavna stran: https:\/\/primer\.github\.io\/webinarji\/\?w=/);
});

test('javni podatki ne razkrijejo Meet povezave', () => {
  const r = post({ akcija: 'webinar', id: w.id });
  assert.equal(r.ok, true);
  assert.equal(r.webinar.meet, undefined);
  assert.equal(r.webinar.prostaMesta, 3);
  assert.equal(get({ akcija: 'webinar', id: w.id }).webinar.id, w.id);
  assert.equal(post({ akcija: 'webinar', id: 'neobstaja' }).koda, 404);
  assert.equal(get({}).deluje, true);
});

test('prijava: validacija, vpis, potrditveni mail z .ics', () => {
  assert.match(post({ akcija: 'prijava', id: w.id, ime: 'A', priimek: '', email: 'a@b.si' }).napaka, /ime in priimek/);
  assert.match(post({ akcija: 'prijava', id: w.id, ime: 'A', priimek: 'B', email: 'ni-mail' }).napaka, /ni veljaven/);
  const r = post({ akcija: 'prijava', id: w.id, ime: 'Špela', priimek: 'Čuk <b>', email: ' Spela@Primer.SI ' });
  assert.equal(r.ok, true, r.napaka);
  assert.equal(r.meet, w.meet);
  assert.equal(r.potrditev, true);
  const m = izhodna.at(-1);
  assert.equal(m.to, 'spela@primer.si');
  assert.match(m.subject, /^Prijava potrjena: 2026/);
  assert.match(m.htmlBody, /Pozdravljeni, Špela!/);
  assert.match(m.htmlBody, /Začne se čez [45] dni/);
  assert.match(m.htmlBody, /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
  assert.match(m.body, /Google Meet: https:\/\/meet\.google\.com/);
  const ics = m.attachments[0].podatki;
  assert.equal(m.attachments[0].ime, 'webinar.ics');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:\d{8}T170000Z/);
  assert.match(ics, /DESCRIPTION:Prva vrstica\\n\\nDruga\\, s podpičjem\\; in vejico/);
  for (const v of ics.split('\r\n')) assert.ok(Buffer.byteLength(v) <= 75, 'vrstica predolga: ' + v);
  const vrstica = listi.Prijave.celice.at(-1);
  assert.ok(vrstica[0] instanceof Date);
  assert.ok(vrstica[6] instanceof Date, 'potrditev označena');
});

test('ponovna prijava z istim mailom ne podvoji vrstice in ne pošlje maila', () => {
  const pred = izhodna.length, vrstic = listi.Prijave.celice.length;
  const r = post({ akcija: 'prijava', id: w.id, ime: 'Špela', priimek: 'Čuk', email: 'SPELA@primer.si' });
  assert.equal(r.zePrijavljen, true);
  assert.equal(izhodna.length, pred);
  assert.equal(listi.Prijave.celice.length, vrstic);
});

test('formule v imenu se ne izvedejo, past za robote ne vpiše ničesar', () => {
  post({ akcija: 'prijava', id: w.id, ime: '=HYPERLINK("http://zlo")', priimek: '+1', email: 'f@primer.si' });
  for (const r of listi.Prijave.celice) for (const c of r) assert.ok(!(c && c[FORMULA]), 'formula v celici');
  const vrstic = listi.Prijave.celice.length;
  const r = post({ akcija: 'prijava', id: w.id, ime: 'Bot', priimek: 'Bot', email: 'bot@primer.si', spletna_stran: 'http://x' });
  assert.equal(r.ok, true);
  assert.equal(listi.Prijave.celice.length, vrstic);
});

test('kapaciteta: ko je polno, nova prijava ni mogoča', () => {
  post({ akcija: 'prijava', id: w.id, ime: 'Tretji', priimek: 'T', email: 't@primer.si' });
  assert.equal(post({ akcija: 'webinar', id: w.id }).webinar.stanje, 'polno');
  assert.match(post({ akcija: 'prijava', id: w.id, ime: 'Četrti', priimek: 'Č', email: 'c@primer.si' }).napaka, /zasedena/);
});

test('seznam in prijave za admin', () => {
  const s = post({ akcija: 'seznam', zeton });
  assert.equal(s.webinarji.length, 1);
  assert.equal(s.webinarji[0].prijav, 3);
  const p = post({ akcija: 'prijave', zeton, id: w.id });
  assert.deepEqual(p.prijave.map(x => x.email), ['spela@primer.si', 'f@primer.si', 't@primer.si']);
  assert.equal(p.prijave[1].ime, '=HYPERLINK("http://zlo")');
});

test('opomniki: pošljejo se v oknu pred začetkom, samo enkrat', () => {
  const start = new Date(w.zacetek).getTime();
  naCas(start - 30 * 36e5);
  ctx.posljiOpomnike();
  const pred = izhodna.length;
  naCas(start - 23 * 36e5);
  ctx.posljiOpomnike();
  assert.equal(izhodna.length - pred, 3);
  assert.match(izhodna.at(-1).subject, /^Opomnik: 2026 se začne čez 23 ur/);
  ctx.posljiOpomnike();
  assert.equal(izhodna.length - pred, 3, 'drugič se ne pošlje');
  nazajNaCas();
});

test('urejanje termina obvesti prijavljene in ponastavi opomnike', () => {
  const pred = izhodna.length;
  const nov = new Date(new Date(w.zacetek).getTime() + 864e5);
  const r = post({ akcija: 'uredi', zeton, id: w.id, naslov: '2026', opis: 'Nov opis', zacetek: nov.toISOString(), trajanje: 90, kapaciteta: 5, opomnik: 1, obvesti: true });
  assert.equal(r.ok, true, r.napaka);
  assert.equal(r.obvesceni, 3);
  assert.equal(izhodna.length - pred, 3);
  assert.match(izhodna.at(-1).subject, /^Sprememba termina/);
  assert.match(izhodna.at(-1).attachments[0].podatki, /SEQUENCE:1/);
  assert.equal(r.webinar.razlicica, 1);
  assert.equal(r.webinar.stanje, 'odprt');
  assert.ok(listi.Prijave.celice.slice(1).every(v => v[7] === ''), 'opomniki ponastavljeni');
  const ev = Object.values(dogodki)[0];
  assert.equal(ev.description.startsWith('Nov opis'), true);
  // samo naslov/kapaciteta brez spremembe termina → brez mailov
  const pred2 = izhodna.length;
  const r2 = post({ akcija: 'uredi', zeton, id: w.id, naslov: 'Novo ime', opis: 'Nov opis', zacetek: nov.toISOString(), trajanje: 90, kapaciteta: 6, opomnik: 1, obvesti: true });
  assert.equal(r2.obvesceni, 0);
  assert.equal(izhodna.length, pred2);
  w = r2.webinar;
});

test('dnevna omejitev mailov: prijava uspe, potrditev označena kot neposlana', () => {
  const shranjena = kvota;
  kvota = 0;
  const r = post({ akcija: 'prijava', id: w.id, ime: 'Brez', priimek: 'Maila', email: 'brez@primer.si' });
  assert.equal(r.ok, true);
  assert.equal(r.potrditev, false);
  assert.equal(listi.Prijave.celice.at(-1)[6], 'NI POSLANO');
  assert.equal(post({ akcija: 'prijave', zeton, id: w.id }).prijave.at(-1).potrditev, 'ni poslana');
  kvota = shranjena;
});

test('odstrani prijavo', () => {
  assert.equal(post({ akcija: 'odstraniPrijavo', zeton, id: w.id, email: 'BREZ@primer.si' }).ok, true);
  assert.equal(post({ akcija: 'prijave', zeton, id: w.id }).prijave.length, 3);
  assert.equal(post({ akcija: 'odstraniPrijavo', zeton, id: w.id, email: 'brez@primer.si' }).koda, 404);
});

test('nastavitve: ime organizatorja gre na stran in v pošiljatelja', () => {
  assert.equal(post({ akcija: 'nastavitve', zeton, organizator: '  Akademija   Novak ' }).organizator, 'Akademija Novak');
  assert.equal(post({ akcija: 'webinar', id: w.id }).webinar.organizator, 'Akademija Novak');
  post({ akcija: 'prijava', id: w.id, ime: 'Nova', priimek: 'Oseba', email: 'nova@primer.si' });
  assert.equal(izhodna.at(-1).name, 'Akademija Novak');
});

test('odpoved: dogodek izbrisan, prijavljeni obveščeni, prijave zaprte', () => {
  const pred = izhodna.length;
  const r = post({ akcija: 'preklici', zeton, id: w.id, obvesti: true });
  assert.equal(r.ok, true, r.napaka);
  assert.equal(r.obvesceni, 4);
  assert.match(izhodna.at(-1).subject, /^Odpovedano: Novo ime/);
  assert.equal(izhodna.length - pred, 4);
  assert.equal(Object.keys(dogodki).length, 0);
  assert.equal(post({ akcija: 'webinar', id: w.id }).webinar.stanje, 'preklican');
  assert.match(post({ akcija: 'prijava', id: w.id, ime: 'A', priimek: 'B', email: 'x@primer.si' }).napaka, /odpovedan/);
  assert.match(post({ akcija: 'uredi', zeton, id: w.id, naslov: 'x', zacetek: cez5dni.toISOString(), trajanje: 60, kapaciteta: 5, opomnik: 0 }).napaka, /Odpovedanega/);
});

test('zaklep po preveč napačnih geslih', () => {
  for (let i = 0; i < 8; i++) post({ akcija: 'prijavaAdmin', ime: 'blaz', geslo: 'narobe' + i });
  assert.equal(post({ akcija: 'prijavaAdmin', ime: 'blaz', geslo: 'zelo-dolgo-geslo-123' }).koda, 429);
  delete predpomnilnik.neuspesne;
  assert.equal(post({ akcija: 'prijavaAdmin', ime: 'blaz', geslo: 'zelo-dolgo-geslo-123' }).ok, true);
});

test('nova gesla izničijo stare žetone', () => {
  ctx.shraniAdmina('blaz', 'drugo-dolgo-geslo');
  assert.equal(post({ akcija: 'seznam', zeton }).koda, 401);
});

test('slovenska števila in datumi', () => {
  assert.equal(ctx.trajanjeBesedilo(864e5 * 2 + 36e5 * 3), '2 dneva in 3 ure');
  assert.equal(ctx.trajanjeBesedilo(864e5 * 5 + 36e5), '5 dni in 1 uro');
  assert.equal(ctx.trajanjeBesedilo(36e5 * 2 + 6e4 * 4), '2 uri in 4 minute');
  assert.equal(ctx.trajanjeBesedilo(6e4 * 21), '21 minut');
  assert.equal(ctx.datumBesedilo(new Date('2026-12-10T17:00:00Z')), 'četrtek, 10. decembra 2026');
  assert.equal(ctx.uraBesedilo(new Date('2026-12-10T17:00:00Z')), '18.00');
  assert.equal(ctx.uraBesedilo(new Date('2026-07-10T16:30:00Z')), '18.30', 'poletni čas');
});

test('napaka, ko storitev Koledar ni vklopljena', () => {
  const kol = sandbox.Calendar;
  delete sandbox.Calendar;
  const r = post({ akcija: 'prijavaAdmin', ime: 'blaz', geslo: 'drugo-dolgo-geslo' });
  const r2 = post({ akcija: 'ustvari', zeton: r.zeton, naslov: 'X', zacetek: cez5dni.toISOString(), trajanje: 60, kapaciteta: 5, opomnik: 0 });
  assert.match(r2.napaka, /Google Calendar API/);
  sandbox.Calendar = kol;
});

console.log(`\n${testov} preizkusov uspešnih, poslanih ${izhodna.length} mailov.`);

const i = process.argv.indexOf('--mail');
if (i > 0) {
  const potrditev = izhodna.find(m => /^Prijava potrjena/.test(m.subject));
  fs.writeFileSync(process.argv[i + 1], potrditev.htmlBody);
  console.log('Primer maila: ' + process.argv[i + 1]);
}
