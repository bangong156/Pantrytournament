import {esc,key,matches,person,preview,name} from './registration-tools.js';
import './backup-team.css';

export function openBackup(db,team,eventId,refresh) {
  const dialog=document.createElement('dialog');
  const revision=team.backup_revision||0;
  const title=revision?'THÊM ĐỘI':'THAY BACKUP';
  dialog.className='backup-dialog';
  dialog.innerHTML=`
    <header><strong>${title}</strong><button type="button" class="secondary">Đóng</button></header>
    <h3>${esc(team.name)}</h3>
    <p>Giữ nguyên suất bốc thăm, lịch đấu và trạng thái lệ phí. Đội mới cần check-in lại.</p>
    <section></section><p role="status"></p>
    <footer><button data-empty class="secondary">THAY BACKUP</button>
    <button data-save disabled hidden>THÊM ĐỘI</button></footer>`;
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s);
  const empty=$('[data-empty]'),save=$('[data-save]'),status=$('[role=status]');
  let saving=false;
  const pair=[null,null];
  $('header button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.oncancel=e=>{if(saving)e.preventDefault()};
  empty.hidden=revision>0&&team.name==='BACKUP';
  dialog.showModal();

  async function submit(fill) {
    if(saving||!dialog.open)return;
    const label=fill?pair.map(name).join(' - '):'BACKUP';
    if(!confirm('Thay “'+team.name+'” bằng “'+label+'”? Đơn cũ sẽ được rút khỏi nội dung này.'))return;
    saving=true;
    dialog.inert=true;
    status.textContent='Đang lưu…';
    try {
      const {error}=await db.rpc('pantry_backup_team',{p_team:team.id,p_event:eventId,p_revision:revision,
        p_name:team.name,p_first:fill?pair[0].ph_id:null,p_second:fill?pair[1].ph_id:null});
      if(error)throw error;
      dialog.close();
      await refresh();
    } catch(err) {
      if(dialog.open)status.textContent=err.message;
      else alert('Đã lưu. Vui lòng tải lại danh sách.');
    } finally {saving=false;dialog.inert=false}
  }
  empty.onclick=()=>submit(false);
  save.onclick=()=>submit(true);
  if(!revision) {
    $('section').textContent='Hai VĐV hiện tại sẽ được gỡ khỏi đội. Bấm THÊM ĐỘI khi đã có cặp thay thế.';
    return;
  }
  status.textContent='Đang tải danh sách VĐV…';
  Promise.all([db.rpc('pantry_directory_cards'),db.rpc('pantry_registration_info',{p_event:eventId})])
    .then(([directory,info])=>{
      if(!dialog.open)return;
      if(directory.error||info.error)throw directory.error||info.error;
      const busy=new Set(info.data.busy);
      const rows=directory.data.filter(r=>!busy.has(r.ph_id));
      const section=$('section');
      save.hidden=false;
      function draw() {
        status.textContent='';
        section.replaceChildren();
        save.disabled=!pair.every(Boolean);
        pair.forEach((row,i)=>{
          const box=document.createElement('div');
          section.append(box);
          const label='VĐV '+(i+1);
          if(row){
            box.innerHTML='<button class="secondary backup-change">'+label+' · '+esc(name(row))+' · Đổi</button>';
            box.firstChild.onclick=()=>{pair[i]=null;draw();section.children[i].querySelector('input').focus()};
            return;
          }
          box.innerHTML='<label>'+label+'<input type="search" autocomplete="off" placeholder="Tên, biệt danh hoặc mã PT"></label><div class="backup-results"></div>';
          const input=box.querySelector('input'),results=box.lastChild;
          input.oninput=input.onfocus=()=>{
            section.querySelectorAll('.backup-results').forEach(el=>el.replaceChildren());
            const q=key(input.value);
            const choices=rows.filter(r=>r.ph_id!==pair[1-i]?.ph_id&&matches(r,q)).slice(0,15);
            if(!choices.length)results.textContent='Không tìm thấy VĐV còn trống.';
            for(const r of choices){
              const option=document.createElement('button');
              option.className='secondary';
              option.innerHTML=person(r,r.doubles,'Doubles');
              option.onclick=()=>{pair[i]=r;draw();section.querySelector('input')?.focus()};
              results.append(option);
            }
          };
        });
        if(!save.disabled)section.insertAdjacentHTML('beforeend',preview(...pair,info.data.rules||{}));
      }
      draw();
    }).catch(err=>{status.textContent='Không tải được danh sách. '+err.message});
}
