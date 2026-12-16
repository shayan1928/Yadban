import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import '../extension/timing.js';
import '../extension/files.js';

function event() {
  const listeners = new Set();
  return {
    hasListener: fn => listeners.has(fn), addListener: fn => listeners.add(fn),
    emit: value => Promise.all([...listeners].map(fn => fn(value)))
  };
}

function setup() {
  const now = Date.now();
  const item = {
    id: 41, state: 'complete', incognito: false,
    startTime: new Date(now - 1000).toISOString(), endTime: new Date(now).toISOString(),
    referrer: 'https://example.org/page?token=secret', url: 'https://cdn.example.net/path/movie.mp4',
    filename: 'C:\\private\\movie.mp4', mime: 'application/octet-stream',
    fileSize: -1, bytesReceived: 5678
  };
  const settings = {
    enabled: true, downloads: true, uploads: true, excluded: ['bank.example'], names: false,
    since: now - 2000, downloadSince: now - 1500, uploadSince: now - 500
  };
  const sender = { id: 'local', tab: { id: 3, incognito: false }, frameId: 0, url: 'https://example.org/new' };
  const saved = [], scripts = [], searched = [];
  const addFile = async file => { saved.push(file); };
  const api = {
    runtime: { id: 'local' }, permissions: { contains: async () => true },
    downloads: {
      onCreated: event(), onChanged: event(),
      search: async query => { searched.push(query); return [item]; }
    },
    scripting: {
      getRegisteredContentScripts: async () => scripts,
      registerContentScripts: async entries => scripts.push(...entries),
      unregisterContentScripts: async ({ ids }) => {
        assert.deepEqual(ids, [scripts[0].id]);
        scripts.length = 0;
      }
    }
  };
  const message = {
    type: 'selection', at: now,
    files: [{ name: 'C:\\private\\\u202ereport.pdf', mime: '', ext: '.pdf', size: 37 }]
  };
  const select = () => YadFiles.selection(message, sender, settings, addFile);
  const finish = () => api.downloads.onChanged.emit({ id: item.id, state: { current: 'complete' } });
  YadFiles.install(api, task => task(settings, addFile));
  return { api, item, message, sender, settings, now, saved, scripts, searched, finish, select };
}

test('MIME data, extension fallbacks and other file categories', () => {
  for (const [name, mime, expected] of [
    ['x', 'image/png', 'image'], ['A.HeIC', '', 'image'], ['file.zip', 'Video/MP4', 'video'],
    ['x', 'audio/ogg', 'audio'], ['x', 'application/pdf', 'document'], ['x.tar.gz', '', 'archive'],
    ['x.pptx', '', 'document'], ['x.mp4.exe', '', 'other']
  ]) assert.equal(YadFiles.kind(name, mime), expected);
});

test('optional grants register one top-level observer, revoked grants stop live tabs too', async () => {
  const { api, settings, scripts, finish, select, searched, saved } = setup();
  await YadFiles.sync(api, settings);
  assert.deepEqual(await YadFiles.sync(api, settings), { uploads: true, downloads: true });
  assert.equal(scripts.length, 1);
  assert.deepEqual(scripts[0].matches, ['http://*/*', 'https://*/*']);
  assert.equal(scripts[0].allFrames, false);
  api.permissions.contains = async () => false;
  assert.deepEqual(await YadFiles.sync(api, settings), { uploads: false, downloads: false });
  assert.equal(scripts.length, 0);
  assert.equal((await select()).ok, false);
  await finish();
  assert.deepEqual(searched, []);
  assert.deepEqual(saved, []);
});

test('the downloads namespace can be granted after worker startup', async () => {
  const { api, settings, saved, finish } = setup();
  const downloads = api.downloads;
  delete api.downloads;
  const bare = { ...api };
  YadFiles.install(bare, task => task(settings, async file => saved.push(file)));
  assert.equal((await YadFiles.sync(bare, settings)).downloads, false);
  bare.downloads = api.downloads = downloads;
  assert.equal((await YadFiles.sync(bare, settings)).downloads, true);
  await finish();
  assert.equal(saved.length, 1);
});

test('a rejected permission lookup never reads download metadata or accepts selection metadata', async () => {
  const { api, finish, select, searched, saved, settings } = setup();
  api.permissions.contains = async () => { throw new Error('permission service unavailable'); };
  await finish();
  assert.equal((await select()).ok, false);
  assert.deepEqual(searched, []);
  assert.deepEqual(saved, []);
  assert.deepEqual(await YadFiles.sync(api, settings), { uploads: false, downloads: false });
});

test('unavailable scripting or a rejected registration reports no active chooser observer', async () => {
  for (const unsupported of [true, false]) {
    const { api, settings, scripts } = setup();
    if (unsupported) delete api.scripting;
    else api.scripting.registerContentScripts = async () => { throw new Error('registration denied'); };
    const active = await YadFiles.sync(api, settings);
    assert.equal(active.uploads, false);
    assert.equal(active.downloads, true);
    assert.deepEqual(scripts, []);
  }
});

test('only completed downloads, exact lookup, no URLs, credentials, filenames or paths by default', async () => {
  const { api, item, settings, saved, searched, finish, now } = setup();
  await api.downloads.onChanged.emit({ id: 41, state: { current: 'interrupted' } });
  await api.downloads.onCreated.emit({ ...item, state: 'in_progress' });
  await finish();
  assert.deepEqual(searched, [{ id: 41 }]);
  assert.deepEqual(saved, [{
    id: 'd-41-' + (now - 1000), at: now, host: 'example.org', dir: 'download',
    kind: 'video', name: '', size: 5678
  }]);
  settings.names = true;
  item.referrer = '';
  item.url = 'blob:https://source.example/random';
  await api.downloads.onCreated.emit(item);
  assert.equal(saved[1].name, 'movie.mp4');
  assert.equal(saved[1].host, 'source.example');
  assert.equal(saved[1].id, saved[0].id);
});

test('private, excluded, unknown, interrupted, earlier and extension-generated downloads are skipped', async () => {
  for (const overrides of [
    { incognito: true }, { incognito: undefined }, { state: 'interrupted' },
    { byExtensionId: 'local' }, { referrer: 'https://account.bank.example' },
    { url: 'https://bank.example/' }, { finalUrl: 'https://bank.example/' },
    { referrer: '', url: 'data:application/zip;base64,AAAA' },
    { startTime: '2020-01-01T00:00:00Z' }, { startTime: undefined }
  ]) {
    const { item, finish, saved } = setup();
    Object.assign(item, overrides);
    await finish();
    assert.deepEqual(saved, []);
  }
});

test('no recording when paused or either option is disabled', async () => {
  for (const overrides of [{ enabled: false }, { downloads: false, uploads: false }]) {
    const { settings, finish, select, searched, saved } = setup();
    Object.assign(settings, overrides);
    await finish();
    assert.equal((await select()).ok, false);
    assert.deepEqual(searched, []);
    assert.deepEqual(saved, []);
  }
});

test('file selection retains only host, category and size unless opted in to names', async () => {
  const { select, now, saved, settings, message } = setup();
  message.check = true;
  assert.deepEqual(await select(), { ok: true, names: false });
  assert.deepEqual(saved, []);
  delete message.check;
  await select();
  assert.match(saved[0].id, /^u-/);
  assert.deepEqual(saved[0], {
    id: saved[0].id, at: now, host: 'example.org', dir: 'selection', kind: 'document', name: '', size: 37
  });
  settings.names = true;
  await select();
  assert.equal(saved[1].name, 'report.pdf');
  assert.notEqual(saved[0].id, saved[1].id);
});

test('rejects subframes, non-page senders, invalid metadata and stale selection events', async () => {
  for (const overrides of [
    { frameId: 1 }, { id: 'untrusted' }, { tab: { id: 3, incognito: true } }, { tab: undefined },
    { url: 'https://sub.bank.example' }, { url: 'file:///local' },
    { tab: { incognito: false, id: 3, url: 'https://changed.example.org' } }
  ]) {
    const { sender, saved, select } = setup();
    Object.assign(sender, overrides);
    assert.equal((await select()).ok, false);
    assert.deepEqual(saved, []);
  }
  const { message, saved, select } = setup();
  message.at -= 1000;
  assert.equal((await select()).ok, false);
  message.at += 1000;
  message.files[0].size = -1;
  await select();
  assert.deepEqual(saved, []);
});

test('isolated chooser ignores synthetic events and never sends names before consent', async () => {
  const source = await readFile(new URL('../extension/chooser.js', import.meta.url), 'utf8');
  const listeners = {}, calls = [], window = {};
  window.top = window;
  let allow = false;
  class HTMLInputElement {
    type = 'file';
    files = [{ name: 'personal.png', type: 'image/png', size: 1024 }];
  }
  const picker = new HTMLInputElement();
  const script = {
    window, HTMLInputElement,
    document: { addEventListener: (key, fn) => { listeners[key] = fn; } },
    chrome: { runtime: { sendMessage: async message => {
      calls.push(message);
      return { ok: allow, names: false };
    } } }
  };
  runInNewContext(source, script);
  const change = { isTrusted: true, composedPath: () => [picker] };
  listeners.change({ ...change, isTrusted: false });
  listeners.drop({ ...change, dataTransfer: { files: picker.files } });
  assert.equal(calls.length, 0);
  listeners.change(change);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].check, true);
  allow = true;
  listeners.drop({ isTrusted: true, composedPath: () => [{}], dataTransfer: { files: picker.files } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 3);
  assert.equal(calls[2].files[0].name, '');
  assert.equal(calls[2].files[0].ext, '.png');
  assert.equal(JSON.stringify(calls).includes('personal'), false);
});
