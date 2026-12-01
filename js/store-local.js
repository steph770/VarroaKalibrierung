// Lokaler Speicher (IndexedDB): Fotos, Prüfungen und Modelle liegen im Browser dieses Geräts.
// Jede Person hat volle Rechte. Der Austausch mit anderen läuft über Export-/Import-Dateien (sync.js),
// deshalb haben Personen und Modelle weltweit eindeutige Kennungen (UUID).

const DB = 'varroa-kalibrierung', VER = 1;
const uuid = () => crypto.randomUUID();

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export class LocalStore {
  constructor() { this.mode = 'local'; this.db = null; this.me = null; }

  async init() {
    this.db = await new Promise((res, rej) => {
      const o = indexedDB.open(DB, VER);
      o.onupgradeneeded = () => {
        const db = o.result;
        db.createObjectStore('images', { keyPath: 'id' });
        db.createObjectStore('blobs');
        db.createObjectStore('models', { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('meta');
      };
      o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error);
    });
    this.me = await this.get('meta', 'me');
    await this.migrate();
  }

  // Ältere lokale Daten: Person 'lokal' bekommt eine UUID, Modelle eine uid
  async migrate() {
    if (this.me && this.me.id === 'lokal') {
      const old = this.me.id, id = uuid();
      const fix = v => (v === old ? id : v);
      for (const r of await this.all('images')) {
        const a = r.annotations;
        await this.put('images', {
          ...r, created_by: fix(r.created_by), reviewed_by: fix(r.reviewed_by), confirmed_by: fix(r.confirmed_by),
          annotations: a ? { ...a, by: fix(a.by), lock: a.lock ? { ...a.lock, by: fix(a.lock.by) } : a.lock, history: (a.history || []).map(x => ({ ...x, by: fix(x.by) })) } : a,
        });
      }
      for (const m of await this.all('models')) await this.put('models', { ...m, created_by: fix(m.created_by) });
      this.me = { ...this.me, id };
      await this.put('meta', this.me, 'me');
    }
    for (const m of await this.all('models')) if (!m.uid) await this.put('models', { ...m, uid: uuid() });
    if (this.me) {
      if (!(await this.getMeta('my_id'))) await this.setMeta('my_id', this.me.id);
      if (!((await this.getMeta('members')) || []).some(m => m.id === this.me.id)) await this.saveMember(this.me);
    }
  }

  getMeta(key) { return this.get('meta', key); }
  setMeta(key, val) { return this.put('meta', val, key); }

  async saveMember(m) {
    const list = (await this.getMeta('members')) || [];
    const i = list.findIndex(x => x.id === m.id), row = { id: m.id, kuerzel: m.kuerzel, updated_at: m.updated_at || new Date().toISOString() };
    if (i < 0) list.push(row); else if (!list[i].updated_at || row.updated_at >= list[i].updated_at) list[i] = row;
    await this.setMeta('members', list);
  }

  tx(store, mode = 'readonly') { return this.db.transaction(store, mode).objectStore(store); }
  get(store, key) { return req(this.tx(store).get(key)); }
  put(store, val, key) { return req(this.tx(store, 'readwrite').put(val, key)); }
  all(store) { return req(this.tx(store).getAll()); }

  session() { return this.me; }

  async join(_code, kuerzel) {
    // Die Kennung bleibt beim Ändern des Kürzels erhalten
    const id = (this.me && this.me.id) || (await this.getMeta('my_id')) || uuid();
    await this.setMeta('my_id', id);
    this.me = { id, kuerzel: kuerzel.trim() || 'Ich', role: 'admin' };
    await this.put('meta', this.me, 'me');
    await this.saveMember({ ...this.me, updated_at: new Date().toISOString() });
    return this.me;
  }

  // Abmelden vergisst nur das Kürzel; die Kennung bleibt für die Zuordnung der Prüfungen erhalten
  async leave() { this.me = null; await req(this.tx('meta', 'readwrite').delete('me')); }

  async listMembers() {
    const list = (await this.getMeta('members')) || [];
    return list.map(m => ({ ...m, role: 'admin', joined_at: null }));
  }

  async listImages() {
    const all = await this.all('images');
    return all.map(({ candidates, annotations, ...rest }) => rest).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }

  async listImagesFull(filter = {}) {
    const all = await this.all('images');
    return filter.status ? all.filter(i => i.status === filter.status) : all;
  }

  async getImage(id) {
    const r = await this.get('images', id);
    if (!r) throw new Error('Bild nicht gefunden');
    return r;
  }

  async createImage(rec, original, thumb) {
    const id = crypto.randomUUID(), now = new Date().toISOString();
    const row = { ...rec, id, file_path: `${id}/original`, thumb_path: `${id}/thumb`, created_by: this.me.id, created_at: now, updated_at: now, status: 'neu' };
    await this.put('blobs', original, row.file_path);
    await this.put('blobs', thumb, row.thumb_path);
    await this.put('images', row);
    const { candidates, annotations, ...light } = row;
    return light;
  }

  async updateImage(id, patch, expectedUpdatedAt) {
    const cur = await this.getImage(id);
    if (expectedUpdatedAt && cur.updated_at !== expectedUpdatedAt) throw new Error('Das Bild wurde inzwischen geändert. Bitte neu laden.');
    const row = { ...cur, ...patch, updated_at: new Date().toISOString() };
    await this.put('images', row);
    return row;
  }

  async deleteImage(rec) {
    const t = this.db.transaction(['images', 'blobs'], 'readwrite');
    t.objectStore('images').delete(rec.id);
    t.objectStore('blobs').delete(rec.file_path);
    t.objectStore('blobs').delete(rec.thumb_path);
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
    // Löschvermerk, damit ein späterer Import das Bild nicht wieder anlegt
    const del = (await this.getMeta('deleted')) || {};
    del[rec.id] = new Date().toISOString();
    await this.setMeta('deleted', del);
  }

  // --- Rohzugriff für Export/Import (sync.js) ---
  rawImages() { return this.all('images'); }
  putImageRaw(row) { return this.put('images', row); }
  putBlob(path, blob) { return this.put('blobs', blob, path); }
  async hasBlob(path) { return !!(await req(this.tx('blobs').getKey(path))); }
  async removeImageRaw(rec) {
    const t = this.db.transaction(['images', 'blobs'], 'readwrite');
    t.objectStore('images').delete(rec.id);
    t.objectStore('blobs').delete(rec.file_path);
    t.objectStore('blobs').delete(rec.thumb_path);
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); });
  }
  async addModelRaw(row) { const { id, ...r } = row; return req(this.tx('models', 'readwrite').add(r)); }

  async getBlob(path) {
    const b = await this.get('blobs', path);
    if (!b) throw new Error('Foto nicht gefunden');
    return b;
  }

  // Reihenfolge nach Erstellungszeit, damit Modelle beider Geräte richtig einsortiert werden
  async listModels() {
    return (await this.all('models')).sort((a, b) => (a.created_at === b.created_at ? a.id - b.id : a.created_at < b.created_at ? -1 : 1));
  }

  async createModel(m) {
    const row = { ...m, uid: m.uid || uuid(), created_at: new Date().toISOString(), created_by: this.me.id };
    const id = await req(this.tx('models', 'readwrite').add(row));
    return { ...row, id };
  }
}
