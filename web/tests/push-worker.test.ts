import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('service worker revalidates account and deduplicates before generic notification', async () => {
  const handlers: Record<string, (event: any) => void> = {};
  const stored = new Map<string, number>();
  const shown: { title: string; options: { body: string; tag: string } }[] = [];
  let allowed = false, responseAccount = '', type: string | undefined;
  let activated = false, claimed = false;
  const db = {
    createObjectStore() {},
    close() {},
    transaction() {
      const tx: any = {
        objectStore: () => ({
          get(key: string) {
            const request: any = {};
            queueMicrotask(() => {
              request.result = stored.get(key);
              request.onsuccess();
              queueMicrotask(() => tx.oncomplete());
            });
            return request;
          },
          put(value: number, key: string) { stored.set(key, value); }
        })
      };
      return tx;
    }
  };
  const indexedDB = { open() {
    const request: any = { result: db };
    queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
  const self = {
    addEventListener(name: string, handler: (event: any) => void) { handlers[name] = handler; },
    skipWaiting: async () => { activated = true; },
    registration: { async showNotification(title: string, options: { body: string; tag: string }) {
      shown.push({ title, options });
    } },
    location: { origin: 'https://leaf.test' },
    clients: { matchAll: async () => [], openWindow: async () => {}, claim: async () => { claimed = true; } }
  };
  const fakeFetch = async (_url: string, init: RequestInit) => {
    responseAccount = (init.headers as Record<string, string>)['x-leaf-account'];
    assert.equal(init.redirect, 'error');
    return new Response(JSON.stringify({ current: allowed, type }), { status: 200 });
  };
  runInNewContext(readFileSync('static/push-worker.js', 'utf8'),
    { self, indexedDB, fetch: fakeFetch, URL, Date, Promise, encodeURIComponent });
  let lifecycle: Promise<void> | undefined;
  handlers.install({ waitUntil(value: Promise<void>) { lifecycle = value; } });
  await lifecycle;
  handlers.activate({ waitUntil(value: Promise<void>) { lifecycle = value; } });
  await lifecycle;
  assert.equal(activated && claimed, true);
  let id = crypto.randomUUID();
  const account = crypto.randomUUID();
  async function push() {
    let task: Promise<void> | undefined;
    handlers.push({ data: { json: () => ({ id, account }) }, waitUntil(value: Promise<void>) { task = value; } });
    await task;
  }
  await push();
  assert.equal(responseAccount, account);
  assert.equal(shown.length, 0);
  allowed = true;
  await push();
  await push();
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'Leaf');
  assert.equal(shown[0].options.body, 'You have a reminder in Leaf.');
  assert.equal(shown[0].options.tag, id);
  type = 'birthday';
  id = crypto.randomUUID();
  await push();
  assert.equal(shown[1].options.body, 'A birthday is coming up tomorrow. Open Leaf for details.');
});
