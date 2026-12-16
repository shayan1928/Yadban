// All browser events and commands pass through one queue. Nothing is uploaded.
if (typeof importScripts === 'function') importScripts('timing.js', 'files.js', 'ledger.js');
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const origins = ['http://*/*', 'https://*/*'];
  let chain = Promise.resolve();
  let initialized = false;
  let settings;
  let cursor = null;
  let platform = 'unknown';
  let capabilities = { downloads: false, uploads: false };
  let failed = false;
  let lastPrune = '';

  async function granted(request) {
    try { return await api.permissions.contains(request); } catch { return false; }
  }

  async function saveCursor(value) {
    cursor = value;
    if (api.storage.session) await api.storage.session.set({ yadbanCursor: value });
  }

  async function failClosed() {
    failed = true;
    cursor = null;
    settings = { ...(settings ?? YadLedger.defaults), enabled: false };
    try { await YadLedger.saveSettings(settings); } catch { /* Storage may be unavailable. */ }
    try { await api.storage.session?.set({ yadbanCursor: null }); } catch { /* Keep the in-memory cursor empty. */ }
    try { await YadFiles.sync(api, settings); } catch { /* Live scripts also require a background consent check. */ }
    try { await api.action?.setBadgeText({ text: '!' }); } catch { /* No badge support on some mobile browsers. */ }
  }

  async function initialize() {
    if (initialized) return;
    settings = await YadLedger.settings();
    if (api.storage.local.setAccessLevel) await api.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    if (api.storage.session?.setAccessLevel) await api.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    if (api.storage.session) {
      const stored = await api.storage.session.get('yadbanCursor');
      const candidate = stored.yadbanCursor;
      if (candidate && YadLedger.domain(candidate.host) && Number.isSafeInteger(candidate.at)) cursor = candidate;
    }
    try { platform = (await api.runtime.getPlatformInfo()).os; } catch { /* Inform UI of unknown platform. */ }
    if (platform === 'android' && settings.downloads) {
      settings = { ...settings, downloads: false };
      await YadLedger.saveSettings(settings);
    }
    capabilities = await YadFiles.sync(api, settings);
    await YadTime.start(api);
    initialized = true;
  }

  function enqueue(action) {
    const pending = chain.then(async () => {
      if (failed) throw new Error('storage-failed');
      try { await initialize(); return await action(); }
      catch (error) {
        if (!['invalid-settings', 'invalid-domain', 'invalid-file', 'permission-required', 'unsupported-platform', 'unknown-command'].includes(error?.message)) await failClosed();
        throw error;
      }
    });
    chain = pending.catch(() => {});
    return pending;
  }

  async function tick(reason) {
    const now = Date.now();
    const result = await YadTime.tick(api, cursor, settings, reason, now);
    await YadLedger.segments(result.segments, now);
    await saveCursor(result.state);
    const day = YadTime.day(now);
    if (lastPrune !== day) {
      await YadLedger.prune(settings.retention, now);
      lastPrune = day;
    }
  }

  async function addFile(record) {
    if (!settings.enabled || !record || YadTime.excluded(record.host, settings.excluded)) return;
    if (record.at < Math.max(settings.since, record.dir === 'download' ? settings.downloadSince : settings.uploadSince)) return;
    if (record.dir === 'download') {
      if (!settings.downloads || platform === 'android' || !(await granted({ permissions: ['downloads'] }))) return;
    } else if (record.dir === 'selection') {
      if (!settings.uploads || !(await granted({ origins }))) return;
    } else return;
    await YadLedger.addFile({ ...record, name: settings.names ? record.name : '' });
    if (lastPrune !== YadTime.day()) { await YadLedger.prune(settings.retention); lastPrune = YadTime.day(); }
  }

  async function snapshot() {
    const result = await YadLedger.snapshot();
    // Capabilities reflect actual grants, even if the observer was disabled.
    return { ok: true, ...result, platform, observers: capabilities, capabilities: {
      downloads: platform !== 'android' && !!api.downloads && await granted({ permissions: ['downloads'] }),
      uploads: !!api.scripting?.registerContentScripts && await granted({ origins })
    } };
  }

  function trusted(sender) {
    if (sender?.id !== api.runtime.id || sender.tab?.incognito || sender.origin === 'null') return false;
    try {
      const url = new URL(sender.url);
      const allowed = ['dashboard.html', 'popup.html'].map(page => api.runtime.getURL(page));
      return allowed.includes(url.protocol + '//' + url.host + url.pathname);
    } catch { return false; }
  }

  async function command(message) {
    if (message.type === 'snapshot') { await tick('snapshot'); return snapshot(); }
    if (message.type === 'settings') {
      const next = YadLedger.patchSettings(settings, message.patch);
      if (next.downloads && platform === 'android') throw new Error('unsupported-platform');
      if ((next.downloads && !(await granted({ permissions: ['downloads'] }))) ||
          (next.uploads && !(await granted({ origins })))) throw new Error('permission-required');
      if (next.downloads && !api.downloads) throw new Error('unsupported-platform');
      await tick('snapshot');
      await saveCursor(null);
      await YadLedger.saveSettings(next);
      settings = next;
      capabilities = await YadFiles.sync(api, settings);
      await YadLedger.prune(settings.retention);
      await tick('settings');
      return snapshot();
    }
    if (message.type === 'clear') {
      await saveCursor(null);
      await YadLedger.clear();
      settings = { ...YadLedger.defaults };
      capabilities = await YadFiles.sync(api, settings);
      return snapshot();
    }
    if (message.type === 'deleteFile') { await YadLedger.deleteFile(message.id); return snapshot(); }
    if (message.type === 'deleteHost') {
      await tick('snapshot');
      await YadLedger.deleteHost(message.host);
      if (cursor?.host === YadLedger.domain(message.host)) await saveCursor(null);
      return snapshot();
    }
    throw new Error('unknown-command');
  }

  YadTime.install(api, reason => { void enqueue(() => tick(reason)).catch(() => {}); });
  YadFiles.install(api, action => enqueue(() => action(settings, addFile)).catch(() => {}));
  const permissionsChanged = () => { void enqueue(async () => {
    const patch = {};
    if (settings.downloads && !(await granted({ permissions: ['downloads'] }))) patch.downloads = false;
    if (settings.uploads && !(await granted({ origins }))) patch.uploads = false;
    if (Object.keys(patch).length) {
      settings = YadLedger.patchSettings(settings, patch);
      await YadLedger.saveSettings(settings);
    }
    capabilities = await YadFiles.sync(api, settings);
  }).catch(() => {}); };
  api.permissions.onAdded.addListener(permissionsChanged);
  api.permissions.onRemoved.addListener(permissionsChanged);
  api.runtime.onStartup.addListener(() => { void enqueue(async () => { await saveCursor(null); await tick('start'); }).catch(() => {}); });
  api.runtime.onInstalled.addListener(() => { void enqueue(() => tick('start')).catch(() => {}); });
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'selection') {
      void enqueue(() => YadFiles.selection(message, sender, settings, addFile))
        .then(sendResponse, () => sendResponse({ ok: false, error: 'storage-failed' }));
      return true;
    }
    if (!trusted(sender)) { sendResponse({ ok: false, error: 'forbidden' }); return false; }
    void enqueue(() => command(message ?? {})).then(sendResponse, error => {
      const known = ['invalid-settings', 'invalid-domain', 'invalid-file', 'permission-required', 'unsupported-platform', 'unknown-command'];
      sendResponse({ ok: false, error: known.includes(error?.message) ? error.message : 'storage-failed' });
    });
    return true;
  });
  void enqueue(() => tick('restore')).catch(() => {});
})();
