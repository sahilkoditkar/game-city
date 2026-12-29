// Saves live in IndexedDB; settings in localStorage.
const DB = 'townwright', ST = 'saves';
let dbp;
const db = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'slot' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const run = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(ST, mode), q = fn(t.objectStore(ST)); t.oncomplete = () => ok(q?.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); };

export const saves = {
  async list() { try { return (await run('readonly', (s) => s.getAll())).map(({ slot, meta }) => ({ slot, ...meta })).sort((a, b) => b.when - a.when); } catch { return []; } },
  async put(slot, data) { await run('readwrite', (s) => s.put({ slot, data, meta: { name: data.name, pop: data.pop, map: data.map, when: data.saved, month: Math.floor(data.time / 240), sandbox: data.sandbox } })); },
  async get(slot) { return (await run('readonly', (s) => s.get(slot)))?.data; },
  async del(slot) { await run('readwrite', (s) => s.delete(slot)); },
};

const DEF = { quality: 'medium', sound: 0.6, music: 0.35, day: 'cycle', seasons: true, signs: true, edge: false, tips: true };
export const settings = {
  ...DEF,
  load() { try { Object.assign(this, JSON.parse(localStorage.getItem('townwright-settings') || '{}')); } catch { /* storage blocked: defaults are fine */ } return this; },
  save() { const o = {}; for (const k in DEF) o[k] = this[k]; try { localStorage.setItem('townwright-settings', JSON.stringify(o)); } catch { /* ignore */ } },
};
