import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import '../extension/timing.js';
import '../extension/ledger.js';

test('settings reject unknown fields, invalid values, URLs and unbounded lists', () => {
  for (const patch of [
    { enabled: 'true' }, { names: 1 }, { goal: 14 }, { goal: 1441 }, { goal: 20.5 },
    { retention: 8 }, { since: 1 }, { key: 'ignored' }, { excluded: 'example.org' },
    { excluded: ['https://example.org'] }, { workSites: ['x.example/path'] },
    { excluded: ['x.example:443'] }, { excluded: Array(201).fill('example.org') },
    { excluded: ['-bad.example'] }, { excluded: ['a'.repeat(64) + '.example'] }
  ]) assert.throws(() => YadLedger.patchSettings(YadLedger.defaults, patch));
  assert.throws(() => YadLedger.patchSettings(YadLedger.defaults, null));
});

test('domain rules normalize case, trailing dot and international hostnames without recording paths', () => {
  assert.equal(YadLedger.domain(' EXAMPLE.ORG. '), 'example.org');
  assert.equal(YadLedger.domain('مثال.ایران'), 'xn--mgbh0fb.xn--mgba3a4f16a');
  assert.equal(YadLedger.domain('[0:0:0:0:0:0:0:1]'), '[::1]');
  assert.equal(YadLedger.domain('[::1]:443'), '');
  assert.equal(YadLedger.domain('[::gg]'), '');
  for (const text of ['user@example.org', 'example.org?secret', 'example.org#id', 'example.org\\x', 'a b.org', '', '__proto__']) {
    assert.equal(YadLedger.domain(text), '');
  }
  assert.deepEqual(YadLedger.domains(['EXAMPLE.ORG', 'example.org.', 'sub.example.org']), ['example.org', 'sub.example.org']);
});

test('consent timestamps advance only when enabled and optional scopes begin', () => {
  const first = YadLedger.patchSettings(YadLedger.defaults, { enabled: true, downloads: true }, 100);
  assert.equal(first.since, 100);
  assert.equal(first.downloadSince, 100);
  assert.equal(first.uploadSince, 0);
  const edited = YadLedger.patchSettings(first, { workSites: ['example.org'] }, 200);
  assert.equal(edited.since, 100);
  const paused = YadLedger.patchSettings(edited, { enabled: false }, 300);
  const resumed = YadLedger.patchSettings(paused, { enabled: true }, 400);
  assert.equal(resumed.since, 400);
  assert.equal(resumed.downloadSince, 400);
  assert.equal(first.since, 100);
});

test('retention includes today and uses the local midnight boundary', () => {
  const now = new Date(2026, 11, 16, 14, 45).getTime();
  const before = YadLedger.cutoff(7, now);
  assert.equal(before.day, '2026-12-10');
  assert.equal(new Date(before.at).getHours(), 0);
});

test('file records strip extraneous fields and reject paths or non-metadata payloads', () => {
  const record = { id: 'u-abc-123', at: Date.now(), host: 'example.org', dir: 'selection', kind: 'image', name: '', size: 42 };
  assert.deepEqual(YadLedger.fileRecord({ ...record, url: 'private', content: 'secret' }), record);
  for (const patch of [{ id: 'abc' }, { at: -1 }, { at: Date.now() + 100000 }, { host: 'https://example.org/path' },
    { name: 'C:\\secret.txt' }, { name: '../file' }, { name: '\u202efile.pdf' }, { size: -1 }, { size: 1.1 }, { dir: 'upload' }, { kind: 'application' }]) {
    assert.throws(() => YadLedger.fileRecord({ ...record, ...patch }));
  }
});

function event() {
  const listeners = [];
  return { addListener: fn => listeners.push(fn), emit: (...args) => listeners.map(fn => fn(...args)) };
}

async function background(options = {}) {
  const source = await readFile(new URL('../extension/background.js', import.meta.url), 'utf8');
  const state = { settings: { ...YadLedger.defaults }, totals: [], files: [], writes: [], busy: 0, maxBusy: 0, grants: { downloads: false, uploads: false } };
  const api = {
    runtime: { id: 'test-id', getURL: path => 'chrome-extension://test-id/' + path,
      getPlatformInfo: async () => ({ os: options.platform ?? 'win' }), onStartup: event(), onInstalled: event(), onMessage: event() },
    storage: { local: { setAccessLevel: async () => {} }, session: { setAccessLevel: async () => {}, get: async () => ({}), set: async value => state.writes.push(value) } },
    permissions: { contains: async value => value.permissions ? state.grants.downloads : state.grants.uploads, onAdded: event(), onRemoved: event() },
    downloads: {}, scripting: { registerContentScripts() {} }, action: { setBadgeText: async () => {} }
  };
  if (options.platform === 'android') delete api.downloads;
  const ledger = {
    ...YadLedger, settings: async () => state.settings,
    saveSettings: async settings => { state.settings = settings; },
    segments: async () => {
      state.busy++;
      state.maxBusy = Math.max(state.maxBusy, state.busy);
      await new Promise(resolve => setImmediate(resolve));
      state.busy--;
      if (state.fail) throw new Error('database unavailable');
    },
    prune: async () => {},
    snapshot: async () => structuredClone({ settings: state.settings, totals: state.totals, files: state.files }),
    clear: async () => { state.settings = { ...YadLedger.defaults }; state.totals = []; state.files = []; },
    deleteFile: async id => { state.files = state.files.filter(file => file.id !== id); },
    deleteHost: async host => { state.totals = state.totals.filter(row => row.host !== host); state.files = state.files.filter(row => row.host !== host); },
    addFile: async file => { state.files.push(file); }
  };
  const time = { ...YadTime, install: (_api, callback) => { state.event = callback; }, start: async () => {},
    tick: async (_api, _cursor, settings) => { state.observed = settings.enabled; return { state: settings.enabled ? { host: 'example.org', at: Date.now() } : null, segments: [] }; } };
  const files = { install: (_api, enqueue) => { state.file = enqueue; }, sync: async () => ({ uploads: false, downloads: false }), selection: async () => ({ ok: false }) };
  vm.runInNewContext(source, { chrome: api, YadLedger: ledger, YadTime: time, YadFiles: files, URL, Date, Promise, Object, Number });
  const sender = { id: 'test-id', url: api.runtime.getURL('dashboard.html') };
  const send = (message, who = sender) => new Promise(resolve => api.runtime.onMessage.emit(message, who, resolve));
  await send({ type: 'snapshot' });
  return { state, api, sender, send };
}

test('administrative commands accept extension pages only and never return history to content scripts', async () => {
  const { state, sender, send } = await background();
  state.files.push({ id: 'secret' });
  for (const who of [
    { ...sender, url: 'https://example.org/dashboard.html' },
    { ...sender, url: 'chrome-extension://test-id/chooser.js' },
    { ...sender, url: 'chrome-extension://other/dashboard.html' },
    { ...sender, id: 'another' }, { ...sender, tab: { incognito: true } }
  ]) {
    const result = await send({ type: 'snapshot' }, who);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'forbidden');
    assert.equal(result.files, undefined);
  }
  assert.equal((await send({ type: 'snapshot' })).files[0].id, 'secret');
});

test('optional metadata settings require actual grants and Android disables downloads', async () => {
  const { state, api, send } = await background();
  assert.equal((await send({ type: 'settings', patch: { enabled: true } })).settings.enabled, true);
  assert.equal((await send({ type: 'settings', patch: { downloads: true } })).error, 'permission-required');
  assert.equal(state.settings.downloads, false);
  const hiddenNamespace = api.downloads;
  delete api.downloads; // Chromium can hide this namespace before its optional grant.
  assert.equal((await send({ type: 'settings', patch: { downloads: true } })).error, 'permission-required');
  api.downloads = hiddenNamespace;
  state.grants.downloads = true;
  assert.equal((await send({ type: 'settings', patch: { downloads: true } })).settings.downloads, true);
  state.grants.downloads = false;
  api.permissions.onRemoved.emit({ permissions: ['downloads'] });
  assert.equal((await send({ type: 'snapshot' })).settings.downloads, false);
  const mobile = await background({ platform: 'android' });
  assert.equal((await mobile.send({ type: 'settings', patch: { downloads: true } })).error, 'unsupported-platform');
});

test('browser events are serialized and clearing all history disables collection', async () => {
  const { state, send } = await background();
  await send({ type: 'settings', patch: { enabled: true } });
  state.totals.push({ host: 'example.org', ms: 42 });
  for (let i = 0; i < 20; i++) state.event('alarm');
  const result = await send({ type: 'clear' });
  assert.equal(state.maxBusy, 1);
  assert.equal(result.settings.enabled, false);
  assert.equal(result.totals.length, 0);
  assert.equal(result.files.length, 0);
  assert.equal(state.writes.at(-1).yadbanCursor, null);
  assert.equal((await send({ type: 'snapshot' })).settings.enabled, false);
});

test('a storage failure stops recording and prevents subsequent writes', async () => {
  const { state, send } = await background();
  await send({ type: 'settings', patch: { enabled: true } });
  state.fail = true;
  assert.equal((await send({ type: 'snapshot' })).error, 'storage-failed');
  assert.equal(state.settings.enabled, false);
  assert.equal(state.writes.at(-1).yadbanCursor, null);
  assert.equal((await send({ type: 'settings', patch: { enabled: true } })).error, 'storage-failed');
});
