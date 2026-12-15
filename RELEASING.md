# Releasing an update to the Chrome Web Store

1. **Make the change** in `ext/` (content.js, background.js, popup.*, content.css).
2. **Bump the version** in `ext/manifest.json` (e.g. 0.3.0 → 0.3.1). The store rejects a zip whose version isn't higher than the live one.
3. **Test locally**
   - `npm install && npm run build` (first time, or after dependency changes; downloads the person model once)
   - `chrome://extensions` → Developer mode → Load unpacked → pick `ext/` (or click the reload icon on the existing card), then reload your tabs.
   - Check a few sites with images (and the popup settings).
4. **Build the package:** `npm run package` → `dist/shmirat-einayim.zip` (~17 MB).
5. **Commit and tag**
   ```
   git add -A && git commit -m "vX.Y.Z: <what changed>"
   git tag vX.Y.Z && git push && git push --tags
   ```
6. **Upload:** Chrome Web Store developer dashboard → the item → **Package** → **Upload new package** → choose the zip.
7. **Update the listing** if features or permissions changed: Store listing description, Privacy tab justifications, `PRIVACY.md`. New or broader permissions trigger a longer review and can disable the extension for existing users until they accept.
8. **Submit for review.** Choose "publish manually" so you can check before it goes live.
9. **Edge (if listed):** upload the same zip in Microsoft Partner Center → the extension → Update.

Notes
- You can't upload a new package while a submission is pending review; cancel the submission first, or wait.
- Store assets (icon, promo tile, screenshot) live in `store-assets/`.
- Privacy policy URL: https://github.com/krupikivan/shmirat-einayim/blob/main/PRIVACY.md
