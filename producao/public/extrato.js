/* ============ Módulo Extrato Bancário · ELOS 360 GLOBAL ============
   Lê extratos OFX e CSV (C6 Bank e outros bancos), evita duplicidade e envia
   os lançamentos ao financeiro do Tramitação Inteligente (ferramenta finances).
   Não precisa de chave do banco: o arquivo é baixado pela própria titular no app do banco. */
(function(root){
'use strict';
const BANCOS={'336':'C6 Bank','461':'Asaas','323':'Mercado Pago','001':'Banco do Brasil','1':'Banco do Brasil','237':'Bradesco','341':'Itaú','104':'Caixa','033':'Santander','33':'Santander','260':'Nubank','077':'Inter','77':'Inter'};
const semAcento=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'');
const norm=s=>semAcento(s).toLowerCase().replace(/\s+/g,' ').trim();
const ent=s=>String(s||'').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&apos;|&#39;/gi,"'").replace(/&#(\d+);/g,(m,n)=>String.fromCharCode(+n));

/* ---------- texto do arquivo: UTF-8, ou Windows-1252 (comum em OFX de banco) ---------- */
function decode(buf){
  if(typeof buf==='string')return buf.replace(/^﻿/,'');
  const u8=buf instanceof Uint8Array?buf:new Uint8Array(buf);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(u8).replace(/^﻿/,'')}
  catch(_){return new TextDecoder('windows-1252').decode(u8)}
}

/* ---------- números: "R$ -1.234,56", "(1.234,56)", "1,234.56", "150,00 D" ---------- */
function num(s){
  let t=String(s==null?'':s).trim();if(!t)return NaN;
  let neg=false;
  if(/^\(.*\)$/.test(t)){neg=true;t=t.slice(1,-1)}
  if(/\s*[dD]$/.test(t)&&!/\d[dD]\d/.test(t)){neg=true;t=t.replace(/\s*[dD]$/,'')}
  t=t.replace(/\s*[cC]$/,'');
  t=t.replace(/R\$|\s| /g,'');
  if(t.startsWith('-')){neg=!neg;t=t.slice(1)}else if(t.endsWith('-')){neg=!neg;t=t.slice(0,-1)}
  if(t.startsWith('+'))t=t.slice(1);
  if(!/^[\d.,]+$/.test(t))return NaN;
  const lc=t.lastIndexOf(','),ld=t.lastIndexOf('.');
  if(lc>=0&&ld>=0){t=lc>ld?t.replace(/\./g,'').replace(',','.'):t.replace(/,/g,'')}
  else if(lc>=0){t=(t.match(/,/g).length>1)?t.replace(/,/g,''):t.replace(',','.')}
  else if(ld>=0&&/^\d{1,3}(\.\d{3})+$/.test(t)){t=t.replace(/\./g,'')}
  const v=parseFloat(t);if(isNaN(v))return NaN;
  return Math.round((neg?-v:v)*100)/100;
}

/* ---------- datas: 31/12/2026, 31/12/26, 2026-12-31, 31-12-2026, 20261231 ---------- */
function data(s){
  const t=String(s||'').trim();let m;
  if((m=t.match(/^(\d{4})-(\d{2})-(\d{2})/)))return`${m[1]}-${m[2]}-${m[3]}`;
  if((m=t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))){const y=m[3].length===2?'20'+m[3]:m[3];return`${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`}
  if((m=t.match(/^(\d{4})(\d{2})(\d{2})/)))return`${m[1]}-${m[2]}-${m[3]}`;
  return'';
}
const dataOk=d=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;const x=new Date(d+'T12:00:00Z');return!isNaN(x)&&x.toISOString().slice(0,10)===d};

/* ---------- OFX ---------- */
function parseOFX(t){
  const tag=(b,k)=>{const m=b.match(new RegExp('<'+k+'>\\s*([^<\\r\\n]*)','i'));return m?ent(m[1]).trim():''};
  const bankid=tag(t,'BANKID').replace(/^0+(?=\d)/,''),org=tag(t,'ORG');
  let banco=BANCOS[bankid]||BANCOS[bankid.padStart(3,'0')]||'';
  if(!banco&&/c6/i.test(org))banco='C6 Bank';
  if(!banco&&org)banco=org;
  const linhas=[];
  t.split(/<STMTTRN>/i).slice(1).forEach(b=>{
    b=b.split(/<\/STMTTRN>/i)[0];
    const d=data(tag(b,'DTPOSTED'));const v=num(tag(b,'TRNAMT').replace(',','.'));
    if(!dataOk(d)||isNaN(v))return;
    const memo=tag(b,'MEMO'),name=tag(b,'NAME');
    const desc=(name&&memo&&norm(memo).indexOf(norm(name))<0?name+' · '+memo:(memo||name)).replace(/\s+/g,' ').trim();
    linhas.push({data:d,desc:desc||tag(b,'TRNTYPE')||'Lançamento',valor:v,fitid:tag(b,'FITID')});
  });
  return{formato:'OFX',banco,conta:tag(t,'ACCTID'),linhas};
}

/* ---------- CSV ---------- */
function splitCSV(line,sep){
  const out=[];let cur='',q=false;
  for(let i=0;i<line.length;i++){const c=line[i];
    if(q){if(c==='"'){if(line[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}
    else if(c==='"')q=true;else if(c===sep){out.push(cur);cur=''}else cur+=c}
  out.push(cur);return out.map(x=>x.trim());
}
function sepOf(lines){
  let best=';',bs=-1;
  for(const s of [';','\t',',','|']){
    const cnt=lines.slice(0,40).map(l=>splitCSV(l,s).length).filter(n=>n>=3);
    const sc=cnt.length*10+(cnt.length?Math.max(...cnt):0);
    if(sc>bs){bs=sc;best=s}
  }
  return best;
}
const isHeader=cells=>{const c=cells.map(norm);return c.some(x=>/^data|^dt\b/.test(x))&&c.some(x=>/valor|entrada|credito|saida|debito|montante|quantia/.test(x))};
function mapCols(h){
  const c=h.map(norm);const find=(re,not)=>c.findIndex(x=>re.test(x)&&!(not&&not.test(x)));
  let dt=find(/^data.*(lanc|mov|trans|oper)/);if(dt<0)dt=find(/^data|^dt\b/,/contab|saldo|venc/);if(dt<0)dt=find(/^data|^dt\b/);
  const desc=c.map((x,i)=>/descri|historic|titulo|detalhe|memo|lancamento$|^lancamento|identifica|favorecido|pagador|beneficiario|estabelecimento/.test(x)&&i!==dt&&!/valor|saldo|data/.test(x)?i:-1).filter(i=>i>=0);
  return{dt,desc,
    valor:find(/^valor|^montante|^quantia|^vlr/,/saldo/),
    ent:find(/entrada|credito/,/saldo|data/),
    sai:find(/saida|debito/,/saldo|data/),
    tipo:find(/^(tipo|d\/c|c\/d|natureza|deb\/cred|cred\/deb)$/),
    id:find(/^(id|identificador|codigo|n[uº°o]?\.? ?(do )?documento|documento|autenticacao|id da transacao|id transacao)$/)};
}
const SALDO=/^(saldo|saldo anterior|saldo do dia|saldo final|saldo inicial|saldo disponivel|total|s a l d o)\b/;
function parseCSV(t){
  const lines=t.split(/\r?\n/).filter(l=>l.trim());
  const sep=sepOf(lines);
  const rows=lines.map(l=>splitCSV(l,sep));
  let hi=rows.findIndex((r,i)=>i<40&&isHeader(r));
  const linhas=[];let banco='',conta='';
  const topo=lines.slice(0,Math.max(hi,0)+1).join(' ');
  if(/\bc6\b|c6 bank|banco c6/i.test(topo))banco='C6 Bank';
  const mc=topo.match(/conta[^0-9]{0,12}([\d.\-]{4,})/i);if(mc)conta=mc[1];
  if(hi>=0){
    const m=mapCols(rows[hi]);
    rows.slice(hi+1).forEach(r=>{
      const d=data(r[m.dt]);if(!dataOk(d))return;
      let desc=m.desc.map(i=>r[i]).filter(Boolean).filter((x,i,a)=>a.findIndex(y=>norm(y)===norm(x))===i).join(' · ').replace(/\s+/g,' ').trim();
      if(SALDO.test(norm(desc)))return;
      let v=NaN;
      if(m.valor>=0)v=num(r[m.valor]);
      if(isNaN(v)&&(m.ent>=0||m.sai>=0)){const e=m.ent>=0?num(r[m.ent]):NaN,s=m.sai>=0?num(r[m.sai]):NaN;
        if(!isNaN(e)&&e!==0)v=Math.abs(e);else if(!isNaN(s)&&s!==0)v=-Math.abs(s);}
      if(isNaN(v)||v===0)return;
      if(m.tipo>=0){const tp=norm(r[m.tipo]);if(/^(d|deb|debito|saida|s)$/.test(tp))v=-Math.abs(v);else if(/^(c|cred|credito|entrada|e)$/.test(tp))v=Math.abs(v)}
      linhas.push({data:d,desc:desc||'Lançamento',valor:v,fitid:m.id>=0?(r[m.id]||''):''});
    });
    return{formato:'CSV',banco,conta,linhas};
  }
  /* sem cabeçalho: data;descrição;valor (formato antigo do ELOS FINANCE) */
  rows.forEach(r=>{if(r.length<3)return;const d=data(r[0]);if(!dataOk(d))return;const v=num(r[r.length===3?2:r.length-1]);if(isNaN(v)||v===0)return;const desc=r.slice(1,r.length===3?2:r.length-1).filter(Boolean).join(' · ');if(SALDO.test(norm(desc)))return;linhas.push({data:d,desc:desc||'Lançamento',valor:v,fitid:''})});
  return{formato:'CSV',banco,conta,linhas};
}

/* ---------- entrada única ---------- */
function parse(buf,nome){
  const t=decode(buf);
  const r=/<OFX>|<STMTTRN>|OFXHEADER/i.test(t)?parseOFX(t):parseCSV(t);
  if(!r.banco&&/c6/i.test(String(nome||'')))r.banco='C6 Bank';
  r.linhas.sort((a,b)=>a.data<b.data?-1:a.data>b.data?1:0);
  /* chave estável de cada linha: id do banco quando houver; senão data+valor+histórico+ordem */
  const seen={};
  r.linhas.forEach(l=>{const base=l.fitid?'id:'+l.fitid:[l.data,Math.round(l.valor*100),norm(l.desc).replace(/[^a-z0-9]/g,'').slice(0,40)].join('|');seen[base]=(seen[base]||0)+1;l.chave=base+'#'+seen[base]});
  return r;
}
/* hash curto (64 bits) para a referência gravada no Tramitação */
function ref(banco,chave){
  const s=norm(banco)+'~'+chave;let h1=0x811c9dc5,h2=0x01000193^s.length;
  for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);h1=Math.imul(h1^c,16777619)>>>0;h2=Math.imul(h2^c,2246822507)>>>0;h2=(h2^(h2>>>13))>>>0}
  return'ex'+h1.toString(36)+h2.toString(36);
}
/* separa o que é novo do que já está no aplicativo */
function novas(linhas,existentes,banco){
  const tem=new Set((existentes||[]).filter(x=>x.chave).map(x=>norm(x.banco||'')+'~'+x.chave));
  /* linhas antigas, sem chave: compara data+valor+histórico */
  const velho=new Set((existentes||[]).filter(x=>!x.chave).map(x=>[x.data,Math.round(x.valor*100),norm(x.desc)].join('|')));
  const out=[],dup=[];
  linhas.forEach(l=>{const k=norm(banco||'')+'~'+l.chave;if(tem.has(k)||velho.has([l.data,Math.round(l.valor*100),norm(l.desc)].join('|')))dup.push(l);else out.push(l)});
  return{novas:out,duplicadas:dup};
}

/* ---------- reconhece o cliente pelo nome ou CPF/CNPJ que aparece no histórico ---------- */
function acharPessoa(desc,pessoas){
  const d=norm(desc),dd=String(desc||'').replace(/\D/g,'');
  let best=null,bl=0;
  (pessoas||[]).forEach(p=>{if(!p||!p.tramId)return;const doc=String(p.doc||'').replace(/\D/g,'');
    if(doc.length>=11&&dd.indexOf(doc)>=0){best=p;bl=999;return}
    const n=norm(p.nome);if(n.split(' ').length<2||n.length<8)return;
    if(d.indexOf(n)>=0&&n.length>bl){best=p;bl=n.length}});
  return best;
}

/* ---------- envio ao Tramitação (ferramenta finances) ---------- */
const itemsOf=p=>Array.isArray(p)?p:p&&(p.items||p.results||p.data)||[];
async function refsExistentes(call,ini,fim){
  const refs=new Set();let cursor=null,g=0;
  do{const p=await call('finances',Object.assign({command:'list',start_date:ini,end_date:fim,limit:100},cursor?{cursor}:{}));
    itemsOf(p).forEach(f=>{const m=String(f.description||'').match(/\[ref:([a-z0-9]+)\]/);if(m)refs.add(m[1])});
    cursor=p&&p.nextCursor;g++}while(cursor&&g<200);
  return refs;
}
/* linhas: [{data,desc,valor,banco,chave}] · pessoas: cadastros do app (com tramId) · call: TRAM.call */
async function enviar(linhas,{call,pessoas,progresso}){
  const L=linhas.filter(l=>l.chave&&dataOk(l.data)&&Math.round(Math.abs(l.valor)*100)>0);
  if(!L.length)return{enviadas:0,ja_existiam:0,falhas:[]};
  const ini=L.reduce((a,l)=>l.data<a?l.data:a,L[0].data),fim=L.reduce((a,l)=>l.data>a?l.data:a,L[0].data);
  const hoje=new Date().toISOString().slice(0,10);
  const refs=await refsExistentes(call,ini,fim);
  const fila=[],ja=[];
  L.forEach(l=>{const r=ref(l.banco||'',l.chave);if(refs.has(r)){ja.push(l);return}
    const p=acharPessoa(l.desc,pessoas);
    const it={type:l.valor>=0?'Income':'Expense',title:(String(l.desc||'').slice(0,120)||'Lançamento do extrato'),amount_in_cents:Math.round(Math.abs(l.valor)*100),date:l.data,
      description:`Extrato ${l.banco||'bancário'} · importado pelo ELOS FINANCE [ref:${r}]`,idempotency_key:r};
    if(l.data<=hoje)it.paid_on=l.data;else it.paid=true;
    if(p)it.customer_id=p.tramId;
    fila.push({l,it,r})});
  const ok=[],falhas=[];
  for(let i=0;i<fila.length;i+=100){
    const lote=fila.slice(i,i+100);
    if(progresso)progresso(i,fila.length);
    let resp;
    try{resp=await call('finances',{command:'create_many',items:lote.map(x=>x.it)})}
    catch(e){lote.forEach(x=>falhas.push({linha:x.l,erro:e}));continue}
    const R=itemsOf(resp);
    /* erros listados à parte, com o índice do item */
    const E={};(resp&&(resp.errors||resp.failed||resp.failures)||[]).forEach(e=>{if(e&&e.index!=null)E[e.index]=e.error||e.message||e});
    lote.forEach((x,k)=>{const r=R[k];const err=E[k]||(r&&(r.error||r.erro||r.errors||(r.ok===false&&(r.message||'recusado'))));
      if(err)falhas.push({linha:x.l,erro:{message:typeof err==='string'?err:JSON.stringify(err).slice(0,200)}});
      else ok.push({linha:x.l,id:r&&(r.id||(r.item&&r.item.id)||(r.data&&r.data.id))||null,ref:x.r})});
  }
  if(progresso)progresso(fila.length,fila.length);
  ja.forEach(l=>ok.push({linha:l,id:null,ref:ref(l.banco||'',l.chave),ja:true}));
  return{enviadas:ok.filter(x=>!x.ja).length,ja_existiam:ja.length,ok,falhas};
}

const API={parse,decode,num,data,ref,novas,acharPessoa,enviar,BANCOS};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.EXTRATO=API;
})(typeof window!=='undefined'?window:globalThis);
