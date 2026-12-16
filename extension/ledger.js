// Local data only. Every write completes as one IndexedDB transaction.
(() => {
  'use strict';
  const DB_NAME = 'yadban-v1';
  const FILE_LIMIT = 15_000;
  const defaults = Object.freeze({
    enabled: false, downloads: false, uploads: false, names: false,
    excluded: [], workSites: [], goal: 240, retention: 30,
    since: 0, downloadSince: 0, uploadSince: 0
  });
  let opening;

  function domain(value) {
    if (typeof value !== 'string' || !value || value.length > 253) return '';
    const text = value.trim().toLowerCase().replace(/\.+$/, '');
    if (/^\[[0-9a-f:.]+\]$/.test(text)) {
      try { return new URL('https://' + text).hostname; } catch { return ''; }
    }
    if (/[\s/:@?#\\%]/.test(text)) return '';
    try {
      const name = new URL('https://' + text).hostname;
      if (!name || name.length > 253 || !name.split('.').every(label =>
        /^(?:[a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(label))) return '';
      return name;
    } catch { return ''; }
  }

  function domains(values) {
    if (!Array.isArray(values) || values.length > 200) throw new Error('invalid-settings');
    const result = values.map(domain);
    if (result.some(value => !value)) throw new Error('invalid-domain');
    return [...new Set(result)];
  }

  function patchSettings(previous, patch, now = Date.now()) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('invalid-settings');
    const result = { ...defaults, ...previous };
    const allowed = new Set(['enabled', 'downloads', 'uploads', 'names', 'excluded', 'workSites', 'goal', 'retention']);
    for (const key of Object.keys(patch)) {
      if (!allowed.has(key)) throw new Error('invalid-settings');
      const value = patch[key];
      if (['enabled', 'downloads', 'uploads', 'names'].includes(key)) {
        if (typeof value !== 'boolean') throw new Error('invalid-settings');
        result[key] = value;
      } else if (key === 'excluded' || key === 'workSites') result[key] = domains(value);
      else if (key === 'goal') {
        if (!Number.isInteger(value) || value < 15 || value > 1440) throw new Error('invalid-settings');
        result.goal = value;
      } else if (key === 'retention') {
        if (![7, 30, 90].includes(value)) throw new Error('invalid-settings');
        result.retention = value;
      }
    }
    if (result.enabled && !previous.enabled) result.since = now;
    if (result.downloads && (!previous.downloads || (result.enabled && !previous.enabled))) result.downloadSince = now;
    if (result.uploads && (!previous.uploads || (result.enabled && !previous.enabled))) result.uploadSince = now;
    return result;
  }

  function cutoff(retention, now = Date.now()) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - retention + 1);
    return { at: d.getTime(), day: YadTime.day(d.getTime()) };
  }

  function fileRecord(file) {
    if (!file || typeof file.id !== 'string' || !/^(?:d-|u-)[a-zA-Z0-9-]{1,110}$/.test(file.id) ||
        !Number.isSafeInteger(file.at) || file.at < 0 || file.at > Date.now() + 1000 ||
        !domain(file.host) || !['download', 'selection'].includes(file.dir) ||
        !['image', 'video', 'audio', 'document', 'archive', 'other'].includes(file.kind) ||
        typeof file.name !== 'string' || file.name.length > 255 ||
        /[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\\/]/.test(file.name) ||
        !Number.isSafeInteger(file.size) || file.size < 0) throw new Error('invalid-file');
    return { id: file.id, at: file.at, host: domain(file.host), dir: file.dir, kind: file.kind, name: file.name, size: file.size };
  }

  function open() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('meta');
        const totals = db.createObjectStore('totals', { keyPath: 'id' });
        totals.createIndex('day', 'day');
        totals.createIndex('host', 'host');
        const files = db.createObjectStore('files', { keyPath: 'id' });
        files.createIndex('at', 'at');
        files.createIndex('host', 'host');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = undefined; };
        resolve(db);
      };
      request.onerror = () => { opening = undefined; reject(new Error('storage-failed')); };
      request.onblocked = () => { opening = undefined; reject(new Error('storage-blocked')); };
    });
    return opening;
  }

  async function transaction(names, mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      let value;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(new Error('storage-failed'));
      tx.onerror = () => {}; // onabort reports the failure after rollback.
      try { action(tx, result => { value = result; }); } catch { tx.abort(); }
    });
  }

  async function settings() {
    return transaction(['meta'], 'readonly', (tx, done) => {
      const request = tx.objectStore('meta').get('settings');
      request.onsuccess = () => done({ ...defaults, ...request.result });
    });
  }

  async function saveSettings(value) {
    return transaction(['meta'], 'readwrite', tx => tx.objectStore('meta').put(value, 'settings'));
  }

  async function segments(rows, now = Date.now()) {
    return transaction(['totals', 'meta'], 'readwrite', tx => {
      const meta = tx.objectStore('meta');
      const request = meta.get('checkpoint');
      request.onsuccess = () => {
        const checkpoint = Number.isFinite(request.result) ? request.result : 0;
        const totals = tx.objectStore('totals');
        // Merge rows before requests. A DST transition can repeat a local hour.
        const additions = new Map();
        for (const row of rows) {
          const start = Math.max(row.start, checkpoint);
          const ms = row.end - start;
          if (!domain(row.host) || !/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
              !Number.isInteger(row.hour) || row.hour < 0 || row.hour > 23 ||
              !Number.isFinite(ms) || ms <= 0 || ms > 90_000 || row.end > now) continue;
          const id = row.day + '|' + row.hour + '|' + row.host;
          const merged = additions.get(id) ?? { id, day: row.day, hour: row.hour, host: row.host, ms: 0 };
          merged.ms += ms;
          additions.set(id, merged);
        }
        for (const [id, addition] of additions) {
          const previous = totals.get(id);
          previous.onsuccess = () => totals.put({ ...addition, ms: Math.min(7_200_000, (previous.result?.ms || 0) + addition.ms) });
        }
        meta.put(Math.max(checkpoint, now), 'checkpoint');
      };
    });
  }

  async function addFile(file) {
    const clean = fileRecord(file);
    return transaction(['files'], 'readwrite', tx => {
      const files = tx.objectStore('files');
      files.put(clean);
      const count = files.count();
      count.onsuccess = () => {
        let remaining = count.result - FILE_LIMIT;
        if (remaining <= 0) return;
        const cursor = files.index('at').openCursor();
        cursor.onsuccess = () => {
          if (cursor.result && remaining-- > 0) {
            cursor.result.delete();
            cursor.result.continue();
          }
        };
      };
    });
  }

  function removeRange(store, index, range) {
    const request = store.index(index).openCursor(range);
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
  }

  async function prune(retention, now = Date.now()) {
    const before = cutoff(retention, now);
    return transaction(['totals', 'files'], 'readwrite', tx => {
      removeRange(tx.objectStore('totals'), 'day', IDBKeyRange.upperBound(before.day, true));
      removeRange(tx.objectStore('files'), 'at', IDBKeyRange.upperBound(before.at, true));
    });
  }

  async function snapshot() {
    return transaction(['meta', 'totals', 'files'], 'readonly', (tx, done) => {
      const result = {};
      for (const [key, store, id] of [['settings', 'meta', 'settings'], ['totals', 'totals'], ['files', 'files']]) {
        const request = id ? tx.objectStore(store).get(id) : tx.objectStore(store).getAll();
        request.onsuccess = () => {
          result[key] = key === 'settings' ? { ...defaults, ...request.result } : request.result;
          if (Object.keys(result).length === 3) {
            result.totals = result.totals.map(({ day, hour, host, ms }) => ({ day, hour, host, ms }));
            result.files.sort((a, b) => b.at - a.at);
            done(result);
          }
        };
      }
    });
  }

  async function clear() {
    return transaction(['meta', 'totals', 'files'], 'readwrite', tx => {
      tx.objectStore('totals').clear();
      tx.objectStore('files').clear();
      tx.objectStore('meta').clear();
      tx.objectStore('meta').put({ ...defaults }, 'settings');
    });
  }

  async function deleteFile(id) {
    if (typeof id !== 'string' || id.length > 115) throw new Error('invalid-file');
    return transaction(['files'], 'readwrite', tx => tx.objectStore('files').delete(id));
  }

  async function deleteHost(value) {
    const host = domain(value);
    if (!host) throw new Error('invalid-domain');
    return transaction(['totals', 'files'], 'readwrite', tx => {
      for (const name of ['totals', 'files']) removeRange(tx.objectStore(name), 'host', IDBKeyRange.only(host));
    });
  }

  globalThis.YadLedger = Object.freeze({
    defaults, FILE_LIMIT, domain, domains, patchSettings, fileRecord, cutoff,
    settings, saveSettings, segments, addFile, prune, snapshot, clear, deleteFile, deleteHost
  });
})();
