// Apply the saved palette before the first paint, even before Svelte hydrates.
(() => {
  let saved;
  try {
    saved = localStorage.getItem('daymark-theme');
  } catch {
    // Browser storage can be disabled.
  }
  const dark =
    saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#141718' : '#ffffff';
})();
