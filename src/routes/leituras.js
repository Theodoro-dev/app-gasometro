'use strict';

const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const auth = require('../auth');
const config = require('../config');
const regras = require('../regras');

const router = express.Router();

// ---------------------------------------------------------------------
// POST /api/leituras  - o ESP32 manda o peso lido pela celula de carga.
// Autenticacao do dispositivo: cabecalho X-Device-Token (comparado via SHA-256).
// ---------------------------------------------------------------------
router.post('/leituras', async (req, res) => {
  const corpo = req.body || {};
  const identificador = String(corpo.identificador_esp32 || corpo.identificador || '').trim();
  const token = String(req.headers['x-device-token'] || corpo.token || '').trim();
  const peso = Number(corpo.peso_total_kg !== undefined ? corpo.peso_total_kg : corpo.peso);
  const quando = corpo.data_hora ? String(corpo.data_hora).replace('T', ' ').slice(0, 19) : null;

  if (!identificador) {
    return res.status(400).json({ erro: 'Informe identificador_esp32.' });
  }
  if (!Number.isFinite(peso) || peso < 0) {
    return res.status(400).json({ erro: 'peso_total_kg ausente, invalido ou negativo.' });
  }

  const medidor = await db.um(
    `SELECT m.id, m.local_id, m.identificador_esp32, m.capacidade_botijao_kg,
            m.peso_vazio_botijao_kg, m.token_dispositivo, m.status,
            (SELECT t.tara_botijao_kg FROM tb_trocas_botijao t
              WHERE t.medidor_id = m.id AND t.tara_botijao_kg IS NOT NULL
              ORDER BY t.data_hora DESC LIMIT 1) AS tara_troca
       FROM tb_medidores m
      WHERE m.identificador_esp32 = ?`,
    [identificador]
  );
  if (!medidor) return res.status(404).json({ erro: `Medidor "${identificador}" nao cadastrado.` });
  if (medidor.status === 'INATIVO') return res.status(409).json({ erro: 'Medidor INATIVO: leitura ignorada.' });

  // Token obrigatorio (hash SHA-256 no banco). Medidor sem token tambem recusa leitura sem autenticacao.
  if (!regras.verificarTokenDispositivo(token, medidor.token_dispositivo)) {
    return res.status(401).json({ erro: 'Token do dispositivo invalido ou ausente.' });
  }

  const tara = medidor.tara_troca !== null && medidor.tara_troca !== undefined
    ? Number(medidor.tara_troca)
    : Number(medidor.peso_vazio_botijao_kg);
  const teto = Number(medidor.capacidade_botijao_kg) + tara + config.regras.margemLeituraKg;

  if (peso > teto) {
    return res.status(422).json({
      erro: `Leitura recusada: ${peso} kg acima do teto de ${teto.toFixed(2)} kg ` +
            `(capacidade ${medidor.capacidade_botijao_kg} + tara ${tara} + margem ${config.regras.margemLeituraKg}).`,
      teto_kg: Number(teto.toFixed(2)),
    });
  }

  try {
    const r = await db.query(
      `INSERT INTO tb_leituras (medidor_id, data_hora, peso_total_kg)
       VALUES (?, COALESCE(?, NOW()), ?)
       ON DUPLICATE KEY UPDATE peso_total_kg = VALUES(peso_total_kg)`,
      [medidor.id, quando, peso]
    );
    const nivel = await db.um(
      `SELECT medidor_id, percentual_restante, gas_restante_kg, status_nivel, data_hora_leitura
         FROM vw_nivel_atual WHERE medidor_id = ?`,
      [medidor.id]
    );

    // Gera alerta por nivel (NIVEL_CRITICO <= 20% ou NIVEL_BAIXO <= 40%) sem sobrescrever alerta VERMELHO do dia
    if (nivel && (nivel.status_nivel === 'CRITICO' || nivel.status_nivel === 'BAIXO')) {
      const tipoAlertaNivel = nivel.status_nivel === 'CRITICO' ? 'NIVEL_CRITICO' : 'NIVEL_BAIXO';
      await db.query(
        `INSERT INTO tb_alertas (medidor_id, tipo, data_referencia, data_hora)
         VALUES (?, ?, CURDATE(), NOW())
         ON DUPLICATE KEY UPDATE
           tipo = CASE
             WHEN tipo IN ('VERMELHO', 'NIVEL_CRITICO') THEN tipo
             ELSE VALUES(tipo)
           END`,
        [medidor.id, tipoAlertaNivel]
      ).catch(() => {});
    }

    return res.status(201).json({ ok: true, leitura_id: r.insertId || null, nivel });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ erro: 'Ja existe leitura deste medidor nesse instante.' });
    }
    throw e;
  }
});

// ---------------------------------------------------------------------
// POST /api/calibracoes
// Compativel tanto com o firmware/README (identificador_esp32 + X-Device-Token
// + fator_calibracao / offset_zero / peso_referencia_kg) quanto com o app
// autenticado (Authorization: Bearer + medidor_id + peso_referencia_kg).
// ---------------------------------------------------------------------
router.post('/calibracoes', async (req, res) => {
  const corpo = req.body || {};
  const deviceToken = String(req.headers['x-device-token'] || corpo.token || '').trim();
  const identificador = String(corpo.identificador_esp32 || '').trim();

  const fator = corpo.fator_calibracao !== undefined && corpo.fator_calibracao !== null
    ? Number(corpo.fator_calibracao)
    : null;
  const offset = corpo.offset_zero !== undefined && corpo.offset_zero !== null
    ? Math.trunc(Number(corpo.offset_zero))
    : null;
  const pesoRef = corpo.peso_referencia_kg !== undefined && corpo.peso_referencia_kg !== null
    ? Number(corpo.peso_referencia_kg)
    : null;

  if (fator !== null && (!Number.isFinite(fator) || fator === 0)) {
    return res.status(422).json({ erro: 'fator_calibracao deve ser um numero diferente de zero.' });
  }
  if (pesoRef !== null && (!Number.isFinite(pesoRef) || pesoRef < 0)) {
    return res.status(400).json({ erro: 'peso_referencia_kg deve ser >= 0.' });
  }

  // Modo 1: autenticacao pelo token do dispositivo (padrao do README do firmware)
  if (identificador && deviceToken) {
    const medidor = await db.um(
      `SELECT id, identificador_esp32, token_dispositivo FROM tb_medidores WHERE identificador_esp32 = ?`,
      [identificador]
    );
    if (!medidor) return res.status(404).json({ erro: `Medidor "${identificador}" nao cadastrado.` });
    if (!regras.verificarTokenDispositivo(deviceToken, medidor.token_dispositivo)) {
      return res.status(401).json({ erro: 'Token do dispositivo invalido.' });
    }
    if (fator === null && pesoRef === null) {
      return res.status(400).json({ erro: 'Informe fator_calibracao ou peso_referencia_kg.' });
    }
    const r = await db.query(
      `INSERT INTO tb_calibracoes (medidor_id, fator_calibracao, offset_zero, peso_referencia_kg)
       VALUES (?, ?, ?, ?)`,
      [medidor.id, fator, offset, pesoRef !== null ? pesoRef : 0]
    );
    return res.status(201).json({
      ok: true,
      id: r.insertId,
      identificador_esp32: medidor.identificador_esp32,
      fator_calibracao: fator,
      offset_zero: offset,
      peso_referencia_kg: pesoRef,
    });
  }

  // Modo 2: autenticacao pelo JWT do usuario logado no app
  return auth.exigirLogin(req, res, async () => {
    const medidorId = Number(corpo.medidor_id);
    if (!Number.isFinite(medidorId) || (pesoRef === null && fator === null)) {
      return res.status(400).json({ erro: 'Informe medidor_id e peso_referencia_kg (>= 0).' });
    }
    const medidor = await db.um(
      `SELECT id FROM tb_medidores WHERE id = ? AND local_id = ?`,
      [medidorId, req.usuario.local_id]
    );
    if (!medidor) return res.status(404).json({ erro: 'Medidor nao encontrado neste local.' });

    const r = await db.query(
      `INSERT INTO tb_calibracoes (medidor_id, fator_calibracao, offset_zero, peso_referencia_kg)
       VALUES (?, ?, ?, ?)`,
      [medidor.id, fator, offset, pesoRef !== null ? pesoRef : 0]
    );
    return res.status(201).json({ ok: true, id: r.insertId });
  });
});

// ---------------------------------------------------------------------
// Rotas administrativas (exigem login)
// ---------------------------------------------------------------------
router.use(auth.exigirLogin);

// GET /api/dispositivos -> dados para gravar no firmware
router.get('/dispositivos', async (req, res) => {
  const linhas = await db.query(
    `SELECT id, identificador_esp32, nome_apelido, status, intervalo_envio_seg,
            CASE WHEN token_dispositivo IS NULL THEN FALSE ELSE TRUE END AS tem_token
       FROM tb_medidores WHERE local_id = ? ORDER BY id`,
    [req.usuario.local_id]
  );
  res.json(linhas);
});

// POST /api/dispositivos/:id/token -> gera (ou troca) o token do ESP32 (salva hash SHA-256)
router.post('/dispositivos/:id/token', async (req, res) => {
  const medidor = await db.um(
    `SELECT id FROM tb_medidores WHERE id = ? AND local_id = ?`,
    [req.params.id, req.usuario.local_id]
  );
  if (!medidor) return res.status(404).json({ erro: 'Medidor nao encontrado neste local.' });

  const token = crypto.randomBytes(16).toString('hex');
  const tokenHash = regras.hashTokenDispositivo(token);
  await db.query(`UPDATE tb_medidores SET token_dispositivo = ? WHERE id = ?`, [tokenHash, medidor.id]);
  res.json({ ok: true, medidor_id: medidor.id, token });
});

module.exports = router;
