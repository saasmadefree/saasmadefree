// Remplit la page /tokens depuis GET /api/v1/tokens/board (cache 60 s à l'edge).
// Tout passe par textContent : un pseudo X n'est jamais interprété comme du HTML.
(function () {
  'use strict';
  var root = document.querySelector('.tokens-page');
  if (!root) return;
  var T = {};
  try { T = JSON.parse(root.dataset.tokensI18n || '{}'); } catch (e) {}
  var LANG = document.documentElement.lang || 'en';
  var fmt = new Intl.NumberFormat(LANG);
  var big = new Intl.NumberFormat(LANG, { notation: 'compact', maximumFractionDigits: 1 });
  var usd = new Intl.NumberFormat(LANG, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var params = new URLSearchParams(location.search);
  var you = (params.get('you') || '').toLowerCase();

  var flash = document.getElementById('tokens-flash');
  var msg = { expired: T.expired, cancelled: T.cancelled, x: T.xError }[params.get('error')] || (params.get('removed') ? T.removed : '');
  if (msg) { flash.textContent = msg; flash.hidden = false; }

  function cell(tr, text, title) {
    var td = document.createElement('td');
    td.textContent = text;
    if (title) td.title = title;
    tr.appendChild(td);
    return td;
  }

  fetch(root.dataset.tokensApi).then(function (r) {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).then(function (b) {
    document.getElementById('tokens-players').textContent = fmt.format(b.players);
    document.getElementById('tokens-total').textContent = big.format(b.totalTokens);
    var body = document.getElementById('tokens-rows');
    body.textContent = '';
    if (!b.entries.length) {
      var tr0 = document.createElement('tr');
      cell(tr0, T.empty).colSpan = 5;
      body.appendChild(tr0);
      return;
    }
    b.entries.forEach(function (e, i) {
      var tr = document.createElement('tr');
      cell(tr, String(i + 1));
      var who = cell(tr, '');
      var a = document.createElement('a');
      a.href = 'https://x.com/' + encodeURIComponent(e.username);
      a.rel = 'nofollow noopener';
      a.textContent = e.name + ' @' + e.username;
      who.appendChild(a);
      if (e.username.toLowerCase() === you) {
        tr.className = 'tokens-you';
        var s = document.createElement('strong');
        s.textContent = ' ← ' + T.you;
        who.appendChild(s);
      }
      cell(tr, big.format(e.tokens), fmt.format(e.tokens));
      cell(tr, usd.format(e.costUsd));
      cell(tr, (T.agents && T.agents[e.agent]) || e.agent);
      body.appendChild(tr);
    });
    var mine = body.querySelector('.tokens-you');
    if (mine) mine.scrollIntoView({ block: 'center' });
  }).catch(function () {
    var body = document.getElementById('tokens-rows');
    body.textContent = '';
    var tr = document.createElement('tr');
    cell(tr, T.error).colSpan = 5;
    body.appendChild(tr);
  });
})();
