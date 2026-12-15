/* Holiday hours: in the Events tab. For each holiday the Brewhouse chooses what it does: closed, open with limited hours, or open as usual,
   and the greeting the weekly post and picture use ("Merry Christmas from all of us at ..."). The choices are saved in holidays.json in this
   repository. The weekly Facebook and Instagram post, its text and its picture just read that file (holidays-lib.js); nothing is typed per week.
   Regular hours (Wednesday to Sunday, noon to 8 PM) are shown here and come from the same file's defaults.
   Uses the access key saved on the Home page, under Setup (the same key as the Events manager). */
(function () {
  var L = window.EventsLib, H = window.HolidaysLib, esc = L.esc;
  var CFG_KEY = 'calendar.cfg', FILE = 'holidays.json';
  var root = document.getElementById('root');
  var cfg = readCfg();
  var saved = null;          // the settings as last saved (H.clean)
  var draft = null;          // what is on screen
  var sha = '';              // GitHub's version id of holidays.json ('' = the file does not exist yet)
  var openId = '', loading = false, loadError = '', busy = false, status = '', statusKind = 'warn';
  var BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';

  function readCfg() {
    try { var c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); return (c && c.owner && c.repo && c.token) ? c : null; } catch (e) { return null; }
  }
  /* ---------- GitHub ---------- */
  function b64enc(str) { var bytes = new TextEncoder().encode(str), bin = ''; for (var i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(bin); }
  function b64dec(b64) { var bin = atob(String(b64).replace(/\s/g, '')), bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }
  function ghUrl(path) { return 'https://api.github.com/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) + '/contents/' + path; }
  function ghHeaders() { return { 'Authorization': 'Bearer ' + cfg.token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }; }
  function explain(res) {
    if (res.status === 401) return 'GitHub rejected the access key. It may be mistyped or expired. Go Home, tap Setup and paste a new one.';
    if (res.status === 403) return 'GitHub refused this request. The access key may lack permission, or GitHub is limiting requests. Wait a few minutes and try again.';
    if (res.status === 404) return 'GitHub could not find the project. Go Home, tap Setup and check the username and repository name.';
    if (res.status === 409 || res.status === 422) return 'Someone saved a change first. Reload this page to get the latest, then redo your change.';
    return 'GitHub returned an error (' + res.status + ').';
  }
  function netMsg(e) { var m = (e && e.message) || String(e); return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Could not reach GitHub. Check your internet connection and try again.' : m; }
  function getFile() {
    return fetch(ghUrl(FILE), { headers: ghHeaders(), cache: 'no-store' }).then(function (res) {
      if (res.status === 404) return { missing: true };
      if (!res.ok) throw new Error(explain(res));
      return res.json();
    }).then(function (j) { return j.missing ? j : { json: JSON.parse(b64dec(j.content)), sha: j.sha }; });
  }
  function putFile(obj, fileSha) {
    var body = { message: 'Holiday hours: updated', content: b64enc(JSON.stringify(obj, null, 1) + '\n') };
    if (fileSha) body.sha = fileSha;
    return fetch(ghUrl(FILE), { method: 'PUT', cache: 'no-store', headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders()), body: JSON.stringify(body) })
      .then(function (res) { if (!res.ok) throw new Error(explain(res)); return res.json(); }).then(function (j) { return j.content && j.content.sha; });
  }

  /* ---------- the screen ---------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isDirty() { return !!draft && JSON.stringify(draft) !== JSON.stringify(saved); }
  function problem() {
    var bad = H.HOLIDAYS.filter(function (def) { var s = draft.holidays[def.id]; return s.mode === 'limited' && s.close <= s.open; })[0];
    return bad ? bad.name + ': the closing time has to be after the opening time.' : '';
  }
  function nextLabel(date, today) {
    var p = L.dateParts(date), nm = H.DAY_NAMES[H.dowOf(date)].slice(0, 3);
    return nm + ' ' + p.month.slice(0, 3) + ' ' + p.day + (date.slice(0, 4) !== today.slice(0, 4) ? ', ' + date.slice(0, 4) : '');
  }
  function pill(set, date) {
    var off = draft.hours.days.indexOf(H.dowOf(date)) < 0;
    if (off) return '<span class="pill">Greeting only</span>';
    return set.mode === 'closed' ? '<span class="pill out">Closed</span>' : set.mode === 'limited' ? '<span class="pill ltd">Open ' + esc(H.rangeWord(set.open, set.close, '–')) + '</span>' : '<span class="pill cal">Open as usual</span>';
  }
  function rowHTML(def, next, today) {
    var set = draft.holidays[def.id], off = draft.hours.days.indexOf(H.dowOf(next)) < 0, isOpen = openId === def.id;
    var h = '<div class="card hol" data-id="' + esc(def.id) + '"><div class="r"><div class="grow"><b>' + esc(def.name) + '</b><div class="small">Next: ' + esc(nextLabel(next, today)) + '</div></div>' + pill(set, next) + '</div>';
    if (off) h += '<p class="help sm">That day is a regular day off, so the post only says “' + esc(set.greeting) + '”.</p>';
    if (isOpen) {
      h += '<div class="seg" role="group" aria-label="What the Brewhouse does">' + [['closed', 'Closed'], ['limited', 'Open, limited hours'], ['open', 'Open as usual']].map(function (m) {
        return '<button class="btn" data-act="mode" data-id="' + esc(def.id) + '" data-mode="' + m[0] + '" aria-pressed="' + (set.mode === m[0]) + '">' + m[1] + '</button>';
      }).join('') + '</div>';
      if (set.mode === 'limited') h += '<div class="tm"><label>Opens<input class="in" type="time" data-id="' + esc(def.id) + '" data-f="open" value="' + esc(set.open) + '"></label><label>Closes<input class="in" type="time" data-id="' + esc(def.id) + '" data-f="close" value="' + esc(set.close) + '"></label></div>';
      h += '<label class="lab" for="g-' + esc(def.id) + '">Greeting (“… from all of us at McMillin Farm Brewhouse”)</label><input class="in" id="g-' + esc(def.id) + '" data-id="' + esc(def.id) + '" data-f="greeting" maxlength="60" value="' + esc(set.greeting) + '">';
    }
    return h + '<button class="btn" data-act="edit" data-id="' + esc(def.id) + '">' + (isOpen ? 'Done' : 'Change') + '</button></div>';
  }
  function hdrHTML() { return '<div class="top hdr"><a class="hm" href="events-manage.html" aria-label="Back to Events">' + BACK + '</a><h1>Holiday hours</h1><span></span></div>'; }
  function barHTML() {
    var pr = problem();
    return '<button class="btn pri" data-act="save"' + (busy || !isDirty() || pr ? ' disabled' : '') + '>' + (busy ? 'Saving…' : isDirty() ? 'Save changes' : 'Saved') + '</button>';
  }
  function render() {
    if (!cfg) { root.innerHTML = '<div class="m">' + hdrHTML() + '<div class="msg">This phone is not connected yet. Go Home and tap Setup.</div><p><a class="btn pri" href="manage.html">Go Home</a></p></div>'; return; }
    if (loadError) { root.innerHTML = '<div class="m">' + hdrHTML() + '<div class="msg">' + esc(loadError) + '</div><p><button class="btn pri" data-act="retry">Try again</button></p></div>'; return; }
    if (loading || !draft) { root.innerHTML = '<div class="m">' + hdrHTML() + '<p class="help">Loading…</p></div>'; return; }
    var today = L.pacificNow().date, rows = H.HOLIDAYS.map(function (def) { return { def: def, next: H.nextDate(def, today) }; }).sort(function (a, b) { return a.next < b.next ? -1 : a.next > b.next ? 1 : 0; });
    var pr = problem();
    root.innerHTML = '<div class="m">' + hdrHTML() +
      '<p class="help">The weekly Facebook and Instagram post and its picture use these. When a holiday falls in the week, the post says what the Brewhouse is doing that day. Nothing needs typing each week.</p>' +
      (status ? '<div class="msg' + (statusKind === 'ok' ? ' ok' : '') + '" role="status">' + esc(status) + '</div>' : '') + (pr ? '<div class="msg" role="alert" id="hol-problem">' + esc(pr) + '</div>' : '') +
      '<div class="card"><b>Regular hours</b><p class="help" style="margin-bottom:0" id="hol-regular">' + esc(H.hoursLine(draft)) + ' Closed the other days.</p></div>' +
      '<h3>Holidays, by the next date</h3>' + rows.map(function (r) { return rowHTML(r.def, r.next, today); }).join('') +
      '</div><div class="bar" id="bar">' + barHTML() + '</div>';
  }
  function repaintBar() { var b = document.getElementById('bar'); if (b) b.innerHTML = barHTML(); var p = problem(), el = document.getElementById('hol-problem'); if (!!p !== !!el) render(); else if (el) el.textContent = p; }

  /* ---------- actions ---------- */
  function pull() {
    loading = true; loadError = ''; render();
    return getFile().then(function (r) {
      saved = H.clean(r.missing ? null : r.json); sha = r.missing ? '' : r.sha; draft = clone(saved); loading = false; render();
    }).catch(function (e) { loading = false; loadError = netMsg(e); render(); });
  }
  function doSave() {
    if (!isDirty() || problem() || busy) return;
    busy = true; status = ''; render();
    var out = H.clean(draft);
    putFile(out, sha).then(function (s) { sha = s; saved = clone(out); draft = clone(out); busy = false; status = 'Saved. The next weekly post and picture will use this.'; statusKind = 'ok'; render(); window.scrollTo(0, 0); })
      .catch(function (e) { busy = false; status = netMsg(e); statusKind = 'warn'; render(); window.scrollTo(0, 0); });
  }
  root.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var a = el.dataset.act, id = el.dataset.id;
    if (a === 'retry') pull();
    else if (a === 'edit') { openId = openId === id ? '' : id; status = ''; render(); }
    else if (a === 'mode') { draft.holidays[id].mode = el.dataset.mode; status = ''; render(); }
    else if (a === 'save') doSave();
  });
  root.addEventListener('input', function (e) {
    var el = e.target; if (!el.dataset || !el.dataset.f) return;
    var s = draft.holidays[el.dataset.id]; if (!s) return;
    if (el.dataset.f === 'greeting') s.greeting = el.value; else s[el.dataset.f] = el.value;
    status = ''; repaintBar();
  });
  if (cfg) pull(); else render();
})();
