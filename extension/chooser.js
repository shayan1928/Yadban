// Runs in an isolated world on top-level pages after explicit authorization.
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  if (api.extension?.inIncognitoContext || window.top !== window) return;

  async function report(list) {
    if (!list?.length) return;
    const at = Date.now();
    // The browser clears a drop's FileList as soon as the event ends. Keep
    // references briefly, never open a file or transfer one to the worker.
    const files = Array.from(list);
    try {
      const consent = await api.runtime.sendMessage({ type: 'selection', check: true, at });
      if (!consent?.ok) return;
      for (let i = 0; i < files.length; i += 50) {
        const metadata = files.slice(i, i + 50).map(file => ({
          name: consent.names ? file.name.split(/[\\/]/).pop().slice(-255) : '',
          ext: file.name.match(/\.[a-z0-9]{1,10}$/i)?.[0] || '',
          mime: file.type.slice(0, 128), size: file.size
        }));
        const result = await api.runtime.sendMessage({ type: 'selection', at, files: metadata });
        if (!result?.ok) return;
      }
    } catch {
      // Permission or context revoked while a page was open. Discard quietly.
    }
  }

  const isPicker = node => node instanceof HTMLInputElement && node.type === 'file';
  document.addEventListener('change', event => {
    if (!event.isTrusted) return;
    const picker = event.composedPath()[0];
    if (isPicker(picker)) void report(picker.files);
  }, true);
  document.addEventListener('drop', event => {
    // Native file inputs already emit change for accepted drops.
    if (!event.isTrusted || isPicker(event.composedPath()[0])) return;
    void report(event.dataTransfer?.files);
  }, true);
})();
