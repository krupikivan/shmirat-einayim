(() => {
  const ATTR = 'data-bfx'; // "ok" | "blur" | "revealed"; absent = not classified yet (blurred)
  const ROOT_ATTR = 'data-bfx-on';
  const DEFAULTS = { enabled: true, blurPx: 20, threshold: 0.5, minSize: 64, strict: false, disabledHosts: [] };
  const MAX_DIM = 640; // downscale before detection
  const MIN_FACE = 24; // ignore faces smaller than this (px, after downscale)
  const PERSON_MIN = 0.3; // person-detector confidence to count as "a person is here"
  const CACHE_MAX = 2000;

  const root = document.documentElement;
  let settings = { ...DEFAULTS };
  let modelFailed = false;

  const state = new Map(); // <img>/<video> -> { res: Result|null, tried: string|null (signature of the sources last analysed), revealed: boolean }
  // Result = { female: max P(female) over faces, hasFace: boolean, person: max P(person)|null (null = not run) }
  const visible = new Set(); // elements near the viewport
  const resultCache = new Map(); // key (image url, 'poster:'+url, 'frame:'+videoSrc) -> Result
  const ZERO = () => ({ female: 0, hasFace: false, person: 0 });
  const inflight = new Map(); // key -> Promise<Result>

  const isActive = () =>
    settings.enabled && !modelFailed && !settings.disabledHosts.includes(location.hostname);

  // Blur-first: assume active until settings load, so nothing flashes unblurred.
  root.setAttribute(ROOT_ATTR, '');

  // ---------- settings ----------
  chrome.storage.local.get(DEFAULTS).then((s) => {
    settings = { ...DEFAULTS, ...s };
    applySettings();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const k in changes) settings[k] = changes[k].newValue;
    applySettings();
  });

  function applySettings() {
    root.style.setProperty('--bfx-blur', `${settings.blurPx}px`);
    if (isActive()) root.setAttribute(ROOT_ATTR, '');
    else root.removeAttribute(ROOT_ATTR);
    for (const [img, st] of state) {
      // Strict mode turned on: faceless images analysed earlier have no person verdict yet.
      if (settings.strict && st.res && !st.res.hasFace && st.res.person === null) st.tried = null;
      decide(img); // threshold may have changed
    }
    schedule();
  }

  // ---------- tracking <img> elements ----------
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      schedule();
    },
    { rootMargin: '300px' }
  );

  function track(el) {
    if (state.has(el)) return;
    state.set(el, { res: null, tried: null, revealed: false });
    if (el.tagName === 'VIDEO') {
      el.addEventListener('loadeddata', schedule); // first frame available → new source to analyse
      el.addEventListener('emptied', () => refresh(el, true)); // src changed: forget the old verdict
    } else {
      el.addEventListener('load', () => refresh(el));
    }
    io.observe(el);
  }

  function untrack(el) {
    state.delete(el);
    visible.delete(el);
    io.unobserve(el);
  }

  // What we can analyse right now for this element. <img>: its current file.
  // <video>: its poster (if any) and its first decoded frame (once available).
  function sources(el) {
    if (el.tagName === 'IMG') {
      const url = el.currentSrc || el.src;
      return url && el.complete && el.naturalWidth > 0 ? [{ key: url, load: () => loadBitmap(url, el) }] : [];
    }
    const out = [];
    if (el.poster) out.push({ key: 'poster:' + el.poster, load: () => loadBitmap(el.poster, null) });
    if (el.currentSrc && el.readyState >= 2) {
      const src = el.currentSrc;
      out.push({ key: 'frame:' + src, load: () => frameBitmap(el, src) });
    }
    return out;
  }
  const sigOf = (el) => sources(el).map((s) => s.key).join('|');

  // The source changed (lazy-load swap, srcset change, new poster): back to blurred + unclassified.
  function refresh(el, force = false) {
    const st = state.get(el);
    if (!st) return;
    if (!force && st.tried === sigOf(el) && st.res !== null) return;
    st.res = null;
    st.tried = null;
    el.removeAttribute(ATTR);
    schedule();
  }

  const MEDIA = 'img,video';
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(MEDIA)) track(node);
    node.querySelectorAll?.(MEDIA).forEach(track);
  }

  function unscan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(MEDIA)) untrack(node);
    node.querySelectorAll?.(MEDIA).forEach(untrack);
  }

  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') {
        // <source src> changes belong to the parent <video>
        const el = m.target.tagName === 'SOURCE' ? m.target.parentElement : m.target;
        if (el?.matches?.(MEDIA)) {
          track(el);
          refresh(el);
        }
        continue;
      }
      m.removedNodes.forEach(unscan);
      m.addedNodes.forEach(scan);
    }
  }).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'srcset', 'poster'],
  });

  scan(root);
  document.addEventListener('DOMContentLoaded', () => scan(root));

  // Alt+click toggles a single image between blurred and revealed.
  document.addEventListener(
    'click',
    (e) => {
      const img = e.altKey && e.target?.matches?.(MEDIA) ? e.target : null;
      const st = img && state.get(img);
      if (!st || st.res === null) return;
      e.preventDefault();
      e.stopPropagation();
      st.revealed = !st.revealed;
      decide(img);
    },
    true
  );

  // ---------- decision ----------
  function decide(img) {
    const st = state.get(img);
    if (!st || st.res === null) return; // stays blurred until classified
    if (st.revealed) img.setAttribute(ATTR, 'revealed');
    else img.setAttribute(ATTR, shouldBlur(st.res) ? 'blur' : 'ok');
  }

  function shouldBlur(res) {
    if (res.hasFace) return res.female >= settings.threshold;
    // No usable face: only Strict mode blurs, and only if a person was found.
    return settings.strict && res.person !== null && res.person >= PERSON_MIN;
  }

  // ---------- work queue (one image at a time) ----------
  let pumping = false;
  function schedule() {
    if (!pumping) pump();
  }

  function needsWork(el, st) {
    const sig = sigOf(el);
    return !!sig && sig !== st.tried;
  }

  function nextImage() {
    for (const el of visible) {
      const st = state.get(el);
      if (!st || !el.isConnected) {
        visible.delete(el);
        continue;
      }
      if (needsWork(el, st)) return el;
    }
    return null;
  }

  async function pump() {
    pumping = true;
    try {
      while (isActive()) {
        const el = nextImage();
        if (!el) break;
        await process(el).catch((e) => console.debug('[Shmirat Einayim] failed, leaving blurred:', e));
      }
    } finally {
      pumping = false;
    }
  }

  async function process(el) {
    const st = state.get(el);
    const srcs = sources(el);
    const sig = srcs.map((s) => s.key).join('|');
    st.tried = sig;

    if (el.tagName === 'IMG' && (el.naturalWidth < settings.minSize || el.naturalHeight < settings.minSize)) {
      st.res = ZERO();
      return decide(el);
    }
    const parts = [];
    for (const s of srcs) parts.push(await analyze(s.key, s.load));
    if (!state.has(el) || st.tried !== sig) return; // changed while we were working
    st.res = {
      female: Math.max(...parts.map((r) => r.female)),
      hasFace: parts.some((r) => r.hasFace),
      person: parts.some((r) => r.person === null) ? null : Math.max(...parts.map((r) => r.person)),
    };
    console.debug('[Shmirat Einayim]', JSON.stringify(st.res), sig);
    decide(el);
  }

  // ---------- classification ----------
  const complete = (r) => r && (r.hasFace || !settings.strict || r.person !== null);

  async function analyze(key, load) {
    const cached = resultCache.get(key);
    if (complete(cached)) return cached;
    if (inflight.has(key)) {
      const r = await inflight.get(key);
      if (complete(r)) return r;
    }
    const p = (async () => {
      const bmp = await load();
      if (!bmp) return ZERO(); // e.g. SVG: not a photo
      if (bmp.width < settings.minSize || bmp.height < settings.minSize) {
        bmp.close?.();
        return ZERO();
      }
      try {
        await ensureModel();
        drawToCanvas(bmp);
        const res = cached ?? (await detectFaces());
        if (!res.hasFace && settings.strict && res.person === null) {
          await ensurePersonModel();
          res.person = await detectPerson();
        }
        return res;
      } finally {
        bmp.close?.();
      }
    })();
    inflight.set(key, p);
    try {
      const r = await p;
      if (resultCache.size >= CACHE_MAX) resultCache.delete(resultCache.keys().next().value);
      resultCache.set(key, r);
      return r;
    } finally {
      inflight.delete(key);
    }
  }

  function sameOrigin(url) {
    try {
      return new URL(url, location.href).origin === location.origin;
    } catch {
      return false;
    }
  }

  // A bitmap from a cross-origin source without CORS can't be read back; detect that up front.
  // (Fresh canvas each time: drawing an unreadable bitmap taints a canvas for good.)
  function isClean(bmp) {
    try {
      const probe = document.createElement('canvas');
      probe.width = probe.height = 1;
      const c = probe.getContext('2d', { willReadFrequently: true });
      c.drawImage(bmp, 0, 0, 1, 1);
      c.getImageData(0, 0, 1, 1);
      return true;
    } catch {
      return false;
    }
  }

  function b64ToBlob(b64, mime) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  // `el` is the <img> itself when we have one (cheap path); null for posters.
  async function loadBitmap(url, el) {
    if (/^data:image\/svg/i.test(url)) return null;
    if (el && (/^(data|blob):/i.test(url) || sameOrigin(url))) {
      try {
        const bmp = await createImageBitmap(el);
        if (isClean(bmp)) return bmp;
        bmp.close();
      } catch {
        /* fall through to the background fetch */
      }
    }
    if (/^(data|blob):/i.test(url)) return createImageBitmap(await (await fetch(url)).blob());
    const res = await chrome.runtime.sendMessage({ type: 'bfx-fetch', url });
    if (!res?.ok) throw new Error(res?.error || 'fetch failed');
    if (res.mime.includes('svg')) return null;
    return createImageBitmap(b64ToBlob(res.b64, res.mime));
  }

  // First decoded frame of a <video>. If the page's own frame is cross-origin (unreadable),
  // download the start of the file via the service worker and decode that locally.
  async function frameBitmap(video, src) {
    try {
      const bmp = await createImageBitmap(video);
      if (isClean(bmp)) return bmp;
      bmp.close();
    } catch (e) {
      console.debug('[Shmirat Einayim] direct frame failed:', String(e));
    }
    if (!/^https?:/i.test(src)) throw new Error('unreadable video frame');
    const res = await chrome.runtime.sendMessage({ type: 'bfx-fetch-video', url: src });
    if (!res?.ok) throw new Error(res?.error || 'video fetch failed');
    const objUrl = URL.createObjectURL(b64ToBlob(res.b64, res.mime));
    const v = document.createElement('video');
    try {
      v.muted = true;
      v.preload = 'auto';
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('video decode timeout')), 8000);
        v.addEventListener('loadeddata', () => (clearTimeout(t), resolve()), { once: true });
        v.addEventListener('error', () => (clearTimeout(t), reject(new Error('video decode error'))), { once: true });
        v.src = objUrl;
      });
      return await createImageBitmap(v);
    } finally {
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(objUrl);
    }
  }

  let modelPromise;
  function ensureModel() {
    modelPromise ??= (async () => {
      try {
        const inj = await chrome.runtime.sendMessage({ type: 'bfx-inject' });
        if (!inj?.ok) throw new Error(inj?.error || 'could not load ML bundle');
        const tf = faceapi.tf;
        const ok = await tf.setBackend('webgl').catch(() => false);
        if (!ok) await tf.setBackend('cpu');
        await tf.ready();
        const uri = chrome.runtime.getURL('models');
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(uri),
          faceapi.nets.ageGenderNet.loadFromUri(uri),
        ]);
      } catch (e) {
        // Fail open: if the model can't run, don't leave the whole page blurred.
        console.warn('[Shmirat Einayim] model failed to load, disabling on this page:', e);
        modelFailed = true;
        applySettings();
        throw e;
      }
    })();
    return modelPromise;
  }

  let personPromise;
  let personModel;
  function ensurePersonModel() {
    personPromise ??= faceapi.tf
      .loadGraphModel(chrome.runtime.getURL('models/coco/model.json'))
      .then((m) => (personModel = m))
      .catch((e) => {
        personPromise = undefined; // allow a retry on the next image
        throw e;
      });
    return personPromise;
  }

  const canvas = document.createElement('canvas');
  function drawToCanvas(bmp) {
    const scale = Math.min(1, MAX_DIM / Math.max(bmp.width, bmp.height));
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    // willReadFrequently: the models read this canvas back with getImageData on every image.
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0, canvas.width, canvas.height);
  }

  async function detectFaces() {
    const faces = await faceapi
      .detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 }))
      .withAgeAndGender();

    let female = 0;
    let hasFace = false;
    for (const f of faces) {
      if (f.detection.box.width < MIN_FACE) continue;
      hasFace = true;
      const pFemale = f.gender === 'female' ? f.genderProbability : 1 - f.genderProbability;
      if (pFemale > female) female = pFemale;
    }
    return { female, hasFace, person: null };
  }

  // COCO-SSD: scores [1, anchors, 90]; channel 0 is the "person" class.
  // Uses the canvas filled by drawToCanvas().
  async function detectPerson() {
    const tf = faceapi.tf;
    const input = tf.tidy(() => tf.browser.fromPixels(canvas).expandDims(0));
    let out;
    try {
      out = await personModel.executeAsync(input);
      const scoresT = out.find((t) => t.shape.length === 3);
      const scores = await scoresT.data();
      const classes = scoresT.shape[2];
      let max = 0;
      for (let i = 0; i < scores.length; i += classes) if (scores[i] > max) max = scores[i];
      return max;
    } finally {
      input.dispose();
      (Array.isArray(out) ? out : out ? [out] : []).forEach((t) => t.dispose());
    }
  }
})();
