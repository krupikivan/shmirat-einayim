# Roadmap

Current version: 0.3.0 (Chrome Web Store version under review is older; upload `dist/shmirat-einayim.zip` as an update after approval).

## Planned
- **Firefox / Firefox for Android port** – same code; separate manifest (`background.scripts`, `browser_specific_settings.gecko.id`), promise wrapper, publish on addons.mozilla.org. Add `npm run package:firefox`.
- **Microsoft Edge listing** – same zip, publish via Partner Center.
- **Android browser app (Play Store)** – WebView-based browser with the same blur logic, for people who stay on Chrome.
- **iPhone Safari extension** – wrap via Xcode's Safari web-extension converter (needs Apple Developer Program).
- **Share models across tabs** – one offscreen document instead of ~200 MB per tab.
- **CSS `background-image` thumbnails** – blur via overlay layer.
- **Better classifier** – larger gender model; more test images of men/women for tuning the skin-share threshold.
