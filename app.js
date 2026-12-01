/* Management Basics – Lern-App (Phase-6-/Leitner-Prinzip) */
(function () {
  "use strict";

  // Neue Kartendateien hier eintragen. Fehlende Dateien werden einfach übersprungen.
  var CARD_FILES = ["cards.json", "cards_2.json", "cards_3.json"];
  var EXAM_DATE = new Date(2027, 0, 28); // 28.01.2027
  var STORE_KEY = "mb-progress-v1";
  var PHASE_COLORS = ["var(--p1)", "var(--p2)", "var(--p3)", "var(--p4)", "var(--p5)", "var(--p6)"];

  var E = window.MBEngine;
  var app = document.getElementById("app");

  // ---------- Daten ----------
  var DATA = { items: [], byId: {}, topics: [] }; // items: Karten + Generatoren (type "gen")
  var S = loadState();
  var session = null;

  function defaultState() {
    return {
      v: 1,
      progress: {},            // id -> {phase, due, seen, lastDay, streak, mastered}
      // answerMode: "tap" = Antippen (MC / Gewusst-Nicht gewusst), "type" = Antwort eintippen
      settings: { sessionSize: 20, newPerDay: 15, coreOnly: false, topicsOff: [], answerMode: "tap", typeOnlyGen: false },
      newIntroduced: {},       // dayKey -> Anzahl neu eingeführter Karten
      activeDays: {}           // dayKey -> Anzahl Antworten
    };
  }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.progress) {
        var d = defaultState();
        s.settings = Object.assign(d.settings, s.settings || {});
        s.newIntroduced = s.newIntroduced || {};
        s.activeDays = s.activeDays || {};
        return s;
      }
    } catch (e) { /* ignorieren */ }
    return defaultState();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* voll/privat */ }
  }

  function inferCore(item) {
    if (typeof item.core === "boolean") return item.core;
    return !/trainingscamp|übung|bilanz_input|transfer/i.test(item.src || "");
  }

  function loadCards() {
    return Promise.all(CARD_FILES.map(function (f) {
      return fetch(f, { cache: "no-cache" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    })).then(function (files) {
      var seen = {};
      files.forEach(function (json) {
        if (!json) return;
        var cards = Array.isArray(json) ? json : (json.cards || []);
        var gens = Array.isArray(json) ? [] : (json.generators || []);
        cards.forEach(function (c) {
          if (!c || !c.id || seen[c.id]) return;
          if (c.type === "mc" && (!c.wrong || !c.wrong.length)) c.type = "flash";
          c.core = inferCore(c);
          c.topic = c.topic || "Allgemein";
          seen[c.id] = true; DATA.items.push(c);
        });
        gens.forEach(function (g) {
          if (!g || !g.id || seen[g.id]) return;
          try { E.prepareGenerator(g); } catch (err) { console.warn(err); return; }
          g.type = "gen"; g.core = inferCore(g); g.topic = g.topic || "Rechnen";
          seen[g.id] = true; DATA.items.push(g);
        });
      });
      DATA.items.forEach(function (it, i) { it._order = i; DATA.byId[it.id] = it; });
      var t = {};
      DATA.items.forEach(function (it) { t[it.topic] = (t[it.topic] || 0) + 1; });
      DATA.topics = Object.keys(t).map(function (k) { return { name: k, count: t[k] }; });
    });
  }

  // ---------- Hilfen ----------
  function today() { return E.dayKey(); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // Karteninhalt → sicheres HTML mit Formelschreibweise (hoch/tief, ·, −, Brüche)
  function fm(s) { return E.formatMath(s); }
  function h(html) { app.innerHTML = html; window.scrollTo(0, 0); }
  function on(sel, ev, fn) {
    Array.prototype.forEach.call(app.querySelectorAll(sel), function (el) { el.addEventListener(ev, fn); });
  }
  function activeItems() {
    var off = S.settings.topicsOff || [];
    return DATA.items.filter(function (it) {
      return off.indexOf(it.topic) < 0 && (!S.settings.coreOnly || it.core);
    });
  }
  function newLeftToday() {
    return Math.max(0, S.settings.newPerDay - (S.newIntroduced[today()] || 0));
  }
  function dueList() {
    var t = today();
    return activeItems().filter(function (it) { return E.isDue(S.progress[it.id], t); })
      .sort(function (a, b) {
        if (a.core !== b.core) return a.core ? -1 : 1;
        var pa = S.progress[a.id], pb = S.progress[b.id];
        if (pa.due !== pb.due) return pa.due < pb.due ? -1 : 1;
        return pa.phase - pb.phase;
      });
  }
  function newList() {
    return activeItems().filter(function (it) { return !S.progress[it.id]; })
      .sort(function (a, b) {
        if (a.core !== b.core) return a.core ? -1 : 1;   // Kerninhalt zuerst
        return a._order - b._order;
      });
  }
  function streak() {
    var t = today(), n = 0, d = t;
    if (!S.activeDays[d]) d = E.addDays(t, -1);
    while (S.activeDays[d]) { n++; d = E.addDays(d, -1); }
    return n;
  }
  function daysToExam() {
    var now = new Date(); now.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((EXAM_DATE - now) / 86400000));
  }

  // ---------- Start ----------
  function renderHome() {
    session = null;
    var items = activeItems();
    var counts = [0, 0, 0, 0, 0, 0], fresh = 0, mastered = 0;
    items.forEach(function (it) {
      var p = S.progress[it.id];
      if (!p) { fresh++; return; }
      counts[p.phase - 1]++;
      if (p.mastered) mastered++;
    });
    var max = Math.max.apply(null, counts.concat([1]));
    var due = dueList().length;
    var nNew = Math.min(newLeftToday(), fresh);
    var sessionCount = Math.min(due, S.settings.sessionSize) + nNew;

    var stacks = counts.map(function (c, i) {
      var hPct = c ? Math.max(6, Math.round(c / max * 100)) : 0;
      return '<div class="stack" style="--c:' + PHASE_COLORS[i] + '">' +
        '<div class="pile"><div class="fill" style="height:' + hPct + '%"></div></div>' +
        '<div class="num">' + c + '</div><div class="lbl">Phase ' + (i + 1) + '</div></div>';
    }).join("");

    h(
      '<div class="topbar"><div><h1>Management Basics</h1><div class="sub">FOM Bonn · Klausur 28.01.2027</div></div></div>' +
      '<div class="chips">' +
        '<div class="chip"><b>' + daysToExam() + '</b><span>Tage bis Klausur</span></div>' +
        '<div class="chip"><b>' + streak() + '</b><span>Tage Serie</span></div>' +
        '<div class="chip"><b>' + mastered + '</b><span>sitzen</span></div>' +
      '</div>' +
      '<div class="stacks" role="img" aria-label="Karten je Phase">' + stacks +
        '<div class="stack-new">' + fresh + ' neue Karten noch nicht gelernt' +
        (S.settings.coreOnly ? ' · nur Kerninhalt' : '') + '</div></div>' +
      '<div class="cta">' +
        '<button class="btn btn-primary" id="learn"' + (sessionCount ? '' : ' disabled') + '>Lernen</button>' +
        '<p class="hint">' + due + ' fällig · ' + nNew + ' neu heute' +
        (due > S.settings.sessionSize ? ' · Sitzung: ' + S.settings.sessionSize + ' fällige' : '') + '</p>' +
        (!sessionCount && fresh === 0 && due === 0 ? '<p class="hint">Alles erledigt für heute. 👍</p>' : '') +
        (!sessionCount && fresh > 0 ? '<p class="hint">Tageslimit für neue Karten erreicht. Morgen geht es weiter.</p>' : '') +
      '</div>' +
      modeSwitch() +
      '<div class="nav"><button class="btn btn-ghost" id="toStats">Statistik</button>' +
      '<button class="btn btn-ghost" id="toSettings2">Einstellungen</button></div>'
    );
    on("#learn", "click", startSession);
    bindModeSwitch(renderHome);
    on("#toStats", "click", renderStats);
    on("#toSettings2", "click", renderSettings);
  }

  // ---------- Abfrage-Modus ----------
  function modeSwitch() {
    var m = S.settings.answerMode;
    return '<div class="mode"><span class="mode-lbl">Abfrage</span><div class="seg" role="radiogroup" aria-label="Abfrage-Modus">' +
      '<button role="radio" data-mode="tap" aria-checked="' + (m !== "type") + '"' + (m !== "type" ? ' class="on"' : '') + '>Antippen</button>' +
      '<button role="radio" data-mode="type" aria-checked="' + (m === "type") + '"' + (m === "type" ? ' class="on"' : '') + '>Eintippen</button>' +
      '</div></div>';
  }
  function bindModeSwitch(rerender) {
    on(".seg button", "click", function (e) {
      S.settings.answerMode = e.currentTarget.getAttribute("data-mode");
      save(); rerender();
    });
  }
  function useTyping(it) {
    return S.settings.answerMode === "type" && (!S.settings.typeOnlyGen || it.type === "gen");
  }

  // ---------- Sitzung ----------
  function startSession() {
    var due = dueList().slice(0, S.settings.sessionSize);
    var fresh = newList().slice(0, newLeftToday());
    var queue = E.shuffle(due).concat(fresh); // fällige zuerst, dann neue (Kerninhalt vorne)
    if (!queue.length) return renderHome();
    session = {
      queue: queue.map(function (it) { return { id: it.id, retry: false }; }),
      total: queue.length, done: 0, correctFirst: 0, failed: {}, current: null
    };
    nextCard();
  }

  function nextCard() {
    if (!session.queue.length) return renderDone();
    session.current = session.queue.shift();
    var it = DATA.byId[session.current.id];
    if (it.type === "gen") {
      try { session.current.task = E.generate(it); }
      catch (e) { console.warn(e); return nextCard(); }
    }
    renderCard();
  }

  function cardHead(it) {
    var pct = Math.round(session.done / session.total * 100);
    var p = S.progress[it.id];
    var phaseTxt = p ? "Phase " + p.phase : "Neu";
    return '<div class="learn-head"><button class="icon-btn" id="quit" aria-label="Beenden">✕</button>' +
      '<div class="progress"><div style="width:' + pct + '%"></div></div>' +
      '<div class="count">' + session.done + '/' + session.total + '</div></div>' +
      '<div class="card"><div class="meta"><span>' + esc(it.topic) + '</span><span>' +
      (session.current.retry ? '<span class="badge">Wiederholung</span> ' : '') +
      (it.core ? '<span class="badge core">Kern</span> ' : '<span class="badge">Übung</span> ') +
      '<span class="badge">' + phaseTxt + '</span></span></div>';
  }

  function renderCard() {
    var it = DATA.byId[session.current.id];
    if (useTyping(it)) return renderType(it);
    if (it.type === "flash") return renderFlash(it);
    return renderMC(it);
  }

  function explainHtml(it, isGen) {
    var explain = it.explain || "";
    if (isGen && it.schema_hint) explain = it.schema_hint + (explain ? "\n" + explain : "");
    return (explain ? '<div class="explain">' + fm(explain) + '</div>' : '') +
      (it.src ? '<div class="src">Quelle: ' + esc(it.src) + '</div>' : '');
  }

  /* Tipp-Modus: Frage → Textfeld → Prüfen (oder Enter) → Auswertung */
  function renderType(it) {
    var isGen = it.type === "gen";
    var task = isGen ? session.current.task : null;
    var q = isGen ? task.q : it.q;
    var correct = isGen ? task.answer : it.answer;
    var field = isGen
      ? '<input class="answer-input" id="inp" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="Zahl eingeben, z. B. 1.234,5' + (it.unit ? " " + esc(it.unit) : "") + '">'
      : '<textarea class="answer-input" id="inp" rows="3" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="done" placeholder="Antwort eintippen …"></textarea>';
    h(cardHead(it) +
      '<p class="q">' + fm(q) + '</p>' +
      (isGen && it.schema_hint ? '<div id="schemaBox"><button class="link-btn" id="schema">Schema zeigen</button></div>' : '') +
      field + '<div id="fb"></div><div class="spacer"></div>' +
      '<div class="actions" id="act"><button class="btn btn-primary" id="check">Prüfen</button>' +
      '<p class="hint">Enter = Prüfen' + (isGen ? '' : ' · Umschalt + Enter = neue Zeile') + '</p></div></div>');
    on("#quit", "click", quit);
    on("#schema", "click", function () {
      document.getElementById("schemaBox").innerHTML = '<div class="schema">' + fm(it.schema_hint) + '</div>';
    });
    var inp = document.getElementById("inp");
    var checked = false;
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!checked) check(); }
    });
    on("#check", "click", function () { if (!checked) check(); });
    try { inp.focus({ preventScroll: true }); } catch (e) { /* egal */ }

    function check() {
      checked = true;
      var val = inp.value;
      inp.readOnly = true;
      var fb = document.getElementById("fb"), act = document.getElementById("act");
      var mine = '<div class="mine">Deine Antwort: ' + (val.trim() ? esc(val) : '<i>(leer)</i>') + '</div>';
      if (isGen || (it.type === "mc" && E.textMatches(val, correct))) {
        var ok = isGen ? E.checkNumber(val, task.raw, it.decimals || 0) : true;
        inp.classList.add(ok ? "ok" : "no");
        fb.innerHTML = '<div class="result ' + (ok ? 'ok">Richtig' : 'no">Leider falsch') + '</div>' +
          (ok ? '' : mine) + '<div class="a">Richtige Antwort: ' + fm(correct) + '</div>' + explainHtml(it, isGen);
        act.innerHTML = '<button class="btn btn-primary" id="next">Weiter</button>';
        on("#next", "click", function () { answer(ok); });
        focusNext();
        return;
      }
      if (it.type === "mc") {
        // nicht eindeutig gleich → selbst entscheiden
        fb.innerHTML = mine + '<div class="a">Richtige Antwort: ' + fm(correct) + '</div>' + explainHtml(it, false);
        act.innerHTML = '<p class="hint">Stimmt deine Antwort?</p><div class="btn-row three">' +
          '<button class="btn btn-bad" id="no">Falsch</button>' +
          '<button class="btn btn-almost" id="almost">Fast richtig</button>' +
          '<button class="btn btn-good" id="yes">Richtig</button></div>';
      } else {
        // Flash: Musterantwort zeigen, selbst bewerten
        fb.innerHTML = '<div class="a">Musterantwort:\n' + fm(correct) + '</div>' + explainHtml(it, false);
        act.innerHTML = '<div class="btn-row"><button class="btn btn-bad" id="no">Nicht gewusst</button>' +
          '<button class="btn btn-good" id="yes">Gewusst</button></div>';
      }
      on("#yes", "click", function () { answer(true); });
      on("#almost", "click", function () { answer(true); });
      on("#no", "click", function () { answer(false); });
    }
  }
  function focusNext() {
    var nb = document.getElementById("next");
    if (nb) nb.focus({ preventScroll: true });
  }

  function renderFlash(it) {
    h(cardHead(it) +
      '<p class="q">' + fm(it.q) + '</p><div class="spacer"></div>' +
      '<div class="actions" id="act"><button class="btn btn-primary" id="show">Antwort anzeigen</button></div></div>');
    on("#quit", "click", quit);
    on("#show", "click", function () {
      var card = app.querySelector(".card");
      var spacer = card.querySelector(".spacer");
      var ans = document.createElement("div");
      ans.innerHTML = '<div class="a">' + fm(it.answer) + '</div>' + explainHtml(it, false);
      card.insertBefore(ans, spacer);
      document.getElementById("act").innerHTML =
        '<div class="btn-row"><button class="btn btn-bad" id="no">Nicht gewusst</button>' +
        '<button class="btn btn-good" id="yes">Gewusst</button></div>';
      on("#yes", "click", function () { answer(true); });
      on("#no", "click", function () { answer(false); });
    });
  }

  function renderMC(it) {
    var isGen = it.type === "gen";
    var task = isGen ? session.current.task : null;
    var q = isGen ? task.q : it.q;
    var correct = isGen ? task.answer : it.answer;
    var options = session.current.options ||
      (session.current.options = E.shuffle(isGen ? task.options : [it.answer].concat(it.wrong.slice(0, 3))));
    h(cardHead(it) +
      '<p class="q">' + fm(q) + '</p>' +
      (isGen && it.schema_hint ? '<div id="schemaBox"><button class="link-btn" id="schema">Schema zeigen</button></div>' : '') +
      '<div class="options">' + options.map(function (o, i) {
        return '<button class="opt" data-i="' + i + '">' + fm(o) + '</button>';
      }).join("") + '</div><div id="fb"></div><div class="spacer"></div>' +
      '<div class="actions" id="act"></div></div>');
    on("#quit", "click", quit);
    on("#schema", "click", function () {
      document.getElementById("schemaBox").innerHTML = '<div class="schema">' + fm(it.schema_hint) + '</div>';
    });
    on(".opt", "click", function (ev) {
      var chosen = options[+ev.currentTarget.getAttribute("data-i")];
      var ok = chosen === correct;
      Array.prototype.forEach.call(app.querySelectorAll(".opt"), function (b) {
        var o = options[+b.getAttribute("data-i")];
        b.disabled = true;
        if (o === correct) b.classList.add("correct");
        else if (b === ev.currentTarget) b.classList.add("wrong");
      });
      document.getElementById("fb").innerHTML =
        '<div class="result ' + (ok ? 'ok">Richtig' : 'no">Leider falsch – richtig ist: ' + fm(correct)) + '</div>' +
        explainHtml(it, isGen);
      document.getElementById("act").innerHTML = '<button class="btn btn-primary" id="next">Weiter</button>';
      on("#next", "click", function () { answer(ok); });
      focusNext();
    });
  }

  function answer(correct) {
    var cur = session.current, t = today();
    var id = cur.id;
    S.activeDays[t] = (S.activeDays[t] || 0) + 1;
    if (!cur.retry) {
      if (!S.progress[id]) S.newIntroduced[t] = (S.newIntroduced[t] || 0) + 1;
      S.progress[id] = E.applyAnswer(S.progress[id], correct, t);
      if (correct) session.correctFirst++;
    } else if (correct) {
      S.progress[id] = E.applyRelearned(S.progress[id], t);
    }
    if (correct) {
      session.done++;
    } else {
      session.failed[id] = true;
      // Nicht gewusst: kommt in dieser Sitzung wieder (nach ein paar anderen Karten)
      var pos = Math.min(session.queue.length, 3);
      session.queue.splice(pos, 0, { id: id, retry: true });
    }
    save();
    nextCard();
  }

  function renderDone() {
    var failed = Object.keys(session.failed).length;
    h('<div class="done"><h2>Sitzung geschafft</h2>' +
      '<p>' + session.total + ' Karten · ' + session.correctFirst + ' auf Anhieb gewusst' +
      (failed ? ' · ' + failed + ' wiederholt' : '') + '</p>' +
      '<div class="cta"><button class="btn btn-primary" id="home">Zur Übersicht</button></div></div>');
    on("#home", "click", renderHome);
  }

  function quit() {
    if (session && session.done > 0 && !confirm("Sitzung beenden? Bisherige Antworten bleiben gespeichert.")) return;
    renderHome();
  }

  // ---------- Statistik ----------
  function renderStats() {
    var byTopic = {};
    activeItems().forEach(function (it) {
      var t = byTopic[it.topic] || (byTopic[it.topic] = { name: it.topic, n: 0, fresh: 0, ph: [0, 0, 0, 0, 0, 0], m: 0, score: 0 });
      var p = S.progress[it.id];
      t.n++;
      if (!p) { t.fresh++; return; }
      t.ph[p.phase - 1]++;
      t.score += p.phase;
      if (p.mastered) t.m++;
    });
    var rows = Object.keys(byTopic).map(function (k) { return byTopic[k]; });
    rows.forEach(function (t) { t.rank = (t.m / t.n) * 10 + t.score / t.n; });
    rows.sort(function (a, b) { return a.rank - b.rank; }); // schwächste zuerst

    var legend = PHASE_COLORS.map(function (c, i) { return '<span><i style="background:' + c + '"></i>P' + (i + 1) + '</span>'; }).join("") +
      '<span><i style="background:var(--surface-2)"></i>neu</span>';

    h('<div class="topbar"><h1>Statistik</h1><button class="icon-btn" id="back">Zurück</button></div>' +
      '<div class="panel"><h2>Themen (schwächste oben)</h2><div class="legend">' + legend + '</div>' +
      rows.map(function (t) {
        var segs = t.ph.map(function (c, i) {
          return c ? '<i style="width:' + (c / t.n * 100) + '%;background:' + PHASE_COLORS[i] + '"></i>' : '';
        }).join("");
        return '<div class="topic-row"><div class="t">' + esc(t.name) +
          '<span>' + Math.round(t.m / t.n * 100) + ' % sitzt · ' + t.n + ' Karten</span></div>' +
          '<div class="bar">' + segs + '</div></div>';
      }).join("") + '</div>' +
      '<p class="note">„Sitzt“ = an 3 verschiedenen Tagen hintereinander richtig beantwortet (ohne Fehler dazwischen).</p>');
    on("#back", "click", renderHome);
  }

  // ---------- Einstellungen ----------
  function renderSettings() {
    var st = S.settings;
    h('<div class="topbar"><h1>Einstellungen</h1><button class="icon-btn" id="back">Zurück</button></div>' +
      '<div class="panel"><h2>Abfrage</h2>' + modeSwitch() +
        '<div class="field"><span>Tipp-Modus nur für Rechenkarten</span><label class="switch"><input type="checkbox" id="typegen"' + (st.typeOnlyGen ? ' checked' : '') + '><span></span></label></div>' +
      '</div>' +
      '<div class="panel">' +
        '<div class="field"><span>Nur Kerninhalt (Skript 1 &amp; 2)</span><label class="switch"><input type="checkbox" id="core"' + (st.coreOnly ? ' checked' : '') + '><span></span></label></div>' +
        '<div class="field"><span>Fällige Karten pro Sitzung</span><input type="number" id="size" min="5" max="200" inputmode="numeric" value="' + st.sessionSize + '"></div>' +
        '<div class="field"><span>Neue Karten pro Tag</span><input type="number" id="newpd" min="0" max="200" inputmode="numeric" value="' + st.newPerDay + '"></div>' +
      '</div>' +
      '<div class="panel"><h2>Themen</h2><div class="row-btns"><button class="btn btn-ghost" id="all">Alle an</button><button class="btn btn-ghost" id="none">Alle aus</button></div>' +
      '<div class="topic-list">' + DATA.topics.map(function (t) {
        return '<label><input type="checkbox" class="tp" value="' + esc(t.name) + '"' +
          ((st.topicsOff || []).indexOf(t.name) < 0 ? ' checked' : '') + '>' + esc(t.name) + '<small>' + t.count + '</small></label>';
      }).join("") + '</div></div>' +
      '<div class="panel"><h2>Fortschritt</h2><div class="row-btns">' +
        '<button class="btn btn-ghost" id="exp">Exportieren</button>' +
        '<button class="btn btn-ghost" id="imp">Importieren</button>' +
        '<input type="file" id="file" accept="application/json,.json" hidden></div>' +
        '<button class="btn btn-ghost danger" id="reset" style="width:100%">Fortschritt zurücksetzen</button>' +
        '<p class="note">Der Fortschritt liegt nur auf diesem Gerät (Browser-Speicher). Zum Übertragen auf iPad/Mac: exportieren und dort importieren.</p>' +
        '<p class="note">' + DATA.items.length + ' Karten/Generatoren geladen.</p></div>');

    on("#back", "click", renderHome);
    bindModeSwitch(renderSettings);
    on("#typegen", "change", function (e) { st.typeOnlyGen = e.target.checked; save(); });
    on("#core", "change", function (e) { st.coreOnly = e.target.checked; save(); });
    on("#size", "change", function (e) { st.sessionSize = clampInt(e.target.value, 5, 200, 20); e.target.value = st.sessionSize; save(); });
    on("#newpd", "change", function (e) { st.newPerDay = clampInt(e.target.value, 0, 200, 15); e.target.value = st.newPerDay; save(); });
    on(".tp", "change", syncTopics);
    on("#all", "click", function () { setAllTopics(true); });
    on("#none", "click", function () { setAllTopics(false); });
    on("#exp", "click", exportProgress);
    on("#imp", "click", function () { document.getElementById("file").click(); });
    on("#file", "change", importProgress);
    on("#reset", "click", function () {
      if (!confirm("Wirklich den gesamten Lernfortschritt löschen? Das kann nicht rückgängig gemacht werden.")) return;
      var keep = S.settings; S = defaultState(); S.settings = keep; save(); renderHome();
    });
  }
  function clampInt(v, min, max, def) {
    v = parseInt(v, 10); if (isNaN(v)) return def; return Math.min(max, Math.max(min, v));
  }
  function syncTopics() {
    var off = [];
    Array.prototype.forEach.call(app.querySelectorAll(".tp"), function (c) { if (!c.checked) off.push(c.value); });
    S.settings.topicsOff = off; save();
  }
  function setAllTopics(onState) {
    Array.prototype.forEach.call(app.querySelectorAll(".tp"), function (c) { c.checked = onState; });
    syncTopics();
  }
  function exportProgress() {
    var blob = new Blob([JSON.stringify(S, null, 1)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "management-basics-fortschritt-" + today() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function importProgress(e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(r.result);
        if (!data || typeof data.progress !== "object") throw new Error("Kein Fortschritt gefunden");
        // nur bekannte Felder übernehmen
        var clean = defaultState();
        Object.keys(data.progress).forEach(function (id) {
          var p = data.progress[id];
          if (p && typeof p.phase === "number" && typeof p.due === "string") {
            clean.progress[id] = {
              phase: Math.min(6, Math.max(1, p.phase | 0)), due: String(p.due).slice(0, 10),
              seen: p.seen | 0, lastDay: p.lastDay ? String(p.lastDay).slice(0, 10) : undefined,
              streak: p.streak | 0, mastered: !!p.mastered
            };
          }
        });
        if (data.settings) {
          clean.settings.sessionSize = clampInt(data.settings.sessionSize, 5, 200, 20);
          clean.settings.newPerDay = clampInt(data.settings.newPerDay, 0, 200, 15);
          clean.settings.coreOnly = !!data.settings.coreOnly;
          clean.settings.topicsOff = Array.isArray(data.settings.topicsOff) ? data.settings.topicsOff.map(String) : [];
          clean.settings.answerMode = data.settings.answerMode === "type" ? "type" : "tap";
          clean.settings.typeOnlyGen = !!data.settings.typeOnlyGen;
        }
        ["newIntroduced", "activeDays"].forEach(function (k) {
          if (data[k] && typeof data[k] === "object")
            Object.keys(data[k]).forEach(function (d) { clean[k][String(d).slice(0, 10)] = data[k][d] | 0; });
        });
        if (!confirm("Fortschritt mit " + Object.keys(clean.progress).length + " Karten importieren? Der aktuelle Stand wird ersetzt.")) return;
        S = clean; save(); renderHome();
      } catch (err) {
        alert("Import fehlgeschlagen: " + err.message);
      }
    };
    r.readAsText(f);
  }

  // ---------- Start ----------
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
  loadCards().then(function () {
    if (!DATA.items.length) {
      h('<p class="loading">Keine Karten gefunden. Bitte die App über einen Webserver öffnen (nicht als Datei).</p>');
      return;
    }
    renderHome();
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && !session) renderHome(); // neuer Tag → Fälligkeiten aktualisieren
  });
})();
