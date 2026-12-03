/**
 * WEBINARJI — zaledje (Google Apps Script)
 *
 * Teče v Google Sheetu (Razširitve → Apps Script). Sheet je baza:
 * zavihek »Webinarji« hrani termine, zavihek »Prijave« prijavljene.
 * Namestitev: glej NAVODILA.md v repozitoriju.
 *
 * Kaj počne:
 *  - admin (uporabniško ime + geslo) ustvari webinar → v tvojem Google
 *    Koledarju nastane dogodek s samodejno Google Meet povezavo,
 *  - udeleženec se prijavi (ime, priimek, e-pošta) → dobi mail s terminom,
 *    Meet povezavo, gumbom »Google Koledar« in priponko .ics (Apple/Outlook),
 *  - po želji pošlje opomnik pred začetkom (sprožilec vsakih 10 minut).
 *
 * Udeležencev NE dodajamo kot goste na Google dogodek: Google bi ob vsakem
 * novem gostu lahko vsem prejšnjim poslal »posodobljeno povabilo«.
 */

const TZ = 'Europe/Ljubljana';
const LIST_WEBINARJI = 'Webinarji';
const LIST_PRIJAVE = 'Prijave';
const KOLEDAR = 'primary';
const ZETON_UR = 12;
const MAKS_NEUSPESNIH = 8;       // neuspešnih prijav v admin v 15 minutah
const ITERACIJ_ZGOSTITVE = 1000;

// Stolpci (indeks od 0)
const W = { ID: 0, NASLOV: 1, OPIS: 2, ZACETEK: 3, TRAJANJE: 4, KAPACITETA: 5, OPOMNIK: 6, MEET: 7, STATUS: 8, EVENT: 9, USTVARJEN: 10, RAZLICICA: 11 };
const W_GLAVA = ['ID', 'Naslov', 'Opis', 'Začetek', 'Trajanje (min)', 'Kapaciteta', 'Opomnik (ur prej)', 'Meet povezava', 'Status', 'ID dogodka v koledarju', 'Ustvarjen', 'Različica'];
const P = { CAS: 0, WID: 1, WNASLOV: 2, IME: 3, PRIIMEK: 4, EMAIL: 5, POTRDITEV: 6, OPOMNIK: 7 };
const P_GLAVA = ['Prijavljen', 'ID webinarja', 'Webinar', 'Ime', 'Priimek', 'E-pošta', 'Potrditev poslana', 'Opomnik poslan'];

const OPOMNIKI = [0, 1, 3, 24];
const DNEVI = ['nedelja', 'ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota'];
const MESECI = ['januarja', 'februarja', 'marca', 'aprila', 'maja', 'junija', 'julija', 'avgusta', 'septembra', 'oktobra', 'novembra', 'decembra'];

class Napaka extends Error {
  constructor(sporocilo, koda) { super(sporocilo); this.koda = koda || 400; }
}

/* ───────────────────────── Meni v Sheetu ───────────────────────── */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Webinarji')
    .addItem('1. Namesti (enkrat)', 'namesti')
    .addItem('2. Nastavi admin ime in geslo', 'nastaviAdmina')
    .addSeparator()
    .addItem('Pošlji testni mail sebi', 'testniMail')
    .addToUi();
}

function namesti() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  pripraviList(ss, LIST_WEBINARJI, W_GLAVA, [W.ID + 1]);
  pripraviList(ss, LIST_PRIJAVE, P_GLAVA, [P.WID + 1]);

  const lastnosti = PropertiesService.getScriptProperties();
  if (!lastnosti.getProperty('SKRIVNOST')) lastnosti.setProperty('SKRIVNOST', novaSkrivnost());

  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'posljiOpomnike')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('posljiOpomnike').timeBased().everyMinutes(10).create();

  const porocilo = ['Zavihka »Webinarji« in »Prijave« sta pripravljena.', 'Sprožilec za opomnike teče vsakih 10 minut.'];
  try {
    const jutri = new Date(Date.now() + 24 * 3600e3);
    const dogodek = ustvariDogodek({ naslov: 'Webinarji — preizkus Meet povezave', opis: 'Samodejni preizkus, dogodek se takoj izbriše.', zacetek: jutri, trajanje: 15 });
    Calendar.Events.remove(KOLEDAR, dogodek.eventId, { sendUpdates: 'none' });
    porocilo.push('Google Koledar + Meet: deluje ✓');
  } catch (err) {
    porocilo.push('Google Koledar + Meet: NE deluje ✗ — ' + prevediNapako(err));
  }
  if (!lastnosti.getProperty('ADMIN_HASH')) porocilo.push('', 'Naslednji korak: Webinarji → 2. Nastavi admin ime in geslo.');
  ui.alert('Namestitev', porocilo.join('\n'), ui.ButtonSet.OK);
}

function pripraviList(ss, ime, glava, tekstovniStolpci) {
  let list = ss.getSheetByName(ime);
  if (!list) list = ss.insertSheet(ime);
  if (!list.getRange(1, 1).getValue()) {
    list.getRange(1, 1, 1, glava.length).setValues([glava]).setFontWeight('bold');
    list.setFrozenRows(1);
  }
  tekstovniStolpci.forEach(s => list.getRange(1, s, list.getMaxRows(), 1).setNumberFormat('@'));
}

function nastaviAdmina() {
  const ui = SpreadsheetApp.getUi();
  const r1 = ui.prompt('Admin uporabniško ime', 'Vpiši uporabniško ime za admin stran (vsaj 3 znaki):', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const ime = r1.getResponseText().trim();
  if (ime.length < 3) { ui.alert('Uporabniško ime mora imeti vsaj 3 znake.'); return; }

  const r2 = ui.prompt('Admin geslo', 'Vpiši geslo (vsaj 10 znakov). Shrani se samo zgoščeno, ne v berljivi obliki.', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  const geslo = r2.getResponseText();
  if (geslo.length < 10) { ui.alert('Geslo mora imeti vsaj 10 znakov.'); return; }

  shraniAdmina(ime, geslo);
  ui.alert('Shranjeno. Vse obstoječe admin prijave so odjavljene.');
}

function shraniAdmina(ime, geslo) {
  const sol = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({
    ADMIN_IME: ime,
    ADMIN_SOL: sol,
    ADMIN_HASH: zgosti(geslo, sol),
    SKRIVNOST: novaSkrivnost(), // nova skrivnost = stari žetoni ne veljajo več
  });
}

function testniMail() {
  const naslov = Session.getEffectiveUser().getEmail();
  const w = {
    id: 'preizkus', naslov: 'Preizkusni webinar', opis: 'Tako bo videti potrditveni mail, ki ga prejmejo prijavljeni.',
    zacetek: new Date(Date.now() + 3 * 24 * 3600e3 + 2 * 3600e3), trajanje: 60, opomnik: 24,
    meet: 'https://meet.google.com/', razlicica: 0,
  };
  posljiPotrditev(w, { ime: 'Testni', priimek: 'Udeleženec', email: naslov });
  SpreadsheetApp.getUi().alert('Testni mail je poslan na ' + naslov + '.');
}

/* ───────────────────────── Spletni vmesnik ───────────────────────── */

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.akcija === 'webinar') return odgovor(() => javniWebinar({ id: p.id }));
  return json({ ok: true, storitev: 'webinarji', deluje: true });
}

function doPost(e) {
  let zahteva;
  try {
    zahteva = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json({ ok: false, napaka: 'Neveljavna zahteva.' });
  }
  return odgovor(() => obdelaj(zahteva || {}));
}

function odgovor(fn) {
  try {
    return json(Object.assign({ ok: true }, fn()));
  } catch (err) {
    if (err instanceof Napaka) return json({ ok: false, napaka: err.message, koda: err.koda });
    console.error(err && err.stack || err);
    return json({ ok: false, napaka: prevediNapako(err), koda: 500 });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function obdelaj(z) {
  const javne = { webinar: javniWebinar, prijava: prijava, prijavaAdmin: prijavaAdmin };
  const admin = {
    seznam: seznam, ustvari: ustvari, uredi: uredi, preklici: preklici,
    prijave: seznamPrijav, odstraniPrijavo: odstraniPrijavo, nastavitve: shraniNastavitve,
  };
  if (javne[z.akcija]) return javne[z.akcija](z);
  if (admin[z.akcija]) {
    preveriZeton(z.zeton);
    return admin[z.akcija](z);
  }
  throw new Napaka('Neznana akcija.');
}

function prevediNapako(err) {
  const m = String(err && err.message || err);
  if (/Calendar is not defined/.test(m)) return 'V Apps Scriptu ni vklopljena storitev »Google Calendar API« (glej navodila, korak 3).';
  if (/Service invoked too many times|Prekoračili/i.test(m)) return 'Google je začasno omejil število dejanj. Poskusite čez nekaj minut.';
  return 'Napaka na strežniku: ' + m;
}

/* ───────────────────────── Javno ───────────────────────── */

function javniWebinar(z) {
  const w = najdiWebinar(z.id);
  if (!w) throw new Napaka('Webinarja ne najdemo. Preverite, ali je povezava pravilna.', 404);
  return { webinar: javniPogled(w, steviloPrijav(w.id)) };
}

function prijava(z) {
  const ime = cist(z.ime, 60);
  const priimek = cist(z.priimek, 80);
  const email = cist(z.email, 120).toLowerCase();

  if (z.spletna_stran) { // past za robote: polje je skrito, človek ga ne izpolni
    return { webinar: null, meet: '', email: email, potrditev: true };
  }
  if (!ime || !priimek) throw new Napaka('Vpišite ime in priimek.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Napaka('E-naslov ni veljaven.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const w = najdiWebinar(z.id);
    if (!w) throw new Napaka('Webinarja ne najdemo. Preverite, ali je povezava pravilna.', 404);
    const vse = berPrijave().filter(p => p.wid === w.id);
    const stanje = izracunajStanje(w, vse.length);
    if (stanje === 'preklican') throw new Napaka('Ta webinar je odpovedan.');
    if (stanje === 'koncan') throw new Napaka('Ta webinar je že končan.');

    const obstojeca = vse.find(p => p.email === email);
    if (obstojeca) {
      return { webinar: javniPogled(w, vse.length), meet: w.meet, email: email, zePrijavljen: true, potrditev: !!obstojeca.potrditev };
    }
    if (stanje === 'polno') throw new Napaka('Vsa mesta so že zasedena.');

    const list = listi().prijave;
    list.appendRow([new Date(), w.id, besedilo(w.naslov), besedilo(ime), besedilo(priimek), besedilo(email), '', '']);
    const vrstica = list.getLastRow();

    let poslano = false;
    try {
      poslano = posljiPotrditev(w, { ime: ime, priimek: priimek, email: email });
    } catch (err) {
      console.error('Potrditev ni poslana: ' + err);
    }
    list.getRange(vrstica, P.POTRDITEV + 1).setValue(poslano ? new Date() : besedilo('NI POSLANO'));

    return { webinar: javniPogled(w, vse.length + 1), meet: w.meet, email: email, potrditev: poslano };
  } finally {
    lock.releaseLock();
  }
}

/* ───────────────────────── Admin prijava ───────────────────────── */

function prijavaAdmin(z) {
  const lastnosti = PropertiesService.getScriptProperties();
  const cache = CacheService.getScriptCache();
  const neuspesne = Number(cache.get('neuspesne') || 0);
  if (neuspesne >= MAKS_NEUSPESNIH) throw new Napaka('Preveč neuspešnih poskusov. Poskusite znova čez 15 minut.', 429);

  const hash = lastnosti.getProperty('ADMIN_HASH');
  if (!hash) throw new Napaka('Admin geslo še ni nastavljeno. V Sheetu izberite Webinarji → Nastavi admin ime in geslo.', 503);

  const imeOk = enakoVarno(String(z.ime || '').trim().toLowerCase(), String(lastnosti.getProperty('ADMIN_IME') || '').toLowerCase());
  const gesloOk = enakoVarno(zgosti(String(z.geslo || ''), lastnosti.getProperty('ADMIN_SOL')), hash);
  if (!imeOk || !gesloOk) {
    cache.put('neuspesne', String(neuspesne + 1), 900);
    throw new Napaka('Napačno uporabniško ime ali geslo.', 401);
  }
  cache.remove('neuspesne');
  const potece = Date.now() + ZETON_UR * 3600e3;
  return { zeton: potece + '.' + podpis(String(potece)), potece: potece };
}

function preveriZeton(zeton) {
  const deli = String(zeton || '').split('.');
  const veljaven = deli.length === 2 && enakoVarno(podpis(deli[0]), deli[1]) && Number(deli[0]) > Date.now();
  if (!veljaven) throw new Napaka('Seja je potekla. Prijavite se znova.', 401);
}

function podpis(s) {
  return hex(Utilities.computeHmacSha256Signature(s, PropertiesService.getScriptProperties().getProperty('SKRIVNOST') || ''));
}

function zgosti(geslo, sol) {
  let h = sol + ':' + geslo;
  for (let i = 0; i < ITERACIJ_ZGOSTITVE; i++) {
    h = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + sol, Utilities.Charset.UTF_8));
  }
  return h;
}

function novaSkrivnost() {
  return (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function hex(bajti) {
  return bajti.map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

function enakoVarno(a, b) {
  a = String(a); b = String(b);
  let razlika = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) razlika |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return razlika === 0;
}

/* ───────────────────────── Admin dejanja ───────────────────────── */

function seznam() {
  const prijave = berPrijave();
  const webinarji = beriWebinarje().map(w => adminPogled(w, prijave.filter(p => p.wid === w.id).length));
  return {
    webinarji: webinarji,
    organizator: organizator(),
    kvota: MailApp.getRemainingDailyQuota(),
  };
}

function ustvari(z) {
  const d = preveriPodatke(z, true);
  if (z.stran) shraniStran(z.stran);
  const id = novId();
  const dogodek = ustvariDogodek(Object.assign({ id: id }, d));
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    listi().webinarji.appendRow([
      id, besedilo(d.naslov), besedilo(d.opis), d.zacetek, d.trajanje, d.kapaciteta, d.opomnik,
      dogodek.meet, 'aktiven', dogodek.eventId, new Date(), 0,
    ]);
  } finally {
    lock.releaseLock();
  }
  return { webinar: adminPogled(najdiWebinar(id), 0) };
}

function uredi(z) {
  const d = preveriPodatke(z, false);
  if (z.stran) shraniStran(z.stran);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let w, prijavljeni, casSpremenjen, opozorilo = '';
  try {
    w = najdiWebinar(z.id);
    if (!w) throw new Napaka('Webinarja ne najdemo.', 404);
    if (w.status === 'preklican') throw new Napaka('Odpovedanega webinarja ni mogoče urejati.');

    casSpremenjen = w.zacetek.getTime() !== d.zacetek.getTime() || w.trajanje !== d.trajanje;
    const vsebinaSpremenjena = casSpremenjen || w.naslov !== d.naslov || w.opis !== d.opis;

    if (vsebinaSpremenjena && w.eventId) {
      try {
        Calendar.Events.patch(virDogodka(Object.assign({ id: w.id }, d)), KOLEDAR, w.eventId, { sendUpdates: 'none' });
      } catch (err) {
        opozorilo = 'Dogodka v tvojem Google Koledarju ni bilo mogoče posodobiti (je bil izbrisan?). Podatki webinarja so kljub temu shranjeni.';
      }
    }
    const razlicica = w.razlicica + (vsebinaSpremenjena ? 1 : 0);
    listi().webinarji.getRange(w.vrstica, W.NASLOV + 1, 1, 6)
      .setValues([[besedilo(d.naslov), besedilo(d.opis), d.zacetek, d.trajanje, d.kapaciteta, d.opomnik]]);
    listi().webinarji.getRange(w.vrstica, W.RAZLICICA + 1).setValue(razlicica);

    prijavljeni = berPrijave().filter(p => p.wid === w.id);
    if (casSpremenjen) { // nov termin → opomnik naj gre znova
      prijavljeni.filter(p => p.opomnik).forEach(p => listi().prijave.getRange(p.vrstica, P.OPOMNIK + 1).setValue(''));
    }
    w = najdiWebinar(z.id);
  } finally {
    lock.releaseLock();
  }

  let obvesceni = 0, neobvesceni = 0;
  if (z.obvesti && casSpremenjen) {
    prijavljeni.forEach(p => {
      if (MailApp.getRemainingDailyQuota() < 1) { neobvesceni++; return; }
      posljiSpremembo(w, p);
      obvesceni++;
    });
  }
  return { webinar: adminPogled(w, prijavljeni.length), obvesceni: obvesceni, neobvesceni: neobvesceni, opozorilo: opozorilo };
}

function preklici(z) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let w;
  try {
    w = najdiWebinar(z.id);
    if (!w) throw new Napaka('Webinarja ne najdemo.', 404);
    if (w.status === 'preklican') return { webinar: adminPogled(w, steviloPrijav(w.id)), obvesceni: 0, neobvesceni: 0 };
    if (w.eventId) {
      try { Calendar.Events.remove(KOLEDAR, w.eventId, { sendUpdates: 'none' }); } catch (err) { /* že izbrisan */ }
    }
    listi().webinarji.getRange(w.vrstica, W.STATUS + 1).setValue('preklican');
    w.status = 'preklican';
  } finally {
    lock.releaseLock();
  }
  const prijavljeni = berPrijave().filter(p => p.wid === w.id);
  let obvesceni = 0, neobvesceni = 0;
  if (z.obvesti && w.zacetek.getTime() + w.trajanje * 60000 > Date.now()) {
    prijavljeni.forEach(p => {
      if (MailApp.getRemainingDailyQuota() < 1) { neobvesceni++; return; }
      posljiOdpoved(w, p);
      obvesceni++;
    });
  }
  return { webinar: adminPogled(w, prijavljeni.length), obvesceni: obvesceni, neobvesceni: neobvesceni };
}

function seznamPrijav(z) {
  const w = najdiWebinar(z.id);
  if (!w) throw new Napaka('Webinarja ne najdemo.', 404);
  const prijave = berPrijave().filter(p => p.wid === w.id).map(p => ({
    cas: p.cas.toISOString(), ime: p.ime, priimek: p.priimek, email: p.email,
    potrditev: p.potrditev ? 'poslana' : 'ni poslana', opomnik: p.opomnik ? 'poslan' : '',
  }));
  return { webinar: adminPogled(w, prijave.length), prijave: prijave };
}

function odstraniPrijavo(z) {
  const email = cist(z.email, 120).toLowerCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = berPrijave().find(x => x.wid === String(z.id) && x.email === email);
    if (!p) throw new Napaka('Prijave ne najdemo.', 404);
    listi().prijave.deleteRow(p.vrstica);
  } finally {
    lock.releaseLock();
  }
  return {};
}

function shraniNastavitve(z) {
  PropertiesService.getScriptProperties().setProperty('ORGANIZATOR', cist(z.organizator, 80));
  return { organizator: organizator() };
}

function preveriPodatke(z, nov) {
  const naslov = cist(z.naslov, 150);
  const opis = String(z.opis || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 4000);
  const zacetek = new Date(z.zacetek);
  const trajanje = Math.round(Number(z.trajanje));
  const kapaciteta = Math.round(Number(z.kapaciteta));
  const opomnik = Number(z.opomnik);
  if (!naslov) throw new Napaka('Vpiši naslov webinarja.');
  if (isNaN(zacetek.getTime())) throw new Napaka('Začetek ni veljaven datum.');
  if (nov && zacetek.getTime() < Date.now()) throw new Napaka('Začetek mora biti v prihodnosti.');
  if (!(trajanje >= 10 && trajanje <= 600)) throw new Napaka('Trajanje mora biti med 10 in 600 minut.');
  if (!(kapaciteta >= 1 && kapaciteta <= 1000)) throw new Napaka('Kapaciteta mora biti med 1 in 1000.');
  if (OPOMNIKI.indexOf(opomnik) < 0) throw new Napaka('Neveljavna izbira opomnika.');
  return { naslov: naslov, opis: opis, zacetek: zacetek, trajanje: trajanje, kapaciteta: kapaciteta, opomnik: opomnik };
}

/* ───────────────────────── Google Koledar + Meet ───────────────────────── */

function virDogodka(d) {
  const konec = new Date(d.zacetek.getTime() + d.trajanje * 60000);
  const stran = PropertiesService.getScriptProperties().getProperty('STRAN');
  const dodatek = d.id && stran ? '\n\nPrijavna stran: ' + prijavnaPovezava(stran, d.id) : '';
  return {
    summary: d.naslov,
    description: (d.opis || '') + dodatek,
    start: { dateTime: d.zacetek.toISOString(), timeZone: TZ },
    end: { dateTime: konec.toISOString(), timeZone: TZ },
  };
}

function ustvariDogodek(d) {
  const vir = virDogodka(d);
  vir.conferenceData = { createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  vir.guestsCanInviteOthers = false;
  vir.guestsCanSeeOtherGuests = false;
  let dogodek = Calendar.Events.insert(vir, KOLEDAR, { conferenceDataVersion: 1, sendUpdates: 'none' });
  for (let i = 0; i < 8 && !meetIz(dogodek); i++) {
    Utilities.sleep(800);
    dogodek = Calendar.Events.get(KOLEDAR, dogodek.id);
  }
  const meet = meetIz(dogodek);
  if (!meet) {
    try { Calendar.Events.remove(KOLEDAR, dogodek.id, { sendUpdates: 'none' }); } catch (err) { /* nič */ }
    throw new Napaka('Google ni ustvaril Meet povezave. Poskusi znova čez minuto.', 502);
  }
  return { eventId: dogodek.id, meet: meet };
}

function meetIz(dogodek) {
  if (!dogodek) return '';
  if (dogodek.hangoutLink) return dogodek.hangoutLink;
  const vstopi = (dogodek.conferenceData && dogodek.conferenceData.entryPoints) || [];
  const video = vstopi.find(v => v.entryPointType === 'video');
  return video ? video.uri : '';
}

/* ───────────────────────── Maili ───────────────────────── */

function posljiPotrditev(w, oseba) {
  if (MailApp.getRemainingDailyQuota() < 1) return false;
  const org = organizator();
  const opomnikBesedilo = w.opomnik ? '<p style="margin:0 0 16px;">' + ubezi(opomnikNapoved(w.opomnik)) + '</p>' : '';
  const html = ovojMaila(
    '<p style="margin:0 0 12px;font-size:16px;">Pozdravljeni, ' + ubezi(oseba.ime) + '!</p>' +
    '<p style="margin:0 0 20px;">Hvala za prijavo. Vaše mesto na webinarju je rezervirano.</p>' +
    blokTermina(w, true) +
    blokKoledarja(w) +
    opomnikBesedilo +
    podpisMaila(org)
  , org);
  const tekst = [
    'Pozdravljeni, ' + oseba.ime + '!', '', 'Hvala za prijavo. Vaše mesto na webinarju je rezervirano.', '',
    tekstTermina(w, true), '',
    'Dodajte v Google Koledar: ' + googleKoledarPovezava(w),
    'Apple / Outlook: odprite priponko webinar.ics.', '',
    w.opomnik ? opomnikNapoved(w.opomnik) + '\n' : '',
    org ? 'Lep pozdrav,\n' + org : 'Lep pozdrav',
  ].join('\n');
  posljiMail(oseba.email, 'Prijava potrjena: ' + w.naslov, html, tekst, [icsPriponka(w)]);
  return true;
}

function posljiOpomnik(w, oseba) {
  const org = organizator();
  const kdaj = 'čez ' + trajanjeBesedilo(w.zacetek.getTime() - Date.now());
  const html = ovojMaila(
    '<p style="margin:0 0 12px;font-size:16px;">Pozdravljeni, ' + ubezi(oseba.ime) + '!</p>' +
    '<p style="margin:0 0 20px;">Opomnik: webinar se začne <strong>' + ubezi(kdaj) + '</strong>. Povezava za vstop je spodaj.</p>' +
    blokTermina(w, false) + podpisMaila(org)
  , org);
  const tekst = ['Pozdravljeni, ' + oseba.ime + '!', '', 'Opomnik: webinar se začne ' + kdaj + '.', '', tekstTermina(w, false), '', org ? 'Lep pozdrav,\n' + org : 'Lep pozdrav'].join('\n');
  posljiMail(oseba.email, 'Opomnik: ' + w.naslov + ' se začne ' + kdaj, html, tekst, []);
}

function posljiSpremembo(w, oseba) {
  const org = organizator();
  const html = ovojMaila(
    '<p style="margin:0 0 12px;font-size:16px;">Pozdravljeni, ' + ubezi(oseba.ime) + '!</p>' +
    '<p style="margin:0 0 20px;">Termin webinarja, na katerega ste prijavljeni, se je <strong>spremenil</strong>. Nov termin:</p>' +
    blokTermina(w, true) + blokKoledarja(w) +
    '<p style="margin:0 0 16px;">Če ste si prejšnji termin že dodali v koledar, ga prosimo izbrišite.</p>' +
    podpisMaila(org)
  , org);
  const tekst = ['Pozdravljeni, ' + oseba.ime + '!', '', 'Termin webinarja se je spremenil. Nov termin:', '', tekstTermina(w, true), '',
    'Dodajte v Google Koledar: ' + googleKoledarPovezava(w), 'Apple / Outlook: odprite priponko webinar.ics.', '',
    'Če ste si prejšnji termin že dodali v koledar, ga prosimo izbrišite.', '', org ? 'Lep pozdrav,\n' + org : 'Lep pozdrav'].join('\n');
  posljiMail(oseba.email, 'Sprememba termina: ' + w.naslov, html, tekst, [icsPriponka(w)]);
}

function posljiOdpoved(w, oseba) {
  const org = organizator();
  const termin = datumBesedilo(w.zacetek) + ' ob ' + uraBesedilo(w.zacetek);
  const html = ovojMaila(
    '<p style="margin:0 0 12px;font-size:16px;">Pozdravljeni, ' + ubezi(oseba.ime) + '!</p>' +
    '<p style="margin:0 0 16px;">Žal vas moramo obvestiti, da je webinar <strong>' + ubezi(w.naslov) + '</strong> (' + ubezi(termin) + ') <strong>odpovedan</strong>.</p>' +
    '<p style="margin:0 0 16px;">Če ste si termin dodali v koledar, ga lahko izbrišete. Opravičujemo se za nevšečnosti.</p>' +
    podpisMaila(org)
  , org);
  const tekst = ['Pozdravljeni, ' + oseba.ime + '!', '', 'Žal vas moramo obvestiti, da je webinar "' + w.naslov + '" (' + termin + ') odpovedan.', '',
    'Če ste si termin dodali v koledar, ga lahko izbrišete. Opravičujemo se za nevšečnosti.', '', org ? 'Lep pozdrav,\n' + org : 'Lep pozdrav'].join('\n');
  posljiMail(oseba.email, 'Odpovedano: ' + w.naslov, html, tekst, []);
}

function posljiMail(komu, zadeva, html, tekst, priponke) {
  const sporocilo = { to: komu, subject: zadeva, htmlBody: html, body: tekst, attachments: priponke };
  const org = organizator();
  if (org) sporocilo.name = org;
  MailApp.sendEmail(sporocilo);
}

function opomnikNapoved(ure) {
  if (ure >= 24) return 'Dan pred webinarjem vam pošljemo še opomnik.';
  return 'Pred začetkom (' + ure + ' ' + sklon(ure, ['uro', 'uri', 'ure', 'ur']) + ' prej) vam pošljemo še opomnik.';
}

const BARVA = '#2f5d50';

function ovojMaila(vsebina, org) {
  return '<!doctype html><html lang="sl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#f4f1ea;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ea;"><tr><td align="center" style="padding:28px 12px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e4ded1;border-radius:14px;">' +
    '<tr><td style="padding:30px 30px 10px;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d1c1a;">' + vsebina + '</td></tr>' +
    '<tr><td style="padding:6px 30px 26px;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#8b8578;">' +
    'Mail ste prejeli, ker ste se prijavili na webinar' + (org ? ' (' + ubezi(org) + ')' : '') + '. Vaše ime in e-naslov uporabljamo samo za obvestila o tem webinarju.' +
    '</td></tr></table></td></tr></table></body></html>';
}

function blokTermina(w, zOdstevanjem) {
  const konec = new Date(w.zacetek.getTime() + w.trajanje * 60000);
  const doZacetka = w.zacetek.getTime() - Date.now();
  const odstevanje = zOdstevanjem && doZacetka > 0
    ? '<tr><td style="padding:2px 0 0;color:' + BARVA + ';font-weight:bold;">Začne se čez ' + ubezi(trajanjeBesedilo(doZacetka)) + '.</td></tr>' : '';
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ec;border-radius:10px;margin:0 0 20px;">' +
    '<tr><td style="padding:20px 22px;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d1c1a;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    '<tr><td style="font-family:Georgia,serif;font-size:21px;line-height:1.3;padding:0 0 10px;">' + ubezi(w.naslov) + '</td></tr>' +
    '<tr><td><strong>' + ubezi(velikaZacetnica(datumBesedilo(w.zacetek))) + '</strong></td></tr>' +
    '<tr><td>' + uraBesedilo(w.zacetek) + '–' + uraBesedilo(konec) + ' (slovenski čas)</td></tr>' +
    odstevanje +
    '<tr><td style="padding:18px 0 6px;"><a href="' + ubezi(w.meet) + '" style="display:inline-block;background:' + BARVA + ';color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px;">Pridruži se v Google Meet</a></td></tr>' +
    '<tr><td style="font-size:13px;color:#6b665c;">ali odprite: <a href="' + ubezi(w.meet) + '" style="color:' + BARVA + ';">' + ubezi(w.meet) + '</a></td></tr>' +
    '</table></td></tr></table>';
}

function blokKoledarja(w) {
  return '<p style="margin:0 0 8px;"><strong>Dodajte termin v koledar</strong></p>' +
    '<p style="margin:0 0 20px;">' +
    '<a href="' + ubezi(googleKoledarPovezava(w)) + '" style="display:inline-block;border:1px solid ' + BARVA + ';color:' + BARVA + ';text-decoration:none;font-weight:bold;padding:9px 16px;border-radius:8px;margin:0 8px 8px 0;">Google Koledar</a>' +
    '<span style="display:inline-block;color:#4a463f;padding:9px 0;">Apple / Outlook: odprite priponko <em>webinar.ics</em></span></p>';
}

function podpisMaila(org) {
  return '<p style="margin:0 0 18px;">Lep pozdrav' + (org ? ',<br>' + ubezi(org) : '') + '</p>';
}

function tekstTermina(w, zOdstevanjem) {
  const konec = new Date(w.zacetek.getTime() + w.trajanje * 60000);
  const vrstice = [
    w.naslov,
    velikaZacetnica(datumBesedilo(w.zacetek)) + ', ' + uraBesedilo(w.zacetek) + '–' + uraBesedilo(konec) + ' (slovenski čas)',
  ];
  const doZacetka = w.zacetek.getTime() - Date.now();
  if (zOdstevanjem && doZacetka > 0) vrstice.push('Začne se čez ' + trajanjeBesedilo(doZacetka) + '.');
  vrstice.push('', 'Google Meet: ' + w.meet);
  return vrstice.join('\n');
}

function ubezi(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ───────────────────────── Koledarske datoteke ───────────────────────── */

function icsPriponka(w) {
  return Utilities.newBlob(ics(w), 'text/calendar', 'webinar.ics');
}

function ics(w) {
  const konec = new Date(w.zacetek.getTime() + w.trajanje * 60000);
  const opis = (w.opis ? w.opis + '\n\n' : '') + 'Pridruži se v Google Meet: ' + w.meet;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Webinarji//SL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:' + w.id + '@webinarji',
    'SEQUENCE:' + (w.razlicica || 0),
    'DTSTAMP:' + icsCas(new Date()),
    'DTSTART:' + icsCas(w.zacetek),
    'DTEND:' + icsCas(konec),
    'SUMMARY:' + icsTekst(w.naslov),
    'DESCRIPTION:' + icsTekst(opis),
    'LOCATION:' + icsTekst(w.meet),
    'URL:' + w.meet,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsTekst(w.naslov), 'TRIGGER:-PT15M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].map(zlozi).join('\r\n') + '\r\n';
}

function icsCas(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function icsTekst(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function zlozi(vrstica) { // RFC 5545: vrstice največ 75 bajtov
  const deli = [];
  let trenutna = '', bajti = 0;
  for (const znak of vrstica) {
    const cp = znak.codePointAt(0);
    const b = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bajti + b > (deli.length ? 74 : 75)) { deli.push(trenutna); trenutna = ''; bajti = 0; }
    trenutna += znak; bajti += b;
  }
  deli.push(trenutna);
  return deli.join('\r\n ');
}

function googleKoledarPovezava(w) {
  const konec = new Date(w.zacetek.getTime() + w.trajanje * 60000);
  const opis = ((w.opis ? w.opis.slice(0, 800) + '\n\n' : '') + 'Pridruži se v Google Meet: ' + w.meet);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    '&text=' + encodeURIComponent(w.naslov) +
    '&dates=' + icsCas(w.zacetek) + '/' + icsCas(konec) +
    '&details=' + encodeURIComponent(opis) +
    '&location=' + encodeURIComponent(w.meet) +
    '&ctz=' + encodeURIComponent(TZ);
}

/* ───────────────────────── Opomniki (sprožilec) ───────────────────────── */

function posljiOpomnike() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const zdaj = Date.now();
    const kandidati = beriWebinarje().filter(w => {
      const t = w.zacetek.getTime();
      return w.status !== 'preklican' && w.opomnik > 0 && zdaj >= t - w.opomnik * 3600e3 && zdaj < t;
    });
    if (!kandidati.length) return;
    const prijave = berPrijave();
    const list = listi().prijave;
    for (const w of kandidati) {
      const meja = w.zacetek.getTime() - w.opomnik * 3600e3;
      const prejemniki = prijave.filter(p => p.wid === w.id && !p.opomnik && p.cas.getTime() < meja);
      for (const p of prejemniki) {
        if (MailApp.getRemainingDailyQuota() < 1) return;
        try {
          posljiOpomnik(w, p);
          list.getRange(p.vrstica, P.OPOMNIK + 1).setValue(new Date());
        } catch (err) {
          console.error('Opomnik za ' + p.email + ' ni poslan: ' + err);
        }
      }
    }
  } finally {
    lock.releaseLock();
  }
}

/* ───────────────────────── Branje Sheeta ───────────────────────── */

function listi() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const webinarji = ss.getSheetByName(LIST_WEBINARJI);
  const prijave = ss.getSheetByName(LIST_PRIJAVE);
  if (!webinarji || !prijave) throw new Napaka('Zaledje ni nameščeno: v Sheetu izberi Webinarji → 1. Namesti.', 503);
  return { webinarji: webinarji, prijave: prijave };
}

function beriWebinarje() {
  const vrednosti = listi().webinarji.getDataRange().getValues();
  const izid = [];
  for (let i = 1; i < vrednosti.length; i++) {
    const r = vrednosti[i];
    if (!r[W.ID]) continue;
    izid.push({
      id: String(r[W.ID]).trim(),
      naslov: tekst(r[W.NASLOV]),
      opis: tekst(r[W.OPIS]),
      zacetek: kotDatum(r[W.ZACETEK]),
      trajanje: Number(r[W.TRAJANJE]) || 60,
      kapaciteta: Number(r[W.KAPACITETA]) || 100,
      opomnik: Number(r[W.OPOMNIK]) || 0,
      meet: tekst(r[W.MEET]),
      status: tekst(r[W.STATUS]) || 'aktiven',
      eventId: tekst(r[W.EVENT]),
      razlicica: Number(r[W.RAZLICICA]) || 0,
      vrstica: i + 1,
    });
  }
  return izid;
}

function berPrijave() {
  const vrednosti = listi().prijave.getDataRange().getValues();
  const izid = [];
  for (let i = 1; i < vrednosti.length; i++) {
    const r = vrednosti[i];
    if (!r[P.WID]) continue;
    const potrditev = r[P.POTRDITEV];
    izid.push({
      cas: kotDatum(r[P.CAS]),
      wid: String(r[P.WID]).trim(),
      ime: tekst(r[P.IME]),
      priimek: tekst(r[P.PRIIMEK]),
      email: tekst(r[P.EMAIL]).toLowerCase(),
      potrditev: potrditev instanceof Date,
      opomnik: r[P.OPOMNIK] instanceof Date || (!!r[P.OPOMNIK] && !isNaN(new Date(r[P.OPOMNIK]).getTime())),
      vrstica: i + 1,
    });
  }
  return izid;
}

function najdiWebinar(id) {
  id = String(id || '').trim();
  if (!id) return null;
  return beriWebinarje().find(w => w.id === id) || null;
}

function steviloPrijav(id) {
  return berPrijave().filter(p => p.wid === id).length;
}

function izracunajStanje(w, prijav) {
  const zdaj = Date.now();
  const konec = w.zacetek.getTime() + w.trajanje * 60000;
  if (w.status === 'preklican') return 'preklican';
  if (zdaj > konec) return 'koncan';
  if (prijav >= w.kapaciteta) return 'polno';
  if (zdaj >= w.zacetek.getTime()) return 'v_teku';
  return 'odprt';
}

function javniPogled(w, prijav) {
  return {
    id: w.id, naslov: w.naslov, opis: w.opis,
    zacetek: w.zacetek.toISOString(),
    konec: new Date(w.zacetek.getTime() + w.trajanje * 60000).toISOString(),
    trajanje: w.trajanje,
    razlicica: w.razlicica || 0,
    stanje: izracunajStanje(w, prijav),
    prostaMesta: Math.max(0, w.kapaciteta - prijav),
    organizator: organizator(),
  };
}

function adminPogled(w, prijav) {
  return Object.assign(javniPogled(w, prijav), {
    kapaciteta: w.kapaciteta, opomnik: w.opomnik, meet: w.meet, prijav: prijav, razlicica: w.razlicica,
  });
}

/* ───────────────────────── Pomožne ───────────────────────── */

function organizator() {
  return PropertiesService.getScriptProperties().getProperty('ORGANIZATOR') || '';
}

function shraniStran(url) {
  const s = String(url).trim();
  if (/^https?:\/\/[^\s]+$/.test(s) && s.length < 300) PropertiesService.getScriptProperties().setProperty('STRAN', s);
}

function prijavnaPovezava(stran, id) {
  return stran.replace(/[?#].*$/, '').replace(/[^/]*$/, '') + '?w=' + id;
}

function novId() {
  const abeceda = 'bcdfghjkmnpqrstvwxz';
  let id = '';
  for (let i = 0; i < 8; i++) id += abeceda[Math.floor(Math.random() * abeceda.length)];
  return id;
}

function cist(v, maks) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maks);
}

// Apostrof spredaj: Sheets vrednost shrani kot besedilo (brez pretvorbe v datum,
// število ali formulo). Ob branju ga odstranimo, če ga Sheets vrne.
function besedilo(s) {
  return "'" + String(s == null ? '' : s);
}

function tekst(v) {
  if (v == null) return '';
  return String(v).replace(/^'/, '');
}

function kotDatum(v) {
  return v instanceof Date ? v : new Date(v);
}

function delci(d) {
  const s = Utilities.formatDate(d, TZ, 'yyyy|M|d|HH|mm').split('|');
  const leto = Number(s[0]), mesec = Number(s[1]), dan = Number(s[2]);
  return { leto: leto, mesec: mesec, dan: dan, ura: s[3], minuta: s[4], tedenski: new Date(Date.UTC(leto, mesec - 1, dan)).getUTCDay() };
}

function datumBesedilo(d) {
  const x = delci(d);
  return DNEVI[x.tedenski] + ', ' + x.dan + '. ' + MESECI[x.mesec - 1] + ' ' + x.leto;
}

function uraBesedilo(d) {
  const x = delci(d);
  return x.ura + '.' + x.minuta;
}

function velikaZacetnica(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function sklon(n, oblike) {
  const z = n % 100;
  if (z === 1) return oblike[0];
  if (z === 2) return oblike[1];
  if (z === 3 || z === 4) return oblike[2];
  return oblike[3];
}

function trajanjeBesedilo(ms) {
  const vseMinute = Math.max(1, Math.round(ms / 60000));
  const d = Math.floor(vseMinute / 1440);
  const h = Math.floor((vseMinute % 1440) / 60);
  const m = vseMinute % 60;
  const deli = [];
  if (d) deli.push(d + ' ' + sklon(d, ['dan', 'dneva', 'dni', 'dni']));
  if (h) deli.push(h + ' ' + sklon(h, ['uro', 'uri', 'ure', 'ur']));
  if (!d && m) deli.push(m + ' ' + sklon(m, ['minuto', 'minuti', 'minute', 'minut']));
  return deli.slice(0, 2).join(' in ');
}
