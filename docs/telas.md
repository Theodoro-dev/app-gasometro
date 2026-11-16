# Especificação das Telas Implementadas (PWA e App Mobile React Native)

Este documento descreve as telas implementadas no PWA (`public/`) e no aplicativo móvel nativo (`mobile/App.tsx`).

## Tela de Login
- Campos de **E-mail** e **Senha** (sem credenciais pré-preenchidas por segurança).
- Autenticação via `POST /api/auth/login` retornando token JWT.

## Cabeçalho Global
- Indicador de conexão com a API, nome do local monitorado (`nome_local`) e e-mail do usuário.
- Selo de status do canal WhatsApp (`modo simulado` ou provedor ativo `meta` / `twilio`).
- Botão **Sair** (encerra a sessão JWT).

## Navegação Principal
- **PWA (`public/`)**: 6 abas (*Início*, *Botijões*, *Trocar*, *Histórico*, *WhatsApp*, *Ajustes*).
- **App Nativo React Native (`mobile/`)**: 5 abas (*Início*, *Botijões*, *Trocar*, *Histórico*, *WhatsApp*) com suporte a *pull-to-refresh*.

## 1. Início (Visão Geral)
- **Faixa de status do WhatsApp**: resumo de avisos enviados, alertas recentes em 30 dias e atalho para disparar avisos pendentes.
- **Cartões dos Medidores**: exibem apelido do botijão, identificador do ESP32, anel/medidor semicircular com percentual restante, status de nível (`CHEIO`, `BAIXO`, `CRÍTICO`), status do sensor (`ATIVO`, `OFFLINE`, `INATIVO`), gás restante em kg, peso bruto lido, média de consumo dos últimos 7 dias, autonomia estimada em dias e **data prevista da próxima troca**.
- **Alertas Recentes**: lista os alertas gerados por consumo anormal (`AMARELO` > 1,5× a média, `VERMELHO` > 2,0× a média) e por nível (`NIVEL_BAIXO` ≤ 40%, `NIVEL_CRITICO` ≤ 20%).

## 2. Botijões
- Lista detalhada de todos os medidores do local com barra/anel de nível, capacidade e tara configuradas, data/hora da última leitura, intervalo de envio do ESP32 (padrão 300 s) e atalhos para **Registrar troca** e **Ver histórico**.

## 3. Trocar (Registro de Troca de Botijão)
- Formulário para registrar substituição de botijão (`POST /api/medidores/:id/trocas`), informando o medidor, o peso total do botijão novo (kg), a tara do casco novo (opcional) e data/hora.
- Botão rápido **Botijão cheio** (preenche automaticamente `capacidade + tara`).
- Tabela com o histórico de trocas registradas daquele medidor.

## 4. Histórico
- Seletor de medidor e sub-abas:
  - **Consumo**: gráfico de barras do consumo diário (destacando em amarelo/vermelho dias acima de 1,5× e 2,0× a média) e tabela diária com peso inicial, peso final, consumo em kg e indicador de dia útil (`dia_util`).
  - **Alertas**: histórico completo de alertas do local e status de envio de notificações.
  - **Trocas**: histórico de substituições do botijão.
  - **Por mês** (PWA): relatório consolidado mensal por tipo de local (`GET /api/medidores/relatorios/consumo-mensal`).

## 5. WhatsApp (Canais e Notificações)
- Cadastro, ativação/desativação e disparo de mensagem de teste (`POST /api/canais/:id/teste`) para canais de aviso (`WHATSAPP`, `SMS`, `EMAIL`, `PUSH`).
- Fila de avisos pendentes e botão **Processar agora** (`POST /api/notificacoes/processar`).
- Histórico de avisos enviados com link `wa.me` de verificação.

## 6. Ajustes (PWA)
- Lista de dispositivos ESP32 e botão para gerar/rotacionar o token do dispositivo (`POST /api/dispositivos/:id/token`).
- Painel com as regras de negócio ativas no servidor (`/api/saude`).
- Ferramentas de simulação (disponíveis somente quando `DEMO_MODE=true`).

## Classificação Unificada do Status de Nível

| Status | Limite de Percentual | Cor | Significado |
|---|---|---|---|
| **CHEIO** (Normal) | `> 40%` | Verde (`#2E9E44` / `#2ee6a8`) | Botijão em condições normais de uso |
| **BAIXO** (Atenção) | `20% a 40%` (`> 20%` e `≤ 40%`) | Amarelo (`#F59E0B` / `#f5c451`) | Nível em atenção; planejar próxima compra |
| **CRÍTICO** | `≤ 20%` | Vermelho (`#E5384A` / `#ff6b6b`) | Gás próximo do fim; recomenda-se a troca |
