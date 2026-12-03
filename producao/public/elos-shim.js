/* Elos 360° Global — liga as telas do sistema ao servidor próprio (banco PostgreSQL no Render). */
(function () {
  'use strict';
  if (window.claude) return;
  var H = { 'Content-Type': 'application/json', 'X-Elos': '1' };
  var VID = ''; try { VID = localStorage.getItem('e360vid') || ''; if (!/^[a-z0-9-]{16,64}$/i.test(VID)) { VID = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)); localStorage.setItem('e360vid', VID); } } catch (e) { VID = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 14); }
  H['X-Vid'] = VID;
  try { if (!sessionStorage.getItem('e360vs')) { sessionStorage.setItem('e360vs', '1'); setTimeout(function () { fetch('/api/visita', { method: 'POST', headers: H, credentials: 'same-origin', body: JSON.stringify({ vid: VID }) }).catch(function () {}); }, 1500); } } catch (e) {}
  function api(m, u, b) {
    return fetch(u, { method: m, headers: H, credentials: 'same-origin', body: b === undefined ? undefined : JSON.stringify(b) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.error || ('erro ' + r.status)); e.status = r.status; if (r.status === 401 && m !== 'GET') askLogin(); throw e; }
          return j;
        });
      });
  }
  var ME = { id: null, level: 'anon' };
  var meP = fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).catch(function () { return ME; }).then(function (m) { ME = m || ME; return ME; });

  /* tempo real */
  var subs = {}, es = null;
  function ensureES() {
    if (!ME.isOwner || es || !window.EventSource) return;
    es = new EventSource('/api/stream');
    es.onmessage = function (e) { try { var c = JSON.parse(e.data).col; (subs[c] || []).slice().forEach(function (f) { f(); }); } catch (_) {} };
  }
  function listen(col, f) {
    ensureES();
    var t = null, g = function () { clearTimeout(t); t = setTimeout(f, 120); };
    (subs[col] = subs[col] || []).push(g);
    return function () { subs[col] = (subs[col] || []).filter(function (x) { return x !== g; }); };
  }
  function newId() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  function clean(o) { return JSON.parse(JSON.stringify(o == null ? {} : o)); }
  function snap(id, r) { return { id: id, exists: !!r.exists, data: function () { return r.data; } }; }

  function docRef(col, id) {
    id = id || newId();
    var ref = {
      id: id,
      get: function () { return api('GET', '/api/d/' + col + '/' + encodeURIComponent(id)).then(function (r) { return snap(id, r); }); },
      set: function (o) { return api('PUT', '/api/d/' + col + '/' + encodeURIComponent(id), clean(o)); },
      update: function (o) { return api('PATCH', '/api/d/' + col + '/' + encodeURIComponent(id), clean(o)); },
      delete: function () { return api('DELETE', '/api/d/' + col + '/' + encodeURIComponent(id)); },
      onSnapshot: function (cb, err) {
        var alive = true;
        var run = function () { ref.get().then(function (s) { if (alive) cb(s); }).catch(function (e) { if (err) err(e); }); };
        run();
        var un = listen(col, run);
        return function () { alive = false; un(); };
      }
    };
    return ref;
  }
  function colRef(col) {
    var ref = {
      doc: function (id) { return docRef(col, id); },
      add: function (o) { var d = docRef(col); return d.set(o).then(function () { return d; }); },
      get: function () {
        return api('GET', '/api/c/' + col).then(function (rows) {
          var docs = rows.map(function (x) { return { id: x.id, exists: true, data: function () { return x.data; } }; });
          return { docs: docs, size: docs.length, empty: !docs.length, forEach: function (f) { docs.forEach(f); } };
        });
      },
      onSnapshot: function (cb, err) {
        var alive = true;
        var run = function () { ref.get().then(function (s) { if (alive) cb(s); }).catch(function (e) { if (err) err(e); }); };
        run();
        var un = listen(col, run);
        return function () { alive = false; un(); };
      }
    };
    return ref;
  }
  var DB = {
    collection: colRef,
    doc: function (p) { var a = String(p).split('/'); return docRef(a[0], a[1]); }
  };
  var USER = {
    id: function () { return Promise.resolve(ME.id); },
    me: function () { return Promise.resolve({ name: ME.name || '', email: ME.email || '' }); },
    isOwner: function () { return !!ME.isOwner; },
    canEdit: function () { return ME.level === 'interact' || ME.level === 'owner'; },
    profiles: function (ids) { return api('POST', '/api/profiles', { ids: ids }); },
    search: function (q) { return api('GET', '/api/users?q=' + encodeURIComponent(q || '')); }
  };
  /* IA dos aplicativos (Vini, Jacque, HELENA): texto, fotos tiradas na hora e documentos, pelo servidor da Elos */
  function toB64(f) {
    return new Promise(function (ok) {
      try {
        var t = String((f && f.type) || '');
        if (typeof f === 'string') { var m = /^data:(image\/[a-z]+);base64,(.*)$/i.exec(f); return ok(m ? { type: m[1].toLowerCase(), data: m[2] } : null); }
        if (!/^image\/(jpeg|png|webp|gif)$/i.test(t)) {
          /* fotos HEIC/outros formatos: converte para JPEG no próprio aparelho */
          var u = URL.createObjectURL(f), im = new Image();
          im.onload = function () { try { var k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k)); var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok({ type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] }); } catch (e) { ok(null); } };
          im.onerror = function () { URL.revokeObjectURL(u); ok(null); }; im.src = u; return;
        }
        var r = new FileReader();
        r.onload = function () { ok({ type: t.toLowerCase(), data: String(r.result).split(',')[1] }); };
        r.onerror = function () { ok(null); };
        r.readAsDataURL(f);
      } catch (e) { ok(null); }
    });
  }
  function msgText(c) { return typeof c === 'string' ? c : (Array.isArray(c) ? c.map(function (b) { return b && b.type === 'text' ? b.text : ''; }).join('\n') : String(c == null ? '' : c)); }
  function aiCall(msgs, opts, json) {
    opts = opts || {};
    var list = (Array.isArray(msgs) ? msgs : [{ role: 'user', content: msgs }]).map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', content: msgText(m.content) }; });
    var imgs = [];
    (Array.isArray(msgs) ? msgs : []).forEach(function (m) { (Array.isArray(m.content) ? m.content : []).forEach(function (b) { if (b && b.type === 'image' && b.source && b.source.data) imgs.push(Promise.resolve({ type: b.source.media_type, data: b.source.data })); }); });
    (opts.images || []).forEach(function (f) { imgs.push(toB64(f)); });
    return Promise.all(imgs).then(function (im) {
      return fetch('/api/ai/app', { method: 'POST', headers: H, credentials: 'same-origin', body: JSON.stringify({ app: document.title || '', messages: list, images: im.filter(Boolean), json: !!json }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ('erro ' + r.status)); e.code = j.code || (r.status === 429 ? 'rate_limited' : r.status === 403 || r.status === 401 ? 'not_granted' : 'unavailable'); throw e; } return j; }); });
    });
  }
  var SAMPLE = function (msgs, opts) { return aiCall(msgs, opts, false); };
  SAMPLE.json = function (prompt, opts) { return aiCall(prompt, opts, true); };
  SAMPLE.limits = function () { return Promise.resolve({ images: true }); };
  var DOWNLOADS = {
    save: function (o) {
      try {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([o.data], { type: 'text/csv;charset=utf-8' }));
        a.download = o.filename || 'elos.csv';
        document.body.appendChild(a); a.click(); a.remove();
        return Promise.resolve();
      } catch (e) { return Promise.reject(e); }
    }
  };
  /* conectores no servidor próprio: por enquanto o ELOS Bancos (Mercado Pago, Asaas, C6), só para a coordenação */
  var MCP = {
    servers: ['ELOS Bancos'],
    callTool: function (server, tool, args) {
      if (server !== 'ELOS Bancos') return Promise.reject(new Error('Conector indisponível no servidor próprio: ' + server));
      return api('POST', '/api/bancos/' + encodeURIComponent(tool), args || {});
    }
  };
  window.elosBancos = function (tool, args) { return MCP.callTool('ELOS Bancos', tool, args); };
  window.claude = {
    use: function (name) {
      return meP.then(function () {
        if (name === 'db') return DB;
        if (name === 'user') return ME.id ? USER : null;
        if (name === 'sample') return ME.ai ? SAMPLE : null;
        if (name === 'downloads') return DOWNLOADS;
        if (name === 'mcp') return ME.isOwner ? MCP : null;
        return null;
      });
    }
  };

  /* entrar / criar conta */
  var CSS = '#elosauth{position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9998;font:600 13px system-ui,sans-serif}' +
    '#elosauth button{border:0;border-radius:999px;padding:10px 16px;background:#0b1f3a;color:#fff;box-shadow:0 6px 20px #0004;cursor:pointer;font:inherit}' +
    '#elosauth button .g{color:#e8b84a}' +
    '#elosm{position:fixed;inset:0;background:#07142acc;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}' +
    '#elosm form{background:#fff;color:#0b1f3a;border-radius:18px;max-width:380px;width:100%;padding:22px;display:grid;gap:10px;font:15px system-ui,sans-serif}' +
    '#elosm h3{margin:0;font-size:20px}#elosm .eb{margin:0;letter-spacing:.2em;font-size:11px;font-weight:700;color:#b8892a}' +
    '#elosm label{display:grid;gap:4px;font-size:12px;color:#5b6b82}#elosm input{font:inherit;padding:10px;border:1px solid #d9e2ee;border-radius:10px}' +
    '#elosm .p{background:#1565d8;color:#fff;border:0;border-radius:10px;padding:12px;font-weight:700;cursor:pointer;font:inherit}' +
    '#elosm .lnk{background:none;border:0;color:#1565d8;cursor:pointer;font:inherit;text-decoration:underline}' +
    '#elosm .err{color:#d33;font-size:13px;min-height:1em;margin:0}#elosm .mut{font-size:12px;color:#5b6b82;margin:0}';
  function el(h) { var d = document.createElement('div'); d.innerHTML = h; return d.firstChild; }
  function askLogin(mode) {
    if (document.getElementById('elosm')) return;
    var reg = mode === 'reg';
    var m = el('<div id="elosm" role="dialog" aria-modal="true" aria-labelledby="elosmt"><form>' +
      '<p class="eb">ELOS 360° GLOBAL</p><h3 id="elosmt">' + (reg ? 'Criar conta' : 'Entrar') + '</h3>' +
      (reg ? '<label>Nome completo<input name="name" autocomplete="name" required></label>' : '') +
      '<label>E-mail<input name="email" type="email" autocomplete="email" required></label>' +
      '<label>Senha' + (reg ? ' (mínimo 10 caracteres)' : '') + '<input name="pass" type="password" autocomplete="' + (reg ? 'new-password' : 'current-password') + '" minlength="' + (reg ? 10 : 1) + '" required></label>' +
      '<p class="err" aria-live="polite"></p><button class="p">' + (reg ? 'Criar conta' : 'Entrar') + '</button>' +
      '<p class="mut">' + (reg ? 'Já tem conta? ' : 'Ainda não tem conta? ') + '<button type="button" class="lnk" data-sw>' + (reg ? 'Entrar' : 'Criar conta') + '</button> · <button type="button" class="lnk" data-x>Fechar</button></p>' +
      (reg ? '<p class="mut">Após criar a conta, a coordenação libera os setores do seu acesso.</p>' : '') +
      '</form></div>');
    document.body.appendChild(m);
    var f = m.querySelector('form');
    m.querySelector('[data-x]').onclick = function () { m.remove(); };
    m.querySelector('[data-sw]').onclick = function () { m.remove(); askLogin(reg ? 'login' : 'reg'); };
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    f.onsubmit = function (e) {
      e.preventDefault();
      var fd = new FormData(f), b = f.querySelector('.p'), er = f.querySelector('.err');
      b.disabled = true; er.textContent = '';
      api('POST', reg ? '/api/register' : '/api/login', { name: fd.get('name') || '', email: fd.get('email'), pass: fd.get('pass') })
        .then(function (result) {
          if (!result.pending) return location.reload();
          f.innerHTML = '<h3 id="elosmt">Cadastro recebido</h3><p>Seu acesso depende da aprovação da administração. Depois da aprovação, entre com seu e-mail e senha.</p><button type="button" class="p">Fechar</button>';
          f.querySelector('button').onclick = function () { m.remove(); };
          f.querySelector('button').focus();
        })
        .catch(function (x) { er.textContent = x.message; b.disabled = false; });
    };
    setTimeout(function () { var i = f.querySelector('input'); if (i) i.focus(); }, 30);
  }
  window.elosLogin = askLogin;
  function mountBtn() {
    var s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s);
    var w = document.createElement('div'); w.id = 'elosauth';
    if (ME.id) {
      w.innerHTML = '<button type="button" title="Sair da conta">Sair · <span class="g">' + String(ME.name || ME.email || '').replace(/[<>&"]/g, '').slice(0, 24) + '</span></button>';
      w.firstChild.onclick = function () { api('POST', '/api/logout', {}).finally(function () { location.reload(); }); };
    } else {
      w.innerHTML = '<button type="button">Entrar · <span class="g">Criar conta</span></button>';
      w.firstChild.onclick = function () { askLogin(); };
    }
    document.body.appendChild(w);
  }
  meP.then(function () { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountBtn); else mountBtn(); });
})();
