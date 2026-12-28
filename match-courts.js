export function courtLabel(number) {
  return Number.isInteger(number)&&number>0?`SÂN ${number}`:'';
}
export function courtOptions(current,count=6) {
  return Array.from({length:Number.isInteger(count)&&count>0?count:6},(_,i)=>i+1);
}
export async function assignCourt(db, tournamentId, matchId, value, expectedCourt=undefined) {
  const court=value===''?null:Number(value);
  if(court!==null&&(!Number.isInteger(court)||court<=0))throw new Error('Sân phải là số nguyên dương.');
  let query=db.from('matches').update({court_number:court}).eq('tournament_id',tournamentId).eq('id',matchId);
  if(expectedCourt!==undefined){query=query.eq('status','scheduled');query=expectedCourt===null?query.is('court_number',null):query.eq('court_number',expectedCourt)}
  const {data,error}=await query.select('id,court_number').single();
  if(error)throw error;
  return data;
}
// The unique index handles simultaneous starts. Resolve its error to the same
// friendly court warning as the database guard, using public read permissions.
export async function courtConflictMessage(client,matchId,error) {
  if(error?.code!=='23505'||!String(error.message).includes('matches_playing_court_unique'))return error.message;
  const {data:match}=await client.from('matches').select('tournament_id,court_number').eq('id',matchId).maybeSingle();
  if(match?.court_number){
    const {data:other}=await client.from('matches').select('match_code').eq('tournament_id',match.tournament_id).eq('court_number',match.court_number).eq('status','playing').neq('id',matchId).limit(1).maybeSingle();
    if(other)return `Sân ${match.court_number} đang có trận ${other.match_code}.`;
  }
  return 'Sân vừa có trận khác bắt đầu. Vui lòng kiểm tra lại sân.';
}

// Shared by the opening-serve dialog and the managed knockout scorekeeper.
export function refereeCourtPicker(match,count){
  const current=match.court_number??null;
  const choices=courtOptions(current,count);
  const preferred=current??(match.status==='scheduled'&&choices.includes(match.default_court_number)?match.default_court_number:null);
  return `<label class="ref-court">Sân thi đấu<select name="court" required>
    ${preferred==null?'<option value="" selected disabled>Chọn sân</option>':''}
    ${choices.map(n=>'<option value="'+n+'" '+(preferred===n?'selected':'')+'>Sân '+n+'</option>').join('')}
    ${current==null?'<option value="0">Chưa xếp sân · Không tự phát</option>':''}
  </select><small>Camera gắn với sân sẽ tự phát khi bắt đầu trận.</small></label>`;
}

export function mountGroupCourt(host,group,db,count,matches){
  const options=courtOptions(null,count);
  const select=document.createElement('select');
  select.className='match-court-select';
  select.setAttribute('aria-label','Gán sân cho bảng '+group.name);
  select.add(new Option('Gán sân cho cả bảng',''));
  for(const n of options)select.add(new Option('Cả bảng · Sân '+n,String(n)));
  const message=document.createElement('small');
  message.setAttribute('role','status');
  host.append(select,message);
  function sync(){
    const court=group.default_court_number;
    const valid=options.includes(court);
    select.value=valid?String(court):'';
    select.options[0].textContent=valid?'Bỏ sân mặc định':'Gán sân cho cả bảng';
    message.textContent=valid?'Trọng tài sẽ thấy sẵn sân '+court+' khi bắt đầu trận. Trận đã xếp sân riêng giữ nguyên.':court?'Sân cũ ngoài phạm vi giải. Vui lòng chọn lại.':'';
    for(const row of host.closest('.match-group').querySelectorAll('[data-group-court]')){
      const match=matches.find(m=>m.id===row.dataset.groupCourt);
      const first=row.querySelector('option[value=""]');
      if(first&&match?.status==='scheduled')first.textContent=valid?'Theo bảng · Sân '+court:'Chưa xếp sân';
    }
  }
  sync();
  select.onchange=async()=>{
    const next=Number(select.value)||null;
    select.disabled=true;
    message.textContent='Đang lưu…';
    try{
      let query=db.from('groups').update({default_court_number:next})
        .eq('tournament_id',db.event.tournament_id).eq('id',group.id);
      query=group.default_court_number==null?query.is('default_court_number',null):query.eq('default_court_number',group.default_court_number);
      const {data,error}=await query.select('default_court_number').maybeSingle();
      if(error)throw error;
      if(!data)throw new Error('Bảng đã thay đổi hoặc bạn không có quyền sửa. Vui lòng tải lại.');
      group.default_court_number=data.default_court_number;
      sync();
      if(!next)message.textContent='Đã bỏ sân mặc định.';
    }catch(e){sync();message.textContent='Không lưu được sân. '+e.message;}
    finally{select.disabled=false;}
  };
}
