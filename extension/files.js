// Classic script for both the Chromium worker and Firefox background page.
(() => {
  'use strict';

  const origins = ['http://*/*', 'https://*/*'];
  const scriptId = 'yadban-file-chooser';
  const suffixes = {
    image: /\.(?:avif|bmp|gif|heic|heif|ico|jfif|jpe?g|jxl|png|svgz?|tiff?|webp|dng|raw)$/i,
    video: /\.(?:3gp|avi|flv|m4v|mkv|mov|mp4|mpe?g|ogv|ts|webm|wmv)$/i,
    audio: /\.(?:aac|aiff?|flac|m4a|mp3|oga|ogg|opus|wav|wma)$/i,
    document: /\.(?:csv|doc[mx]?|epub|html?|md|od[pts]|pdf|ppt[mx]?|rtf|txt|xls[mx]?)$/i,
    archive: /\.(?:7z|bz2?|gz|rar|tar|tgz|xz|zip|zst)$/i
  };

  function kind(name = '', mime = '') {
    const type = String(mime).split(';', 1)[0].trim().toLowerCase();
    for (const category of ['image', 'video', 'audio']) {
      if (type.startsWith(category + '/')) return category;
    }
    if (/^application\/(?:pdf|rtf|msword|epub\+zip|vnd\.(?:ms-|openxmlformats-|oasis\.opendocument))/.test(type)) return 'document';
    if (/^application\/(?:zip|gzip|vnd\.rar|x-(?:7z|bzip|gzip|rar|tar|xz|zip))/.test(type)) return 'archive';
    for (const [category, pattern] of Object.entries(suffixes)) {
      if (pattern.test(name)) return category;
    }
    return type.startsWith('text/') ? 'document' : 'other';
  }

  const validSize = value => Number.isSafeInteger(value) && value >= 0;

  function basename(value) {
    if (typeof value !== 'string') return '';
    return value.split(/[\\/]/).pop().replace(/^[a-z]:/i, '')
      .replace(/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .trim().slice(-255);
  }

  async function granted(api, request) {
    try {
      return await api.permissions.contains(request);
    } catch {
      return false;
    }
  }

  // A blob URL can identify its source. Never parse or retain a data: payload.
  function source(url) {
    if (typeof url !== 'string' || !/^(?:blob:)?https?:\/\//i.test(url)) return '';
    return YadTime.host(url.replace(/^blob:/i, ''));
  }

  async function download(api, id, at, settings, addFile) {
    if (!settings.enabled || !settings.downloads || !validSize(id)) return;
    const since = Math.max(settings.since || 0, settings.downloadSince || 0);
    if (at < since || !(await granted(api, { permissions: ['downloads'] }))) return;

    let item;
    try {
      // Query exactly the completed ID, never the user's download history.
      [item] = await api.downloads.search({ id });
    } catch {
      return; // The item or optional permission may have been removed.
    }
    if (!item || item.id !== id || item.state !== 'complete' || item.incognito !== false ||
        item.byExtensionId === api.runtime.id) return;
    const start = Date.parse(item.startTime);
    if (!Number.isFinite(start) || start < since) return;
    const hosts = [item.referrer, item.url, item.finalUrl].map(source).filter(Boolean);
    if (!hosts.length || hosts.some(host => YadTime.excluded(host, settings.excluded))) return;

    const name = basename(item.filename);
    const end = Date.parse(item.endTime);
    await addFile({
      id: 'd-' + id + '-' + start,
      at: end >= start && end <= Date.now() ? end : at,
      host: hosts[0], dir: 'download', kind: kind(name, item.mime),
      name: settings.names ? name : '',
      size: [item.fileSize, item.bytesReceived, item.totalBytes].find(validSize) ?? 0
    });
  }

  // The downloads namespace can appear only after the optional grant. Attach
  // synchronously on worker wake, then recheck it on each permissions change.
  let browserApi, enqueue;
  function completed(id) {
    const at = Date.now();
    return enqueue((settings, addFile) => download(browserApi, id, at, settings, addFile));
  }
  function changed(delta) {
    if (delta.state?.current === 'complete') return completed(delta.id);
  }
  function created(item) {
    if (item.state === 'complete' && !item.incognito) return completed(item.id);
  }
  function attach(api) {
    try {
      if (!api.downloads?.onChanged || !enqueue) return false;
      for (const [event, handler] of [[api.downloads.onChanged, changed], [api.downloads.onCreated, created]]) {
        if (event && !event.hasListener(handler)) event.addListener(handler);
      }
      return true;
    } catch {
      return false;
    }
  }
  function install(api, queue) {
    browserApi = api;
    enqueue = queue;
    attach(api);
  }

  async function sync(api, settings) {
    const downloads = !!(settings.enabled && settings.downloads &&
      await granted(api, { permissions: ['downloads'] }) && attach(api));
    const wanted = !!(settings.enabled && settings.uploads && await granted(api, { origins }));
    try {
      const filter = { ids: [scriptId] };
      const scripts = await api.scripting.getRegisteredContentScripts(filter);
      if (!wanted && scripts.length) await api.scripting.unregisterContentScripts(filter);
      if (wanted && !scripts.length) {
        await api.scripting.registerContentScripts([{
          id: scriptId, matches: origins, allFrames: false, js: ['chooser.js'], runAt: 'document_start'
        }]);
      }
      return { downloads, uploads: wanted };
    } catch {
      // Browser lacks dynamic content scripts or access changed mid-operation.
      return { downloads, uploads: false };
    }
  }

  async function selection(message, sender, settings, addFile) {
    const denied = { ok: false };
    if (!settings.enabled || !settings.uploads || message?.type !== 'selection' ||
        !browserApi?.runtime?.id || sender?.id !== browserApi.runtime.id ||
        sender.tab?.incognito !== false || !validSize(sender.tab.id) || sender.frameId !== 0) return denied;
    const now = Date.now();
    const at = message.at;
    if (!Number.isSafeInteger(at) || at < Math.max(settings.since || 0, settings.uploadSince || 0, now - 120000) ||
        at > now + 1000) return denied;
    const host = YadTime.host(sender.url);
    if (!host || (sender.tab.url && YadTime.host(sender.tab.url) !== host) ||
        YadTime.excluded(host, settings.excluded) || !(await granted(browserApi, { origins }))) return denied;

    // Already loaded pages keep their listener after unregistering. Recheck all
    // settings and grants both before collecting metadata and before saving it.
    if (message.check === true) return { ok: true, names: settings.names === true };
    if (!Array.isArray(message.files) || !message.files.length || message.files.length > 50) return denied;
    for (const file of message.files) {
      if (!validSize(file?.size) || typeof file.name !== 'string' || file.name.length > 255 ||
          typeof file.mime !== 'string' || file.mime.length > 128 ||
          typeof file.ext !== 'string' || !/^(?:\.[a-z0-9]{1,10})?$/i.test(file.ext)) continue;
      const name = settings.names ? basename(file.name) : '';
      await addFile({
        id: 'u-' + crypto.randomUUID(), at, host, dir: 'selection',
        kind: kind(name || file.ext, file.mime), name, size: file.size
      });
    }
    return { ok: true };
  }

  globalThis.YadFiles = Object.freeze({ install, sync, selection, kind });
})();
