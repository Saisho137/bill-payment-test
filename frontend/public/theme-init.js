// Runs before first paint: a stored override pins the scheme, otherwise the system decides
try {
  var stored = localStorage.getItem('color-scheme');
  if (stored === 'light' || stored === 'dark') {
    document.querySelector('meta[name="color-scheme"]').content = stored;
  }
} catch {
  // Storage blocked: keep following the system preference
}
