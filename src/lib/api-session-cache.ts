import { companies, defaultCompanyId } from '@/lib/companies';

type CachedResponse = {
  body: string;
  contentType: string;
  status: number;
  statusText: string;
};

type MarkedFetch = typeof window.fetch & { registerDeviceApiCache?: boolean };

const databaseName = 'register-device-api-cache';
const objectStoreName = 'responses';
const cachePrefix = 'register-api-cache:v2:';
const previousCachePrefix = 'register-api-cache:v1:';
const legacyEmployeeCachePrefix = 'employee-directory-cache:v1:';
const refreshing = new Set<string>();
let cacheGeneration = 0;
let databasePromise: Promise<IDBDatabase> | null = null;

function isCachedResponse(value: unknown): value is CachedResponse {
  if (typeof value !== 'object' || value === null) return false;
  const cached = value as Record<string, unknown>;
  return typeof cached.body === 'string'
    && typeof cached.contentType === 'string'
    && typeof cached.status === 'number'
    && typeof cached.statusText === 'string';
}

function requestDetails(input: RequestInfo | URL, init?: RequestInit) {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input), window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return null;
  if (url.pathname === '/api/my-salary-slips') return null;

  const method = (init?.method || request?.method || 'GET').toUpperCase();
  const authRoute = url.pathname.startsWith('/api/auth/');
  if (method === 'GET' && authRoute) return null;

  const storedCompanyId = document.cookie.split(';')
    .map(value => value.trim())
    .find(value => value.startsWith('register-company='))
    ?.slice('register-company='.length);
  let companyId: string = defaultCompanyId;
  if (storedCompanyId) {
    try {
      const decoded = decodeURIComponent(storedCompanyId);
      if (companies.some(company => company.id === decoded)) companyId = decoded;
    } catch (error) {
      console.warn('API cache company context could not be read.', error);
    }
  }

  return {
    method,
    key: `${cachePrefix}${companyId}:${url.pathname}${url.search}`,
  };
}

function openCacheDatabase(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.reject(new Error('Persistent browser storage is unavailable.'));
  }
  if (databasePromise) return databasePromise;

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(objectStoreName)) {
        request.result.createObjectStore(objectStoreName, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error || new Error('Persistent browser storage could not be opened.'));
  }).catch(error => {
    databasePromise = null;
    throw error;
  });
  databasePromise = opening;
  return opening;
}

async function readCache(key: string): Promise<CachedResponse | null> {
  try {
    const database = await openCacheDatabase();
    return await new Promise((resolve, reject) => {
      const request = database.transaction(objectStoreName, 'readonly').objectStore(objectStoreName).get(key);
      request.onsuccess = () => {
        const entry = request.result as { value?: unknown } | undefined;
        resolve(isCachedResponse(entry?.value) ? entry.value : null);
      };
      request.onerror = () => reject(request.error || new Error('Persistent API data could not be read.'));
    });
  } catch (error) {
    console.warn('API response cache could not be read.', error);
    return null;
  }
}

async function responseForCache(response: Response): Promise<CachedResponse | null> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) return null;
  const body = await response.text();
  try {
    JSON.parse(body);
  } catch {
    return null;
  }
  return { body, contentType, status: response.status, statusText: response.statusText };
}

async function writeCache(key: string, value: CachedResponse) {
  try {
    const database = await openCacheDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(objectStoreName, 'readwrite');
      transaction.objectStore(objectStoreName).put({ key, value });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Persistent API data could not be saved.'));
      transaction.onabort = () => reject(transaction.error || new Error('Persistent API data save was cancelled.'));
    });
  } catch (error) {
    console.warn('API response cache could not be saved.', error);
  }
}

export async function clearDeviceApiCache() {
  if (typeof window === 'undefined') return;
  cacheGeneration += 1;
  try {
    const database = await openCacheDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(objectStoreName, 'readwrite');
      transaction.objectStore(objectStoreName).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Persistent API data could not be cleared.'));
      transaction.onabort = () => reject(transaction.error || new Error('Persistent API data clear was cancelled.'));
    });
  } catch (error) {
    console.warn('Device API cache could not be cleared.', error);
  }
  try {
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(previousCachePrefix) || key?.startsWith(legacyEmployeeCachePrefix)) {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch (error) {
    console.warn('Previous session API cache could not be cleared.', error);
  }
}

async function refreshCache(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  key: string,
  generation: number,
  networkFetch: typeof window.fetch,
) {
  if (refreshing.has(key)) return;
  refreshing.add(key);
  try {
    const response = await networkFetch(input, { ...init, cache: 'no-store', signal: undefined });
    if (response.status === 401) {
      await clearDeviceApiCache();
      return;
    }
    if (!response.ok) return;
    const cachedResponse = await responseForCache(response.clone());
    if (!cachedResponse || generation !== cacheGeneration) return;
    const previous = await readCache(key);
    if (previous?.body !== cachedResponse.body) await writeCache(key, cachedResponse);
  } catch (error) {
    console.warn('Cached API data could not be refreshed.', error);
  } finally {
    refreshing.delete(key);
  }
}

export function installDeviceApiCache() {
  if (typeof window === 'undefined') return;
  const currentFetch = window.fetch as MarkedFetch;
  if (currentFetch.registerDeviceApiCache) return;
  const networkFetch = currentFetch.bind(window);

  const cachedFetch: typeof window.fetch = async (input, init) => {
    const details = requestDetails(input, init);
    if (!details) return networkFetch(input, init);

    if (details.method !== 'GET') {
      if (!navigator.onLine) {
        return new Response(JSON.stringify({ error: 'Changes cannot be saved while offline.' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const response = await networkFetch(input, init);
      if (response.ok) await clearDeviceApiCache();
      return response;
    }

    const cached = await readCache(details.key);
    if (cached) {
      if (navigator.onLine) {
        void refreshCache(input, init, details.key, cacheGeneration, networkFetch);
      }
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers: {
          'Content-Type': cached.contentType,
          'X-Register-Cache': 'hit',
        },
      });
    }

    const generation = cacheGeneration;
    const response = await networkFetch(input, init);
    if (response.status === 401) {
      await clearDeviceApiCache();
    } else if (response.ok) {
      const cachedResponse = await responseForCache(response.clone());
      if (cachedResponse && generation === cacheGeneration) await writeCache(details.key, cachedResponse);
    }
    return response;
  };

  Object.defineProperty(cachedFetch, 'registerDeviceApiCache', { value: true });
  window.fetch = cachedFetch;
}
