// Hochladen eines Windelfotos und Bearbeiten von Ecken, Maßstab und Angaben
import { h, put, toast, loadImage, ZoomView, svgEl, makeThumb, toLocalInput, fromLocalInput, fmtDateTime } from './ui.js';
import { state, refreshModels, latestModel, seedFor } from './core.js';
import { CONFIG } from '../config.js';
import { readExif } from './exif.js';
import { autoRoi, pxPerMmFromRoi } from './detect.js';
import { detectRuler, rulerPolygon, rulerTicks, pointInPoly } from './ruler.js';
import { countWithModel } from './model.js';

const MAX_PPM = 30;        // schärfer muss die Kandidatensuche nicht rechnen
const MAX_PIXELS = 36e6;   // Speichergrenze am Handy: größere Fotos werden für die Suche verkleinert
const RULER_PIXELS = 12e6; // für die Maßband-Erkennung genügt eine kleinere Fassung
export const MIN_PPM = (CONFIG.minPxPerMm ?? 15); // Mindestauflösung für neue Runs

function remembered() {
  try { return JSON.parse(localStorage.getItem('vk-last') || '{}'); } catch { return {}; }
}
function remember(v) { try { localStorage.setItem('vk-last', JSON.stringify({ ...remembered(), ...v })); } catch { /* egal */ } }

// --- Neues Foto ----------------------------------------------------------------
export async function uploadView(el) {
  const cam = h('input', { type: 'file', accept: 'image/jpeg,image/*', capture: 'environment', style: { display: 'none' } });
  const pick = h('input', { type: 'file', accept: 'image/jpeg,image/*', style: { display: 'none' } });
  // ohne accept-Filter öffnet Android den normalen Dateimanager mit Ordnern statt der Fotoauswahl
  const files = h('input', { type: 'file', style: { display: 'none' } });
  const body = h('div');
  put(el, h('h1', {}, 'Windelfoto hochladen'), cam, pick, files,
    h('div', { class: 'card' },
      h('p', {}, 'So wird das Foto gut: ganze Windel im Bild, senkrecht von oben, gleichmäßiges Licht ohne harte Schatten, höchste Auflösung der Kamera, JPEG-Format.'),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn primary', onclick: () => cam.click() }, '📷 Foto aufnehmen'),
        h('button', { class: 'btn', onclick: () => pick.click() }, '🖼 Aus Galerie'),
        h('button', { class: 'btn', onclick: () => files.click() }, '📁 Aus Ordner'))),
    body);
  let cleanupFn = null;
  const onFile = async (file) => {
    if (!file) return;
    body.innerHTML = ''; if (cleanupFn) cleanupFn();
    try {
      const buf = await file.arrayBuffer();
      const exif = readExif(buf);
      const { img, url } = await loadImage(file);
      const W = img.naturalWidth, H = img.naturalHeight;
      const seed = seedFor(file.name, exif, W, H);
      const last = remembered();
      const init = {
        file_name: file.name, colony: '', site: last.site || '',
        inserted_at: null, removed_at: exif.taken ? exif.taken.toISOString() : null,
        windel_w_mm: seed ? seed.windel_w_mm : (last.windel_w_mm || ''), windel_l_mm: seed ? (seed.windel_l_mm || '') : (last.windel_l_mm || ''),
        width_dir: seed ? seed.width_dir : (last.width_dir || 'senkrecht'),
        roi: seed ? seed.roi : roiFromImage(img),
        taken_at: exif.taken ? exif.taken.toISOString() : null, device: exif.device || null,
      };
      cleanupFn = imageForm(body, {
        img, url, W, H, init, seed, isNew: true, submitLabel: 'Kandidaten suchen und speichern',
        onSubmit: async (vals, progress, exclude) => {
          const estModel = latestModel();
          const cands = await runDetection(img, vals.roi, vals.px_per_mm, progress, exclude);
          progress('Speichere Foto …');
          const thumb = await makeThumb(img);
          const premarks = seed && seed.premarks ? seed.premarks : [];
          const rec = await state.store.createImage({
            ...vals, width: W, height: H, est_model_uid: estModel ? estModel.uid : null,
            candidates: cands, n_candidates: cands.list.length,
            annotations: premarks.length ? { points: [], suggestions: premarks } : null,
          }, file, thumb);
          remember({ site: vals.site, windel_w_mm: vals.windel_w_mm, windel_l_mm: vals.windel_l_mm, width_dir: vals.width_dir });
          await refreshModels();
          const lm = latestModel();
          const cnt = lm ? countWithModel(lm.model, { candidates: cands }) : null;
          body.innerHTML = '';
          put(body, h('div', { class: 'card ok' },
            h('h2', {}, 'Gespeichert'),
            h('p', {}, `Schätzung der App${lm ? ` (Modell v${lm.nr})` : ''}: `, h('b', {}, cnt ?? '–'), ' Milben.'),
            h('p', { class: 'muted' }, `${cands.list.length} verdächtige Flecken gefunden${premarks.length ? ` · ${premarks.length} Vorschläge aus dem Schrauben-Foto übernommen` : ''}. Beim Prüfen siehst du, wo die App richtig lag.`),
            h('div', { class: 'row gap wrap' },
              h('a', { class: 'btn primary', href: `#/pruefen/${rec.id}` }, 'Jetzt prüfen'),
              h('button', { class: 'btn', onclick: () => { body.innerHTML = ''; pick.click(); } }, 'Weiteres Foto'))));
        },
      });
    } catch (e) { console.error(e); put(body, h('div', { class: 'card error' }, e.message)); }
  };
  cam.onchange = () => onFile(cam.files[0]);
  pick.onchange = () => onFile(pick.files[0]);
  files.onchange = () => {
    const f = files.files[0];
    if (f && !/\.(jpe?g)$/i.test(f.name) && !/jpeg/.test(f.type)) { toast('Bitte ein JPEG-Foto wählen (.jpg).', 'warn', 5000); return; }
    onFile(f);
  };
  return () => { if (cleanupFn) cleanupFn(); };
}

// --- Bestehendes Foto bearbeiten ------------------------------------------------------
export async function editView(el, id) {
  const rec = await state.store.getImage(id);
  const blob = await state.store.getBlob(rec.file_path);
  const { img, url } = await loadImage(blob);
  put(el, h('a', { href: `#/bild/${id}`, class: 'back' }, '‹ zurück'), h('h1', {}, 'Angaben ändern'));
  const body = h('div'); put(el, body);
  return imageForm(body, {
    img, url, W: rec.width, H: rec.height, init: rec, isNew: false, submitLabel: 'Speichern',
    onSubmit: async (vals, progress, exclude) => {
      const patch = { ...vals };
      const geomChanged = JSON.stringify(vals.roi) !== JSON.stringify(rec.roi) || Math.abs(vals.px_per_mm - rec.px_per_mm) > 1e-6;
      if (geomChanged) {
        const cands = await runDetection(img, vals.roi, vals.px_per_mm, progress, exclude);
        patch.candidates = cands; patch.n_candidates = cands.list.length;
      }
      progress('Speichere …');
      await state.store.updateImage(id, patch, rec.updated_at);
      toast(geomChanged ? 'Gespeichert und Kandidaten neu berechnet' : 'Gespeichert', 'ok');
      location.hash = `#/bild/${id}`;
    },
  });
}

function roiFromImage(img) {
  const s = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return autoRoi(d).map(([x, y]) => [Math.round(x / s), Math.round(y / s)]);
}

// Maßband im Foto suchen (auf einer verkleinerten Fassung), Ergebnis in Originalpixeln
export async function findRuler(img) {
  const W = img.naturalWidth, H = img.naturalHeight, s = Math.min(1, Math.sqrt(RULER_PIXELS / (W * H)));
  const w = Math.round(W * s), hh = Math.round(H * s);
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, w, hh);
  const data = ctx.getImageData(0, 0, w, hh);
  c.width = c.height = 1;
  await new Promise(r => setTimeout(r, 20));
  const r = detectRuler(data);
  if (!r) return null;
  const k = 1 / s;
  return { ...r, a: r.a * k, t0: r.t0 * k, t1: r.t1 * k, period: r.period * k, periodAxis: r.periodAxis * k, phase: r.phase * k,
    extent: { minus: r.extent.minus * k, plus: r.extent.plus * k }, bandPx: r.bandPx * k, width: W, height: H };
}

// Kandidatensuche im Web Worker. exclude: Polygone (Originalpixel), in denen nicht gezählt wird (Maßband)
export async function runDetection(img, roi, ppm, progress, exclude = null) {
  const scale = Math.min(1, MAX_PPM / ppm, Math.sqrt(MAX_PIXELS / (img.naturalWidth * img.naturalHeight)));
  const w = Math.round(img.naturalWidth * scale), hh = Math.round(img.naturalHeight * scale);
  progress('Bild wird vorbereitet …');
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, hh);
  const data = ctx.getImageData(0, 0, w, hh);
  c.width = c.height = 1; // Speicher freigeben
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  try {
    const res = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => {
        if (e.data.progress !== undefined) progress(`Suche Milben-Kandidaten … ${Math.round(e.data.progress * 100)} %`);
        else if (e.data.error) reject(new Error(e.data.error));
        else resolve(e.data.result);
      };
      worker.onerror = (e) => reject(new Error(e.message || 'Fehler in der Kandidatensuche'));
      worker.postMessage({ width: w, height: hh, buffer: data.data.buffer, ppm: ppm * scale, roi: roi.map(([x, y]) => [x * scale, y * scale]) }, [data.data.buffer]);
    });
    let list = res.candidates;
    if (exclude && exclude.length) list = list.filter(c => !exclude.some(poly => pointInPoly(c.x / scale, c.y / scale, poly)));
    return { gen: res.gen, scale, list, ...(exclude && exclude.length ? { exclude } : {}) };
  } finally { worker.terminate(); }
}

// --- Formular mit Ecken-Editor ---------------------------------------------------------
function imageForm(el, { img, url, W, H, init, seed, isNew, submitLabel, onSubmit }) {
  let roi = (init.roi || [[0, 0], [W, 0], [W, H], [0, H]]).map(p => [...p]);
  const inp = (attrs) => h('input', attrs);
  const f = {
    colony: inp({ type: 'text', value: init.colony || '', placeholder: 'z. B. 7' }),
    site: inp({ type: 'text', value: init.site || '', placeholder: 'z. B. Garten' }),
    ins: inp({ type: 'datetime-local', value: toLocalInput(init.inserted_at) }),
    rem: inp({ type: 'datetime-local', value: toLocalInput(init.removed_at) }),
    ww: inp({ type: 'number', step: '1', min: '50', value: init.windel_w_mm || '', placeholder: 'z. B. 445' }),
    wl: inp({ type: 'number', step: '1', min: '50', value: init.windel_l_mm || '', placeholder: 'optional' }),
    note: inp({ type: 'text', value: init.note || '', placeholder: 'optional' }),
  };
  const dir = h('select', {}, h('option', { value: 'senkrecht' }, 'von oben nach unten'), h('option', { value: 'waagrecht' }, 'von links nach rechts'));
  dir.value = init.width_dir || 'senkrecht';
  const last = remembered();
  const method = h('select', {},
    h('option', { value: 'auto' }, 'Maßband im Bild (automatisch erkennen)'),
    h('option', { value: 'kante' }, 'Fotobreite (am Maßband abgelesen)'),
    h('option', { value: 'band' }, 'Maßband im Bild (zwei Marken antippen)'),
    h('option', { value: 'windel' }, 'Windelbreite (beide Kanten im Bild)'));
  method.value = init.scale_ref ? (init.scale_ref.auto ? 'auto' : init.scale_ref.edge ? 'kante' : 'band') : (seed ? 'windel' : (isNew ? (last.method || 'auto') : 'windel'));
  // automatische Maßband-Erkennung
  let ruler = null, rulerState = 'idle'; // idle | busy | ok | fail
  const step = h('select', {}, h('option', { value: '1' }, '1 mm'), h('option', { value: '0.5' }, '0,5 mm'));
  step.value = String((init.scale_ref && init.scale_ref.step_mm) || last.tick_mm || 1);
  const autoBox = h('div'), autoMsg = h('p', { class: 'small' });
  const ppmAuto = () => (ruler ? ruler.period / +step.value : null);
  const stepLabels = () => {
    for (const o of step.options) {
      if (!ruler) { o.textContent = o.value === '1' ? '1 mm' : '0,5 mm'; continue; }
      const p = ruler.period / +o.value;
      o.textContent = `${o.value === '1' ? '1 mm' : '0,5 mm'} → ${p.toFixed(1).replace('.', ',')} px/mm, Foto ${(Math.min(W, H) / p / 10).toFixed(1).replace('.', ',')} × ${(Math.max(W, H) / p / 10).toFixed(1).replace('.', ',')} cm`;
    }
  };
  const runRuler = async () => {
    if (rulerState !== 'idle') return;
    rulerState = 'busy'; autoMsg.textContent = 'Suche Maßband …'; autoMsg.className = 'small muted';
    try { ruler = await findRuler(img); } catch (e) { console.error(e); ruler = null; }
    rulerState = ruler ? 'ok' : 'fail';
    autoMsg.textContent = ruler
      ? `Maßband gefunden (Strichabstand ${ruler.period.toFixed(2).replace('.', ',')} Pixel, Deutlichkeit ${ruler.score}). Prüfe den grünen Kontrollbalken: hineinzoomen, die grünen Striche müssen über die ganze Länge auf den Strichen des Maßbands liegen, und der Balken muss so lang sein wie angegeben. Wenn nicht, den anderen Strichabstand wählen. Rot schraffiert: Maßband, dort wird nicht gezählt.`
      : 'Kein Maßband erkannt. Bitte „Maßband im Bild (zwei Marken antippen)“ wählen.';
    autoMsg.className = 'small ' + (ruler ? 'muted' : 'warn');
    stepLabels(); updateInfo(); zv.redraw();
  };
  const edge = h('select', {}, h('option', { value: 'kurz' }, `kurze Seite (${Math.min(W, H)} px)`), h('option', { value: 'lang' }, `lange Seite (${Math.max(W, H)} px)`));
  edge.value = (init.scale_ref && init.scale_ref.edge) || last.edge || 'kurz';
  const em = inp({ type: 'number', step: '1', min: '20', value: (init.scale_ref && init.scale_ref.edge && init.scale_ref.mm) || last.edge_mm || 150, placeholder: 'z. B. 150' });
  const kanteBox = h('div');
  let ref = init.scale_ref && init.scale_ref.pts ? init.scale_ref.pts.map(p => [...p]) : [[Math.round(W * 0.3), Math.round(H * 0.5)], [Math.round(W * 0.7), Math.round(H * 0.5)]];
  const rl = inp({ type: 'number', step: '1', min: '10', value: (init.scale_ref && init.scale_ref.mm) || last.ref_mm || 200, placeholder: 'z. B. 200' });
  const override = h('input', { type: 'checkbox' });
  const overrideRow = h('label', { class: 'check small' }, override, ` Trotzdem hochladen (unter der Mindestauflösung von ${MIN_PPM} px/mm)`);
  const windelBox = h('div'), bandBox = h('div');
  const scaleInfo = h('div', { class: 'scaleinfo' });
  const days = h('span', { class: 'muted' });
  const ppmNow = () => method.value === 'auto' ? ppmAuto() : method.value === 'kante'
    ? (+em.value > 0 ? (edge.value === 'lang' ? Math.max(W, H) : Math.min(W, H)) / +em.value : null)
    : method.value === 'band'
    ? (+rl.value > 0 ? Math.hypot(ref[0][0] - ref[1][0], ref[0][1] - ref[1][1]) / +rl.value : null)
    : pxPerMmFromRoi(roi, +f.ww.value, +f.wl.value, dir.value);
  const updateInfo = () => {
    const p = ppmNow();
    scaleInfo.textContent = `Foto: ${W} × ${H} px (${(W * H / 1e6).toFixed(1).replace('.', ',')} MP) · ` + (p ? `Maßstab: ${p.toFixed(2)} Pixel pro mm (eine Milbe ≈ ${(1.6 * p).toFixed(0)} Pixel breit)` : method.value === 'auto' ? (rulerState === 'fail' ? 'Maßstab: kein Maßband erkannt' : 'Maßstab: Maßband wird gesucht …') : 'Maßstab: bitte die Windelbreite eintragen');
    const low = p && p < MIN_PPM && !seed;
    scaleInfo.className = 'scaleinfo ' + (p && p >= 3 && !low ? 'ok' : 'warn');
    if (low) scaleInfo.textContent += ` · unter der Mindestauflösung von ${MIN_PPM} px/mm: näher heran, Teilfoto mit Maßband oder 50-MP-Modus`;
    overrideRow.style.display = low ? '' : 'none';
    windelBox.style.display = method.value === 'windel' ? '' : 'none';
    kanteBox.style.display = method.value === 'kante' ? '' : 'none';
    bandBox.style.display = method.value === 'band' ? '' : 'none';
    autoBox.style.display = method.value === 'auto' ? '' : 'none';
    const d = f.ins.value && f.rem.value ? (new Date(f.rem.value) - new Date(f.ins.value)) / 864e5 : null;
    days.textContent = d ? `= ${d.toFixed(1)} Tage eingelegt` : '';
  };
  Object.values(f).forEach(x => x.addEventListener('input', updateInfo)); rl.addEventListener('input', updateInfo); em.addEventListener('input', updateInfo); edge.onchange = updateInfo;
  step.onchange = () => { updateInfo(); zv.redraw(); };
  dir.onchange = () => { updateInfo(); zv.redraw(); };
  method.onchange = () => {
    // Bei Fotobreite: Zählfläche zunächst das ganze Foto (Teilaufnahme der Windel)
    if ((method.value === 'kante' || method.value === 'auto') && isNew && !seed) roi = [[0, 0], [W, 0], [W, H], [0, H]];
    if (method.value === 'auto') runRuler();
    updateInfo(); zv.redraw();
  };
  if ((method.value === 'kante' || method.value === 'auto') && isNew && !seed) roi = [[0, 0], [W, 0], [W, H], [0, H]];

  const viewer = h('div', { class: 'viewer roi-editor' });
  const status = h('div', { class: 'progress muted' });
  const btn = h('button', { class: 'btn primary big' }, submitLabel);
  put(el, 
    h('div', { class: 'card' },
      h('p', { class: 'muted small' }, `Aufnahme: ${fmtDateTime(init.taken_at)}${init.device ? ` · ${init.device}` : ''}`),
      seed ? h('p', { class: 'hint small' }, `Startdaten für dieses Foto gefunden: Ecken und Maßstab${seed.premarks && seed.premarks.length ? ` sowie ${seed.premarks.length} Vormarkierungen aus dem Schrauben-Foto` : ''} werden übernommen.`) : null,
      h('div', { class: 'grid2' }, h('label', {}, 'Volk', f.colony), h('label', {}, 'Standort', f.site)),
      h('div', { class: 'grid2' }, h('label', {}, 'Windel eingelegt', f.ins), h('label', {}, 'Windel entnommen', f.rem)),
      days),
    h('div', { class: 'card' },
      h('h2', {}, 'Zählfläche und Maßstab'),
      h('label', {}, 'Maßstab bestimmen über', method),
      h('p', { class: 'muted small' }, 'Gelbe Punkte: Ecken der Fläche, in der gezählt wird (Windel oder sichtbarer Teil davon). Zoomen mit zwei Fingern. Ist die Windel abgeschnitten, setz die Punkte dort an den Bildrand.'),
      viewer,
      put(autoBox,
        h('p', { class: 'muted small' }, 'Leg ein Maßband oder Lineal flach und gerade (waagrecht oder senkrecht) ins Bild, möglichst über die ganze Breite. Gezählt wird im ganzen Foto außer auf dem Maßband, oder du ziehst die gelben Punkte enger.'),
        h('label', {}, 'Abstand der feinsten Striche', step),
        autoMsg),
      put(windelBox,
        h('p', { class: 'muted small' }, 'Die Kanten in Breitenrichtung (gestrichelt) müssen ganz im Bild sein.'),
        h('div', { class: 'grid2' }, h('label', {}, 'Windelbreite in Rähmchenrichtung (mm)', f.ww), h('label', {}, 'Windellänge (mm, falls ganz im Bild)', f.wl)),
        h('label', {}, 'Die Breite (Rähmchenrichtung) verläuft im Foto', dir)),
      put(kanteBox,
        h('p', { class: 'muted small' }, 'Lies am Maßband ab, wie breit der Bildausschnitt an einer Fotokante ist, und trag es hier ein. Gezählt wird im ganzen Foto, außer du ziehst die gelben Punkte enger.'),
        h('div', { class: 'grid2' }, h('label', {}, 'Abgelesene Kante', edge), h('label', {}, 'Länge dieser Kante (mm)', em))),
      put(bandBox,
        h('p', { class: 'muted small' }, 'Blaue Punkte A und B auf zwei Marken des Maßbands ziehen (weit auseinander, z. B. 0 und 20 cm; dafür hineinzoomen) und den Abstand eintragen. Das Maßband muss flach auf der Windel liegen.'),
        h('label', {}, 'Abstand A-B (mm)', rl)),
      scaleInfo,
      overrideRow,
      h('label', {}, 'Notiz', f.note)),
    btn, status);
  updateInfo();

  const zv = new ZoomView(viewer, {
    src: url, width: W, height: H,
    renderOverlay: (svg, s) => {
      svg.append(svgEl('polygon', { points: roi.map(p => p.join(',')).join(' '), class: 'roi edit' }));
      if (method.value === 'auto' && ruler) {
        svg.append(svgEl('polygon', { points: rulerPolygon(ruler, 2 * ppmAuto()).map(p => p.join(',')).join(' '), class: 'ruler-zone' }));
        const ppm = ppmAuto(), lenMm = Math.max(10, Math.min(50, Math.floor((ruler.t1 - ruler.t0) / ppm * 0.6 / 10) * 10));
        const ticks = rulerTicks(ruler, ppm, lenMm, 0.2);
        const n = Math.hypot(1, ruler.b), dir = ruler.orient === 'h' ? [-ruler.b / n, 1 / n] : [1 / n, -ruler.b / n];
        const side = ruler.extent.plus > ruler.extent.minus ? -1 : 1; // Seite der Windel
        ticks.forEach(([x, y], i) => {
          const L = (i % 10 === 0 ? 3.5 : i % 5 === 0 ? 2.5 : 1.6) * ppm;
          svg.append(svgEl('line', { x1: x - dir[0] * L * 0.5, y1: y - dir[1] * L * 0.5, x2: x + dir[0] * L * 0.5, y2: y + dir[1] * L * 0.5, class: 'ruler-tick' }));
        });
        const [ax, ay] = ticks[0], [bx, by] = ticks[ticks.length - 1], off = side * 3 * ppm;
        svg.append(svgEl('line', { x1: ax + dir[0] * off, y1: ay + dir[1] * off, x2: bx + dir[0] * off, y2: by + dir[1] * off, class: 'ruler-bar' }));
        const t = svgEl('text', { x: (ax + bx) / 2 + dir[0] * off * 2.2, y: (ay + by) / 2 + dir[1] * off * 2.2, class: 'ruler-label', 'font-size': Math.max(22 / s, 4 * ppm), 'text-anchor': 'middle', 'dominant-baseline': 'middle' });
        t.textContent = `${lenMm / 10} cm`; svg.append(t);
      } else if (method.value === 'band') {
        svg.append(svgEl('line', { x1: ref[0][0], y1: ref[0][1], x2: ref[1][0], y2: ref[1][1], class: 'ref-line' }));
        ref.forEach((p, i) => {
          svg.append(svgEl('circle', { cx: p[0], cy: p[1], r: 14 / s, class: 'handle ref', 'data-handle': 'r' + i }));
          const t = svgEl('text', { x: p[0] + 18 / s, y: p[1] - 18 / s, class: 'ref-label', 'font-size': 22 / s }); t.textContent = i ? 'B' : 'A'; svg.append(t);
        });
      } else {
        const pairs = dir.value === 'waagrecht' ? [[0, 1], [3, 2]] : [[0, 3], [1, 2]];
        for (const [a, b] of pairs) svg.append(svgEl('line', { x1: roi[a][0], y1: roi[a][1], x2: roi[b][0], y2: roi[b][1], class: 'roi-width' }));
      }
      roi.forEach((p, i) => svg.append(svgEl('circle', { cx: p[0], cy: p[1], r: 16 / s, class: 'handle', 'data-handle': i })));
    },
    onHandleDrag: (id, x, y) => {
      if (String(id).startsWith('r')) ref[+String(id).slice(1)] = [Math.round(x), Math.round(y)];
      else roi[+id] = [Math.round(x), Math.round(y)];
      updateInfo();
    },
  });
  if (method.value === 'auto') runRuler();

  btn.onclick = async () => {
    const ppm = ppmNow();
    if (!ppm || ppm < 2 || ppm > 80) { toast('Der Maßstab fehlt oder ist unplausibel. Bitte Windelmaß bzw. Maßband-Punkte prüfen.', 'warn', 5000); return; }
    if (ppm < MIN_PPM && !seed && !override.checked) { toast(`Auflösung ${ppm.toFixed(1)} px/mm liegt unter der Mindestauflösung von ${MIN_PPM} px/mm.`, 'warn', 6000); return; }
    if (isNew) remember({ method: method.value, ref_mm: +rl.value || undefined, edge: edge.value, edge_mm: +em.value || undefined, tick_mm: +step.value });
    const exclude = method.value === 'auto' && ruler ? [rulerPolygon(ruler, 2 * ppm).map(p => p.map(Math.round))] : null;
    btn.disabled = true;
    const progress = (t) => { status.textContent = t; };
    try {
      await onSubmit({
        file_name: init.file_name, taken_at: init.taken_at, device: init.device,
        colony: f.colony.value.trim() || null, site: f.site.value.trim() || null,
        inserted_at: fromLocalInput(f.ins.value), removed_at: fromLocalInput(f.rem.value),
        windel_w_mm: f.ww.value ? +f.ww.value : null, windel_l_mm: f.wl.value ? +f.wl.value : null, width_dir: dir.value,
        roi, px_per_mm: Math.round(ppm * 1e4) / 1e4,
        scale_source: method.value === 'auto' ? `Maßband automatisch (Striche ${step.value.replace('.', ',')} mm)` : method.value === 'kante' ? `Fotokante ${em.value} mm` : method.value === 'band' ? 'Maßband' : f.wl.value ? 'Windelbreite und -länge' : 'Windelbreite',
        scale_ref: method.value === 'auto' ? { auto: true, step_mm: +step.value, period_px: Math.round(ruler.period * 1e4) / 1e4, score: ruler.score, exclude: exclude[0] }
          : method.value === 'kante' ? { edge: edge.value, mm: +em.value } : method.value === 'band' ? { pts: ref, mm: +rl.value } : null,
        note: f.note.value.trim() || null,
      }, progress, exclude);
    } catch (e) { console.error(e); toast(e.message, 'error', 7000); status.textContent = ''; btn.disabled = false; }
  };
  return () => { zv.destroy(); URL.revokeObjectURL(url); };
}
