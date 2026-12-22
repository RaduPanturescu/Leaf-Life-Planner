import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const staticFile = (name: string) => new URL(`../static/${name}`, import.meta.url);
const publicIcons = 'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/';

test('Android manifest uses authenticated retrieval and pinned public icons', async () => {
  const html = await readFile(new URL('../src/app.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest\?v=5" crossorigin="use-credentials"\s*\/>/);
  const manifest = JSON.parse(await readFile(staticFile('manifest.webmanifest'), 'utf8')) as {
    start_url: string;
    icons: { src: string; sizes: string; type: string; purpose: string }[];
  };
  assert.equal(manifest.start_url, '/');
  assert.deepEqual(manifest.icons, [
    { src: publicIcons + 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: publicIcons + 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: publicIcons + 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    { src: publicIcons + 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]);
  for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['icon-maskable.png', 512]] as const) {
    const png = await readFile(staticFile(name));
    assert.deepEqual(png.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('iOS link points to the pinned public logo and fallback contains the 180px Leaf logo', async () => {
  const html = await readFile(new URL('../src/app.html', import.meta.url), 'utf8');
  assert.match(
    html,
    /<link rel="apple-touch-icon" sizes="180x180" href="https:\/\/raw\.githubusercontent\.com\/RaduPanturescu\/Leaf-Life-Planner\/04f01fdb8fe221b66f3748786b4d134546567b68\/web\/static\/apple-touch-icon-v5\.png" referrerpolicy="no-referrer"\s*\/>/
  );
  const png = await readFile(staticFile('apple-touch-icon-v5.png'));
  assert.deepEqual(png, await readFile(staticFile('apple-touch-icon.png')));
  assert.deepEqual(png.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 180);
  assert.equal(png.readUInt32BE(20), 180);
  assert.deepEqual([...png.subarray(24, 29)], [8, 6, 0, 0, 0]);

  const idat: Buffer[] = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idat.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
    if (type === 'IEND') break;
  }
  const encoded = inflateSync(Buffer.concat(idat));
  const width = 180 * 4;
  assert.equal(encoded.length, 180 * (width + 1));
  const pixels = Buffer.alloc(180 * width);
  for (let y = 0; y < 180; y++) {
    const filter = encoded[y * (width + 1)];
    assert.ok(filter <= 4);
    for (let x = 0; x < width; x++) {
      const left = x >= 4 ? pixels[y * width + x - 4] : 0;
      const above = y ? pixels[(y - 1) * width + x] : 0;
      const upperLeft = y && x >= 4 ? pixels[(y - 1) * width + x - 4] : 0;
      const p = left + above - upperLeft;
      const distances = [Math.abs(p - left), Math.abs(p - above), Math.abs(p - upperLeft)];
      const paeth =
        distances[0] <= distances[1] && distances[0] <= distances[2]
          ? left
          : distances[1] <= distances[2]
            ? above
            : upperLeft;
      const predictor = [0, left, above, Math.floor((left + above) / 2), paeth][filter];
      pixels[y * width + x] = (encoded[y * (width + 1) + x + 1] + predictor) & 255;
    }
  }
  const colorAt = (x: number, y: number) => [
    ...pixels.subarray(y * width + x * 4, y * width + x * 4 + 4)
  ];
  assert.deepEqual(colorAt(0, 0), [21, 24, 25, 255]);
  assert.deepEqual(colorAt(70, 105), [160, 235, 213, 255]);
  assert.deepEqual(colorAt(110, 75), [112, 225, 191, 255]);
});

test('both touch icon URLs serve PNG without application authentication in local static routing', async () => {
  const vite = await createViteServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    publicDir: 'static',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true },
    appType: 'custom'
  });
  const server = createServer(vite.middlewares);
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const expected = await readFile(staticFile('apple-touch-icon-v5.png'));
    for (const path of ['/apple-touch-icon-v5.png', '/apple-touch-icon.png']) {
      const response: Response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        redirect: 'manual'
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type') ?? '', /^image\/png\b/);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    await vite.close();
  }
});
