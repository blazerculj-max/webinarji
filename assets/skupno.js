import { API_URL } from './config.js';

export const TZ = 'Europe/Ljubljana';
export const DEMO = !API_URL;

const DNEVI = ['nedelja', 'ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota'];
const MESECI = ['januarja', 'februarja', 'marca', 'aprila', 'maja', 'junija', 'julija', 'avgusta', 'septembra', 'oktobra', 'novembra', 'decembra'];
const MESECI_KRATKO = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];

/* ── Klic zaledja ── */

export class ApiNapaka extends Error {
  constructor(sporocilo, koda) { super(sporocilo); this.koda = koda || 0; }
}

export async function api(akcija, podatki = {}) {
  if (DEMO) {
    const { demoZaledje } = await import('./demo.js');
    const odgovor = await demoZaledje(akcija, podatki);
    if (!odgovor.ok) throw new ApiNapaka(odgovor.napaka, odgovor.koda);
    return odgovor;
  }
  let r;
  try {
    // Brez dodatnih glav (text/plain) → brskalnik ne pošlje CORS predpoizvedbe, ki je Apps Script ne podpira.
    r = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ akcija, ...podatki }) });
  } catch {
    throw new ApiNapaka('Ni povezave s strežnikom. Preverite internetno povezavo in poskusite znova.');
  }
  let j;
  try { j = await r.json(); } catch { throw new ApiNapaka('Strežnik je vrnil nepričakovan odgovor. Poskusite znova čez trenutek.'); }
  if (!j.ok) throw new ApiNapaka(j.napaka || 'Neznana napaka.', j.koda);
  return j;
}

/* ── Čas in datumi (vedno po slovenskem času) ── */

const oblikovalnik = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function delci(d) {
  const p = Object.fromEntries(oblikovalnik.formatToParts(new Date(d)).map(x => [x.type, x.value]));
  const leto = +p.year, mesec = +p.month, dan = +p.day;
  return {
    leto, mesec, dan,
    ura: String(+p.hour).padStart(2, '0'),
    minuta: p.minute,
    tedenski: new Date(Date.UTC(leto, mesec - 1, dan)).getUTCDay(),
  };
}

export function datumBesedilo(d, zLetom = true) {
  const x = delci(d);
  return `${DNEVI[x.tedenski]}, ${x.dan}. ${MESECI[x.mesec - 1]}${zLetom ? ' ' + x.leto : ''}`;
}

export const uraBesedilo = d => { const x = delci(d); return `${x.ura}.${x.minuta}`; };
export const mesecKratko = d => MESECI_KRATKO[delci(d).mesec - 1];
export const danVMesecu = d => delci(d).dan;
export const velikaZacetnica = s => s.charAt(0).toUpperCase() + s.slice(1);

/** "2026-12-10" + "18:00" po slovenskem času → Date */
export function izLjubljane(datum, ura) {
  const [l, m, d] = datum.split('-').map(Number);
  const [h, min] = ura.split(':').map(Number);
  const zelen = Date.UTC(l, m - 1, d, h, min);
  let utc = zelen;
  for (let i = 0; i < 3; i++) {
    const x = delci(utc);
    utc += zelen - Date.UTC(x.leto, x.mesec - 1, x.dan, +x.ura, +x.minuta);
  }
  return new Date(utc);
}

/** Date → { datum: "2026-12-10", ura: "18:00" } po slovenskem času */
export function vLjubljano(d) {
  const x = delci(d);
  return { datum: `${x.leto}-${String(x.mesec).padStart(2, '0')}-${String(x.dan).padStart(2, '0')}`, ura: `${x.ura}:${x.minuta}` };
}

export function sklon(n, oblike) {
  const z = n % 100;
  if (z === 1) return oblike[0];
  if (z === 2) return oblike[1];
  if (z === 3 || z === 4) return oblike[2];
  return oblike[3];
}

export function trajanjeBesedilo(ms) {
  const vse = Math.max(1, Math.round(ms / 60000));
  const d = Math.floor(vse / 1440), h = Math.floor((vse % 1440) / 60), m = vse % 60;
  const deli = [];
  if (d) deli.push(`${d} ${sklon(d, ['dan', 'dneva', 'dni', 'dni'])}`);
  if (h) deli.push(`${h} ${sklon(h, ['uro', 'uri', 'ure', 'ur'])}`);
  if (!d && m) deli.push(`${m} ${sklon(m, ['minuto', 'minuti', 'minute', 'minut'])}`);
  return deli.slice(0, 2).join(' in ');
}

export function minutBesedilo(min) {
  if (min < 60 || min % 60) return `${min} min`;
  const h = min / 60;
  return `${h} ${sklon(h, ['ura', 'uri', 'ure', 'ur'])}`;
}

/* ── Koledar ── */

const icsCas = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsTekst = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

function zlozi(vrstica) {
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

export function ics(w, meet) {
  const opis = (w.opis ? w.opis + '\n\n' : '') + 'Pridruži se v Google Meet: ' + meet;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Webinarji//SL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${w.id}@webinarji`,
    `SEQUENCE:${w.razlicica || 0}`,
    `DTSTAMP:${icsCas(new Date())}`,
    `DTSTART:${icsCas(w.zacetek)}`,
    `DTEND:${icsCas(w.konec)}`,
    `SUMMARY:${icsTekst(w.naslov)}`,
    `DESCRIPTION:${icsTekst(opis)}`,
    `LOCATION:${icsTekst(meet)}`,
    `URL:${meet}`,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsTekst(w.naslov)}`, 'TRIGGER:-PT15M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].map(zlozi).join('\r\n') + '\r\n';
}

export function prenesiIcs(w, meet) {
  const blob = new Blob([ics(w, meet)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: 'webinar.ics' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function googleKoledarPovezava(w, meet) {
  const opis = (w.opis ? w.opis.slice(0, 800) + '\n\n' : '') + 'Pridruži se v Google Meet: ' + meet;
  const e = encodeURIComponent;
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    `&text=${e(w.naslov)}&dates=${icsCas(w.zacetek)}/${icsCas(w.konec)}` +
    `&details=${e(opis)}&location=${e(meet)}&ctz=${e(TZ)}`;
}

/* ── Razno ── */

export function ubezi(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function odstavki(tekst) {
  return String(tekst || '').split(/\n{2,}/).map(o => o.trim()).filter(Boolean)
    .map(o => `<p>${ubezi(o).replace(/\n/g, '<br>')}</p>`).join('');
}

export async function kopiraj(tekst) {
  try {
    await navigator.clipboard.writeText(tekst);
    return true;
  } catch {
    const t = Object.assign(document.createElement('textarea'), { value: tekst });
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* nič */ }
    t.remove();
    return ok;
  }
}

export function obvesti(tekst, napaka = false) {
  let skatla = document.getElementById('obvestila');
  if (!skatla) {
    skatla = Object.assign(document.createElement('div'), { id: 'obvestila', className: 'obvestila' });
    skatla.setAttribute('aria-live', 'polite');
    document.body.append(skatla);
  }
  const el = Object.assign(document.createElement('div'), { className: 'obvestilo' + (napaka ? ' obvestilo--napaka' : ''), textContent: tekst });
  skatla.append(el);
  setTimeout(() => el.remove(), napaka ? 6000 : 3500);
}

export function pokaziDemoPas(dodatek = '') {
  if (!DEMO) return;
  const pas = document.getElementById('demo-pas');
  if (!pas) return;
  pas.innerHTML = `<strong>Predogled:</strong> zaledje še ni povezano, podatki ostanejo samo v tem brskalniku.${dodatek}`;
  pas.hidden = false;
}

export const IKONE = {
  kljukica: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  koledar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  prenos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>',
  kopiraj: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6.5" width="12.5" height="11" rx="2.2"/><path d="M15.5 10.5l5.5-3.2v9.4l-5.5-3.2"/></svg>',
  zapri: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  vec: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18.5" cy="12" r="1.8"/></svg>',
};
