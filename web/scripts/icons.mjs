/** Render the site's leaf mark directly into the PNG sizes used by install surfaces. */
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';

const assets = new URL('../static/', import.meta.url);
const svg = await readFile(new URL('icon.svg', assets), 'utf8');
const browser = await chromium.launch({ executablePath: process.env.LEAF_BROWSER || undefined });
try {
  const page = await browser.newPage();
  for (const [name, size, padded] of [
    ['icon-192', 192, false],
    ['icon-512', 512, false],
    ['apple-touch-icon-v5', 180, true],
    ['icon-maskable', 512, true]
  ]) {
    const encoded = await page.evaluate(
      async ({ svg, size, padded }) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        const leaf = new Image();
        leaf.src =
          'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(svg.replace('<svg ', `<svg width="${size}" height="${size}" `));
        await leaf.decode();
        // Keep the whole mark inside the circular safe area when an OS crops the tile.
        const inset = padded ? Math.round(size * 0.2) : 0;
        if (padded) {
          ctx.fillStyle = '#151819';
          ctx.fillRect(0, 0, size, size);
        }
        ctx.drawImage(leaf, inset, inset, size - 2 * inset, size - 2 * inset);
        return canvas.toDataURL('image/png').split(',')[1];
      },
      { svg, size, padded }
    );
    const png = Buffer.from(encoded, 'base64');
    await writeFile(new URL(name + '.png', assets), png);
    if (name === 'apple-touch-icon-v5') await writeFile(new URL('apple-touch-icon.png', assets), png);
  }
} finally {
  await browser.close();
}
