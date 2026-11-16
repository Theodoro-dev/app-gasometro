# Arquitetura do Gasômetro (Mobile Nativo, PWA e Backend Express)

## Fluxo de ponta a ponta

```
   ESP32 + HX711 (célula de carga)
              │  POST /api/leituras  { identificador_esp32, peso_total_kg }
              │  X-Device-Token: <token do medidor> (comparado via SHA-256)
              ▼
      ┌───────────────────────┐        ┌──────────────────────────────────┐
      │  API (Node/Express)   │──────▶ │  MySQL 8 — OLTP (banco gas)      │
      │  valida faixa,        │        │  tb_leituras · tb_trocas_botijao │
      │  autentica SHA-256,   │        │  procedures + eventos:           │
      │  gera alertas de nível│        │   sp_calcular_consumo_diario     │
      └───────────────────────┘        │   sp_gerar_alertas               │
          ▲               ▲            │   sp_atualizar_status_medidores  │
          │ REST + JWT    │ REST + JWT │  views:                          │
          │               │            │   vw_nivel_atual (40% / 20%)     │
  ┌───────┴───────┐ ┌─────┴──────────┐ │   vw_media_consumo (útil / fds)  │
  │ App Web (PWA) │ │ App Mobile     │ │   vw_previsao_troca (ponderada)  │
  │ (public/)     │ │ React Native / │ └────────────────┬─────────────────┘
  │ 6 abas        │ │ Expo (mobile/) │                  │ ETL diário (00:20)
  └───────────────┘ └────────────────┘                  ▼
                                       ┌──────────────────────────────────┐
                                       │  MySQL 8 — OLAP (banco gas_dw)   │
                                       │  dim_data · dim_hora             │
                                       │  dim_medidor · fato_consumo      │
                                       │  sp_etl_carregar_dw()            │
                                       └──────────────────────────────────┘
              ▲
              │  avisos enviados
      ┌───────┴──────────────────────────────────────────────────┐
      │  Worker de notificações (na API, a cada 60 s)            │
      │  pendentes → envia WhatsApp → tb_notificacoes_enviadas   │
      │  falhou? tb_whatsapp_fila (reenvio até N tentativas)     │
      └──────────────────────────────────────────────────────────┘
                                │
                     WhatsApp Cloud API (Meta) / Twilio
                     ou modo simulado (link wa.me)
```

## Interfaces do Repositório

Este repositório oferece **duas interfaces clientes** conectadas à mesma API REST (`src/`):

1. **App Web Progressivo — PWA (`public/`)**: servido diretamente pela API Express em `http://localhost:3000`, escrito em HTML5, CSS3 e JavaScript puro (sem etapa de build), instalável no celular ou computador via Service Worker (`sw.js`) e `manifest.webmanifest`. Contém 6 abas: *Início*, *Botijões*, *Trocar*, *Histórico*, *WhatsApp* e *Ajustes*.
2. **App Mobile Nativo — Android e iOS (`mobile/`)**: escrito em **TypeScript com React Native e Expo (`mobile/App.tsx`)**, utilizando componentes nativos (`SafeAreaView`, `ScrollView`, `RefreshControl`, `Modal`, `Linking`) e perfis de build da EAS (`eas.json`) para geração de APK/AAB (Android) e IPA (iOS). Exige a configuração explícita de `EXPO_PUBLIC_API_URL`.

> **Relação com o repositório Desktop (`Projeto-gasometro`)**: o projeto conta também com a aplicação Desktop em Python 3.12 + PySide6 (Qt) + Flask, que utiliza o mesmo firmware ESP32, o mesmo contrato HTTP (`POST /api/leituras` e `POST /api/calibracoes` com `X-Device-Token`) e os mesmos limites de negócio (`CHEIO > 40%`, `BAIXO 20%–40%`, `CRÍTICO ≤ 20%`).

## Por que a API fica no meio

Se o aplicativo falasse direto com o MySQL, a senha do banco viajaria dentro do cliente. A API autentica o usuário (JWT), guarda a senha do banco só no servidor e **filtra tudo pelo `local_id` do usuário** — nenhuma consulta sai da API sem esse filtro (`routes/medidores.js`, `routes/alertas.js`, `routes/canais.js`, `routes/notificacoes.js`).

## Quem calcula o quê

| Cálculo | Onde roda | Por quê |
|---|---|---|
| Consumo do dia (com trechos por causa da troca) | `sp_calcular_consumo_diario` no banco | uma única fonte de verdade, repetível |
| Média de 7 dias e separação dia útil vs. fim de semana | view `vw_media_consumo` | ignora o dia atual e dias sem dados; separa `dia_util` |
| Nível, percentual e status (`> 40%` CHEIO, `20–40%` BAIXO, `≤ 20%` CRÍTICO) | view `vw_nivel_atual` + `src/regras.js` | usa a tara da última troca quando existe |
| Previsão refinada de troca (ponderada 5/7 útil + 2/7 fim de semana) | view `vw_previsao_troca` + `src/regras.js` | estima dias restantes e data prevista considerando o histórico |
| Alertas de consumo anormal (`AMARELO > 1,5×`, `VERMELHO > 2,0×`) | `sp_gerar_alertas` + `src/regras.js` | média > 0, mínimo de 3 dias de histórico |
| Alertas por nível (`NIVEL_BAIXO ≤ 40%`, `NIVEL_CRITICO ≤ 20%`) | `routes/leituras.js` (`POST /api/leituras`) | dispara aviso preventivo quando o gás entra na faixa de atenção ou crítica |
| Status OFFLINE do medidor (após 2 h sem leitura) | `sp_atualizar_status_medidores` | evento horário (`ev_verificar_medidores_offline`) |
| Carga do Data Warehouse OLAP (`gas_dw`) | `sp_etl_carregar_dw` (`db/olap_dw.sql`) | popula `dim_data`, `dim_hora`, `dim_medidor` e `fato_consumo` |
| Validação de peso absurdo | API (`routes/leituras.js`) | teto = capacidade + tara + margem |
| Texto e envio do aviso | API (`services/whatsapp.js`, `notificacoes.js`) | canal externo (WhatsApp Meta/Twilio/Simulado) |

## Idempotência

| Situação | Garantia |
|---|---|
| Rodar `sp_gerar_alertas` várias vezes | `UNIQUE (medidor_id, data_referencia)` + `ON DUPLICATE KEY UPDATE` |
| Rodar o cálculo de consumo de novo no mesmo dia | `UNIQUE (medidor_id, data)` na `tb_consumo_diario` |
| Mesma leitura enviada duas vezes pelo ESP32 | `UNIQUE (medidor_id, data_hora)` na `tb_leituras` |
| Mesmo aviso enviado duas vezes | `UNIQUE (alerta_id, canal_id)` na `tb_notificacoes_enviadas` |
| Rodar `sp_etl_carregar_dw()` várias vezes | `UNIQUE (medidor_key, leitura_oltp_id)` na `fato_consumo` |
| Provedor de WhatsApp fora do ar | `tb_whatsapp_fila` com contagem de tentativas |

## Segurança

- Senha do usuário em **bcrypt**; sessão em **JWT** com validade configurável.
- Dispositivo ESP32 autenticado por **token obrigatório por medidor** (`X-Device-Token`), armazenado no banco como **hash SHA-256** (`VARCHAR(64)`) e verificado em tempo constante (`crypto.timingSafeEqual`). Medidores sem token ou sem cabeçalho recebem `HTTP 401`.
- Tela de login sem credenciais pré-preenchidas tanto no PWA (`public/index.html`) quanto no app React Native (`mobile/App.tsx`).
- `DEMO_MODE=false` por padrão (`src/config.js`, `.env.example`, `docker-compose.yml`), mantendo as rotas `/api/demo/*` desativadas em produção.
