// Loaded as a plain (blocking) script at the end of index.html, a file rather than inline so the
// Content-Security-Policy can allow scripts from setscape.app only (server/headers.js).
// Match the app's theme before anything paints: the theme setting (js/settings.js), or for settings
// saved before it existed, the header button's old key. 'system' or nothing follows the device.
try {
  var s = JSON.parse(localStorage.getItem('setscape-settings') || 'null'), t = null;
  if (s && typeof s === 'object') t = 'theme' in s ? s.theme : localStorage.getItem('hevy-theme');
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
} catch (e) {}
