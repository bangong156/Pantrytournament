import {createClient} from '@supabase/supabase-js';
import {VideoError,digest,validUUID} from './video-security.js';
export function videoRepository({url,key}){
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const check=({data,error,status},operation)=>{
    if(error){
      if(operation==='bind'&&error.code==='23505')throw new VideoError(409,'Sân này đã gắn với máy khác. Hãy bỏ gán máy cũ trước.');
      if(operation==='pair'&&error.code==='23505')throw new VideoError(409,'Số máy này đã được dùng. Chọn số khác hoặc nhờ điều hành ngắt máy cũ.');
      if(operation==='insert'&&['23505','P0001'].includes(error.code))throw new VideoError(409,'Máy chưa sẵn sàng hoặc máy và trận đã có phiên LIVE.');
      if(operation)console.error({operation,code:error.code,...(typeof status==='number'?{status}:{})});
      throw new VideoError(error.code==='23505'?409:503,error.code==='23505'?'Trận này đã có phiên LIVE. Hãy kết thúc phiên cũ trước.':'Không thể truy cập dịch vụ LIVE.');
    }
    return data;
  };
  return {
    async staff(token,matchId,tournamentId,{adminOnly=false}={}){
      const {data,error}=await db.auth.getUser(token);
      if(error||!data?.user)throw new VideoError(401,'Vui lòng đăng nhập lại.');
      const result=await db.from('profiles').select('role').eq('id',data.user.id).maybeSingle();
      if(result.error)console.error({code:result.error.code,status:result.status});
      const p=check(result);
      if(adminOnly&&String(p?.role).toLowerCase()!=='admin')throw new VideoError(403,'Chỉ quản trị viên được nạp lại video.');
      if(String(p?.role).toLowerCase()==='organizer'){
        if(!tournamentId){
          if(!validUUID(matchId))throw new VideoError(400,'Mã trận đấu không hợp lệ.');
          const match=check(await db.from('matches').select('tournament_id').eq('id',matchId).maybeSingle());
          if(!match)throw new VideoError(404,'Trận đấu không còn tồn tại.');
          tournamentId=match.tournament_id;
        }
        const access=await db.rpc('organizer_video_access',{p_user:data.user.id,p_tournament:tournamentId});
        if(access.error)throw new VideoError(access.error.code==='42501'?403:503,access.error.message);
        if(!access.data)throw new VideoError(403,'Bạn không có quyền vận hành giải đấu này.');
      }else if(!['admin','staff'].includes(String(p?.role).toLowerCase()))throw new VideoError(403,'Chỉ Admin / Staff được quản lý LIVE.');
      return data.user.id;
    },
    async authorizePublisher(row){
      if(!row.created_by)throw new VideoError(403,'Phiên LIVE không có người phụ trách.');
      const role=check(await db.from('profiles').select('role').eq('id',row.created_by).maybeSingle());
      if(['admin','staff'].includes(String(role?.role).toLowerCase()))return;
      if(String(role?.role).toLowerCase()!=='organizer')throw new VideoError(403,'Quyền phát LIVE đã hết hiệu lực.');
      const access=await db.rpc('organizer_video_access',{p_user:row.created_by,p_tournament:row.tournament_id});
      if(access.error)throw new VideoError(access.error.code==='42501'?403:503,access.error.message);
      if(!access.data)throw new VideoError(403,'Bạn không có quyền vận hành giải đấu này.');
    },
    async rate(key,limit){if(!check(await db.rpc('match_video_take_rate',{p_key:digest(key),p_limit:limit}),'rate'))throw new VideoError(429,'Quá nhiều yêu cầu. Vui lòng đợi một phút.');},
    async match(id){return check(await db.from('matches').select('id,event_id,tournament_id,match_code,team1_id,team2_id,status,completed_at,started_at,court_number,team1_score,team2_score').eq('id',id).maybeSingle(),'match');},
    async get(id){return check(await db.from('match_video_sessions').select('*').eq('id',id).maybeSingle(),'cleanup');},
    async activeMatch(id){return check(await db.from('match_video_sessions').select('*').eq('match_id',id).neq('status','ended').maybeSingle(),'cleanup');},
    async insert(row){return check(await db.from('match_video_sessions').insert(row).select().single(),'insert');},
    async cas(row,patch){return check(await db.from('match_video_sessions').update({...patch,version:row.version+1}).eq('id',row.id).eq('version',row.version).eq('status',row.status).select().maybeSingle(),'cas');},
    async rooms(){
      const rows=check(await db.from('match_video_rooms').select('tournament_id,tournaments(name,start_date)').gt('expires_at',new Date().toISOString()).order('expires_at',{ascending:false}));
      return rows.filter(row=>row.tournaments).map(row=>({id:row.tournament_id,name:row.tournaments.name,date:row.tournaments.start_date}));
    },
    async room(id){return check(await db.from('match_video_rooms').select('*').eq('tournament_id',id).maybeSingle());},
    async setRoom(room){check(await db.from('match_video_rooms').upsert(room));},
    async pair(device){check(await db.from('match_video_devices').insert(device),'pair');},
    async pulse(id,hash,armed){
      const now=new Date().toISOString();
      return check(await db.from('match_video_devices').update({last_seen_at:now,armed})
        .eq('id',id).eq('token_hash',hash).gt('expires_at',now).select('id,tournament_id,armed,slot,court_number,bound_by').maybeSingle());
    },
    async device(id){return check(await db.from('match_video_devices').select('*').eq('id',id).maybeSingle());},
    async bind(id,tid,court,user){
      return check(await db.rpc('match_video_bind_court',{p_id:id,p_tournament:tid,p_court:court,p_user:user}),'bind');
    },
    async autoTarget(id){
      return check(await db.from('match_video_auto_target').select('*').eq('device_id',id).maybeSingle(),'autoTarget');
    },
    async unpair(id,tid){return check(await db.rpc('match_video_unpair',{p_id:id,p_tournament:tid}));},
    async assignment(id){return check(await db.from('match_video_sessions').select('*').eq('device_id',id).neq('status','ended').maybeSingle());},
    async board(tid){
      const [devices,sessions,matches,teams,events,paused]=(await Promise.all([
        db.from('match_video_devices').select('id,slot,last_seen_at,expires_at,armed,recording,court_number').eq('tournament_id',tid).order('slot'),
        db.from('match_video_sessions').select('id,device_id,match_id,event_id,status,cleanup_after,recording').eq('tournament_id',tid).neq('status','ended'),
        db.from('matches').select('id,event_id,match_code,status,court_number,team1_id,team2_id,team1_score,team2_score').eq('tournament_id',tid)
          .in('status',['playing','scheduled']).order('status').order('court_number').order('scheduled_order'),
        db.from('teams').select('id,name').eq('tournament_id',tid),
        db.from('tournament_events').select('id,name').eq('tournament_id',tid),
        db.from('match_video_auto_target').select('device_id').eq('tournament_id',tid).eq('paused',true)
      ])).map(result=>check(result));
      const labels=new Map([...teams,...events].map(t=>[t.id,t.name]));
      return {devices:devices.map(d=>({...d,paused:paused.some(p=>p.device_id===d.id)})),sessions,matches:matches.filter(m=>m.team1_id&&m.team2_id&&m.team1_id!==m.team2_id).map(m=>({
        id:m.id,code:m.match_code,event_id:m.event_id,event:labels.get(m.event_id),court:m.court_number,status:m.status,
        a:labels.get(m.team1_id),b:labels.get(m.team2_id),score:[m.team1_score,m.team2_score]
      }))};
    },
    async recording(id){return check(await db.from('match_video_recordings').select('*').eq('session_id',id).maybeSingle());},
    // Never return provider URLs, user ids or upload tickets in the operator list.
    async replayAlerts(tid,eid){
      const rows=check(await db.from('match_video_recordings')
        .select('session_id,match_id,status,failure_code,bytes,created_at,attempt_started_at,repaired_by')
        .eq('tournament_id',tid).eq('event_id',eid).in('status',['failed','reserved','uploading'])
        .order('created_at',{ascending:false}));
      if(!rows.length)return [];
      const tracks=check(await db.from('match_video_score_tracks')
        .select('session_id,match_code,court_number,team_a,team_b').in('session_id',rows.map(r=>r.session_id)));
      const labels=new Map(tracks.map(t=>[t.session_id,t]));
      return rows.map(({repaired_by,...row})=>({...row,...labels.get(row.session_id),manual:!!repaired_by}));
    },
    async scoreTrack(id){
      return check(await db.from('match_video_score_tracks').select('match_code,court_number,team_a,team_b,frames')
        .eq('session_id',id).maybeSingle(),'track');
    },
    async reserve(row){check(await db.from('match_video_recordings').insert(row),'reserve');},
    async releaseReservation(id,stamp){check(await db.from('match_video_recordings').delete().eq('session_id',id).eq('status','reserved').eq('attempt_started_at',stamp));},
    async saveRecording(id,patch){check(await db.from('match_video_recordings').update(patch).eq('session_id',id).select('session_id').single());},
    async changeRecording(row,patch){
      let query=db.from('match_video_recordings').update(patch).eq('session_id',row.session_id)
        .eq('status',row.status).is('archived_at',null);
      query=row.uid?query.eq('uid',row.uid):query.is('uid',null);
      query=row.attempt_started_at?query.eq('attempt_started_at',row.attempt_started_at):query.is('attempt_started_at',null);
      return check(await query.select('*').maybeSingle(),'recording');
    },
    async claimCheck(row,next){
      return check(await db.from('match_video_recordings').update({next_check_at:next})
        .eq('session_id',row.session_id).eq('status','uploading').eq('uid',row.uid).eq('next_check_at',row.next_check_at).select('session_id').maybeSingle());
    },
    async recordings(tid,eid){
      const [rows,matches]=await Promise.all([
        db.from('match_video_recordings').select('session_id,uid,status,player_origin,match_id,created_at,next_check_at,attempt_started_at,archived_at')
          .eq('event_id',eid).eq('tournament_id',tid).in('status',['ready','uploading']).order('created_at',{ascending:false}),
        db.from('matches').select('id').eq('event_id',eid).eq('tournament_id',tid)
      ]);
      const valid=new Set(check(matches).map(m=>m.id));
      return check(rows).filter(row=>valid.has(row.match_id));
    },
    async liveRows(eventId,matchId){
      const now=new Date().toISOString();
      let query=db.from('match_video_sessions').select('id,match_id,tournament_id,event_id,input_uid,status,lease_expires_at,hard_expires_at')
        .eq('status','live').gt('lease_expires_at',now).gt('hard_expires_at',now);
      if(eventId)query=query.eq('event_id',eventId);
      if(matchId)query=query.eq('match_id',matchId);
      return check(await query);
    },
    async playbackSnapshot(ids){
      return check(await db.from('match_video_listing').select('*').in('id',ids).order('court_number'));
    },
    async due(now){return check(await db.from('match_video_sessions').select('*').neq('status','ended').lte('cleanup_after',now).order('cleanup_after').limit(12),'cleanup');},
    async prune(now){check(await db.from('match_video_rate_limits').delete().lt('window_start',new Date(now-86400000).toISOString()),'cleanup');}
  };
}
