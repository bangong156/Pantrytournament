import {createHmac,timingSafeEqual} from 'node:crypto';

export function ticket(session,expires,secret=process.env.VIDEO_ENCRYPTION_KEY){
  if(!secret)throw Error('Archive unavailable');
  return createHmac('sha256',Buffer.from(secret,'base64')).update('pantry-archive-v1:'+session+':'+expires).digest('hex');
}

export function validTicket({session,expires,mac},secret){
  if(typeof session!=='string'||! /^[a-f0-9-]{36}$/.test(session)||!Number.isSafeInteger(expires)
    ||expires<Date.now()||expires>Date.now()+300000||typeof mac!=='string'||! /^[a-f0-9]{64}$/.test(mac))return false;
  return timingSafeEqual(Buffer.from(mac),Buffer.from(ticket(session,expires,secret)));
}
