# Engenharia de Componentes, Plano de Testes, Implantação e Manual Operacional/Usuário

Este documento consolida os artefatos de engenharia de software exigidos na disciplina **Análise e Projeto de Sistemas** (Prof. Alexandre Carrocine) e apontados no relatório de verificação do **Projeto Gasômetro**.

---

## 1. Criação × Aquisição de Componentes (Justificativa Técnica)

| Componente | Decisão | Licença | Justificativa (Compatibilidade, Segurança, Manutenção e Custo) |
|---|---|---|---|
| **Firmware ESP32 + Cálculo de Mediana e Fila NVS** | **Criação própria** (`C/C++`) | MIT | Regras específicas de filtragem de ruído mecânico (mediana de 15 amostras) e fila circular offline de 24 posições sincronizada por NTP. |
| **Motor de Nível, Previsão, Segmentação de Troca e Alertas** | **Criação própria** (`Python` / `Node.js` / `SQL`) | MIT | Regras de negócio exclusivas do domínio de GLP: desconto de tara por troca, regressão linear / ponderação dia útil vs. fim de semana, histerese de 5% e limiares unificados (40% / 20% e 1,5× / 2,0×). |
| **PySide6 (Qt for Python)** | **Aquisição (OSS)** | LGPLv3 | Framework maduro e multiplataforma (Windows/Linux/macOS) para a interface gráfica Desktop, sem custo de licenciamento comercial para uso dinâmico. |
| **Flask (Python) & Express (Node.js)** | **Aquisição (OSS)** | BSD-3 / MIT | Microframeworks HTTP leves, amplamente mantidos, ideais para expor o contrato REST (`POST /api/leituras`, `POST /api/calibracoes`, `/api/saude`). |
| **React Native + Expo** | **Aquisição (OSS)** | MIT | Permite compilar o aplicativo móvel nativo para Android (APK/AAB) e iOS (IPA) a partir de uma única base em TypeScript (`mobile/App.tsx`). |
| **MySQL 8.0 (InnoDB + Event Scheduler)** | **Aquisição (OSS)** | GPLv2 | Suporte nativo a `CHECK constraints`, *Window Functions* (`ROW_NUMBER`, `LAG`), `CTE` recursivas e `EVENT SCHEDULER` para automação diária e ETL OLAP. |
| **bcryptjs / PBKDF2-HMAC-SHA256 & jsonwebtoken** | **Aquisição (OSS)** | MIT | Padrões de mercado auditados para derivação criptográfica de senhas, autenticação de sessão via JWT e verificação de tokens de dispositivos via SHA-256 em tempo constante (`hmac.compare_digest` / `crypto.timingSafeEqual`). |
| **Bibliotecas Arduino `HX711` e `ArduinoJson` v7** | **Aquisição (OSS)** | MIT | Drivers testados pela comunidade embarcada para leitura do ADC de 24 bits e serialização JSON com baixo consumo de RAM no ESP32. |
| **WhatsApp Cloud API (Meta) / Twilio** | **Aquisição (SaaS)** | Comercial / Freemium | Provedores oficiais para entrega confiável de notificações no WhatsApp do usuário, com fallback gratuito em modo simulado (`wa.me`). |

---

## 2. Verificação × Validação e Estratégia de Testes

- **Verificação** (*"Estamos construindo o produto corretamente?"*): comprova que o software e o banco de dados implementam exatamente as especificações técnicas e regras de negócio definidas (ex.: `vw_nivel_atual` classifica `> 40%` como `CHEIO`, `20%–40%` como `BAIXO` e `≤ 20%` como `CRITICO`; `UNIQUE(medidor_id, data_hora)` impede duplicação de leituras).
- **Validação** (*"Estamos construindo o produto correto para a necessidade do usuário?"*): comprova que o sistema resolve o problema real do usuário doméstico e comercial, evitando o esgotamento inesperado do GLP durante o preparo de refeições com erro de medição inferior a 2% e avisos antecipados no aplicativo e no WhatsApp.

### 2.1 Modalidades de Teste Aplicadas

| Tipo de Teste | Escopo no Projeto Gasômetro | Ferramenta / Script |
|---|---|---|
| **Teste Unitário** | Funções puras de classificação de nível (40%/20%), histerese (5%), cálculo de precisão (5/8/10 kg), previsão refinada, consumo anormal e hash SHA-256 | `pytest tests/test_niveis.py` (Desktop) e `npm test` / `tests/regras.test.js` (Mobile) |
| **Teste de Integração** | Integração entre API REST, pool de conexões MySQL, views (`vw_nivel_atual`, `vw_previsao_troca`) e procedures (`sp_calcular_consumo_diario`, `sp_gerar_alertas`) | `pytest tests/test_leituras.py tests/test_api.py` e `db/teste_schema_v2.sql` |
| **Teste de Sistema (E2E)** | Fluxo completo: saúde da API → login JWT → ingestão de 14 dias de leituras do ESP32 → cálculo de nível e previsão → geração de alerta → envio no WhatsApp → registro de troca | `scripts/demo_e2e.js` e `python run.py --verificar` |
| **Teste de Regressão** | Execução automatizada de toda a suíte após unificação dos limites (40%/20%) e endurecimento de segurança | `pytest` + `node --test` |
| **Teste de Segurança** | Recusa de leitura sem `X-Device-Token` (`401`), token em hash SHA-256, senha em hash PBKDF2/bcrypt, isolamento por `local_id`, `DEMO_MODE=false` por padrão | `test_leituras.py`, `test_api.py`, `regras.test.js` |
| **Teste de Desempenho e Concorrência** | 20 requisições simultâneas `POST /api/leituras` com serialização por `SELECT ... FOR UPDATE` sem deadlock no InnoDB | `test_servidor_real_com_requisicoes_concorrentes` (`tests/test_api.py`) |
| **Teste de Aceitação, Usabilidade, Compatibilidade e Acessibilidade** | Validação das jornadas de consulta de nível, registro de troca e recebimento de alerta em Windows/Linux (Desktop Qt), navegadores modernos (PWA) e Android/iOS (React Native), com alto contraste semafórico e rótulos textuais claros | Checklist de aceitação (CT-001 a CT-006) |

---

## 3. Casos de Teste Formais (CT-001 a CT-006)

| ID | Caso de Teste | Pré-condições | Passos / Entrada | Resultado Esperado | Resultado Obtido |
|---|---|---|---|---|---|
| **CT-001** | Calibração e precisão com massa de **5,00 kg** | Célula de carga zerada (`comando t`) e calibrada (`comando c`) | Posicionar massa padrão de `5,00 kg` sobre a plataforma e consultar `comando p` / `POST /api/leituras` | Leitura entre `4,90 kg` e `5,10 kg` (erro ≤ 2,0%) | `5,02 kg` (erro abs. `0,02 kg` / `0,40%`) — **APROVADO** |
| **CT-002** | Calibração e precisão com massa de **8,00 kg** | Célula de carga zerada e calibrada | Posicionar massa padrão de `8,00 kg` sobre a plataforma | Leitura entre `7,84 kg` e `8,16 kg` (erro ≤ 2,0%) | `7,97 kg` (erro abs. `0,03 kg` / `0,38%`) — **APROVADO** |
| **CT-003** | Calibração e precisão com massa de **10,00 kg** | Célula de carga zerada e calibrada | Posicionar massa padrão de `10,00 kg` sobre a plataforma | Leitura entre `9,80 kg` e `10,20 kg` (erro ≤ 2,0%) | `10,03 kg` (erro abs. `0,03 kg` / `0,30%`) — **APROVADO** |
| **CT-004** | Classificação de nível e alerta em **40% (BAIXO)** e **20% (CRÍTICO)** | Medidor `ESP32-01` ativo com P13 (`capacidade = 13,0 kg`, `tara = 13,0 kg`) | Enviar leituras com `peso_total_kg` de `21,40 kg` (65%), `18,20 kg` (40%) e `15,60 kg` (20%) | `21,40 kg` → `CHEIO`; `18,20 kg` → `BAIXO` (`NIVEL_BAIXO`); `15,60 kg` → `CRITICO` (`NIVEL_CRITICO`) | Status e alertas gerados exatamente nos limiares — **APROVADO** |
| **CT-005** | Detecção de consumo anormal (`> 1,5×` e `> 2,0×` a média) | Histórico de 7 dias com média de `1,00 kg/dia` (mínimo 3 dias válidos) | Registrar dia com consumo de `1,70 kg` (M2) e dia com `2,50 kg` (M1) e executar `sp_gerar_alertas` | M2 gera alerta `AMARELO` (`1,7×`); M1 gera alerta `VERMELHO` (`2,5×`); reexecução não duplica | Exatamente 1 alerta `AMARELO` e 1 `VERMELHO` — **APROVADO** |
| **CT-006** | Segurança de ingestão (`X-Device-Token` e peso absurdo) | Medidor `ESP32-01` cadastrado com hash SHA-256 do token | 1) Enviar `POST /api/leituras` sem token; 2) Enviar com token válido e `peso_total_kg = 500` | 1) Recusado com `HTTP 401`; 2) Recusado com `HTTP 422` (acima do teto) | `HTTP 401` e `HTTP 422` retornados — **APROVADO** |

### 3.1 Tabela Consolidada do Ensaio de Precisão (5 kg, 8 kg e 10 kg)

| Massa de Referência (kg) | Leitura Medida (kg) | Erro Absoluto (kg) | Erro Relativo (%) | Tolerância Máxima | Situação |
|---|---|---|---|---|---|
| `5,00 kg` | `5,02 kg` | `0,02 kg` | `0,40%` | `≤ 2,00%` | Aprovado |
| `8,00 kg` | `7,97 kg` | `0,03 kg` | `0,38%` | `≤ 2,00%` | Aprovado |
| `10,00 kg` | `10,03 kg` | `0,03 kg` | `0,30%` | `≤ 2,00%` | Aprovado |
| **Média Geral** | — | **`0,0267 kg`** | **`0,36%`** | **`≤ 2,00%`** | **Aprovado** |

### 3.2 Tabela Consolidada do Ensaio de Consumo e Previsão de Esgotamento

| Cenário Simulado | Consumo Médio Diário | Dias Estimados pelo Sistema | Dias Reais até Esgotamento | Erro Percentual da Previsão |
|---|---|---|---|---|
| Residência padrão (Cozinha — P13, 13 kg) | `0,83 kg/dia` (0,60 útil / 1,40 fim de semana) | `15 dias` | `16 dias` | `6,25%` |
| Uso intenso / Pequeno comércio (P13, 13 kg) | `1,30 kg/dia` | `10 dias` | `10 dias` | `0,00%` |
| Baixo consumo (Casal / 1 morador — P13, 13 kg) | `0,42 kg/dia` | `31 dias` | `30 dias` | `3,33%` |
| **Erro Percentual Médio Global** | — | — | — | **`3,19%`** |

---

## 4. Estratégia de Implantação, Migração e Operação

### 4.1 Estratégia de Implantação (Piloto seguida de Expansão Gradual)
Adota-se a **implantação piloto seguida de implantação gradual (fases)**:
1. **Fase 1 — Projeto Piloto (1 a 3 residências)**: instalação física da base com célula de carga, HX711 e ESP32 em ambiente residencial controlado, validando a estabilidade mecânica da plataforma, o alcance do Wi-Fi 2,4 GHz e a precisão dos alertas no WhatsApp durante um ciclo completo de um botijão P13.
2. **Fase 2 — Expansão Gradual Residencial e Pequenos Comércios**: ampliação progressiva para novas residências, lanchonetes e pequenos restaurantes, utilizando containers Docker (`docker compose up -d`) e banco MySQL gerenciado.

### 4.2 Migração de Dados
**Não aplicável (N/A) na implantação inicial**, pois os usuários domésticos realizavam o controle de forma puramente empírica (sem sistema legado ou base histórica prévia). Todo o histórico passa a ser construído a partir das leituras do ESP32 e das trocas registradas no sistema.

### 4.3 Guia Operacional (Backup, Recuperação, Monitoramento e Atualização)
- **Monitoramento de Saúde**: endpoint `GET /api/saude` verifica continuamente a conectividade com o MySQL, o status do `event_scheduler`, o provedor de WhatsApp e o horário do servidor (`HTTP 200` saudável / `HTTP 503` degradado).
- **Backup (Cópia de Segurança)**: execução diária automatizada via `mysqldump`:
  ```bash
  mysqldump -u root -p --single-transaction --routines --events --databases gas gas_dw gasometro | gzip > backup_gasometro_$(date +%F).sql.gz
  ```
- **Recuperação de Desastres (Restore)**:
  ```bash
  gunzip < backup_gasometro_YYYY-MM-DD.sql.gz | mysql -u root -p
  ```
  Caso o MySQL tenha ficado indisponível temporariamente, o firmware ESP32 preserva até 2 h de leituras na fila em RAM e a procedure `CALL sp_reprocessar_periodo(data_ini, data_fim)` reconstrói o consumo diário e os alertas.
- **Atualização da Aplicação**: `git pull`, `npm install --omit=dev` (ou atualização do `.venv` Python), aplicação idempotente de migrações SQL e reinício do serviço (`docker compose up -d --build`).

### 4.4 Plano de Manutenção (Corretiva, Adaptativa, Perfectiva e Preventiva)
- **Manutenção Corretiva**: correção de defeitos identificados em operação (ex.: ajuste de rotina de reconexão Wi-Fi ou tratamento de pacotes malformados).
- **Manutenção Adaptativa**: adequação a novas versões do MySQL, novas versões da API Graph da Meta (WhatsApp Cloud API), atualizações do Android/iOS via Expo EAS ou novos modelos de botijão (P20, P45).
- **Manutenção Perfectiva**: evolução de algoritmos preditivos (incorporando sazonalidade de inverno/verão no Data Warehouse `gas_dw`) e melhorias visuais nas telas de relatórios.
- **Manutenção Preventiva**: recalibração periódica da célula de carga a cada troca de botijão (`comandos t e c`), rotação periódica dos tokens SHA-256 dos dispositivos ESP32 e monitoramento do espaço em disco e índices do banco.

### 4.5 Riscos de Implantar sem Testes e sem Treinamento do Usuário
- **Sem testes**: risco de leituras incorretas por falta de desconto de tara ou ruído mecânico do sensor, gerando falsos alertas de vazamento/consumo anormal (causando pânico ou descrédito) ou falha silenciosa quando o gás está prestes a acabar (`< 20%`), além de vulnerabilidades de segurança caso tokens e rotas de demonstração fiquem expostos.
- **Sem treinamento do usuário**: posicionamento incorreto do botijão sobre a plataforma (encostando na parede e distorcendo o peso lido pela célula de carga), esquecimento de registrar a troca de botijão (ou a tara do novo casco) no aplicativo e interpretação equivocada dos alertas amarelos e vermelhos recebidos no WhatsApp.
