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
      // zu nah an der Lösung (≤ 2 %) wäre im Tipp-Modus „richtig“ und im MC kaum unterscheidbar
      if (ans !== 0 && Math.abs(v - ans) <= 0.02 * Math.abs(ans)) return false;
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

  // ---------- Formeln schön anzeigen ----------
  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // liest {…} mit verschachtelten Klammern ab Position i (s[i] === "{"); gibt [inhalt, endIndex] zurück
  function readGroup(s, i) {
    if (s[i] !== "{") return null;
    var depth = 0;
    for (var j = i; j < s.length; j++) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
    }
    return null;
  }
  function inlineMath(s) {
    // \frac{Zähler}{Nenner} → gestapelter Bruch
    var out = "", i = 0, k;
    while ((k = s.indexOf("\\frac", i)) >= 0) {
      var a = readGroup(s, k + 5), b = a && readGroup(s, a[1]);
      if (!b) break;
      out += s.slice(i, k) + '<span class="frac"><span class="num">' + inlineMath(a[0]) +
        '</span><span class="den">' + inlineMath(b[0]) + "</span></span>";
      i = b[1];
    }
    s = out + s.slice(i);
    s = s.replace(/sqrt\(/g, "√(");
    // Hoch-/Tiefstellung: ^{…} ^x  _{…} _x
    s = s.replace(/\^\{([^{}]*)\}/g, "<sup>$1</sup>")
         .replace(/\^(-?[0-9A-Za-zÄÖÜäöü]+(?:[.,][0-9]+)*)/g, "<sup>$1</sup>")
         .replace(/_\{([^{}]*)\}/g, "<sub>$1</sub>")
         .replace(/([A-Za-zΔε0-9)])_([0-9A-Za-zÄÖÜäöü]+)/g, "$1<sub>$2</sub>");
    // Mal-Zeichen, Geteilt bei Zahlen/Klammern, Minus
    s = s.replace(/\s*\*\s*/g, " · ")
         .replace(/(\d|\)|<\/sub>|<\/sup>)\s*\/\s*(?=[\d(])/g, "$1 ÷ ")
         .replace(/ - /g, " − ")
         .replace(/(^|[\s(=])-(?=\d)/g, "$1−")
         .replace(/(<sup>)-/g, "$1−");
    return s;
  }
  /* Text (unsicher) → sicheres HTML mit mathematischer Schreibweise */
  function formatMath(text) { return inlineMath(escHtml(text)); }

  // ---------- Eingetippte Antworten prüfen ----------
  var SUP = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };

  // Zahl mit deutschem/englischem Format → Kandidatenwerte (bei "1.500" sind 1500 und 1,5 denkbar)
  function numberCandidates(tok) {
    var hasC = tok.indexOf(",") >= 0, hasD = tok.indexOf(".") >= 0;
    if (hasC && hasD) {
      var dec = tok.lastIndexOf(",") > tok.lastIndexOf(".") ? "," : ".";
      var thou = dec === "," ? /\./g : /,/g;
      return [parseFloat(tok.replace(thou, "").replace(dec, "."))];
    }
    var sep = hasC ? "," : hasD ? "." : null;
    if (!sep) return [parseFloat(tok)];
    var parts = tok.split(sep);
    if (parts.length > 2) return [parseFloat(parts.join(""))];         // 1.234.567
    var asDec = parseFloat(parts[0] + "." + parts[1]);
    if (/^\d{1,3}$/.test(parts[0]) && /^\d{3}$/.test(parts[1]))
      return [parseFloat(parts.join("")), asDec];                       // 1.500 / 1,500 mehrdeutig
    return [asDec];
  }

  // kleiner Rechenausdruck-Parser: + − · × * / ÷ : ^ hochgestellte Ziffern, Klammern
  function evalExpr(str) {
    var s = str.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, function (m) {
      return "^(" + m.split("").map(function (c) { return SUP[c]; }).join("") + ")";
    }).replace(/[−–]/g, "-").replace(/[×·*]/g, "*").replace(/[÷:]/g, "/");
    var pos = 0;
    function peek() { return s[pos]; }
    function num() {
      var m = /^[0-9][0-9.,]*/.exec(s.slice(pos)) || /^[.,][0-9]+/.exec(s.slice(pos));
      if (!m) throw 0;
      pos += m[0].length;
      var t = m[0].replace(/^[.,]/, "0.");
      var c = numberCandidates(t);
      return c[0];
    }
    function atom() {
      if (peek() === "(") { pos++; var v = expr(); if (peek() !== ")") throw 0; pos++; return v; }
      if (peek() === "-") { pos++; return -atom(); }
      if (peek() === "+") { pos++; return atom(); }
      return num();
    }
    function power() { var b = atom(); if (peek() === "^") { pos++; return Math.pow(b, factorSigned()); } return b; }
    function factorSigned() { if (peek() === "-") { pos++; return -power(); } return power(); }
    function term() {
      var v = factorSigned();
      while (peek() === "*" || peek() === "/") { var op = s[pos++]; var r = factorSigned(); v = op === "*" ? v * r : v / r; }
      return v;
    }
    function expr() {
      var v = term();
      while (peek() === "+" || peek() === "-") { var op = s[pos++]; var r = term(); v = op === "+" ? v + r : v - r; }
      return v;
    }
    var v = expr();
    if (pos !== s.length) throw 0;
    return v;
  }

  /* Eingabe → mögliche Zahlenwerte (leer bei ungültig). Einheiten, €, %, Leerzeichen werden ignoriert. */
  function parseNumberInput(input) {
    var s = String(input || "").replace(/[A-Za-zÄÖÜäöüß€%$\s  '’]/g, "");
    if (!s) return [];
    var plain = s.replace(/^[−–]/, "-");
    if (/^[-+]?[0-9][0-9.,]*$/.test(plain)) {
      var neg = plain[0] === "-" ? -1 : 1;
      return numberCandidates(plain.replace(/^[-+]/, "")).map(function (v) { return neg * v; }).filter(isFinite);
    }
    try { var v = evalExpr(s); return isFinite(v) ? [v] : []; } catch (e) { return []; }
  }
  function roundTo(v, d) { var f = Math.pow(10, d); return Math.round(v * f) / f; }
  /* richtig, wenn auf geforderte Nachkommastellen gerundet gleich – sonst ±0,5 % */
  function checkNumber(input, answer, decimals) {
    var d = decimals || 0;
    return parseNumberInput(input).some(function (v) {
      if (roundTo(v, d) === roundTo(answer, d)) return true;
      if (answer === 0) return Math.abs(v) <= 0.5 * Math.pow(10, -d);
      return Math.abs(v - answer) <= 0.005 * Math.abs(answer);
    });
  }
  /* Text-Vergleich ohne Groß/Klein, Satzzeichen, Leerzeichen */
  function normText(s) {
    return String(s || "").toLowerCase()
      .replace(/\\frac/g, "")
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, function (c) { return SUP[c]; })
      .replace(/[^0-9a-zäöüß]/g, "");
  }
  function textMatches(input, answer) {
    var a = normText(input);
    if (a.length > 0 && a === normText(answer)) return true;
    // Zahlen-Antworten wie "ca. 2,4 Jahre", "36,73 %", "+133.973 €": Zahl vergleichen
    var m = /^(?:ca\.\s*)?([-−+]?\d[\d.]*(?:,(\d+))?)\s*(?:%|€|Stück|Jahre|Tage)?\s*(?:\(.*\))?$/.exec(String(answer).trim());
    if (!m) return false;
    var vals = parseNumberInput(m[1].replace("+", ""));
    return vals.length > 0 && checkNumber(input, vals[0], m[2] ? m[2].length : 0);
  }

  var api = {
    formatMath: formatMath, escHtml: escHtml,
    parseNumberInput: parseNumberInput, checkNumber: checkNumber, textMatches: textMatches, normText: normText,
    INTERVALS: INTERVALS, MAX_PHASE: MAX_PHASE,
    dayKey: dayKey, addDays: addDays, diffDays: diffDays,
    applyAnswer: applyAnswer, applyRelearned: applyRelearned, isDue: isDue,
    prepareGenerator: prepareGenerator, generate: generate, shuffle: shuffle, fmt: fmt
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MBEngine = api;
})(this);
