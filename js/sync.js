// Datenaustausch zwischen Geräten über Dateien (z. B. in einem freigegebenen pCloud-Ordner).
// Export: eine ZIP-Datei mit data.json und den Fotos. Import: führt zusammen statt zu überschreiben.
//   - Bilder: über ihre Kennung (UUID); es gilt die Fassung mit dem neueren Änderungszeitpunkt
//   - gelöschte Bilder: Löschvermerke werden mit übertragen
//   - Modelle: über ihre uid; fehlende werden ergänzt
//   - Personen: über ihre Kennung; das zuletzt geänderte Kürzel gilt
import { makeZip, readZip } from './zip.js';

const FORMAT = 'varroa-kalibrierung';

const ext = (blob, fallback) => (/png/.test(blob.type) ? 'png' : /jpe?g/.test(blob.type) ? 'jpg' : fallback);

// Lokale Modellnummer (est_model) in die geräteübergreifende uid übersetzen
function portableAnnotations(ann, models) {
  if (!ann) return ann;
  const out = { ...ann };
  if (out.est_model && !out.est_model_uid) { const m = models.find(x => x.id === out.est_model); if (m) out.est_model_uid = m.uid; }
  if (out.ranker && !out.ranker_uid) { const m = models.find(x => x.id === out.ranker); if (m) out.ranker_uid = m.uid; }
  delete out.est_model; delete out.ranker;
  return out;
}

/**
 * Erstellt die Exportdatei.
 * onlyChanges: nur Bilder und Modelle, die seit dem letzten Export geändert wurden (mit Fotos).
 * Rückgabe: { blob, name, counts }
 */
export async function exportZip(store, { onlyChanges = false, onProgress = () => {} } = {}) {
  const since = onlyChanges ? await store.getMeta('lastExport') : null;
  const now = new Date().toISOString();
  const [allImgs, models, members, deleted] = await Promise.all([store.rawImages(), store.listModels(), store.listMembers(), store.getMeta('deleted')]);
  const imgs = since ? allImgs.filter(i => i.updated_at > since) : allImgs;
  const mods = since ? models.filter(m => m.created_at > since) : models;
  const me = store.session();
  const files = {}, entries = [];
  for (const r of imgs) {
    const f = {};
    try { const b = await store.getBlob(r.file_path); f.original = `fotos/${r.id}.${ext(b, 'jpg')}`; entries.push({ name: f.original, data: b }); } catch { /* Foto fehlt */ }
    try { const b = await store.getBlob(r.thumb_path); f.thumb = `vorschau/${r.id}.${ext(b, 'jpg')}`; entries.push({ name: f.thumb, data: b }); } catch { /* egal */ }
    files[r.id] = f;
  }
  const data = {
    format: FORMAT, version: 1, exported_at: now, since: since || null,
    exported_by: me ? { id: me.id, kuerzel: me.kuerzel } : null,
    members: members.map(({ id, kuerzel, updated_at }) => ({ id, kuerzel, updated_at })),
    deleted: deleted || {},
    models: mods.map(({ id, ...m }) => m),
    images: imgs.map(({ file_path, thumb_path, ...r }) => ({ ...r, annotations: portableAnnotations(r.annotations, models) })),
    files,
  };
  entries.unshift({ name: 'data.json', data: JSON.stringify(data) });
  const blob = await makeZip(entries, onProgress);
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}`;
  const name = `varroa_${(me && me.kuerzel || 'export').replace(/[^\w-]+/g, '')}_${stamp}${since ? '_aenderungen' : ''}.zip`;
  return { blob, name, counts: { images: imgs.length, models: mods.length }, at: now };
}

export async function markExported(store, at) { await store.setMeta('lastExport', at); }

/**
 * Führt eine oder mehrere Exportdateien zusammen.
 * Rückgabe: Bericht { files, added, updated, kept, same, removed, missing, models, members, reviewedChanged, errors[] }
 */
export async function importFiles(store, fileList, onProgress = () => {}) {
  const rep = { files: 0, added: 0, updated: 0, kept: 0, same: 0, removed: 0, missing: 0, models: 0, members: 0, reviewedChanged: 0, errors: [], from: [] };
  // ältere Dateien zuerst, damit der Bericht zur zeitlichen Reihenfolge passt
  const bundles = [];
  for (const f of fileList) {
    try {
      const zip = await readZip(f);
      const dj = zip.get('data.json');
      if (!dj) throw new Error('data.json fehlt');
      const data = JSON.parse(await dj.text());
      if (data.format !== FORMAT) throw new Error('keine Exportdatei der Varroa-Kalibrierung');
      bundles.push({ f, zip, data });
    } catch (e) { rep.errors.push(`${f.name}: ${e.message}`); }
  }
  bundles.sort((a, b) => (a.data.exported_at < b.data.exported_at ? -1 : 1));
  const me = store.session();

  for (const { f, zip, data } of bundles) {
    rep.files++;
    if (data.exported_by) rep.from.push(data.exported_by.kuerzel);
    // Personen
    for (const m of data.members || []) {
      const before = (await store.listMembers()).find(x => x.id === m.id);
      if (me && m.id === me.id) continue; // eigenes Kürzel bestimmt dieses Gerät
      await store.saveMember(m);
      if (!before) rep.members++;
    }
    // Löschvermerke
    const del = (await store.getMeta('deleted')) || {};
    let delChanged = false;
    for (const [id, at] of Object.entries(data.deleted || {})) if (!del[id]) { del[id] = at; delChanged = true; }
    if (delChanged) await store.setMeta('deleted', del);
    const local = new Map((await store.rawImages()).map(r => [r.id, r]));
    for (const id of Object.keys(del)) {
      const r = local.get(id);
      if (r) { await store.removeImageRaw(r); local.delete(id); rep.removed++; }
    }
    // Modelle
    const haveUids = new Set((await store.listModels()).map(m => m.uid));
    for (const m of data.models || []) {
      if (!m.uid || haveUids.has(m.uid)) continue;
      await store.addModelRaw(m); haveUids.add(m.uid); rep.models++;
    }
    // Bilder
    const imgs = data.images || [];
    for (let i = 0; i < imgs.length; i++) {
      onProgress(`${f.name}: Bild ${i + 1} von ${imgs.length}`);
      const inc = imgs[i];
      if (del[inc.id]) continue;
      const cur = local.get(inc.id);
      const row = { ...inc, file_path: `${inc.id}/original`, thumb_path: `${inc.id}/thumb` };
      if (cur) {
        if (cur.updated_at === inc.updated_at) { rep.same++; continue; }
        if (cur.updated_at > inc.updated_at) { rep.kept++; continue; }
        await store.putImageRaw({ ...row, file_path: cur.file_path, thumb_path: cur.thumb_path });
        rep.updated++;
        if (inc.status === 'bestaetigt' || cur.status === 'bestaetigt') rep.reviewedChanged++;
      } else {
        const fl = (data.files || {})[inc.id] || {};
        const orig = fl.original && zip.get(fl.original), th = fl.thumb && zip.get(fl.thumb);
        if (!orig) { rep.missing++; continue; }
        await store.putBlob(row.file_path, await orig.blob());
        if (th) await store.putBlob(row.thumb_path, await th.blob());
        await store.putImageRaw(row);
        rep.added++;
        if (inc.status === 'bestaetigt') rep.reviewedChanged++;
      }
      local.set(inc.id, row);
    }
  }
  if (rep.files) await store.setMeta('lastImport', { at: new Date().toISOString(), from: rep.from });
  return rep;
}
