// Only a confirmed pair can select a Pantry rating column.
export function pairRatingType(first, second) {
  const known = gender => gender === 'male' || gender === 'female';
  if (!known(first) || !known(second)) return null;
  return first === second ? 'doubles' : 'mixed';
}

// A different score source does not change the event allowance.
export function pairColumns(first,second) {
  const type=pairRatingType(first?.directory_gender,second?.directory_gender);
  const columns=[type,type];
  if(type==='doubles' && [first,second].every(p=>p.doubles!=null && p.doubles!=='' && Number.isFinite(+p.doubles))){
    const gap=Math.round(first.doubles*1000)-Math.round(second.doubles*1000);
    if(Math.abs(gap)>=500)columns[gap>0?0:1]='mixed';
  }
  return {type,columns,adjusted:columns[0]!==columns[1]};
}
