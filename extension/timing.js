// Shared by the MV3 worker and Firefox's event page. The caller serializes
// ticks, saves only the returned cursor in session storage, and owns totals.
(() => {
  'use strict';

  const ALARM = 'yadban-time';
  const IDLE_SECONDS = 120;
  const MAX_GAP_MS = 90_000;
  const directEvents = new Set(['activate', 'navigate', 'focus', 'enable', 'settings', 'start']);

  function day(ms = Date.now()) {
    const d = new Date(ms);
    const pad = n => String(n).padStart(2, '0');
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  }

  function host(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.hostname.toLowerCase().replace(/\.+$/, '');
      }
    } catch { /* A new tab can lack a URL until navigation starts. */ }
    return '';
  }

  function excluded(name, rules = []) {
    const normalized = name.toLowerCase().replace(/\.+$/, '');
    return rules.some(rule => {
      const suffix = rule.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
      return suffix && (normalized === suffix || normalized.endsWith('.' + suffix));
    });
  }

  function split(name, start, end) {
    const rows = [];
    while (start < end) {
      const d = new Date(start);
      // Advance on the elapsed-time axis even if a local hour repeats at DST.
      const withinHour = (d.getMinutes() * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
      const boundary = Math.min(end, start + 3_600_000 - withinHour);
      rows.push({ day: day(start), hour: d.getHours(), host: name, start, end: boundary });
      start = boundary;
    }
    return rows;
  }

  function install(api, onEvent) {
    api.tabs.onActivated.addListener(() => onEvent('activate'));
    api.tabs.onUpdated.addListener((_id, changes, tab) => {
      if (tab.active && changes.url) onEvent('navigate');
    });
    api.tabs.onRemoved.addListener(() => onEvent('removed'));
    api.tabs.onReplaced?.addListener(() => onEvent('replaced'));
    api.windows?.onFocusChanged?.addListener(id => {
      onEvent(id === api.windows.WINDOW_ID_NONE ? 'blur' : 'focus');
    });
    api.idle?.onStateChanged?.addListener(status => onEvent(status));
    api.alarms.onAlarm.addListener(alarm => {
      if (alarm.name === ALARM) onEvent('alarm');
    });
  }

  async function start(api) {
    api.idle?.setDetectionInterval?.(IDLE_SECONDS);
    // A worker wake-up must not postpone the next checkpoint by recreating it.
    const minutes = api.runtime?.getBrowserInfo ? 1 : 0.5;
    const current = await api.alarms.get(ALARM);
    if (current?.periodInMinutes === minutes) return;
    try {
      await api.alarms.create(ALARM, { periodInMinutes: minutes });
    } catch (error) {
      if (minutes === 1) throw error;
      await api.alarms.create(ALARM, { periodInMinutes: 1 });
    }
  }

  async function foreground(api, settings, previous, reason, now) {
    if (reason === 'blur' || reason === 'idle' || reason === 'locked') return null;
    const hasFocus = !!api.windows?.getLastFocused;
    const hasIdle = !!api.idle?.queryState;
    let tab;
    try {
      if (hasIdle && await api.idle.queryState(IDLE_SECONDS) !== 'active') return null;
      const query = { active: true };
      if (hasFocus) {
        const win = await api.windows.getLastFocused();
        if (!win?.focused || win.incognito || win.state === 'minimized') return null;
        query.windowId = win.id;
      } else {
        query.currentWindow = true;
      }
      [tab] = await api.tabs.query(query);
    } catch {
      // A closing window, missing permission or failed idle check stops counting.
      return null;
    }
    if (!tab?.active || tab.incognito || tab.discarded || tab.hidden) return null;
    const name = host(tab.url);
    if (!name || excluded(name, settings.excluded)) return null;
    const state = { host: name, at: now };
    // Firefox for Android cannot signal when another app takes focus. Limit
    // uncertain foreground time. Alarms and dashboard reads never renew it.
    if (!hasFocus || !hasIdle) {
      if (directEvents.has(reason)) state.until = now + IDLE_SECONDS * 1000;
      else if (previous?.host === name && previous.at <= now && previous.until > now) {
        state.until = previous.until;
      } else return null;
    }
    return state;
  }

  async function tick(api, previous, settings, reason, now = Date.now()) {
    if (!settings.enabled) return { state: null, segments: [] };
    let segments = [];
    // Close exactly the previous interval. A clock jump or a long suspension
    // creates a gap in the log instead of crediting sleep time to the last site.
    if (previous?.host && previous.at < now && now - previous.at <= MAX_GAP_MS &&
        !excluded(previous.host, settings.excluded)) {
      segments = split(previous.host, previous.at, Math.min(now, previous.until ?? now));
    }
    const state = await foreground(api, settings, previous, reason, now);
    return { state, segments };
  }

  globalThis.YadTime = Object.freeze({ day, host, excluded, install, start, tick });
})();
