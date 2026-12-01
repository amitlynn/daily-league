/* The Daily Grind – v2 */
const C = window.CONFIG;
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { auth: { persistSession: false } });
const S = window.Stats;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const AVATARS = ["🙂","😎","🤓","🦊","🐼","🐸","🦁","🐯","🐵","🦄","🐙","🦖","👾","🤖","👻","🎃","⚽","🏀","🎬","🧠","🔥","⭐","🍕","🌮"];
const REACTS = ["🔥", "👏", "😂", "💀", "🤯"];
const HE_DAYS = ["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const HE_MONTHS = ["ינואר","פברואר","מרץ","אפריל","מאי","יוני","יולי","אוגוסט","ספטמבר","אוקטובר","נובמבר","דצמבר"];
const ICON = {
  today: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  tables: '<svg viewBox="0 0 24 24"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
  wrapped: '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/></svg>',
  records: '<svg viewBox="0 0 24 24"><path d="M8 4h8v5a4 4 0 01-8 0zM8 6H4v1a4 4 0 004 4M16 6h4v1a4 4 0 01-4 4M12 13v4M8 21h8M9 17h6"/></svg>',
  me: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/></svg>'
};

const state = {
  graphGame: null, me: null, games: [], players: [], results: [], playerGames: [], reactions: [], comments: [], missed: [], pmap: {}, gmap: {},
  viewDate: null, tPeriod: "week", tGame: "", tOffset: 0, wOffset: 1, loaded: false
};

/* ---------- helpers ---------- */
function today() {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: C.TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
    if (p.year && p.month && p.day) return `${p.year}-${p.month}-${p.day}`;
  } catch {}
  return new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
}
function niceDate(d) {
  const t = today();
  if (d === t) return "היום";
  if (d === S.addDays(t, -1)) return "אתמול";
  const dt = new Date(d + "T12:00:00Z");
  return `יום ${HE_DAYS[dt.getUTCDay()]}, ${dt.getUTCDate()}.${dt.getUTCMonth() + 1}`;
}
const shortDate = d => { const dt = new Date(d + "T12:00:00Z"); return `${dt.getUTCDate()}.${dt.getUTCMonth() + 1}`; };
function fmtScore(g, s) {
  if (s == null || g == null) return "—";
  if (g.id === "wordle") return +s >= 7 ? "X/6" : (+s).toFixed(Number.isInteger(+s) ? 0 : 1) + "/6";
  const dec = g.decimals || 0;
  if (g.id === "fermi") return (+s).toFixed(2) + "×";
  return Number.isInteger(+s) ? (+s).toLocaleString("en-US") : (+s).toFixed(dec || 1);
}
const fmtTop = t => (t == null ? "" : "טופ " + (t < 1 ? (+t).toFixed(1) : Math.round(t)) + "%");
function toast(msg, err) {
  const t = $("#toast"); t.textContent = msg; t.className = "toast" + (err ? " err" : "");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 2800);
}
const ERRORS = { NAME_TAKEN: "השם הזה כבר תפוס", NAME_LENGTH: "שם צריך להיות 2–20 תווים", BAD_CODE: "קוד לא נכון", AUTH: "בעיה בהתחברות – נסה שוב", NO_PROOF: "חייב צילום מסך", BAD_DATE: "אפשר להוסיף רק עד 3 ימים אחורה", SCORE_RANGE: "הניקוד מחוץ לטווח", NO_GAME: "משחק לא קיים", NO_PCT: "חייב להכניס אחוזון מהמשחק", PCT_RANGE: "אחוזון בין 0 ל-100" };
const errMsg = e => { const m = e?.message || String(e); for (const k in ERRORS) if (m.includes(k)) return ERRORS[k]; return "שגיאה: " + m; };
const P = id => state.pmap[id] || { name: "?", avatar: "❔" };
const who = id => `<span class="av">${esc(P(id).avatar)}</span><span class="name">${esc(P(id).name)}</span>`;
// current list: for today and later, every open row counts (even if penalties start tomorrow)
const myGames = (pid = state.me?.id, d = today()) => state.games.filter(g => state.playerGames.some(pg => pg.player_id === pid && pg.game_id === g.id && (pg.since <= d || d >= today()) && (!pg.until || d <= pg.until)));
function preview() { if (C.PREVIEW) { toast("זו תצוגה מקדימה – שום דבר לא נשמר", 1); return true; } return false; }

/* ---------- auth ---------- */
function loadMe() { try { return JSON.parse(localStorage.getItem("dg_me")); } catch { return null; } }
function saveMe(m) { try { localStorage.setItem("dg_me", JSON.stringify(m)); } catch {} state.me = m; }

/* ---------- data ---------- */
async function fetchAll(table, cols, order) {
  let out = [], from = 0;
  while (true) {
    const r = await sb.from(table).select(cols).order(order).range(from, from + 999);
    if (r.error) throw r.error;
    out = out.concat(r.data); if (r.data.length < 1000) break; from += 1000;
  }
  return out;
}
async function loadAll() {
  const [g, p, res] = await Promise.all([
    sb.from("games").select("*").eq("active", true).order("sort_order"),
    sb.from("players").select("id,name,avatar,created_at,games_confirmed_at").order("created_at"),
    fetchAll("results", "id,player_id,game_id,play_date,score,top_pct,proof_url,created_at", "play_date")
  ]);
  if (g.error) throw g.error; if (p.error) throw p.error;
  let games = g.data, playerGames = [], reactions = [];
  if (C.PREVIEW) {
    if (!games.find(x => x.id === "eraly")) games.push({ id: "eraly", name: "Eraly", url: "https://eraly.io/", emoji: "🏛️", score_label: "נקודות", higher_better: true, min_score: 0, max_score: 700, decimals: 0, hint: "הניקוד היומי (מקס׳ 700)", sort_order: 60, has_pct: false });
    if (!games.find(x => x.id === "wordle")) games.push({ id: "wordle", name: "Wordle", url: "https://www.nytimes.com/games/wordle/index.html", emoji: "🟩", score_label: "ניחושים", higher_better: false, min_score: 1, max_score: 7, decimals: 0, hint: "בכמה ניחושים פתרת (X = 7)", sort_order: 70, has_pct: false });
    // preview: everyone "chose" the games they played, since their first result
    const first = {};
    res.forEach(r => { const k = r.player_id + "|" + r.game_id; if (!first[k] || r.play_date < first[k]) first[k] = r.play_date; });
    playerGames = Object.entries(first).map(([k, since]) => { const [player_id, game_id] = k.split("|"); return { player_id, game_id, since, until: null }; });
    const rr = res.filter(r => r.play_date >= S.addDays(today(), -8));
    rr.slice(-25).forEach((r, i) => { reactions.push({ result_id: r.id, player_id: p.data[i % p.data.length].id, emoji: REACTS[i % REACTS.length] }); });
  } else {
    const [pg, rx, cm] = await Promise.all([
      fetchAll("player_games", "player_id,game_id,since,until", "since"),
      fetchAll("reactions", "result_id,player_id,emoji", "result_id"),
      fetchAll("comments", "id,result_id,player_id,body,created_at", "created_at")
    ]);
    playerGames = pg; reactions = rx; state.comments = cm;
  }
  state.games = games; state.players = p.data; state.results = res; state.playerGames = playerGames; state.reactions = reactions;
  state.gmap = Object.fromEntries(games.map(x => [x.id, x]));
  state.pmap = Object.fromEntries(p.data.map(x => [x.id, x]));
  S.annotate(state.results, state.games);
  state.missed = S.missedEntries(state.results, state.games, state.playerGames, today());
  state.loaded = true;
  if (state.me && !state.pmap[state.me.id]) { localStorage.removeItem("dg_me"); state.me = null; }
  if (state.me) Object.assign(state.me, { name: state.pmap[state.me.id].name, avatar: state.pmap[state.me.id].avatar });
}

/* ---------- router ---------- */
const routes = { today: viewToday, tables: viewTables, wrapped: viewWrapped, records: viewRecords, players: viewPlayers, player: viewPlayer, me: viewMe };
function render() {
  if (!state.loaded) return;
  if (!state.me) { $("#nav").classList.add("hidden"); $("#fab").classList.add("hidden"); $("#me-chip").innerHTML = ""; return viewWelcome(); }
  if (!state.pmap[state.me.id].games_confirmed_at) { $("#nav").classList.add("hidden"); $("#fab").classList.add("hidden"); return viewChooseGames(); }
  $("#nav").classList.remove("hidden"); $("#fab").classList.remove("hidden");
  $("#me-chip").innerHTML = `<a href="#player/${state.me.id}">${esc(state.me.avatar)} ${esc(state.me.name)}</a>`;
  const [r, arg] = (location.hash.slice(1) || "today").split("/");
  const tab = r === "player" || r === "players" ? "tables" : r;
  $$(".nav a").forEach(a => a.classList.toggle("on", a.dataset.r === tab));
  setTimeout(whatsNew, 400);
  try { (routes[r] || viewToday)(arg ? decodeURIComponent(arg) : undefined); }
  catch (e) { console.error(e); $("#app").innerHTML = `<div class="loading">משהו נשבר 😕<br><span class="small">${esc(e.message)}</span><br><br><button class="btn" onclick="location.reload()">רענן</button></div>`; }
}
window.addEventListener("hashchange", () => { if (!$("#modal").classList.contains("hidden")) closeModal(); render(); window.scrollTo(0, 0); });

/* ---------- welcome + game picker ---------- */
function gamePicker(selected) {
  return `<div class="gpick">${state.games.map(g => `<label class="gp ${selected.has(g.id) ? "on" : ""}"><input type="checkbox" value="${g.id}" ${selected.has(g.id) ? "checked" : ""}><span class="gi" style="--c:${gameColor(g)}">${esc(g.emoji)}</span><span>${esc(g.name)}</span><i>✓</i></label>`).join("")}</div>`;
}
function bindPicker(root) { root.querySelectorAll(".gp input").forEach(i => i.onchange = () => i.parentElement.classList.toggle("on", i.checked)); }
const pickerValue = root => [...root.querySelectorAll(".gp input:checked")].map(i => i.value);

function viewWelcome() {
  let av = AVATARS[Math.floor(Math.random() * AVATARS.length)];
  $("#app").innerHTML = `
  <div class="hero"><img class="logo-big" src="icons/logo.svg" alt=""><h1>The Daily Grind</h1>
  <p class="muted">משחקים את המשחקים היומיים, מעלים תוצאה, ומתחרים בחברים.</p></div>
  <div class="steps"><div><b>1</b>בוחרים שם ומשחקים</div><div><b>2</b>כל יום מעלים תוצאה + צילום</div><div><b>3</b>טבלאות, סטריקים ושיאים</div></div>
  <div class="card">
    <label>איך קוראים לך?</label>
    <input id="nm" maxlength="20" placeholder="השם שיופיע לכולם" autocomplete="off">
    <label>אווטאר</label>
    <div class="avatars" id="avs">${AVATARS.map(a => `<button data-a="${a}" class="${a === av ? "on" : ""}">${a}</button>`).join("")}</div>
    <label>אילו משחקים אתה משחק? <span class="muted">(משחק ברשימה שלא העלית = נספר כתוצאה הכי גרועה)</span></label>
    <div id="gpk">${gamePicker(new Set(state.games.map(g => g.id)))}</div>
    <div style="height:14px"></div>
    <button class="btn block big" id="go">יאללה, נכנסים</button>
    <p class="muted small center">המכשיר הזה יזכור אותך. בלי סיסמה.</p>
  </div>
  <details class="card"><summary>כבר יש לך משתמש במכשיר אחר?</summary>
    <p class="muted small">ב"אני" במכשיר הישן יש קוד העברה. הדבק אותו כאן.</p>
    <input id="code" placeholder="קוד העברה" autocomplete="off" dir="ltr">
    <div style="height:8px"></div><button class="btn sec block" id="login">התחבר עם קוד</button>
  </details>`;
  bindPicker($("#gpk"));
  $("#avs").onclick = e => { const b = e.target.closest("button"); if (!b) return; av = b.dataset.a; $$("#avs button").forEach(x => x.classList.toggle("on", x === b)); };
  $("#go").onclick = async () => {
    const name = $("#nm").value.trim(); if (name.length < 2) return toast("שם צריך להיות לפחות 2 תווים", 1);
    const gl = pickerValue($("#gpk")); if (!gl.length) return toast("בחר לפחות משחק אחד", 1);
    if (preview()) return;
    $("#go").disabled = true;
    const { data, error } = await sb.rpc("register_player", { p_name: name, p_avatar: av });
    if (error) { $("#go").disabled = false; return toast(errMsg(error), 1); }
    await sb.rpc("set_my_games", { p_id: data.id, p_secret: data.secret, p_games: gl });
    saveMe(data); await refresh(); location.hash = "#today"; toast("ברוך הבא, " + data.name + "!");
  };
  $("#login").onclick = async () => {
    const { data, error } = await sb.rpc("login_with_code", { p_code: $("#code").value.trim() });
    if (error) return toast(errMsg(error), 1);
    saveMe(data); await refresh(); location.hash = "#today"; toast("התחברת בתור " + data.name);
  };
}

/* ---------- first visit after update: choose games ---------- */
function viewChooseGames() {
  const me = state.me;
  $("#me-chip").innerHTML = `${esc(me.avatar)} ${esc(me.name)}`;
  const cur = myGames(me.id);
  const sel = new Set((cur.length ? cur : state.games).map(g => g.id));
  $("#app").innerHTML = `
  <div class="hero"><div class="logo-big">🎮</div><h1>היי ${esc(me.name)}!</h1>
  <p class="muted">האתר התחדש 🎉 קודם כל – אילו משחקים אתה משחק?</p></div>
  <div class="card">
    <p class="small top0">• משחק שבחרת ולא העלית לו תוצאה עד סוף היום = נספר כתוצאה הכי גרועה.<br>• משחק שלא בחרת לא נספר לך בכלל.<br>• העונש מתחיל רק ממחר. אפשר לשנות בכל רגע ב"אני".</p>
    <div id="gpk">${gamePicker(sel)}</div>
    <div style="height:14px"></div>
    <button class="btn block big" id="cg">שמור והמשך</button>
  </div>`;
  bindPicker($("#gpk"));
  $("#cg").onclick = async () => {
    const gl = pickerValue($("#gpk")); if (!gl.length) return toast("בחר לפחות משחק אחד", 1);
    if (preview()) return;
    $("#cg").disabled = true;
    const { error } = await sb.rpc("set_my_games", { p_id: me.id, p_secret: me.secret, p_games: gl });
    if (error) { $("#cg").disabled = false; return toast(errMsg(error), 1); }
    await refresh(); location.hash = "#today"; toast("נשמר ✓ בהצלחה!");
  };
}

/* ---------- what's new (once per version per device) ---------- */
const VERSION = "1.2";
function whatsNew() {
  try { if (localStorage.getItem("dg_seen") === VERSION) return; } catch { return; }
  if (!$("#modal").classList.contains("hidden")) return;
  const items = [
    ["🏆", "שם חדש: The Daily Grind", "עיצוב חדש לגמרי, עם מצב בהיר וכהה (☀️/🌙 למעלה)"],
    ["🏛️", "משחקים חדשים", "Eraly ו-Wordle נוספו לליגה"],
    ["🎮", "המשחקים שלי", "כל אחד בוחר מה הוא משחק. משחק מהרשימה שלא הועלה = נספר כתוצאה הכי גרועה 😈"],
    ["📊", "טבלאות חדשות", "טבלה לכל משחק לפי ממוצע נקודות, וטבלה כללית של מי משחק הכי הרבה"],
    ["📋", "הדבקת טקסט שיתוף", "מעתיקים את התוצאה מהמשחק – והניקוד מתמלא לבד"],
    ["🔥", "ריאקשנים וטראש טוק", "לוחצים על תוצאה של חבר ומגיבים"],
    ["⏳", "מי עוד לא שיחק", "רואים מי חסר היום ושולחים תזכורת לקבוצה"],
    ["⭐", "סיכום שבועי", "Wrapped של השבוע: אלופים, מלך הנפח ומי הבריז"],
    ["🏅", "תגים, גרפים והיכל הבושה", "17 תגים לאסוף, גרף אישי לכל משחק, והתוצאות הכי גרועות 💀"],
    ["🎉", "קונפטי", "כשמסיימים את כל המשחקים או לוקחים מקום ראשון"]
  ];
  $("#sheet").innerHTML = `<div class="wn-head"><img class="logo-big" src="icons/logo.svg" alt=""><div class="wn-v">גרסה חדשה</div><h1 dir="ltr">The Daily Grind 1.2</h1><p class="muted">הנה מה שחדש:</p></div>
    <div class="wn-list">${items.map(([i, t, d]) => `<div class="wn"><span>${i}</span><div><b>${t}</b><div class="muted small">${d}</div></div></div>`).join("")}</div>
    <button class="btn block big" id="wnok">יאללה, בואו נשחק 🚀</button>`;
  $("#modal").classList.remove("hidden");
  $("#wnok").onclick = () => { try { localStorage.setItem("dg_seen", VERSION); } catch {} closeModal(); confetti(); };
}

/* ---------- reactions ---------- */
function reactSummary(rid) {
  const rx = state.reactions.filter(x => x.result_id === rid);
  const nc = state.comments.filter(x => x.result_id === rid).length;
  if (!rx.length) return nc ? `<span class="rx">💬<small>${nc}</small></span>` : "";
  const c = {}; rx.forEach(x => (c[x.emoji] = (c[x.emoji] || 0) + 1));
  return `<span class="rx">${Object.entries(c).map(([e, n]) => `${e}${n > 1 ? `<small>${n}</small>` : ""}`).join("")}${nc ? ` 💬<small>${nc}</small>` : ""}</span>`;
}
async function toggleReact(rid, emoji) {
  if (preview()) return;
  const { error } = await sb.rpc("toggle_reaction", { p_id: state.me.id, p_secret: state.me.secret, p_result: rid, p_emoji: emoji });
  if (error) return toast(errMsg(error), 1);
  await refresh(); openProof(rid);
}

/* ---------- today ---------- */
function gameColor(g) { return { fermi: "#f5c518", krillion: "#38bdf8", cinecode: "#f97316", topbinz: "#ec4899", "topbinz-niche": "#a855f7", eraly: "#eab308", wordle: "#22c55e" }[g.id] || "#7c5cff"; }
function resultRow(r, g) {
  if (r.missed) return `<div class="li missed"><span class="pos">—</span>${who(r.player_id)}<span class="grow"></span><span class="tag">לא העלה · נספר ${fmtScore(g, r.score)}</span></div>`;
  return `<div class="li ${r.player_id === state.me.id ? "me" : ""}" onclick="openProof('${r.id}')">
    <span class="pos p${r.rank}">${r.rank}</span>${who(r.player_id)}${reactSummary(r.id)}<span class="grow"></span>
    ${r.top_pct != null ? `<span class="tag t">${fmtTop(+r.top_pct)}</span>` : ""}
    <span class="score">${fmtScore(g, r.score)}</span></div>`;
}
function viewToday() {
  const t = today(), d = state.viewDate || t, isToday = d === t;
  const dayRes = state.results.filter(r => r.play_date === d);
  const mine = myGames(state.me.id, d);
  const doneIds = new Set(dayRes.filter(r => r.player_id === state.me.id).map(r => r.game_id));
  const done = mine.filter(g => doneIds.has(g.id)).length;
  let h = `<div class="datebar"><button id="dp" aria-label="יום קודם">→</button>
    <div class="d">${niceDate(d)} <span class="muted small">${shortDate(d)}</span></div>
    <button id="dn" ${isToday ? "disabled" : ""} aria-label="יום הבא">←</button></div>`;

  // my progress
  h += `<div class="card progress"><div class="ring" style="--p:${mine.length ? (done / mine.length) * 100 : 0}"><b>${done}/${mine.length}</b></div>
    <div class="grow"><h3>${isToday ? (done === mine.length && mine.length ? "סיימת את כל המשחקים שלך 🎉" : "המשחקים שלך היום") : "המשחקים שלך ב" + niceDate(d)}</h3>
    <div class="chips">${mine.map(g => `<button class="gchip ${doneIds.has(g.id) ? "done" : ""}" style="--c:${gameColor(g)}" onclick="${doneIds.has(g.id) ? "" : `openSubmit('${g.id}','${d}')`}">${esc(g.emoji)} ${esc(g.name)}${doneIds.has(g.id) ? " ✓" : ""}</button>`).join("") || `<a href="#me" class="muted small">בחר משחקים ב"אני"</a>`}</div></div></div>`;

  // who hasn't played (today) / who skipped (past)
  const pending = state.players.map(p => {
    const req = myGames(p.id, d).filter(g => !dayRes.some(r => r.player_id === p.id && r.game_id === g.id));
    return { p, req };
  }).filter(x => x.req.length);
  if (pending.length) {
    h += `<div class="card"><h3>${isToday ? "⏳ מי עוד לא שיחק היום" : "🫥 מי הבריז"}</h3>
      <div class="pend">${pending.map(x => `<a href="#player/${x.p.id}" class="pe"><span class="av">${esc(x.p.avatar)}</span><span class="name">${esc(x.p.name)}</span><span class="miss">${x.req.map(g => esc(g.emoji)).join("")}</span></a>`).join("")}</div>
      ${isToday ? `<button class="btn sec small" style="margin-top:10px" onclick="shareNag()">📣 שלח תזכורת לקבוצה</button>` : `<p class="muted small" style="margin:8px 0 0">משחק ברשימה שלא הועלה נספר כתוצאה הכי גרועה.</p>`}</div>`;
  }

  for (const g of state.games) {
    const list = dayRes.filter(r => r.game_id === g.id).sort((a, b) => a.rank - b.rank);
    const miss = isToday ? [] : state.missed.filter(r => r.play_date === d && r.game_id === g.id);
    const mineR = list.find(r => r.player_id === state.me.id);
    h += `<div class="card game" style="--c:${gameColor(g)}"><div class="game-head"><div class="gi">${esc(g.emoji)}</div>
      <div class="grow"><h3>${esc(g.name)}</h3><div class="muted small">${list.length} שיחקו · ${g.higher_better ? "גבוה = טוב" : "נמוך = טוב"}</div></div>
      <a class="btn small ghost" href="${esc(g.url)}" target="_blank" rel="noopener">שחק ↗</a>
      ${d >= S.addDays(t, -3) ? `<button class="btn small ${mineR ? "sec" : ""}" onclick="openSubmit('${g.id}','${d}')">${mineR ? "ערוך" : "＋ הוסף"}</button>` : ""}</div>`;
    h += list.length || miss.length ? `<div class="list">${list.map(r => resultRow(r, g)).join("")}${miss.map(r => resultRow(r, g)).join("")}</div>` : `<div class="empty">עוד אף אחד</div>`;
    h += `</div>`;
  }
  $("#app").innerHTML = h;
  $("#dp").onclick = () => { state.viewDate = S.addDays(d, -1); render(); };
  $("#dn").onclick = () => { if (d < t) { state.viewDate = S.addDays(d, 1); render(); } };
}
function shareNag() {
  const t = today();
  const lines = state.players.map(p => ({ p, req: myGames(p.id, t).filter(g => !state.results.some(r => r.player_id === p.id && r.game_id === g.id && r.play_date === t)) })).filter(x => x.req.length)
    .map(x => `${x.p.avatar} ${x.p.name}: ${x.req.map(g => g.name).join(", ")}`);
  shareText(`⏳ עוד לא העלו היום:\n${lines.join("\n")}\n\nמשחק שלא יועלה נספר כתוצאה הכי גרועה 😈\n${siteUrl()}`);
}

/* ---------- tables ---------- */
function periodRange(period, offset) {
  const t = today();
  if (period === "day") { const d = S.addDays(t, -offset); return { from: d, to: d, label: niceDate(d) }; }
  if (period === "week") { const f = S.addDays(S.weekStart(t), -7 * offset); const to = S.addDays(f, 6); return { from: f, to, label: `${shortDate(f)} – ${shortDate(to)}` + (offset === 0 ? " · השבוע" : "") }; }
  if (period === "month") {
    const [y, m] = t.split("-").map(Number); const dt = new Date(Date.UTC(y, m - 1 - offset, 1));
    return { from: dt.toISOString().slice(0, 10), to: new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).toISOString().slice(0, 10), label: `${HE_MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` };
  }
  return { from: null, to: null, label: "מאז ומעולם" };
}
function viewTables() {
  const pr = periodRange(state.tPeriod, state.tOffset);
  const g = state.gmap[state.tGame];
  let h = `<h2>טבלאות</h2>
  <div class="tabs">${[["day", "יומי"], ["week", "שבועי"], ["month", "חודשי"], ["all", "כל הזמנים"]].map(([k, v]) => `<button class="chip ${state.tPeriod === k ? "on" : ""}" data-p="${k}">${v}</button>`).join("")}</div>
  <div class="tabs"><button class="chip ${!g ? "on" : ""}" data-g="">📦 כללי (נפח)</button>${state.games.map(x => `<button class="chip ${state.tGame === x.id ? "on" : ""}" data-g="${x.id}">${esc(x.emoji)} ${esc(x.name)}</button>`).join("")}</div>`;
  if (state.tPeriod !== "all") h += `<div class="datebar"><button id="rp">→</button><div class="d">${pr.label}</div><button id="rn" ${state.tOffset === 0 ? "disabled" : ""}>←</button></div>`;
  if (!g) {
    const rows = S.volumeTable(state.results, state.missed, state.players, pr, today());
    h += `<div class="card"><p class="muted small top0">הטבלה הכללית מודדת כמה אתה משחק – לא כמה אתה טוב. מי ששוכח להעלות יורד.</p>`;
    h += rows.length ? podium(rows.slice(0, 3), r => r.results + " תוצאות") + `<table><tr><th>#</th><th class="r">שחקן</th><th>תוצאות</th><th>ימים</th><th>השתתפות</th><th>🔥</th></tr>${rows.map((r, i) => `<tr><td><span class="pos p${i + 1}">${i + 1}</span></td><td class="r"><a href="#player/${r.player_id}" class="row">${who(r.player_id)}</a></td><td><b>${r.results}</b></td><td>${r.days}</td><td>${r.participation == null ? "—" : `<span class="pbar"><i style="width:${r.participation}%"></i></span>${Math.round(r.participation)}%`}</td><td>${r.streak}</td></tr>`).join("")}</table>` : `<div class="empty">אין תוצאות בתקופה הזו</div>`;
    h += `</div>`;
  } else {
    const rows = S.gameTable(state.results, state.missed, g, pr);
    h += `<div class="card game" style="--c:${gameColor(g)}"><p class="muted small top0">ממוצע ${g.higher_better ? "נקודות (גבוה = טוב)" : g.id === "wordle" ? "ניחושים (נמוך = טוב)" : "ציון (נמוך = טוב)"}. יום שלא העלית במשחק שברשימה שלך = התוצאה הכי גרועה (${g.higher_better ? fmtScore(g, g.min_score ?? 0) : g.max_score != null ? fmtScore(g, g.max_score) : "הכי גרוע של אותו יום"}).</p>`;
    h += rows.length ? podium(rows.slice(0, 3), r => fmtScore(g, r.avg)) + `<table><tr><th>#</th><th class="r">שחקן</th><th>ממוצע</th><th>שיחק</th><th>חסר</th><th>שיא</th>${g.has_pct !== false ? "<th>אחוזון</th>" : "<th>🥇</th>"}</tr>${rows.map((r, i) => `<tr><td><span class="pos p${i + 1}">${i + 1}</span></td><td class="r"><a href="#player/${r.player_id}" class="row">${who(r.player_id)}</a></td><td><b>${fmtScore(g, r.avg)}</b></td><td>${r.played}</td><td class="${r.missed ? "bad" : ""}">${r.missed || ""}</td><td>${r.best == null ? "—" : fmtScore(g, r.best)}</td>${g.has_pct !== false ? `<td class="t">${r.avgTop == null ? "—" : fmtTop(r.avgTop)}</td>` : `<td>${r.wins}</td>`}</tr>`).join("")}</table>` : `<div class="empty">אין תוצאות בתקופה הזו</div>`;
    h += `</div>`;
  }
  $("#app").innerHTML = h;
  $$("[data-p]").forEach(b => b.onclick = () => { state.tPeriod = b.dataset.p; state.tOffset = 0; render(); });
  $$("[data-g]").forEach(b => b.onclick = () => { state.tGame = b.dataset.g; render(); });
  if ($("#rp")) { $("#rp").onclick = () => { state.tOffset++; render(); }; $("#rn").onclick = () => { if (state.tOffset > 0) { state.tOffset--; render(); } }; }
}
function podium(rows, val) {
  if (rows.length < 2) return "";
  const order = [rows[1], rows[0], rows[2]].filter(Boolean);
  return `<div class="podium">${order.map(r => { const i = rows.indexOf(r); return `<a href="#player/${r.player_id}" class="pod p${i + 1}"><span class="pav">${esc(P(r.player_id).avatar)}</span><span class="pn">${esc(P(r.player_id).name)}</span><span class="pv">${val(r)}</span><span class="pstep">${i + 1}</span></a>`; }).join("")}</div>`;
}

/* ---------- wrapped ---------- */
function viewWrapped() {
  const ws = S.addDays(S.weekStart(today()), -7 * state.wOffset);
  const w = S.wrapped(ws, state.results, state.missed, state.games, state.players, state.reactions);
  let h = `<div class="datebar"><button id="wp">→</button><div class="d">${state.wOffset === 0 ? "השבוע עד עכשיו" : "סיכום שבוע"} · ${shortDate(w.from)} – ${shortDate(w.to)}</div><button id="wn" ${state.wOffset === 0 ? "disabled" : ""}>←</button></div>`;
  if (w.empty) h += `<div class="card empty">אין תוצאות בשבוע הזה</div>`;
  else {
    h += `<div class="wr-hero"><div class="small">THE DAILY GRIND · WRAPPED</div><div class="wr-big">${w.total}</div><div>תוצאות הועלו השבוע</div></div>`;
    h += `<div class="wr-grid">${w.cards.map((c, i) => `<a href="#player/${c.pid}" class="wr c${i % 6}"><div class="wr-ic">${esc(c.ic)}</div><div class="wr-t">${esc(c.title)}</div><div class="wr-who">${esc(P(c.pid).avatar)} ${esc(P(c.pid).name)}</div><div class="wr-v">${esc(c.value)}</div>${c.sub ? `<div class="wr-s">${esc(c.sub)}</div>` : ""}</a>`).join("")}</div>`;
    h += `<button class="btn block big wa" id="share">שתף בוואטסאפ</button>`;
  }
  $("#app").innerHTML = h;
  $("#wp").onclick = () => { state.wOffset++; render(); };
  $("#wn").onclick = () => { if (state.wOffset > 0) { state.wOffset--; render(); } };
  if ($("#share")) $("#share").onclick = () => shareText(`🏆 סיכום שבוע ${shortDate(w.from)}–${shortDate(w.to)} ב-The Daily Grind\n\n${w.cards.map(c => `${c.ic} ${c.title}: ${P(c.pid).name} (${c.value})`).join("\n")}\n\n${siteUrl()}#wrapped`);
}

/* ---------- records ---------- */
function viewRecords() {
  const rec = S.records(state.results, state.games, state.players, today());
  const names = x => (x ? (x.tied || [x.pid]).slice(0, 3).map(id => `${esc(P(id).avatar)} ${esc(P(id).name)}`).join(", ") + ((x.tied || []).length > 3 ? ` +${x.tied.length - 3}` : "") : "—");
  let h = `<h2>שיאים</h2><div class="card"><h3>שיאים כלליים</h3>`;
  for (const [ic, title, x, key, unit] of rec.overall) h += `<div class="rec"><div class="ic">${ic}</div><div class="grow"><div>${title}</div><div class="muted small">${names(x)}</div></div><div class="score">${x ? x[key] + " " + unit : "—"}</div></div>`;
  h += `</div>`;
  const shame = state.games.map(g => {
    let w = null; for (const r of state.results) if (r.game_id === g.id && (!w || S.isBetter(g, +w.score, +r.score))) w = r;
    return { g, w };
  }).filter(x => x.w);
  const missBy = {}; state.missed.forEach(r => (missBy[r.player_id] = (missBy[r.player_id] || 0) + 1));
  const mm = Object.entries(missBy).sort((a, b) => b[1] - a[1])[0];
  if (shame.length || mm) {
    h += `<div class="card shame"><h3>💀 היכל הבושה</h3>`;
    if (mm) h += `<div class="rec"><div class="ic">🫥</div><div class="grow"><div>הכי הרבה הברזות</div><div class="muted small">${esc(P(mm[0]).avatar)} ${esc(P(mm[0]).name)}</div></div><div class="score">${mm[1]}</div></div>`;
    h += shame.map(({ g, w }) => `<div class="rec" onclick="openProof('${w.id}')"><div class="ic">${esc(g.emoji)}</div><div class="grow"><div>התוצאה הכי גרועה ב-${esc(g.name)}</div><div class="muted small">${esc(P(w.player_id).avatar)} ${esc(P(w.player_id).name)} · ${shortDate(w.play_date)}</div></div><div class="score bad">${fmtScore(g, w.score)}</div></div>`).join("");
    h += `</div>`;
  }
  for (const pg of rec.perGame) {
    const g = pg.game;
    h += `<div class="card game" style="--c:${gameColor(g)}"><div class="game-head"><div class="gi">${esc(g.emoji)}</div><h3>${esc(g.name)}</h3></div>`;
    if (pg.empty) { h += `<div class="empty">עוד אין תוצאות</div></div>`; continue; }
    const b = pg.bestScore;
    const items = [
      ["🎯", "התוצאה הכי טובה", `${esc(P(b.player_id).avatar)} ${esc(P(b.player_id).name)} · ${shortDate(b.play_date)}`, fmtScore(g, b.score), `onclick="openProof('${b.id}')"`],
      ["🔥", "הסטריק הכי ארוך", names(pg.longestStreak), pg.longestStreak ? pg.longestStreak.best + " ימים" : "—"],
      ["📆", "הכי הרבה ימים", names(pg.mostDays), pg.mostDays ? pg.mostDays.days + " ימים" : "—"],
      ["🥇", "הכי הרבה מקומות ראשונים", names(pg.mostWins), pg.mostWins ? pg.mostWins.wins : "—"]
    ];
    if (g.has_pct !== false) items.push(["📈", "האחוזון הממוצע הכי טוב (מינ׳ 5)", names(pg.bestTop), pg.bestTop ? fmtTop(100 - pg.bestTop.topInv) : "—"]);
    for (const [ic, tt, w, v, ex] of items) h += `<div class="rec" ${ex || ""}><div class="ic">${ic}</div><div class="grow"><div>${tt}</div><div class="muted small">${w}</div></div><div class="score">${v}</div></div>`;
    h += `</div>`;
  }
  $("#app").innerHTML = h;
}

/* ---------- players ---------- */
function viewPlayers() { state.tGame = ""; location.hash = "#tables"; }
function spark(series) {
  const pts = series.map((s, i) => [i, s]).filter(x => x[1] != null);
  if (pts.length < 2) return `<div class="muted small">אין מספיק נתונים לגרף</div>`;
  const W = 300, H = 60, n = series.length - 1;
  const xy = ([i, v]) => [W - (i / n) * W, H - 4 - (v / 100) * (H - 8)];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${pts.map((p, k) => (k ? "L" : "M") + xy(p).map(x => x.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="var(--acc2)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
function viewPlayer(id) {
  const p = state.pmap[id]; if (!p) { location.hash = "#tables"; return; }
  const t = today(); const s = S.playerStats(id, state.results, state.missed, state.games, t);
  const list = myGames(id, t);
  let h = `<div class="profile"><div class="pav-big">${esc(p.avatar)}</div><h2>${esc(p.name)}</h2>
    <div class="chips center">${list.map(g => `<span class="gchip" style="--c:${gameColor(g)}">${esc(g.emoji)} ${esc(g.name)}</span>`).join("")}</div></div>
  <div class="grid3">
    <div class="stat"><b>${s.participation == null ? "—" : Math.round(s.participation) + "%"}</b><span>השתתפות</span></div>
    <div class="stat"><b>🔥 ${s.streak}</b><span>סטריק (שיא ${s.bestStreak})</span></div>
    <div class="stat"><b>${s.entries}</b><span>תוצאות</span></div>
    <div class="stat"><b>${s.wins}</b><span>מקום ראשון</span></div>
    <div class="stat"><b>${s.days}</b><span>ימי משחק</span></div>
    <div class="stat"><b class="${s.missed ? "bad" : ""}">${s.missed}</b><span>הברזות</span></div>
  </div>
  <div class="card"><h3>לפי משחק</h3><table><tr><th class="r">משחק</th><th>ממוצע</th><th>שיא</th><th>אחוזון</th><th>🥇</th><th>🔥</th></tr>
  ${s.per.filter(x => x.count || x.missed).map(x => `<tr><td class="r">${esc(x.game.emoji)} ${esc(x.game.name)}<div class="muted small">${x.count} שיחק${x.missed ? ` · <span class="bad">${x.missed} חסר</span>` : ""}</div></td><td><b>${fmtScore(x.game, x.avg)}</b></td><td>${x.best ? fmtScore(x.game, x.best.score) : "—"}</td><td class="t">${x.avgTop == null ? "—" : fmtTop(x.avgTop)}</td><td>${x.wins}</td><td>${x.streak}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">אין עדיין</td></tr>`}
  </table></div>`;
  const bd = badges(id, s);
  h += `<div class="card"><h3>🏅 תגים <span class="muted small">${bd.filter(b => b.got).length}/${bd.length}</span></h3><div class="badges">${bd.map(b => `<div class="bd ${b.got ? "got" : ""}" title="${esc(b.desc)}"><span>${b.ic}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`).join("")}</div></div>`;
  const played = s.per.filter(x => x.count >= 2);
  if (played.length) {
    const gsel = state.graphGame && played.some(x => x.game.id === state.graphGame) ? state.graphGame : played[0].game.id;
    h += `<div class="card"><h3>📈 הגרף שלי</h3><div class="chips scroll">${played.map(x => `<button class="gchip ${x.game.id === gsel ? "sel" : ""}" style="--c:${gameColor(x.game)}" onclick="state.graphGame='${x.game.id}';render()">${esc(x.game.emoji)} ${esc(x.game.name)}</button>`).join("")}</div>${scoreGraph(id, state.gmap[gsel])}</div>`;
  }
  const start = S.addDays(S.weekStart(t), -21);
  h += `<div class="card"><h3>4 שבועות אחרונים</h3><div class="cal">${["א","ב","ג","ד","ה","ו","ש"].map(d => `<div class="hd">${d}</div>`).join("")}`;
  for (let i = 0; i < 28; i++) {
    const d = S.addDays(start, i), c = s.mine.filter(r => r.play_date === d).length, m = state.missed.filter(r => r.player_id === id && r.play_date === d).length;
    h += `<div class="${d > t ? "fut" : ""} ${m && !c ? "mz" : ""}" title="${d}" style="${c ? `background:rgba(124,92,255,${0.25 + 0.75 * Math.min(1, c / Math.max(1, list.length))})` : ""}">${c || (m ? "✕" : "")}</div>`;
  }
  h += `</div></div>`;
  if (id !== state.me.id) {
    const hh = S.headToHead(state.me.id, id, state.results);
    h += `<div class="card"><h3>⚔️ אתה מול ${esc(p.name)}</h3><div class="grid3"><div class="stat"><b class="good">${hh.a}</b><span>ניצחת</span></div><div class="stat"><b>${hh.ties}</b><span>תיקו</span></div><div class="stat"><b class="bad">${hh.b}</b><span>הפסדת</span></div></div></div>`;
  }
  const recent = [...s.mine].sort((a, b) => b.play_date.localeCompare(a.play_date)).slice(0, 15);
  h += `<div class="card"><h3>תוצאות אחרונות</h3><div class="list">${recent.map(r => { const g = state.gmap[r.game_id]; return `<div class="li" onclick="openProof('${r.id}')"><span class="av">${esc(g?.emoji)}</span><span class="name">${esc(g?.name)} <span class="muted small">${shortDate(r.play_date)}</span></span>${reactSummary(r.id)}<span class="grow"></span>${r.top_pct != null ? `<span class="tag t">${fmtTop(+r.top_pct)}</span>` : ""}<span class="score">${fmtScore(g, r.score)}</span></div>`; }).join("") || `<div class="empty">אין עדיין</div>`}</div></div>`;
  $("#app").innerHTML = h;
}

/* ---------- me ---------- */
function viewMe() {
  const me = state.me; let av = me.avatar;
  const mine = state.results.filter(r => r.player_id === me.id).sort((a, b) => b.play_date.localeCompare(a.play_date));
  const sel = new Set(myGames(me.id).map(g => g.id));
  $("#app").innerHTML = `<h2>הפרופיל שלי</h2>
  <div class="card"><h3>🎮 המשחקים שלי</h3><p class="muted small top0">משחק ברשימה שלא העלית עד סוף היום = נספר כתוצאה הכי גרועה. על משחק שהוספת, העונש מתחיל ממחר.</p>
    <div id="gpk">${gamePicker(sel)}</div><div style="height:10px"></div><button class="btn block" id="saveg">שמור משחקים</button></div>
  <div class="card"><label class="top0">שם</label><input id="nm" value="${esc(me.name)}" maxlength="20">
    <label>אווטאר</label><div class="avatars" id="avs">${AVATARS.map(a => `<button data-a="${a}" class="${a === av ? "on" : ""}">${a}</button>`).join("")}</div>
    <div style="height:10px"></div><button class="btn sec block" id="save">שמור פרופיל</button></div>
  <div class="card"><h3>📱 התקנה במסך הבית</h3><ol class="howto"><li>פתח את האתר ב-Chrome</li><li>לחץ על ⋮ למעלה</li><li>בחר "הוספה למסך הבית"</li></ol>
    <p class="muted small">באייפון: Safari ← כפתור שיתוף ← "הוסף למסך הבית".</p><button class="btn sec block hidden" id="install">התקן עכשיו</button></div>
  <div class="card"><h3>🔑 קוד העברה</h3><p class="muted small top0">להתחברות ממכשיר אחר. אל תשתף אותו.</p>
    <div class="code hidden" id="cd">${esc(me.secret)}</div><div class="row"><button class="btn sec grow" id="show">הצג</button><button class="btn sec grow" id="copy">העתק</button></div></div>
  <div class="card"><h3>התוצאות שלי (${mine.length})</h3><div class="list">${mine.slice(0, 60).map(r => `<div class="li"><span class="av">${esc(state.gmap[r.game_id]?.emoji)}</span><span class="name">${esc(state.gmap[r.game_id]?.name)} <span class="muted small">${shortDate(r.play_date)}</span></span><span class="grow"></span><span class="score">${fmtScore(state.gmap[r.game_id], r.score)}</span><button class="btn small danger" data-del="${r.id}">מחק</button></div>`).join("") || `<div class="empty">אין עדיין</div>`}</div></div>
  <button class="btn ghost block" id="out">התנתק מהמכשיר</button>`;
  bindPicker($("#gpk"));
  $("#avs").onclick = e => { const b = e.target.closest("button"); if (!b) return; av = b.dataset.a; $$("#avs button").forEach(x => x.classList.toggle("on", x === b)); };
  $("#saveg").onclick = async () => {
    const gl = pickerValue($("#gpk")); if (!gl.length) return toast("בחר לפחות משחק אחד", 1);
    if (preview()) return;
    const { error } = await sb.rpc("set_my_games", { p_id: me.id, p_secret: me.secret, p_games: gl });
    if (error) return toast(errMsg(error), 1); await refresh(); toast("נשמר ✓");
  };
  $("#save").onclick = async () => {
    if (preview()) return;
    const { data, error } = await sb.rpc("update_profile", { p_id: me.id, p_secret: me.secret, p_name: $("#nm").value, p_avatar: av });
    if (error) return toast(errMsg(error), 1); saveMe(data); await refresh(); toast("נשמר ✓");
  };
  $("#show").onclick = () => $("#cd").classList.toggle("hidden");
  $("#copy").onclick = async () => { try { await navigator.clipboard.writeText(me.secret); toast("הועתק"); } catch { $("#cd").classList.remove("hidden"); } };
  $("#out").onclick = () => { if (confirm("להתנתק? בלי קוד ההעברה לא תוכל לחזור למשתמש.")) { localStorage.removeItem("dg_me"); state.me = null; render(); } };
  $$("[data-del]").forEach(b => b.onclick = async () => {
    if (!confirm("למחוק את התוצאה?") || preview()) return;
    const { error } = await sb.rpc("delete_result", { p_id: me.id, p_secret: me.secret, p_result: b.dataset.del });
    if (error) return toast(errMsg(error), 1); await refresh(); toast("נמחק");
  });
  if (deferredInstall) { $("#install").classList.remove("hidden"); $("#install").onclick = () => deferredInstall.prompt(); }
}

/* ---------- submit ---------- */
async function compress(file) {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const max = 1500, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    return (await new Promise(r => c.toBlob(r, "image/jpeg", 0.72))) || file;
  } catch { return file; }
}
function openSubmit(gameId, date) {
  const t = today();
  const mine = myGames();
  const ordered = [...mine, ...state.games.filter(g => !mine.includes(g))];
  let g = gameId || (ordered.find(x => !state.results.some(r => r.player_id === state.me.id && r.game_id === x.id && r.play_date === t)) || ordered[0]).id;
  let d = date || t, file = null, pmode = "top", pre = { score: null, top: null };
  const dates = [0, 1, 2, 3].map(i => S.addDays(t, -i));
  const draw = () => {
    const G = state.gmap[g];
    const ex = state.results.find(r => r.player_id === state.me.id && r.game_id === g && r.play_date === d);
    const scoreVal = pre.score ?? (ex ? +ex.score : "");
    const topVal = pre.top != null ? (pmode === "top" ? pre.top : 100 - pre.top) : ex && ex.top_pct != null ? (pmode === "top" ? +ex.top_pct : 100 - ex.top_pct) : "";
    $("#sheet").innerHTML = `
      <div class="sheet-h"><h3>הוספת תוצאה</h3><button class="x" onclick="closeModal()">✕</button></div>
      <div class="chips scroll">${ordered.map(x => { const done = state.results.some(r => r.player_id === state.me.id && r.game_id === x.id && r.play_date === d); return `<button class="gchip ${x.id === g ? "sel" : ""} ${done ? "done" : ""}" style="--c:${gameColor(x)}" data-sg="${x.id}">${esc(x.emoji)} ${esc(x.name)}${done ? " ✓" : ""}</button>`; }).join("")}</div>
      <div class="chips" style="margin-top:8px">${dates.map(x => `<button class="chip ${x === d ? "on" : ""}" data-sd="${x}">${niceDate(x)}</button>`).join("")}</div>
      <button class="paste" id="pst">📋 הדבק את טקסט השיתוף מהמשחק<small>לוחצים "Share / Copy" במשחק, ואז כאן – הניקוד יתמלא לבד</small></button>
      <textarea id="ptx" class="hidden" rows="3" placeholder="הדבק כאן את הטקסט"></textarea>
      <div class="two"><div><label>${esc(G.score_label)}</label>
        ${G.id === "wordle" ? `<div class="chips">${[1,2,3,4,5,6,7].map(n => `<button class="chip ${+scoreVal === n ? "on" : ""}" data-w="${n}">${n === 7 ? "X" : n}</button>`).join("")}</div><input id="sc" type="hidden" value="${scoreVal}">`
        : `<input id="sc" type="number" inputmode="decimal" step="${G.decimals ? Math.pow(10, -G.decimals) : 1}" value="${scoreVal}" placeholder="${G.higher_better ? "למשל 420" : "למשל 1.85"}">`}
        ${G.hint ? `<div class="muted small">${esc(G.hint)}</div>` : ""}</div>
      ${G.has_pct !== false ? `<div><label>אחוזון מהמשחק</label><div class="seg"><button class="${pmode === "top" ? "on" : ""}" data-pm="top">Top X%</button><button class="${pmode === "better" ? "on" : ""}" data-pm="better">Better than</button></div>
        <input id="pc" type="number" inputmode="decimal" step="0.1" min="0" max="100" value="${topVal}" placeholder="${pmode === "top" ? "8" : "92"}"></div>` : ""}</div>
      <label>צילום מסך (חובה)</label>
      <label class="drop" for="fl">${file || ex ? `<img id="pv" src="${file ? URL.createObjectURL(file) : esc(ex.proof_url)}">` : "📸 בחר צילום מסך"}</label>
      <input id="fl" type="file" accept="image/*" class="hidden">
      <button class="btn block big" id="send">${ex ? "עדכן תוצאה" : "שלח תוצאה"}</button>
      <a class="link center" href="${esc(G.url)}" target="_blank" rel="noopener">עוד לא שיחקת? פתח את ${esc(G.name)} ↗</a>`;
    $(".gchip.sel")?.scrollIntoView({ inline: "center", block: "nearest" });
    $$("[data-sg]").forEach(b => b.onclick = () => { g = b.dataset.sg; file = null; pre = { score: null, top: null }; draw(); });
    $$("[data-sd]").forEach(b => b.onclick = () => { d = b.dataset.sd; draw(); });
    $$("[data-pm]").forEach(b => b.onclick = () => { pmode = b.dataset.pm; draw(); });
    $$("[data-w]").forEach(b => b.onclick = () => { pre.score = +b.dataset.w; draw(); });
    $("#fl").onchange = e => { file = e.target.files[0] || null; draw(); };
    const applyText = txt => {
      const r = window.parseShare(txt, G);
      if (r.score == null && r.top == null) { toast("לא הצלחתי לקרוא – תכתוב ידנית", 1); return; }
      pre = { score: r.score ?? pre.score, top: r.top ?? pre.top }; draw();
      toast("מילאתי ✓ תבדוק שזה נכון");
    };
    $("#pst").onclick = async () => {
      try { const txt = await navigator.clipboard.readText(); if (txt) return applyText(txt); } catch {}
      $("#ptx").classList.remove("hidden"); $("#ptx").focus();
    };
    $("#ptx").oninput = e => { if (e.target.value.trim().length > 3) applyText(e.target.value); };
    $("#send").onclick = async () => {
      const v = String($("#sc").value).trim().replace(",", ".");
      if (v === "" || isNaN(+v)) return toast("הכנס ניקוד", 1);
      const score = +v;
      if (G.min_score != null && score < +G.min_score) return toast(`מינימום ${G.min_score}`, 1);
      if (G.max_score != null && score > +G.max_score) return toast(`מקסימום ${G.max_score}`, 1);
      let top = null;
      if (G.has_pct !== false) {
        const pv = $("#pc").value.trim().replace(",", ".").replace("%", "");
        if (pv === "" || isNaN(+pv) || +pv < 0 || +pv > 100) return toast("הכנס אחוזון מהמשחק (0–100)", 1);
        top = pmode === "top" ? +pv : 100 - +pv;
      }
      if (!file && !ex) return toast("חייב לצרף צילום מסך 📸", 1);
      if (preview()) return;
      const btn = $("#send"); btn.disabled = true; btn.textContent = "שולח…";
      try {
        let url = ex?.proof_url;
        if (file) {
          const blob = await compress(file);
          const path = `${state.me.id}/${d}_${g}_${Date.now()}.jpg`;
          const up = await sb.storage.from("proofs").upload(path, blob, { contentType: blob.type || "image/jpeg" });
          if (up.error) throw up.error;
          url = sb.storage.from("proofs").getPublicUrl(path).data.publicUrl;
        }
        const { error } = await sb.rpc("submit_result", { p_id: state.me.id, p_secret: state.me.secret, p_game: g, p_date: d, p_score: score, p_proof: url, p_top_pct: top, p_note: null });
        if (error) throw error;
        closeModal(); await refresh();
        const m = state.results.find(r => r.player_id === state.me.id && r.game_id === g && r.play_date === d);
        toast(m && m.n > 1 ? `נשמר ✓ מקום ${m.rank} מתוך ${m.n}` : "נשמר ✓");
        const mineToday = myGames(state.me.id, d);
        const allDone = mineToday.length && mineToday.every(x => state.results.some(r => r.player_id === state.me.id && r.game_id === x.id && r.play_date === d));
        if ((m && m.n > 1 && m.rank === 1) || allDone) confetti();
        if (allDone) setTimeout(() => toast("סיימת את כל המשחקים שלך 🎉"), 1500);
      } catch (e) { toast(errMsg(e), 1); btn.disabled = false; btn.textContent = "נסה שוב"; }
    };
  };
  $("#modal").classList.remove("hidden"); draw();
}
function openProof(id) {
  const r = state.results.find(x => x.id === id); if (!r) return;
  const g = state.gmap[r.game_id];
  const mineRx = new Set(state.reactions.filter(x => x.result_id === id && x.player_id === state.me.id).map(x => x.emoji));
  const all = state.reactions.filter(x => x.result_id === id);
  $("#sheet").innerHTML = `<div class="sheet-h"><h3>${esc(P(r.player_id).avatar)} ${esc(P(r.player_id).name)} · ${esc(g?.name)}</h3><button class="x" onclick="closeModal()">✕</button></div>
    <div class="proof-top"><div class="score big">${fmtScore(g, r.score)}</div><div class="muted small">${niceDate(r.play_date)}${r.top_pct != null ? " · " + fmtTop(+r.top_pct) + " בעולם" : ""}${r.n > 1 ? ` · מקום ${r.rank}/${r.n} בחברים` : ""}</div></div>
    <div class="reacts">${REACTS.map(e => { const n = all.filter(x => x.emoji === e).length; return `<button class="${mineRx.has(e) ? "on" : ""}" onclick="toggleReact('${id}','${e}')">${e}${n ? `<small>${n}</small>` : ""}</button>`; }).join("")}</div>
    ${all.length ? `<div class="muted small rx-who">${all.map(x => `${x.emoji} ${esc(P(x.player_id).name)}`).join(" · ")}</div>` : ""}
    <div class="comments">${state.comments.filter(c => c.result_id === id).map(c => `<div class="cm"><span class="av">${esc(P(c.player_id).avatar)}</span><div class="grow"><b>${esc(P(c.player_id).name)}</b> <span class="muted small">${timeAgo(c.created_at)}</span><div>${esc(c.body)}</div></div>${c.player_id === state.me.id ? `<button class="x sm" onclick="delComment('${c.id}','${id}')">✕</button>` : ""}</div>`).join("")}
      <div class="cm-new"><input id="cmt" maxlength="200" placeholder="${r.player_id === state.me.id ? "תגיב…" : "טראש טוק 😈"}"><button class="btn small" id="cmsend">שלח</button></div></div>
    <img class="full" src="${esc(r.proof_url)}" alt="צילום מסך">`;
  $("#modal").classList.remove("hidden");
  const send = async () => {
    const body = $("#cmt").value.trim(); if (!body) return;
    if (preview()) return;
    $("#cmsend").disabled = true;
    const { error } = await sb.rpc("add_comment", { p_id: state.me.id, p_secret: state.me.secret, p_result: id, p_body: body });
    if (error) { $("#cmsend").disabled = false; return toast(errMsg(error), 1); }
    await refresh(); openProof(id);
  };
  $("#cmsend").onclick = send;
  $("#cmt").onkeydown = e => { if (e.key === "Enter") send(); };
}
async function delComment(cid, rid) {
  if (!confirm("למחוק את התגובה?") || preview()) return;
  const { error } = await sb.rpc("delete_comment", { p_id: state.me.id, p_secret: state.me.secret, p_comment: cid });
  if (error) return toast(errMsg(error), 1);
  await refresh(); openProof(rid);
}
function timeAgo(ts) {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return "עכשיו"; if (m < 60) return `לפני ${m} ד׳`; const h = Math.round(m / 60); if (h < 24) return `לפני ${h} ש׳`; return `לפני ${Math.round(h / 24)} ימים`;
}
function closeModal() { $("#modal").classList.add("hidden"); $("#sheet").innerHTML = ""; }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
$("#fab").onclick = () => openSubmit();
const siteUrl = () => location.origin + location.pathname;
async function shareText(text) {
  try {
    if (navigator.share) return await navigator.share({ text });
  } catch { return; }
  window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
}

/* ---------- graph ---------- */
function scoreGraph(pid, g) {
  const pts = state.results.filter(r => r.player_id === pid && r.game_id === g.id).sort((a, b) => a.play_date.localeCompare(b.play_date)).slice(-30);
  if (pts.length < 2) return `<div class="muted small">צריך לפחות 2 תוצאות</div>`;
  const vals = pts.map(r => +r.score);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (lo === hi) { lo -= 1; hi += 1; }
  const W = 320, H = 140, pad = 18, n = pts.length - 1;
  const x = i => W - pad - (i / n) * (W - 2 * pad);                 // RTL: newest on the left
  const y = v => { const k = (v - lo) / (hi - lo); return pad + (g.higher_better ? 1 - k : k) * (H - 2 * pad); }; // up = better
  const avgV = vals.reduce((s, v) => s + v, 0) / vals.length;
  const path = pts.map((r, i) => (i ? "L" : "M") + x(i).toFixed(1) + "," + y(+r.score).toFixed(1)).join(" ");
  const half = Math.floor(vals.length / 2);
  const a1 = vals.slice(0, half).reduce((s, v) => s + v, 0) / Math.max(1, half), a2 = vals.slice(half).reduce((s, v) => s + v, 0) / Math.max(1, vals.length - half);
  const improving = g.higher_better ? a2 > a1 : a2 < a1;
  return `<svg class="graph" viewBox="0 0 ${W} ${H}">
    <line x1="${pad}" x2="${W - pad}" y1="${y(avgV)}" y2="${y(avgV)}" class="gavg"/>
    <path d="${path}" class="gline" style="stroke:${gameColor(g)}"/>
    ${pts.map((r, i) => `<circle cx="${x(i)}" cy="${y(+r.score)}" r="3.5" style="fill:${gameColor(g)}"/>`).join("")}
    <text x="${W - pad}" y="${H - 3}" class="gt" text-anchor="end">${shortDate(pts[0].play_date)}</text>
    <text x="${pad}" y="${H - 3}" class="gt">${shortDate(pts[pts.length - 1].play_date)}</text>
  </svg>
  <div class="row small"><span class="muted">ממוצע ${fmtScore(g, avgV)} · שיא ${fmtScore(g, g.higher_better ? Math.max(...vals) : Math.min(...vals))}</span><span class="grow"></span><b class="${improving ? "good" : "bad"}">${improving ? "📈 משתפר" : "📉 יורד"}</b></div>`;
}

/* ---------- badges ---------- */
function badges(pid, s) {
  const mine = s.mine;
  const g = id => mine.filter(r => r.game_id === id);
  const byDay = {}; mine.forEach(r => (byDay[r.play_date] ||= []).push(r));
  const fullDay = Object.entries(byDay).some(([d, l]) => { const req = myGames(pid, d); return req.length >= 3 && req.every(x => l.some(r => r.game_id === x.id)); });
  // weekly champion in any game (finished weeks)
  let weekChamp = false;
  const ws0 = S.weekStart(today());
  for (let k = 1; k <= 12 && !weekChamp; k++) {
    const from = S.addDays(ws0, -7 * k), to = S.addDays(from, 6);
    for (const gm of state.games) { const t = S.gameTable(state.results, state.missed, gm, { from, to }).filter(r => r.played >= 2); if (t.length >= 2 && t[0].player_id === pid) { weekChamp = true; break; } }
  }
  const early = mine.some(r => { const h = +new Intl.DateTimeFormat("en-US", { timeZone: C.TZ, hour: "numeric", hour12: false }).format(new Date(r.created_at)); return h >= 0 && h < 8; });
  const commentsWritten = state.comments.filter(c => c.player_id === pid).length;
  return [
    { ic: "🎬", name: "התחלה", desc: "תוצאה ראשונה", got: mine.length >= 1 },
    { ic: "🔥", name: "על האש", desc: "סטריק 7 ימים", got: s.bestStreak >= 7 },
    { ic: "☄️", name: "בלתי עציר", desc: "סטריק 30 ימים", got: s.bestStreak >= 30 },
    { ic: "📦", name: "מכונה", desc: "100 תוצאות", got: mine.length >= 100 },
    { ic: "🥇", name: "אלוף היום", desc: "מקום ראשון במשחק", got: s.wins >= 1 },
    { ic: "🏆", name: "אספן", desc: "10 מקומות ראשונים", got: s.wins >= 10 },
    { ic: "👑", name: "אלוף השבוע", desc: "ראשון בטבלה שבועית", got: weekChamp },
    { ic: "🎯", name: "אחוזון 1", desc: "טופ 1% בעולם", got: mine.some(r => r.top_pct != null && +r.top_pct <= 1) },
    { ic: "🧩", name: "יום מלא", desc: "כל המשחקים שלך ביום (3+)", got: fullDay },
    { ic: "💯", name: "יום מושלם", desc: "ראשון בכל מה ששיחק (2+)", got: Object.values(byDay).some(l => l.length >= 2 && l.every(r => r.win)) },
    { ic: "🟩", name: "גאון מילים", desc: "Wordle ב-2 ניחושים", got: g("wordle").some(r => +r.score <= 2) },
    { ic: "🔢", name: "פרמי", desc: "Fermi מתחת ל-1.5×", got: g("fermi").some(r => +r.score < 1.5) },
    { ic: "🏛️", name: "היסטוריון", desc: "Eraly מעל 600", got: g("eraly").some(r => +r.score >= 600) },
    { ic: "⚽", name: "טופ בינז", desc: "Top Binz מעל 500", got: [...g("topbinz"), ...g("topbinz-niche")].some(r => +r.score >= 500) },
    { ic: "🌅", name: "ציפור מוקדמת", desc: "העלה תוצאה לפני 8:00", got: early },
    { ic: "🗣️", name: "טראש טוקר", desc: "10 תגובות", got: commentsWritten >= 10 },
    { ic: "😇", name: "אפס הברזות", desc: "שבועיים בלי להבריז", got: s.days >= 14 && !state.missed.some(r => r.player_id === pid && r.play_date >= S.addDays(today(), -14)) }
  ];
}

/* ---------- confetti ---------- */
function confetti() {
  const c = document.createElement("canvas"); c.className = "confetti"; document.body.appendChild(c);
  const ctx = c.getContext("2d"); c.width = innerWidth; c.height = innerHeight;
  const cols = ["#7c5cff", "#2ee6b0", "#ffcf4a", "#ff6b81", "#38bdf8"];
  const ps = Array.from({ length: 140 }, () => ({ x: c.width / 2, y: c.height * 0.35, vx: (Math.random() - 0.5) * 14, vy: Math.random() * -14 - 4, s: 4 + Math.random() * 6, c: cols[Math.floor(Math.random() * 5)], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 }));
  let f = 0;
  (function tick() {
    ctx.clearRect(0, 0, c.width, c.height);
    ps.forEach(p => { p.vy += 0.4; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
    if (++f < 150) requestAnimationFrame(tick); else c.remove();
  })();
}

/* ---------- theme ---------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = t === "light" ? "#f4f5fb" : "#0b0d1a";
  const b = $("#theme"); if (b) b.textContent = t === "light" ? "🌙" : "☀️";
}
function toggleTheme() {
  const t = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  try { localStorage.setItem("dg_theme", t); } catch {}
  applyTheme(t);
}
(() => { let t = null; try { t = localStorage.getItem("dg_theme"); } catch {} applyTheme(t || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")); })();

/* ---------- boot ---------- */
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; });
window.addEventListener("error", e => toast("שגיאה: " + (e.message || e), 1));
window.addEventListener("unhandledrejection", e => toast("שגיאה: " + (e.reason?.message || e.reason), 1));
document.querySelector("#nav").innerHTML = [["today", "היום"], ["tables", "טבלאות"], ["wrapped", "סיכום"], ["records", "שיאים"], ["me", "אני"]].map(([r, l]) => `<a href="#${r}" data-r="${r}">${ICON[r]}<span>${l}</span></a>`).join("");
async function refresh() {
  try { await loadAll(); render(); }
  catch (e) { console.error(e); if (!state.loaded) $("#app").innerHTML = `<div class="loading">שגיאה בטעינה. בדוק אינטרנט ונסה שוב.<br><br><button class="btn" onclick="refresh()">נסה שוב</button></div>`; else toast("שגיאה בטעינה", 1); }
}
state.me = loadMe();
refresh();
document.addEventListener("visibilitychange", () => { if (!document.hidden && $("#modal").classList.contains("hidden")) refresh(); });
setInterval(() => { if (!document.hidden && $("#modal").classList.contains("hidden")) refresh(); }, 90000);
if ("serviceWorker" in navigator && !C.PREVIEW) navigator.serviceWorker.register("sw.js").catch(() => {});
