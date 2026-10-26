// Apply the saved appearance before styles and the application paint.
(() => {
  let preference = 'system';
  try {
    const saved = localStorage.getItem('minecraft-forum-theme');
    if (saved === 'light' || saved === 'dark') preference = saved;
  } catch { /* Browsers with blocked storage still follow the system theme. */ }
  const dark = preference === 'dark' ||
    (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
