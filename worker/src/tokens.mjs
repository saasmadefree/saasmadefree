// Classement des jetons (spec : migrations/0007_token_board.sql).
//
// Parcours :
//   1. le skill « My year with Claude » envoie son score :
//      POST /api/v1/tokens/claim → { loginUrl }
//   2. la personne ouvre loginUrl, se connecte avec X (OAuth 2.0 + PKCE) ;
//   3. au retour (/api/v1/tokens/callback), la ligne de son compte X est
//      créée ou remplacée, puis elle arrive sur la page du classement.
//   GET /api/v1/tokens/board  → les 100 premiers, lecture publique.
//   GET /api/v1/tokens/login?remove=1 → même connexion, puis la ligne est retirée.
//
// Ce qui est gardé du compte X : identifiant, pseudo, nom affiché. Ni photo
// (le site ne charge rien d'un autre domaine), ni jeton d'accès (jeté dès le
// compte lu), ni e-mail, ni abonnés.

export const CLAIM_MINUTES = 30;
export const OAUTH_MINUTES = 10;
export const BOARD_SIZE = 100;
export const AGENTS = new Set(['claude-code', 'codex', 'gemini-cli', 'opencode', 'mixed']);
const LANGS = new Set(['en', 'fr']);
// 10 000 milliards : au-dessus, c'est une faute de frappe ou une blague.
const MAX_TOKENS = 1e13;
const MAX_COST = 1e8;

const API_ORIGIN = 'https://votes.saasmadefree.com';
const SITE_ORIGIN = 'https://saasmadefree.com';
export const CALLBACK_URL = `${API_ORIGIN}/api/v1/tokens/callback`;
const X_AUTHORIZE = 'https://x.com/i/oauth2/authorize';
const X_TOKEN = 'https://api.x.com/2/oauth2/token';
const X_ME = 'https://api.x.com/2/users/me';

function randomId(bytes = 24) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function challengeOf(verifier) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const isCount = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

/** Valide le corps d'une réclamation. Rend { score } ou { error }. */
export function validateClaim(body) {
  if (!body || typeof body !== 'object') return { error: 'invalid_body' };
  const { tokens, costUsd, months, agent, lang = 'en' } = body;
  if (!isCount(tokens, MAX_TOKENS) || tokens === 0) return { error: 'invalid_tokens' };
  if (!isCount(costUsd, MAX_COST)) return { error: 'invalid_cost' };
  if (!Number.isInteger(months) || months < 1 || months > 12) return { error: 'invalid_months' };
  if (!AGENTS.has(agent)) return { error: 'invalid_agent' };
  if (!LANGS.has(lang)) return { error: 'invalid_lang' };
  return { score: { tokens, costUsd, months, agent, lang } };
}

function redirect(url) {
  return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
}

function boardUrl(lang, params = '') {
  return `${SITE_ORIGIN}/${LANGS.has(lang) ? lang : 'en'}/tokens/${params}`;
}

async function purge(env, now) {
  const t = Math.floor(now.getTime() / 1000);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM token_claims WHERE expires_at < ?').bind(t),
    env.DB.prepare('DELETE FROM token_oauth WHERE expires_at < ?').bind(t),
  ]);
}

export async function handleClaim(request, env, json) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, env);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400, env); }
  const { score, error } = validateClaim(body);
  if (error) return json({ error }, 400, env);
  const now = new Date();
  await purge(env, now);
  const id = randomId();
  await env.DB.prepare('INSERT INTO token_claims (id, data, expires_at) VALUES (?, ?, ?)')
    .bind(id, JSON.stringify(score), Math.floor(now.getTime() / 1000) + CLAIM_MINUTES * 60).run();
  return json({ loginUrl: `${API_ORIGIN}/api/v1/tokens/login?claim=${id}`, expiresInMinutes: CLAIM_MINUTES }, 200, env);
}

export async function handleLogin(request, env, json) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, env);
  if (!env.X_CLIENT_ID || !env.X_CLIENT_SECRET) return json({ error: 'misconfigured' }, 500, env);
  const url = new URL(request.url);
  const now = new Date();
  await purge(env, now);
  let action = 'publish', claimId = null, lang = LANGS.has(url.searchParams.get('lang')) ? url.searchParams.get('lang') : 'en';
  if (url.searchParams.get('remove') === '1') {
    action = 'remove';
  } else {
    claimId = url.searchParams.get('claim') || '';
    const row = await env.DB.prepare('SELECT data FROM token_claims WHERE id = ?').bind(claimId).first();
    if (!row) return redirect(boardUrl(lang, '?error=expired'));
    lang = JSON.parse(row.data).lang;
  }
  const state = randomId();
  const verifier = randomId(48);
  await env.DB.prepare(
    'INSERT INTO token_oauth (state, verifier, claim_id, action, lang, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(state, verifier, claimId, action, lang, Math.floor(now.getTime() / 1000) + OAUTH_MINUTES * 60).run();
  const q = new URLSearchParams({
    response_type: 'code', client_id: env.X_CLIENT_ID, redirect_uri: CALLBACK_URL,
    scope: 'users.read tweet.read', state,
    code_challenge: await challengeOf(verifier), code_challenge_method: 'S256',
  });
  return redirect(`${X_AUTHORIZE}?${q}`);
}

/** Échange le code contre un jeton, lit le compte, puis oublie le jeton. */
async function xAccount(env, code, verifier) {
  const auth = btoa(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`);
  const tokenRes = await fetch(X_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${auth}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK_URL, code_verifier: verifier }),
  });
  if (!tokenRes.ok) return null;
  const { access_token: accessToken } = await tokenRes.json();
  if (!accessToken) return null;
  const meRes = await fetch(X_ME, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!meRes.ok) return null;
  const me = (await meRes.json())?.data;
  if (!me?.id || !me?.username) return null;
  return {
    id: String(me.id), username: String(me.username).slice(0, 15), name: String(me.name || me.username).slice(0, 50),
  };
}

export async function handleCallback(request, env, json) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, env);
  if (!env.X_CLIENT_ID || !env.X_CLIENT_SECRET) return json({ error: 'misconfigured' }, 500, env);
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  const now = new Date();
  // Lecture et suppression en une fois : un même état ne sert jamais deux fois.
  const flow = await env.DB.prepare('DELETE FROM token_oauth WHERE state = ? AND expires_at >= ? RETURNING *')
    .bind(state, Math.floor(now.getTime() / 1000)).first();
  if (!flow) return redirect(boardUrl('en', '?error=expired'));
  const code = url.searchParams.get('code');
  if (!code) return redirect(boardUrl(flow.lang, '?error=cancelled'));
  const account = await xAccount(env, code, flow.verifier);
  if (!account) return redirect(boardUrl(flow.lang, '?error=x'));

  if (flow.action === 'remove') {
    await env.DB.prepare('DELETE FROM token_board WHERE x_id = ?').bind(account.id).run();
    return redirect(boardUrl(flow.lang, '?removed=1'));
  }
  const claim = await env.DB.prepare('DELETE FROM token_claims WHERE id = ? RETURNING data').bind(flow.claim_id).first();
  if (!claim) return redirect(boardUrl(flow.lang, '?error=expired'));
  const s = JSON.parse(claim.data);
  await env.DB.prepare(
    `INSERT INTO token_board (x_id, username, name, tokens, cost_usd, months, agent, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(x_id) DO UPDATE SET username = excluded.username, name = excluded.name,
       tokens = excluded.tokens, cost_usd = excluded.cost_usd, months = excluded.months, agent = excluded.agent,
       updated_at = excluded.updated_at`
  ).bind(account.id, account.username, account.name, s.tokens, s.costUsd, s.months, s.agent,
    now.toISOString()).run();
  return redirect(boardUrl(flow.lang, `?you=${encodeURIComponent(account.username)}`));
}

export async function readBoard(env) {
  const { results } = await env.DB.prepare(
    `SELECT username, name, tokens, cost_usd AS costUsd, months, agent, updated_at AS updatedAt
     FROM token_board ORDER BY tokens DESC, updated_at ASC LIMIT ?`
  ).bind(BOARD_SIZE).all();
  const total = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(tokens), 0) AS t FROM token_board').first();
  return { entries: results, players: total?.n ?? 0, totalTokens: total?.t ?? 0 };
}
