"use strict";
// Integração Mercado Pago — ELOS FINANCE IS11 e ELOS PREV Sm23 (Grupo ELOS 360° GLOBAL)
// Credenciais SOMENTE por variável de ambiente no servidor (nunca no código ou no GitHub):
//   MP_ACCESS_TOKEN        token de acesso da conta Mercado Pago da Elos (TEST-... ou APP_USR-...)
//   MP_WEBHOOK_SECRET      assinatura secreta das notificações (painel Mercado Pago > Webhooks)
//   ELOS_ADMIN_TOKEN       chave interna: só quem a possui (a CEO) usa as rotas financeiras

const crypto = require("node:crypto");

const MP_API = "https://api.mercadopago.com";
const SISTEMAS = new Set(["ELOS_FINANCE", "ELOS_PREV"]);

function token() {
  const t = process.env.MP_ACCESS_TOKEN;
  if (!t) throw httpError(503, "Mercado Pago ainda não configurado (MP_ACCESS_TOKEN ausente no servidor).");
  return t;
}

function httpError(status, message, details) {
  const e = new Error(message);
  e.status = status;
  if (details) e.details = details;
  return e;
}

async function mp(method, path, body, idempotencyKey) {
  const headers = { Authorization: "Bearer " + token(), "Content-Type": "application/json" };
  if (idempotencyKey) headers["X-Idempotency-Key"] = idempotencyKey;
  const res = await fetch(MP_API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) throw httpError(res.status >= 500 ? 502 : 400, "Mercado Pago recusou a operação.", data);
  return data;
}

const soDigitos = (v) => String(v || "").replace(/\D/g, "");

function validarPagador(p) {
  if (!p || typeof p !== "object") throw httpError(400, "Informe os dados do pagador.");
  const doc = soDigitos(p.documento);
  const tipo = doc.length === 14 ? "CNPJ" : doc.length === 11 ? "CPF" : null;
  if (!tipo) throw httpError(400, "Documento do pagador inválido (CPF com 11 ou CNPJ com 14 dígitos).");
  if (!p.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) throw httpError(400, "E-mail do pagador inválido.");
  if (!p.nome || !p.sobrenome) throw httpError(400, "Informe nome e sobrenome do pagador.");
  return {
    email: p.email,
    first_name: String(p.nome).slice(0, 80),
    last_name: String(p.sobrenome).slice(0, 80),
    identification: { type: tipo, number: doc },
  };
}

function validarComum(b) {
  const valor = Number(b && b.valor);
  if (!Number.isFinite(valor) || valor <= 0) throw httpError(400, "Valor inválido.");
  if (!SISTEMAS.has(b.sistema)) throw httpError(400, "Sistema deve ser ELOS_FINANCE ou ELOS_PREV.");
  if (!b.descricao) throw httpError(400, "Informe a descrição da cobrança.");
  return {
    transaction_amount: Math.round(valor * 100) / 100,
    description: String(b.descricao).slice(0, 200),
    external_reference: `${b.sistema}:${String(b.referencia || crypto.randomUUID()).slice(0, 80)}`,
    metadata: { sistema: b.sistema, grupo: "ELOS 360 GLOBAL" },
    notification_url: process.env.MP_NOTIFICATION_URL || undefined,
  };
}

function vencimentoISO(dias) {
  const n = Math.min(Math.max(Number(dias) || 3, 1), 30);
  // data no fuso de Brasília, vencendo às 23:59:59
  const ymd = new Date(Date.now() + n * 86400000 - 3 * 3600000).toISOString().slice(0, 10);
  return `${ymd}T23:59:59.000-03:00`;
}

// Boleto bancário
async function emitirBoleto(b) {
  const pagador = validarPagador(b.pagador);
  const e = b.pagador.endereco || {};
  if (!e.cep || !e.rua || !e.numero || !e.bairro || !e.cidade || !e.uf) {
    throw httpError(400, "Para boleto, informe o endereço completo do pagador (cep, rua, numero, bairro, cidade, uf).");
  }
  pagador.address = {
    zip_code: soDigitos(e.cep),
    street_name: e.rua,
    street_number: String(e.numero),
    neighborhood: e.bairro,
    city: e.cidade,
    federal_unit: String(e.uf).toUpperCase(),
  };
  const body = { ...validarComum(b), payment_method_id: "bolbradesco", payer: pagador, date_of_expiration: vencimentoISO(b.vencimentoDias) };
  const r = await mp("POST", "/v1/payments", body, b.idempotencia || crypto.randomUUID());
  return resumo(r);
}

// Pix
async function emitirPix(b) {
  const body = { ...validarComum(b), payment_method_id: "pix", payer: validarPagador(b.pagador) };
  const r = await mp("POST", "/v1/payments", body, b.idempotencia || crypto.randomUUID());
  return resumo(r);
}

function resumo(r) {
  const td = (r.transaction_details || {});
  const poi = (r.point_of_interaction && r.point_of_interaction.transaction_data) || {};
  return {
    id: r.id,
    status: r.status,
    detalhe: r.status_detail,
    valor: r.transaction_amount,
    metodo: r.payment_method_id,
    referencia: r.external_reference,
    vencimento: r.date_of_expiration,
    criado: r.date_created,
    aprovado: r.date_approved,
    boleto: td.external_resource_url ? { link: td.external_resource_url, linhaDigitavel: td.digitable_line || (r.barcode && r.barcode.content) || null } : undefined,
    pix: poi.qr_code ? { copiaECola: poi.qr_code, qrCodeBase64: poi.qr_code_base64, link: poi.ticket_url } : undefined,
  };
}

const consultar = async (id) => resumo(await mp("GET", "/v1/payments/" + encodeURIComponent(id)));
const cancelar = async (id) => resumo(await mp("PUT", "/v1/payments/" + encodeURIComponent(id), { status: "cancelled" }));
const estornar = async (id, valor) => mp("POST", `/v1/payments/${encodeURIComponent(id)}/refunds`, valor ? { amount: Number(valor) } : {}, crypto.randomUUID());

async function buscar({ sistema, status, limite }) {
  const q = new URLSearchParams({ sort: "date_created", criteria: "desc", limit: String(Math.min(Number(limite) || 30, 100)) });
  if (status) q.set("status", status);
  const r = await mp("GET", "/v1/payments/search?" + q.toString());
  let itens = (r.results || []).map(resumo);
  if (sistema) itens = itens.filter((i) => String(i.referencia || "").startsWith(sistema + ":"));
  return { total: itens.length, itens };
}

// Valida a assinatura x-signature das notificações do Mercado Pago
function webhookValido(req, dataId) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return false;
  const sig = String(req.headers["x-signature"] || "");
  const reqId = String(req.headers["x-request-id"] || "");
  const parts = Object.fromEntries(sig.split(",").map((s) => s.trim().split("=")));
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${String(dataId).toLowerCase()};request-id:${reqId};ts:${parts.ts};`;
  const calc = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  return calc.length === parts.v1.length && crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(parts.v1));
}

module.exports = { emitirBoleto, emitirPix, consultar, cancelar, estornar, buscar, webhookValido, httpError };
