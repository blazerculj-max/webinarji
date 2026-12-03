import {
  api, DEMO, ubezi, odstavki, datumBesedilo, uraBesedilo, mesecKratko, danVMesecu, velikaZacetnica,
  minutBesedilo, sklon, googleKoledarPovezava, prenesiIcs, kopiraj, obvesti, pokaziDemoPas, IKONE,
} from './skupno.js';

const vsebina = document.getElementById('vsebina');
const id = new URLSearchParams(location.search).get('w');
let webinar = null;
let casovnik = null;

zacni();

async function zacni() {
  pokaziDemoPas(' Admin: <a href="admin.html">admin.html</a>, prijava <code>demo</code> / <code>demo</code>.');
  if (!id) return izrisiBrezPovezave();
  try {
    const { webinar: w } = await api('webinar', { id });
    webinar = w;
    izrisi();
  } catch (e) {
    izrisiNapako(e.message);
  }
}

function nastaviZnamko(ime) {
  const znamka = document.getElementById('znamka');
  document.getElementById('znamka-ime').textContent = ime;
  znamka.hidden = !ime;
  document.getElementById('noga').textContent = ime ? `© ${new Date().getFullYear()} ${ime}` : '';
}

function izrisiBrezPovezave() {
  vsebina.innerHTML = `
    <div class="prazno">
      <h1>Prijava na webinar</h1>
      <p>Za prijavo odprite povezavo, ki ste jo prejeli od organizatorja.</p>
      ${DEMO ? '<p style="margin-top:18px"><a class="gumb gumb--obroba" href="?w=primerdemo">Odpri primer webinarja</a></p>' : ''}
    </div>`;
}

function izrisiNapako(sporocilo) {
  vsebina.innerHTML = `
    <div class="prazno">
      <h1>Strani ni mogoče odpreti</h1>
      <p>${ubezi(sporocilo)}</p>
      <p style="margin-top:18px"><button class="gumb" type="button" onclick="location.reload()">Poskusi znova</button></p>
    </div>`;
}

function izrisi() {
  const w = webinar;
  document.title = `${w.naslov} · prijava`;
  nastaviZnamko(w.organizator);

  vsebina.innerHTML = `
    <div class="postavitev">
      <section class="postavitev__uvod">
        <p class="nadnaslov">${IKONE.video} Webinar · Google Meet</p>
        <h1 class="naslov">${ubezi(w.naslov)}</h1>
        <div class="termin">
          <div class="ploscica" aria-hidden="true">
            <span class="ploscica__mesec">${mesecKratko(w.zacetek)}</span>
            <span class="ploscica__dan">${danVMesecu(w.zacetek)}</span>
          </div>
          <div>
            <p class="termin__dan">${velikaZacetnica(datumBesedilo(w.zacetek))}</p>
            <p class="termin__ura">${uraBesedilo(w.zacetek)}–${uraBesedilo(w.konec)} · ${minutBesedilo(w.trajanje)} · slovenski čas</p>
          </div>
        </div>
        <div class="odstevanje" id="odstevanje"></div>
      </section>
      <aside class="karta karta--prijava" id="karta"></aside>
      ${w.opis ? `<section class="postavitev__opis"><div class="besedilo">${odstavki(w.opis)}</div></section>` : ''}
    </div>`;

  zazeniOdstevanje();
  izrisiKarto();
}

function zazeniOdstevanje() {
  const el = document.getElementById('odstevanje');
  const zacetek = new Date(webinar.zacetek).getTime();
  const konec = new Date(webinar.konec).getTime();
  const celica = (st, enota) => `<div class="odstevalnik__celica"><span class="odstevalnik__st">${st}</span><span class="odstevalnik__enota">${enota}</span></div>`;

  const posodobi = () => {
    const zdaj = Date.now();
    if (webinar.stanje === 'preklican') { el.innerHTML = ''; return; }
    if (zdaj >= konec) { el.innerHTML = ''; clearInterval(casovnik); return; }
    if (zdaj >= zacetek) { el.innerHTML = '<span class="v-zivo">Webinar poteka</span>'; return; }
    const s = Math.floor((zacetek - zdaj) / 1000);
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sek = s % 60;
    const dvomestno = n => String(n).padStart(2, '0');
    el.innerHTML = `
      <p class="odstevanje__naslov">Do začetka</p>
      <div class="odstevalnik" role="timer" aria-label="Do začetka ${d} dni, ${h} ur, ${m} minut">
        ${celica(d, sklon(d, ['dan', 'dneva', 'dni', 'dni']))}
        ${celica(dvomestno(h), sklon(h, ['ura', 'uri', 'ure', 'ur']))}
        ${celica(dvomestno(m), 'min')}
        ${celica(dvomestno(sek), 'sek')}
      </div>`;
  };
  posodobi();
  clearInterval(casovnik);
  casovnik = setInterval(posodobi, 1000);
}

function izrisiKarto() {
  const karta = document.getElementById('karta');
  const w = webinar;
  const zaprto = {
    preklican: ['Webinar je odpovedan', 'Organizator je ta termin odpovedal. Prijave niso več mogoče.'],
    koncan: ['Webinar je že končan', 'Prijave za ta termin so zaprte.'],
    polno: ['Vsa mesta so zasedena', 'Žal je ta webinar že poln.'],
  }[w.stanje];
  if (zaprto) {
    karta.classList.add('stanje-karta');
    karta.innerHTML = `<h2>${zaprto[0]}</h2><p>${zaprto[1]}</p>`;
    return;
  }

  karta.innerHTML = `
    <h2 class="karta__naslov">Prijava</h2>
    <p class="karta__uvod">${w.stanje === 'v_teku' ? 'Webinar že poteka. Po prijavi lahko takoj vstopite.' : 'Povezavo za vstop in vnos za koledar prejmete na e-pošto.'}</p>
    ${w.prostaMesta <= 10 ? `<p class="mesta">Še ${w.prostaMesta} ${sklon(w.prostaMesta, ['prosto mesto', 'prosti mesti', 'prosta mesta', 'prostih mest'])}</p>` : ''}
    <form id="obrazec" novalidate>
      <div id="napaka" class="sporocilo sporocilo--napaka" role="alert" hidden></div>
      <div class="vrsta">
        <label class="polje"><span>Ime</span><input class="vnos" name="ime" autocomplete="given-name" maxlength="60" required></label>
        <label class="polje"><span>Priimek</span><input class="vnos" name="priimek" autocomplete="family-name" maxlength="80" required></label>
      </div>
      <label class="polje"><span>E-pošta</span><input class="vnos" name="email" type="email" inputmode="email" autocomplete="email" maxlength="120" required placeholder="ime@primer.si"></label>
      <div class="past" aria-hidden="true"><label>Spletna stran <input name="spletna_stran" tabindex="-1" autocomplete="off"></label></div>
      <button class="gumb gumb--poln gumb--velik gumb--sirok" type="submit">Prijavi me</button>
      <p class="opomba">Ime in e-naslov uporabimo samo za pošiljanje povezave in obvestil o tem webinarju.</p>
    </form>`;

  document.getElementById('obrazec').addEventListener('submit', oddaj);
}

async function oddaj(e) {
  e.preventDefault();
  const f = e.currentTarget;
  const napaka = document.getElementById('napaka');
  const gumb = f.querySelector('button[type="submit"]');
  const podatki = Object.fromEntries(new FormData(f));

  f.querySelectorAll('.vnos').forEach(v => v.removeAttribute('aria-invalid'));
  const manjka = [];
  if (!podatki.ime.trim()) manjka.push('ime');
  if (!podatki.priimek.trim()) manjka.push('priimek');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(podatki.email.trim())) manjka.push('email');
  if (manjka.length) {
    manjka.forEach(n => f.elements[n].setAttribute('aria-invalid', 'true'));
    napaka.textContent = manjka.includes('email') && manjka.length === 1 ? 'Preverite e-naslov.' : 'Izpolnite ime, priimek in veljaven e-naslov.';
    napaka.hidden = false;
    f.elements[manjka[0]].focus();
    return;
  }

  napaka.hidden = true;
  gumb.disabled = true;
  gumb.innerHTML = '<span class="vrti"></span> Pošiljam prijavo…';
  try {
    const odg = await api('prijava', { id, ...podatki });
    if (odg.webinar) webinar = odg.webinar;
    izrisiUspeh(odg);
  } catch (err) {
    napaka.textContent = err.message;
    napaka.hidden = false;
    gumb.disabled = false;
    gumb.textContent = 'Prijavi me';
  }
}

function izrisiUspeh(odg) {
  const karta = document.getElementById('karta');
  const w = webinar;
  const meet = odg.meet;
  const besedilo = odg.zePrijavljen
    ? `Naslov <strong>${ubezi(odg.email)}</strong> je že prijavljen na ta webinar. Povezavo smo poslali ob prvi prijavi, najdete pa jo tudi spodaj.`
    : odg.potrditev
      ? `Na <strong>${ubezi(odg.email)}</strong> smo poslali potrditev s povezavo in vnosom za koledar. Če je v nekaj minutah ne vidite, preverite mapo z vsiljeno pošto.`
      : `Prijava je shranjena, potrditvenega maila pa trenutno ni bilo mogoče poslati. Shranite si povezavo spodaj in dodajte termin v koledar.`;

  karta.innerHTML = `
    <div class="uspeh">
      <div class="uspeh__ikona">${IKONE.kljukica}</div>
      <h2 class="karta__naslov">${odg.zePrijavljen ? 'Že ste prijavljeni' : 'Prijava je potrjena'}</h2>
      <p>${besedilo}</p>
      ${meet ? `
      <div class="meet-polje">
        <div class="meet-polje__besedilo">
          <span class="meet-polje__oznaka">Povezava za vstop (Google Meet)</span>
          <a href="${ubezi(meet)}" target="_blank" rel="noopener">${ubezi(meet.replace(/^https?:\/\//, ''))}</a>
        </div>
        <button class="gumb gumb--majhen" type="button" id="kopiraj-meet">${IKONE.kopiraj} Kopiraj</button>
      </div>
      <p class="podnaslov">Dodajte termin v koledar</p>
      <div class="gumbi">
        <a class="gumb gumb--obroba" href="${ubezi(googleKoledarPovezava(w, meet))}" target="_blank" rel="noopener">${IKONE.koledar} Google Koledar</a>
        <button class="gumb gumb--obroba" type="button" id="ics">${IKONE.prenos} Apple / Outlook</button>
      </div>` : ''}
    </div>`;

  document.getElementById('kopiraj-meet')?.addEventListener('click', async () => {
    obvesti(await kopiraj(meet) ? 'Povezava je kopirana.' : 'Kopiranje ni uspelo. Označite povezavo in jo kopirajte ročno.', false);
  });
  document.getElementById('ics')?.addEventListener('click', () => prenesiIcs(w, meet));
  karta.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
