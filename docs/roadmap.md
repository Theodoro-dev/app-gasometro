# Roadmap de Desenvolvimento (Concluído)

Todas as fases planejadas para o projeto foram implementadas e verificadas:

## Fase 0: Planejamento e Especificação
- [x] Definição dos requisitos funcionais e técnicos (ESP32 + HX711 + MySQL + API)
- [x] Mapeamento de entradas e saídas e regras de negócio (limites unificados 40% / 20%)
- [x] Design e prototipação das interfaces (PWA e App Mobile React Native)

## Fase 1: Banco de Dados OLTP (`gas`) e OLAP (`gas_dw`)
- [x] Criação das 10 tabelas OLTP (`db/schema_v2.sql`) + fila de reenvio WhatsApp (`db/patch_v3_whatsapp.sql`)
- [x] Views `vw_nivel_atual`, `vw_media_consumo` (com separação dia útil/fim de semana) e `vw_previsao_troca`
- [x] Procedures `sp_calcular_consumo_diario`, `sp_gerar_alertas`, `sp_reprocessar_periodo` e `sp_atualizar_status_medidores`
- [x] Eventos agendados `ev_processar_consumo_diario` e `ev_verificar_medidores_offline`
- [x] Modelo dimensional OLAP `gas_dw` (`dim_data`, `dim_hora`, `dim_medidor`, `fato_consumo`) e ETL `sp_etl_carregar_dw()` (`db/olap_dw.sql`)

## Fase 2: Firmware IoT (ESP32 + HX711)
- [x] Leitura com filtro de mediana de 15 amostras e calibração persistente em NVS (`t` e `c`)
- [x] Envio HTTP `POST /api/leituras` autenticado por `X-Device-Token`
- [x] Fila offline circular de 24 posições sincronizada via NTP e endpoint local `/status`

## Fase 3: Backend e API REST (Node.js + Express)
- [x] Autenticação de usuários com bcrypt + JWT (`src/auth.js`, `src/routes/auth.js`)
- [x] Autenticação de dispositivos ESP32 com hash SHA-256 em tempo constante (`src/regras.js`, `src/routes/leituras.js`)
- [x] Rotas de nível, previsão refinada, consumo diário, histórico de nível, trocas, alertas e calibração

## Fase 4: Interfaces Clientes (PWA e App Nativo React Native)
- [x] Aplicação Web Progressiva instalável (`public/index.html`, `public/app.js`, `public/sw.js`)
- [x] Aplicativo Mobile Nativo Android/iOS em TypeScript + React Native + Expo (`mobile/App.tsx`, `mobile/eas.json`)

## Fase 5: Canal de Notificações WhatsApp
- [x] Integração com WhatsApp Cloud API (Meta), Twilio e modo simulado (`wa.me`)
- [x] Worker em background com fila de retentativas (`tb_whatsapp_fila`) e garantia de não duplicação

## Fase 6: Testes, Segurança e Validação
- [x] Testes unitários automatizados (`npm test` -> `tests/regras.test.js`) cobrindo limites 40%/20%, precisão (5, 8 e 10 kg), previsão refinada, alertas e hash SHA-256
- [x] Testes de banco (`db/teste_schema_v2.sql`) e ponta a ponta (`scripts/demo_e2e.js`)
- [x] Endurecimento de segurança (`DEMO_MODE=false` por padrão, login sem credenciais pré-preenchidas, `EXPO_PUBLIC_API_URL` obrigatório)
