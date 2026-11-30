# Integração Mercado Pago — ELOS FINANCE IS11 e ELOS PREV Sm23

Grupo ELOS 360° GLOBAL. Emissão de boleto e Pix, consulta, cancelamento e estorno, tudo pelo servidor próprio da Elos.

## Configuração no servidor (Render), em Environment, nunca no GitHub

| Variável | O que é |
|---|---|
| `MP_ACCESS_TOKEN` | Access Token da conta Mercado Pago da Elos (painel Mercado Pago Developers > Suas integrações > Credenciais). Começar com o de **teste** (`TEST-...`), depois trocar pelo de produção (`APP_USR-...`). |
| `MP_WEBHOOK_SECRET` | Assinatura secreta das notificações (Suas integrações > Webhooks). |
| `MP_NOTIFICATION_URL` | `https://<endereço-da-api-elos>/api/webhooks/mercadopago` |
| `ELOS_ADMIN_TOKEN` | Chave interna longa e aleatória. Só quem a possui (a Coordenadora PSP) usa as rotas financeiras. |

## Rotas (todas exigem `Authorization: Bearer <ELOS_ADMIN_TOKEN>`, exceto o webhook)

| Método | Rota | Função |
|---|---|---|
| POST | `/api/pagamentos/boleto` | Emite boleto (vencimento de 1 a 30 dias; padrão de 3) |
| POST | `/api/pagamentos/pix` | Gera Pix (copia e cola + QR Code) |
| GET | `/api/pagamentos?sistema=ELOS_PREV&status=pending` | Lista cobranças por sistema/status |
| GET | `/api/pagamentos/{id}` | Consulta situação |
| POST | `/api/pagamentos/{id}/cancelar` | Cancela boleto/Pix pendente |
| POST | `/api/pagamentos/{id}/estornar` | Estorno total ou parcial (`{"valor": 50}`) |
| POST | `/api/webhooks/mercadopago` | Recebe a confirmação de pagamento (assinatura verificada) |

Exemplo de boleto:

```json
{
  "sistema": "ELOS_PREV",
  "valor": 150.00,
  "descricao": "Honorários previdenciários",
  "vencimentoDias": 5,
  "referencia": "contrato-0001",
  "pagador": {
    "nome": "Maria", "sobrenome": "Silva", "email": "maria@exemplo.com",
    "documento": "000.000.000-00",
    "endereco": { "cep": "00000-000", "rua": "Rua X", "numero": "10", "bairro": "Centro", "cidade": "São Paulo", "uf": "SP" }
  }
}
```

O campo `sistema` separa as cobranças: `ELOS_FINANCE` ou `ELOS_PREV` (cada produto é individual).

## Limites do Mercado Pago

- Operações disponíveis pela API: cobrança (boleto, Pix, cartão), consulta, cancelamento, estorno e notificações.
- Transferências, pagamento de contas e consulta de saldo **não** estão na API padrão. Continuam no app/painel do Mercado Pago.
