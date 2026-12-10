import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import MIGRATION_INIT from '../migrations/0001_init.sql?raw';
import MIGRATION_TOKENS from '../migrations/0007_token_board.sql?raw';
import worker from '../src/index.mjs';
import { validateClaim, CALLBACK_URL } from '../src/tokens.mjs';

// Même harnais que sponsors-routes.test.mjs : commentaires coupés, une instruction à la fois.
async function applyMigration(sql) {
  const clean = sql.split('\n').map((l) => (l.indexOf('--') === -1 ? l : l.slice(0, l.indexOf('--')))).join('\n');
  for (const stmt of clean.split(';').map((s) => s.trim()).filter(Boolean)) {
    await env.DB.exec(stmt.replace(/\s+/g, ' '));
  }
}

beforeEach(async () => {
  for (const table of ['votes', 'rate', 'token_claims', 'token_oauth', 'token_board']) {
    await env.DB.exec(`DROP TABLE IF EXISTS ${table}`);
  }
  await applyMigration(MIGRATION_INIT);
  await applyMigration(MIGRATION_TOKENS);
});

afterEach(() => vi.restoreAllMocks());

const X = { X_CLIENT_ID: 'client-test', X_CLIENT_SECRET: 'secret-test' };
const API = 'https://votes.saasmadefree.com';
const SCORE = { tokens: 206_500_000_000, costUsd: 120_860, months: 6, agent: 'claude-code', lang: 'fr' };

async function call(request, overrides = X) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, { ...env, ...overrides }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const post = (body) => new Request(`${API}/api/v1/tokens/claim`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

/** Simule X : échange du code, puis /users/me. */
function mockX(user = { id: '42', username: 'mattioo81', name: 'Mathieu' }) {
  const seen = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    seen.push({ url, init });
    if (url.startsWith('https://api.x.com/2/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'at-123', token_type: 'bearer' }), { status: 200 });
    }
    if (url.startsWith('https://api.x.com/2/users/me')) {
      return new Response(JSON.stringify({ data: user }), { status: 200 });
    }
    return new Response('?', { status: 404 });
  });
  return seen;
}

/** Envoie un score, suit la connexion, revient de X. Rend la réponse du retour. */
async function publish(score = SCORE, user) {
  const { loginUrl } = await (await call(post(score))).json();
  const login = await call(new Request(loginUrl));
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  const seen = mockX(user);
  const back = await call(new Request(`${CALLBACK_URL}?state=${state}&code=code-1`));
  return { back, seen, login };
}

describe('validateClaim', () => {
  it('accepte un score normal', () => {
    expect(validateClaim(SCORE).score).toEqual(SCORE);
  });
  it.each([
    [{ ...SCORE, tokens: 0 }, 'invalid_tokens'],
    [{ ...SCORE, tokens: 1.5 }, 'invalid_tokens'],
    [{ ...SCORE, tokens: '1000' }, 'invalid_tokens'],
    [{ ...SCORE, tokens: 2e13 }, 'invalid_tokens'],
    [{ ...SCORE, costUsd: -1 }, 'invalid_cost'],
    [{ ...SCORE, months: 13 }, 'invalid_months'],
    [{ ...SCORE, agent: 'cursor' }, 'invalid_agent'],
    [{ ...SCORE, lang: 'de' }, 'invalid_lang'],
  ])('refuse %j', (body, error) => {
    expect(validateClaim(body).error).toBe(error);
  });
});

describe('parcours complet', () => {
  it('publie le score après la connexion X et redirige vers le classement', async () => {
    const { back, seen, login } = await publish();
    const authorize = new URL(login.headers.get('location'));
    expect(authorize.origin + authorize.pathname).toBe('https://x.com/i/oauth2/authorize');
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('redirect_uri')).toBe(CALLBACK_URL);

    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('https://saasmadefree.com/fr/tokens/?you=mattioo81');
    // le vérificateur PKCE part bien avec l'échange du code
    expect(String(seen[0].init.body)).toContain('code_verifier=');

    const board = await (await call(new Request(`${API}/api/v1/tokens/board`))).json();
    expect(board.players).toBe(1);
    expect(board.entries[0]).toMatchObject({ username: 'mattioo81', tokens: SCORE.tokens, costUsd: SCORE.costUsd });
    // la réclamation et l'état OAuth ne servent qu'une fois
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM token_claims').first()).n).toBe(0);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM token_oauth').first()).n).toBe(0);
  });

  it('un compte X = une ligne : le nouvel envoi remplace l’ancien', async () => {
    await publish();
    vi.restoreAllMocks();
    await publish({ ...SCORE, tokens: 5 });
    const board = await (await call(new Request(`${API}/api/v1/tokens/board`))).json();
    expect(board.players).toBe(1);
    expect(board.entries[0].tokens).toBe(5);
  });

  it('un état OAuth rejoué ne publie rien', async () => {
    const { loginUrl } = await (await call(post(SCORE))).json();
    const login = await call(new Request(loginUrl));
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    mockX();
    await call(new Request(`${CALLBACK_URL}?state=${state}&code=c`));
    const again = await call(new Request(`${CALLBACK_URL}?state=${state}&code=c`));
    expect(again.headers.get('location')).toContain('error=expired');
  });

  it('retire sa ligne avec ?remove=1', async () => {
    await publish();
    vi.restoreAllMocks();
    const login = await call(new Request(`${API}/api/v1/tokens/login?remove=1&lang=fr`));
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    mockX();
    const back = await call(new Request(`${CALLBACK_URL}?state=${state}&code=c`));
    expect(back.headers.get('location')).toBe('https://saasmadefree.com/fr/tokens/?removed=1');
    const board = await (await call(new Request(`${API}/api/v1/tokens/board`))).json();
    expect(board.players).toBe(0);
  });

  it('refus sur X : rien n’est publié', async () => {
    const { loginUrl } = await (await call(post(SCORE))).json();
    const login = await call(new Request(loginUrl));
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    const back = await call(new Request(`${CALLBACK_URL}?state=${state}&error=access_denied`));
    expect(back.headers.get('location')).toContain('error=cancelled');
  });

  it('sans secrets X, la connexion échoue en 500 au lieu de partir à moitié', async () => {
    const { loginUrl } = await (await call(post(SCORE), {})).json();
    const res = await call(new Request(loginUrl), {});
    expect(res.status).toBe(500);
  });

  it('une réclamation inconnue renvoie vers le classement avec error=expired', async () => {
    const res = await call(new Request(`${API}/api/v1/tokens/login?claim=nope`));
    expect(res.headers.get('location')).toBe('https://saasmadefree.com/en/tokens/?error=expired');
  });

  it('le classement est trié par jetons', async () => {
    await publish({ ...SCORE, tokens: 10 }, { id: '1', username: 'petit', name: 'P' });
    vi.restoreAllMocks();
    await publish({ ...SCORE, tokens: 900 }, { id: '2', username: 'gros', name: 'G' });
    const board = await (await call(new Request(`${API}/api/v1/tokens/board`))).json();
    expect(board.entries.map((e) => e.username)).toEqual(['gros', 'petit']);
    expect(board.totalTokens).toBe(910);
  });
});
