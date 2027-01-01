import {VideoError,cloudflareURL} from './video-security.js';
export function cloudflareStream({accountId,apiToken,fetcher=fetch}){
  if(!/^[a-f0-9]{32}$/i.test(accountId||'')||!apiToken)throw new VideoError(503,'LIVE chưa được cấu hình.');
  const base=`https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/live_inputs`;
  async function api(path,method,body,key){
    const r=await fetcher(base+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:`Bearer ${apiToken}`,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(method==='DELETE'&&r.status===404)return;
    if(method==='GET'&&r.status===404)return;
    if(!r.ok)throw new VideoError(502,'Không thể kết nối Cloudflare. Vui lòng thử lại.');
    if(r.status===204)return;
    const result=await r.json();if(!result.success)throw new VideoError(502,'Cloudflare chưa hoàn tất yêu cầu.');return result.result;
  }
  return {
    async createUpload(row,bytes,seconds){
      const b64=value=>Buffer.from(String(value)).toString('base64');
      const meta='maxDurationSeconds '+b64(seconds)+',name '+b64('Pantry '+row.match_id+' '+row.id)+',expiry '+b64(new Date(Date.now()+6*3600000).toISOString());
      const response=await fetcher(base.replace('/live_inputs','?direct_user=true'),{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+apiToken,'Tus-Resumable':'1.0.0','Upload-Length':String(bytes),'Upload-Metadata':meta}
      });
      const uid=response.headers.get('stream-media-id'),url=response.headers.get('Location');
      if(!response.ok||!/^https:\/\/(?:upload\.videodelivery\.net|upload\.cloudflarestream\.com|customer-[a-z0-9-]+\.cloudflarestream\.com)\//i.test(url||'')||
        !/^[a-f0-9]{32}$/.test(uid||''))throw new VideoError(502,'Cloudflare chưa cấp nơi lưu. Kiểm tra quyền Stream và dung lượng.');
      return {uid,url};
    },
    async recordingStatus(uid){
      if(!/^[a-f0-9]{32}$/.test(uid||''))throw new VideoError(502,'Video không hợp lệ.');
      const response=await fetcher(base.replace('/live_inputs','/'+uid),{
        method:'GET',redirect:'error',signal:AbortSignal.timeout(6000),headers:{Authorization:'Bearer '+apiToken}
      });
      if(!response.ok)return null;
      const {result}=await response.json();
      if(result?.uid!==uid)return null;
      if(result.status?.state==='error'){
        const code=result.status.errorReasonCode;
        return {status:'failed',failure_code:typeof code==='string'&&/^ERR_[A-Z0-9_]{1,72}$/.test(code)?code:'STREAM_ERROR'};
      }
      if(!result.readyToStream||!result.playback?.hls)return null;
      return {status:'ready',player_origin:new URL(cloudflareURL(result.playback.hls)).origin};
    },
    async active(uid){
      if(!/^[a-f0-9]{32}$/i.test(uid||''))return false;
      const input=await api('/'+uid,'GET');
      return ['connected','reconnected'].includes(input?.status);
    },
    async create(row){
      const input=await api('','POST',{meta:{name:`Pantry match ${row.match_id}`,pantry_session:row.id},recording:{mode:'off'}},row.id);
      if(!/^[a-f0-9]{32}$/i.test(input?.uid||''))throw new VideoError(502,'Cloudflare chưa tạo được LIVE.');
      return {uid:input.uid,publish:cloudflareURL(input.webRTC?.url,{suffix:'/webRTC/publish'}),playback:cloudflareURL(input.webRTCPlayback?.url,{suffix:'/webRTC/play'})};
    },
    async publish(url,sdp){
      const endpoint=cloudflareURL(url,{suffix:'/webRTC/publish'});
      const r=await fetcher(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/sdp'},body:sdp});
      if(r.status!==201)throw new VideoError(502,'Không thể bắt đầu phát. Hãy nhờ quản trị viên tạo QR mới.');
      const location=r.headers.get('Location');
      if(!location)throw new VideoError(502,'Cloudflare chưa cung cấp phiên LIVE.');
      const session=cloudflareURL(new URL(location,endpoint).href,{origin:new URL(endpoint).origin});
      const answer=await r.text();if(answer.length>100000||!answer.startsWith('v=0'))throw new VideoError(502,'Cloudflare trả về phiên LIVE không hợp lệ.');
      return {answer,session};
    },
    async endSession(url){if(!url)return;const r=await fetcher(cloudflareURL(url),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(8000)});if(!r.ok&&r.status!==404&&r.status!==410)throw new VideoError(502,'Chưa ngắt được kết nối LIVE.');},
    async remove(uid){if(!/^[a-f0-9]{32}$/i.test(uid||''))throw new VideoError(502,'LIVE cần được kiểm tra.');await api('/'+uid,'DELETE');}
  };
}
