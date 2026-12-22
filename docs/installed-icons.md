# Installed Leaf icons

The iPhone home-screen icon is a 180×180 PNG of the Leaf mark. The touch icon
link points to the public GitHub copy pinned to a specific commit, so iOS can
retrieve it without an Access session. GitHub receives the icon request; the
link requests no referrer. The local `/apple-touch-icon-v5.png` and conventional
`/apple-touch-icon.png` remain available but can be protected by Access. These
are non-sensitive static assets, not planner data. The Android manifest also
links to pinned public copies of the 192px, 512px, maskable and SVG icons.
The same-origin manifest link uses credentials so a signed-in browser can fetch
it through Access; GitHub receives requests for the public icons. The current
app has no service worker; the app's dynamic responses remain private and no-store.

Cloudflare Access is an outer gate and can intercept same-origin icon fetches
without browser login cookies. Keep the hostname-wide Access policy and no-bypass
guidance in the README. Deploying the code does not change Access configuration.

After deployment, verify the manifest loads while signed in and the public icon
URLs return status 200, the expected image content type, and the actual images
without cookies or authorization. Test each app hostname and verify `/`, `/action`,
and a sample attachment remain protected without a session. Existing shortcuts
may retain old icons: reload in Safari or Chrome and remove and re-add them if
needed. Confirm the results on physical iPhone and Android devices.

When the mark changes, run `node scripts/icons.mjs` in `web/` with Playwright
Chromium installed or `LEAF_BROWSER` set. Publish the new PNG to the public
repository first, then update the pinned commit and filename in `src/app.html`,
the manifest icon URLs, the matching CSP in `svelte.config.js`, and the icon
tests. Retain the unversioned fallback and update the manifest link version.
Review icon retrieval after deployment. Run `npx tsx --test
tests/install-icon.test.ts` for local checks.
