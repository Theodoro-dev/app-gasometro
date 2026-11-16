# Design System (PWA e App Mobile React Native)

## Paleta de Cores

### 1. App Mobile Nativo (`mobile/App.tsx` — Tema Claro com Card Principal Escuro)
| Uso | Cor |
|---|---|
| Fundo da tela (`bg`) | `#E8ECEE` |
| Superfície dos cartões (`card`) | `#FFFFFF` (borda `#DDE2E6`) |
| Cartão principal do medidor / botões primários (`dark`) | `#1B1F27` |
| Destaque / marca (`accent` / `blue`) | `#29A8F0` (fundo suave `#E0F2FE`) |
| Status CHEIO (`> 40%`) | `#2E9E44` (verde) |
| Status BAIXO / Alerta Amarelo (`20%–40%` / `> 1,5×`) | `#F59E0B` (amarelo/âmbar) |
| Status CRÍTICO / Alerta Vermelho (`≤ 20%` / `> 2,0×`) | `#E5384A` (vermelho) |
| Canal WhatsApp | `#25D366` |
| Texto principal / secundário | `#1B1F27` / `#6B7280` |

### 2. Aplicação Web Progressiva (`public/styles.css` — Tema Escuro)
| Uso | Cor |
|---|---|
| Fundo principal | `#0b1220` |
| Superfície de blocos e cartões | `#111a2e` / `#162238` |
| Status CHEIO (`> 40%`) | `#2ee6a8` |
| Status BAIXO / Alerta Amarelo (`20%–40%` / `> 1,5×`) | `#f5c451` |
| Status CRÍTICO / Alerta Vermelho (`≤ 20%` / `> 2,0×`) | `#ff6b6b` |

## Tipografia
- Interface geral: fonte do sistema (`system-ui`, `-apple-system`, `Inter`, `Roboto`).
- Valores numéricos, códigos de medidores (`ESP32-01`), percentuais e pesos: fonte monoespaçada (`Menlo` no iOS, `monospace` no Android e Web).

## Componentes Principais
- **Medidor Semicircular / Anel SVG**: exibe visualmente o percentual de gás restante (`0%` a `100%`) colorido conforme a faixa (`CHEIO`, `BAIXO`, `CRÍTICO`).
- **Pills / Etiquetas de Status**: selos arredondados indicando o status do nível (`CHEIO`, `BAIXO`, `CRÍTICO`), estado do dispositivo (`ATIVO`, `OFFLINE`, `INATIVO`) e severidade de alertas (`AMARELO`, `VERMELHO`, `NIVEL_BAIXO`, `NIVEL_CRITICO`).
- **Gráfico de Barras de Consumo**: barras proporcionais ao consumo diário (kg), destacando anomalias acima de 1,5× e 2,0× a média histórica.
