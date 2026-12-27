// These functions are shared by the iOS runtime and the deterministic tests.
export const site = 'https://giaipantry.com';
export const isID = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
export const clock = t => t.start_time?.slice(0,5) || '';
export const shortDate = t => t.start_date?.slice(0,10).split('-').reverse().join('/') || '';

export function linkPath(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'giaipantry:' || url.hostname !== 'open' || url.username || url.password ||
      url.port || url.hash || !['','/'].includes(url.pathname)) return null;
  const params = url.searchParams;
  for (const key of params.keys()) {
    if (!['tournament','event','team','match','view'].includes(key) || params.getAll(key).length !== 1) return null;
    if (key === 'view' ? params.get(key) !== 'info' : !isID(params.get(key))) return null;
  }
  if (!params.has('tournament') || (params.has('team') && params.has('match')) ||
      ((params.has('team') || params.has('match')) && (!params.has('event') || params.has('view')))) return null;
  return '/?' + params;
}

export function reminderAt(t) {
  if (!/^\d{4}-\d\d-\d\d$/.test(t.start_date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock(t))) return NaN;
  return Date.parse(t.start_date+'T'+clock(t)+':00+07:00') - 30*60*1000;
}

export function nextNotice(pending, t, now = Date.now()) {
  const at = reminderAt(t);
  if (!isID(t.id) || !Number.isFinite(at) || at <= now+1000) return null;
  const taken = new Set(pending.map(item=>item.id));
  let id = 1;
  while (taken.has(id)) id++;
  return {id, title:t.name, body:'Giải bắt đầu lúc '+clock(t)+' ngày '+shortDate(t)+'. Còn 30 phút để chuẩn bị.',
    schedule:{at:new Date(at)},extra:{tournament:t.id, at}};
}

export function storedList(storage, key) {
  try {
    const list = JSON.parse(storage.getItem(key));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

export const teamKey = 'gp:watch:1';
export const bookmarksKey = 'gp:bookmarks:1';
export const validTeam = team => isID(team?.tournament) && isID(team.event) && isID(team.id);
export const teamPath = team => '/?'+new URLSearchParams({tournament:team.tournament,event:team.event,team:team.id});
export const watchList = storage => storedList(storage,teamKey).filter(validTeam).slice(0,10);

export function callsFor(teams, rows) {
  // A match is called when operations assigns a court, before play starts.
  const calls = [];
  for (const m of rows) {
    if (!isID(m.id) || m.status !== 'scheduled' || !Number.isInteger(m.court_number) || m.court_number<1 ||
        !m.team1_id || !m.team2_id || m.team1_id===m.team2_id) continue;
    const team = teams.find(t=>t.tournament===m.tournament_id && t.event===m.event_id &&
      (t.id===m.team1_id || t.id===m.team2_id));
    if (team) calls.push({key:m.id+'/'+m.court_number,team,code:m.match_code,court:m.court_number,
      href:'/?'+new URLSearchParams({tournament:team.tournament,event:team.event,match:m.id})});
  }
  return calls;
}

const functions = /^\/\.netlify\/functions\/(video-playback|video-create|video-broadcast|organizer-accounts)$/;
export function nativeRequest(request) {
  return async function(path, {signal,method='GET',headers={},body}={}) {
    const url = new URL(path,site);
    if (url.origin !== site || url.username || url.password || !functions.test(url.pathname) || url.hash ||
        (method !== 'GET' && method !== 'POST')) throw new TypeError('Đường dẫn dịch vụ không hợp lệ.');
    const aborted = () => new DOMException('Đã hủy yêu cầu.','AbortError');
    if (signal?.aborted) throw aborted();
    let stop;
    const cancel = new Promise((_,reject)=>{stop=()=>reject(aborted());});
    signal?.addEventListener('abort',stop,{once:true});
    try {
      const {data,status} = await Promise.race([request({
        url:url.href,method,headers:{...headers,'Cache-Control':'no-cache'},
        ...(body == null ? {} : {data:JSON.parse(body)}),
        responseType:'json',connectTimeout:12000,readTimeout:12000,disableRedirects:true
      }),cancel]);
      if (signal?.aborted) throw aborted();
      return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    } finally {signal?.removeEventListener('abort',stop);}
  };
}
