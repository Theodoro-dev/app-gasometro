# Modelo de Dados Implementado (OLTP `gas` e OLAP `gas_dw`)

Este documento reflete o esquema real implementado em `db/schema_v2.sql`, `db/patch_v3_whatsapp.sql` e `db/olap_dw.sql`.

## 1. Banco Transacional OLTP (`gas`)

| Tabela | Chave Primária | Principais Colunas e Restrições |
|---|---|---|
| `tb_locais` | `id` (INT) | `nome_local`, `tipo_local` (`CHECK IN ('RESIDENCIAL', 'INDUSTRIAL')`), `created_at` |
| `tb_medidores` | `id` (INT) | `local_id` (FK), `identificador_esp32` (`UNIQUE`), `capacidade_botijao_kg`, `peso_vazio_botijao_kg`, `nome_apelido`, `token_dispositivo` (hash SHA-256, `VARCHAR(64)`), `intervalo_envio_seg` (`DEFAULT 300`), `status` (`ATIVO`, `INATIVO`, `OFFLINE`) |
| `tb_leituras` | `id` (INT) | `medidor_id` (FK), `data_hora`, `peso_total_kg` (`>= 0`), `UNIQUE (medidor_id, data_hora)` |
| `tb_trocas_botijao` | `id` (INT) | `medidor_id` (FK), `data_hora`, `peso_botijao_novo_kg`, `tara_botijao_kg` (`NULL` ou `>= 0`), `UNIQUE (medidor_id, data_hora)` |
| `tb_consumo_diario` | `id` (INT) | `medidor_id` (FK), `data` (`DATE`), `peso_inicio_dia_kg`, `peso_fim_dia_kg`, `consumo_kg`, `dia_util` (`BOOLEAN`), `UNIQUE (medidor_id, data)` |
| `tb_usuarios` | `id` (INT) | `local_id` (FK), `email` (`UNIQUE`), `senha_hash` (bcrypt), `created_at` |
| `tb_canais_notificacao` | `id` (INT) | `usuario_id` (FK), `tipo` (`PUSH`, `EMAIL`, `SMS`, `WHATSAPP`), `destino`, `ativo`, `UNIQUE (usuario_id, tipo, destino)` |
| `tb_alertas` | `id` (INT) | `medidor_id` (FK), `tipo` (`VERMELHO`, `AMARELO`, `NIVEL_BAIXO`, `NIVEL_CRITICO`, `OFFLINE`), `data_referencia` (`DATE`), `data_hora`, `UNIQUE (medidor_id, data_referencia)` |
| `tb_notificacoes_enviadas` | `id` (INT) | `alerta_id` (FK), `canal_id` (FK), `provedor`, `modo`, `status` (`ENVIADO`, `SIMULADO`, `PENDENTE`, `ERRO`), `mensagem`, `link_whatsapp`, `erro`, `tentativas`, `data_hora_envio`, `UNIQUE (alerta_id, canal_id)` |
| `tb_whatsapp_fila` | `id` (INT) | `alerta_id` (FK), `canal_id` (FK), `criado_em`, `tentativas`, `ultima_tentativa`, `status` (`PENDENTE`, `ENVIADO`, `DESISTIU`), `UNIQUE (alerta_id, canal_id)` |
| `tb_calibracoes` | `id` (INT) | `medidor_id` (FK), `data_hora`, `fator_calibracao` (`DOUBLE`), `offset_zero` (`BIGINT`), `peso_referencia_kg` (`DECIMAL(6,2)`) |

### Views OLTP
- `vw_nivel_atual`: calcula `gas_restante_kg`, `percentual_restante` (usando a tara da última troca em `tb_trocas_botijao` ou a tara inicial do medidor) e `status_nivel` (`CHEIO > 40%`, `BAIXO 20%–40%`, `CRITICO ≤ 20%`).
- `vw_media_consumo`: calcula `media_consumo_dia`, `media_dia_util`, `media_fim_semana` e `taxa_ponderada_dia` (ponderando 5/7 dias úteis e 2/7 fim de semana nos últimos 7 dias).
- `vw_previsao_troca`: combina `vw_nivel_atual` e `vw_media_consumo` para estimar `dias_estimados_restantes` e `data_estimada_troca`.

### Procedures e Eventos
- `sp_calcular_consumo_diario(p_data)`: divide o dia em trechos caso haja troca de botijão e grava o consumo total em `tb_consumo_diario`.
- `sp_gerar_alertas(p_data)`: gera alerta `AMARELO` (`> 1,5×` a média) ou `VERMELHO` (`> 2,0×` a média) exigindo mínimo de 3 dias de histórico nos 7 dias anteriores.
- `sp_reprocessar_periodo(p_ini, p_fim)`: recalcula consumo e alertas para um intervalo de datas.
- `sp_atualizar_status_medidores(p_horas)`: marca como `OFFLINE` medidores `ATIVO` sem leitura há mais de `p_horas` horas e restaura para `ATIVO` quando voltam a transmitir.
- `ev_processar_consumo_diario` (diário às 00:10 BRT) e `ev_verificar_medidores_offline` (a cada 1 hora).

## 2. Banco Analítico OLAP (`gas_dw` — `db/olap_dw.sql`)

Modelo dimensional em esquema estrela (*Star Schema*) no nível da leitura:
- `dim_data`: `data_key` (`INT` PK `YYYYMMDD`), `data` (`DATE`), `ano` (`SMALLINT`), `mes` (`TINYINT`), `dia` (`TINYINT`), `dia_semana` (`VARCHAR(20)`), `fim_de_semana` (`BOOLEAN`).
- `dim_hora`: `hora_key` (`INT` PK `HHMM`), `hora` (`TINYINT`), `minuto` (`TINYINT`), `periodo_dia` (`VARCHAR(20)`).
- `dim_medidor`: `medidor_key` (`INT` PK), `identificador_esp32` (`VARCHAR(100)`), `capacidade_botijao_kg` (`DECIMAL(6,2)`), `nome_apelido` (`VARCHAR(100)`), `residencia` (`VARCHAR(200)`), `tipo_local` (`VARCHAR(20)`).
- `fato_consumo`: `id` (`BIGINT` PK), `medidor_key` (FK), `data_key` (FK), `hora_key` (FK), `leitura_oltp_id` (`INT`), `peso_kg` (`DECIMAL(6,2)`), `consumo_kg` (`DECIMAL(6,2)`), `flag_troca_botijao` (`BOOLEAN`).
- Procedure de ETL: `sp_etl_carregar_dw()` e evento diário `ev_etl_carregar_dw` (00:20 BRT).
