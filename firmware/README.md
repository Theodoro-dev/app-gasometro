# Firmware do ESP32 — Gasômetro

Firmware embarcado em C/C++ (Arduino/ESP32) que lê o peso do botijão na célula de carga (via conversor ADC de 24 bits HX711) e envia **pelo Wi-Fi** para a API (compatível tanto com o backend Desktop em Flask quanto com o backend Mobile/PWA em Express), que calcula o percentual de GLP restante, autonomia/previsão de troca e alertas.

```
 Botijão ─► célula de carga ─► HX711 ─► ESP32 ──Wi-Fi──► POST /api/leituras ─► MySQL
                                           │                     │
                                           │                     └─► app (Desktop Qt / PWA / Android & iOS):
                                           │                         nível %, previsão, alertas e WhatsApp
                                           └─► GET http://<ip-do-esp32>/status  (consulta direta na rede local)
```

## Material

| Item | Observação |
|---|---|
| ESP32 DevKit (30 ou 38 pinos) | Placa "ESP32 Dev Module" na Arduino IDE (Wi-Fi 2,4 GHz integrado) |
| Módulo HX711 | Amplificador e conversor A/D de 24 bits para célula de carga |
| Célula de carga | 1 célula de 50 kg (barra) **ou** 4 células de 50 kg em ponte de Wheatstone |
| Plataforma rígida | Suporte para botijão P13 (cheio pesa ~26 kg: 13 kg de tara + 13 kg de GLP) |
| Fonte de alimentação ou bateria | Fonte 5V USB (mín. 500 mA) na porta micro-USB/USB-C ou bateria Li-Ion 18650 / powerbank para operação contínua |

## Ligações

| HX711 | ESP32 |
|---|---|
| VCC | 3V3 |
| GND | GND |
| DT (DOUT) | GPIO 16 |
| SCK | GPIO 4 |

Célula → HX711: **E+** vermelho, **E−** preto, **A−** branco, **A+** verde
(as cores mudam de fabricante para fabricante; se o peso sair negativo, inverta A+ e A−
ou use um fator de calibração negativo, que o comando `c` já resolve sozinho).

Os pinos ficam em `config.h`, caso precise trocar.

## Instalação

1. Arduino IDE → **Gerenciador de Placas**: instale `esp32` (Espressif).
2. **Gerenciador de Bibliotecas**: instale `HX711` (Bogdan Necula) e `ArduinoJson` (Benoit Blanchon, v7).
3. Abra `firmware/esp32_gasometro/esp32_gasometro.ino`.
4. Edite `config.h`:
   - `WIFI_SSID` / `WIFI_SENHA`;
   - `API_URL` → IP do servidor na rede local (ex.: `http://192.168.0.10:3000`) — **não use `localhost`**, para o ESP32 isso é ele mesmo;
   - `ID_MEDIDOR` → o `identificador_esp32` cadastrado (ex.: `ESP32-01`);
   - `TOKEN_DISPOSITIVO` → gerado no app (**Configurações › Integração com o firmware › Gerar token** no Desktop, ou **Ajustes › Dispositivos** no Mobile/PWA). No banco de dados fica armazenado exclusivamente o hash SHA-256 do token.
5. Grave na placa e abra o **Monitor Serial a 115200 baud**.

## Calibração (uma vez só, fica salva na memória NVS do ESP32)

No Monitor Serial:

| Comando | O que faz |
|---|---|
| `t` | zera a balança — **plataforma vazia** |
| `c 13.0` | calibra — coloque um peso conhecido (ex.: 5 kg, 8 kg, 10 kg ou botijão vazio de 13 kg) e informe o valor em kg |
| `p` | mostra o peso atual |
| `e` | mede e envia agora, sem esperar o intervalo |
| `i` | mostra configuração, IP e fila |

Depois, opcionalmente, registre a calibração na API (`POST /api/calibracoes` com cabeçalho `X-Device-Token` e JSON `{"identificador_esp32":"ESP32-01","fator_calibracao":-21500.5,"offset_zero":84000,"peso_referencia_kg":13.0}`, aceito tanto pela API Desktop quanto pela API Mobile).

## O que acontece a cada ciclo (padrão: 300 s)

1. Faz 15 leituras do HX711 e usa a **mediana** (ignora picos transitórios, como alguém encostando no botijão).
2. Conecta/reconecta no Wi-Fi.
3. Envia para a API:
   ```http
   POST /api/leituras
   Content-Type: application/json
   X-Device-Token: <token>

   {"identificador_esp32":"ESP32-01","peso_total_kg":24.50,"data_hora":"2026-11-12 18:30:00"}
   ```
4. A API responde `201` com o nível calculado (`percentual_restante`, `gas_restante_kg`,
   `status_nivel`: `CHEIO` > 40%, `BAIXO` 20%–40%, `CRITICO` ≤ 20%), que aparece no Monitor Serial e em `/status`.
5. Se o Wi-Fi ou a API estiverem fora do ar, a leitura vai para uma **fila circular de 24 posições**
   (~2 h) com a hora do NTP e é enviada assim que a conexão volta. Erros de cadastro
   (`401` token errado, `404` medidor não cadastrado, `422` peso acima do teto) não são repetidos.

## Respostas da API

| Código | Significado | O que fazer |
|---|---|---|
| 201 | leitura gravada | — |
| 401 | token inválido ou ausente | confira `TOKEN_DISPOSITIVO` |
| 404 | medidor não cadastrado | confira `ID_MEDIDOR` |
| 409 | medidor INATIVO | ative no app |
| 422 | peso acima de capacidade + tara + margem | recalibre (`t` e `c`) |

## Consulta direta na rede local

Qualquer celular ou PC na mesma rede pode abrir `http://<ip-do-esp32>/status`:

```json
{"identificador_esp32":"ESP32-01","peso_total_kg":21.4,"percentual_estimado_local":65,
 "percentual_restante_api":65,"status_nivel":"CHEIO","ultimo_http":201,"leituras_na_fila":0,"wifi_rssi_dbm":-58}
```

`percentual_estimado_local` usa a capacidade e a tara do `config.h` (só para diagnóstico);
o valor **oficial** é o da API, que considera a tara registrada na última troca de botijão.
