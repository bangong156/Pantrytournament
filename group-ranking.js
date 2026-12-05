// Compare head-to-head only within a pair isolated by wins or by point difference.
export function rankGroupRows(rows,matches){
 const wins=new Map(),differences=new Map();
 for(const row of rows){
  wins.set(row.w,(wins.get(row.w)||0)+1);
  const key=`${row.w}/${row.diff}`;
  differences.set(key,(differences.get(key)||0)+1);
 }
 const fallback=(a,b)=>b.diff-a.diff||b.pf-a.pf;
 return rows.sort((a,b)=>{
  if(a.w!==b.w)return b.w-a.w;
  const winCount=wins.get(a.w);
  const isolatedPair=winCount===3&&a.diff===b.diff&&differences.get(`${a.w}/${a.diff}`)===2;
  if(winCount===2||isolatedPair){
   const games=matches.filter(m=>m.status==='completed'&&((m.team1_id===a.id&&m.team2_id===b.id)||(m.team1_id===b.id&&m.team2_id===a.id)));
   const balance=games.reduce((s,m)=>s+(m.winner_id===b.id?1:m.winner_id===a.id?-1:0),0);
   if(balance)return balance;
  }
  return fallback(a,b);
 });
}
