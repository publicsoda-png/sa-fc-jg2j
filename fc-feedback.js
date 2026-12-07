/* feedback-lag til "final collection" (GH-siden): Ja/Måske/Nej + kommentarer pr. person, gemt i Apps Script-lageret. */
(() => {
'use strict';
const API = window.FC_API, FC = window.__FC;
if (!API || !FC) return;
const P = FC.P;
const PFX = {ludvig: 'L', yousif: 'Y', test: 'T'};
const NAVN = {ludvig: 'Ludvig', yousif: 'Yousif', test: 'TEST'};
const SAMLET = '__samlet', STATUS = '__status', MANGLER = '__mangler';
const MAXN = 3500;

const ls = {
  get(k) { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const qp = (new URLSearchParams(location.search).get('hvem') || '').toLowerCase();
const RO = qp === 'frederik', TEST = qp === 'test';
let WHO = TEST ? 'test' : null;
const slug = s => String(s || '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
let GNAVN = '', GSLUG = '';
if (!RO && !TEST) { const h = ls.get('fc-hvem'); if (h === 'ludvig' || h === 'yousif') WHO = h; if (h === 'gaest') { GNAVN = String(ls.get('fc-gaest-navn') || '').slice(0, 40); GSLUG = slug(GNAVN); if (GSLUG) WHO = 'gaest'; } }
const whoName = () => WHO === 'gaest' ? GNAVN + ' (gæst)' : NAVN[WHO];

let S = {}, Q = {}, loaded = false, lastOk = null, fails = 0, firstFail = 0, flushing = false;
let retryT = null, debT = null, pollT = null;
const pf = () => WHO === 'gaest' ? 'G~' + GSLUG : PFX[WHO];
const loadState = () => { S = (WHO && ls.get('fc-cache-' + pf())) || {}; Q = (WHO && ls.get('fc-q-' + pf())) || {}; for (const id in Q) S[id] = {valg: Q[id].valg, note: Q[id].note}; };
const saveS = () => { if (WHO) ls.set('fc-cache-' + pf(), S); };
const saveQ = () => { if (WHO) ls.set('fc-q-' + pf(), Q); };
const get = id => S[id] || {valg: null, note: ''};
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

/* ---------- netværk ---------- */
async function post(pre, id, e, keepalive) {
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000);
  try {
    const r = await fetch(API, {method: 'POST', body: JSON.stringify({type: 'valg', id: 'fc~' + pre + '~' + id, valg: e.valg, note: e.note}), signal: ac.signal, keepalive: !!keepalive});
    const j = await r.json(); return !!j && j.ok === true;
  } catch (err) { return false; } finally { clearTimeout(to); }
}
const BACK = [2, 4, 8, 16, 30];
function scheduleRetry() { clearTimeout(retryT); retryT = setTimeout(flush, BACK[Math.min(fails - 1, BACK.length - 1)] * 1000); }
async function flush() {
  if (flushing || !WHO || RO) return;
  clearTimeout(debT); flushing = true; const who = pf();
  try {
    for (;;) {
      if (pf() !== who) break;
      const ids = Object.keys(Q); if (!ids.length) break;
      const id = ids[0], e = Q[id];
      status();
      const ok = await post(who, id, e);
      if (pf() !== who) break;
      if (!ok) { fails++; if (!firstFail) firstFail = Date.now(); scheduleRetry(); break; }
      fails = 0; firstFail = 0; lastOk = new Date();
      if (Q[id] && Q[id].t === e.t) { delete Q[id]; saveQ(); }
    }
  } finally { flushing = false; }
  status();
}
function flushSoon(ms) { clearTimeout(debT); debT = setTimeout(flush, ms); status(); }
async function load() {
  if (!WHO || RO) return;
  const who = pf();
  try {
    const r = await fetch(API, {cache: 'no-store'}); const j = await r.json();
    if (pf() !== who) return;
    const pre = 'v_fc~' + who + '~', srv = {};
    for (const k in j) if (k.startsWith(pre)) {
      try { const v = typeof j[k] === 'string' ? JSON.parse(j[k]) : j[k]; srv[k.slice(pre.length)] = {valg: v.valg || null, note: v.note || ''}; } catch (e) {}
    }
    const fid = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fid : null;
    const ids = new Set([...Object.keys(srv), ...Object.keys(S)]);
    for (const id of ids) { if (Q[id] || id === fid) continue; S[id] = srv[id] || {valg: null, note: ''}; }
    loaded = true; saveS(); render(); flush();
  } catch (e) { if (!loaded) setTimeout(load, 5000); }
  status();
}

/* ---------- skriv ---------- */
function set(id, felt, v) {
  if (!WHO || RO) return;
  const n = Object.assign({valg: null, note: ''}, get(id)); n[felt] = v;
  if (felt === 'note') n.note = String(v).slice(0, MAXN);
  S[id] = n; Q[id] = {valg: n.valg, note: n.note, t: Date.now()}; saveS(); saveQ();
  render(felt === 'note' ? id : null);
  if (felt === 'note') flushSoon(1000); else flush();
}
const vote = (id, v) => set(id, 'valg', get(id).valg === v ? null : v);

/* ---------- UI ---------- */
const nP = P.length;
const pidOf = n => { const p = P.find(x => x.n === n); return p ? p.id : null; };
const count = () => P.filter(p => get(p.id).valg).length;
const fmt = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const KM = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 2.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>';

function statusText() {
  if (RO) return ['Visning — der gemmes ikke', false];
  const q = Object.keys(Q).length;
  if (fails > 0 && q) return [Date.now() - firstFail > 60000 ? 'Ikke gemt — tjek internet. Dine svar ligger på denne enhed.' : 'Ikke gemt — prøver igen', true];
  if (q) return ['Gemmer…', false];
  if (!loaded) return ['Henter dine svar…', false];
  return [lastOk ? 'Gemt ✓ ' + fmt(lastOk) : 'Gemt ✓', false];
}
function status() {
  const [t, err] = statusText();
  const st = $('fb-st'); if (st) { st.textContent = t; st.classList.toggle('err', err); }
  const ds = document.querySelector('.fbk .fbk-s'); if (ds) { ds.textContent = t; }
  const as = document.querySelector('#fb-all .ft'); if (as) as.textContent = t;
}

function decorateTiles() {
  document.querySelectorAll('a.tile[data-p]').forEach(t => {
    const pid = pidOf(t.dataset.p); if (!pid) return;
    t.dataset.pid = pid;
    if (!t.querySelector('.cap .ct')) t.querySelector('.cap').insertAdjacentHTML('beforeend', '<span class="ct lab mut" aria-hidden="true">&nbsp;</span>');
    if (RO || t.querySelector('.vt')) return;
    t.querySelector('.cap').insertAdjacentHTML('beforeend',
      `<span class="vt" role="group" aria-label="Din stemme på ${esc(t.dataset.p)}"><button type="button" data-a="ja" aria-pressed="false">Ja</button><button type="button" data-a="maaske" aria-pressed="false" aria-label="Måske"><span class="l">Måske</span><span class="s" aria-hidden="true">?</span></button><button type="button" data-a="nej" aria-pressed="false">Nej</button><button type="button" class="km" data-a="km" aria-label="Kommentar">${KM}<i></i></button></span>`);
  });
  measure();
}
function measure() {
  const v = document.querySelector('.tile .vt'); if (!v) return;
  const w = v.getBoundingClientRect().width;
  if (w && innerWidth >= 600) document.documentElement.style.setProperty('--vtw', Math.ceil(w + 4) + 'px');
}

function render(skipNoteId) {
  document.querySelectorAll('a.tile[data-pid]').forEach(t => {
    const s = get(t.dataset.pid);
    if (s.valg) t.dataset.v = s.valg; else delete t.dataset.v;
    t.querySelectorAll('.vt button[data-a]').forEach(b => { if (b.dataset.a !== 'km') b.setAttribute('aria-pressed', String(s.valg === b.dataset.a)); });
    const km = t.querySelector('.vt .km'); if (km) { km.classList.toggle('on', !!s.note); km.setAttribute('aria-label', s.note ? 'Kommentar (skrevet)' : 'Kommentar'); }
  });
  syncDialog(skipNoteId);
  const c = $('fb-cnt'); if (c) c.textContent = count() + '/' + nP + ' besvaret';
  const w = $('fb-whon'); if (w) w.textContent = RO ? 'Frederik' : WHO ? whoName() : '';
  const sa = $('fb-allt'); if (sa && skipNoteId !== SAMLET && document.activeElement !== sa) sa.value = get(SAMLET).note || '';
  const mg = $('fb-mglt'); if (mg && skipNoteId !== MANGLER && document.activeElement !== mg) mg.value = get(MANGLER).note || '';
  const ab = $('fb-allb'); if (ab) ab.classList.toggle('on', !!get(SAMLET).note);
  const done = get(STATUS).valg === 'ja', db = $('fb-done'), msg = $('fb-msg');
  if (db) { db.textContent = done ? 'Fortryd færdig' : 'Færdig'; db.classList.toggle('dn', done); }
  if (msg) msg.textContent = done ? 'Færdig ✓ — tak. Du kan stadig ændre dine svar.' : '';
  status();
}

/* dialog */
let fbk = null, dlgPid = null;
function ensureFbk() {
  if (fbk || RO) return;
  const sb = $('d-sb'); if (!sb) return;
  sb.insertAdjacentHTML('afterend', `<div class="fbk" id="fbk"><div class="lab mut">Din stemme</div><div class="fbk-b" role="group" aria-label="Din stemme"><button type="button" data-a="ja" aria-pressed="false">Ja</button><button type="button" data-a="maaske" aria-pressed="false">Måske</button><button type="button" data-a="nej" aria-pressed="false">Nej</button></div><label class="lab mut" for="fbk-t">Kommentar til dette produkt</label><textarea id="fbk-t" rows="4" maxlength="${MAXN}" placeholder="Skriv her — gemmes automatisk"></textarea><p class="fbk-s lab mut" aria-live="polite"></p></div>`);
  fbk = $('fbk');
  fbk.querySelector('.fbk-b').addEventListener('click', e => { const b = e.target.closest('button'); if (b && dlgPid) vote(dlgPid, b.dataset.a); });
  const ta = $('fbk-t');
  ta.addEventListener('input', () => { if (dlgPid) set(dlgPid, 'note', ta.value); });
  ta.addEventListener('change', flush); ta.addEventListener('blur', flush);
}
function syncDialog(skipNoteId) {
  if (!fbk) return;
  const p = FC.cur; const pid = p ? p.id : null;
  if (pid !== dlgPid) { if (dlgPid) flush(); dlgPid = pid; skipNoteId = null; }
  if (!pid) return;
  const s = get(pid), ta = $('fbk-t');
  ta.dataset.fid = pid;
  fbk.querySelectorAll('.fbk-b button').forEach(b => b.setAttribute('aria-pressed', String(s.valg === b.dataset.a)));
  if (skipNoteId !== pid && document.activeElement !== ta) ta.value = s.note || '';
}

function openComment(tile) {
  const fr = tile.querySelector('.fr'); if (!fr) return;
  fr.click();
  let n = 0; const iv = setInterval(() => { const d = $('dlg'); n++;
    if ((d && d.open && FC.cur && FC.cur.id === tile.dataset.pid) || n > 40) { clearInterval(iv); const ta = $('fbk-t'); if (ta && d.open) setTimeout(() => ta.focus({preventScroll: false}), 650); } }, 50);
}

/* bjælke, samlet kommentar, hvem */
function buildChrome() {
  const wm = '<svg viewBox="0 0 9611 834" aria-hidden="true"><use href="#wm1"/></svg>';
  const bar = RO
    ? `<div id="fb-bar" class="lab" role="region" aria-label="Feedback"><span id="fb-st" aria-live="polite"></span><span class="sp"></span></div>`
    : `<div id="fb-bar" class="lab" role="region" aria-label="Feedback"><span class="who"><span class="who-l mut">Du svarer som: </span><b id="fb-whon"></b></span>${TEST ? '' : '<button type="button" id="fb-skift">Skift</button>'}<span id="fb-cnt" class="mut"></span><span id="fb-st" aria-live="polite"></span><span id="fb-msg"></span><span class="sp"></span><button type="button" id="fb-allb">Samlet kommentar<i class="fb-dot"></i></button><button type="button" id="fb-done">Færdig</button></div>`;
  const all = RO ? '' : `<section id="fb-all" aria-label="Samlet kommentar"><div class="hd"><label class="lab" for="fb-allt">Samlet kommentar</label><button type="button" class="lab" id="fb-allx">Luk</button></div><textarea id="fb-allt" data-fid="${SAMLET}" rows="6" maxlength="${MAXN}" placeholder="Overordnede tanker om kollektionen — gemmes automatisk"></textarea><p class="ft lab mut" aria-live="polite"></p></section>`;
  const who = RO ? '' : `<div id="fb-who" role="dialog" aria-modal="true" aria-labelledby="fb-who-h" hidden>${wm}<h2 id="fb-who-h">Hvem svarer?</h2><div class="bs"><button type="button" data-w="ludvig">Ludvig</button><button type="button" data-w="yousif">Yousif</button><button type="button" data-w="gaest">Gæst</button></div><form id="fb-gform" hidden novalidate><label class="lab mut" for="fb-gnavn">Dit navn</label><div class="gr"><input id="fb-gnavn" type="text" maxlength="40" autocomplete="name" required><button type="submit">Fortsæt</button></div><p class="lab" id="fb-gerr" hidden>Skriv dit navn</p></form><p class="mut">Dine svar gemmes automatisk og kan ændres senere.</p></div>`;
  $('app').insertAdjacentHTML('afterend', all + bar + who);
  if (RO) return;
  $('app').insertAdjacentHTML('beforeend', `<section id="fb-mgl" aria-label="Mangler der et produkt?"><label class="lab" for="fb-mglt">Mangler der et produkt?</label><textarea id="fb-mglt" data-fid="${MANGLER}" maxlength="${MAXN}" placeholder="Skriv det her — gemmes automatisk"></textarea></section>`);
  const mt = $('fb-mglt');
  mt.addEventListener('input', () => set(MANGLER, 'note', mt.value));
  mt.addEventListener('change', flush); mt.addEventListener('blur', flush);
  const sk = $('fb-skift'); if (sk) sk.onclick = () => showWho(true);
  $('fb-allb').onclick = () => {
    const a = $('fb-all');
    if (innerWidth < 600) { a.scrollIntoView({behavior: 'smooth', block: 'start'}); $('fb-allt').focus({preventScroll: true}); return; }
    const o = a.classList.toggle('open'); if (o) $('fb-allt').focus(); else flush();
  };
  $('fb-allx').onclick = () => { $('fb-all').classList.remove('open'); flush(); };
  const ta = $('fb-allt');
  ta.addEventListener('input', () => set(SAMLET, 'note', ta.value));
  ta.addEventListener('change', flush); ta.addEventListener('blur', flush);
  $('fb-done').onclick = () => {
    if (get(STATUS).valg === 'ja') { setDone(null); return; }
    const m = nP - count();
    if (m > 0 && !confirm(`Du mangler ${m} produkt${m === 1 ? '' : 'er'}. Markér som færdig alligevel?`)) return;
    setDone('ja');
  };
  $('fb-who').addEventListener('click', e => { const b = e.target.closest('button[data-w]'); if (!b) return; if (b.dataset.w === 'gaest') { const f = $('fb-gform'); f.hidden = false; const i = $('fb-gnavn'); if (!i.value && GNAVN) i.value = GNAVN; i.focus(); return; } choose(b.dataset.w); });
  $('fb-gform').addEventListener('submit', e => { e.preventDefault(); const n = $('fb-gnavn').value.trim().replace(/\s+/g, ' ').slice(0, 40); const s = slug(n); $('fb-gerr').hidden = !!s; if (s) choose('gaest', n); });
}
function setDone(v) {
  const n = {valg: v, note: 'faerdig'}; S[STATUS] = n; Q[STATUS] = {valg: v, note: 'faerdig', t: Date.now()}; saveS(); saveQ(); render(); flush();
}
function showWho(on) { const w = $('fb-who'); if (!w) return; w.hidden = !on; const gf = $('fb-gform'); if (gf) { gf.hidden = true; $('fb-gerr').hidden = true; } if (on) { const b = w.querySelector('button'); if (b) b.focus(); } }
async function choose(w, navn) {
  showWho(false);
  if (w === WHO && (w !== 'gaest' || slug(navn) === GSLUG)) { if (w === 'gaest' && navn !== GNAVN) { GNAVN = navn; ls.set('fc-gaest-navn', navn); set('__navn', 'note', navn); } return; }
  if (WHO && Object.keys(Q).length) { await Promise.race([flush(), new Promise(r => setTimeout(r, 6000))]); }
  WHO = w; ls.set('fc-hvem', w);
  if (w === 'gaest') { GNAVN = navn; GSLUG = slug(navn); ls.set('fc-gaest-navn', navn); }
  loaded = false; lastOk = null; fails = 0; firstFail = 0; clearTimeout(retryT);
  loadState(); render(); load();
  if (w === 'gaest' && get('__navn').note !== navn) set('__navn', 'note', navn);
}

/* ---------- hændelser ---------- */
addEventListener('click', e => {
  const vt = e.target.closest && e.target.closest('.vt'); if (!vt) return;
  e.preventDefault(); e.stopPropagation();
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const t = b.closest('.tile'); const pid = t && t.dataset.pid; if (!pid) return;
  if (b.dataset.a === 'km') openComment(t); else vote(pid, b.dataset.a);
}, true);
addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.vt')) e.stopPropagation(); }, true);
addEventListener('online', () => { fails = 0; flush(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { flush(); load(); }
  else if (WHO && !RO) { const who = pf(); for (const id in Q) post(who, id, Q[id], true); }
});
addEventListener('pagehide', () => { if (WHO && !RO) { const who = pf(); for (const id in Q) post(who, id, Q[id], true); } });
addEventListener('beforeunload', e => { if (Object.keys(Q).length) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('resize', measure);
setInterval(() => { if (Object.keys(Q).length && !flushing && document.visibilityState === 'visible') flush(); }, 20000);
setInterval(() => { if (document.visibilityState === 'visible') load(); }, 45000);
setInterval(status, 5000);

function init() {
  decorateTiles(); buildChrome(); ensureFbk();
  const no = $('d-no'); if (no) new MutationObserver(() => render()).observe(no, {childList: true, characterData: true, subtree: true});
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  loadState(); render();
  if (RO) return;
  if (!WHO) showWho(true); else load();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
