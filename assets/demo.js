// Predogled brez zaledja: posnema Apps Script v localStorage, da se strani da
// preizkusiti, preden je skripta nameščena. Prijava v admin: demo / demo.

const KLJUC = 'webinarji_demo_v1';
const MEET = 'https://meet.google.com/demo';

function beri() {
  try {
    const s = JSON.parse(localStorage.getItem(KLJUC));
    if (s && Array.isArray(s.webinarji)) return s;
  } catch { /* nič */ }
  const zacetek = new Date(Date.now() + 5 * 864e5);
  zacetek.setUTCMinutes(0, 0, 0);
  zacetek.setUTCHours(17);
  const s = {
    organizator: 'Moji webinarji',
    webinarji: [{
      id: 'primerdemo', naslov: 'Kako vodje dajejo povratno informacijo, ki jo ljudje slišijo',
      opis: 'Praktičen webinar za vodje timov. Pogledali bomo tri najpogostejše napake pri povratni informaciji in kako jih popraviti v enem pogovoru.\n\nNa koncu je čas za vprašanja.',
      zacetek: zacetek.toISOString(), trajanje: 60, kapaciteta: 100, opomnik: 24, status: 'aktiven', razlicica: 0,
    }],
    prijave: [
      { wid: 'primerdemo', cas: new Date(Date.now() - 864e5).toISOString(), ime: 'Ana', priimek: 'Novak', email: 'ana.novak@primer.si' },
      { wid: 'primerdemo', cas: new Date(Date.now() - 36e5).toISOString(), ime: 'Marko', priimek: 'Kranjc', email: 'marko@primer.si' },
    ],
  };
  shrani(s);
  return s;
}

const shrani = s => localStorage.setItem(KLJUC, JSON.stringify(s));
const napaka = (napaka, koda = 400) => ({ ok: false, napaka, koda });
const cist = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function stanje(w, prijav) {
  const zdaj = Date.now(), t = new Date(w.zacetek).getTime();
  if (w.status === 'preklican') return 'preklican';
  if (zdaj > t + w.trajanje * 6e4) return 'koncan';
  if (prijav >= w.kapaciteta) return 'polno';
  if (zdaj >= t) return 'v_teku';
  return 'odprt';
}

function javno(s, w) {
  const prijav = s.prijave.filter(p => p.wid === w.id).length;
  return {
    id: w.id, naslov: w.naslov, opis: w.opis, zacetek: w.zacetek,
    konec: new Date(new Date(w.zacetek).getTime() + w.trajanje * 6e4).toISOString(),
    trajanje: w.trajanje, razlicica: w.razlicica, stanje: stanje(w, prijav),
    prostaMesta: Math.max(0, w.kapaciteta - prijav), organizator: s.organizator,
  };
}

function admin(s, w) {
  const prijav = s.prijave.filter(p => p.wid === w.id).length;
  return { ...javno(s, w), kapaciteta: w.kapaciteta, opomnik: w.opomnik, meet: MEET, prijav };
}

function podatki(z, nov) {
  const d = {
    naslov: cist(z.naslov, 150), opis: String(z.opis || '').trim().slice(0, 4000), zacetek: new Date(z.zacetek),
    trajanje: Math.round(+z.trajanje), kapaciteta: Math.round(+z.kapaciteta), opomnik: +z.opomnik,
  };
  if (!d.naslov) return 'Vpiši naslov webinarja.';
  if (isNaN(d.zacetek)) return 'Začetek ni veljaven datum.';
  if (nov && d.zacetek < Date.now()) return 'Začetek mora biti v prihodnosti.';
  if (!(d.trajanje >= 10 && d.trajanje <= 600)) return 'Trajanje mora biti med 10 in 600 minut.';
  if (!(d.kapaciteta >= 1 && d.kapaciteta <= 1000)) return 'Kapaciteta mora biti med 1 in 1000.';
  d.zacetek = d.zacetek.toISOString();
  return d;
}

export async function demoZaledje(akcija, z) {
  await new Promise(r => setTimeout(r, 350));
  const s = beri();
  const najdi = id => s.webinarji.find(w => w.id === id);

  if (akcija === 'webinar') {
    const w = najdi(z.id);
    return w ? { ok: true, webinar: javno(s, w) } : napaka('Webinarja ne najdemo. Preverite, ali je povezava pravilna.', 404);
  }
  if (akcija === 'prijava') {
    const w = najdi(z.id);
    if (!w) return napaka('Webinarja ne najdemo.', 404);
    const ime = cist(z.ime, 60), priimek = cist(z.priimek, 80), email = cist(z.email, 120).toLowerCase();
    if (!ime || !priimek) return napaka('Vpišite ime in priimek.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return napaka('E-naslov ni veljaven.');
    const vse = s.prijave.filter(p => p.wid === w.id);
    const st = stanje(w, vse.length);
    if (st === 'preklican') return napaka('Ta webinar je odpovedan.');
    if (st === 'koncan') return napaka('Ta webinar je že končan.');
    if (vse.some(p => p.email === email)) return { ok: true, webinar: javno(s, w), meet: MEET, email, zePrijavljen: true, potrditev: true };
    if (st === 'polno') return napaka('Vsa mesta so že zasedena.');
    s.prijave.push({ wid: w.id, cas: new Date().toISOString(), ime, priimek, email });
    shrani(s);
    return { ok: true, webinar: javno(s, w), meet: MEET, email, potrditev: true };
  }
  if (akcija === 'prijavaAdmin') {
    if (z.ime === 'demo' && z.geslo === 'demo') return { ok: true, zeton: 'demo', potece: Date.now() + 12 * 36e5 };
    return napaka('Napačno uporabniško ime ali geslo. V predogledu je prijava demo / demo.', 401);
  }

  if (z.zeton !== 'demo') return napaka('Seja je potekla. Prijavite se znova.', 401);

  switch (akcija) {
    case 'seznam':
      return { ok: true, webinarji: s.webinarji.map(w => admin(s, w)), organizator: s.organizator, kvota: 100 };
    case 'ustvari': {
      const d = podatki(z, true);
      if (typeof d === 'string') return napaka(d);
      const id = Array.from({ length: 8 }, () => 'bcdfghjkmnpqrstvwxz'[Math.floor(Math.random() * 19)]).join('');
      const w = { id, ...d, status: 'aktiven', razlicica: 0 };
      s.webinarji.push(w);
      shrani(s);
      return { ok: true, webinar: admin(s, w) };
    }
    case 'uredi': {
      const w = najdi(z.id);
      if (!w) return napaka('Webinarja ne najdemo.', 404);
      const d = podatki(z, false);
      if (typeof d === 'string') return napaka(d);
      const casSpremenjen = d.zacetek !== w.zacetek || d.trajanje !== w.trajanje;
      Object.assign(w, d, { razlicica: w.razlicica + 1 });
      shrani(s);
      const n = s.prijave.filter(p => p.wid === w.id).length;
      return { ok: true, webinar: admin(s, w), obvesceni: z.obvesti && casSpremenjen ? n : 0, neobvesceni: 0 };
    }
    case 'preklici': {
      const w = najdi(z.id);
      if (!w) return napaka('Webinarja ne najdemo.', 404);
      w.status = 'preklican';
      shrani(s);
      return { ok: true, webinar: admin(s, w), obvesceni: z.obvesti ? s.prijave.filter(p => p.wid === w.id).length : 0, neobvesceni: 0 };
    }
    case 'prijave': {
      const w = najdi(z.id);
      if (!w) return napaka('Webinarja ne najdemo.', 404);
      const prijave = s.prijave.filter(p => p.wid === w.id)
        .map(p => ({ cas: p.cas, ime: p.ime, priimek: p.priimek, email: p.email, potrditev: 'poslana', opomnik: '' }));
      return { ok: true, webinar: admin(s, w), prijave };
    }
    case 'odstraniPrijavo': {
      const i = s.prijave.findIndex(p => p.wid === z.id && p.email === String(z.email).toLowerCase());
      if (i < 0) return napaka('Prijave ne najdemo.', 404);
      s.prijave.splice(i, 1);
      shrani(s);
      return { ok: true };
    }
    case 'nastavitve':
      s.organizator = cist(z.organizator, 80);
      shrani(s);
      return { ok: true, organizator: s.organizator };
    default:
      return napaka('Neznana akcija.');
  }
}
