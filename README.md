# Gasômetro — Monitor Inteligente de Consumo de GLP (Mobile, PWA e API)

Plataforma para acompanhar o **nível de gás do botijão** (medido por célula de carga + HX711 + ESP32), a **previsão refinada de troca** e receber **alertas por nível e por consumo anormal no WhatsApp**.

Este repositório reúne o backend **Node.js + Express**, o banco **MySQL 8** (transacional OLTP `gas` e analítico OLAP `gas_dw`), a interface web **PWA (`public/`)**, o aplicativo móvel nativo **React Native + Expo (`mobile/`)** e o **firmware do ESP32 (`firmware/`)**.

> **Ecossistema Gasômetro**: este repositório atua em conjunto com o repositório Desktop ([`Projeto-gasometro`](https://github.com/PedroWestin/Projeto-gasometro), em Python 3.12 + PySide6/Qt + Flask). Ambos consomem o mesmo protocolo IoT do firmware ESP32 (`POST /api/leituras` e `POST /api/calibracoes` com `X-Device-Token`) e adotam as mesmas regras de negócio unificadas (**CHEIO > 40%**, **BAIXO 20%–40%**, **CRÍTICO ≤ 20%**).

| Camada | O que foi implementado |
|---|---|
| Banco OLTP (MySQL 8) | `db/schema_v2.sql` + `db/patch_v3_whatsapp.sql` (11 tabelas, 3 views, 4 procedures e 2 eventos agendados) |
| Banco OLAP (MySQL 8) | `db/olap_dw.sql` (Data Warehouse `gas_dw` em esquema estrela: `dim_data`, `dim_hora`, `dim_medidor`, `fato_consumo` + ETL `sp_etl_carregar_dw`) |
| API REST | Node.js + Express (`src/`): login JWT/bcrypt, nível, previsão ponderada (dia útil vs. fim de semana), consumo, trocas, alertas de nível e consumo anormal, calibração e ingestão do ESP32 |
| App Web (PWA) | `public/`: aplicação web progressiva instalável (HTML5/CSS3/JS): abas *Início*, *Botijões*, *Trocar*, *Histórico*, *WhatsApp* e *Ajustes* |
| App Mobile Nativo | `mobile/`: aplicativo Android e iOS em **TypeScript (React Native + Expo)** com perfis de build EAS (`eas.json`) |
| Notificações | Worker assíncrono (`src/services/notificacoes.js`) que envia alertas pelo **WhatsApp** (Meta Cloud API, Twilio ou modo simulado `wa.me`) com fila de reenvio |
| Firmware ESP32 | `firmware/esp32_gasometro/`: leitura HX711 com mediana de 15 amostras, calibração em NVS e fila offline de 24 posições |

![Tela Início](docs/capturas/02-inicio.png)

---

## 1. Como rodar (Servidor + PWA)

Requer **MySQL 8.0.19+** e **Node.js 18+**.

```bash
npm install          # instala dependências
npm run db:criar     # cria os bancos gas (OLTP) e gas_dw (OLAP), aplica schema + patch e cria o usuário da API
npm run seed         # cria local, usuário demo, 3 medidores P13 (tokens com hash SHA-256) e canal WhatsApp
npm start            # sobe API + PWA em http://localhost:3000
```

Abra `http://localhost:3000` e autentique-se com a conta criada pelo seed (`demo@gasometro.app` / `gasometro123`).

### Como rodar o App Mobile Nativo (`mobile/` — Android e iOS)

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=http://<IP_DA_SUA_MAQUINA>:3000 npx expo start
```

Veja detalhes de geração de APK/AAB e IPA em [`mobile/README.md`](mobile/README.md) e [`mobile/COMO-GERAR-O-APP.md`](mobile/COMO-GERAR-O-APP.md).

### Com Docker

```bash
docker compose up --build
# app e API em http://localhost:3000 (já inicializa os bancos gas e gas_dw)
```

---

## 2. Testes e Verificações

### Testes unitários (regras de nível 40%/20%, precisão 5/8/10 kg, previsão refinada, alertas e hash SHA-256)

```bash
npm test
```

### Validação do banco SQL (`db/teste_schema_v2.sql`)

```bash
npm run db:testar
```

| Teste | Esperado | Resultado |
|---|---|---|
| 1. Consumo de ontem | M1 2,50 · M2 1,70 · M3 0,00 · M4 1,50 · M5 NULL | OK |
| 2. Alertas | exatamente M1 VERMELHO e M2 AMARELO | OK |
| 3. Idempotência (`sp_gerar_alertas`) | rodar de novo mantém 2 alertas | OK |
| 4. Nível atual (`vw_nivel_atual`) | 73%, 79%, 54%, 96%, 85% — todos CHEIO (> 40%) | OK |
| 5. Média e previsão (`vw_previsao_troca`) | 1,21 · 1,10 · 0,00 · 1,07 · sem média | OK |
| 6. Integridade referencial e CHECKs | 4 comandos inválidos recusados (1062, 1062, 3819, 1452) | OK |

### Teste ponta a ponta pela API (requer `DEMO_MODE=true`)

```bash
DEMO_MODE=true npm run demo
```

---

## 3. Telas do Aplicativo (PWA e React Native)

| Tela | O que mostra | Origem no banco |
|---|---|---|
| **Início** | nível, status (`CHEIO`/`BAIXO`/`CRÍTICO`), previsão refinada (dias e data de troca) e alertas recentes | `vw_previsao_troca`, `tb_alertas` |
| **Botijões** | lista dos medidores com apelido, nível e situação (`ATIVO`/`INATIVO`/`OFFLINE`) | `vw_nivel_atual`, `tb_medidores` |
| **Trocar** | registra a troca do botijão; nível e previsão se recalculam automaticamente | `INSERT tb_trocas_botijao` |
| **Histórico** | consumo por dia (gráfico), alertas, trocas e consumo consolidado por mês | `tb_consumo_diario`, `tb_alertas`, `tb_trocas_botijao` |
| **WhatsApp** | canais, envio de teste, fila de pendentes e avisos enviados | `tb_canais_notificacao`, `tb_notificacoes_enviadas` |
| **Ajustes** | dispositivos/tokens SHA-256 do ESP32, regras em vigor e ferramentas de simulação | `tb_medidores`, `/api/saude` |

---

## 4. Rotas da API

Todas as rotas exigem `Authorization: Bearer <token>` (exceto login, saúde e as rotas do firmware ESP32 autenticadas por `X-Device-Token`).

| Método e rota | Para que serve | Origem no banco |
|---|---|---|
| `POST /api/auth/login` | login (senha em hash bcrypt) | `tb_usuarios` |
| `GET /api/medidores/nivel` | nível atual de cada medidor | `vw_nivel_atual` |
| `GET /api/medidores/:id/previsao` | dias e data estimada de troca (ponderada dia útil vs. fim de semana) | `vw_previsao_troca` |
| `GET /api/medidores/:id/consumo?de=&ate=` | consumo diário | `tb_consumo_diario` |
| `GET /api/medidores/:id/nivel-historico` | evolução do percentual de nível ao longo dos dias | `tb_leituras` |
| `GET/POST /api/medidores/:id/trocas` | histórico e registro de trocas | `tb_trocas_botijao` |
| `GET /api/alertas` · `/api/alertas/resumo` | alertas (consumo anormal e nível) e contadores | `tb_alertas` |
| `GET/POST/PATCH/DELETE /api/canais` | canais de aviso (WhatsApp, SMS, E-mail, Push) | `tb_canais_notificacao` |
| `POST /api/canais/:id/teste` | mensagem de teste no WhatsApp | — |
| `GET /api/notificacoes` · `/pendentes` · `POST /processar` | trilha, fila e disparo manual | `tb_notificacoes_enviadas` |
| `POST /api/leituras` | **ESP32** envia o peso lido (exige `X-Device-Token`) | `tb_leituras`, `tb_alertas` |
| `POST /api/calibracoes` | registra calibração (aceita `X-Device-Token` do firmware ou `Bearer` do usuário) | `tb_calibracoes` |
| `GET /api/dispositivos` · `POST /api/dispositivos/:id/token` | identificadores e geração de token SHA-256 para o firmware | `tb_medidores` |
| `GET /api/medidores/relatorios/consumo-mensal` | consumo consolidado por mês | `tb_consumo_diario` |
| `GET /api/saude` | estado do banco, do canal e das regras | — |

---

## 5. Regras de Negócio Unificadas

| Regra | Valor / Comportamento | Onde está |
|---|---|---|
| Limites do status do botijão | **CHEIO** > 40%, **BAIXO** 20%–40%, **CRÍTICO** ≤ 20% | `vw_nivel_atual` + `src/regras.js` + `.env` |
| Alertas gerados | Consumo anormal (`AMARELO` > 1,5×, `VERMELHO` > 2,0× a média de 7 dias, mín. 3 dias) **e** nível (`NIVEL_BAIXO` ≤ 40%, `NIVEL_CRITICO` ≤ 20%) | `sp_gerar_alertas` + `src/routes/leituras.js` |
| Previsão de troca | Ponderada pelo histórico de dias úteis (5/7) e fins de semana (2/7) | `vw_media_consumo`, `vw_previsao_troca`, `src/regras.js` |
| Tempo sem leitura para OFFLINE | 2 horas | `HORAS_OFFLINE` + `ev_verificar_medidores_offline` |
| Segurança do token do ESP32 | Guardado como hash **SHA-256** (`VARCHAR(64)`); obrigatório em `POST /api/leituras` | `src/regras.js`, `src/routes/leituras.js` |
| Modo demonstração (`DEMO_MODE`) | `false` por padrão (rotas `/api/demo/*` desligadas) | `src/config.js`, `.env.example`, `docker-compose.yml` |

---

## 6. Licença

Distribuído sob a licença MIT. Veja o arquivo [LICENSE](LICENSE).
