const DEFAULTS = { enabled: true, blurPx: 20, threshold: 0.5, minSize: 64, unclearMode: 'skin', disabledHosts: [] };
const $ = (id) => document.getElementById(id);

(async () => {
  const s = { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = '';
  try { host = new URL(tab.url).hostname; } catch {}

  $('host').textContent = host || 'this site';
  $('paused').disabled = !host;
  $('enabled').checked = s.enabled;
  $('paused').checked = s.disabledHosts.includes(host);
  $('unclearMode').value = s.unclearMode;
  $('blurPx').value = s.blurPx;
  $('blurVal').textContent = s.blurPx;
  // sensitivity 0..100 maps to threshold 0.9..0.1 (higher sensitivity → lower threshold)
  $('sens').value = Math.round((0.9 - s.threshold) / 0.8 * 100);

  $('enabled').onchange = (e) => chrome.storage.local.set({ enabled: e.target.checked });
  $('unclearMode').onchange = (e) => chrome.storage.local.set({ unclearMode: e.target.value });
  $('blurPx').oninput = (e) => {
    $('blurVal').textContent = e.target.value;
    chrome.storage.local.set({ blurPx: Number(e.target.value) });
  };
  $('sens').oninput = (e) =>
    chrome.storage.local.set({ threshold: +(0.9 - (e.target.value / 100) * 0.8).toFixed(3) });
  $('paused').onchange = async (e) => {
    const { disabledHosts = [] } = await chrome.storage.local.get({ disabledHosts: [] });
    const set = new Set(disabledHosts);
    e.target.checked ? set.add(host) : set.delete(host);
    chrome.storage.local.set({ disabledHosts: [...set] });
  };
})();
