-- 012 · Última predicción de la IA por torneo y matriz. Una nueva consulta sobrescribe la anterior.
CREATE TABLE IF NOT EXISTS tournament_predictions (
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  position      SMALLINT NOT NULL CHECK (position >= 0),
  model         TEXT NOT NULL,
  result        JSONB NOT NULL,
  requested_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, position)
);
