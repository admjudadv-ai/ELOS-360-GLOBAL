'use strict';
/*
 * Elos 360° Global — ponte com o servidor ELOS Bancos (Mercado Pago, Asaas, C6).
 * As chaves dos bancos ficam só no serviço elos-bancos; aqui guardamos apenas o endereço
 * secreto do conector (ELOS_BANCOS_MCP_URL), lido do ambiente da Render.
 * Só a coordenação usa estas rotas.
 */
const FERRAMENTAS = new Set(['status_bancos', 'criar_cobranca', 'consultar_cobranca', 'listar_cobrancas', 'cancelar_cobranca', 'extrato']);
const ESCRITA = new Set(['criar_cobranca', 'cancelar_cobranca']);

module.exports = function bancos(app, { onlyOwner, audit, limited }) {
  const URL_MCP = String(process.env.ELOS_BANCOS_MCP_URL || '').trim();
  let seq = 0;

  async function chamar(nome, args) {
    if (!URL_MCP) { const e = new Error('Mercado Pago ainda não ligado: falta ELOS_BANCOS_MCP_URL na Render.'); e.status = 503; throw e; }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 45000);
    try {
      const r = await fetch(URL_MCP, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name: nome, arguments: args || {} } }),
        signal: ctl.signal,
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) { const e = new Error('ELOS Bancos não respondeu (' + r.status + ').'); e.status = 502; throw e; }
      if (j.error) { const e = new Error(j.error.message || 'erro no ELOS Bancos'); e.status = 400; throw e; }
      const res = j.result || {};
      const txt = (res.content || []).map(c => c && c.text || '').join('\n');
      if (res.isError) { const e = new Error(txt || 'erro no banco'); e.status = 400; throw e; }
      if (res.structuredContent !== undefined) return res.structuredContent;
      try { return JSON.parse(txt); } catch { return { texto: txt }; }
    } finally { clearTimeout(t); }
  }

  app.get('/api/bancos', onlyOwner, (req, res) => res.json({ ligado: !!URL_MCP, ferramentas: [...FERRAMENTAS] }));

  app.post('/api/bancos/:ferramenta', onlyOwner, async (req, res) => {
    const nome = String(req.params.ferramenta || '');
    if (!FERRAMENTAS.has(nome)) return res.status(404).json({ error: 'ferramenta desconhecida' });
    if (limited('bancos:' + req.user.id, 120, 6e4)) return res.status(429).json({ error: 'Muitas chamadas aos bancos. Aguarde um minuto.' });
    const args = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    try {
      const out = await chamar(nome, args);
      if (ESCRITA.has(nome)) audit(req.user.id, 'bancos:' + nome, 'bancos', String(args.banco || '') + ':' + String(args.id || args.referencia || ''));
      res.json(out);
    } catch (e) {
      res.status(e.status || (e.name === 'AbortError' ? 504 : 500)).json({ error: e.name === 'AbortError' ? 'O banco demorou para responder.' : e.message });
    }
  });
};
