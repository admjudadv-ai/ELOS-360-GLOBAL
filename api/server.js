"use strict";
const http = require("node:http");
const crypto = require("node:crypto");
const mp = require("./mercadopago");

const host = "0.0.0.0";
const port = Number(process.env.PORT || 10000);
const headers = {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer"};

function send(res, status, obj, extra) { res.writeHead(status, { ...headers, ...(extra || {}) }); res.end(JSON.stringify(obj)); }

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > 100000) { reject(mp.httpError(413, "Requisição muito grande.")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(mp.httpError(400, "JSON inválido.")); } });
    req.on("error", reject);
  });
}

// Rotas financeiras: acesso restrito (somente quem tem ELOS_ADMIN_TOKEN — a CEO)
function autorizado(req) {
  const esperado = process.env.ELOS_ADMIN_TOKEN;
  const recebido = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!esperado || !recebido || esperado.length !== recebido.length) return false;
  return crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(recebido));
}

async function route(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const path = url.pathname;
  const m = req.method;

  if (m === "GET" && path === "/health") return send(res, 200, { status: "ok", service: "elo360-api" });
  if (m === "GET" && path === "/api/status") {
    return send(res, 200, { name: "ELOS 360 GLOBAL", stage: "demonstracao", databaseConfigured: Boolean(process.env.DATABASE_URL), mercadoPagoConfigured: Boolean(process.env.MP_ACCESS_TOKEN) });
  }

  // Notificações do Mercado Pago (públicas, mas com assinatura verificada)
  if (m === "POST" && path === "/api/webhooks/mercadopago") {
    const body = await readJson(req).catch(() => ({}));
    const dataId = url.searchParams.get("data.id") || (body.data && body.data.id);
    if (!dataId || !mp.webhookValido(req, dataId)) return send(res, 401, { error: "Assinatura inválida" });
    try { const p = await mp.consultar(dataId); console.log("[MP] pagamento", p.id, p.status, p.referencia); } catch (e) { console.error("[MP] falha ao consultar", e.message); }
    return send(res, 200, { recebido: true });
  }

  if (path.startsWith("/api/pagamentos")) {
    if (!autorizado(req)) return send(res, 401, { error: "Acesso restrito" });
    if (m === "POST" && path === "/api/pagamentos/boleto") return send(res, 201, await mp.emitirBoleto(await readJson(req)));
    if (m === "POST" && path === "/api/pagamentos/pix") return send(res, 201, await mp.emitirPix(await readJson(req)));
    if (m === "GET" && path === "/api/pagamentos") {
      return send(res, 200, await mp.buscar({ sistema: url.searchParams.get("sistema"), status: url.searchParams.get("status"), limite: url.searchParams.get("limite") }));
    }
    const mId = path.match(/^\/api\/pagamentos\/(\d+)(\/cancelar|\/estornar)?$/);
    if (mId) {
      if (m === "GET" && !mId[2]) return send(res, 200, await mp.consultar(mId[1]));
      if (m === "POST" && mId[2] === "/cancelar") return send(res, 200, await mp.cancelar(mId[1]));
      if (m === "POST" && mId[2] === "/estornar") { const b = await readJson(req); return send(res, 200, await mp.estornar(mId[1], b.valor)); }
    }
  }

  send(res, 404, { error: "Rota não encontrada" });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    send(res, status, { error: e.message || "Erro interno", detalhes: e.details });
  });
});
server.requestTimeout = 15000;
server.headersTimeout = 15000;
server.listen(port, host, () => console.log("ELO 360 API listening on port " + port));
