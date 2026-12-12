import './ph-athlete-directory.css';

const table = 'pantry_ph_athletes';
const fields = [
  ['doubles_1', 'Doubles ô 1'],
  ['doubles_2', 'Doubles ô 2'],
  ['mixed_1', 'Mixed ô 1'],
  ['mixed_2', 'Mixed ô 2']
];
const columns = 'ph_id,display_name,avatar_url,pantry_doubles_reference,pantry_mixed_reference,' + fields.map(([key]) => key).join(',');
const pageSize = 20;
const referenceRating = (athlete, key) => key.startsWith('doubles_')
  ? athlete.pantry_doubles_reference : athlete.pantry_mixed_reference;
const pantryRating = (athlete, key) => athlete[key] ?? referenceRating(athlete, key);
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
  frame.textContent = athlete.display_name.trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toLocaleUpperCase('vi');
  if (athlete.avatar_url?.startsWith('https://')) {
    const image = element('img');
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.remove(), {once: true});
    image.src = athlete.avatar_url;
    frame.append(image);
  }
  return frame;
}

export function createPhAthleteDirectory(db, section) {
  const search = section.querySelector('#phSearch');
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
    const filtered = athletes.filter(athlete => searchKey(athlete.display_name).includes(query));
    const pages = Math.ceil(filtered.length / pageSize);
    const start = page * pageSize;
    const fragment = document.createDocumentFragment();
    for (const [index, athlete] of filtered.slice(start, start + pageSize).entries()) {
      const row = element('tr');
      row.append(element('td', 'ph-index', String(start + index + 1)));
      const name = element('td', 'ph-name');
      const profile = element('button', 'ph-person');
      profile.type = 'button';
      profile.append(avatar(athlete), element('span', '', athlete.display_name));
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
        const {data, error} = await db.from(table).select(columns).order('source_rank').order('ph_id')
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
    const name = element('h2', '', athlete.display_name);
    name.id = 'phDetailName';
    heading.append(avatar(athlete), name);
    const reference = element('div', 'ph-reference');
    const sourceScores = element('p', '', 'Đang tải điểm tham chiếu…');
    sourceScores.setAttribute('role', 'status');
    reference.append(element('h3', '', 'Điểm tham chiếu'), sourceScores);
    const rating = element('div');
    detail.replaceChildren(heading, rating, reference);
    renderRatings(rating, athlete, false);
    dialog.showModal();
    const isOpen = () => dialog.open && heading.isConnected && selected === athlete;
    const showSourceScores = async () => {
      const {data, error} = await db.from(table).select('ph_doubles,ph_mixed,mmp_score')
        .eq('ph_id', athlete.ph_id).maybeSingle();
      if (!isOpen()) return;
      if (error || !data) {
        sourceScores.textContent = 'Không tải được điểm tham chiếu.';
        return;
      }
      const ratings = [];
      if (data.ph_doubles != null || data.ph_mixed != null) {
        ratings.push('PH · Doubles ' + score(data.ph_doubles) + ' · Mixed ' + score(data.ph_mixed));
      }
      if (data.mmp_score != null) ratings.push('MMP · ' + score(data.mmp_score));
      if (ratings.length) {
        sourceScores.replaceChildren(...ratings.map(value => element('span', 'ph-source-score', value)));
      } else {
        sourceScores.textContent = 'Chưa có điểm tham chiếu.';
      }
    };
    const showAdminRatings = async () => {
      const {data: {session}} = await db.auth.getSession();
      if (!session || !isOpen()) return;
      const {data: admin} = await db.rpc('is_admin');
      if (admin === true && isOpen()) renderRatings(rating, athlete, true);
    };
    await Promise.all([showSourceScores(), showAdminRatings()]);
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
        const automatic = referenceRating(athlete, key);
        input.placeholder = automatic == null ? 'Chưa chấm' : 'Tự tính: ' + score(automatic);
        input.value = athlete[key] ?? '';
        input.name = key;
        item.append(input);
      } else {
        item.append(element('strong', '', score(pantryRating(athlete, key))));
      }
      grid.append(item);
    }
    form.append(grid);
    if (admin) {
      const save = element('button', '', 'Lưu điểm Pantry');
      save.type = 'submit';
      const feedback = element('p', 'ph-feedback');
      feedback.setAttribute('role', 'status');
      form.append(save, feedback);
      form.onsubmit = async event => {
        event.preventDefault();
        const changes = Object.fromEntries(fields.map(([key]) => {
          const value = form.elements.namedItem(key).value;
          return [key, value === '' ? null : Number(value)];
        }).filter(([key, value]) => value !== athlete[key]));
        if (!Object.keys(changes).length) {
          feedback.textContent = 'Điểm Pantry chưa thay đổi.';
          return;
        }
        save.disabled = true;
        feedback.textContent = 'Đang lưu…';
        try {
          let update = db.from(table).update(changes).eq('ph_id', athlete.ph_id);
          for (const key of Object.keys(changes)) update = athlete[key] == null ? update.is(key, null) : update.eq(key, athlete[key]);
          const {data, error} = await update.select(columns).maybeSingle();
          if (error) throw error;
          if (!data) {
            const current = await db.from(table).select(columns).eq('ph_id', athlete.ph_id).maybeSingle();
            if (current.data) {
              Object.assign(athlete, current.data);
              for (const [key] of fields) form.elements.namedItem(key).value = athlete[key] ?? '';
              render();
            }
            feedback.textContent = 'Điểm đã thay đổi hoặc bạn không còn quyền sửa. Kiểm tra lại trước khi lưu.';
            return;
          }
          Object.assign(athlete, data);
          render();
          feedback.textContent = 'Đã lưu điểm Pantry.';
        } catch {
          feedback.textContent = 'Không lưu được điểm. Vui lòng thử lại.';
        } finally {
          save.disabled = false;
        }
      };
    }
    container.replaceChildren(element('h3', '', 'Điểm Pantry'), form);
  }

  search.addEventListener('input', () => { page = 0; render(); });
  previous.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  retry.onclick = () => void load();
  dialog.querySelector('#phClose').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { selected = null; });
  return {load};
}
