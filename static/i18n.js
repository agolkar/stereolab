// Stereo Lab: lingua dell'interfaccia.
// L'italiano e' la lingua dei sorgenti: i testi nel codice passano da T('testo in italiano') e la versione inglese
// sta in lang-en.js, con il testo italiano come chiave. La scelta resta nel browser; ?lang=en oppure ?lang=it la forza.
'use strict';

const LANGS = { it: 'Italiano', en: 'English' };
const LANG = (() => {
  const asked = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try { saved = localStorage.getItem('stereolab.lang'); } catch (e) { /* memoria del browser non disponibile */ }
  const want = asked || saved || ((navigator.language || 'it').toLowerCase().startsWith('it') ? 'it' : 'en');
  return LANGS[want] ? want : 'en';
})();
const LOCALE = LANG === 'en' ? 'en-GB' : 'it-IT';        // separatore decimale e delle migliaia
const STRINGS = {};                                      // lang-en.js aggiunge STRINGS.en
const I18N_MISSING = new Set();                          // testi senza traduzione, utile durante le prove

// Testo nella lingua scelta. {0}, {1}... sono i valori passati dopo il testo.
function T(s, ...args) {
  let r = s;
  if (LANG !== 'it') {
    const d = STRINGS[LANG];
    if (d && Object.prototype.hasOwnProperty.call(d, s)) r = d[s]; else I18N_MISSING.add(s);
  }
  return args.length ? r.replace(/\{(\d+)\}/g, (m, i) => (args[+i] == null ? '' : args[+i])) : r;
}

// I messaggi del server arrivano nelle due lingue, {it: ..., en: ...}: qui resta quella scelta.
function localize(o) {
  if (o == null || typeof o !== 'object') return o;
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) o[i] = localize(o[i]); return o; }
  if (typeof o.it === 'string' && typeof o.en === 'string' && Object.keys(o).length === 2) return o[LANG];
  for (const k in o) o[k] = localize(o[k]);
  return o;
}

function setLang(lang) {
  let saved = false;
  try { localStorage.setItem('stereolab.lang', lang); saved = localStorage.getItem('stereolab.lang') === lang; } catch (e) { /* senza memoria vale ?lang= */ }
  const u = new URL(location.href);
  if (saved) u.searchParams.delete('lang'); else u.searchParams.set('lang', lang);
  if (u.toString() === location.href) location.reload(); else location.replace(u.toString());
}

// Testi scritti nell'HTML: gli elementi con data-t, i titoli con data-t-title. Poi il selettore della lingua.
function translatePage() {
  document.documentElement.lang = LANG;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = T(e.textContent.trim());
  for (const e of document.querySelectorAll('[data-t-title]')) e.title = T(e.title);
  const box = document.getElementById('langsel');
  if (!box) return;
  for (const [code, name] of Object.entries(LANGS)) {
    const b = document.createElement('button');
    b.textContent = name; b.className = code === LANG ? 'on' : '';
    b.addEventListener('click', () => { if (code !== LANG) setLang(code); });
    box.append(b);
  }
}
