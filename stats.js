// Stats engine v2. Browser: window.Stats, node: module.exports
(function (root) {
  const DAY = 86400000;
  const toMs = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const fromMs = ms => new Date(ms).toISOString().slice(0, 10);
  const addDays = (d, n) => fromMs(toMs(d) + n * DAY);
  const diffDays = (a, b) => Math.round((toMs(a) - toMs(b)) / DAY);
  const weekStart = d => addDays(d, -new Date(toMs(d)).getUTCDay()); // Sunday
  const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
  const isBetter = (g, a, b) => (g.higher_better ? a > b : a < b);

  /* Rank real results per game per day among friends. pct = game's own percentile
     ("better than X%") when given, else percentile among friends. */
  function annotate(results, games) {
    const gmap = Object.fromEntries(games.map(g => [g.id, g]));
    const groups = {};
    for (const r of results) (groups[r.game_id + "|" + r.play_date] ||= []).push(r);
    for (const key in groups) {
      const list = groups[key], g = gmap[list[0].game_id] || { higher_better: true };
      const n = list.length;
      for (const r of list) {
        const s = +r.score; let worse = 0, ties = 0, better = 0;
        for (const o of list) { if (o === r) continue; const os = +o.score; if (os === s) ties++; else if (isBetter(g, s, os)) worse++; else better++; }
        r.n = n; r.rank = better + 1; r.win = n > 1 && r.rank === 1;
        r.pct = r.top_pct != null ? 100 - +r.top_pct : (n > 1 ? ((worse + 0.5 * ties) / (n - 1)) * 100 : null);
      }
    }
    return groups;
  }

  /* Worst possible score for a game on a day (used for missed days). */
  function worstScore(g, date, results) {
    if (g.higher_better) return g.min_score != null ? +g.min_score : 0;
    if (g.max_score != null) return +g.max_score;               // e.g. Wordle: 7 (X)
    const day = results.filter(r => r.game_id === g.id && r.play_date === date).map(r => +r.score);
    if (day.length) return Math.max(...day);                     // e.g. Fermi: worst score anyone got that day
    const all = results.filter(r => r.game_id === g.id).map(r => +r.score);
    return all.length ? Math.max(...all) : null;
  }

  /* Missed days: game is in the player's list (since..until), the day is over, and no result. */
  function missedEntries(results, games, playerGames, today) {
    const have = new Set(results.map(r => r.player_id + "|" + r.game_id + "|" + r.play_date));
    const gmap = Object.fromEntries(games.map(g => [g.id, g]));
    const out = [];
    const last = addDays(today, -1);
    for (const pg of playerGames) {
      const g = gmap[pg.game_id]; if (!g) continue;
      const end = pg.until && pg.until < last ? pg.until : last;
      for (let d = pg.since; d <= end; d = addDays(d, 1)) {
        if (have.has(pg.player_id + "|" + pg.game_id + "|" + d)) continue;
        const w = worstScore(g, d, results);
        if (w == null) continue;
        out.push({ id: "miss-" + pg.player_id + "-" + pg.game_id + "-" + d, player_id: pg.player_id, game_id: pg.game_id, play_date: d, score: w, missed: true });
      }
    }
    return out;
  }

  /* Is game required for player on date? */
  function requiredOn(playerGames, pid, gid, d) {
    return playerGames.some(pg => pg.player_id === pid && pg.game_id === gid && pg.since <= d && (!pg.until || d <= pg.until));
  }

  /* Per-game table: average score (missed days count as worst). */
  function gameTable(results, missed, game, { from, to } = {}) {
    const by = {};
    const add = (r, isMiss) => {
      if (r.game_id !== game.id || !inRange(r.play_date, from, to)) return;
      const p = (by[r.player_id] ||= { player_id: r.player_id, scores: [], played: 0, missed: 0, wins: 0, best: null, pcts: [] });
      p.scores.push(+r.score);
      if (isMiss) { p.missed++; return; }
      p.played++; if (r.win) p.wins++;
      if (r.top_pct != null) p.pcts.push(+r.top_pct);
      if (p.best == null || isBetter(game, +r.score, p.best)) p.best = +r.score;
    };
    results.forEach(r => add(r, false));
    missed.forEach(r => add(r, true));
    const rows = Object.values(by).map(p => ({ ...p, avg: avg(p.scores), avgTop: avg(p.pcts) }));
    rows.sort((a, b) => (game.higher_better ? b.avg - a.avg : a.avg - b.avg) || b.played - a.played);
    return rows;
  }

  function streaks(dates, today) {
    const ds = [...new Set(dates)].sort();
    let best = 0, run = 0, prev = null;
    for (const d of ds) { run = prev && diffDays(d, prev) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
    let current = 0;
    if (ds.length && diffDays(today, ds[ds.length - 1]) <= 1) {
      current = 1;
      for (let i = ds.length - 1; i > 0; i--) { if (diffDays(ds[i], ds[i - 1]) === 1) current++; else break; }
    }
    return { current, best, days: ds.length };
  }

  /* Overall table = volume only: how much you play. */
  function volumeTable(results, missed, players, { from, to } = {}, today) {
    return players.map(p => {
      const mine = results.filter(r => r.player_id === p.id && inRange(r.play_date, from, to));
      const miss = missed.filter(r => r.player_id === p.id && inRange(r.play_date, from, to)).length;
      const st = streaks(results.filter(r => r.player_id === p.id).map(r => r.play_date), today);
      const required = mine.length + miss;
      return {
        player_id: p.id, results: mine.length, days: new Set(mine.map(r => r.play_date)).size,
        missed: miss, participation: required ? (mine.length / required) * 100 : null, streak: st.current, bestStreak: st.best
      };
    }).filter(r => r.results || r.missed)
      .sort((a, b) => b.results - a.results || (b.participation ?? 0) - (a.participation ?? 0) || b.streak - a.streak);
  }

  function playerStats(pid, results, missed, games, today) {
    const mine = results.filter(r => r.player_id === pid);
    const miss = missed.filter(r => r.player_id === pid);
    const per = games.map(g => {
      const list = mine.filter(r => r.game_id === g.id);
      const ml = miss.filter(r => r.game_id === g.id);
      const st = streaks(list.map(r => r.play_date), today);
      let best = null; for (const r of list) if (!best || isBetter(g, +r.score, +best.score)) best = r;
      return {
        game: g, count: list.length, missed: ml.length,
        avg: avg([...list, ...ml].map(r => +r.score)), best,
        avgTop: avg(list.filter(r => r.top_pct != null).map(r => +r.top_pct)),
        wins: list.filter(r => r.win).length, streak: st.current, bestStreak: st.best
      };
    });
    const all = streaks(mine.map(r => r.play_date), today);
    return {
      entries: mine.length, missed: miss.length,
      participation: mine.length + miss.length ? (mine.length / (mine.length + miss.length)) * 100 : null,
      wins: mine.filter(r => r.win).length, podiums: mine.filter(r => r.n > 1 && r.rank <= 3).length,
      streak: all.current, bestStreak: all.best, days: all.days, per, mine
    };
  }

  function headToHead(a, b, results) {
    const idx = {};
    for (const r of results) if (r.player_id === a || r.player_id === b) (idx[r.game_id + "|" + r.play_date] ||= {})[r.player_id] = r;
    let aw = 0, bw = 0, t = 0;
    for (const k in idx) { const x = idx[k][a], y = idx[k][b]; if (!x || !y) continue; if (x.rank < y.rank) aw++; else if (y.rank < x.rank) bw++; else t++; }
    return { a: aw, b: bw, ties: t };
  }

  function top(arr, key, filter) {
    let best = null;
    for (const x of arr) { if (filter && !filter(x)) continue; if (x[key] == null || x[key] <= 0) continue; if (!best || x[key] > best[key]) best = x; }
    if (best) best = { ...best, tied: arr.filter(x => (!filter || filter(x)) && x[key] === best[key]).map(x => x.pid) };
    return best;
  }

  function records(results, games, players, today) {
    const pids = players.map(p => p.id);
    const perGame = games.map(g => {
      const list = results.filter(r => r.game_id === g.id);
      if (!list.length) return { game: g, empty: true };
      let bestScore = null; for (const r of list) if (!bestScore || isBetter(g, +r.score, +bestScore.score)) bestScore = r;
      const st = pids.map(pid => {
        const l = list.filter(r => r.player_id === pid); const s = streaks(l.map(r => r.play_date), today);
        const tp = l.filter(r => r.top_pct != null).map(r => +r.top_pct);
        return { pid, days: l.length, best: s.best, cur: s.current, wins: l.filter(r => r.win).length, topInv: tp.length >= 5 ? 100 - avg(tp) : null };
      });
      return { game: g, bestScore, longestStreak: top(st, "best"), currentStreak: top(st, "cur"), mostDays: top(st, "days"), mostWins: top(st, "wins"), bestTop: top(st, "topInv") };
    });
    const ps = pids.map(pid => {
      const l = results.filter(r => r.player_id === pid); const s = streaks(l.map(r => r.play_date), today);
      const byDay = {}; for (const r of l) (byDay[r.play_date] ||= []).push(r);
      let fullDays = 0, perfectDays = 0, maxInDay = 0;
      for (const d in byDay) { const dl = byDay[d]; maxInDay = Math.max(maxInDay, dl.length); if (dl.length >= games.length) fullDays++; if (dl.length >= 2 && dl.every(r => r.win)) perfectDays++; }
      return { pid, entries: l.length, best: s.best, cur: s.current, days: s.days, wins: l.filter(r => r.win).length, podiums: l.filter(r => r.n > 1 && r.rank <= 3).length, fullDays, perfectDays, maxInDay };
    });
    const overall = [
      ["🔥", "הסטריק הכי ארוך", top(ps, "best"), "best", "ימים"],
      ["⚡", "הסטריק הפעיל הכי ארוך", top(ps, "cur"), "cur", "ימים"],
      ["📆", "הכי הרבה ימי משחק", top(ps, "days"), "days", "ימים"],
      ["🎯", "הכי הרבה תוצאות", top(ps, "entries"), "entries", "תוצאות"],
      ["🥇", "הכי הרבה מקומות ראשונים", top(ps, "wins"), "wins", "פעמים"],
      ["🏅", "הכי הרבה פודיומים", top(ps, "podiums"), "podiums", "פעמים"],
      ["💯", "ימים מושלמים (ראשון בכל מה ששיחק, 2+)", top(ps, "perfectDays"), "perfectDays", "ימים"],
      ["🧩", "הכי הרבה משחקים ביום אחד", top(ps, "maxInDay"), "maxInDay", "משחקים"]
    ];
    return { perGame, overall };
  }

  /* Weekly "Wrapped" for the week starting ws */
  function wrapped(ws, results, missed, games, players, reactions) {
    const from = ws, to = addDays(ws, 6);
    const inW = r => inRange(r.play_date, from, to);
    const wr = results.filter(inW);
    const cards = [];
    if (!wr.length) return { from, to, cards, empty: true };
    const vol = volumeTable(results, missed, players, { from, to }, to);
    if (vol[0]) cards.push({ ic: "📦", title: "מלך הנפח", pid: vol[0].player_id, value: vol[0].results + " תוצאות", sub: `${vol[0].days} ימים פעילים` });
    for (const g of games) {
      const t = gameTable(results, missed, g, { from, to }).filter(r => r.played >= 2);
      if (t.length >= 2) cards.push({ ic: g.emoji, title: `אלוף ${g.name}`, pid: t[0].player_id, value: "ממוצע " + fmtNum(g, t[0].avg), sub: `${t[0].played} משחקים` });
    }
    let best = null, bestPct = -1;
    for (const r of wr) if (r.top_pct != null && 100 - r.top_pct > bestPct) { bestPct = 100 - r.top_pct; best = r; }
    if (best) cards.push({ ic: "🚀", title: "התוצאה הכי חזקה", pid: best.player_id, value: "טופ " + (+best.top_pct) + "%", sub: games.find(g => g.id === best.game_id)?.name });
    const wins = {}; wr.forEach(r => { if (r.win) wins[r.player_id] = (wins[r.player_id] || 0) + 1; });
    const w = Object.entries(wins).sort((a, b) => b[1] - a[1])[0];
    if (w) cards.push({ ic: "🥇", title: "הכי הרבה מקומות ראשונים", pid: w[0], value: w[1] + " פעמים" });
    const ids = new Set(wr.map(r => r.id)); const rec = {};
    (reactions || []).forEach(x => { if (!ids.has(x.result_id)) return; const r = wr.find(y => y.id === x.result_id); rec[r.player_id] = (rec[r.player_id] || 0) + 1; });
    const rr = Object.entries(rec).sort((a, b) => b[1] - a[1])[0];
    if (rr) cards.push({ ic: "❤️‍🔥", title: "קיבל הכי הרבה ריאקשנים", pid: rr[0], value: rr[1] + " ריאקשנים" });
    const miss = {}; missed.filter(inW).forEach(r => (miss[r.player_id] = (miss[r.player_id] || 0) + 1));
    const mm = Object.entries(miss).sort((a, b) => b[1] - a[1])[0];
    if (mm) cards.push({ ic: "🫥", title: "הכי הרבה הברזות", pid: mm[0], value: mm[1] + " משחקים חסרים" });
    return { from, to, cards, total: wr.length };
  }
  const fmtNum = (g, v) => (v == null ? "—" : (+v).toFixed(g.decimals || (Math.abs(v) < 20 ? 1 : 0)));

  const api = { annotate, missedEntries, worstScore, requiredOn, gameTable, volumeTable, playerStats, headToHead, records, wrapped, streaks, addDays, diffDays, weekStart, avg, isBetter };
  if (typeof module !== "undefined") module.exports = api; else root.Stats = api;
})(this);
