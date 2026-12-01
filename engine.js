/* Lernlogik + Rechengeneratoren. Läuft im Browser (window.MBEngine) und in Node (Tests). */
(function (root) {
  "use strict";

  // Leitner-Intervalle in Tagen je Phase (Index = Phase)
  var INTERVALS = [0, 1, 2, 4, 7, 14, 28];
  var MAX_PHASE = 6;

  // ---------- Datum (lokale Tage, als "YYYY-MM-DD") ----------
  function dayKey(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }
  function parseDay(k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(k, n) { var d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); }
  function diffDays(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }

  // ---------- Leitner ----------
  /* Karte beim ERSTEN Versuch einer Sitzung beantwortet.
     rec: {phase, due, seen, lastDay, streak, mastered} oder undefined (neu) */
  function applyAnswer(rec, correct, today) {
    rec = rec ? Object.assign({}, rec) : { phase: 1, seen: 0, streak: 0 };
    rec.seen = (rec.seen || 0) + 1;
    if (correct) {
      // "Sitzt": richtige Antworten an 3 verschiedenen Tagen hintereinander (ohne Fehler dazwischen)
      if (rec.lastDay !== today) rec.streak = (rec.streak || 0) + 1;
      rec.phase = Math.min(MAX_PHASE, (rec.phase || 1) + 1);
    } else {
      rec.streak = 0;
      rec.phase = 1;
    }
    rec.lastDay = today;
    rec.mastered = rec.streak >= 3;
    rec.due = correct ? addDays(today, INTERVALS[rec.phase]) : today;
    return rec;
  }
  /* Nach einem Fehler in derselben Sitzung später doch richtig: bleibt Phase 1, morgen wieder fällig */
  function applyRelearned(rec, today) {
    rec = Object.assign({}, rec);
    rec.due = addDays(today, INTERVALS[1]);
    return rec;
  }
  function isDue(rec, today) { return !!rec && rec.due <= today; }

  // ---------- Generatoren ----------
  // Formeln stammen aus den eigenen cards*.json. Trotzdem nur Rechenausdrücke zulassen:
  // erlaubte Zeichen + Bezeichner nur Parameternamen, Math.*, true/false.
  function validateExpr(expr, names) {
    if (!/^[\w\s+\-*/%().,<>=!&|?:]*$/.test(expr)) throw new Error("Unerlaubte Zeichen in Formel: " + expr);
    var ids = expr.replace(/Math\.\w+/g, "").match(/[A-Za-z_]\w*/g) || [];
    ids.forEach(function (id) {
      if (names.indexOf(id) < 0 && id !== "true" && id !== "false")
        throw new Error("Unbekannter Bezeichner '" + id + "' in Formel: " + expr);
    });
  }
  function compile(expr, names) {
    validateExpr(expr, names);
    // eslint-disable-next-line no-new-func
    return new Function(names.join(","), '"use strict"; return (' + expr + ");");
  }
  function prepareGenerator(g) {
    if (g._prepared) return g;
    var names = Object.keys(g.params);
    g._names = names;
    g._constraint = compile(g.constraint || "true", names);
    g._answer = compile(g.answer, names);
    g._distractors = (g.distractors || []).map(function (e) { return compile(e, names); });
    g._prepared = true;
    return g;
  }
  function sampleParam(spec, rnd) {
    var min = spec[0], max = spec[1], step = spec[2] || 1;
    var steps = Math.floor((max - min) / step + 1e-9);
    var v = min + step * Math.floor(rnd() * (steps + 1));
    return Math.round(v * 1e6) / 1e6;
  }
  function fmt(n, decimals) {
    return n.toLocaleString("de-DE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
  function withUnit(s, unit) {
    if (!unit) return s;
    return unit === "%" ? s + " %" : s + " " + unit;
  }
  /* Erzeugt eine MC-Aufgabe: {q, answer, options[4], explainLines} */
  function generate(g, rnd) {
    rnd = rnd || Math.random;
    prepareGenerator(g);
    var vals, args, tries = 0;
    do {
      vals = {};
      g._names.forEach(function (k) { vals[k] = sampleParam(g.params[k], rnd); });
      args = g._names.map(function (k) { return vals[k]; });
      tries++;
      if (tries > 2000) throw new Error("Generator " + g.id + ": constraint nie erfüllt");
    } while (!g._constraint.apply(null, args) || !isFinite(g._answer.apply(null, args)));

    var dec = g.decimals || 0;
    var ans = g._answer.apply(null, args);
    var ansStr = withUnit(fmt(ans, dec), g.unit);
    var seen = {}; seen[ansStr] = true;
    var opts = [];
    function tryAdd(v) {
      if (!isFinite(v)) return false;
      var s = withUnit(fmt(v, dec), g.unit);
      if (seen[s]) return false;
      seen[s] = true; opts.push(s); return true;
    }
    g._distractors.forEach(function (f) { tryAdd(f.apply(null, args)); });
    // Ersatz-Distraktoren, falls Formeln doppelte/ungültige Werte liefern
    var factors = [1.1, 0.9, 1.25, 0.8, 1.5, 0.5, 2, 1.05, 0.95, 3];
    var unitStep = Math.pow(10, -dec);
    for (var i = 0; opts.length < 3 && i < factors.length; i++) tryAdd(ans * factors[i]);
    for (var j = 1; opts.length < 3 && j < 50; j++) tryAdd(ans + j * unitStep * (j % 2 ? 1 : -1) * 3);
    opts = opts.slice(0, 3);

    var q = g.q.replace(/\{(\w+)\}/g, function (_, k) {
      if (!(k in vals)) return "{" + k + "}";
      var v = vals[k];
      return fmt(v, Math.abs(v % 1) > 1e-9 ? (String(v).split(".")[1] || "").length : 0);
    });
    return { q: q, answer: ansStr, options: opts.concat([ansStr]), values: vals, raw: ans };
  }

  function shuffle(a, rnd) {
    rnd = rnd || Math.random;
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var api = {
    INTERVALS: INTERVALS, MAX_PHASE: MAX_PHASE,
    dayKey: dayKey, addDays: addDays, diffDays: diffDays,
    applyAnswer: applyAnswer, applyRelearned: applyRelearned, isDue: isDue,
    prepareGenerator: prepareGenerator, generate: generate, shuffle: shuffle, fmt: fmt
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MBEngine = api;
})(this);
