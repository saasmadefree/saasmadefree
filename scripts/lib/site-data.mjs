import { LANGS } from './load-data.mjs';
import { MONTHLY_BASES } from './site-format.mjs';

export const SITE_ORIGIN = 'https://saasmadefree.com';
export const VOTE_ENDPOINT = 'https://votes.saasmadefree.com/api/v1/vote';
export const VOTES_FEED_URL = 'https://votes.saasmadefree.com/feed/v1/votes.json';
export const STATS_API_URL = 'https://votes.saasmadefree.com/api/v1/stats';
export const TOKENS_API_URL = 'https://votes.saasmadefree.com/api/v1/tokens/board';
export const TOKENS_REMOVE_URL = 'https://votes.saasmadefree.com/api/v1/tokens/login?remove=1';
export const SPONSOR_SLOTS_API_URL = 'https://votes.saasmadefree.com/api/v1/sponsors/slots';
// Ouverture d'une session de paiement. Contrairement aux trois URLs ci-dessus,
// celle-ci n'est JAMAIS appelée au build : le montant se recalcule côté Worker
// à l'instant de l'achat, et une session créée pendant une génération de site
// ne correspondrait à aucun acheteur. Elle n'est publiée dans la page que pour
// que scripts/assets/site.js sache où poster (voir renderSponsorPage).
export const SPONSOR_CHECKOUT_API_URL = 'https://votes.saasmadefree.com/api/v1/sponsors/checkout';

// Le build essaie une seule fois de récupérer les compteurs réels au moment
// de générer les pages, pour que le tri "par votes" et l'affichage initial
// (avant que le JS client ne rafraîchisse) reflètent des chiffres vrais.
// Si le réseau n'est pas disponible (bac à sable CI, offline), on ne doit
// jamais inventer un chiffre : on renvoie null et les pages retombent sur
// pagePriority sans afficher le moindre badge de vote — voir la règle
// d'honnêteté du projet.
export async function fetchVoteCounts(timeoutMs = 6000) {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(VOTES_FEED_URL, { signal: controller.signal });
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Même discipline que fetchVoteCounts ci-dessus, appliquée aux chiffres
// d'audience publiés par le Worker (voir worker/src/stats.mjs,
// buildStatsPayload) : une seule tentative au moment du build, jamais de
// zéro inventé si le service ne répond pas. Utilisé par la page /sponsor
// (site-page-sponsor.mjs) pour montrer de vrais chiffres d'audience — sur un
// site dont le principe est de ne jamais afficher un nombre invérifiable, un
// service injoignable doit produire l'absence de chiffre, pas un zéro qui se
// ferait passer pour une donnée.
export async function fetchStats(timeoutMs = 6000) {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(STATS_API_URL, { signal: controller.signal });
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Même discipline que fetchVoteCounts/fetchStats ci-dessus, appliquée à la
// disponibilité des emplacements sponsors (voir worker/src/sponsors.mjs,
// readSlots) : une seule tentative au moment du build, jamais un statut ou un
// prix inventé si le service ne répond pas. Utilisé par la page /sponsor
// (site-page-sponsor.mjs) pour que l'inventaire reflète un paiement encaissé
// même quand data/sponsors.json ne le sait pas encore (créa pas commitée) —
// un service injoignable doit produire `null` (repli sur data/sponsors.json),
// jamais un état partiel qui se ferait passer pour la réalité du Worker.
export async function fetchSponsorSlots(timeoutMs = 6000) {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(SPONSOR_SLOTS_API_URL, { signal: controller.signal });
    if (!res.ok) return null;
    const body = await res.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Langues pour lesquelles au moins une fiche déclare des pages (ordre canonique LANGS). */
export function siteLanguages(tools) {
  const present = new Set();
  for (const tool of tools.values()) {
    for (const lang of tool.markets) present.add(lang);
  }
  return LANGS.filter((lang) => present.has(lang));
}

export function toolsForLang(tools, lang) {
  return [...tools.values()].filter((tool) => tool.markets.includes(lang));
}

/** Tri : nombre de votes décroissant quand on le connaît, sinon pagePriority. */
export function sortTools(list, voteCounts) {
  return [...list].sort((a, b) => {
    if (voteCounts) {
      const diff = (voteCounts[b.slug] ?? 0) - (voteCounts[a.slug] ?? 0);
      if (diff !== 0) return diff;
    }
    return b.pagePriority - a.pagePriority;
  });
}

/** Catégories réellement présentes pour une langue donnée, triées par slug. */
export function categoriesForLang(tools, lang) {
  const present = new Set();
  for (const tool of toolsForLang(tools, lang)) present.add(tool.category);
  return [...present].sort();
}

/**
 * Les `limit` catégories les plus peuplées pour une langue donnée, triées
 * par nombre d'outils décroissant (slug en repli pour un ordre stable en cas
 * d'égalité). Recalculé à chaque build à partir des données réelles — jamais
 * une liste écrite en dur — pour que l'accueil reste correct pendant que le
 * catalogue grossit ou que des catégories sont fusionnées. La liste complète
 * reste disponible sur /{lang}/categories/, générée séparément à partir de
 * `categoriesForLang`.
 */
export function topCategoriesByCount(tools, lang, limit = 12) {
  const counts = new Map();
  for (const tool of toolsForLang(tools, lang)) {
    counts.set(tool.category, (counts.get(tool.category) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([slugA, countA], [slugB, countB]) => countB - countA || slugA.localeCompare(slugB))
    .slice(0, limit)
    .map(([slug]) => slug);
}

export function categoryLabel(categories, slug, lang) {
  const meta = categories[slug];
  const label = meta?.label?.[lang] ?? meta?.label?.en;
  if (label) return label;
  // Repli honnête : on n'invente pas de traduction, on humanise le slug tel qu'il existe.
  return slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/**
 * Libellé de catégorie pour un titre de page : `titleLabel[lang]`, groupe
 * nominal court (« Newsletter » plutôt que « Newsletters & publishing »),
 * sinon le libellé ordinaire de la même langue. Jamais le titleLabel d'une
 * autre langue : un titre français ne prend pas un mot anglais.
 */
export function categoryTitleLabel(categories, slug, lang) {
  return categories[slug]?.titleLabel?.[lang] ?? categoryLabel(categories, slug, lang);
}

export function categoryEmoji(categories, slug) {
  return categories[slug]?.emoji ?? null;
}

/** Langues pour lesquelles une catégorie donnée a au moins un outil publié. */
export function langsForCategory(tools, categorySlug) {
  const present = new Set();
  for (const tool of tools.values()) {
    if (tool.category === categorySlug) {
      for (const lang of tool.markets) present.add(lang);
    }
  }
  return LANGS.filter((lang) => present.has(lang));
}

/**
 * Les cinq chiffres du bandeau "figures" de l'accueil — voir la règle
 * d'honnêteté du projet : chacun doit être substantiable par ce dépôt, pas
 * une estimation. `totalMonthlyUsd` ne somme que les fiches en USD dont
 * `pricing.basis` est vraiment mensuel (voir MONTHLY_BASES) : le catalogue
 * contient une poignée de fiches en EUR et une en paiement unique, qu'on ne
 * peut pas additionner honnêtement dans un même total sans fausser le sens
 * du chiffre.
 */
export function catalogueFigures(tools, langs, promptCount) {
  const categories = new Set();
  let totalMonthlyUsd = 0;
  // Ce que le catalogue dit qu'on peut arrêter de payer : la même somme, mais
  // restreinte aux verdicts « oui » et « presque ». Elle est calculée dans la
  // MÊME boucle et sous la MÊME règle que le total (USD et base mensuelle
  // seulement) — deux règles différentes auraient produit deux chiffres que
  // le lecteur ne pourrait pas rapprocher, et le plus grand des deux aurait
  // fini par mentir. Les fiches « pas encore » en sont exclues par
  // construction : leur abonnement, on dit de le garder.
  let replaceableMonthlyUsd = 0;
  for (const tool of tools.values()) {
    categories.add(tool.category);
    if (tool.pricing.currency === 'USD' && MONTHLY_BASES.has(tool.pricing.basis)) {
      totalMonthlyUsd += tool.pricing.amount;
      if (tool.verdict === 'yes' || tool.verdict === 'kinda') {
        replaceableMonthlyUsd += tool.pricing.amount;
      }
    }
  }
  return {
    toolsPublished: tools.size,
    categories: categories.size,
    languages: langs.length,
    // Les langues dont les prompts sont comptés : le libellé les nomme.
    promptLanguages: [...langs],
    totalMonthlyUsd,
    replaceableMonthlyUsd,
    prompts: promptCount,
  };
}

/** La date de vérification la plus ANCIENNE du catalogue : c'est la garantie
 *  plancher qu'affiche le cachet de bordereau de l'accueil (« Prix tous
 *  vérifiés depuis le … ») — jamais la plus récente, qui promettrait trop.
 *  Accepte la Map du catalogue (côté build) comme le tableau de vues reçu par
 *  renderHomePage : Map et Array exposent tous deux .values(), et chaque
 *  élément porte pricing.checkedOn (buildToolViews recopie la fiche entière). */
export function oldestCheckedOn(tools) {
  let min = null;
  for (const tool of tools.values()) {
    const d = tool.pricing.checkedOn;
    if (min === null || d < min) min = d;
  }
  return min;
}

/**
 * La "dépense mensuelle détruite" affichée dans l'état récapitulatif de
 * l'accueil : le prix
 * mensuel de chaque outil multiplié par son nombre de votes, sommé — jamais
 * inventé. Renvoie `null` quand le service de vote n'a pas répondu au build
 * (voir fetchVoteCounts) : l'appelant doit alors afficher le bandeau sans le
 * chiffre plutôt que d'y mettre un zéro qui se ferait passer pour une donnée.
 * Comme catalogueFigures, ne somme que les fiches en USD à base mensuelle.
 */
export function mrrDestroyed(tools, voteCounts) {
  if (!voteCounts) return null;
  let total = 0;
  for (const tool of tools.values()) {
    if (tool.pricing.currency !== 'USD' || !MONTHLY_BASES.has(tool.pricing.basis)) continue;
    const count = Object.prototype.hasOwnProperty.call(voteCounts, tool.slug) ? voteCounts[tool.slug] : 0;
    total += tool.pricing.amount * count;
  }
  return total;
}
