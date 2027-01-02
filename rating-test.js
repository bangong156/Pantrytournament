import {esc,key,matches,name} from './registration-tools.js';

export const scales = {
  'Nam': {min:2.5, max:5, start:3},
  'Nữ': {min:2, max:4, start:2.5}
};

function reference(row) {
  for (const value of [row.doubles, row.mixed]) {
    const n = Number(value);
    if (n > 0 && n <= 10) return n;
  }
  return null;
}

// The slider bounds apply to the self-assessment only. Keep the directory's precision.
export function proposedScore(self, row, direction = 0, large = false) {
  if (!row) return self;
  const base = reference(row);
  if (base == null) return null;
  return (Math.round(base * 1000) + direction * (large ? 400 : 100)) / 1000;
}

export function findPlayers(rows, text) {
  const q = key(text);
  if (!q) return [];
  const priority = row => key(name(row)) === q ? 0 : key(name(row)).startsWith(q) ? 1 : 2;
  return rows.filter(row => matches(row,q) && reference(row) != null)
    .sort((a,b) => priority(a)-priority(b) || name(a).localeCompare(name(b),'vi'))
    .slice(0,12);
}

export function playerLabel(row) {
  const url = row.avatar_url;
  const image = typeof url === 'string' && url.startsWith('https://')
    ? `<img alt="" src="${esc(url)}" referrerpolicy="no-referrer" loading="lazy">` : '';
  const meta = [row.nickname !== name(row) && row.nickname, row.code].filter(Boolean).join(' · ');
  return `<span class="rt-face" aria-hidden="true">${esc(name(row).trim().slice(0,1))}${image}</span>
    <span>${esc(name(row))}<small>${esc(meta)}</small></span>`;
}

const icon = d => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="${d}"/></svg>`;
const arrow = icon('M5 12h14m-6-6 6 6-6 6');
const choice = (label, mark) => `<button type="button" class="rt-choice"><span>${icon(mark)}</span>${label}${arrow}</button>`;
const number = n => n.toFixed(3).replace(/0{1,2}$/, '');

export function openRatingTest(loadDirectory, submitProfile, onClose) {
  if (document.querySelector('.rating-test[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'rating-test';
  dialog.setAttribute('aria-labelledby','rt-question');
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  let gender, self, query = '', selected, score, saving = false;
  dialog.oncancel = e => { if (saving) e.preventDefault(); };
  dialog.onclose = () => {
    dialog.remove();
    onClose?.();
  };
  dialog.addEventListener('error', e => {
    if (e.target.tagName === 'IMG') e.target.remove();
  }, true);

  function screen(step, title, content, previous) {
    dialog.innerHTML = `<div class="rt-top">
      <div class="rt-bar">
        ${previous?'<button class="rt-back" aria-label="Quay lại">'+icon('M19 12H5m6-6-6 6 6 6')+'</button>':''}
        <strong>Test xác nhận trình</strong>
        <button class="rt-close" aria-label="Đóng bài test">${icon('M6 6l12 12M18 6 6 18')}</button>
      </div>
      ${step?'<div class="rt-progress" aria-hidden="true">'+[1,2,3,4,5].map(i=>'<i class="'+(i<=step?'done':'')+'"></i>').join('')+'</div>':''}
    </div>
    <div class="rt-body">
      ${step?'<small class="rt-step">Câu 0'+step+'</small>':''}
      <h2 tabindex="-1" id="rt-question">${title}</h2>
      ${content}
    </div>`;
    $('.rt-close').onclick = () => dialog.close();
    if (previous) $('.rt-back').onclick = previous;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    $('h2').focus({preventScroll:true});
  }

  function choices(handlers) {
    dialog.querySelectorAll('.rt-choice').forEach((b,i) => { b.onclick = handlers[i]; });
  }

  function start() {
    screen(1, 'Giới tính của bạn?', `<div class="rt-options">
      ${choice('Nam','M17 14a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 9l6-6m-6 0h6v6')}
      ${choice('Nữ','M19 9A7 7 0 1 1 5 9a7 7 0 1 1 14 0M12 16v6m-3-3h6')}
    </div>`);
    choices(['Nam','Nữ'].map(value => () => {
      if (gender !== value) self = scales[value].start;
      gender = value;
      assessment();
    }));
  }

  function assessment() {
    const {min,max} = scales[gender];
    screen(2,'Bạn tự chấm trình mình bao nhiêu?',`
      <output for="rt-self">${self.toFixed(1)}</output>
      <div class="rt-scale">
        <button aria-label="Giảm 0.1">−</button>
        <input id="rt-self" aria-label="Điểm tự chấm" type="range" min="${min}" max="${max}" step="0.1" value="${self}">
        <button aria-label="Tăng 0.1">+</button>
      </div>
      <div class="rt-limits"><span>${min.toFixed(1)}</span><span>${max.toFixed(1)}</span></div>
      <button class="rt-primary">Tiếp theo ${arrow}</button>`, start);
    const range = $('#rt-self');
    function update() {
      self = Number(range.value);
      $('output').textContent = self.toFixed(1);
      $('.rt-scale button:first-child').disabled = self <= min;
      $('.rt-scale button:last-child').disabled = self >= max;
    }
    range.oninput = range.onchange = update;
    $('.rt-scale button:first-child').onclick = () => { range.stepDown(); update(); };
    $('.rt-scale button:last-child').onclick = () => { range.stepUp(); update(); };
    $('.rt-primary').onclick = search;
    update();
  }

  function search() {
    screen(3,'Bạn có quen VĐV nào trong hệ thống không?',`
      <p>Tìm và chọn một người bạn từng chơi cùng. Điểm của họ sẽ được ẩn.</p>
      <label class="rt-search">${icon('M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6')}
        <input type="search" aria-label="Tìm VĐV" autocomplete="off" placeholder="Tên, biệt danh hoặc mã VĐV">
      </label>
      <div class="rt-found" role="status"></div>
      <div class="rt-players"></div>
      <button class="rt-skip">Tôi không quen ai ${arrow}</button>`,assessment);
    const input = $('input'), list = $('.rt-players'), hint = $('.rt-found');
    let players, loading = false;
    async function draw() {
      query = input.value;
      list.replaceChildren();
      hint.textContent = '';
      if (!key(query)) return;
      if (!players) {
        hint.textContent = 'Đang tìm VĐV…';
        if (loading) return;
        loading = true;
        try { players = await loadDirectory(); }
        catch {
          if (key(input.value)) {
            hint.innerHTML = 'Chưa tải được danh sách. <button type="button">Thử lại</button>';
            hint.querySelector('button').onclick = draw;
          }
          return;
        } finally { loading = false; }
        if (!input.isConnected || !key(input.value)) return;
      }
      const found = findPlayers(players,input.value);
      hint.textContent = found.length ? '' : 'Chưa tìm thấy VĐV phù hợp. Thử tên khác hoặc mã VĐV.';
      for (const row of found) {
        const button = document.createElement('button');
        button.className = 'rt-player';
        button.innerHTML = playerLabel(row) + arrow;
        button.onclick = () => { selected = row; compare(); };
        list.append(button);
      }
    }
    input.oninput = draw;
    input.value = query;
    $('.rt-skip').onclick = () => { selected = null; result(0,false,search); };
    if (query) void draw();
  }

  function compare() {
    screen(4,'So với VĐV này, bạn chơi thế nào?',`
      <div class="rt-player">${playerLabel(selected)}</div>
      <div class="rt-options">
        ${choice('Ngang nhau','M5 9h14M5 15h14')}
        ${choice('Tôi hơn','M12 20V4m-7 7 7-7 7 7')}
        ${choice('Tôi kém hơn','M12 4v16m-7-7 7 7 7-7')}
      </div>`,search);
    choices([() => result(0,false,compare), () => gap(1), () => gap(-1)]);
  }

  function gap(direction) {
    const better = direction === 1;
    screen(5,better?'Bạn hơn nhiều không?':'Bạn kém hơn nhiều không?',`
      <div class="rt-player">${playerLabel(selected)}</div>
      <div class="rt-options">
        ${choice(better?'Nhỉnh hơn':'Kém hơn một chút',better?'M6 15l6-6 6 6':'M6 9l6 6 6-6')}
        ${choice(better?'Hơn nhiều':'Kém hơn nhiều',better?'M6 12l6-6 6 6M6 19l6-6 6 6':'M6 5l6 6 6-6M6 12l6 6 6-6')}
      </div>`,compare);
    choices([false,true].map(large => () => result(direction,large,() => gap(direction))));
  }

  function result(direction,large,previous) {
    score = number(proposedScore(self, selected, direction, large));
    screen(null,'Đề xuất điểm trình',`
      <div class="rt-result">
        <strong>${score}</strong>
        <span>${selected?'Dựa trên so sánh với '+esc(name(selected)):'Dựa trên điểm bạn tự chấm'}</span>
      </div>
      <p>Đồng ý với mức này? Bạn có thể gửi hồ sơ cho ban tổ chức duyệt.</p>
      <button class="rt-primary">Đồng ý ${arrow}</button>
      <button class="rt-decline">Không đồng ý</button>`,previous);
    $('.rt-decline').onclick = () => dialog.close();
    $('.rt-primary').onclick = () => profile(() => result(direction,large,previous));
  }

  function profile(previous) {
    screen(null,'Tạo hồ sơ VĐV',`
      <div class="rt-summary">${gender} · Điểm đề xuất <b>${score}</b></div>
      <form>
        <label>Họ và tên<input required name="full_name" autocomplete="name" minlength="2" maxlength="120"></label>
        <label>Số điện thoại<input required name="phone" type="tel" autocomplete="tel" maxlength="25"></label>
        <label>Ảnh đại diện<input required name="portrait" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <small>JPG, PNG hoặc WebP, tối đa 3 MB. Chọn ảnh rõ mặt.</small>
        <p>Tên và ảnh sẽ hiển thị sau khi hồ sơ được duyệt. Số điện thoại được giữ riêng tư.</p>
        <p role="alert"></p>
        <button type="submit" class="rt-primary">Gửi hồ sơ</button>
      </form>`,previous);
    const form = $('form'), submit = $('.rt-primary'), error = $('[role=alert]');
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving) return;
      saving = true;
      error.textContent = '';
      submit.textContent = 'Đang gửi…';
      const controls = dialog.querySelectorAll('input,button');
      controls.forEach(el => { el.disabled = true; });
      try {
        await submitProfile(form,{gender,self_rating:score,nickname:''});
        screen(null,'Đã gửi hồ sơ',`<p>Ban tổ chức sẽ duyệt hồ sơ trước khi hiển thị trên bảng trình VĐV.</p><button class="rt-primary">Đóng</button>`);
        $('.rt-primary').onclick = () => dialog.close();
      } catch (err) {
        error.textContent = err.message || 'Chưa gửi được hồ sơ. Vui lòng thử lại.';
        submit.textContent = 'Gửi hồ sơ';
        controls.forEach(el => { el.disabled = false; });
      } finally { saving = false; }
    };
  }
  start();
}
