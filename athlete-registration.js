import { pairRatingType } from './pair-rating.js';

const get = id => document.getElementById(id);
export const partnerSearchKey = value => String(value ?? '').toLocaleLowerCase('vi').normalize('NFD')
  .replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim();
const partnerName = row => row.custom_display_name ?? row.display_name;
export function findRegistrationPartners(rows, currentId, query) {
  const key = partnerSearchKey(query);
  if (!key) return [];
  return rows.filter(row => row.ph_id !== currentId && partnerSearchKey(partnerName(row)).includes(key))
    .sort((a, b) => partnerName(a).localeCompare(partnerName(b), 'vi') || a.ph_id.localeCompare(b.ph_id))
    .slice(0, 15);
}

export function bindAthleteRegistration(db, onProfileApproved) {
  const dialog = get('eventRegistrationDialog');
  const form = get('eventRegistrationForm');
  const tournament = get('registrationTournament');
  const event = get('registrationEvent');
  const status = get('eventRegistrationMessage');
  const send = form.querySelector('[type=submit]');
  let selected = null;
  let events = [];
  let opening = 0;
  let reviewing = 0;
  const partnerSearch = get('registrationPartnerSearch');
  const partnerResults = get('registrationPartnerResults');
  const partnerSelected = get('registrationPartnerSelected');
  const partnerHint = get('registrationPartnerHint');
  let partners = [], partner = null, partnerLoading = false, sending = false;

  function updateSend() {
    send.disabled = sending || !event.value || Boolean(partnerSearch.value.trim() && !partner);
  }
  function partnerInfo(row) {
    const nodes = [];
    const url = row.custom_avatar_url ?? row.avatar_url;
    if (url?.startsWith('https://')) {
      const image = document.createElement('img');
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      image.src = url;
      image.onerror = () => image.remove();
      nodes.push(image);
    }
    const name = document.createElement('span');
    const gender = ({male:'Nam', female:'Nữ'})[row.directory_gender];
    name.textContent = [partnerName(row), gender].filter(Boolean).join(' · ');
    nodes.push(name);
    return nodes;
  }
  function renderPartners() {
    partnerResults.replaceChildren();
    partnerResults.hidden = true;
    if (!partnerLoading && !partner && partnerSearch.value.trim()) {
      const matches = findRegistrationPartners(partners, selected?.id, partnerSearch.value);
      partnerHint.textContent = matches.length ? 'Chạm vào tên để chọn partner.' : 'Không tìm thấy VĐV phù hợp.';
      for (const row of matches) {
        const button = document.createElement('button');
        button.type = 'button';
        button.append(...partnerInfo(row));
        button.onclick = () => {
          if (sending) return;
          partner = row;
          partnerSearch.value = '';
          partnerSearch.hidden = true;
          const clear = document.createElement('button');
          clear.type = 'button';
          clear.className = 'secondary';
          clear.textContent = 'Đổi';
          clear.onclick = () => { if (!sending) { resetPartner(); partnerSearch.focus(); } };
          partnerSelected.replaceChildren(...partnerInfo(row), clear);
          partnerSelected.hidden = false;
          const first = partners.find(person => person.ph_id === selected.id);
          const type = pairRatingType(first ? first.directory_gender : selected.gender, partner.directory_gender);
          partnerHint.textContent = type
            ? 'Cặp này tính theo điểm ' + (type === 'mixed' ? 'Mixed' : 'Doubles') + ' của từng VĐV.'
            : 'Chưa đủ thông tin giới tính để tính điểm cặp.';
          renderPartners();
        };
        partnerResults.append(button);
      }
      partnerResults.hidden = !matches.length;
    } else if (!partnerLoading && !partner) {
      partnerHint.textContent = 'Chọn partner từ Bảng điểm Pantry (không bắt buộc).';
    }
    updateSend();
  }
  function resetPartner() {
    partner = null;
    partnerSearch.value = '';
    partnerSearch.hidden = false;
    partnerSelected.hidden = true;
    partnerSelected.replaceChildren();
    renderPartners();
  }
  partnerSearch.oninput = renderPartners;
  partnerSearch.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };

  async function loadPartners(request) {
    partnerLoading = true;
    partnerSearch.disabled = true;
    partnerHint.textContent = 'Đang tải danh sách partner…';
    try {
      const rows = [];
      const size = 500;
      for (let offset = 0; ; offset += size) {
        const {data,error} = await db.from('pantry_ph_athletes')
          .select('ph_id,display_name,custom_display_name,avatar_url,custom_avatar_url,directory_gender')
          .is('removed_at',null).order('ph_id').range(offset, offset + size - 1);
        if (request !== opening || !dialog.open) return;
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < size) break;
      }
      partners = rows;
      partnerLoading = false;
      partnerSearch.disabled = false;
      renderPartners();
    } catch {
      if (request !== opening || !dialog.open) return;
      partnerLoading = false;
      partnerHint.textContent = 'Không tải được danh sách partner. Mở lại form để thử.';
    }
  }

  function updateEvents() {
    event.replaceChildren(new Option('Chọn nội dung', ''));
    for (const entry of events.filter(item => item.tournament_id === tournament.value)) {
      event.add(new Option(entry.event, entry.event_id));
    }
    event.disabled = !tournament.value;
    updateSend();
  }
  tournament.onchange = updateEvents;
  event.onchange = updateSend;
  get('eventRegistrationClose').onclick = () => dialog.close();

  async function open(athlete) {
    const request = ++opening;
    selected = athlete;
    events = [];
    form.reset();
    sending = false;
    partners = [];
    partnerLoading = false;
    resetPartner();
    get('eventRegistrationAthlete').textContent = athlete.name;
    tournament.replaceChildren(new Option('Chọn giải', ''));
    tournament.disabled = true;
    updateEvents();
    status.textContent = 'Đang tải các giải mở đăng ký…';
    if (!dialog.open) dialog.showModal();
    void loadPartners(request);
    const {data, error} = await db.rpc('pantry_open_registrations');
    if (opening !== request || !dialog.open) return;
    if (error) {
      status.textContent = 'Không tải được danh sách giải. Hãy mở lại form để thử.';
      return;
    }
    events = data ?? [];
    for (const [id, item] of new Map(events.map(item => [item.tournament_id, item]))) {
      tournament.add(new Option([item.tournament, item.date].filter(Boolean).join(' · '), id));
    }
    tournament.disabled = !events.length;
    status.textContent = events.length ? '' : 'Hiện chưa có giải mở đăng ký.';
  }

  form.onsubmit = async e => {
    e.preventDefault();
    if (send.disabled || !selected) return;
    const attempt = opening;
    sending = true;
    updateSend();
    status.textContent = 'Đang gửi đăng ký…';
    const {error} = await db.rpc('pantry_request_event_with_partner', {
      p_athlete: selected.id,
      p_directory: selected.directory,
      p_event: event.value,
      p_contact: form.elements.contact.value.trim(),
      p_partner: partner?.ph_id ?? null
    });
    if (opening !== attempt || !dialog.open) return;
    status.textContent = error ? error.message : 'Đã gửi đăng ký. Admin sẽ xem xét và duyệt.';
    sending = false;
    if (!error) {
      tournament.value = '';
      updateEvents();
      form.elements.contact.value = '';
      resetPartner();
    }
    updateSend();
  };

  const reviewFilter = get('registrationReviewFilter');
  const reviewMessage = get('registrationReviewMessage');
  const profileList = get('profileReviewList');
  const eventList = get('eventReviewList');

  function reviewRow(id, kind, title, description, imageUrl, state, entry = null) {
    const willTransfer = kind === 'event' && entry?.format === 'doubles' && Boolean(entry.partner_name);
    const row = document.createElement('div');
    row.className = 'athlete-workspace-card';
    if (imageUrl) {
      const image = document.createElement('img');
      image.loading = 'lazy';
      image.alt = '';
      image.src = imageUrl;
      row.append(image);
    }
    const body = document.createElement('div');
    const name = document.createElement('b');
    const information = document.createElement('small');
    name.textContent = title;
    information.textContent = description;
    body.append(name, information);
    row.append(body);
    if (state === 'pending') {
      const actions = document.createElement('div');
      actions.className = 'tabs';
      row.append(actions);
      for (const approve of [true, false]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = approve ? (willTransfer ? 'Duyệt & thêm đội' : 'Duyệt') : 'Từ chối';
        if (!approve) button.className = 'secondary';
        actions.append(button);
        button.onclick = async () => {
          for (const item of actions.children) item.disabled = true;
          const {error} = await db.rpc('pantry_admin_review_registration', {p_kind: kind, p_id: id, p_approve: approve});
          if (error) {
            reviewMessage.textContent = error.message;
            for (const item of actions.children) item.disabled = false;
            return;
          }
          await loadReview();
          reviewMessage.textContent = approve ? (willTransfer ? 'Đã duyệt và đưa cặp vào danh sách VĐV/Đội của nội dung ' + entry.event + '.' : 'Đã duyệt.') : 'Đã từ chối.';
          if (approve && kind === 'profile') void onProfileApproved();
        };
      }
    }
    return row;
  }

  async function loadReview() {
    const attempt = ++reviewing;
    const state = reviewFilter.value;
    const {data, error} = await db.rpc('pantry_admin_registration_requests', {p_status: state});
    if (attempt !== reviewing) return;
    reviewMessage.textContent = error?.message ?? '';
    if (error) return;
    const profiles = data.profiles.map(({id, submitted_profile: profile}) => reviewRow(id, 'profile', profile.full_name,
      [profile.nickname, profile.gender, profile.pvna_phone,
        profile.self_rating != null && profile.self_rating !== '' ? 'Điểm tự chấm ' + profile.self_rating : null].filter(Boolean).join(' · '), profile.portrait_url, state));
    const entries = data.events.map(entry => reviewRow(entry.id, 'event', [entry.name, entry.partner_name].filter(Boolean).join(' – '),
      [entry.tournament, entry.event, entry.start_date, entry.contact,
        entry.roster_team_id ? 'Đã chuyển vào danh sách đội' : state === 'pending' && entry.format === 'doubles' && entry.partner_name ? 'Duyệt sẽ tự thêm cặp vào nội dung' : null].filter(Boolean).join(' · '), null, state, entry));
    const empty = text => {
      const message = document.createElement('p');
      message.className = 'athlete-review-empty';
      message.textContent = text;
      return message;
    };
    profileList.replaceChildren(...(profiles.length ? profiles : [empty('Chưa có hồ sơ.')]));
    eventList.replaceChildren(...(entries.length ? entries : [empty('Chưa có đơn thi đấu.')]));
  }
  reviewFilter.onchange = () => void loadReview();
  get('refreshRegistrationReview').onclick = () => void loadReview();
  return {open, loadReview};
}
