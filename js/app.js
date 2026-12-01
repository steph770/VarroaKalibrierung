// Varroa-Kalibrierung - Einstieg, Navigation und einfache Ansichten
import { h, put, toast, confirmDialog, fmtDate, fmtDateTime, loadImage, ZoomView, svgEl, marker, download } from './ui.js';
import { state, openStore, storeSettings, saveSettings, refreshModels, refreshMembers, latestModel, modelAt, modelForImage, memberName, loadSeed, retrain, STATUS_LABEL } from './core.js';
import { uploadView, editView } from './upload.js';
import { reviewView } from './review.js';
import { statsView } from './stats.js';
import { countWithModel } from './model.js';
import { exportZip, markExported, importFiles } from './sync.js';

const main = () => document.getElementById('view');
let cleanup = null;

const routes = [
  [/^#\/?$/, homeView],
  [/^#\/einrichten$/, setupView],
  [/^#\/beitreten(\?.*)?$/, joinView],
  [/^#\/bilder$/, listView],
  [/^#\/bild\/([\w-]+)$/, detailView],
  [/^#\/hochladen$/, uploadView],
  [/^#\/bearbeiten\/([\w-]+)$/, editView],
  [/^#\/pruefen\/([\w-]+)$/, reviewView],
  [/^#\/statistik$/, statsView],
  [/^#\/einstellungen$/, settingsView],
];

async function route() {
  if (cleanup) { try { cleanup(); } catch { /* egal */ } cleanup = null; }
  let hash = location.hash || '#/';
  if (!state.store && !hash.startsWith('#/einrichten')) { location.hash = '#/einrichten'; return; }
  if (state.store && !state.store.session() && !hash.startsWith('#/beitreten') && !hash.startsWith('#/einrichten')) { location.hash = '#/beitreten'; return; }
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) {
      const el = main(); el.innerHTML = ''; el.scrollTop = 0; window.scrollTo(0, 0);
      updateNav(hash);
      try { cleanup = await fn(el, ...m.slice(1)); }
      catch (e) { console.error(e); put(el, h('div', { class: 'card error' }, h('b', {}, 'Fehler: '), e.message || String(e))); }
      return;
    }
  }
  location.hash = '#/';
}

function updateNav(hash) {
  const nav = document.getElementById('nav');
  const show = state.store && state.store.session();
  nav.style.display = show ? '' : 'none';
  nav.querySelectorAll('a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === hash || (a.getAttribute('href') === '#/' && hash === '#/')));
  const who = document.getElementById('who');
  const me = state.store && state.store.session();
  who.textContent = me ? `${me.kuerzel}${me.role === 'admin' && state.store.mode !== 'local' ? ' · Admin' : ''}` : '';
}

// --- Einrichtung -------------------------------------------------------------
async function setupView(el) {
  const s = storeSettings();
  const url = h('input', { type: 'url', placeholder: 'https://xyz.supabase.co', value: s.url || '' });
  const key = h('input', { type: 'text', placeholder: 'anon public key', value: s.key || '' });
  put(el, 
    h('h1', {}, 'Einrichtung'),
    h('div', { class: 'card' },
      h('h2', {}, 'Gemeinsam mit anderen'),
      h('p', { class: 'muted' }, 'Fotos und Prüfungen liegen in eurer Supabase-Datenbank. Adresse und öffentlichen Schlüssel findest du im Supabase-Projekt unter „Project Settings → API“.'),
      s.fromConfig ? h('p', {}, 'Die Verbindung ist in der App bereits hinterlegt.') : [h('label', {}, 'Projekt-Adresse', url), h('label', {}, 'Öffentlicher Schlüssel (anon)', key)],
      h('button', {
        class: 'btn primary', onclick: async () => {
          const u = s.fromConfig ? s.url : url.value.trim(), k = s.fromConfig ? s.key : key.value.trim();
          if (!u || !k) { toast('Bitte Adresse und Schlüssel eintragen', 'warn'); return; }
          saveSettings({ mode: 'supabase', url: s.fromConfig ? '' : u, key: s.fromConfig ? '' : k });
          await start(); location.hash = '#/beitreten';
        },
      }, 'Verbinden')),
    h('div', { class: 'card' },
      h('h2', {}, 'Nur auf diesem Gerät'),
      h('p', { class: 'muted' }, 'Zum Ausprobieren oder ohne Internet. Alles bleibt im Browser dieses Geräts; andere können nicht mitmachen. Daten lassen sich exportieren.'),
      h('button', { class: 'btn', onclick: async () => { saveSettings({ ...storeSettings(), mode: 'local', url: s.fromConfig ? '' : s.url, key: s.fromConfig ? '' : s.key }); await start(); location.hash = '#/beitreten'; } }, 'Lokal starten')),
  );
}

async function joinView(el) {
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const local = state.store.mode === 'local';
  const code = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Einladungscode', value: params.get('code') || '' });
  const kz = h('input', { type: 'text', maxlength: 20, placeholder: 'z. B. ST', value: (state.store.session() || {}).kuerzel || '' });
  const btn = h('button', { class: 'btn primary' }, local ? 'Los geht’s' : 'Beitreten');
  btn.onclick = async () => {
    if (!kz.value.trim()) { toast('Bitte ein Kürzel eintragen', 'warn'); return; }
    if (!local && !code.value.trim()) { toast('Bitte den Einladungscode eintragen', 'warn'); return; }
    btn.disabled = true; btn.textContent = 'Einen Moment …';
    try {
      await state.store.join(code.value, kz.value);
      await Promise.all([refreshModels(), refreshMembers()]);
      toast(`Willkommen, ${state.store.session().kuerzel}!`, 'ok');
      location.hash = '#/';
    } catch (e) { toast(e.message, 'error', 6000); btn.disabled = false; btn.textContent = 'Beitreten'; }
  };
  put(el, 
    h('h1', {}, 'Varroa-Kalibrierung'),
    h('div', { class: 'card' },
      h('p', {}, local ? 'Fotos und Prüfungen bleiben auf diesem Gerät. Mit anderen tauschst du sie über eine Datei aus (Mehr → Austausch). Es gibt kein Konto, nur dein Kürzel.' : 'Zum Mitmachen brauchst du den Einladungscode. Es gibt kein Konto und keine E-Mail-Adresse, nur dein Kürzel.'),
      local ? null : h('label', {}, 'Einladungscode', code),
      h('label', {}, 'Dein Kürzel (für andere sichtbar)', kz),
      btn),
    local && !storeSettings().url ? null : h('p', { class: 'center' }, h('a', { href: '#/einrichten' }, 'Verbindung ändern')),
  );
}

// --- Start ----------------------------------------------------------------------
async function homeView(el) {
  const me = state.store.session();
  const [imgs] = await Promise.all([state.store.listImages(), refreshModels(), refreshMembers()]);
  const n = s => imgs.filter(i => i.status === s).length;
  const open = imgs.filter(i => i.status !== 'bestaetigt').sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const firstNew = open[0];
  const conf = imgs.filter(i => i.status === 'bestaetigt');
  const lm = latestModel();
  const hints = await homeHints(imgs);
  put(el, 
    h('h1', {}, 'Übersicht'),
    hints,
    h('div', { class: 'kpis' },
      kpi(open.length, 'zu prüfen'),
      kpi(conf.length, 'geprüft'),
      kpi(state.models.length, 'Modellversionen'),
    ),
    !conf.length ? h('div', { class: 'card hint' }, 'Ablauf: Foto hochladen → die App schätzt mit dem aktuellen Modell → du prüfst die Kacheln → die Statistik zeigt, wie gut die Schätzung war → das Modell lernt daraus und schätzt das nächste Foto. Lade die Fotos am besten nacheinander hoch und prüfe jedes, bevor das nächste kommt.') : null,
    h('div', { class: 'actions' },
      h('a', { class: 'btn primary big', href: '#/hochladen' }, '＋ Windelfoto hochladen'),
      firstNew ? h('a', { class: 'btn big', href: `#/pruefen/${firstNew.id}` }, 'Nächstes Bild prüfen') : null,
      h('a', { class: 'btn big', href: '#/statistik' }, 'Statistik'),
    ),
    h('div', { class: 'card' },
      h('h2', {}, 'Zählmodell'),
      lm ? h('p', {}, `Aktuell: Version ${lm.nr} vom ${fmtDateTime(lm.created_at)} - gelernt aus ${lm.n_images ?? '?'} ${lm.n_images === 1 ? 'Bild' : 'Bildern'} (${lm.n_pos ?? '?'} Milben).`) : h('p', {}, 'Noch kein Modell.'),
      lm && lm.note ? h('p', { class: 'muted' }, lm.note) : null,
      h('p', { class: 'muted' }, 'Jedes geprüfte Bild wird zuerst mit dem Modell geschätzt, das beim Hochladen aktuell war (Test), und danach zum Lernen verwendet (Training). Jede Prüfung erzeugt eine neue Version.')),
  );
}
const kpi = (v, l) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-v' }, v), h('div', { class: 'kpi-l' }, l));

// --- Bilderliste ----------------------------------------------------------------
async function listView(el) {
  const imgs = await state.store.listImages();
  await refreshMembers();
  const filter = h('select', {},
    h('option', { value: 'alle' }, 'Alle'), h('option', { value: 'neu' }, 'Zu prüfen'), h('option', { value: 'bestaetigt' }, 'Geprüft'));
  const list = h('div', { class: 'list' });
  const render = () => {
    list.innerHTML = '';
    const f = filter.value;
    const sel = imgs.filter(i => f === 'alle' || (f === 'bestaetigt' ? i.status === 'bestaetigt' : i.status !== 'bestaetigt'));
    if (!sel.length) put(list, h('p', { class: 'muted center' }, 'Keine Bilder.'));
    for (const i of sel) {
      const th = h('div', { class: 'thumb' });
      state.store.getBlob(i.thumb_path).then(b => { th.style.backgroundImage = `url(${URL.createObjectURL(b)})`; }).catch(() => {});
      put(list, h('a', { class: 'item', href: `#/bild/${i.id}` }, th,
        h('div', { class: 'item-body' },
          h('div', { class: 'item-title' }, i.file_name || 'Foto'),
          h('div', { class: 'muted small' }, [fmtDate(i.taken_at || i.created_at), i.colony && `Volk ${i.colony}`, i.site].filter(Boolean).join(' · ')),
          h('div', { class: 'small' }, h('span', { class: `chip st-${i.status}` }, STATUS_LABEL[i.status]),
            i.n_mites !== null && i.n_mites !== undefined && i.status === 'bestaetigt' ? ` ${i.n_mites} sichere Milben` : ''),
        )));
    }
  };
  filter.onchange = render; render();
  put(el, h('div', { class: 'row between' }, h('h1', {}, 'Bilder'), filter), list);
}

// --- Bilddetails ------------------------------------------------------------------
async function detailView(el, id) {
  const rec = await state.store.getImage(id);
  const me = state.store.session(); const admin = me.role === 'admin';
  await Promise.all([refreshModels(), refreshMembers()]);
  const lm = modelForImage(rec);
  const appCount = lm ? countWithModel(lm.model, rec) : null;
  const viewer = h('div', { class: 'viewer' });
  const sizeEl = h('span', {}, '…'), cropEl = h('span', {}, '…');
  const pts = (rec.annotations && rec.annotations.points) || [];
  const days = rec.inserted_at && rec.removed_at ? (new Date(rec.removed_at) - new Date(rec.inserted_at)) / 864e5 : null;
  const canReview = rec.status !== 'bestaetigt' || admin || rec.reviewed_by === me.id;
  put(el, 
    h('div', { class: 'row between' }, h('a', { href: '#/bilder', class: 'back' }, '‹ Bilder'), h('span', { class: `chip st-${rec.status}` }, STATUS_LABEL[rec.status])),
    h('h1', {}, rec.file_name || 'Windelfoto'),
    viewer,
    h('div', { class: 'card' },
      table([
        ['Aufnahme', fmtDateTime(rec.taken_at)], ['Gerät', rec.device || '–'],
        ['Volk / Standort', [rec.colony, rec.site].filter(Boolean).join(' · ') || '–'],
        ['Einlage', `${fmtDateTime(rec.inserted_at)} bis ${fmtDateTime(rec.removed_at)}${days ? ` (${days.toFixed(1)} Tage)` : ''}`],
        ['Windel', rec.windel_w_mm ? `${rec.windel_w_mm} mm breit${rec.windel_l_mm ? ` × ${rec.windel_l_mm} mm lang` : ''}` : '–'],
        ['Auflösung Foto', `${rec.width} × ${rec.height} px (${(rec.width * rec.height / 1e6).toFixed(1).replace('.', ',')} MP)`],
        ['Dateigröße Foto', sizeEl],
        ['Auflösung Windelfläche', roiRes(rec)],
        ['Dateigröße Windelfläche', cropEl],
        ['Prüfausschnitt', `7 × 7 mm = ${Math.round(7 * rec.px_per_mm)} × ${Math.round(7 * rec.px_per_mm)} px · eine Milbe ≈ ${Math.round(1.6 * rec.px_per_mm)} px breit`],
        ['Maßstab', `${(+rec.px_per_mm).toFixed(2)} px/mm${rec.scale_source ? ` (${rec.scale_source})` : ''}`],
        ['Kandidaten', rec.n_candidates ?? '–'],
        ['Schätzung der App', appCount === null ? '–' : `${appCount} Milben (Modell v${lm.nr}, beim Hochladen aktuell)`],
        ['Prüfung', rec.status !== 'bestaetigt' ? 'noch nicht geprüft' : `${rec.n_mites} sichere Milben${rec.annotations && rec.annotations.complete ? ` (vollständig gezählt${days ? `, ${(rec.n_mites / days).toFixed(1)} pro Tag` : ''})` : ''}`],
        ['Geprüft von', memberName(rec.reviewed_by)],
      ])),
    h('div', { class: 'actions' },
      canReview ? h('a', { class: 'btn primary', href: `#/pruefen/${id}` }, rec.status !== 'bestaetigt' ? 'Prüfen' : 'Prüfung ändern') : null,
      rec.status === 'neu' || admin ? h('a', { class: 'btn', href: `#/bearbeiten/${id}` }, 'Ecken, Maßstab & Angaben ändern') : null,
      admin && rec.status !== 'neu' ? h('button', { class: 'btn', onclick: async () => {
        if (!await confirmDialog('Prüfung zurücksetzen? Die Markierungen bleiben erhalten, das Bild gilt aber wieder als offen.')) return;
        await state.store.updateImage(id, { status: 'neu', reviewed_by: null, confirmed_by: null }); toast('Zurückgesetzt', 'ok'); route();
      } }, 'Zurücksetzen') : null,
      admin ? h('button', { class: 'btn danger', onclick: async () => {
        if (!await confirmDialog('Bild und alle Markierungen endgültig löschen? Das lässt sich nicht rückgängig machen.', 'Löschen', true)) return;
        await state.store.deleteImage(rec); toast('Gelöscht', 'ok'); location.hash = '#/bilder';
      } }, 'Löschen') : null,
    ),
  );
  const blob = await state.store.getBlob(rec.file_path);
  sizeEl.textContent = mb(blob.size);
  const share = roiShare(rec);
  cropEl.textContent = share ? `ca. ${mb(blob.size * share)} (anteilig geschätzt; gespeichert wird das ganze Foto, ausgewertet nur die Windelfläche)` : '–';
  const { url } = await loadImage(blob);
  const r = 1.3 * rec.px_per_mm;
  const zv = new ZoomView(viewer, {
    src: url, width: rec.width, height: rec.height,
    renderOverlay: (svg, s) => {
      if (rec.roi) svg.append(svgEl('polygon', { points: rec.roi.map(p => p.join(',')).join(' '), class: 'roi' }));
      for (const p of pts) {
        if (p.l === 'k') continue;
        marker(svg, p.x, p.y, Math.max(r, 9 / s), p.l === 'u' ? 'unsure' : p.o === 'n' ? 'added' : p.p ? 'pre' : 'mite');
      }
    },
  });
  return () => { zv.destroy(); URL.revokeObjectURL(url); };
}

const mb = b => `${(b / 1048576).toFixed(2).replace('.', ',')} MB`;

function roiShare(rec) {
  if (!rec.roi || rec.roi.length !== 4) return null;
  let s = 0; const p = rec.roi;
  for (let i = 0; i < 4; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % 4]; s += x1 * y2 - x2 * y1; }
  return Math.min(1, Math.abs(s) / 2 / (rec.width * rec.height));
}

function roiRes(rec) {
  if (!rec.roi || rec.roi.length !== 4) return '–';
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const w = (d(rec.roi[0], rec.roi[1]) + d(rec.roi[3], rec.roi[2])) / 2, hh = (d(rec.roi[0], rec.roi[3]) + d(rec.roi[1], rec.roi[2])) / 2;
  return `ca. ${Math.round(w)} × ${Math.round(hh)} px (${(w * hh / 1e6).toFixed(1).replace('.', ',')} MP)`;
}

function table(rows) {
  return h('table', { class: 'kv' }, rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))));
}

// --- Einstellungen --------------------------------------------------------------
async function settingsView(el) {
  const me = state.store.session(); const admin = me.role === 'admin';
  const storageEl = h('span', {}, '…');
  await refreshMembers();
  put(el, 
    h('h1', {}, 'Einstellungen'),
    h('div', { class: 'card' },
      table([['Kürzel', me.kuerzel], ...(state.store.mode === 'local' ? [] : [['Rolle', admin ? 'Admin' : 'Mitglied']]), ['Speicher', state.store.mode === 'local' ? 'dieses Gerät, Austausch per Datei' : 'Supabase (gemeinsam)'], ['Belegt', storageEl]]),
      h('div', { class: 'row gap wrap' },
        h('a', { class: 'btn', href: '#/beitreten' }, 'Kürzel ändern'),
        state.store.mode === 'local' ? null : h('button', { class: 'btn ghost', onclick: async () => { if (await confirmDialog('Auf diesem Gerät abmelden?')) { await state.store.leave(); location.hash = '#/beitreten'; } } }, 'Abmelden'),
        state.store.mode === 'local' && !storeSettings().url ? null : h('a', { class: 'btn ghost', href: '#/einrichten' }, 'Verbindung ändern'))),
    state.store.mode === 'local' ? await exchangeCard() : null,
    state.store.mode === 'supabase' ? h('div', { class: 'card' },
      h('h2', {}, 'Andere einladen'),
      h('p', {}, 'Schicke den Link zur App und den Einladungscode. Mitglieder tragen nur ein Kürzel ein.'),
      h('button', { class: 'btn', onclick: () => { navigator.clipboard.writeText(location.origin + location.pathname + '#/beitreten').then(() => toast('Link kopiert', 'ok')); } }, 'App-Link kopieren'),
      h('h3', {}, 'Mitglieder'),
      h('ul', {}, state.members.map(m => h('li', {}, `${m.kuerzel}${m.role === 'admin' ? ' (Admin)' : ''}`)))) : null,
    h('div', { class: 'card' },
      h('h2', {}, 'Zählmodell'),
      h('div', { class: 'row gap wrap' },
        admin ? h('button', { class: 'btn', onclick: async () => {
          try { const m = await retrain('manuell neu berechnet'); toast(`Modell v${m.nr} berechnet`, 'ok'); } catch (e) { toast(e.message, 'error', 6000); }
        } }, 'Modell jetzt neu berechnen') : null)),
    state.store.mode === 'local' ? h('div', { class: 'card' },
      h('h2', {}, 'Neu anfangen'),
      h('p', { class: 'muted' }, 'Löscht alle Fotos, Prüfungen und Modellversionen dieser App auf diesem Gerät. Andere Geräte, die Export-Dateien in pCloud und andere Web-Apps bleiben unberührt.'),
      h('button', { class: 'btn danger', onclick: resetLocal }, 'Alle Daten auf diesem Gerät löschen')) : null,
    h('p', { class: 'muted small center' }, 'Varroa-Kalibrierung · Kandidatensuche G1'),
  );
  storageInfo().then(t => { storageEl.textContent = t; });
}

// Nur die Datenbank dieser App löschen (nicht die Browserdaten der ganzen Website,
// dort liegen auch andere Apps unter derselben Adresse)
async function resetLocal() {
  if (!await confirmDialog('Wirklich alle Fotos, Prüfungen und Modellversionen auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen.', 'Alles löschen', true)) return;
  try { state.store.db.close(); } catch { /* egal */ }
  await new Promise((res, rej) => {
    const r = indexedDB.deleteDatabase('varroa-kalibrierung');
    r.onsuccess = res; r.onblocked = res; r.onerror = () => rej(r.error);
  });
  for (const k of ['vk-last', 'vk-settings']) { try { localStorage.removeItem(k); } catch { /* privat */ } }
  location.hash = '#/';
  location.reload();
}

async function storageInfo() {
  try {
    const e = await navigator.storage.estimate();
    const p = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    return `${mb(e.usage || 0)}${p ? ' (dauerhaft gespeichert)' : ''}`;
  } catch { return '–'; }
}

// --- Austausch über Dateien ----------------------------------------------------------
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function pendingChanges(imgs) {
  const since = await state.store.getMeta('lastExport');
  const all = imgs || await state.store.listImages(), me = state.store.session().id;
  // nur eigene Arbeit zählt; unverändert importierte Bilder der anderen müssen nicht zurück
  const mine = all.filter(i => i.created_by === me || i.reviewed_by === me || i.confirmed_by === me);
  return { since, n: since ? mine.filter(i => i.updated_at > since).length : mine.length };
}

async function homeHints(imgs) {
  if (state.store.mode !== 'local') return null;
  const out = [];
  if (isIOS() && !isStandalone()) {
    out.push(h('div', { class: 'card hint' }, h('b', {}, 'Wichtig auf dem iPhone: '),
      'Installiere die App über Teilen → „Zum Home-Bildschirm“ und öffne sie von dort. Sonst löscht Safari Fotos und Prüfungen, wenn die Seite 7 Tage nicht benutzt wird.'));
  }
  const { since, n } = await pendingChanges(imgs);
  if (n > 0) {
    out.push(h('div', { class: 'card hint' },
      `${n} ${n === 1 ? 'Bild ist' : 'Bilder sind'} ${since ? `seit dem letzten Export (${fmtDateTime(since)})` : 'noch nie'} exportiert worden. `,
      h('a', { href: '#/einstellungen' }, 'Zum Austausch')));
  }
  return out;
}

async function exchangeCard() {
  const [{ since, n }, lastImport] = await Promise.all([pendingChanges(), state.store.getMeta('lastImport')]);
  const status = h('div', { class: 'progress muted small' });
  const report = h('div');
  const input = h('input', { type: 'file', multiple: true, accept: '.zip,application/zip', style: { display: 'none' } });
  const busy = on => card.querySelectorAll('button').forEach(b => { b.disabled = on; });

  const doExport = async (onlyChanges) => {
    busy(true);
    try {
      const res = await exportZip(state.store, { onlyChanges, onProgress: p => { status.textContent = `Datei wird erstellt … ${Math.round(p * 100)} %`; } });
      if (onlyChanges && !res.counts.images && !res.counts.models) { toast('Keine Änderungen seit dem letzten Export', 'ok'); status.textContent = ''; return; }
      const file = new File([res.blob], res.name, { type: 'application/zip' });
      let shared = false;
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: res.name }); shared = true; }
        catch (e) { if (e.name === 'AbortError') { status.textContent = 'Teilen abgebrochen.'; return; } }
      }
      if (!shared) download(res.name, res.blob, 'application/zip');
      await markExported(state.store, res.at);
      status.textContent = `${res.name}: ${res.counts.images} ${res.counts.images === 1 ? 'Bild' : 'Bilder'}, ${res.counts.models} Modellversionen, ${mb(res.blob.size)}. ${shared ? 'Geteilt.' : 'Heruntergeladen - jetzt in den gemeinsamen pCloud-Ordner legen.'}`;
    } catch (e) { console.error(e); toast('Export fehlgeschlagen: ' + e.message, 'error', 8000); status.textContent = ''; }
    finally { busy(false); }
  };

  input.onchange = async () => {
    const files = [...input.files]; input.value = '';
    if (!files.length) return;
    busy(true); report.innerHTML = '';
    try {
      const rep = await importFiles(state.store, files, t => { status.textContent = t; });
      await Promise.all([refreshModels(), refreshMembers()]);
      let retrained = null;
      if (rep.reviewedChanged > 0) {
        status.textContent = 'Modell wird mit allen geprüften Bildern neu berechnet …';
        try { retrained = await retrain('nach Import neu berechnet'); } catch (e) { console.error(e); }
      }
      status.textContent = '';
      put(report, h('div', { class: 'card ok' },
        h('h3', {}, `Import: ${rep.files} ${rep.files === 1 ? 'Datei' : 'Dateien'}${rep.from.length ? ` von ${[...new Set(rep.from)].join(', ')}` : ''}`),
        h('table', { class: 'report' }, [
          ['neue Bilder', rep.added], ['aktualisiert (dort neuer)', rep.updated], ['hier neuer, behalten', rep.kept], ['schon gleich', rep.same],
          ['gelöscht (dort gelöscht)', rep.removed], ['neue Modellversionen', rep.models], ['neue Personen', rep.members],
        ].filter(([, v]) => v).map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, h('b', {}, v))))),
        rep.missing ? h('p', { class: 'warn' }, `${rep.missing} ${rep.missing === 1 ? 'Bild fehlt' : 'Bilder fehlen'} das Foto in der Datei. Bitte die andere Person um einen vollständigen Export („Alles exportieren“).`) : null,
        rep.errors.length ? h('p', { class: 'warn' }, rep.errors.join(' · ')) : null,
        retrained ? h('p', { class: 'muted' }, `Neues Modell v${retrained.nr}, gelernt aus ${retrained.n_images} ${retrained.n_images === 1 ? 'Bild' : 'Bildern'}.`) : null,
        !rep.added && !rep.updated && !rep.removed && !rep.models && !rep.members && !rep.errors.length ? h('p', { class: 'muted' }, 'Nichts Neues: dieses Gerät war schon auf dem Stand der Datei.') : null));
    } catch (e) { console.error(e); toast('Import fehlgeschlagen: ' + e.message, 'error', 8000); status.textContent = ''; }
    finally { busy(false); }
  };

  const card = h('div', { class: 'card' },
    h('h2', {}, 'Austausch mit anderen'),
    h('p', { class: 'muted' }, 'Fotos und Prüfungen liegen nur auf diesem Gerät. Zum Austausch legst du eine Export-Datei in euren gemeinsamen pCloud-Ordner; die andere Person importiert sie. Der Import führt zusammen: Neues kommt dazu, bei einem Bild gilt die zuletzt geänderte Fassung, nichts wird pauschal überschrieben.'),
    h('p', { class: 'small' }, since ? `Letzter Export: ${fmtDateTime(since)} · seither geändert: ${n} ${n === 1 ? 'Bild' : 'Bilder'}` : 'Noch nie exportiert.',
      lastImport ? ` · Letzter Import: ${fmtDateTime(lastImport.at)}${lastImport.from && lastImport.from.length ? ` (von ${[...new Set(lastImport.from)].join(', ')})` : ''}` : ''),
    h('div', { class: 'row gap wrap' },
      since ? h('button', { class: 'btn primary', onclick: () => doExport(true) }, 'Änderungen exportieren') : null,
      h('button', { class: since ? 'btn' : 'btn primary', onclick: () => doExport(false) }, 'Alles exportieren'),
      h('button', { class: 'btn', onclick: () => input.click() }, 'Importieren …')),
    h('p', { class: 'muted small' }, 'Beim Import kannst du mehrere Dateien auf einmal wählen. Dateien, die schon importiert wurden, schaden nicht. „Änderungen exportieren“ enthält nur Bilder, die seit deinem letzten Export neu sind oder geändert wurden; im Zweifel „Alles exportieren“.'),
    input, status, report);
  return card;
}

// --- Start der App ----------------------------------------------------------------
async function start() {
  try {
    // Browser bitten, die Daten nicht automatisch zu löschen (wirkt vor allem in Chrome und in installierten Apps)
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await openStore();
    if (state.store && state.store.session()) await Promise.all([refreshModels(), refreshMembers()]);
  } catch (e) {
    console.error(e); toast('Verbindung fehlgeschlagen: ' + e.message, 'error', 8000);
    state.store = null;
  }
}

window.addEventListener('hashchange', route);
(async () => {
  await loadSeed();
  await start();
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

export { route };
