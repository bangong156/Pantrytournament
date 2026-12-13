import './ph-athlete-directory.css';

const table = 'pantry_ph_athletes';
const avatarBucket = 'pantry-directory-avatars';
const fields = [['doubles', 'Doubles'], ['mixed', 'Mixed']];
const columns = 'ph_id,display_name,custom_display_name,avatar_url,custom_avatar_url,ph_doubles,ph_mixed,mmp_score,lg_score,ypp_score,directory_gender,doubles_1,doubles_2,mixed_1,mixed_2';
const pageSize = 20;
const displayName = athlete => athlete.custom_display_name ?? athlete.display_name;
function automaticRating(athlete, key) {
  const scores = [athlete[`ph_${key}`], athlete.mmp_score, athlete.lg_score, athlete.ypp_score].filter(value => value != null);
  if (!scores.length) return null;
  const total = scores.reduce((sum, value) => sum + Math.round(Number(value) * 1000), 0);
  return Math.round(total / scores.length) / 1000;
}
function manualRating(athlete, key) {
  const first = athlete[`${key}_1`];
  const second = athlete[`${key}_2`];
  if (first == null || second == null) return first ?? second;
  return Math.round((Math.round(first * 1000) + Math.round(second * 1000)) / 2) / 1000;
}
const pantryRating = (athlete, key) => manualRating(athlete, key) ?? automaticRating(athlete, key);
const score = value => value == null ? '—' : Number(value).toFixed(3);
const searchKey = value => value.toLocaleLowerCase('vi').normalize('NFD')
  .replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function avatar(athlete) {
  const frame = element('span', 'ph-avatar');
  frame.setAttribute('aria-hidden', 'true');
  frame.textContent = displayName(athlete).trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toLocaleUpperCase('vi');
  const url = athlete.custom_avatar_url ?? athlete.avatar_url;
  if (url?.startsWith('https://')) {
    const image = element('img');
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.remove(), {once: true});
    image.src = url;
    frame.append(image);
  }
  return frame;
}

export function createPhAthleteDirectory(db, section, openRegistration) {
  const search = section.querySelector('#phSearch');
  const gender = section.querySelector('#phGender');
  const sort = section.querySelector('#phSort');
  const tbody = section.querySelector('tbody');
  const status = section.querySelector('#phStatus');
  const retry = section.querySelector('#phRetry');
  const pagination = section.querySelector('#phPagination');
  const previous = section.querySelector('#phPrevious');
  const next = section.querySelector('#phNext');
  const pageLabel = section.querySelector('#phPage');
  const dialog = section.querySelector('dialog');
  const detail = dialog.querySelector('#phDetail');
  let athletes = [], page = 0, loaded = false, loading = false, selected = null;

  function render() {
    if (!loaded) return;
    const query = searchKey(search.value);
    const [sortField, direction] = sort.value.split('-');
    const filtered = athletes.filter(athlete =>
      (gender.value === 'all' || gender.value === (athlete.directory_gender ?? 'unknown')) &&
      searchKey(displayName(athlete)).includes(query)
    );
    filtered.sort((a, b) => {
      if (sortField !== 'name') {
        const first = pantryRating(a, sortField), second = pantryRating(b, sortField);
        if (first == null && second != null) return 1;
        if (first != null && second == null) return -1;
        if (first != null && first !== second) return direction === 'asc' ? first - second : second - first;
      }
      return displayName(a).localeCompare(displayName(b), 'vi') || a.ph_id.localeCompare(b.ph_id);
    });
    const pages = Math.ceil(filtered.length / pageSize);
    page = Math.min(page, Math.max(0, pages - 1));
    const start = page * pageSize;
    const fragment = document.createDocumentFragment();
    for (const [index, athlete] of filtered.slice(start, start + pageSize).entries()) {
      const row = element('tr');
      row.append(element('td', 'ph-index', String(start + index + 1)));
      const name = element('td', 'ph-name');
      const profile = element('button', 'ph-person');
      profile.type = 'button';
      profile.append(avatar(athlete), element('span', '', displayName(athlete)));
      profile.onclick = () => void openDetail(athlete);
      name.append(profile);
      row.append(name, ...fields.map(([key]) => element('td', 'ph-score', score(pantryRating(athlete, key)))));
      fragment.append(row);
    }
    tbody.replaceChildren(fragment);
    status.textContent = filtered.length ? filtered.length.toLocaleString('vi') + ' VĐV' : 'Không tìm thấy VĐV.';
    pageLabel.textContent = 'Trang ' + (page + 1) + ' / ' + pages;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    pagination.hidden = pages <= 1;
  }

  async function load() {
    if (loaded || loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Đang tải danh sách VĐV…';
    try {
      const rows = [];
      const batchSize = 500;
      for (let offset = 0; ; offset += batchSize) {
        const {data, error} = await db.from(table).select(columns).is('removed_at', null).order('source_rank').order('ph_id')
          .range(offset, offset + batchSize - 1);
        if (error) throw error;
        rows.push(...data);
        if (data.length < batchSize) break;
      }
      athletes = rows;
      loaded = true;
      render();
    } catch {
      status.textContent = 'Không tải được danh sách VĐV.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  async function openDetail(athlete) {
    selected = athlete;
    const heading = element('div', 'ph-detail-heading');
    const name = element('h2', '', displayName(athlete));
    name.id = 'phDetailName';
    heading.append(avatar(athlete), name);
    const rating = element('div');
    const register = element('button', 'secondary', 'Đăng ký giải');
    register.type = 'button';
    register.onclick = () => {
      dialog.close();
      void openRegistration({id: athlete.ph_id, name: displayName(athlete), directory: true});
    };
    detail.replaceChildren(heading, rating, register);
    renderRatings(rating, athlete, false);
    dialog.showModal();
    const isOpen = () => dialog.open && heading.isConnected && selected === athlete;
    const {data: {session}} = await db.auth.getSession();
    if (!session || !isOpen()) return;
    const {data: admin} = await db.rpc('is_admin');
    if (admin === true && isOpen()) {
      renderRatings(rating, athlete, true);
      mountProfileActions(athlete, heading);
    }
  }

  function mountProfileActions(athlete, heading) {
    const actions = element('section', 'ph-admin-actions');
    const label = element('label', '', 'Ảnh đại diện mới');
    const input = element('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    label.append(input);
    const save = element('button', 'secondary', 'Lưu ảnh đại diện');
    const remove = element('button', 'danger', 'Xoá VĐV');
    const feedback = element('p', 'ph-feedback');
    feedback.setAttribute('role', 'status');
    save.disabled = true;
    input.onchange = () => { save.disabled = !input.files.length; };
    save.onclick = async () => {
      const file = input.files[0];
      const extensions = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
      const extension = extensions[file?.type];
      if (!extension || file.size > 3145728) {
        feedback.textContent = 'Chọn ảnh JPG, PNG hoặc WebP tối đa 3 MB.';
        return;
      }
      save.disabled = remove.disabled = input.disabled = true;
      feedback.textContent = 'Đang lưu ảnh…';
      try {
        const path = athlete.ph_id + '/' + crypto.randomUUID() + '.' + extension;
        const storage = db.storage.from(avatarBucket);
        const {error: uploadError} = await storage.upload(path, file, {contentType: file.type});
        if (uploadError) throw uploadError;
        const {data, error} = await db.from(table).update({custom_avatar_url: storage.getPublicUrl(path).data.publicUrl})
          .eq('ph_id', athlete.ph_id).is('removed_at', null).select('custom_avatar_url').maybeSingle();
        if (error || !data) throw error ?? new Error('Profile unavailable');
        Object.assign(athlete, data);
        heading.querySelector('.ph-avatar').replaceWith(avatar(athlete));
        render();
        input.value = '';
        feedback.textContent = 'Đã lưu ảnh đại diện.';
      } catch {
        feedback.textContent = 'Không lưu được ảnh đại diện. Vui lòng thử lại.';
      } finally {
        remove.disabled = input.disabled = false;
        save.disabled = !input.files.length;
      }
    };
    remove.onclick = async () => {
      if (!confirm('Xoá “' + displayName(athlete) + '” khỏi Bảng điểm Pantry?')) return;
      save.disabled = remove.disabled = input.disabled = true;
      feedback.textContent = 'Đang xoá VĐV…';
      try {
        const {data, error} = await db.from(table).update({removed_at: new Date().toISOString()})
          .eq('ph_id', athlete.ph_id).is('removed_at', null).select('ph_id').maybeSingle();
        if (error || !data) throw error ?? new Error('Profile unavailable');
        athletes = athletes.filter(row => row !== athlete);
        page = 0;
        dialog.close();
        render();
      } catch {
        feedback.textContent = 'Không xoá được VĐV. Hãy tải lại trang và thử lại.';
        remove.disabled = input.disabled = false;
        save.disabled = !input.files.length;
      }
    };
    actions.append(label, save, remove, feedback);
    detail.append(actions);
  }

  function renderRatings(container, athlete, admin) {
    const form = element('form');
    const grid = element('div', 'ph-rating-grid');
    for (const [key, label] of fields) {
      const item = element(admin ? 'label' : 'div', 'ph-rating-card');
      item.append(element('span', '', label));
      if (admin) {
        const input = element('input');
        input.type = 'number';
        input.min = '0';
        input.max = '10';
        input.step = '0.001';
        const automatic = automaticRating(athlete, key);
        input.placeholder = automatic == null ? 'Chưa chấm' : 'Tự tính: ' + score(automatic);
        input.value = manualRating(athlete, key) ?? '';
        input.name = key;
        item.append(input);
      } else {
        item.append(element('strong', '', score(pantryRating(athlete, key))));
      }
      grid.append(item);
    }
    form.append(grid);
    if (admin) {
      const nameLabel = element('label', '', 'Tên VĐV');
      const nameInput = element('input');
      nameInput.name = 'custom_display_name';
      nameInput.type = 'text';
      nameInput.required = true;
      nameInput.maxLength = 160;
      nameInput.value = displayName(athlete);
      nameLabel.append(nameInput);
      form.prepend(nameLabel);
      const refreshName = () => {
        const heading = container.previousElementSibling;
        const title = heading?.querySelector('h2');
        const name = displayName(athlete);
        nameInput.value = name;
        if (title && title.textContent !== name) {
          title.textContent = name;
          heading.querySelector('.ph-avatar').replaceWith(avatar(athlete));
        }
      };
      const genderLabel = element('label', '', 'Giới tính');
      const genderInput = element('select');
      genderInput.name = 'directory_gender';
      genderInput.append(new Option('Chưa rõ', ''), new Option('Nam', 'male'), new Option('Nữ', 'female'));
      genderInput.value = athlete.directory_gender ?? '';
      genderLabel.append(genderInput);
      form.append(genderLabel);
      const save = element('button', '', 'Lưu thay đổi');
      save.type = 'submit';
      const feedback = element('p', 'ph-feedback');
      feedback.setAttribute('role', 'status');
      form.append(save, feedback);
      form.onsubmit = async event => {
        event.preventDefault();
        const changes = {};
        const newName = nameInput.value.trim();
        if (!newName) {
          feedback.textContent = 'Vui lòng nhập tên VĐV.';
          nameInput.focus();
          return;
        }
        if (newName !== displayName(athlete)) {
          changes.custom_display_name = newName === athlete.display_name ? null : newName;
        }
        for (const [key] of fields) {
          const value = form.elements.namedItem(key).value;
          const rating = value === '' ? null : Number(value);
          if (rating === manualRating(athlete, key)) continue;
          changes[`${key}_1`] = rating;
          changes[`${key}_2`] = rating;
        }
        const newGender = genderInput.value || null;
        if (newGender !== athlete.directory_gender) changes.directory_gender = newGender;
        if (!Object.keys(changes).length) {
          feedback.textContent = 'Hồ sơ chưa có thay đổi.';
          return;
        }
        save.disabled = true;
        feedback.textContent = 'Đang lưu…';
        try {
          let update = db.from(table).update(changes).eq('ph_id', athlete.ph_id).is('removed_at', null);
          for (const key of Object.keys(changes)) update = athlete[key] == null ? update.is(key, null) : update.eq(key, athlete[key]);
          const {data, error} = await update.select(columns).maybeSingle();
          if (error) throw error;
          if (!data) {
            const current = await db.from(table).select(columns).eq('ph_id', athlete.ph_id).is('removed_at', null).maybeSingle();
            if (current.data) {
              Object.assign(athlete, current.data);
              for (const [key] of fields) form.elements.namedItem(key).value = manualRating(athlete, key) ?? '';
              genderInput.value = athlete.directory_gender ?? '';
              refreshName();
              render();
            }
            feedback.textContent = 'Hồ sơ đã thay đổi hoặc bạn không còn quyền sửa. Kiểm tra lại trước khi lưu.';
            return;
          }
          Object.assign(athlete, data);
          refreshName();
          render();
          feedback.textContent = 'Đã lưu thay đổi.';
        } catch {
          feedback.textContent = 'Không lưu được thay đổi. Vui lòng thử lại.';
        } finally {
          save.disabled = false;
        }
      };
    }
    container.replaceChildren(element('h3', '', 'Điểm Pantry'), form);
  }

  const resetPage = () => { page = 0; render(); };
  search.addEventListener('input', resetPage);
  gender.addEventListener('change', resetPage);
  sort.addEventListener('change', resetPage);
  previous.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  retry.onclick = () => void load();
  dialog.querySelector('#phClose').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { selected = null; });
  return {load, refresh: () => { loaded = false; return load(); }};
}
