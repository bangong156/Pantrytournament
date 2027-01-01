const delay = 30_000;

// Only cover the local display. Leave the preview, media tracks and wake lock running.
export function bindLiveShade(dialog, option) {
  // Safari without native dialog support still renders the fixed overlay.
  const nativeModal = typeof dialog.showModal === 'function';
  const isOpen = () => nativeModal ? dialog.open : dialog.hasAttribute('open');
  const show = () => nativeModal ? dialog.showModal() : dialog.setAttribute('open', '');
  const hide = () => nativeModal ? dialog.close() : dialog.removeAttribute('open');
  const doc = dialog.ownerDocument;
  let live = false, timer;
  const ready = () => live && option.checked && !doc.hidden && dialog.isConnected;

  function reset() {
    clearTimeout(timer);
    if (isOpen()) hide();
    if (ready()) {
      timer = setTimeout(() => {
        if (ready() && !isOpen()) show();
      }, delay);
    }
  }

  dialog.querySelector('button').onclick = reset;
  dialog.oncancel = event => { event.preventDefault(); reset(); };
  option.onchange = reset;
  doc.addEventListener('visibilitychange', reset);

  return active => {
    // Repeated LIVE heartbeats must not postpone the first 30-second timeout.
    if (live === active) return;
    live = active;
    reset();
  };
}
