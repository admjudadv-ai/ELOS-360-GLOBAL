/* Elos 360° Global — painel "Bancos" dentro do menu de cada software (servidor próprio), sem botão por fora.
   Fala com /api/bancos, que repassa ao serviço ELOS Bancos. Aparece só para a coordenação. */
(function () {
  'use strict';
  if (window.__elosBancos) return; window.__elosBancos = 1;
  var H = { 'Content-Type': 'application/json', 'X-Elos': '1' };
  var BANCOS = { mp: 'Mercado Pago', asaas: 'Asaas', c6: 'C6 Bank' };
  var hoje = function () { return new Date().toISOString().slice(0, 10); };
  var diasAtras = function (n) { var d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var brl = function (v) { return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); };
  var fmtD = function (d) { d = String(d || '').slice(0, 10); return d ? d.split('-').reverse().join('/') : ''; };
  function call(tool, args) {
    return fetch('/api/bancos/' + tool, { method: 'POST', headers: H, credentials: 'same-origin', body: JSON.stringify(args || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('erro ' + r.status)); return j; }); });
  }
  var lista = function (x) { return Array.isArray(x) ? x : (x && (x.cobrancas || x.itens || x.resultados || x.data)) || []; };

  var CSS = '#ebk-b{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9990;border:0;border-radius:999px;padding:10px 16px;background:#009ee3;color:#fff;font:700 13px system-ui,sans-serif;box-shadow:0 6px 20px #0004;cursor:pointer}' +
    '@media(max-width:900px){#ebk-b{bottom:calc(78px + env(safe-area-inset-bottom,0px));padding:9px 13px;font-size:12px}}' +
    '#ebk{position:fixed;inset:0;z-index:9995;background:#07142acc;display:none;align-items:stretch;justify-content:flex-end}#ebk.on{display:flex}' +
    '#ebk .p{background:#fff;color:#0b1f3a;width:min(560px,100%);height:100%;overflow:auto;padding:18px;font:14px/1.45 system-ui,sans-serif;box-sizing:border-box}' +
    '#ebk h2{margin:0 0 4px;font-size:19px}#ebk h3{margin:18px 0 8px;font-size:15px}#ebk .mut{color:#5b6b82;font-size:12.5px}' +
    '#ebk .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}#ebk .sp{flex:1}' +
    '#ebk button{border:0;border-radius:10px;padding:9px 13px;background:#0d2a6b;color:#fff;font:600 13px system-ui;cursor:pointer}#ebk button.l{background:#eef2fa;color:#0b1f3a}#ebk button.mp{background:#009ee3}' +
    '#ebk input,#ebk select{font:inherit;padding:8px 10px;border:1px solid #d9e2ee;border-radius:9px;box-sizing:border-box;max-width:100%}' +
    '#ebk label{display:grid;gap:3px;font-size:12px;color:#5b6b82;flex:1 1 150px}' +
    '#ebk table{width:100%;border-collapse:collapse;font-size:13px}#ebk td,#ebk th{padding:7px 5px;border-bottom:1px solid #e6ebf3;text-align:left}#ebk td.n{text-align:right;white-space:nowrap}' +
    '#ebk .tag{display:inline-block;padding:2px 8px;border-radius:20px;font-size:11.5px;font-weight:700;background:#eef2fa}#ebk .ok{background:#dff3e8;color:#11643f}#ebk .bad{background:#fde3d6;color:#9a3412}' +
    '#ebk .msg{margin:8px 0;padding:9px 11px;border-radius:10px;background:#f4f6fb;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}#ebk .msg.e{background:#fde3d6;color:#7a2a0a}' +
    '#ebk .card{border:1px solid #e6ebf3;border-radius:14px;padding:12px;margin-top:10px}';

  var B = 'mp', cobrancas = [], ext = [];
  function ui() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var btn = { onclick: null };
    var ov = document.createElement('div'); ov.id = 'ebk';
    ov.innerHTML = '<div class="p" role="dialog" aria-label="Bancos"><div class="row"><div><h2>Bancos</h2><div class="mut">Ligado ao servidor ELOS Bancos. As chaves ficam só no servidor.</div></div><span class="sp"></span><button class="l" data-x>Fechar</button></div>' +
      '<div class="row" style="margin-top:12px"><label>Banco<select id="ebk-bk">' + Object.keys(BANCOS).map(function (k) { return '<option value="' + k + '">' + BANCOS[k] + '</option>'; }).join('') + '</select></label><span id="ebk-st" class="mut"></span></div>' +
      '<div id="ebk-m"></div>' +
      '<h3>Emitir cobrança</h3><form id="ebk-f" class="card"><div class="row">' +
      '<label>Pagador<input name="cliente_nome" required maxlength="120"></label><label>CPF ou CNPJ<input name="cpf_cnpj" maxlength="20"></label></div><div class="row">' +
      '<label>E-mail<input name="email" type="email" maxlength="120"></label><label>Valor (R$)<input name="valor" required inputmode="decimal" placeholder="97,00"></label><label>Vencimento<input name="vencimento" type="date" required></label></div><div class="row">' +
      '<label>Descrição<input name="descricao" required maxlength="140" placeholder="ELOS FINANCE IS11 - Essencial mensal"></label><label>Forma<select name="forma"><option value="pix">Pix</option><option value="boleto">Boleto</option><option value="ambos">Pix e boleto (Asaas)</option><option value="cartao">Cartão (Asaas)</option></select></label></div>' +
      '<div class="row" style="margin-top:8px"><button class="mp" type="submit">Emitir no banco</button><span class="mut">Boleto do Mercado Pago pede endereço do pagador; use Pix ou o Asaas.</span></div></form>' +
      '<h3>Cobranças</h3><div class="row"><select id="ebk-fs"><option value="abertas">Abertas</option><option value="pagas">Pagas</option><option value="vencidas">Vencidas</option></select><button class="l" id="ebk-lr">Atualizar</button></div><div id="ebk-l" class="card"><span class="mut">Toque em Atualizar.</span></div>' +
      '<h3>Extrato para conciliação</h3><div class="row"><label>De<input type="date" id="ebk-i"></label><label>Até<input type="date" id="ebk-e"></label><button class="l" id="ebk-xr">Buscar</button><button class="l" id="ebk-xc">Baixar CSV</button></div>' +
      '<div class="mut" style="margin-top:4px">O CSV entra no ELOS FINANCE em Conciliação bancária → Importar OFX ou CSV.</div><div id="ebk-x" class="card"><span class="mut">Escolha o período e toque em Buscar.</span></div></div>';
    document.body.appendChild(ov);
    /* item "Bancos" no menu lateral do próprio software (refeito sempre que o menu é redesenhado) */
    function porNoMenu() {
      var nav = document.getElementById('nav'); if (!nav || nav.querySelector('[data-ebk]')) return;
      var a = document.createElement('a'); a.href = '#'; a.setAttribute('data-ebk', '1'); a.setAttribute('role', 'button');
      a.innerHTML = '<i>🏦</i>Bancos'; a.onclick = function (e) { e.preventDefault(); btn.onclick(); };
      var sec = document.createElement('div'); sec.className = 'sec'; sec.setAttribute('data-ebk', '1'); sec.textContent = 'FINANCEIRO';
      nav.appendChild(sec); nav.appendChild(a);
    }
    porNoMenu(); new MutationObserver(porNoMenu).observe(document.body, { childList: true, subtree: true });
    window.elosBancosAbrir = function () { btn.onclick(); };
    var $ = function (s) { return ov.querySelector(s); };
    $('#ebk-i').value = diasAtras(30); $('#ebk-e').value = hoje(); $('[name=vencimento]').value = diasAtras(-3);
    var msg = function (t, e) { $('#ebk-m').innerHTML = t ? '<div class="msg' + (e ? ' e' : '') + '">' + esc(t) + '</div>' : ''; };
    btn.onclick = function () { ov.classList.add('on'); status(); };
    ov.addEventListener('click', function (ev) { if (ev.target === ov || ev.target.hasAttribute('data-x')) ov.classList.remove('on'); });
    $('#ebk-bk').onchange = function (e) { B = e.target.value; status(); };
    function status() {
      $('#ebk-st').textContent = 'verificando…';
      call('status_bancos').then(function (s) {
        var b = (s.bancos || {})[B] || {};
        $('#ebk-st').innerHTML = '<span class="tag ' + (b.configurado ? 'ok' : 'bad') + '">' + (b.configurado ? 'conectado' : 'sem chave') + '</span> <span class="mut">modo ' + esc(s.modo || '') + '</span>';
        if (!b.configurado) msg('Este banco ainda não tem chave no servidor ELOS Bancos. Cadastre na Render (elos-bancos → Environment).', true); else msg('');
      }).catch(function (e) { $('#ebk-st').textContent = ''; msg(e.message, true); });
    }
    $('#ebk-f').onsubmit = function (ev) {
      ev.preventDefault();
      var f = new FormData(ev.target), o = {};
      f.forEach(function (v, k) { if (String(v).trim()) o[k] = String(v).trim(); });
      o.valor = Number(String(o.valor || '').replace(/\./g, '').replace(',', '.'));
      if (!(o.valor > 0)) return msg('Valor inválido.', true);
      o.banco = B; o.referencia = 'elos-' + Date.now().toString(36);
      msg('Emitindo no ' + BANCOS[B] + '…');
      call('criar_cobranca', o).then(function (r) {
        var linhas = ['Cobrança emitida no ' + BANCOS[B] + '.'];
        if (r.id) linhas.push('Id: ' + r.id);
        if (r.pix_copia_cola) linhas.push('Pix copia e cola: ' + r.pix_copia_cola);
        if (r.linha_digitavel) linhas.push('Linha digitável: ' + r.linha_digitavel);
        if (r.link) linhas.push('Link: ' + r.link);
        msg(linhas.join('\n')); ev.target.reset(); $('[name=vencimento]').value = diasAtras(-3); listar();
      }).catch(function (e) { msg(e.message, true); });
    };
    function listar() {
      $('#ebk-l').innerHTML = '<span class="mut">carregando…</span>';
      call('listar_cobrancas', { banco: B, status: $('#ebk-fs').value, limite: 50 }).then(function (r) {
        cobrancas = lista(r);
        $('#ebk-l').innerHTML = cobrancas.length ? '<table><tr><th>Vencimento</th><th>Pagador / descrição</th><th>Situação</th><th class="n">Valor</th><th></th></tr>' + cobrancas.map(function (c, i) {
          return '<tr><td>' + fmtD(c.vencimento || c.criado_em) + '</td><td>' + esc(c.cliente || c.pagador || '') + '<div class="mut">' + esc(c.descricao || '') + '</div></td><td><span class="tag ' + (/pag|aprov/i.test(c.status) ? 'ok' : /venc|cancel/i.test(c.status) ? 'bad' : '') + '">' + esc(c.status || '') + '</span></td><td class="n">' + brl(c.valor) + '</td><td>' + (/pag|cancel/i.test(c.status || '') ? '' : '<button class="l" data-c="' + i + '">Cancelar</button>') + '</td></tr>';
        }).join('') + '</table>' : '<span class="mut">Nenhuma cobrança.</span>';
      }).catch(function (e) { $('#ebk-l').innerHTML = '<div class="msg e">' + esc(e.message) + '</div>'; });
    }
    $('#ebk-lr').onclick = listar; $('#ebk-fs').onchange = listar;
    $('#ebk-l').addEventListener('click', function (ev) {
      var i = ev.target.getAttribute && ev.target.getAttribute('data-c'); if (i == null) return;
      var c = cobrancas[+i]; if (!c || !confirm('Cancelar a cobrança de ' + brl(c.valor) + ' no ' + BANCOS[B] + '?')) return;
      call('cancelar_cobranca', { banco: B, id: String(c.id) }).then(function () { msg('Cobrança cancelada.'); listar(); }).catch(function (e) { msg(e.message, true); });
    });
    function extrato() {
      $('#ebk-x').innerHTML = '<span class="mut">carregando…</span>';
      return call('extrato', { banco: B, inicio: $('#ebk-i').value, fim: $('#ebk-e').value }).then(function (r) {
        ext = lista(r);
        var tot = ext.reduce(function (s, x) { return s + (+x.valor || 0); }, 0);
        $('#ebk-x').innerHTML = ext.length ? '<table><tr><th>Data</th><th>Descrição</th><th class="n">Valor</th></tr>' + ext.map(function (x) { return '<tr><td>' + fmtD(x.data) + '</td><td>' + esc(x.descricao || '') + '</td><td class="n">' + brl(x.valor) + '</td></tr>'; }).join('') + '<tr><th colspan="2">Total recebido</th><th class="n">' + brl(tot) + '</th></tr></table>' : '<span class="mut">Nenhuma movimentação no período.</span>';
        return ext;
      }).catch(function (e) { $('#ebk-x').innerHTML = '<div class="msg e">' + esc(e.message) + '</div>'; return []; });
    }
    $('#ebk-xr').onclick = extrato;
    $('#ebk-xc').onclick = function () {
      (ext.length ? Promise.resolve(ext) : extrato()).then(function (L) {
        if (!L.length) return msg('Nada para baixar no período.', true);
        var q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; };
        var csv = 'data;descricao;valor;id\n' + L.map(function (x) { return [String(x.data || '').slice(0, 10), q(x.descricao), String(+x.valor || 0).replace('.', ','), q(x.id_pagamento || '')].join(';'); }).join('\n');
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
        a.download = 'extrato-' + B + '-' + $('#ebk-i').value + '-a-' + $('#ebk-e').value + '.csv'; document.body.appendChild(a); a.click(); a.remove();
      });
    };
  }
  function start() {
    fetch('/api/bancos', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) ui(); }).catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
