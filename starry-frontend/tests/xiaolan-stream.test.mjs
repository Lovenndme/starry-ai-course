import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('网页首发与重新监听都能持续接收长任务，离开时仍能断开', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    define: { 'location.hostname': '"localhost"', 'location.protocol': '"http:"' },
  });
  const { receiveTurn } = await vite.ssrLoadModule('/src/lib/xiaolan.ts').finally(() => vite.close());

  // Native AbortSignal.timeout uses a private clock. Drive it alongside
  // ordinary timers without having this test actually wait for an hour.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(AbortSignal, 'timeout', ms => {
    const timer = new AbortController();
    setTimeout(() => timer.abort(), ms);
    return timer.signal;
  });
  let stream, route;
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    route = url.split('/').at(-1);
    return new Response(new ReadableStream({
      start(controller) {
        stream = controller;
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        controller.enqueue(Buffer.from('event: snapshot\ndata: {}\n\n'));
      },
    }), { headers: { 'content-type': 'text/event-stream' } });
  });
  for (const watch of [false, true]) {
    for (const detach of [false, true]) {
      const controller = new AbortController();
      const first = Promise.withResolvers(), events = [];
      const job = receiveTurn({ sessionId: 'chat', requestId: 'one' }, watch, controller.signal, event => {
        events.push(event.type);
        first.resolve();
      });
      await Promise.race([first.promise, job]);
      assert.equal(route, watch ? 'watch' : 'turns');
      t.mock.timers.tick(65 * 60_000);
      if (detach) {
        controller.abort();
        await assert.rejects(job, { name: 'AbortError' });
      } else {
        stream.enqueue(Buffer.from(': ping\n\nevent: done\ndata: {}\n\n'));
        stream.close();
        await job;
        assert.deepEqual(events, ['snapshot', 'done']);
      }
    }
  }
});
