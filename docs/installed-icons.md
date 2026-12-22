# Installed Leaf icons

The iPhone home-screen icon is a 180×180 PNG of the Leaf mark, linked at
`/apple-touch-icon-v5.png`; `/apple-touch-icon.png` is the conventional fallback.
Both are non-sensitive static assets, not planner data. The manifest's icons are
for other install surfaces. The current app has no service worker; Cloudflare
serves static files before the SvelteKit authentication hook, but Access can
still protect them. The `web/_headers` rules require revalidation for both touch
icons. The app's dynamic responses remain private and no-store.

Cloudflare Access is an outer gate and can intercept icon fetches before they
reach Leaf, including fetches without the browser's login cookies. If so, an
iPhone may display a generic initial instead. Keep the hostname-wide Access
policy and no-bypass guidance in the README. Deploying the code does not change
Access configuration. If icon retrieval is blocked, the administrator should
separately review any narrowly scoped Access configuration against the security
requirements; no configuration change is automatic or assumed necessary.

After deployment, verify each icon can be retrieved in the intended signed-in
installation flow: check for status 200, `Content-Type: image/png`, a
revalidating cache header, and the actual image rather than a login page. Check
without cookies or authorization as well to diagnose whether Access intercepts
icon requests; a redirect or denial is consistent with the existing protection.
Test each hostname and verify `/`, `/action`, and a sample attachment remain
protected without a session. An existing iOS shortcut may retain its old icon:
reload in Safari and remove and re-add the home-screen shortcut if needed.

When the mark changes, run `node scripts/icons.mjs` in `web/` with Playwright
Chromium installed or `LEAF_BROWSER` set. Give the touch icon a new filename in
the generator and `src/app.html`, and retain the unversioned fallback. Review
icon retrieval after deployment. Update the manifest versions for its changed images.
Run `npx tsx --test tests/install-icon.test.ts` for local checks.
