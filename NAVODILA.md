# Namestitev zaledja (Google Apps Script)

Strani (prijavna stran in admin) tečejo na GitHub Pages. Vse, kar se dogaja v
ozadju, pa teče na **tvojem Google računu**: koledar, Meet povezave, maili in
seznam prijav. Za to poskrbi kratka skripta v Google Sheetu. Namestitev je
enkratna in traja približno 10 minut.

> Uporabi Google račun, s katerim boš vodil webinarje. Dogodki z Meet povezavo
> bodo v **njegovem** koledarju, maili prijavljenim pa gredo z **njegovega** Gmaila.

## 1. Nov Google Sheet

Odpri <https://sheets.new> in ga poimenuj, npr. **Webinarji**. Ta Sheet bo
baza: zavihek »Webinarji« (termini) in zavihek »Prijave« (kdo se je prijavil).

## 2. Prilepi skripto

1. V Sheetu: **Razširitve → Apps Script**.
2. V datoteki `Code.gs` izbriši vse in prilepi celotno vsebino
   [`apps-script/Code.gs`](apps-script/Code.gs)
   (na GitHubu klikni gumb »Copy raw file«).
3. Shrani (⌘S).

## 3. Vklopi Google Calendar API

1. Levo spodaj klikni zobnik **Nastavitve projekta** in obkljukaj
   **»Show "appsscript.json" manifest file in editor«**.
2. Vrni se v **Urejevalnik** (ikona `< >`), odpri `appsscript.json`, izbriši vse
   in prilepi vsebino [`apps-script/appsscript.json`](apps-script/appsscript.json).
3. Shrani (⌘S).

S tem se vklopi storitev za Google Koledar (iz nje nastanejo Meet povezave),
časovni pas pa se nastavi na Ljubljano.

## 4. Namesti

1. Vrni se v Sheet in osveži stran. V meniju se pojavi **Webinarji**.
2. Klikni **Webinarji → 1. Namesti (enkrat)**.
3. Google prosi za dovoljenja: **Nadaljuj → izberi račun → »Google ni preveril
   te aplikacije« → Napredno → Pojdi na … (nevarno) → Dovoli**. To je tvoja
   lastna skripta, zato Google opozarja.
4. Če se je zgodila samo prijava, klikni **Namesti** še enkrat. Na koncu
   mora pisati **»Google Koledar + Meet: deluje ✓«**.

## 5. Admin ime in geslo

**Webinarji → 2. Nastavi admin ime in geslo.** Geslo naj ima vsaj 10 znakov.
Shrani se samo v zgoščeni obliki. Če ga kdaj spremeniš, se vse odprte admin
seje odjavijo.

## 6. Objavi kot spletno aplikacijo

1. V Apps Scriptu desno zgoraj: **Uvedi → Nova uvedba**.
2. Pri »Izberite vrsto« (zobnik) izberi **Spletna aplikacija**.
3. **Izvedi kot: Jaz**. **Kdo ima dostop: Kdorkoli**. Brez tega prijavna stran
   ne more klicati skripte.
4. **Uvedi** in kopiraj **URL spletne aplikacije** (konča se z `/exec`).
5. URL vpiši v [`assets/config.js`](assets/config.js) (ali ga pošlji Claudu, da ga
   vpiše) in objavi. Dokler je URL prazen, strani tečejo v predogledu
   (prijava `demo` / `demo`, podatki samo v brskalniku).

## 7. Preizkus

- **Webinarji → Pošlji testni mail sebi**: tako je videti potrditveni mail.
- Na admin strani ustvari webinar, odpri prijavno povezavo in se prijavi s svojim
  mailom.

---

## Ko spremeniš skripto

Prilepi novo `Code.gs`, nato **Uvedi → Upravljaj uvedbe → ✏️ → Različica: Nova
različica → Uvedi**. Uredi obstoječo uvedbo (ne »Nova uvedba«), da URL ostane isti.

## Kako deluje

| Kdo | Kaj se zgodi |
| --- | --- |
| Ti v adminu ustvariš webinar | V tvojem Google Koledarju nastane dogodek z novo Google Meet povezavo. Dobiš prijavno povezavo `…/?w=abcdefgh`. |
| Udeleženec se prijavi | Vpiše se v zavihek »Prijave«. Prejme mail s terminom, odštevanjem do začetka, gumbom »Pridruži se v Google Meet«, gumbom »Google Koledar« in priponko `webinar.ics` za Apple/Outlook. Isto vidi tudi na strani po prijavi. |
| Pred začetkom | Če je vklopljen opomnik (1 h, 3 h ali dan prej), skripta vsakih 10 minut preveri, ali je čas za opomnik. |
| Spremeniš termin | Dogodek v koledarju se posodobi. Po želji prijavljeni dobijo mail z novim terminom. |
| Odpoveš webinar | Dogodek se izbriše. Po želji prijavljeni dobijo obvestilo. |

Prijavljenih **ne dodajamo kot goste** na Google dogodek, ker bi Google ob vsaki
novi prijavi lahko vsem prejšnjim poslal »posodobljeno povabilo«. Zato v Meetu
kliknejo »Prosi za vstop«, ti pa jih spustiš noter (gumb **Sprejmi vse**).

## Omejitve brezplačnega Google računa

- **Maili:** skripta lahko pošlje do **100 mailov na dan** (potrditve, opomniki in
  obvestila skupaj). Koliko jih je še ostalo, piše na vrhu admin strani. Če
  zmanjka, se prijava vseeno shrani, udeleženec pa povezavo vidi na strani po prijavi.
- **Google Meet:** največ **100 ljudi** v klicu. Skupinski klic (3 ali več ljudi)
  se po **60 minutah** prekine. Za daljše webinarje potrebuješ plačljiv paket.

## Varnost in podatki

- Geslo je shranjeno zgoščeno v lastnostih skripte. Admin seja velja 12 ur. Po
  8 napačnih poskusih je prijava za 15 minut zaklenjena.
- Prijave so samo v tvojem Google Sheetu. Sheeta ne deli z drugimi.
- Prijavna stran ne razkrije Meet povezave. Ta je vidna šele po prijavi.

## Razvoj

```bash
node tools/test-zaledje.mjs
```

Ukaz požene `Code.gs` z nadomestki za Google storitve in preveri prijave,
maile, opomnike, urejanje, odpoved in prijavo v admin.
