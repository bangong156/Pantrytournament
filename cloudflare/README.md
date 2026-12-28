# Pantry replay archive

The production Worker pantry-match-archive is deployed separately through Cloudflare Workers Quick Edit. Keep its code in sync with worker.js and bind ARCHIVE only to the private Standard bucket pantry-match-videos. Keep public bucket access disabled and do not add lifecycle expiration for objects under matches/.

Netlify runs video-archive every two minutes. The job requests Stream's default MP4 export and sends short-lived signed session identifiers to the Worker. The Worker retrieves the verified Stream URL and score timeline from archive-source. No API credentials are stored on the Worker. If the Stream account or site domain changes, update the origin checks and the Worker endpoint together.

Successful copies contain matches/{tournament}/{event}/{match}/{session}.mp4 and .json. The JSON contains the IDs, file size, ETag and scoreboard track when available. Verify archive_bytes and archived_at in match_video_recordings. Failed transfers have archive_status and retry automatically. Investigate repeated errors before relying on the archive. Never remove the Stream copy automatically. The public replay player still uses Stream, including HLS playback. R2 is a private backup. MP4 delivery and storage may incur charges.
