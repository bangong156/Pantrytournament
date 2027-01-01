const delay = 30_000;

// Only cover the local display. Leave the preview, media tracks and wake lock running.
export function bindLiveShade(dialog, option) {
  if (typeof dialog.showModal !== 'function') {
    dialog.hidden = true;
    option.closest('label').hidden = true;
    return () => {};
  }
  const doc = dialog.ownerDocument;
  let live = false, timer;
  const ready = () => live && option.checked && !doc.hidden && dialog.isConnected;

  function reset() {
    clearTimeout(timer);
    if (dialog.open) dialog.close();
    if (ready()) {
      timer = setTimeout(() => {
        if (ready() && !dialog.open) dialog.showModal();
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
