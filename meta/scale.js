// Diferencia media de puntos -> valor de la escala 1-7 de la matriz
function scoreFromAvgDiff(d) {
  if (d === null || d === undefined || Number.isNaN(Number(d))) return null;
  d = Number(d);
  if (d <= -41) return 1;
  if (d <= -26) return 2;
  if (d <= -11) return 3;
  if (d <= 10) return 4;
  if (d <= 25) return 5;
  if (d <= 40) return 6;
  return 7;
}
// Tasa de victoria (fracción 0-1) -> valor de la escala 1-7 (Age of Sigmar)
// Tramos: 1 < 35 % · 2 35–42 % · 3 42–47 % · 4 47–53 % · 5 53–58 % · 6 58–65 % · 7 ≥ 65 %
const WIN_RATE_MIN_GAMES = 5; // por debajo de este número de partidas no se sugiere valor

function scoreFromWinRate(wr) {
  if (wr === null || wr === undefined || Number.isNaN(Number(wr))) return null;
  const p = Math.round(Number(wr) * 1000) / 10; // décimas de %, evita errores de coma flotante en los límites
  if (p < 35) return 1;
  if (p < 42) return 2;
  if (p < 47) return 3;
  if (p < 53) return 4;
  if (p < 58) return 5;
  if (p < 65) return 6;
  return 7;
}

module.exports = { scoreFromAvgDiff, scoreFromWinRate, WIN_RATE_MIN_GAMES };
