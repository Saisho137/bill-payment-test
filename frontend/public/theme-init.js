// Runs before first paint: a stored override pins the scheme, otherwise the system decides
try {
  var stored = localStorage.getItem('color-scheme');
  if (stored === 'light' || stored === 'dark') {
    document.querySelector('meta[name="color-scheme"]').content = stored;
    // The browser UI follows the pinned scheme too, not the system (same colors as color-scheme.ts)
    var color = stored === 'dark' ? '#1b1a19' : '#fafafa';
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
      meta.content = color;
    });
  }
} catch {
  // Storage blocked: keep following the system preference
}
