// Only a confirmed pair can select a Pantry rating column.
export function pairRatingType(first, second) {
  const known = gender => gender === 'male' || gender === 'female';
  if (!known(first) || !known(second)) return null;
  return first === second ? 'doubles' : 'mixed';
}
