/* Facebook post screen. Every Saturday at 5 PM Pacific a draft of "this week at McMillin Farm" for the COMING Monday-to-Sunday week is written
   into facebook.json by a GitHub job and emailed to the approver, with a picture for each Page (Brewhouse and Collective). This screen shows it:
   edit the text, swap either picture, Approve, Skip, or Refresh Calendar.
   NOTHING goes to Facebook or Instagram until a person approves. An approved post is sent by the GitHub job on Sunday at 10 AM (the day before the week
   starts) to both Facebook Pages and both Instagram accounts; approval can be cancelled until then. Approving after Sunday 10 AM posts right away: the phone
   then commits facebook-request.json, which starts the GitHub job at once. The Facebook keys are secrets kept in GitHub; the phone never sees them.
   A picture a person chooses is fitted to Instagram's shape on the phone, saved in facebook-img/ and recorded in facebook.json at once (no Save button).
   Refresh Calendar rewrites the text and marks the generated pictures out of date (it also reads holidays.json, the Holiday hours list in the Events tab) and commits
   facebook-pictures-request.json, which starts the job that remakes them and adds the week's event flyers after them (up to 10 pictures in all).
   More pictures: "Add more pictures" saves each chosen photo (padded to 4:5 so Instagram never crops it); Remove, Earlier and Put it back change the order.
   It uses the access key saved on the Home page, under Setup. */
(function () {
  var L = window.EventsLib, F = window.FacebookLib, H = window.HolidaysLib, esc = L.esc;
  var CFG_KEY = 'calendar.cfg';   // not 'taplist.cfg': the tap list site shares this web address and has its own key
  var FILE = 'facebook.json', REQ = 'facebook-request.json';
  var POLL_MS = 6000, POLL_MAX_MS = 8 * 60 * 1000, PICS_REQ = 'facebook-pictures-request.json';

  var root = document.getElementById('root');
  var cfg = readCfg();
  var data = null;           // facebook.json
  var holidays = {};         // holidays.json (the Holiday hours list); {} when there is none
  var sha = '';              // GitHub's version id of facebook.json ('' = the file does not exist yet)
  var text = '';             // what is in the box
  var weekStart = '';        // the Pacific Monday this screen is about
  var loading = false, loadError = '', busy = false, sending = false;
  var status = '', statusKind = 'warn';
  var timer = null;
  var thumbs = {};           // picture path -> what to show: an address (object URL), null while loading, false if it is not there
  var waitingPictures = false, picTimer = null, collOpen = false;

  function readCfg() {
    try { var c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); return (c && c.owner && c.repo && c.token) ? c : null; }
    catch (e) { return null; }
  }

  /* ---------- GitHub ---------- */
  function b64enc(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(bin);
  }
  function b64dec(b64) {
    var bin = atob(String(b64).replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function ghUrl(path) { return 'https://api.github.com/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) + '/contents/' + path; }
  function ghHeaders() { return { 'Authorization': 'Bearer ' + cfg.token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }; }
  function explain(res) {
    if (res.status === 401) return 'GitHub rejected the access key. It may be mistyped or expired. Go Home, tap Setup and paste a new one.';
    if (res.status === 403) return 'GitHub refused this request. The access key may lack permission, or GitHub is limiting requests. Wait a few minutes and try again.';
    if (res.status === 404) return 'GitHub could not find the project. Go Home, tap Setup and check the username and repository name.';
    if (res.status === 409 || res.status === 422) return 'Someone saved a change first. Reload this page to get the latest, then redo your change.';
    return 'GitHub returned an error (' + res.status + ').';
  }
  function netMsg(e) {
    var m = (e && e.message) || String(e);
    return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Could not reach GitHub. Check your internet connection and try again.' : m;
  }
  /* A file that does not exist yet is not an error: {missing:true}. */
  function getFile(path) {
    return fetch(ghUrl(path), { headers: ghHeaders(), cache: 'no-store' }).then(function (res) {
      if (res.status === 404) return { missing: true };
      if (!res.ok) throw new Error(explain(res));
      return res.json();
    }).then(function (j) {
      if (j.missing) return j;
      if (!j.content) throw new Error('That file is empty or too large.');
      return { json: JSON.parse(b64dec(j.content)), sha: j.sha };
    });
  }
  function putFile(path, obj, fileSha, message) {
    var body = { message: message, content: b64enc(JSON.stringify(obj, null, 1) + '\n') };
    if (fileSha) body.sha = fileSha;
    return fetch(ghUrl(path), { method: 'PUT', cache: 'no-store', headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders()), body: JSON.stringify(body) })
      .then(function (res) { if (!res.ok) throw new Error(explain(res)); return res.json(); })
      .then(function (j) { return j.content && j.content.sha; });
  }
  /* A new picture file (never replaces one: the name is new every time). content is base64. */
  function putBinary(path, b64, message) {
    return fetch(ghUrl(path), { method: 'PUT', cache: 'no-store', headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders()), body: JSON.stringify({ message: message, content: b64 }) })
      .then(function (res) { if (!res.ok) throw new Error(explain(res)); return res.json(); });
  }
  /* What a saved picture looks like, fetched with the key (the site itself can lag a minute behind a save). */
  function loadThumb(path) {
    if (thumbs[path] !== undefined) return;
    thumbs[path] = null;
    fetch(ghUrl(path), { cache: 'no-store', headers: Object.assign({}, ghHeaders(), { 'Accept': 'application/vnd.github.raw+json' }) })
      .then(function (res) { if (!res.ok) throw new Error('missing'); return res.blob(); })
      .then(function (b) { thumbs[path] = URL.createObjectURL(b); render(); })
      .catch(function () { thumbs[path] = false; render(); });
  }
  function getPublic(file) {
    return fetch(file + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('Could not read ' + file + ' (' + r.status + ').'); return r.json(); });
  }

  /* ---------- the data ---------- */
  function normalize(d) {
    d = (d && typeof d === 'object') ? d : {};
    if (!d.settings || typeof d.settings !== 'object') d.settings = { link: '' };
    if (!d.weeks || typeof d.weeks !== 'object') d.weeks = {};
    return d;
  }
  function cur() { return data && data.weeks[weekStart] || null; }
  function savedText() { var c = cur(); return c ? String(c.message || '') : ''; }
  function late() { return F.postDue(weekStart, new Date()); }   // the Sunday 10 AM before this week has passed: approving posts right away
  function isDirty() { var c = cur(); return !!c && c.status === 'draft' && text !== savedText(); }
  function setCur(patch) {
    var c = cur() || { status: 'draft', message: '', eventCount: 0, fbPostId: null, lastError: null, createdAt: new Date().toISOString(), postedAt: null };
    data.weeks[weekStart] = Object.assign(c, patch);
  }
  function saveData(msg) {
    data.updated = new Date().toISOString();
    return putFile(FILE, data, sha, msg).then(function (s) { sha = s; });
  }

  /* ---------- pictures ---------- */
  function picsNow() { return F.picturesOf(weekStart, cur()); }
  function picturesReady() {
    var c = cur(); if (!c || !F.itemCount(c)) return true;
    var p = picsNow(), ex = F.extrasOf(c);
    return !c.picturesStale && !waitingPictures && F.TARGETS.every(function (t) { return thumbs[p[t.key].path] !== false; }) && ex.every(function (x) { return thumbs[x.path] !== false; });
  }
  /* A chosen picture, shrunk if it is huge and padded with plain bars if its shape is outside Instagram's range (4:5 tall up to 1.91:1 wide), as a JPEG. */
  function fitPicture(file, exact) {
    var MIN = 0.8, MAX = exact ? 0.8 : 1.91, MAXW = 1440, MAXH = 1800;
    return new Promise(function (ok, bad) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight; URL.revokeObjectURL(url);
        if (!w || !h) return bad(new Error('That file could not be read as a picture. Choose a JPEG or PNG.'));
        var cw = w, ch = h, fitted = '', r = w / h;
        if (r < MIN) { cw = Math.ceil(h * MIN); fitted = 'sides'; } else if (r > MAX) { ch = Math.ceil(w / MAX); fitted = 'ends'; }   // exact: anything but 4:5 itself is padded
        var k = Math.min(1, MAXW / cw, MAXH / ch), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(cw * k)); c.height = Math.max(1, Math.round(ch * k));
        var g = c.getContext('2d'); g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, Math.round((cw - w) / 2 * k), Math.round((ch - h) / 2 * k), Math.round(w * k), Math.round(h * k));
        c.toBlob(function (blob) {
          if (!blob) return bad(new Error('That picture could not be prepared. Try another one.'));
          var fr = new FileReader();
          fr.onload = function () { ok({ blob: blob, b64: String(fr.result).split(',')[1], fitted: fitted }); };
          fr.onerror = function () { bad(new Error('That picture could not be prepared. Try another one.')); };
          fr.readAsDataURL(blob);
        }, 'image/jpeg', 0.9);
      };
      img.onerror = function () { URL.revokeObjectURL(url); bad(new Error('That file could not be read as a picture. Choose a JPEG or PNG.')); };
      img.src = url;
    });
  }

  function pull(keepText) {
    loading = true; loadError = ''; render();
    return getPublic('holidays.json').catch(function () { return {}; }).then(function (h) { holidays = h || {}; return getFile(FILE); }).then(function (r) {
      data = normalize(r.missing ? null : r.json); sha = r.missing ? '' : r.sha; weekStart = F.weekInfo(new Date()).weekStart;
      if (!keepText || !cur()) text = savedText();
      loading = false; render();
      if (cur() && cur().picturesStale && !waitingPictures) { waitingPictures = true; pollPictures(Date.now()); }
    }).catch(function (e) { loading = false; loadError = netMsg(e); render(); });
  }

  /* ---------- screens ---------- */
  var BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  function hdrHTML() { return '<div class="top hdr"><a class="hm" href="events-manage.html" aria-label="Back to Events">' + BACK + '</a><h1>Facebook post</h1><span></span></div>'; }
  function statusHTML() { return status ? '<div class="msg' + (statusKind === 'ok' ? ' ok' : '') + '" role="status">' + esc(status) + '</div>' : ''; }
  var STATUS = { draft: 'Waiting for you', approved: 'Approved', posting: 'Posting…', posted: 'Posted', skipped: 'Skipped' };
  var ONCE = { 'brew-fb': 'Brewhouse on Facebook', 'brew-ig': 'Brewhouse on Instagram', 'coll-fb': 'Collective on Facebook', 'coll-ig': 'Collective on Instagram' };

  function buttonsHTML() {
    var c = cur(); if (!c) return '';
    var h = '';
    if (c.status === 'draft') {
      var ready = picturesReady();
      h += isDirty()
        ? '<button class="btn pri" data-act="save"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Saving…' : 'Save changes') + '</button>'
        : (late()
          ? '<button class="btn pri" data-act="post"' + (busy || sending || !text.trim() || !ready ? ' disabled' : '') + '>' + (sending ? 'Sending…' : 'Post to both Pages now') + '</button>'
          : '<button class="btn pri" data-act="approve"' + (busy || !text.trim() || !ready ? ' disabled' : '') + '>Approve for Sunday 10 AM</button>');
      h += '<button class="btn" data-act="rebuild"' + (busy ? ' disabled' : '') + '>Refresh Calendar</button>' +
        '<button class="btn" data-act="skip"' + (busy ? ' disabled' : '') + '>Skip this week</button>';
    } else if (c.status === 'approved') h += '<button class="btn pri" data-act="unapprove"' + (busy ? ' disabled' : '') + '>Cancel approval</button>';
    else if (c.status === 'skipped') h += '<button class="btn" data-act="rebuild"' + (busy ? ' disabled' : '') + '>Refresh Calendar</button>';
    return h;
  }
  function picturesHTML(c) {
    if (!F.itemCount(c) || c.status === 'skipped') return '';
    var locked = c.status !== 'draft', p = picsNow(), h = '<h3>Pictures</h3>';
    if (c.picturesStale || waitingPictures) h += '<p class="help" id="fb-pic-wait">Making the pictures. This takes about a minute.</p>';
    else if (F.TARGETS.some(function (t) { return thumbs[p[t.key].path] === false; })) h += '<p class="help" id="fb-pic-missing">A picture has not been made yet. Tap Refresh Calendar to make it.</p>';
    F.TARGETS.forEach(function (t) {
      var pic = p[t.key], url = thumbs[pic.path], mine = pic.src === 'custom', other = p[t.key === 'brew' ? 'coll' : 'brew'];
      if (url === undefined) loadThumb(pic.path);
      h += '<div class="pcard" data-card="' + t.key + '"><div class="phead"><b>' + esc(t.name) + '</b><div class="small">Facebook and Instagram ' + esc(t.handle) + '</div></div><div class="prow">' +
        '<div class="frame">' + (url ? '<img src="' + esc(url) + '" alt="The picture for ' + esc(t.name) + '">' : (url === false ? 'Not made yet' : 'Loading…')) + '</div><div class="pcol">' +
        '<span class="pill' + (mine ? ' mine' : '') + '">' + (mine ? 'Your picture' : 'Made for you') + '</span>' +
        (mine && pic.fitted ? '<p class="help sm">Fitted to the Instagram shape with ' + (pic.fitted === 'ends' ? 'plain bars above and below' : 'plain side bars') + '.</p>' : '');
      if (!locked) {
        h += '<div class="pbtns"><label class="btn' + (busy ? ' off' : '') + '">Replace picture<input type="file" accept="image/jpeg,image/png" data-pic="' + t.key + '"' + (busy ? ' disabled' : '') + '></label>';
        if (mine) {
          h += '<button class="btn" data-act="usedefault" data-pic="' + t.key + '"' + (busy ? ' disabled' : '') + '>Use the default picture</button>';
          if (other.path !== pic.path) h += '<button class="btn" data-act="useboth" data-pic="' + t.key + '"' + (busy ? ' disabled' : '') + '>Use for both Pages</button>';
        }
        h += '</div>';
      }
      h += '</div></div></div>';
    });
    return h + extrasHTML(c, locked);
  }
  /* The pictures after the first, the same on both Pages: the week's event flyers (from the calendar) and any she added. */
  function extrasHTML(c, locked) {
    var ex = F.extrasOf(c), total = 1 + ex.length, rem = (Array.isArray(c.removed) ? c.removed : []), titles = c.removedTitles || {};
    var gone = rem.filter(function (id) { return titles[id]; });
    if (!ex.length && locked && !gone.length) return '';
    var h = '<h3>Then these, the same on both Pages</h3>';
    if (!ex.length) h += '<p class="help">' + (locked ? 'No more pictures.' : 'No flyers on the calendar this week. Add your own if you want more than one picture.') + '</p>';
    ex.forEach(function (x, i) {
      var url = thumbs[x.path]; if (url === undefined) loadThumb(x.path);
      var meta = x.src === 'calendar' ? (x.date ? esc(L.dateParts(x.date).dowLong + ' ' + L.dateParts(x.date).month.slice(0, 3) + ' ' + L.dateParts(x.date).day) + ' ' : '') + '<span class="pill cal">From calendar</span>' : '<span class="pill mine">Your picture</span>';
      h += '<div class="xrow" data-xpath="' + esc(x.path) + '"><div class="xnum">' + (i + 2) + '</div><div class="xthumb">' + (url ? '<img src="' + esc(url) + '" alt="">' : '') + '</div><div class="xinfo"><b>' + esc(x.title || 'Your picture') + '</b><span class="small">' + (url === false ? 'Not made yet ' : '') + meta + '</span>' +
        (locked ? '' : '<div class="xbtns">' + (i ? '<button class="btn sm" data-act="earlier" data-path="' + esc(x.path) + '"' + (busy ? ' disabled' : '') + '>Earlier</button>' : '') + '<button class="btn sm" data-act="remove" data-path="' + esc(x.path) + '"' + (busy ? ' disabled' : '') + '>Remove</button></div>') + '</div></div>';
    });
    if (!locked) gone.forEach(function (id) {
      h += '<p class="left">Left out of this post: ' + esc(titles[id]) + ' <button class="btn sm" data-act="putback" data-id="' + esc(id) + '"' + (busy ? ' disabled' : '') + '>Put it back</button></p>';
    });
    if (c.leftOut && c.leftOut.length && !locked) h += '<div class="warn">' + c.leftOut.length + ' more flyer' + (c.leftOut.length === 1 ? '' : 's') + ' did not fit: ' + esc(c.leftOut.join(', ')) + '. Remove one above to make room, or leave ' + (c.leftOut.length === 1 ? 'it' : 'them') + ' out.</div>';
    h += '<div class="count2"><b>' + total + ' of ' + F.MAX_PICS + ' pictures</b><span class="small">' + F.MAX_PICS + ' is the most Instagram allows</span></div>';
    if (!locked) h += '<div class="pbtns"><label class="btn' + (busy || total >= F.MAX_PICS ? ' off' : '') + '">Add more pictures<input type="file" accept="image/jpeg,image/png" multiple data-more="1"' + (busy || total >= F.MAX_PICS ? ' disabled' : '') + '></label></div>';
    return h;
  }
  function holidayNoteHTML(c) {
    var n = H.notices(weekStart, holidays);
    if (!n.items.length || c.status === 'skipped') return '';
    var bits = n.items.map(function (it) { return esc(it.name) + ' (' + (it.kind === 'closed' ? 'closed' : it.kind === 'limited' ? 'open ' + H.rangeWord(it.open, it.close, '–') : it.kind === 'open' ? 'open as usual' : 'greeting only') + ')'; });
    return '<p class="help" id="fb-holidays">Holidays this week: ' + bits.join(', ') + '. Change them in <a href="holidays-manage.html">Holiday hours</a> in the Events tab.</p>';
  }
  function weekCardHTML() {
    var c = cur(), label = esc(F.weekLabel(weekStart));
    if (!c) {
      return '<div class="card"><b>This week</b><p class="help">No draft yet. It appears by itself on Saturday at 5 PM. You can also make it now from the calendar.</p>' +
        '<button class="btn pri" data-act="rebuild"' + (busy ? ' disabled' : '') + '>Make this week’s draft now</button></div>';
    }
    var h = '<div class="card"><div class="r"><div class="grow"><b>Week of ' + label + '</b></div><span class="pill ' + esc(c.status) + '">' + esc(STATUS[c.status] || c.status) + '</span></div>';
    if (c.status === 'skipped') h += '<p class="help">' + (F.itemCount(c) ? 'You skipped this week.' : 'Nothing on the events calendar this week, and no holiday, so there is nothing to post. If an event is added, tap Refresh Calendar.') + '</p>';
    h += holidayNoteHTML(c);
    if (c.status === 'posted') {
      var links = F.TARGETS.filter(function (t) { return c.results && c.results[t.key + '-fb']; }).map(function (t) {
        return ' <a href="https://www.facebook.com/' + encodeURIComponent(c.results[t.key + '-fb'].id) + '" target="_blank" rel="noopener">Open the ' + (t.key === 'brew' ? 'Brewhouse' : 'Collective') + ' post</a>';
      }).join(' ·') || (c.fbPostId ? ' <a href="https://www.facebook.com/' + encodeURIComponent(c.fbPostId) + '" target="_blank" rel="noopener">Open the post</a>' : '');
      h += '<p class="help" style="color:var(--ok)">Posted' + (c.postedAt ? ' ' + esc(new Date(c.postedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })) : '') + '.' + links + '</p>';
    }
    if (c.status === 'approved') h += '<p class="help" style="color:var(--ok)">Approved' + (c.approvedAt ? ' ' + esc(new Date(c.approvedAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })) : '') + '. It goes to Facebook and Instagram by itself on ' + esc(F.postWhen(weekStart)) + '. To change the words or the pictures, cancel the approval first.</p>';
    if (c.status === 'posting') h += '<p class="help">The post is being sent. This takes about a minute. If it does not finish, look at the Facebook Page before trying again.</p>';
    if (c.lastError && c.status === 'draft') h += '<div class="err" role="alert">Facebook or Instagram did not take the last try: ' + esc(c.lastError) + '</div>';
    var sent = Object.keys(c.results || {}).filter(function (k) { return ONCE[k]; });
    if (sent.length && c.status === 'draft') h += '<p class="help">Already posted: ' + esc(sent.map(function (k) { return ONCE[k]; }).join(', ')) + '. Approving again sends only the rest.</p>';
    if (!(c.status === 'skipped' && !F.itemCount(c))) {
      h += '<textarea class="in fbtext" id="fb-text" aria-label="The Facebook post"' + (c.status === 'draft' ? '' : ' readonly') + '>' + esc(text) + '</textarea>';
      if (c.status === 'draft') h += '<div class="count" id="fb-count">' + text.length + ' characters</div>';
      h += '<details class="coll" id="fb-coll"' + (collOpen ? ' open' : '') + '><summary>See the Collective post</summary><p class="help sm">The same words with the Collective’s name in the greeting, no line about the Brewhouse’s hours, and the Collective’s calendar link.</p><pre class="in fbtext collpre" id="fb-collpre">' + esc(F.forPage(text, 'coll', holidays, (data.settings && data.settings.link) || F.DEFAULT_LINK)) + '</pre></details>';
    }
    h += picturesHTML(c);
    h += '<div class="acts" id="fb-acts">' + buttonsHTML() + '</div>';
    if (c.status === 'draft' && isDirty()) h += '<p class="help" id="fb-note">Save your changes, then read the text once more before you post.</p>';
    return h + '</div>';
  }
  function historyHTML() {
    var keys = Object.keys(data.weeks).filter(function (k) { return k !== weekStart; }).sort().reverse().slice(0, 12);
    if (!keys.length) return '';
    return '<h2>Earlier weeks</h2><div class="card">' + keys.map(function (k) {
      var w = data.weeks[k]; return '<div class="hist"><span>' + esc(F.weekLabel(k)) + ' <span class="small">· ' + (w.eventCount || 0) + ' event' + (w.eventCount === 1 ? '' : 's') + '</span></span><span class="pill ' + esc(w.status) + '">' + esc(STATUS[w.status] || w.status) + '</span></div>';
    }).join('') + '</div>';
  }
  function render() {
    if (!cfg) { root.innerHTML = '<div class="m">' + hdrHTML() + '<div class="msg">This phone is not connected yet. Go Home and tap Setup.</div><p><a class="btn pri" href="manage.html">Go Home</a></p></div>'; return; }
    if (loading) { root.innerHTML = '<div class="m"><p class="small">Loading…</p></div>'; return; }
    if (loadError) { root.innerHTML = '<div class="m">' + hdrHTML() + '<div class="msg">' + esc(loadError) + '</div><p><button class="btn pri" data-act="retry">Try again</button></p></div>'; return; }
    root.innerHTML = '<div class="m">' + hdrHTML() +
      '<p class="help">Every Saturday at 5 PM this fills in by itself for the coming week, from the events calendar. Approve it and it posts on Sunday at 10 AM. Nothing goes to Facebook or Instagram unless you approve it.</p>' +
      statusHTML() + weekCardHTML() + historyHTML() + '</div>';
    grow();
  }
  function grow() { var b = document.getElementById('fb-text'); if (b) { b.style.height = 'auto'; b.style.height = (b.scrollHeight + 4) + 'px'; } }
  function repaintButtons() {
    var a = document.getElementById('fb-acts'); if (a) a.innerHTML = buttonsHTML();
    var n = document.getElementById('fb-note'), d = isDirty();
    if (n && !d) n.remove();
    if (!n && d && a) { var p = document.createElement('p'); p.className = 'help'; p.id = 'fb-note'; p.textContent = 'Save your changes, then read the text once more before you post.'; a.parentNode.appendChild(p); }
  }
  function say(msg, kind) { status = msg; statusKind = kind || 'warn'; render(); window.scrollTo(0, 0); }

  /* ---------- actions ---------- */
  function guard(fn, okMsg) {
    busy = true; status = ''; render();
    return fn().then(function () { busy = false; if (okMsg) { status = okMsg; statusKind = 'ok'; } render(); })
      .catch(function (e) { busy = false; status = netMsg(e); statusKind = 'warn'; render(); });
  }
  function doSave() { return guard(function () { setCur({ message: text, lastError: null }); return saveData('Facebook post: edited'); }, 'Saved.'); }
  function doSkip() { return guard(function () { setCur({ status: 'skipped' }); return saveData('Facebook post: skipped'); }, 'Skipped this week.'); }
  /* Asks the picture job to remake this week's generated pictures (it never touches one a person chose). The phone then waits for it. */
  function requestPictures() {
    return getFile(PICS_REQ).then(function (r) {
      return putFile(PICS_REQ, { weekStart: weekStart, at: new Date().toISOString() }, r.missing ? '' : r.sha, 'Facebook pictures: remake');
    }).then(function () { waitingPictures = true; pollPictures(Date.now()); });
  }
  function pollPictures(started) {
    clearTimeout(picTimer);
    picTimer = setTimeout(function () {
      getFile(FILE).then(function (r) {
        if (r.missing) throw new Error('facebook.json is missing.');
        var c = r.json && r.json.weeks && r.json.weeks[weekStart];
        if (!c || !c.picturesStale) {
          // Done: take the job's version of the week (the picture records), keep whatever is typed in the box.
          data = normalize(r.json); sha = r.sha; thumbs = {}; waitingPictures = false; render(); return;
        }
        if (Date.now() - started > POLL_MAX_MS) { waitingPictures = false; say('Still making the pictures, or the job did not run. Check back in a few minutes.'); return; }
        pollPictures(started);
      }).catch(function () { if (Date.now() - started > POLL_MAX_MS) { waitingPictures = false; render(); } else pollPictures(started); });
    }, POLL_MS);
  }
  function doRebuild() {
    if (cur() && text !== savedText() && !window.confirm('Your changes to the text will be thrown away and the post written again from the calendar. Go on?')) return;
    var needPics = false;
    return guard(function () {
      return Promise.all([getPublic('events.json'), getPublic('holidays.json').catch(function () { return {}; })]).then(function (both) {
        var raw = both[0]; holidays = both[1] || {};
        var made = F.makeWeek(raw, new Date(), data.settings.link || F.DEFAULT_LINK, holidays);
        weekStart = made.weekStart;
        var pics = F.picturesOf(weekStart, cur());
        needPics = F.itemCount(made) > 0;   // the job remakes the generated pictures and brings the event flyers up to date
        setCur({ status: F.itemCount(made) ? 'draft' : 'skipped', message: made.message, eventCount: made.eventCount, noticeCount: made.noticeCount, lastError: null, createdAt: new Date().toISOString(), pictures: pics });
        if (needPics) cur().picturesStale = true; else delete cur().picturesStale;
        text = made.message;
        return saveData('Facebook post: refreshed from the calendar');
      }).then(function () { if (needPics) return requestPictures(); });
    }, 'Calendar refreshed.');
  }

  /* ---------- pictures: choose, default, both ---------- */
  function savePictures(p, why) {
    setCur({ pictures: p });
    return saveData('Facebook post: ' + why);
  }
  function doReplace(key, file) {
    if (!file) return;
    guard(function () {
      return fitPicture(file).then(function (r) {
        var path = 'facebook-img/' + weekStart + '-' + key + '-mine-' + Date.now().toString(36) + '.jpg';
        return putBinary(path, r.b64, 'Facebook post: picture chosen for ' + weekStart).then(function () {
          thumbs[path] = URL.createObjectURL(r.blob);
          var p = picsNow(); p[key] = { src: 'custom', path: path, fitted: r.fitted };
          return savePictures(p, 'picture changed');
        });
      });
    });
  }
  /* Add more pictures: each chosen photo is padded to exactly 4:5 and saved as its own new file; one save of the record at the end. */
  function doAddMore(files) {
    var c = cur(), room = F.MAX_PICS - 1 - F.extrasOf(c).length;
    files = Array.prototype.slice.call(files || []);
    if (!files.length) return;
    var take = files.slice(0, Math.max(0, room)), skipped = files.length - take.length;
    if (!take.length) { say('Ten pictures is the most Instagram allows. Remove one first.'); return; }
    guard(function () {
      var added = [], stamp = Date.now().toString(36);
      return take.reduce(function (chain, file, i) {
        return chain.then(function () {
          return fitPicture(file, true).then(function (r) {
            var path = 'facebook-img/' + weekStart + '-more-' + stamp + '-' + i + '.jpg';
            return putBinary(path, r.b64, 'Facebook post: picture added for ' + weekStart).then(function () { thumbs[path] = URL.createObjectURL(r.blob); added.push({ src: 'mine', path: path, id: '', title: '', date: '', img: '' }); });
          });
        });
      }, Promise.resolve()).then(function () {
        setCur({ extras: F.extrasOf(cur()).concat(added) });
        if (skipped) status = skipped + ' picture' + (skipped === 1 ? ' was' : 's were') + ' not added: ten is the most Instagram allows.';
        return saveData('Facebook post: pictures added');
      });
    });
  }
  function doRemoveExtra(path) {
    guard(function () {
      var ex = F.extrasOf(cur()), x = ex.filter(function (e) { return e.path === path; })[0]; if (!x) return Promise.resolve();
      var patch = { extras: ex.filter(function (e) { return e.path !== path; }) };
      if (x.src === 'calendar' && x.id) {
        var rem = (cur().removed || []).slice(), t = Object.assign({}, cur().removedTitles || {});
        if (rem.indexOf(x.id) < 0) rem.push(x.id); t[x.id] = x.title; patch.removed = rem; patch.removedTitles = t;
      }
      setCur(patch); return saveData('Facebook post: picture removed');
    });
  }
  function doEarlier(path) {
    guard(function () {
      var ex = F.extrasOf(cur()), i = ex.map(function (e) { return e.path; }).indexOf(path); if (i < 1) return Promise.resolve();
      var t = ex[i - 1]; ex[i - 1] = ex[i]; ex[i] = t; setCur({ extras: ex }); return saveData('Facebook post: picture moved earlier');
    });
  }
  /* A removed flyer comes back only by the picture job (it makes the padded copy), so this asks it to run, like Refresh Calendar does. */
  function doPutBack(id) {
    guard(function () {
      var rem = (cur().removed || []).filter(function (x) { return x !== id; });
      setCur({ removed: rem, picturesStale: true });
      return saveData('Facebook post: picture put back').then(function () { return requestPictures(); });
    });
  }
  function doUseDefault(key) {
    guard(function () { var p = picsNow(); p[key] = { src: 'default', path: F.defaultPicture(weekStart, key), fitted: '' }; return savePictures(p, 'default picture back'); });
  }
  function doUseBoth(key) {
    guard(function () { var p = picsNow(), o = key === 'brew' ? 'coll' : 'brew'; p[o] = { src: 'custom', path: p[key].path, fitted: p[key].fitted }; return savePictures(p, 'one picture for both Pages'); });
  }
  function doApprove() {
    if (isDirty() || !text.trim()) return;
    if (!window.confirm('Approve this post?\n\nIt goes to both Facebook Pages and both Instagram accounts by itself on ' + F.postWhen(weekStart) + ', exactly as written and with the pictures shown. You can cancel the approval until then.')) return;
    guard(function () { setCur({ status: 'approved', approvedAt: new Date().toISOString(), lastError: null }); return saveData('Facebook post: approved for ' + weekStart); },
      'Approved. It goes to Facebook and Instagram on ' + F.postWhen(weekStart) + '.');
  }
  function doUnapprove() {
    guard(function () { setCur({ status: 'draft', approvedAt: null }); return saveData('Facebook post: approval cancelled'); }, 'Approval cancelled. Nothing will be posted unless you approve it again.');
  }
  function doPost() {
    if (isDirty() || !text.trim()) return;
    if (!window.confirm('Post to both Facebook Pages and both Instagram accounts now?\n\nThis goes public right away, exactly as written and with the pictures shown, and cannot be taken back from here.')) return;
    sending = true; busy = true; status = 'Sending to Facebook and Instagram. This takes a few minutes…'; statusKind = 'ok'; render();
    var before = (cur() && cur().lastError) || '';
    setCur({ status: 'approved', approvedAt: new Date().toISOString(), lastError: null });
    saveData('Facebook post: approved').then(function () { return getFile(REQ); }).then(function (r) {
      return putFile(REQ, { weekStart: weekStart, at: new Date().toISOString() }, r.missing ? '' : r.sha, 'Facebook post: send');
    }).then(function () { busy = false; poll(before, Date.now()); })
      .catch(function (e) { sending = false; busy = false; say(netMsg(e)); });
  }
  /* The GitHub job runs about a minute behind the tap. Look every few seconds until it says posted, or gives a reason. */
  function poll(beforeError, started) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      getFile(FILE).then(function (r) {
        if (r.missing) throw new Error('facebook.json is missing.');
        data = normalize(r.json); sha = r.sha;
        var c = cur();
        if (c && c.status === 'posted') { sending = false; status = 'Posted to Facebook and Instagram.'; statusKind = 'ok'; text = savedText(); render(); return; }
        if (c && c.status === 'draft' && c.lastError && c.lastError !== beforeError) { sending = false; text = savedText(); status = ''; render(); return; }
        if (Date.now() - started > POLL_MAX_MS) { sending = false; text = savedText(); say('Still working, or the job did not run. Check back in a few minutes; the status above changes by itself when Facebook answers.'); return; }
        poll(beforeError, started);
      }).catch(function () { if (Date.now() - started > POLL_MAX_MS) { sending = false; render(); } else poll(beforeError, started); });
    }, POLL_MS);
  }
  root.addEventListener('input', function (e) {
    if (e.target.id !== 'fb-text') return;
    text = e.target.value; grow();
    var c = document.getElementById('fb-count'); if (c) c.textContent = text.length + ' characters';
    var cp = document.getElementById('fb-collpre'); if (cp) cp.textContent = F.forPage(text, 'coll', holidays, (data.settings && data.settings.link) || F.DEFAULT_LINK);
    repaintButtons();
  });
  root.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var a = el.dataset.act;
    if (a === 'retry') pull();
    else if (a === 'save') doSave();
    else if (a === 'skip') { if (window.confirm('Skip this week? Nothing will be posted for it.')) doSkip(); }
    else if (a === 'rebuild') doRebuild();
    else if (a === 'post') doPost();
    else if (a === 'approve') doApprove();
    else if (a === 'unapprove') doUnapprove();
    else if (a === 'usedefault') doUseDefault(el.dataset.pic);
    else if (a === 'useboth') doUseBoth(el.dataset.pic);
    else if (a === 'remove') doRemoveExtra(el.dataset.path);
    else if (a === 'earlier') doEarlier(el.dataset.path);
    else if (a === 'putback') doPutBack(el.dataset.id);
  });
  root.addEventListener('toggle', function (e) { if (e.target && e.target.id === 'fb-coll') collOpen = e.target.open; }, true);
  root.addEventListener('change', function (e) {
    var el = e.target; if (!el || el.type !== 'file') return;
    if (el.dataset.more) { var fs = el.files; var arr = Array.prototype.slice.call(fs || []); el.value = ''; doAddMore(arr); return; }
    if (!el.dataset.pic) return;
    var f = el.files && el.files[0]; el.value = '';
    doReplace(el.dataset.pic, f);
  });

  if (cfg) pull(); else render();
})();
