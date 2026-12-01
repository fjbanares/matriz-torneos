// Prompt para que la IA explique un resultado ya calculado. La IA no recalcula nada.
function buildExplainPrompt(plan) {
  return [
    'You receive the exact result of a calculation for a Warhammer 40,000 team pairing (teams of 3 to 8 players, with the official modules Initial Skirmish, Main Engagement and Champion System).',
    'Do not recalculate and do not change any number.',
    'Explain in Spanish, in at most 6 short lines:',
    '1. Why the recommended defender is the best choice for our team.',
    '2. What the predicted opponent defender means for the expected total.',
    '3. If starRuleApplied is true, say that a starred player was prioritised as defender.',
    '4. The result is for the first module only; later modules depend on the outcome of this one.',
    '',
    'RESULT:',
    JSON.stringify(plan, null, 2),
  ].join('\n');
}

module.exports = { buildExplainPrompt };
