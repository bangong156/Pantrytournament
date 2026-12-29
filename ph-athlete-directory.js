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

export function showGreenTick(node, athlete) {
  node.querySelector('.ph-green-tick')?.remove();
  if (!athlete.green_tick) return;
  const badge = element('span', 'ph-green-tick');
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', 'Tick xanh Pantry');
  badge.title = 'Tick xanh Pantry';
  node.append(badge);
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

export function bindPortraitZoom(root) {
  const portrait=root.querySelector('.ph-avatar, .profile-portrait');
  if(!portrait)return;
  const existing=portrait.parentElement.closest('.silver-portrait');
  if(existing)existing.replaceWith(portrait);
  const img=portrait.matches('img')?portrait:portrait.querySelector('img');
  if(!img||!img.getAttribute('src'))return;
  const button=element('button','silver-portrait');
  button.type='button';
  button.setAttribute('aria-label','Xem ảnh lớn của '+root.querySelector('h2').textContent);
  button.setAttribute('aria-haspopup','dialog');
  button.onclick=()=>{
    const viewer=document.getElementById('avatarPreview');
    const large=viewer.querySelector('img');
    const name=root.querySelector('h2').textContent;
    document.getElementById('avatarCaption').textContent=name;
    large.alt=name;
    large.src=img.currentSrc||img.src;
    viewer.showModal();
  };
  portrait.replaceWith(button);
  button.append(portrait);
  img.addEventListener('error',()=>button.replaceWith(portrait),{once:true});
}

export function createPhAthleteDirectory(db, section, openRegistration, onMerged = () => {}) {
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
      [displayName(athlete),athlete.nickname,athlete.code].some(v=>searchKey(v||'').includes(query))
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
      showGreenTick(profile.lastChild, athlete);
      if(athlete.code)profile.lastChild.append(element('small','pt-code',athlete.code));
      profile.onclick = () => location.hash==='#join'
        ? openRegistration({id:athlete.ph_id,name:displayName(athlete),directory:true})
        : openDetail(athlete);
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
      const {data:cards} = await db.rpc('pantry_directory_cards');
      const byId=new Map((cards??[]).map(r=>[r.ph_id,r]));
      for(const row of rows){
        const card=byId.get(row.ph_id);
        row.green_tick=card?.green_tick;
        row.code=card?.code;
        row.nickname=card?.nickname;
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

  function openAppeal(athlete){
    const modal=document.getElementById('appealDialog'), form=document.getElementById('appealForm');
    const status=document.getElementById('appealStatus'), submit=form.querySelector('button');
    document.getElementById('appealTarget').textContent=[displayName(athlete),athlete.code].filter(Boolean).join(' · ');
    form.reset();
    form.hidden=submit.disabled=false;
    status.textContent='';
    const close=document.getElementById('appealClose');
    close.onclick=()=>modal.close();
    modal.oncancel=e=>{if(submit.disabled)e.preventDefault()};
    modal.onclose=()=>form.reset();
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled)return;
      const fields=form.elements;
      const reporter=fields.reporter.value.trim(), reason=fields.reason.value.trim();
      const phone=fields.phone.value.replace(/[\s().-]/g,'');
      if(!reporter||!reason){status.textContent='Vui lòng nhập tên và lý do khiếu nại.';return}
      if(!/^[+]?[0-9]{8,15}$/.test(phone)){status.textContent='Vui lòng kiểm tra số điện thoại.';fields.phone.focus();return}
      submit.disabled=close.disabled=true;
      status.textContent='Đang gửi…';
      try{
        const {error}=await db.rpc('pantry_submit_rating_appeal',{p_athlete:athlete.ph_id,p_name:reporter,p_phone:phone,p_reason:reason});
        if(error)throw error;
        form.reset();
        form.hidden=true;
        status.textContent='Đã gửi khiếu nại đến quản trị viên chính.';
      }catch{status.textContent='Chưa gửi được khiếu nại. Vui lòng thử lại.'}
      finally{submit.disabled=close.disabled=false}
    };
    modal.showModal();
  }

  async function readTick(athlete) {
    const {data}=await db.rpc('pantry_player_record',{p_id:athlete.ph_id});
    athlete.green_tick=data?.player?.green_tick;
  }

  async function openDetail(athlete) {
    if (athlete.green_tick == null) await readTick(athlete);
    if (dialog.open) return;
    selected = athlete;
    const heading = element('div', 'ph-detail-heading');
    const name = element('h2', '', displayName(athlete));
    name.id = 'phDetailName';
    showGreenTick(name, athlete);
    const identity=element('div','ph-identity');
    heading.append(avatar(athlete),identity);
    identity.append(name);
    bindPortraitZoom(heading);
    const rating = element('div');
    const register = element('button', 'secondary', 'Đăng ký giải');
    register.type = 'button';
    register.onclick = () => {
      dialog.close();
      void openRegistration({id: athlete.ph_id, name: displayName(athlete), directory: true});
    };
    const link=element('a','ph-profile-link','Xem hồ sơ →');
    link.href='#player/'+athlete.ph_id;
    link.onclick=()=>dialog.close();
    identity.append(link);
    const appeal=element('button','secondary','Khiếu nại điểm');
    appeal.type='button';
    appeal.onclick=()=>openAppeal(athlete);
    const actions=element('div','ph-pair-actions');
    actions.append(register,appeal);
    const code=element('small','pt-code',[athlete.code,athlete.nickname].filter(Boolean).join(' · '));
    detail.replaceChildren(heading,code,rating,actions);
    renderRatings(rating, athlete, false);
    dialog.showModal();
    const isOpen = () => dialog.open && heading.isConnected && selected === athlete;
    const {data: {session}} = await db.auth.getSession();
    if (!session || !isOpen()) return;
    const {data: admin} = await db.rpc('is_admin');
    if (admin === true && isOpen()) {
      renderRatings(rating, athlete, true);
      mountProfileActions(athlete, heading);
      mountMerge(athlete, heading, rating);
    }
  }

  function mountMerge(athlete, heading, rating) {
    const merge = element('button', 'secondary ph-merge-toggle', 'Gộp');
    merge.type = 'button';
    merge.setAttribute('aria-expanded', 'false');
    heading.append(merge);
    const panel = element('section', 'ph-merge-panel');
    panel.hidden = true;
    panel.append(element('h3', '', 'Gộp hồ sơ VĐV'));
    panel.append(element('p', 'ph-merge-note', 'Giữ hồ sơ hiện tại. Tìm hồ sơ trùng để lấy điểm trung bình và chỉ còn một VĐV trên bảng điểm.'));
    const label = element('label', '', 'Tìm tên hồ sơ cần gộp');
    const input = element('input');
    input.type = 'search';
    input.placeholder = 'Nhập tên hoặc biệt danh trên bảng điểm';
    label.append(input);
    const results = element('div', 'ph-merge-results');
    const preview = element('div', 'ph-merge-preview');
    const feedback = element('p', 'ph-feedback');
    feedback.setAttribute('role', 'status');
    let target = null, busy = false;

    const value = (row, key) => {
      const rating = pantryRating(row, key);
      return rating == null ? null : Number(Number(rating).toFixed(3));
    };
    const average = (a, b) => a == null ? b : b == null ? a : Math.round((Math.round(a*1000) + Math.round(b*1000))/2)/1000;
    function renderResults() {
      if (busy) return;
      target = null;
      preview.replaceChildren();
      results.replaceChildren();
      feedback.textContent = '';
      const query = searchKey(input.value);
      if (!query) { results.append(element('p','ph-merge-note','Nhập tên để tìm hồ sơ.')); return; }
      const matches = athletes.filter(row => row.ph_id !== athlete.ph_id && searchKey(displayName(row)).includes(query))
        .sort((a,b)=>displayName(a).localeCompare(displayName(b),'vi')).slice(0,20);
      if (!matches.length) results.append(element('p','ph-merge-note','Không tìm thấy hồ sơ phù hợp.'));
      for (const row of matches) {
        const button = element('button','ph-merge-result');
        button.type = 'button';
        const body = element('span','ph-merge-person');
        body.append(element('strong','',displayName(row)),element('small','', 'Doubles ' + score(value(row,'doubles')) + ' · Mixed ' + score(value(row,'mixed'))));
        button.append(avatar(row),body);
        button.onclick = () => selectTarget(row);
        results.append(button);
      }
    }
    function selectTarget(row) {
      if (busy) return;
      target = row;
      feedback.textContent = '';
      const expected = {
        keep_name:displayName(athlete),merge_name:displayName(row),
        keep_doubles:value(athlete,'doubles'),keep_mixed:value(athlete,'mixed'),
        merge_doubles:value(row,'doubles'),merge_mixed:value(row,'mixed')
      };
      const grid = element('div','ph-merge-comparison');
      for(const [name, d, m, primary] of [
        ['Giữ: '+expected.keep_name, expected.keep_doubles, expected.keep_mixed, false],
        ['Gộp: '+expected.merge_name, expected.merge_doubles, expected.merge_mixed, false],
        ['Điểm sau khi gộp',average(expected.keep_doubles,expected.merge_doubles),average(expected.keep_mixed,expected.merge_mixed),true]
      ]) {
        const card = element('div',primary?'ph-merge-final':'ph-merge-score');
        card.append(element('b','',name),element('p','', 'Doubles: '+score(d)+' · Mixed: '+score(m)));
        grid.append(card);
      }
      const confirm = element('button','', 'Xác nhận gộp');
      confirm.type = 'button';
      const cancel = element('button','secondary','Chọn lại');
      cancel.type = 'button';
      cancel.onclick = () => { target=null; preview.replaceChildren(); input.focus(); };
      confirm.onclick = async () => {
        if (busy || target !== row) return;
        busy = true;
        const controls = [...dialog.querySelectorAll('button,input,select')].map(el=>[el,el.disabled]);
        for (const [el] of controls) el.disabled=true;
        feedback.textContent = 'Đang gộp hồ sơ…';
        try {
          const {data,error}=await db.rpc('pantry_admin_merge_athletes',{p_keep:athlete.ph_id,p_merge:row.ph_id,p_expected:expected});
          if (error || !data) throw error ?? new Error('Không nhận được kết quả gộp.');
          Object.assign(athlete,data);
          await readTick(athlete);
          showGreenTick(heading.querySelector('h2'), athlete);
          athletes=athletes.filter(item=>item.ph_id!==row.ph_id);
          page=0;
          if (dialog.open && selected===athlete) {
            heading.querySelector('.ph-avatar').replaceWith(avatar(athlete));
            bindPortraitZoom(heading);
            renderRatings(rating,athlete,true);
            input.value='';
            results.replaceChildren();
            preview.replaceChildren();
            target=null;
            feedback.textContent='Đã gộp thành công. Điểm Pantry đã cập nhật.';
          }
          render();
          void Promise.resolve(onMerged()).catch(()=>{});
        } catch (error) {
          feedback.textContent=error.message || 'Không gộp được VĐV. Vui lòng thử lại.';
        } finally {
          busy=false;
          for(const [el,disabled] of controls) el.disabled=disabled;
        }
      };
      const buttons=element('div','ph-merge-buttons');
      buttons.append(confirm,cancel);
      preview.replaceChildren(grid,buttons);
      preview.scrollIntoView({block:'nearest',behavior:'smooth'});
    }
    input.oninput=renderResults;
    merge.onclick=()=>{
      if(busy)return;
      panel.hidden=!panel.hidden;
      merge.setAttribute('aria-expanded',String(!panel.hidden));
      if(!panel.hidden){input.value=displayName(athlete);renderResults();panel.scrollIntoView({block:'nearest',behavior:'smooth'});input.focus();}
    };
    panel.append(label,results,preview,feedback);
    detail.append(panel);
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
        bindPortraitZoom(heading);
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
        const heading = detail.querySelector('.ph-detail-heading');
        const title = heading?.querySelector('h2');
        const name = displayName(athlete);
        nameInput.value = name;
        if (title && title.textContent !== name) {
          title.textContent = name;
          showGreenTick(title, athlete);
          heading.querySelector('.ph-avatar').replaceWith(avatar(athlete));
          bindPortraitZoom(heading);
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
      const tick = element('button', 'secondary ph-toggle-tick');
      tick.type = 'button';
      const syncTick = () => {
        tick.disabled = typeof athlete.green_tick !== 'boolean';
        tick.textContent = tick.disabled ? 'Chưa tải được tick' : athlete.green_tick ? 'Xóa tick' : 'Trao tick xanh';
      };
      syncTick();
      tick.onclick = async () => {
        const enabled = !athlete.green_tick;
        tick.disabled = true;
        tick.textContent = 'Đang lưu…';
        try {
          const {data,error} = await db.rpc('pantry_set_green_tick', {p_id:athlete.ph_id,p_enabled:enabled});
          if (error || data !== enabled) throw error || new Error();
          athlete.green_tick = data;
          const row = athletes.find(item=>item.ph_id===athlete.ph_id);
          if (row) row.green_tick = data;
          if (selected === athlete) showGreenTick(detail.querySelector('h2'), athlete);
          render();
          feedback.textContent = enabled ? 'Đã trao tick xanh.' : 'Đã xóa tick.';
        } catch {
          feedback.textContent = 'Không lưu được tick. Vui lòng thử lại.';
        } finally {
          syncTick();
        }
      };
      form.append(save, tick, feedback);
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
  async function openForAppeal(appeal, isCurrent) {
    const {data,error}=await db.from(table).select(columns).eq('ph_id',appeal.athlete_id).is('removed_at',null).maybeSingle();
    if (!isCurrent() || dialog.open) return;
    if (error) throw error;
    if (!data) return false;
    const athlete=athletes.find(row=>row.ph_id===data.ph_id) ?? {code:appeal.code};
    Object.assign(athlete,data);
    // The directory section is hidden while the admin inbox is active.
    document.body.append(dialog);
    dialog.addEventListener('close',()=>section.append(dialog),{once:true});
    await openDetail(athlete);
    return true;
  }
  return {load, openForAppeal, refresh: () => { loaded = false; return load(); }};
}
