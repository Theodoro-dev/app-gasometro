'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const regras = require('../src/regras');

test('Classificacao unificada de nivel (CHEIO > 40%, BAIXO 20-40%, CRITICO <= 20%)', () => {
  assert.equal(regras.classificarNivel(100), 'CHEIO');
  assert.equal(regras.classificarNivel(41), 'CHEIO');
  assert.equal(regras.classificarNivel(40), 'BAIXO');
  assert.equal(regras.classificarNivel(21), 'BAIXO');
  assert.equal(regras.classificarNivel(20), 'CRITICO');
  assert.equal(regras.classificarNivel(0), 'CRITICO');
});

test('Calculo de nivel de GLP com tara e capacidade P13', () => {
  const n = regras.calcularNivel(21.4, 13.0, 13.0);
  assert.equal(n.gas_restante_kg, 8.4);
  assert.equal(n.percentual_restante, 65);
  assert.equal(n.status_nivel, 'CHEIO');

  const vazio = regras.calcularNivel(12.5, 13.0, 13.0);
  assert.equal(vazio.gas_restante_kg, 0);
  assert.equal(vazio.percentual_restante, 0);
  assert.equal(vazio.status_nivel, 'CRITICO');
});

test('CT-001/CT-002/CT-003: Ensaio de precisao com pesos conhecidos (5 kg, 8 kg e 10 kg)', () => {
  const medicoes = [
    [5.0, 5.02],
    [8.0, 7.97],
    [10.0, 10.03],
  ];
  const res = regras.avaliarPrecisao(medicoes, 2.0);
  assert.equal(res.amostras, 3);
  assert.equal(res.erro_maximo_kg, 0.03);
  assert.equal(res.erro_percentual_medio, 0.36);
  assert.equal(res.aprovado, true);
});

test('CT-004: Previsao refinada ponderando dias uteis vs. fim de semana e erro percentual', () => {
  const historico = [
    { data: '2026-11-08', consumo_kg: 1.4, dia_util: false },
    { data: '2026-11-09', consumo_kg: 0.6, dia_util: true },
    { data: '2026-11-10', consumo_kg: 0.6, dia_util: true },
    { data: '2026-11-11', consumo_kg: 0.6, dia_util: true },
    { data: '2026-11-12', consumo_kg: 0.6, dia_util: true },
    { data: '2026-11-13', consumo_kg: 0.6, dia_util: true },
    { data: '2026-11-14', consumo_kg: 1.4, dia_util: false },
  ];
  const prev = regras.calcularPrevisaoRefinada(8.3, historico, '2026-11-15');
  assert.equal(prev.media_dia_util, 0.6);
  assert.equal(prev.media_fim_semana, 1.4);
  assert.equal(prev.taxa_ponderada_dia, 0.83);
  assert.equal(prev.dias_estimados_restantes, 10);
  assert.equal(prev.data_estimada_troca, '2026-11-25');
  assert.equal(regras.erroPercentualPrevisao(15, 16), 6.25);
});

test('CT-005: Alertas de consumo anormal (AMARELO > 1,5x e VERMELHO > 2,0x, min 3 dias)', () => {
  const hist = [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];
  assert.equal(regras.avaliarConsumoAnormal(1.5, hist), null); // exatamente 1,5x nao dispara (> 1,5x)
  assert.equal(regras.avaliarConsumoAnormal(1.7, hist), 'AMARELO');
  assert.equal(regras.avaliarConsumoAnormal(2.0, hist), 'AMARELO');
  assert.equal(regras.avaliarConsumoAnormal(2.5, hist), 'VERMELHO');
  assert.equal(regras.avaliarConsumoAnormal(3.0, [1.0, 1.0]), null); // menos de 3 dias
});

test('CT-006: Seguranca do token do dispositivo ESP32 (hash SHA-256 e verificacao obrigatoria)', () => {
  const token = 'demo-token-esp32-01';
  const hash = regras.hashTokenDispositivo(token);
  assert.equal(hash.length, 64);
  assert.equal(regras.verificarTokenDispositivo(token, hash), true);
  assert.equal(regras.verificarTokenDispositivo('token-errado', hash), false);
  assert.equal(regras.verificarTokenDispositivo('', hash), false);
  assert.equal(regras.verificarTokenDispositivo(token, null), false);
});
