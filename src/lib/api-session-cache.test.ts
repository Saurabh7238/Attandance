import assert from 'node:assert/strict';
import test from 'node:test';
import { clearDeviceApiCache, installDeviceApiCache } from './api-session-cache';

function createIndexedDb() {
  type Handler = ((event: Event) => void) | null;
  const records = new Map<string, unknown>();
  const database = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const transaction: {
        oncomplete: Handler;
        onerror: Handler;
        onabort: Handler;
        objectStore: () => {
          get: (key: string) => { result?: unknown; onsuccess: Handler; onerror: Handler; error?: Error };
          put: (entry: { key: string }) => void;
          clear: () => void;
        };
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get(key) {
            const request: { result?: unknown; onsuccess: Handler; onerror: Handler; error?: Error } = {
              result: records.get(key),
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => request.onsuccess?.(new Event('success')));
            return request;
          },
          put(entry) {
            records.set(entry.key, entry);
            queueMicrotask(() => transaction.oncomplete?.(new Event('complete')));
          },
          clear() {
            records.clear();
            queueMicrotask(() => transaction.oncomplete?.(new Event('complete')));
          },
        }),
      };
      return transaction;
    },
  };
  const indexedDB = {
    open() {
      const request: {
        result: typeof database;
        onsuccess: Handler;
        onerror: Handler;
        onupgradeneeded: Handler;
        error?: Error;
      } = { result: database, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => request.onsuccess?.(new Event('success')));
      return request;
    },
  };
  return { indexedDB, records };
}

test('persists cached API data across app reloads and invalidates it after a successful update', async () => {
  const storage = createIndexedDb();
  const legacySessionStorage = {
    length: 0,
    key: () => null,
    removeItem: () => {},
  };
  let version = 1;
  const networkFetch: typeof window.fetch = async (_input, init) => new Response(
    JSON.stringify(init?.method && init.method !== 'GET' ? { saved: true } : { version }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
  const fakeNavigator = { onLine: true };
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { origin: 'https://register.test' }, indexedDB: storage.indexedDB, sessionStorage: legacySessionStorage, fetch: networkFetch },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { cookie: 'register-company=green-flow-engineers' },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: fakeNavigator,
  });

  try {
    installDeviceApiCache();
    const url = '/api/dashboard?date=2026-12-16';
    const initial = await window.fetch(url);
    assert.deepEqual(await initial.json(), { version: 1 });
    const salarySlips = await window.fetch('/api/my-salary-slips');
    assert.deepEqual(await salarySlips.json(), { version: 1 });
    assert.equal(salarySlips.headers.get('X-Register-Cache'), null);
    assert.equal(storage.records.size, 1);

    fakeNavigator.onLine = false;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { origin: 'https://register.test' }, indexedDB: storage.indexedDB, sessionStorage: legacySessionStorage, fetch: networkFetch },
    });
    installDeviceApiCache();
    const offline = await window.fetch(url);
    assert.deepEqual(await offline.json(), { version: 1 });
    const blockedUpdate = await window.fetch('/api/settings', { method: 'PATCH' });
    assert.equal(blockedUpdate.status, 503);
    assert.equal(storage.records.size, 1);
    fakeNavigator.onLine = true;

    version = 2;
    const cached = await window.fetch(url, { cache: 'no-store' });
    assert.equal(cached.headers.get('X-Register-Cache'), 'hit');
    assert.deepEqual(await cached.json(), { version: 1 });
    await new Promise(resolve => setTimeout(resolve, 0));

    const refreshed = await window.fetch(url);
    assert.deepEqual(await refreshed.json(), { version: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));

    version = 3;
    await window.fetch('/api/settings', { method: 'PATCH' });
    assert.equal(storage.records.size, 0);
    const afterUpdate = await window.fetch(url);
    assert.deepEqual(await afterUpdate.json(), { version: 3 });
    await clearDeviceApiCache();
    assert.equal(storage.records.size, 0);
  } finally {
    await clearDeviceApiCache();
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});
