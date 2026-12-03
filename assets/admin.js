import {
  api, ApiNapaka, DEMO, ubezi, datumBesedilo, uraBesedilo, mesecKratko, danVMesecu, velikaZacetnica, delci,
  izLjubljane, vLjubljano, trajanjeBesedilo, sklon, kopiraj, obvesti, pokaziDemoPas, IKONE,
} from './skupno.js';

const SEJA = 'webinarji_seja';
const app = document.getElementById('aplikacija');
const dlgWebinar = document.getElementById('dlg-webinar');
const dlgPrijave = document.getElementById('dlg-prijave');
const dlgOdpoved = document.getElementById('dlg-odpoved');
const dlgNastavitve = document.getElementById('dlg-nastavitve');

const stanje = {
  zeton: null,
  webinarji: [],
  organizator: '',
  kvota: null,
  zavihek: 'prihajajoci',
  urejan: null,      // webinar v dialogu za urejanje (null = nov)
  odpovedan: null,
  prijaveZa: null,
  prijave: [],
};

zacni();

/* ───────────── Seja ───────────── */

function zacni() {
  pokaziDemoPas(' Prijava v admin: <code>demo</code> / <code>demo</code>.');
  document.querySelectorAll('.zapri').forEach(g => { g.innerHTML = IKONE.zapri; });
  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', e => {
      if (e.target.closest('[data-zapri]')) d.close();
    });
  });
  try {
    const s = JSON.parse(sessionStorage.getItem(SEJA));
    if (s && s.potece > Date.now()) stanje.zeton = s.zeton;
  } catch { /* nič */ }
  if (stanje.zeton) nalozi(); else izrisiPrijavo();
}

function odjava(sporocilo = '') {
  sessionStorage.removeItem(SEJA);
  stanje.zeton = null;
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  izrisiPrijavo(sporocilo);
}

async function klic(akcija, podatki = {}) {
  try {
    return await api(akcija, { ...podatki, zeton: stanje.zeton });
  } catch (e) {
    if (e instanceof ApiNapaka && e.koda === 401) {
      odjava(e.message);
      throw new ApiNapaka('Seja je potekla.', 401);
    }
    throw e;
  }
}

function izrisiPrijavo(sporocilo = '') {
  document.title = 'Webinarji · admin';
  app.innerHTML = `
    <main>
      <div class="okvir">
        <form class="karta prijava-admin" id="obrazec-prijava" novalidate>
          <h1>Admin</h1>
          <p>Prijavi se za urejanje webinarjev.</p>
          <div class="sporocilo sporocilo--napaka" id="prijava-napaka" role="alert" ${sporocilo ? '' : 'hidden'}>${ubezi(sporocilo)}</div>
          <label class="polje"><span>Uporabniško ime</span><input class="vnos" name="ime" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
          <label class="polje"><span>Geslo</span><input class="vnos" name="geslo" type="password" autocomplete="current-password" required></label>
          <button class="gumb gumb--poln gumb--velik gumb--sirok" type="submit">Prijava</button>
        </form>
      </div>
    </main>`;
  const f = document.getElementById('obrazec-prijava');
  f.elements.ime.focus();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const napaka = document.getElementById('prijava-napaka');
    const gumb = f.querySelector('button');
    const { ime, geslo } = Object.fromEntries(new FormData(f));
    if (!ime.trim() || !geslo) {
      napaka.textContent = 'Vpiši uporabniško ime in geslo.';
      napaka.hidden = false;
      return;
    }
    gumb.disabled = true;
    gumb.innerHTML = '<span class="vrti"></span> Preverjam…';
    try {
      const odg = await api('prijavaAdmin', { ime, geslo });
      stanje.zeton = odg.zeton;
      sessionStorage.setItem(SEJA, JSON.stringify({ zeton: odg.zeton, potece: odg.potece }));
      nalozi();
    } catch (err) {
      napaka.textContent = err.message;
      napaka.hidden = false;
      gumb.disabled = false;
      gumb.textContent = 'Prijava';
      f.elements.geslo.select();
    }
  });
}

/* ───────────── Nadzorna plošča ───────────── */

async function nalozi() {
  if (!app.querySelector('.admin-glava')) {
    app.innerHTML = `${glava()}<main><div class="okvir"><div class="okostje"><div class="o-kratko"></div><div class="o-naslov"></div><div></div><div></div></div></div></main>`;
  }
  try {
    const odg = await klic('seznam');
    stanje.webinarji = odg.webinarji;
    stanje.organizator = odg.organizator;
    stanje.kvota = odg.kvota;
    izrisiNadzor();
  } catch (e) {
    if (e.koda === 401) return;
    app.querySelector('main').innerHTML = `<div class="okvir"><div class="prazno"><h1>Podatkov ni mogoče naložiti</h1><p>${ubezi(e.message)}</p><p style="margin-top:18px"><button class="gumb" data-dejanje="osvezi">Poskusi znova</button></p></div></div>`;
  }
}

function glava() {
  return `
    <header class="admin-glava">
      <div class="okvir">
        <span class="znamka"><span class="znamka__pika"></span>${ubezi(stanje.organizator || 'Webinarji')} <span class="znacka-admin">admin</span></span>
        <div class="admin-glava__desno">
          <button class="gumb gumb--tih gumb--majhen" data-dejanje="nastavitve">Nastavitve</button>
          <button class="gumb gumb--tih gumb--majhen" data-dejanje="odjava">Odjava</button>
        </div>
      </div>
    </header>`;
}

function razvrsti() {
  const zdaj = Date.now();
  const skupine = { prihajajoci: [], pretekli: [], odpovedani: [] };
  for (const w of stanje.webinarji) {
    if (w.stanje === 'preklican') skupine.odpovedani.push(w);
    else if (new Date(w.konec).getTime() < zdaj) skupine.pretekli.push(w);
    else skupine.prihajajoci.push(w);
  }
  const cas = w => new Date(w.zacetek).getTime();
  skupine.prihajajoci.sort((a, b) => cas(a) - cas(b));
  skupine.pretekli.sort((a, b) => cas(b) - cas(a));
  skupine.odpovedani.sort((a, b) => cas(b) - cas(a));
  return skupine;
}

function izrisiNadzor() {
  document.title = 'Webinarji · admin';
  const skupine = razvrsti();
  const kvota = stanje.kvota;
  const kvotaBesedilo = kvota == null ? '' :
    `Danes lahko pošlješ še ${kvota} ${sklon(kvota, ['mail', 'maila', 'maile', 'mailov'])} (Gmail dovoli 100 na dan).`;
  const zavihki = [['prihajajoci', 'Prihajajoči'], ['pretekli', 'Pretekli'], ['odpovedani', 'Odpovedani']];

  app.innerHTML = `
    ${glava()}
    <main>
      <div class="okvir">
        <div class="nadzor-glava">
          <div>
            <h1>Webinarji</h1>
            <p class="kvota ${kvota != null && kvota < 20 ? 'kvota--nizka' : ''}">${kvotaBesedilo}</p>
          </div>
          <button class="gumb gumb--poln" data-dejanje="nov">${IKONE.plus} Nov webinar</button>
        </div>
        <div class="zavihki" role="tablist">
          ${zavihki.map(([k, ime]) => `
            <button class="zavihek" role="tab" aria-selected="${stanje.zavihek === k}" data-dejanje="zavihek" data-zavihek="${k}">
              ${ime}<span class="zavihek__st">${skupine[k].length}</span>
            </button>`).join('')}
        </div>
        <div class="seznam">${seznamHtml(skupine[stanje.zavihek])}</div>
      </div>
    </main>`;
}

function seznamHtml(webinarji) {
  if (!webinarji.length) {
    if (stanje.zavihek !== 'prihajajoci') return `<div class="prazen-seznam"><p>Tu še ni ničesar.</p></div>`;
    return `
      <div class="prazen-seznam">
        <h2>Ni prihajajočih webinarjev</h2>
        <p>Ustvari webinar. Meet povezava in prijavna stran se pripravita sami.</p>
        <button class="gumb gumb--poln" data-dejanje="nov">${IKONE.plus} Nov webinar</button>
      </div>`;
  }
  return webinarji.map(vrstica).join('');
}

function vrstica(w) {
  const zdaj = Date.now();
  const zacetek = new Date(w.zacetek).getTime();
  const odpovedan = w.stanje === 'preklican';
  const pretekel = !odpovedan && new Date(w.konec).getTime() < zdaj;
  const aktiven = !odpovedan && !pretekel;
  const delez = Math.min(100, Math.round(w.prijav / w.kapaciteta * 100));

  let oznaka = '';
  if (odpovedan) oznaka = '<span class="oznaka oznaka--odpovedan">Odpovedan</span>';
  else if (w.stanje === 'v_teku') oznaka = '<span class="oznaka oznaka--zivo">Poteka zdaj</span>';
  else if (w.stanje === 'polno') oznaka = '<span class="oznaka oznaka--polno">Polno</span>';
  else if (aktiven) oznaka = `<span class="oznaka">čez ${trajanjeBesedilo(zacetek - zdaj)}</span>`;

  const opomnik = { 0: 'brez opomnika', 1: 'opomnik 1 uro prej', 3: 'opomnik 3 ure prej', 24: 'opomnik dan prej' }[w.opomnik] || '';

  return `
    <article class="webinar-vrsta">
      <div class="ploscica ${aktiven ? '' : 'ploscica--siva'}" aria-hidden="true">
        <span class="ploscica__mesec">${mesecKratko(w.zacetek)}</span>
        <span class="ploscica__dan">${danVMesecu(w.zacetek)}</span>
      </div>
      <div>
        <h3>${ubezi(w.naslov)}</h3>
        <p class="webinar-vrsta__meta">${velikaZacetnica(datumBesedilo(w.zacetek))} · ${uraBesedilo(w.zacetek)}–${uraBesedilo(w.konec)}</p>
        <div class="webinar-vrsta__prijave">
          <span class="napredek" aria-hidden="true"><span style="width:${delez}%"></span></span>
          <span><strong style="color:var(--crnilo)">${w.prijav}</strong> / ${w.kapaciteta} ${sklon(w.kapaciteta, ['prijava', 'prijavi', 'prijave', 'prijav'])}</span>
          ${aktiven ? `<span>· ${opomnik}</span>` : ''}
          ${oznaka}
        </div>
      </div>
      <div class="webinar-vrsta__dejanja">
        ${aktiven ? `<button class="gumb gumb--obroba gumb--majhen" data-dejanje="kopiraj" data-id="${w.id}">${IKONE.kopiraj} Kopiraj povezavo</button>` : ''}
        <button class="gumb gumb--majhen" data-dejanje="prijave" data-id="${w.id}">Prijavljeni</button>
        ${aktiven ? `<button class="gumb gumb--majhen" data-dejanje="uredi" data-id="${w.id}">Uredi</button>` : ''}
        ${aktiven ? `
          <details class="meni">
            <summary class="gumb gumb--tih gumb--majhen" aria-label="Več možnosti">${IKONE.vec}</summary>
            <div class="meni__seznam">
              <a href="${ubezi(prijavnaPovezava(w.id))}" target="_blank" rel="noopener">Odpri prijavno stran</a>
              <a href="${ubezi(w.meet)}" target="_blank" rel="noopener">Odpri Google Meet</a>
              <button class="nevarno" data-dejanje="odpovej" data-id="${w.id}">Odpovej webinar</button>
            </div>
          </details>` : ''}
      </div>
    </article>`;
}

function prijavnaPovezava(id) {
  return new URL(`./?w=${encodeURIComponent(id)}`, location.href).href;
}

const najdi = id => stanje.webinarji.find(w => w.id === id);

function posodobiWebinar(w) {
  const i = stanje.webinarji.findIndex(x => x.id === w.id);
  if (i >= 0) stanje.webinarji[i] = w; else stanje.webinarji.push(w);
}

/* ───────────── Dejanja ───────────── */

app.addEventListener('click', async e => {
  const el = e.target.closest('[data-dejanje]');
  if (!el) return;
  const w = el.dataset.id ? najdi(el.dataset.id) : null;
  el.closest('details')?.removeAttribute('open');

  switch (el.dataset.dejanje) {
    case 'zavihek': stanje.zavihek = el.dataset.zavihek; izrisiNadzor(); break;
    case 'nov': odpriObrazec(null); break;
    case 'uredi': odpriObrazec(w); break;
    case 'prijave': odpriPrijave(w); break;
    case 'odpovej': odpriOdpoved(w); break;
    case 'nastavitve': odpriNastavitve(); break;
    case 'odjava': odjava(); break;
    case 'osvezi': nalozi(); break;
    case 'kopiraj':
      obvesti(await kopiraj(prijavnaPovezava(w.id)) ? 'Prijavna povezava je kopirana.' : 'Kopiranje ni uspelo.', false);
      break;
  }
});

document.addEventListener('click', e => {
  document.querySelectorAll('details.meni[open]').forEach(d => { if (!d.contains(e.target)) d.removeAttribute('open'); });
});

/* ── Nov / uredi ── */

const fWebinar = document.getElementById('obrazec-webinar');

function odpriObrazec(w) {
  stanje.urejan = w;
  fWebinar.hidden = false;
  dlgWebinar.querySelector('[data-ustvarjen]').hidden = true;
  fWebinar.querySelector('[data-napaka]').hidden = true;
  dlgWebinar.querySelector('#dlg-webinar-naslov').textContent = w ? 'Uredi webinar' : 'Nov webinar';
  fWebinar.querySelector('[data-oddaj]').textContent = w ? 'Shrani spremembe' : 'Ustvari webinar';
  fWebinar.querySelector('[data-oddaj]').disabled = false;
  fWebinar.querySelectorAll('.vnos').forEach(v => v.removeAttribute('aria-invalid'));

  const el = fWebinar.elements;
  if (w) {
    const { datum, ura } = vLjubljano(w.zacetek);
    el.naslov.value = w.naslov;
    el.opis.value = w.opis;
    el.datum.value = datum;
    el.ura.value = ura;
    nastaviIzbiro(el.trajanje, w.trajanje, `${w.trajanje} min`);
    el.kapaciteta.value = w.kapaciteta;
    el.opomnik.value = String(w.opomnik);
  } else {
    fWebinar.reset();
    const jutri = vLjubljano(Date.now() + 7 * 864e5);
    el.datum.value = jutri.datum;
    el.ura.value = '18:00';
  }
  el.datum.min = vLjubljano(Date.now()).datum;

  const obvestiOvoj = fWebinar.querySelector('[data-obvesti]');
  obvestiOvoj.hidden = !(w && w.prijav > 0);
  if (w && w.prijav > 0) {
    el.obvesti.checked = true;
    fWebinar.querySelector('[data-obvesti-besedilo]').textContent =
      `Če spremeniš datum, uro ali trajanje, ${w.prijav} ${sklon(w.prijav, ['prijavljenemu', 'prijavljenima', 'prijavljenim', 'prijavljenim'])} pošlji mail z novim terminom.`;
  }
  posodobiOpozorila();
  dlgWebinar.showModal();
  el.naslov.focus();
}

function nastaviIzbiro(select, vrednost, oznaka) {
  if (![...select.options].some(o => o.value === String(vrednost))) select.add(new Option(oznaka, vrednost));
  select.value = String(vrednost);
}

function posodobiOpozorila() {
  const el = fWebinar.elements;
  const opozorila = [];
  if (+el.trajanje.value > 60) opozorila.push('Brezplačni Google Meet skupinske klice (3 ali več ljudi) prekine po 60 minutah. Za daljši webinar potrebuješ plačljiv paket.');
  if (+el.kapaciteta.value > 150) opozorila.push('Brezplačni Google Meet sprejme največ 100 ljudi v klicu, skupaj s tabo. Pride sicer le del prijavljenih, a pri toliko prijavah lahko zmanjka prostora.');
  const skatla = fWebinar.querySelector('[data-opozorilo]');
  skatla.innerHTML = opozorila.map(ubezi).join('<br>');
  skatla.hidden = !opozorila.length;
}
fWebinar.addEventListener('input', posodobiOpozorila);
fWebinar.addEventListener('change', posodobiOpozorila);

fWebinar.addEventListener('submit', async e => {
  e.preventDefault();
  const el = fWebinar.elements;
  const napaka = fWebinar.querySelector('[data-napaka]');
  const gumb = fWebinar.querySelector('[data-oddaj]');
  const w = stanje.urejan;

  fWebinar.querySelectorAll('.vnos').forEach(v => v.removeAttribute('aria-invalid'));
  const manjka = ['naslov', 'datum', 'ura', 'kapaciteta'].filter(n => !el[n].value.trim());
  if (manjka.length) {
    manjka.forEach(n => el[n].setAttribute('aria-invalid', 'true'));
    napaka.textContent = 'Izpolni naslov, datum, uro in največje število prijav.';
    napaka.hidden = false;
    el[manjka[0]].focus();
    return;
  }
  const zacetek = izLjubljane(el.datum.value, el.ura.value);
  if (!w && zacetek.getTime() < Date.now()) {
    el.datum.setAttribute('aria-invalid', 'true');
    napaka.textContent = 'Začetek mora biti v prihodnosti.';
    napaka.hidden = false;
    return;
  }

  const podatki = {
    naslov: el.naslov.value, opis: el.opis.value, zacetek: zacetek.toISOString(),
    trajanje: +el.trajanje.value, kapaciteta: +el.kapaciteta.value, opomnik: +el.opomnik.value,
    stran: new URL('./', location.href).href,
  };
  napaka.hidden = true;
  gumb.disabled = true;
  gumb.innerHTML = `<span class="vrti"></span> ${w ? 'Shranjujem…' : 'Ustvarjam dogodek in Meet…'}`;

  try {
    if (w) {
      const odg = await klic('uredi', { ...podatki, id: w.id, obvesti: el.obvesti.checked });
      posodobiWebinar(odg.webinar);
      dlgWebinar.close();
      izrisiNadzor();
      let sporocilo = 'Spremembe so shranjene.';
      if (odg.obvesceni) sporocilo += ` Obvestilo je poslano ${odg.obvesceni} ${sklon(odg.obvesceni, ['prijavljenemu', 'prijavljenima', 'prijavljenim', 'prijavljenim'])}.`;
      if (odg.neobvesceni) sporocilo += ` Ostalim (${odg.neobvesceni}) ga zaradi dnevne omejitve mailov ni bilo mogoče poslati.`;
      if (odg.opozorilo) sporocilo += ' ' + odg.opozorilo;
      obvesti(sporocilo, !!(odg.neobvesceni || odg.opozorilo));
      osveziKvoto();
    } else {
      const odg = await klic('ustvari', podatki);
      posodobiWebinar(odg.webinar);
      stanje.zavihek = 'prihajajoci';
      izrisiNadzor();
      pokaziUstvarjen(odg.webinar);
    }
  } catch (err) {
    if (err.koda === 401) return;
    napaka.textContent = err.message;
    napaka.hidden = false;
  } finally {
    gumb.disabled = false;
    gumb.textContent = w ? 'Shrani spremembe' : 'Ustvari webinar';
  }
});

function pokaziUstvarjen(w) {
  const pogled = dlgWebinar.querySelector('[data-ustvarjen]');
  const povezava = prijavnaPovezava(w.id);
  fWebinar.hidden = true;
  pogled.hidden = false;
  pogled.querySelector('[data-povezava]').value = povezava;
  pogled.querySelector('[data-odpri-stran]').href = povezava;
  const meet = pogled.querySelector('[data-meet]');
  meet.href = w.meet;
  meet.textContent = w.meet.replace(/^https?:\/\//, '');
  pogled.querySelector('[data-povezava]').select();
}

dlgWebinar.querySelector('[data-kopiraj-povezavo]').addEventListener('click', async () => {
  const v = dlgWebinar.querySelector('[data-povezava]').value;
  obvesti(await kopiraj(v) ? 'Prijavna povezava je kopirana.' : 'Kopiranje ni uspelo, označi in kopiraj ročno.', false);
});

async function osveziKvoto() {
  try {
    const odg = await klic('seznam');
    stanje.webinarji = odg.webinarji;
    stanje.kvota = odg.kvota;
    izrisiNadzor();
  } catch { /* nič */ }
}

/* ── Prijavljeni ── */

async function odpriPrijave(w) {
  stanje.prijaveZa = w;
  stanje.prijave = [];
  const telo = dlgPrijave.querySelector('[data-telo]');
  dlgPrijave.querySelector('#dlg-prijave-naslov').textContent = 'Prijavljeni';
  telo.innerHTML = '<p style="display:flex;gap:10px;align-items:center;color:var(--siva)"><span class="vrti"></span> Nalagam prijave…</p>';
  dlgPrijave.showModal();
  try {
    const odg = await klic('prijave', { id: w.id });
    stanje.prijave = odg.prijave;
    posodobiWebinar(odg.webinar);
    izrisiPrijave();
  } catch (err) {
    if (err.koda === 401) return;
    telo.innerHTML = `<div class="sporocilo sporocilo--napaka">${ubezi(err.message)}</div>`;
  }
}

function kratekCas(iso) {
  const x = delci(iso);
  return `${x.dan}. ${x.mesec}. ${x.leto}, ${x.ura}.${x.minuta}`;
}

function izrisiPrijave() {
  const w = stanje.prijaveZa;
  const p = stanje.prijave;
  const telo = dlgPrijave.querySelector('[data-telo]');
  dlgPrijave.querySelector('#dlg-prijave-naslov').textContent = `Prijavljeni (${p.length})`;
  const aktiven = w.stanje !== 'preklican' && new Date(w.konec).getTime() > Date.now();
  telo.innerHTML = `
    <p style="margin-bottom:14px;color:var(--siva)">${ubezi(w.naslov)} · ${datumBesedilo(w.zacetek, false)} ob ${uraBesedilo(w.zacetek)}</p>
    ${p.length ? `
    <div class="tabela-ovoj">
      <table>
        <thead><tr><th>Ime in priimek</th><th>E-pošta</th><th>Prijavljen</th><th>Potrditev</th>${aktiven ? '<th></th>' : ''}</tr></thead>
        <tbody>
          ${p.map(x => `
            <tr>
              <td>${ubezi(x.ime)} ${ubezi(x.priimek)}</td>
              <td><a href="mailto:${ubezi(x.email)}">${ubezi(x.email)}</a></td>
              <td class="siva">${kratekCas(x.cas)}</td>
              <td class="siva">${x.potrditev === 'poslana' ? 'poslana' : '<span style="color:var(--rja)">ni poslana</span>'}</td>
              ${aktiven ? `<td><button class="gumb gumb--tih gumb--majhen" data-odstrani="${ubezi(x.email)}">Odstrani</button></td>` : ''}
            </tr>`).join('')}
        </tbody>
      </table>
    </div>` : '<div class="prazen-seznam"><p>Prijav še ni. Pošlji prijavno povezavo ljudem.</p></div>'}`;
  dlgPrijave.querySelector('[data-kopiraj-maile]').disabled = !p.length;
  dlgPrijave.querySelector('[data-csv]').disabled = !p.length;
}

dlgPrijave.addEventListener('click', async e => {
  const odstrani = e.target.closest('[data-odstrani]');
  if (odstrani) {
    const email = odstrani.dataset.odstrani;
    if (!confirm(`Odstranim prijavo ${email}? Oseba ne dobi obvestila.`)) return;
    odstrani.disabled = true;
    try {
      await klic('odstraniPrijavo', { id: stanje.prijaveZa.id, email });
      stanje.prijave = stanje.prijave.filter(p => p.email !== email);
      const w = najdi(stanje.prijaveZa.id);
      if (w) w.prijav = stanje.prijave.length;
      izrisiPrijave();
      izrisiNadzor();
      obvesti('Prijava je odstranjena.');
    } catch (err) {
      if (err.koda !== 401) obvesti(err.message, true);
      odstrani.disabled = false;
    }
    return;
  }
  if (e.target.closest('[data-kopiraj-maile]')) {
    const ok = await kopiraj(stanje.prijave.map(p => p.email).join(', '));
    obvesti(ok ? `Kopiranih ${stanje.prijave.length} e-naslovov.` : 'Kopiranje ni uspelo.', !ok);
  }
  if (e.target.closest('[data-csv]')) izvoziCsv();
});

function izvoziCsv() {
  const w = stanje.prijaveZa;
  const celica = v => `"${String(v).replace(/"/g, '""')}"`;
  const vrstice = [['Ime', 'Priimek', 'E-pošta', 'Prijavljen', 'Potrditev']]
    .concat(stanje.prijave.map(p => [p.ime, p.priimek, p.email, kratekCas(p.cas), p.potrditev]));
  const csv = '﻿' + vrstice.map(r => r.map(celica).join(';')).join('\r\n');
  const ime = 'prijave-' + w.naslov.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '.csv';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: ime });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ── Odpoved ── */

function odpriOdpoved(w) {
  stanje.odpovedan = w;
  dlgOdpoved.querySelector('[data-napaka]').hidden = true;
  dlgOdpoved.querySelector('[data-besedilo]').textContent =
    `»${w.naslov}« (${datumBesedilo(w.zacetek, false)} ob ${uraBesedilo(w.zacetek)}) bo odpovedan, dogodek z Meet povezavo pa izbrisan iz tvojega koledarja. Tega ni mogoče razveljaviti.`;
  const ovoj = dlgOdpoved.querySelector('[data-obvesti-ovoj]');
  ovoj.hidden = !w.prijav;
  ovoj.querySelector('input').checked = true;
  ovoj.querySelector('[data-obvesti-besedilo]').textContent =
    `Pošlji obvestilo o odpovedi ${w.prijav} ${sklon(w.prijav, ['prijavljenemu', 'prijavljenima', 'prijavljenim', 'prijavljenim'])}.`;
  const gumb = dlgOdpoved.querySelector('[data-potrdi]');
  gumb.disabled = false;
  gumb.textContent = 'Odpovej webinar';
  dlgOdpoved.showModal();
}

dlgOdpoved.querySelector('[data-potrdi]').addEventListener('click', async () => {
  const w = stanje.odpovedan;
  const gumb = dlgOdpoved.querySelector('[data-potrdi]');
  const napaka = dlgOdpoved.querySelector('[data-napaka]');
  gumb.disabled = true;
  gumb.innerHTML = '<span class="vrti"></span> Odpovedujem…';
  try {
    const odg = await klic('preklici', { id: w.id, obvesti: !!w.prijav && dlgOdpoved.querySelector('[data-obvesti-ovoj] input').checked });
    posodobiWebinar(odg.webinar);
    dlgOdpoved.close();
    izrisiNadzor();
    let sporocilo = 'Webinar je odpovedan.';
    if (odg.obvesceni) sporocilo += ` Obvestilo je poslano ${odg.obvesceni} ${sklon(odg.obvesceni, ['prijavljenemu', 'prijavljenima', 'prijavljenim', 'prijavljenim'])}.`;
    if (odg.neobvesceni) sporocilo += ` Ostalim (${odg.neobvesceni}) ga zaradi dnevne omejitve mailov ni bilo mogoče poslati.`;
    obvesti(sporocilo, !!odg.neobvesceni);
    osveziKvoto();
  } catch (err) {
    if (err.koda === 401) return;
    napaka.textContent = err.message;
    napaka.hidden = false;
    gumb.disabled = false;
    gumb.textContent = 'Odpovej webinar';
  }
});

/* ── Nastavitve ── */

const fNastavitve = document.getElementById('obrazec-nastavitve');

function odpriNastavitve() {
  fNastavitve.elements.organizator.value = stanje.organizator;
  fNastavitve.querySelector('[data-napaka]').hidden = true;
  dlgNastavitve.showModal();
}

fNastavitve.addEventListener('submit', async e => {
  e.preventDefault();
  const gumb = fNastavitve.querySelector('button[type="submit"]');
  gumb.disabled = true;
  try {
    const odg = await klic('nastavitve', { organizator: fNastavitve.elements.organizator.value });
    stanje.organizator = odg.organizator;
    dlgNastavitve.close();
    izrisiNadzor();
    obvesti('Nastavitve so shranjene.');
  } catch (err) {
    if (err.koda !== 401) {
      const napaka = fNastavitve.querySelector('[data-napaka]');
      napaka.textContent = err.message;
      napaka.hidden = false;
    }
  } finally {
    gumb.disabled = false;
  }
});

if (DEMO) console.info('Webinarji: predogled brez zaledja (assets/config.js nima API_URL).');
