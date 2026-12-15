# Shmirat Einayim (שמירת עיניים)

Chrome extension (MV3) that blurs images and video thumbnails containing women, until you choose to reveal them. Everything runs locally; nothing is collected or sent anywhere. Best-effort: it can miss images and should not be your only safeguard.

## Setup
```
npm install
npm run build        # copies face-api + models into ext/
```
Then `chrome://extensions` → Developer mode → Load unpacked → select `ext/`.

## How it works
- `content.css` blurs every `<img>` until it is classified (blur-first).
- `content.js` watches images near the viewport, classifies one at a time with face-api (TinyFaceDetector + age/gender net), then marks each `data-bfx="ok"` or `"blur"`.
- `background.js` fetches cross-origin image bytes (page canvases can't read them) and lazily injects the ML bundle.
- Alt+click an image to reveal / re-blur it. Popup: enable, pause per site, blur strength, sensitivity.

## Known limits
Images plus the first frame / poster of `<video>` elements (not frames shown after you press play), no CSS backgrounds, shadow DOM, or iframes. **Strict** (on by default) blurs any image containing a person unless every person's face is confidently male; this catches body shots, turned or covered faces, bikini/beach photos, and mixed groups. Turn it off in the popup to blur only when a face is read as female. People are found with a COCO-SSD detector (downloaded by `npm run build`), then each person's head-and-shoulders is cropped, upscaled and re-checked for a face and gender. Gender classification is imperfect.

## Publishing
`npm run package` builds `dist/shmirat-einayim.zip` (upload it in the Chrome Web Store developer dashboard). See [PRIVACY.md](PRIVACY.md).

### Microsoft Edge
Edge uses the same package, no code changes. Publish `dist/shmirat-einayim.zip` through Microsoft Partner Center → Edge → Extensions (free registration). Reuse the Chrome listing text, icons, screenshot and privacy policy URL.

## License
MIT
