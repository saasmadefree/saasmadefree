// La page /tokens : classement des personnes qui ont fait brûler le plus de
// jetons à leur agent de code, d'après le bilan « My year with Claude »
// (github.com/saasmadefree/my-year-with-claude). Coquille rendue au build,
// lignes remplies par scripts/assets/tokens.js depuis GET /api/v1/tokens/board.
// Aucune photo de profil : la page ne charge rien depuis un autre domaine.
import { renderLayout, escapeHtml } from './site-html.mjs';
import { TOKENS_API_URL, TOKENS_REMOVE_URL } from './site-data.mjs';
import { assetUrl } from './site-assets.mjs';

export const SKILL_REPO_URL = 'https://github.com/saasmadefree/my-year-with-claude';

export function renderTokensPage({ collectionLinks = [], lang, path, ui, alternates, xDefaultPath, homePath }) {
  const t = ui.site.tokens;
  const i18n = escapeHtml(JSON.stringify({
    empty: t.empty, you: t.you, months: t.months, agents: t.agents, players: t.players,
    total: t.total, error: t.error, expired: t.expired, cancelled: t.cancelled, xError: t.xError, removed: t.removed,
  }));
  const repo = `${SKILL_REPO_URL}?utm_source=saasmadefree&utm_medium=referral&utm_campaign=tokens-board&utm_content=${lang}`;
  const main = `
<div class="stats-page tokens-page" data-tokens-api="${TOKENS_API_URL}" data-tokens-i18n="${i18n}">
  <header class="stats-head">
    <h1>${escapeHtml(t.title)}</h1>
    <p class="stats-tagline">${escapeHtml(t.tagline)}</p>
  </header>
  <p id="tokens-flash" class="stats-error" role="status" hidden></p>
  <div class="stat-grid">
    <div class="stat-tile"><span class="stat-label">${escapeHtml(t.players)}</span><span class="stat-value" id="tokens-players">—</span><span class="stat-caption">${escapeHtml(t.playersCaption)}</span></div>
    <div class="stat-tile"><span class="stat-label">${escapeHtml(t.total)}</span><span class="stat-value" id="tokens-total">—</span><span class="stat-caption">${escapeHtml(t.totalCaption)}</span></div>
  </div>
  <section class="stats-sheet">
    <table class="tokens-table">
      <thead><tr><th scope="col">#</th><th scope="col">${escapeHtml(t.colWho)}</th><th scope="col">${escapeHtml(t.colTokens)}</th><th scope="col">${escapeHtml(t.colCost)}</th><th scope="col">${escapeHtml(t.colAgent)}</th></tr></thead>
      <tbody id="tokens-rows"><tr><td colspan="5">${escapeHtml(t.loading)}</td></tr></tbody>
    </table>
  </section>
  <section class="stats-sheet">
    <h2 class="stats-h">${escapeHtml(t.joinTitle)}</h2>
    <p>${escapeHtml(t.joinBody)}</p>
    <p><a href="${escapeHtml(repo)}">${escapeHtml(t.joinLink)}</a></p>
  </section>
  <section class="stats-notes" aria-label="${escapeHtml(t.notesTitle)}">
    <h2 class="stats-h">${escapeHtml(t.notesTitle)}</h2>
    <p>${escapeHtml(t.noteCount)}</p>
    <p>${escapeHtml(t.noteX)}</p>
    <p><a href="${TOKENS_REMOVE_URL}&amp;lang=${lang}">${escapeHtml(t.removeLink)}</a></p>
  </section>
</div>
<script src="${assetUrl('tokens.js')}" defer></script>`;
  return renderLayout({
    lang, path, title: `${t.title} — ${ui.site.brand}`, description: t.metaDescription,
    alternates, xDefaultPath, main, ui, homeHref: homePath, collectionLinks,
  });
}
