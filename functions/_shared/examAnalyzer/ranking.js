export function competitionRanks(scoresDescending) {
  let rank = 0;
  let previous;
  return scoresDescending.map((score, index) => {
    if (index === 0 || Number(score) !== Number(previous)) rank = index + 1;
    previous = score;
    return rank;
  });
}

export function percentileCume(scoresAscending, candidateScore) {
  if (!scoresAscending.length) return null;
  const atOrBelow = scoresAscending.filter((score) => Number(score) <= Number(candidateScore)).length;
  return Number(((atOrBelow / scoresAscending.length) * 100).toFixed(2));
}
