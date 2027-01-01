// Only run while a phone is on the pairing form. A pairing code may be
// created after the operator has already opened the page on several phones.
export function cameraRooms(form, preferred, load) {
  const doc = form.ownerDocument, win = doc.defaultView;
  const select = form.elements.tournament;
  const submit = form.querySelector('[type=submit]');
  const refresh = form.querySelector('[data-refresh]');
  const hint = form.querySelector('[data-room-info]');
  const normal = hint.textContent;
  let active = false, timer, pending, previous, wanted = preferred;

  function display(rooms) {
    const next = JSON.stringify(rooms);
    // Leave an open native picker alone if the list hasn't changed.
    if (previous !== next) {
      const options = rooms.map(({name, id, date}) =>
        new win.Option(name + (date ? ' · ' + date.split('-').reverse().join('/') : ''), id));
      const missing = wanted && !rooms.some(room => room.id === wanted);
      if (!rooms.length || missing) {
        options.unshift(new win.Option(rooms.length ? 'Đang chờ giải đã chọn' : 'Chưa có giải mở kết nối', ''));
      }
      select.replaceChildren(...options);
      if (wanted && !missing) select.value = wanted;
      if (select.value) wanted = select.value;
      previous = next;
    }
    hint.textContent = select.value ? normal : 'Chờ ban điều hành tạo mã Camera LIVE. Tự tìm lại sau 5 giây.';
  }

  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
  }
  async function check() {
    if (!active || pending || doc.hidden || !form.isConnected) return;
    clearTimeout(timer);
    const request = pending = new AbortController();
    const timeout = setTimeout(() => request.abort(), 12000);
    let delay = 5000;
    try {
      const rooms = await load(request.signal);
      if (pending !== request) return;
      display(rooms);
      if (select.value) delay = 30000;
    } catch {
      if (pending !== request) return;
      if (!select.value) {
        select.replaceChildren(new win.Option('Chưa tải được giải', ''));
        previous = undefined;
      }
      hint.textContent = 'Chưa cập nhật được danh sách. Kiểm tra mạng, máy sẽ tự thử lại sau 5 giây.';
    } finally {
      clearTimeout(timeout);
      if (pending === request) {
        pending = null;
        submit.disabled = !select.value;
        timer = setTimeout(check, delay);
      }
    }
  }
  select.onchange = () => {
    wanted = select.value || preferred;
    submit.disabled = !active || !select.value;
    if (select.value) hint.textContent = normal;
  };
  refresh.onclick = () => { cancel(); check(); };
  doc.addEventListener('visibilitychange', () => doc.hidden ? cancel() : check());
  win.addEventListener('online', check);
  win.addEventListener('pagehide', cancel);
  win.addEventListener('pageshow', event => { if (event.persisted) check(); });
  return {
    start() {
      active = true;
      refresh.disabled = select.disabled = false;
      submit.disabled = !select.value;
      check();
    },
    stop() {
      active = false;
      refresh.disabled = select.disabled = submit.disabled = true;
      cancel();
    }
  };
}
