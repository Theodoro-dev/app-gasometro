'use strict';

const crypto = require('crypto');

const STATUS = {
  CHEIO: 'CHEIO',
  BAIXO: 'BAIXO',
  CRITICO: 'CRITICO',
};

function hashTokenDispositivo(token) {
  if (!token || typeof token !== 'string') return null;
  return crypto.createHash('sha256').update(token.trim(), 'utf8').digest('hex');
}

function verificarTokenDispositivo(tokenEnviado, valorBanco) {
  const limpo = String(tokenEnviado || '').trim();
  const armazenado = String(valorBanco || '').trim();
  if (!limpo || !armazenado) return false;

  const candidatoHash = hashTokenDispositivo(limpo);
  const bHash = Buffer.from(candidatoHash, 'utf8');
  const bArmazenado = Buffer.from(armazenado, 'utf8');
  if (bHash.length === bArmazenado.length && crypto.timingSafeEqual(bHash, bArmazenado)) {
    return true;
  }
  // Compatibilidade caso o banco tenha token legado em texto puro (32 chars)
  const bLimpo = Buffer.from(limpo, 'utf8');
  if (bLimpo.length === bArmazenado.length && crypto.timingSafeEqual(bLimpo, bArmazenado)) {
    return true;
  }
  return false;
}

function classificarNivel(percentual, limiteBaixo = 40, limiteCritico = 20) {
  const p = Number(percentual);
  if (p <= limiteCritico) return STATUS.CRITICO;
  if (p <= limiteBaixo) return STATUS.BAIXO;
  return STATUS.CHEIO;
}

function calcularNivel(pesoTotalKg, taraKg, capacidadeKg, limiteBaixo = 40, limiteCritico = 20) {
  const peso = Number(pesoTotalKg);
  const tara = Number(taraKg);
  const cap = Number(capacidadeKg);
  const gas = Math.min(Math.max(peso - tara, 0), cap);
  const pct = cap > 0 ? Math.round((gas / cap) * 100) : 0;
  return {
    peso_total_kg: Number(peso.toFixed(2)),
    tara_kg: Number(tara.toFixed(2)),
    gas_restante_kg: Number(gas.toFixed(2)),
    percentual_restante: Math.min(Math.max(pct, 0), 100),
    status_nivel: classificarNivel(pct, limiteBaixo, limiteCritico),
  };
}

function avaliarConsumoAnormal(consumoDiaKg, historico7DiasKg, minimoDias = 3) {
  const validos = (historico7DiasKg || [])
    .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) >= 0)
    .map(Number);
  if (consumoDiaKg === null || consumoDiaKg === undefined || validos.length < minimoDias) {
    return null;
  }
  const media = validos.reduce((a, b) => a + b, 0) / validos.length;
  if (media <= 0) return null;
  const consumo = Number(consumoDiaKg);
  if (consumo > media * 2.0) return 'VERMELHO';
  if (consumo > media * 1.5) return 'AMARELO';
  return null;
}

function calcularPrevisaoRefinada(gasRestanteKg, historicoDiario, dataBase = new Date()) {
  const validos = (historicoDiario || []).filter(
    (d) => d && d.consumo_kg !== null && d.consumo_kg !== undefined && Number(d.consumo_kg) >= 0
  );
  if (!validos.length) {
    return {
      media_consumo_dia: null,
      media_dia_util: null,
      media_fim_semana: null,
      taxa_ponderada_dia: null,
      dias_estimados_restantes: null,
      data_estimada_troca: null,
      metodo_previsao: 'sem_historico',
    };
  }
  const soma = validos.reduce((acc, d) => acc + Number(d.consumo_kg), 0);
  const mediaSimples = Number((soma / validos.length).toFixed(2));

  const uteis = validos.filter((d) => Boolean(d.dia_util)).map((d) => Number(d.consumo_kg));
  const fds = validos.filter((d) => !d.dia_util).map((d) => Number(d.consumo_kg));

  const mediaUtil = uteis.length ? Number((uteis.reduce((a, b) => a + b, 0) / uteis.length).toFixed(2)) : null;
  const mediaFds = fds.length ? Number((fds.reduce((a, b) => a + b, 0) / fds.length).toFixed(2)) : null;

  const taxaPonderada =
    mediaUtil !== null && mediaFds !== null
      ? Number((mediaUtil * (5 / 7) + mediaFds * (2 / 7)).toFixed(2))
      : mediaSimples;

  const gas = Number(gasRestanteKg);
  if (!Number.isFinite(gas) || taxaPonderada <= 0) {
    return {
      media_consumo_dia: mediaSimples,
      media_dia_util: mediaUtil,
      media_fim_semana: mediaFds,
      taxa_ponderada_dia: taxaPonderada,
      dias_estimados_restantes: null,
      data_estimada_troca: null,
      metodo_previsao: 'ponderada_dia_util_fim_semana',
    };
  }

  const diasRestantes = Math.round(gas / taxaPonderada);
  const base = dataBase instanceof Date ? new Date(dataBase.getTime()) : new Date(`${String(dataBase).slice(0, 10)}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + diasRestantes);

  return {
    media_consumo_dia: mediaSimples,
    media_dia_util: mediaUtil,
    media_fim_semana: mediaFds,
    taxa_ponderada_dia: taxaPonderada,
    dias_estimados_restantes: diasRestantes,
    data_estimada_troca: base.toISOString().slice(0, 10),
    metodo_previsao: 'ponderada_dia_util_fim_semana',
  };
}

function avaliarPrecisao(paresReferenciaMedido, toleranciaErroPct = 2.0) {
  if (!Array.isArray(paresReferenciaMedido) || paresReferenciaMedido.length === 0) {
    throw new Error('Informe ao menos um par [pesoReferenciaKg, pesoMedidoKg].');
  }
  const errosAbs = [];
  const errosPct = [];
  for (const [ref, med] of paresReferenciaMedido) {
    const r = Number(ref);
    const m = Number(med);
    if (!Number.isFinite(r) || r <= 0 || !Number.isFinite(m)) {
      throw new Error('Pesos invalidos para avaliacao de precisao.');
    }
    const diff = Math.abs(m - r);
    errosAbs.push(diff);
    errosPct.push((diff / r) * 100);
  }
  const ema = errosAbs.reduce((a, b) => a + b, 0) / errosAbs.length;
  const epm = errosPct.reduce((a, b) => a + b, 0) / errosPct.length;
  return {
    amostras: paresReferenciaMedido.length,
    erro_medio_absoluto_kg: Number(ema.toFixed(4)),
    erro_maximo_kg: Number(Math.max(...errosAbs).toFixed(4)),
    erro_percentual_medio: Number(epm.toFixed(2)),
    aprovado: epm <= toleranciaErroPct,
  };
}

function erroPercentualPrevisao(diasEstimados, diasReais) {
  const r = Number(diasReais);
  const e = Number(diasEstimados);
  if (!Number.isFinite(r) || r <= 0) throw new Error('diasReais deve ser > 0');
  return Number(((Math.abs(e - r) / r) * 100).toFixed(2));
}

module.exports = {
  STATUS,
  hashTokenDispositivo,
  verificarTokenDispositivo,
  classificarNivel,
  calcularNivel,
  avaliarConsumoAnormal,
  calcularPrevisaoRefinada,
  avaliarPrecisao,
  erroPercentualPrevisao,
};
