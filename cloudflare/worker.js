export default {
  async fetch(request, env) {
    const reject = status => new Response(null, {status});
    if(request.method !== 'POST' || new URL(request.url).pathname !== '/' || !(Number(request.headers.get('content-length')) <= 512)) return reject(403);
    try {
      const input = await request.json();
      if(!/^[a-f0-9-]{36}$/.test(input.session) || !/^[a-f0-9]{64}$/.test(input.mac) || !Number.isSafeInteger(input.expires) || input.expires < Date.now()) return reject(403);
      const source = await fetch('https://giaipantry.com/.netlify/functions/archive-source', {method:'POST', redirect:'error', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input)});
      if(!source.ok) return reject(403);
      const {url,metadata:m} = await source.json();
      const u = new URL(url);
      if(u.protocol !== 'https:' || u.hostname !== 'customer-ee72z2ydivyiwziv.cloudflarestream.com' || u.pathname !== '/'+u.pathname.split('/')[1]+'/downloads/default.mp4' || m.session_id !== input.session) return reject(400);
      const key = ['matches',m.tournament_id,m.event_id,m.match_id,m.session_id].join('/');
      const bucket = env.ARCHIVE;
      let video = await bucket.head(key+'.mp4');
      if(!video){
        let media = await fetch(url,{redirect:'manual',headers:{'Accept-Encoding':'identity'}});
        if(media.status === 302 || media.status === 301 || media.status === 307){
          const next = new URL(media.headers.get('location'),url);
          if(next.origin !== u.origin || !next.pathname.startsWith('/'+u.pathname.split('/')[1]+'/')) return reject(400);
          media = await fetch(next.href,{redirect:'error',headers:{'Accept-Encoding':'identity'}});
        }
        if(media.status !== 200 || !media.body || !media.headers.get('content-type')?.includes('video/mp4')) return reject(424);
        const size = Number(media.headers.get('content-length'));
        if(!Number.isSafeInteger(size) || size < 1 || size > 5*1024**3) return reject(422);
        await bucket.put(key+'.mp4',media.body,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'video/mp4'}});
        video = await bucket.head(key+'.mp4');
        if(video?.size !== size) return reject(409);
      }
      const json = JSON.stringify({...m,bytes:video.size,etag:video.etag});
      await bucket.put(key+'.json',json,{httpMetadata:{contentType:'application/json'}});
      const info = await bucket.get(key+'.json');
      if(!video.size || !info || await info.text() !== json) return reject(502);
      return Response.json({session:m.session_id,bytes:video.size});
    } catch { return reject(500); }
  }
};
