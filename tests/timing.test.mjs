import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/timing.js';

const { tick, start, day, install, host, excluded } = globalThis.YadTime;
const settings = { enabled: true, excluded: ['private.example'] };
const time = new Date(2026, 9, 20, 11, 0, 0).getTime();

function event() {
  const listeners = [];
  return {
    addListener: callback => listeners.push(callback),
    fire: (...args) => listeners.forEach(listener => listener(...args)),
  };
}

function fixture() {
  const tab = { active: true, url: 'https://books.example/a?personal=123' };
  const win = { id: 51, focused: true };
  const alarms = new Map();
  const api = {
    tabs: {
      onActivated: event(), onUpdated: event(), onRemoved: event(), onReplaced: event(),
      async query(opts) {
        api.lastQuery = opts;
        return [tab];
      },
    },
    windows: {
      WINDOW_ID_NONE: -1, onFocusChanged: event(), getLastFocused: async () => win,
    },
    idle: {
      onStateChanged: event(),
      queryState: async () => 'active',
      setDetectionInterval(seconds) { api.interval = seconds; },
    },
    alarms: {
      onAlarm: event(), get: async name => alarms.get(name),
      async create(name, options) { alarms.set(name, options); },
    },
  };
  return { api, tab, win, alarms };
}

test('URLs reduce to hostnames, ignoring user information, path, query and fragment', () => {
  assert.equal(host('https://person@WWW.Example.Org.:8888/id?secret=2#name'), 'www.example.org');
  assert.equal(host('http://127.0.0.1:8080/'), '127.0.0.1');
  assert.equal(host('https://مثال.ایران/'), new URL('https://مثال.ایران').hostname);
  for (const url of ['chrome://settings', 'file:///document', 'about:blank', 'data:text/plain,secret',
    'blob:https://example.org/1', 'bad url', undefined]) assert.equal(host(url), '');
  assert.equal(excluded('private.example', settings.excluded), true);
  assert.equal(excluded('a.Private.EXAMPLE.', settings.excluded), true);
  assert.equal(excluded('notprivate.example', settings.excluded), false);
  assert.equal(excluded('private.example.org', settings.excluded), false);
});

test('disabled timer makes no browser queries and discards the cursor', async () => {
  const prev = { host: 'books.example', at: time };
  const result = await tick({}, prev, { enabled: false }, 'alarm', time + 1_000);
  assert.deepEqual(result, { state: null, segments: [] });
});

test('foreground changes close exactly one interval against the former site', async () => {
  const { api, tab } = fixture();
  const first = await tick(api, null, settings, 'start', time);
  assert.deepEqual(api.lastQuery, { windowId: 51, active: true });
  assert.deepEqual(first, { state: { host: 'books.example', at: time }, segments: [] });
  tab.url = 'https://chat.example/search?q=abc';
  const next = await tick(api, first.state, settings, 'activate', time + 2_000);
  assert.deepEqual(next.state, { host: 'chat.example', at: time + 2_000 });
  assert.deepEqual(next.segments, [
    { day: '2026-10-20', hour: 11, host: 'books.example', start: time, end: time + 2_000 },
  ]);
  const duplicate = await tick(api, next.state, settings, 'snapshot', time + 2_000);
  assert.deepEqual(duplicate.segments, []);
  const last = await tick(api, duplicate.state, settings, 'blur', time + 5_000);
  assert.equal(last.state, null);
  assert.deepEqual(last.segments, [
    { day: '2026-10-20', hour: 11, host: 'chat.example', start: time + 2_000, end: time + 5_000 },
  ]);
});

test('private, excluded, unsupported and inactive views never start a cursor', async () => {
  const changes = [
    ({ win }) => { win.focused = false; },
    ({ win }) => { win.incognito = true; },
    ({ win }) => { win.state = 'minimized'; },
    ({ tab }) => { tab.incognito = true; },
    ({ tab }) => { tab.url = 'https://finance.private.example'; },
    ({ tab }) => { tab.url = 'moz-extension://local/settings.html'; },
    ({ tab }) => { tab.active = false; },
    ({ tab }) => { tab.discarded = true; },
    ({ tab }) => { tab.hidden = true; },
    ({ api }) => { api.idle.queryState = async () => 'locked'; },
    ({ api }) => { api.idle.queryState = async () => 'idle'; },
    ({ api }) => { api.tabs.query = async () => []; },
    ({ api }) => { api.tabs.query = async () => { throw new Error('window closed'); }; },
  ];
  for (const change of changes) {
    const f = fixture();
    change(f);
    const result = await tick(f.api, null, settings, 'activate', time);
    assert.deepEqual(result, { state: null, segments: [] }, String(change));
  }
});

test('idle stops immediately and later returning to active omits the idle interval', async () => {
  const { api } = fixture();
  for (const status of ['idle', 'locked']) {
    const previous = { at: time, host: 'books.example' };
    const stop = await tick(api, previous, settings, status, time + 500);
    assert.equal(stop.state, null);
    assert.equal(stop.segments[0].end - stop.segments[0].start, 500);
    const after = await tick(api, stop.state, settings, 'active', time + 25_000);
    assert.equal(after.state.at, time + 25_000);
    assert.deepEqual(after.segments, []);
  }
});

test('local hour and midnight preserve milliseconds and calendar rollover', async () => {
  const { api } = fixture();
  for (const hour of [0, 12]) {
    const boundary = new Date(2027, 0, 1, hour).getTime();
    const previous = { at: boundary - 10_048, host: 'books.example' };
    const { segments } = await tick(api, previous, settings, 'alarm', boundary + 290);
    assert.deepEqual(segments, [
      { day: hour ? '2027-01-01' : '2026-12-31', hour: hour ? 11 : 23,
        host: previous.host, start: previous.at, end: boundary },
      { day: '2027-01-01', hour, host: previous.host, start: boundary, end: boundary + 290 },
    ]);
    assert.equal(day(boundary), '2027-01-01');
  }
});

test('sleep, clock rollback and a newly excluded site do not earn time', async () => {
  const { api } = fixture();
  for (const prev of [
    { at: time - 90_001, host: 'books.example' },
    { at: time + 10_000, host: 'books.example' },
    { at: time - 200, host: 'secure.private.example' },
  ]) {
    const result = await tick(api, prev, settings, 'snapshot', time);
    assert.deepEqual(result.segments, []);
    assert.equal(result.state.at, time);
  }
});

test('without focus or idle detection, passive events cannot prolong the two-minute cap', async () => {
  for (const key of ['windows', 'idle']) {
    const { api } = fixture();
    delete api[key];
    const begin = await tick(api, null, settings, 'activate', time);
    if (key === 'windows') assert.deepEqual(api.lastQuery, { active: true, currentWindow: true });
    const check = await tick(api, begin.state, settings, 'alarm', time + 60_000);
    const stop = await tick(api, check.state, settings, 'snapshot', time + 130_000);
    assert.equal(stop.segments[0].end, time + 120_000);
    assert.equal(stop.state, null);
    const later = await tick(api, null, settings, 'alarm', time + 200_000);
    assert.equal(later.state, null);
    const newPage = await tick(api, null, settings, 'navigate', time + 210_000);
    assert.equal(newPage.state.until, time + 330_000);
  }
});

test('listeners ignore background navigations and unrelated alarms', () => {
  const { api, tab } = fixture();
  const events = [];
  install(api, reason => events.push(reason));
  api.tabs.onActivated.fire();
  api.tabs.onUpdated.fire(1, { title: 'changed' }, tab);
  api.tabs.onUpdated.fire(1, { url: 'https://test.example' }, { active: false });
  api.tabs.onUpdated.fire(1, { url: 'https://test.example' }, tab);
  api.windows.onFocusChanged.fire(-1);
  api.windows.onFocusChanged.fire(5);
  api.idle.onStateChanged.fire('locked');
  api.alarms.onAlarm.fire({ name: 'other' });
  api.alarms.onAlarm.fire({ name: 'yadban-time' });
  assert.deepEqual(events, ['activate', 'navigate', 'blur', 'focus', 'locked', 'alarm']);
});

test('worker restart preserves the active heartbeat and Firefox uses a minute', async () => {
  for (const firefox of [true, false]) {
    const { api, alarms } = fixture();
    if (firefox) api.runtime = { getBrowserInfo() {} };
    await start(api);
    const alarm = alarms.get('yadban-time');
    assert.equal(alarm.periodInMinutes, firefox ? 1 : 0.5);
    assert.equal(api.interval, 120);
    await start(api);
    assert.equal(alarms.get('yadban-time'), alarm);
  }
});

test('mobile worker restore cannot restart an expired foreground estimate', async () => {
  const { api } = fixture();
  delete api.windows;
  const begun = await tick(api, null, settings, 'start', time);
  const restored = await tick(api, begun.state, settings, 'restore', time + 30_000);
  assert.equal(restored.state.until, time + 120_000);
  const expired = await tick(api, restored.state, settings, 'restore', time + 121_000);
  assert.equal(expired.state, null);
  assert.deepEqual(expired.segments, []); // Suspension exceeded the 90-second gap limit.
  const later = await tick(api, null, settings, 'restore', time + 150_000);
  assert.deepEqual(later, { state: null, segments: [] });
});

test('foreground API failures stop the cursor instead of assuming an active page', async () => {
  for (const name of ['getLastFocused', 'queryState']) {
    const { api } = fixture();
    const group = name === 'getLastFocused' ? api.windows : api.idle;
    group[name] = async () => { throw new Error('browser state unavailable'); };
    assert.deepEqual(await tick(api, null, settings, 'start', time), { state: null, segments: [] });
  }
});
