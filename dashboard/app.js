// Token Radar dashboard (radar-2). Reads window.RADAR, written beside
// dashboard/ by main.ts, and renders the board, a detail view for every
// protocol, the live-token set and the model. No network: every byte shown
// is in data.js. The model below is the same arithmetic main.ts runs: the
// page recomputes each row's implied value from the snapshot figures and
// the comparables table, and regenerates each farm plan from the same
// category, chain, TVL and age rules, so the page and board.json agree.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;
  var PAGE = 25;
  var state = { q: '', category: 'all', chain: 'all', watch: false, tab: 'board', sort: 'implied', dir: -1, selected: null, page: 1 };
  var fmtInt = new Intl.NumberFormat('en-US');
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + fmtInt.format(Math.round(n));
  }
  function fmtPct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.round(d) + 'd'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    }
    return node;
  }

  // ---- the model, as main.ts runs it -------------------------------------
  function familyOf(category) {
    var c = (category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('credit') >= 0) return 'lending';
    if (c.indexOf('dex') >= 0 || c.indexOf('amm') >= 0 || c.indexOf('swap') >= 0 || c.indexOf('liquidity manager') >= 0) return 'dex';
    if (c.indexOf('yield') >= 0 || c.indexOf('vault') >= 0 || c.indexOf('aggregator') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('farm') >= 0) return 'yield';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'bridge';
    if (c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0) return 'staking';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivat') >= 0 || c.indexOf('option') >= 0 || c.indexOf('basis') >= 0) return 'derivatives';
    if (c.indexOf('predict') >= 0) return 'prediction';
    if (c.indexOf('rwa') >= 0 || c.indexOf('real world') >= 0 || c.indexOf('tokenized') >= 0) return 'rwa';
    if (c.indexOf('stable') >= 0) return 'stable';
    if (c.indexOf('insur') >= 0) return 'insurance';
    if (c.indexOf('payment') >= 0) return 'payments';
    if (c.indexOf('chain') >= 0) return 'chain';
    if (c.indexOf('govern') >= 0 || c.indexOf('incentiv') >= 0) return 'governance';
    return 'other';
  }
  function impliedOf(row) {
    var m = DATA.model;
    var growthPct = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growthPct / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var size = Math.min(m.size_cap, Math.max(m.size_floor, Math.pow(m.reference_tvl / Math.max(row.tvl_usd, 1), m.size_exponent)));
    var chainMult = 1 + m.chain_step * Math.min(Math.max(row.chains.length - 1, 0), m.chain_max_bonus);
    var discount = row.multiple_source === 'global' ? m.fallback_discount : 1;
    return Math.max(1, Math.round(row.tvl_usd * row.multiple * size * growthMult * maturity * chainMult * discount));
  }
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) { if (p.tvl_usd >= 5e9) return 250; if (p.tvl_usd >= 1e9) return 150; if (p.tvl_usd >= 1e8) return 100; return 50; }
  function gasFor(chain) { if (/ethereum/i.test(chain)) return 9; if (/bitcoin/i.test(chain)) return 4; return 2; }
  function holdDaysFor(age) { if (age === null || age === undefined) return 30; if (age < 180) return 60; if (age < 365) return 45; return 30; }
  function primaryAction(p, capital, chain) {
    var name = p.name, fam = familyOf(p.category);
    if (fam === 'lending') return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', keep the loan-to-value low, and keep the position open.';
    if (fam === 'dex') return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' in a balanced pair and keep the position open.';
    if (fam === 'yield') return 'Deposit $' + capital + ' of USDC into a ' + name + ' vault on ' + chain + ' and keep the vault shares in the same wallet.';
    if (fam === 'bridge') return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds inside an app on that chain.';
    if (fam === 'staking') return 'Stake $' + capital + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt token.';
    if (fam === 'derivatives') return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' on ' + chain + ' and open one small hedged position, not a leveraged bet.';
    if (fam === 'prediction') return 'Fund $' + capital + ' on ' + name + ' on ' + chain + ' and place one small position in a market you have actually read.';
    if (fam === 'rwa') return 'Mint or buy $' + capital + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it in the farming wallet.';
    if (fam === 'stable') return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and keep it in the farming wallet.';
    if (fam === 'insurance') return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active for the full cover period.';
    if (fam === 'payments') return 'Route $' + capital + ' of real payments through ' + name + ' on ' + chain + ' over several days instead of one lump sum.';
    if (fam === 'chain') return 'Bridge $' + capital + ' of USDC to ' + chain + " through " + name + "'s own bridge and use one native app on that chain.";
    if (fam === 'governance') return 'Deposit $' + capital + ' into ' + name + ' on ' + chain + ' and vote once in a live proposal with the farming wallet.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondaryAction(p, capital, chain) {
    var name = p.name, fam = familyOf(p.category), small = Math.max(10, Math.round(capital / 5));
    if (fam === 'lending') return 'Borrow $' + small + ' against the supply on ' + name + ', keeping the health factor above 2, then repay it in the same week.';
    if (fam === 'dex') return 'Swap $' + small + ' through ' + name + ' on ' + chain + ' in the pool you did not provide liquidity to, and keep the receipt.';
    if (fam === 'yield') return 'Move $' + small + ' into a second ' + name + ' vault or strategy on ' + chain + ' so the wallet shows more than one vault.';
    if (fam === 'bridge') return 'Bridge $' + small + ' back through ' + name + ' to the chain you started on, so the wallet shows a round trip.';
    if (fam === 'staking') return 'Delegate or re-stake $' + small + ' of the receipt through ' + name + ' so the wallet shows a second staking action.';
    if (fam === 'derivatives') return 'Close the hedged position on ' + name + ' and open one fresh small position, keeping total margin at $' + capital + '.';
    if (fam === 'prediction') return 'Settle or close the first market position on ' + name + ', then place one more small position in a different market.';
    if (fam === 'rwa') return 'Redeem $' + small + ' of the asset on ' + name + ' and re-mint it, so the wallet shows both a mint and a redemption.';
    if (fam === 'stable') return 'Swap $' + small + ' of the stable asset through ' + name + ' on ' + chain + ' and hold the rest, so the wallet shows both actions.';
    if (fam === 'insurance') return 'File no claim; instead renew or extend the cover on ' + name + ' once, so the policy shows continued use.';
    if (fam === 'payments') return 'Send a second, smaller payment of $' + small + ' through ' + name + ' to a different recipient a few days later.';
    if (fam === 'chain') return 'Use a second native app on ' + chain + ' with $' + small + ' through ' + name + ', so the wallet is active beyond the bridge.';
    if (fam === 'governance') return 'Delegate $' + small + ' of voting weight or join a second proposal on ' + name + ' in a later week.';
    return 'Make a second, smaller deposit of $' + small + ' into ' + name + ' on ' + chain + ' a few days after the first one.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p), capital = capitalFor(p), gas = gasFor(chain), hold = holdDaysFor(p.age_days);
    var extra = p.chains.length > 1 ? ' Repeat the main action once on ' + p.chains[1] + '.' : '';
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $' + gas + ' of gas for the first transaction', time: '5 minutes' },
      { text: primaryAction(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: secondaryAction(p, capital, chain), cost: 'about $' + gas + ' of gas', time: '10 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a swap, a vote or a claim check.' + extra, cost: 'about $' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page from the link it publishes itself, and never pay anyone to claim for you.", cost: 'no fee to check', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, set a reminder to re-check in ' + hold + ' days, and unwind in reverse order.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }
  window.RADAR_UTILS = { impliedOf: impliedOf, farmSteps: farmSteps, familyOf: familyOf };

  // ---- filtering / sorting ------------------------------------------------
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var va, vb;
      if (key === 'implied') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'growth') { va = a.change_7d === null ? -Infinity : a.change_7d; vb = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { va = a.age_days === null ? -1 : a.age_days; vb = b.age_days === null ? -1 : b.age_days; }
      else { va = a.name.toLowerCase(); vb = b.name.toLowerCase(); }
      if (va < vb) return -state.dir; if (va > vb) return state.dir; return a.rank - b.rank;
    });
    return rows;
  }
  function selectedRow() {
    if (!state.selected) return null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === state.selected) return DATA.rows[i];
    return null;
  }

  // ---- rendering ----------------------------------------------------------
  function readHash() {
    state.q = ''; state.category = 'all'; state.chain = 'all'; state.watch = false;
    state.tab = 'board'; state.sort = 'implied'; state.selected = null; state.page = 1;
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch') === '1') state.watch = true;
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('page')) state.page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watch) params.set('watch', '1');
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    if (state.page > 1) params.set('page', String(state.page));
    var h = params.toString();
    try { history.replaceState(null, '', h ? '#' + h : window.location.pathname + window.location.search); }
    catch (e) { window.location.hash = h; }
  }
  function renderDetail(row) {
    var recomputed = impliedOf(row);
    var comp = null;
    DATA.comparables.forEach(function (c) { if (c.category === (row.category || 'Uncategorized')) comp = c; });
    var flags = [];
    if (row.change_7d !== null && row.change_7d < 0) flags.push('TVL down ' + fmtPct(row.change_7d) + ' over 7 days');
    if (row.age_days !== null && row.age_days < 180) flags.push('Young: tracked under 6 months');
    if (row.age_days === null) flags.push('Listing date not reported');
    if (row.multiple_source === 'global') flags.push('Thin comparables: no category or family set of 3, global median used');
    if (row.chains.length <= 1) flags.push('Single chain');
    if (row.change_7d === null) flags.push('7-day change not reported');
    var why = 'TVL ' + fmtUsd(row.tvl_usd) + ' at a ' + (row.category || 'Uncategorized') + ' multiple of ' + row.multiple.toFixed(3) +
      ' (' + row.comps + ' comparables, ' + row.multiple_source + ') x size ' + row.size_multiplier.toFixed(3) +
      ' x growth ' + row.growth_multiplier.toFixed(3) + ' x maturity ' + row.maturity_multiplier.toFixed(3) +
      ' x chains ' + row.chain_multiplier.toFixed(3) + ' = ' + fmtUsd(row.implied_value_usd) + '.';
    var steps = farmSteps(row).map(function (s, i) {
      return el('li', null, el('label', null, el('input', { type: 'checkbox', 'aria-label': 'Step ' + (i + 1) + ' done' }), document.createTextNode(' ' + s)));
    });
    var panel = el('section', { class: 'detail', 'aria-label': 'Detail for ' + row.name },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('h2', null, '#' + row.rank + '  ' + row.name),
          el('p', { class: 'sub' }, (row.category || 'Uncategorized') + '  ·  ' + row.chains.join(', ') + '  ·  ' + (row.watchlist ? 'On the watchlist  ·  ' : '') + 'Records no token in the snapshot')),
        el('button', { class: 'close', onclick: function () { state.selected = null; writeHash(); render(); } }, 'Close')),
      el('p', { class: 'note' }, why),
      el('div', { class: 'grid2' },
        el('div', null,
          el('h3', null, 'The model, working shown'),
          el('dl', { class: 'kv' },
            el('dt', null, 'Implied value'), el('dd', null, fmtUsd(row.implied_value_usd)),
            el('dt', null, 'TVL'), el('dd', null, fmtUsd(row.tvl_usd)),
            el('dt', null, '7-day change'), el('dd', null, fmtPct(row.change_7d)),
            el('dt', null, 'Age, no token'), el('dd', null, fmtAge(row.age_days)),
            el('dt', null, 'Multiple'), el('dd', null, row.multiple.toFixed(3) + ' (' + row.multiple_source + ', n=' + row.comps + ')'),
            el('dt', null, 'Size multiplier'), el('dd', null, row.size_multiplier.toFixed(3)),
            el('dt', null, 'Growth multiplier'), el('dd', null, row.growth_multiplier.toFixed(3)),
            el('dt', null, 'Maturity multiplier'), el('dd', null, row.maturity_multiplier.toFixed(3)),
            el('dt', null, 'Chain multiplier'), el('dd', null, row.chain_multiplier.toFixed(3))),
          el('p', { class: 'check' }, recomputed === row.implied_value_usd ? 'Model check: this page recomputes ' + fmtUsd(recomputed) + ' from the same figures.' : 'Model check: recomputed ' + fmtUsd(recomputed) + '.'),
          el('p', { class: 'formula' }, 'implied = TVL x multiple x size x growth x maturity x chains' + (row.multiple_source === 'global' ? ' x 0.9 fallback' : ''))),
        el('div', null,
          el('h3', null, 'Farm plan: ' + row.name),
          el('ol', { class: 'steps' }, steps),
          el('p', { class: 'note' }, 'Steps are derived from the category, chains, TVL and age in the snapshot. Nothing here promises a token or an airdrop: the snapshot only records that no token is listed for this protocol.'))),
      flags.length ? el('div', { class: 'flags' }, flags.map(function (f) { return el('span', { class: 'flag' }, f); })) : null);
    return panel;
  }
  function renderBoard() {
    var rows = filteredRows();
    var pages = Math.max(1, Math.ceil(rows.length / PAGE));
    if (state.page > pages) state.page = pages;
    var slice = rows.slice((state.page - 1) * PAGE, state.page * PAGE);
    var categories = ['all'];
    DATA.rows.forEach(function (r) { var c = r.category || 'Uncategorized'; if (categories.indexOf(c) < 0) categories.push(c); });
    categories.sort(function (a, b) { return a === 'all' ? -1 : b === 'all' ? 1 : a.localeCompare(b); });
    var chains = ['all'];
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); }); });
    chains.sort(function (a, b) { return a === 'all' ? -1 : b === 'all' ? 1 : a.localeCompare(b); });
    var controls = el('div', { class: 'controls' },
      el('input', { type: 'search', placeholder: 'Search name or slug', value: state.q, 'aria-label': 'Search protocols', oninput: function (e) { state.q = e.target.value; state.page = 1; writeHash(); render(); } }),
      el('select', { 'aria-label': 'Category', onchange: function (e) { state.category = e.target.value; state.page = 1; writeHash(); render(); } },
        categories.map(function (c) { var o = el('option', { value: c }, c === 'all' ? 'All categories' : c); if (c === state.category) o.selected = true; return o; })),
      el('select', { 'aria-label': 'Chain', onchange: function (e) { state.chain = e.target.value; state.page = 1; writeHash(); render(); } },
        chains.map(function (c) { var o = el('option', { value: c }, c === 'all' ? 'All chains' : c); if (c === state.chain) o.selected = true; return o; })),
      el('label', null, el('input', { type: 'checkbox', checked: state.watch ? true : undefined, onchange: function (e) { state.watch = e.target.checked; state.page = 1; writeHash(); render(); } }), 'Watchlist only'),
      el('label', null, 'Sort ', el('select', { 'aria-label': 'Sort by', onchange: function (e) { state.sort = e.target.value; writeHash(); render(); } },
        [['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7-day change'], ['age', 'Age'], ['name', 'Name']].map(function (s) { var o = el('option', { value: s[0] }, s[1]); if (s[0] === state.sort) o.selected = true; return o; }))),
      el('span', { class: 'count' }, fmtInt.format(rows.length) + ' of ' + fmtInt.format(DATA.rows.length) + ' protocols'));
    var head = el('thead', null, el('tr', null,
      el('th', null, '#'), el('th', null, 'Protocol'), el('th', null, 'Category'),
      el('th', null, 'Chains'), el('th', null, 'TVL'), el('th', null, '7d'),
      el('th', null, 'Age'), el('th', null, 'Implied value'), el('th', null, '')));
    var body = el('tbody', null, slice.map(function (r) {
      return el('tr', { class: state.selected === r.slug ? 'selected' : undefined },
        el('td', { class: 'num' }, String(r.rank)),
        el('td', { class: 'namecell' }, el('b', null, r.name), el('span', null, r.slug + (r.watchlist ? '  ·  watchlist' : ''))),
        el('td', null, el('span', { class: 'pill' }, r.category || 'Uncategorized')),
        el('td', null, r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) + ' more' : '')),
        el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d < 0 ? 'down' : 'up') }, fmtPct(r.change_7d)),
        el('td', { class: 'num' }, fmtAge(r.age_days)),
        el('td', { class: 'num' }, el('b', null, fmtUsd(r.implied_value_usd)), document.createTextNode('  '), el('span', { class: 'pill' }, 'x' + r.multiple.toFixed(2))),
        el('td', null, el('button', { class: 'detail-btn', onclick: function () { state.selected = r.slug; writeHash(); render(); } }, 'Detail')));
    }));
    if (!slice.length) body = el('tbody', null, el('tr', null, el('td', { colspan: '9' }, el('p', { class: 'empty' }, 'No protocols match these filters. Clear the search or widen the category and chain.'))));
    var table = el('table', null, head, body);
    var pager = el('div', { class: 'pager' },
      el('span', null, 'Page ' + state.page + ' of ' + pages),
      el('span', null,
        el('button', { disabled: state.page <= 1 ? true : undefined, onclick: function () { state.page--; writeHash(); render(); } }, 'Previous'),
        document.createTextNode(' '),
        el('button', { disabled: state.page >= pages ? true : undefined, onclick: function () { state.page++; writeHash(); render(); } }, 'Next')));
    return [controls, table, pager];
  }
  function renderLive() {
    var head = el('thead', null, el('tr', null, el('th', null, 'Protocol'), el('th', null, 'Category'), el('th', null, 'Chains'), el('th', null, 'TVL'), el('th', null, 'Market cap'), el('th', null, 'Mcap / TVL'), el('th', null, '7d')));
    var body = el('tbody', null, DATA.live.map(function (r) {
      var ratio = r.mcap_usd !== null && r.tvl_usd > 0 ? r.mcap_usd / r.tvl_usd : null;
      return el('tr', null,
        el('td', { class: 'namecell' }, el('b', null, r.name), el('span', null, r.slug)),
        el('td', null, el('span', { class: 'pill' }, r.category || 'Uncategorized')),
        el('td', null, r.chains.join(', ')),
        el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
        el('td', { class: 'num' }, fmtUsd(r.mcap_usd)),
        el('td', { class: 'num' }, ratio === null ? 'n/a' : ratio.toFixed(3)),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d < 0 ? 'down' : 'up') }, fmtPct(r.change_7d)));
    }));
    return [el('p', { class: 'note' }, 'These protocols already trade. They are not ranked: the board is for protocols whose record carries no token. Their market-cap / TVL ratios are the comparables that price the pre-token board, category by category.'),
      el('table', null, head, body)];
  }
  function renderModel() {
    var m = DATA.model;
    var rows = DATA.comparables.map(function (c) {
      return el('tr', null, el('td', null, c.category), el('td', { class: 'num' }, c.multiple.toFixed(3)), el('td', { class: 'num' }, String(c.count)), el('td', null, c.source));
    });
    return [el('div', { class: 'panel' },
      el('h2', null, 'How the implied value is worked out'),
      el('p', null, 'Every input is a figure in the sealed snapshot: TVL, the seven-day TVL change, how long the protocol has been tracked with no token, its chains, and its category. No protocol name is special-cased, and no outside price, post or rumour is used. The snapshot records that no token is listed; it does not prove a protocol has no token, and an implied value is this model\u2019s claim, never a prediction that a token will be issued or what it will trade at.'),
      el('p', { class: 'formula' }, 'implied = TVL x multiple x size x growth x maturity x chains (x 0.9 when only the global median is available)'),
      el('h3', null, 'The multiple: priced from protocols that already trade'),
      el('p', null, 'For each category, the median market-cap / TVL ratio of the live-token protocols in that category, when at least 3 exist. Otherwise the median over the category\u2019s family (lending, dex, yield, bridge, staking, derivatives, prediction, RWA, stable, insurance, payments, chain, governance), and otherwise the global median, discounted 10%. Multiples are clamped to 0.02\u20132.50.'),
      el('h3', null, 'The other multipliers'),
      el('dl', { class: 'kv' },
        el('dt', null, 'Size'), el('dd', null, '(100M / TVL)^0.12, clamped 0.70\u20131.30'),
        el('dt', null, 'Growth'), el('dd', null, '1 + clamp(7d change, -40%, +80%) x 0.4'),
        el('dt', null, 'Maturity'), el('dd', null, '0.85 + min(age, 1095d) / 1095 x 0.15; unknown age 365d'),
        el('dt', null, 'Chains'), el('dd', null, '1 + 0.03 per extra chain, up to 4')),
      el('h3', null, 'Comparables by category'),
      el('table', null, el('thead', null, el('tr', null, el('th', null, 'Category'), el('th', null, 'Multiple'), el('th', null, 'n'), el('th', null, 'Source'))), el('tbody', null, rows)),
      el('h3', null, 'Farm plans'),
      el('p', null, 'Each plan has seven steps, derived from the protocol\u2019s category family, first chain, TVL tier and age: a fresh wallet, a primary action, a second different interaction, a weekly cadence, a hold of 30\u201360 days, a check of the protocol\u2019s own points page, and a written log. Costs name the capital at stake and the gas for the chain; times name the minutes or days each step takes. Plans never tell a reader to pay anyone to claim, and never promise an airdrop.'),
      el('h3', null, 'Coverage'),
      el('p', null, 'The board ranks every protocol on the snapshot\u2019s watchlist (TVL at or above ' + fmtUsd(DATA.floor_usd) + ', no token recorded, not a wrapped, staked or bridged product) plus every other rankable pre-token protocol in the snapshot: ' + fmtInt.format(DATA.board_size) + ' rows in all, ' + fmtInt.format(DATA.early_size) + ' of them below the watchlist floor. Live-token protocols are set aside in their own view.'))];
  }
  function render() {
    readHash();
    var sel = selectedRow();
    var shell = el('div', { class: 'shell' },
      el('header', { class: 'top' },
        el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name' }, 'Token Radar')),
        el('div', { class: 'top-meta' }, el('span', null, 'Snapshot ' + DATA.as_of), el('span', null, 'Model ' + DATA.model_version), el('span', null, 'No network: all data on this page'))),
      el('div', { class: 'lede' },
        el('div', null,
          el('h1', null, 'Which pre-token protocol is worth farming next?'),
          el('p', null, 'A ranked board of protocols whose DefiLlama record carries no token, priced from the market values of protocols that already trade, with a concrete farm plan for each one. Open Detail on any row for the working behind its rank.')),
        el('div', { class: 'facts' },
          el('div', null, el('b', null, fmtInt.format(DATA.board_size)), el('span', null, ' protocols ranked')),
          el('div', null, el('b', null, fmtInt.format(DATA.watchlist_size)), el('span', null, ' on the watchlist')),
          el('div', null, el('b', null, fmtUsd(DATA.rows[0] ? DATA.rows[0].implied_value_usd : 0)), el('span', null, ' top implied value')))),
      el('nav', { class: 'tabs', 'aria-label': 'Views' },
        [['board', 'Pre-token board'], ['live', 'Already trades'], ['model', 'The model']].map(function (t) {
          return el('button', { class: 'tab', 'aria-selected': state.tab === t[0] ? 'true' : 'false', onclick: function () { state.tab = t[0]; state.page = 1; writeHash(); render(); } }, t[1]);
        })),
      sel && state.tab === 'board' ? renderDetail(sel) : null,
      state.tab === 'board' ? renderBoard() : state.tab === 'live' ? renderLive() : renderModel(),
      el('p', { class: 'footer' }, 'Source: ' + DATA.source + '. "Records no token" means the snapshot carries no market cap, CoinGecko id or symbol for the protocol; it is not proof that no token exists. Implied values are the radar-2 model\u2019s own claims from the snapshot\u2019s figures, not predictions, and farm plans carry real capital risk.'));
    app.textContent = '';
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }
  render();
})();
