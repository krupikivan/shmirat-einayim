const MAX_BYTES = 20 * 1024 * 1024;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;

  if (msg?.type === 'bfx-inject' && sender.tab) {
    // Load the (large) ML bundle only in frames that actually have images to check.
    chrome.scripting
      .executeScript({
        target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
        files: ['lib/face-api.js'],
      })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg?.type === 'bfx-fetch-video') {
    fetchVideoHead(msg.url).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg?.type === 'bfx-fetch') {
    fetchImage(msg.url).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
});

// Cross-origin images can't be read from a page canvas, so the service worker
// (which has host permissions) downloads them and hands the bytes back.
async function fetchImage(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('unsupported protocol');
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const mime = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!mime.startsWith('image/')) throw new Error(`not an image: ${mime}`);
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('too large');
  if (mime.includes('svg')) return { ok: true, mime, b64: '' };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('too large');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return { ok: true, mime, b64: btoa(bin) };
}

// Just the start of a video file: enough to decode the first frame when the MP4/WebM
// has its index up front (the norm for web video).
const VIDEO_HEAD = 4 * 1024 * 1024;
async function fetchVideoHead(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('unsupported protocol');
  const res = await fetch(url, { credentials: 'include', headers: { Range: `bytes=0-${VIDEO_HEAD - 1}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const mime = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!mime.startsWith('video/')) throw new Error(`not a video: ${mime}`);
  // A server that ignores Range sends the whole file: read only what we need, then stop.
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  while (got < VIDEO_HEAD) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
  }
  reader.cancel().catch(() => {});
  const bytes = new Uint8Array(Math.min(got, VIDEO_HEAD));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, bytes.length - off));
    bytes.set(part, off);
    off += part.length;
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { ok: true, mime, b64: btoa(bin) };
}
