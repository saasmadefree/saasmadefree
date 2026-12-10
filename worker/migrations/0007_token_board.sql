-- Classement des jetons (10.12.2026) : qui a fait brûler le plus de jetons à
-- son agent de code sur l'année, d'après le bilan « My year with Claude ».
--
-- Un score n'est publié qu'après une connexion X : une ligne par compte X,
-- remplacée à chaque nouvel envoi. Le score reste déclaré (le script qui le
-- compte est public, github.com/saasmadefree/my-year-with-claude) ; la
-- connexion empêche seulement d'inonder le classement sous des pseudos.
-- Pas de photo de profil : le site ne charge rien depuis un autre domaine.

-- Score envoyé par le skill, en attente de la connexion X. Expire en 30 min.
CREATE TABLE IF NOT EXISTS token_claims (
  id         TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Aller-retour OAuth en cours : état, vérificateur PKCE et ce qu'il faut
-- faire au retour (publier une réclamation ou retirer sa ligne).
CREATE TABLE IF NOT EXISTS token_oauth (
  state      TEXT PRIMARY KEY,
  verifier   TEXT NOT NULL,
  claim_id   TEXT,
  action     TEXT NOT NULL,
  lang       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS token_board (
  x_id       TEXT PRIMARY KEY,
  username   TEXT NOT NULL,
  name       TEXT NOT NULL,
  tokens     INTEGER NOT NULL,
  cost_usd   INTEGER NOT NULL,
  months     INTEGER NOT NULL,
  agent      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_board_tokens ON token_board(tokens DESC);
