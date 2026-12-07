// Prompt para que la IA explique un resultado ya calculado. La IA no recalcula nada.
function buildExplainPrompt(plan) {
  if (plan.game === 'sigmar') {
    return [
      'You receive the exact result of a calculation for an Age of Sigmar round between two teams.',
      'Round structure: each team secretly picks a shield; each team offers 2 armies to face the rival shield; each team picks one of the 2 offered; the unchosen one returns to hand; this repeats while a team has 3 or more armies; the armies left over at the end face each other.',
      'Win-rate estimate: the values come from win rates of each matchup (an estimate, not a points difference).',
      'Do not recalculate and do not change any number.',
      'Explain in Spanish, in at most 6 short lines:',
      '1. Why the recommended shield is the best choice for our team.',
      '2. What the predicted rival shield means for the expected total.',
      '3. If starRuleApplied is true, say that a starred army had to appear as shield or as one of the offered armies.',
      '4. The result covers the first cycle; later cycles depend on what is chosen.',
      '',
      'RESULT:',
      JSON.stringify(plan, null, 2),
    ].join('\n');
  }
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
