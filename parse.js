// Read score + percentile from a game's share text (best effort; user checks the result)
(function (root) {
  function parseShare(text, game) {
    const t = String(text || "").replace(/ /g, " ");
    const out = { score: null, top: null };
    let m;
    if ((m = t.match(/top\s*(\d+(?:\.\d+)?)\s*%/i))) out.top = +m[1];
    else if ((m = t.match(/(?:better than|beat|beats|ahead of)\s*(\d+(?:\.\d+)?)\s*%/i))) out.top = Math.max(0, 100 - +m[1]);

    if (game.id === "wordle") {
      if ((m = t.match(/wordle[^\n]*?\b([1-6xX])\s*\/\s*6/i))) out.score = /x/i.test(m[1]) ? 7 : +m[1];
      return out;
    }
    if (game.id === "fermi") {
      if ((m = t.match(/(\d+(?:\.\d+)?)\s*[×x✕]/))) out.score = +m[1];
      return out;
    }
    // points games
    const clean = t.replace(/#\s*\d+/g, " ").replace(/\d+(?:\.\d+)?\s*%/g, " ");
    if ((m = clean.match(/(\d[\d,]*)\s*(?:\/|out of|מתוך)\s*(\d{3,4})/i))) out.score = +m[1].replace(/,/g, "");
    else if ((m = clean.match(/(\d[\d,]*)\s*(?:pts|points|נק)/i))) out.score = +m[1].replace(/,/g, "");
    else {
      const max = game.max_score != null ? +game.max_score : 1000;
      const nums = [...clean.matchAll(/\b\d[\d,]*\b/g)].map(x => +x[0].replace(/,/g, "")).filter(n => n >= 0 && n <= max);
      if (nums.length) out.score = Math.max(...nums);
    }
    return out;
  }
  if (typeof module !== "undefined") module.exports = { parseShare }; else root.parseShare = parseShare;
})(this);
