import {pairColumns} from './pair-rating.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => '&#'+ch.charCodeAt(0)+';');
export const key = value => String(value ?? '').toLocaleLowerCase('vi').normalize('NFD')
  .replace(/\p{M}/gu, '').replaceAll('đ','d').trim().replace(/\s+/g,' ');
export const fmt = n => n == null ? '—' : Number(n).toFixed(3);
export const full = r => r?.slots != null && r.used >= r.slots;
export const name = row => row.custom_display_name ?? row.display_name;
export const matches = (row,q) => [name(row),row.nickname,row.code].some(v => key(v).includes(q));
export const duplicate = (rows,str,id) => key(str) && rows.find(r=>r.ph_id!==id && key(name(r))===key(str));
export const capacity = r => [
  r.locked ? 'Đã khóa' : r.closed ? 'Đã đóng đăng ký' : full(r) ? 'Đủ đội · Nhận đơn chờ' : 'Mở đăng ký',
  r.used + (r.slots == null ? '' : '/'+r.slots)+' đội',
  r.ceiling == null ? 'Không giới hạn điểm' : 'Trần '+fmt(r.ceiling)+' · Dung sai Doubles +'+fmt(r.allowance)+' · Mixed +'+fmt(r.mixedAllowance??r.allowance)
].join(' · ');

export function scorePair(first,second,rules={}) {
  const {type,columns,adjusted}=pairColumns(first,second);
  const milli = n=>Math.round(n*1000);
  const a = type && first[columns[0]], b = type && second[columns[1]];
  const total = a == null || b == null ? null : (milli(a)+milli(b))/1000;
  const diff = total == null || rules.ceiling == null ? null : milli(total)-milli(rules.ceiling);
  const tolerance = type==='mixed' ? rules.mixedAllowance??rules.allowance : rules.allowance;
  const flag = total == null ? 'unknown' : diff == null || diff<=0 ? 'ok' : diff<=milli(tolerance||0) ? 'near' : 'over';
  const label = {unknown:'Thiếu điểm hoặc giới tính',ok:diff==null?'Chưa đặt trần':'Đúng trình',near:'Trong dung sai',over:'Vượt mức cho phép'}[flag];
  const sources=columns.map(c=>c==='mixed'?'Mixed':c?'Doubles':'');
  return {a,b,total,flag,sources,adjusted,type:adjusted?sources.join(' + '):type==='mixed'?'Mixed':type?'Doubles':'',label:label+(diff>0?' (+'+fmt(diff/1000)+')':'')};
}
export function options(rows,first,text,rules,busy) {
  const q=key(text);
  if(!q && rules.ceiling==null)return [];
  return rows.filter(r=>r.ph_id!==first.ph_id && !busy.has(r.ph_id) && (!q||matches(r,q)))
    .map(row=>({row,score:scorePair(first,row,rules)}))
    .filter(x=>q||['ok','near'].includes(x.score.flag))
    .sort((a,b)=>q ? name(a.row).localeCompare(name(b.row),'vi') || a.row.ph_id.localeCompare(b.row.ph_id)
      : (a.score.flag==='near')-(b.score.flag==='near') || b.score.total-a.score.total)
    .slice(0,q?15:4);
}
export function person(row,points,source='') {
  const avatar = row.avatar_url?.startsWith('https://') ?
    '<img alt="" loading="lazy" referrerpolicy="no-referrer" src="'+esc(row.avatar_url)+'">' : '<span class="pt-avatar">'+esc(name(row)?.slice(0,1))+'</span>';
  const meta = [source,row.code,row.nickname,({male:'Nam',female:'Nữ'})[row.directory_gender]].filter(Boolean).join(' · ');
  return '<div class="pt-person">'+avatar+'<span>'+esc(name(row))+'<small>'+esc(meta)+'</small></span><b>'+fmt(points)+'</b></div>';
}
export function preview(first,partner,rules) {
  if(!partner)return person(first,null);
  const s=scorePair(first,partner,rules);
  return person(first,s.a,s.adjusted?s.sources[0]:'')+person(partner,s.b,s.adjusted?s.sources[1]:'')+'<div class="pt-tag '+s.flag+'"><b>'+s.type+' · Tổng '+fmt(s.total)+'</b> '+s.label+'</div>';
}
export function picker(container,rows,first,rules,busy,change) {
  const input=container.querySelector('input'), result=container.querySelector('[data-options]');
  const chosen=container.querySelector('[data-chosen]'), hint=container.querySelector('small');
  function draw() {
    const choices=options(rows,first,input.value,rules,busy);
    hint.textContent=input.value.trim() ? (choices.length?'Chạm để chọn partner.':'Không tìm thấy partner còn trống.')
      : rules.ceiling==null?'Tìm theo tên, biệt danh hoặc mã PT.':choices.length?'Gợi ý theo tổng điểm gần trần':'Chưa có gợi ý phù hợp. Bạn vẫn có thể tìm theo tên.';
    result.replaceChildren();
    result.hidden=!choices.length;
    for(const {row,score:s} of choices) {
      const btn=document.createElement('button');
      btn.type='button';
      btn.innerHTML=person(row,s.b,s.adjusted?s.sources[1]:'')+'<small class="pt-tag '+s.flag+'">'+s.type+' · Tổng '+fmt(s.total)+' · '+s.label+'</small>';
      btn.onclick=()=>{
        input.hidden=result.hidden=hint.hidden=true;
        chosen.hidden=false;
        chosen.innerHTML='<div>'+preview(first,row,rules)+'</div><button class="secondary" type="button">Đổi</button>';
        chosen.querySelector('button').onclick=()=>{reset();input.focus()};
        change(row);
      };
      result.append(btn);
    }
  }
  function reset() {
    input.value='';
    input.hidden=hint.hidden=false;
    chosen.hidden=true;
    chosen.replaceChildren();
    change(null);
    draw();
  }
  input.oninput=draw;
  input.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};
  reset();
}

export async function mountLimits(root,db,eventId) {
  const box=document.createElement('details');
  box.className='pt-limits panel';
  root.querySelector('.roster-paste')?.before(box);
  const {data,error}=await db.rpc('pantry_registration_info',{p_event:eventId});
  if(!box.isConnected)return;
  if(error||!data?.rules){box.innerHTML='<summary>Không tải được điều lệ đăng ký</summary>';return}
  box.innerHTML=`<summary></summary><form>
    <label>Trần điểm cặp<input name="ceiling" type="number" min="0" max="20" step="0.001" placeholder="Không giới hạn"></label>
    <label>Dung sai Mixed<input name="mixedAllowance" type="number" min="0" max="20" step="0.001" required></label>
    <label>Dung sai Doubles<input name="allowance" type="number" min="0" max="20" step="0.001" required></label>
    <label>Số đội tối đa<input name="slots" type="number" min="1" max="10000" placeholder="Theo nội dung"></label>
    <label><input type="checkbox" name="closed"> Đóng đăng ký sớm</label>
    <button>Lưu điều lệ</button><span role="status"></span></form>
    <small>Khi đủ đội, đơn mới vào danh sách chờ. Vẫn nhận đăng ký sau khi chia bảng. Đăng ký đóng khi BTC chủ động đóng hoặc tạo lịch đấu.</small>`;
  const form=box.querySelector('form'),fields=form.elements,msg=form.querySelector('span');
  function fill(r) {
    box.querySelector('summary').textContent='Điều lệ đăng ký · '+capacity(r);
    fields.ceiling.value=r.ceiling??'';
    fields.allowance.value=r.allowance;
    fields.mixedAllowance.value=r.mixedAllowance??r.allowance;
    fields.slots.value=r.overrideSlots??'';
    fields.slots.placeholder=r.slots??'Theo nội dung';
    fields.closed.checked=r.closed;
  }
  fill(data.rules);
  form.onsubmit=async e=>{
    e.preventDefault();
    const btn=form.querySelector('button');
    btn.disabled=true;
    const {data,error}=await db.rpc('pantry_set_pair_limits',{p_event:eventId,p_ceiling:fields.ceiling.value||null,
      p_allowance:fields.allowance.value,p_mixed:fields.mixedAllowance.value,p_slots:fields.slots.value||null,p_closed:fields.closed.checked});
    btn.disabled=false;
    msg.textContent=error?.message??'Đã lưu';
    if(!error)fill(data);
  };
}
