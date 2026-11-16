-- =====================================================================
-- Gasômetro - Modelo Dimensional OLAP (gas_dw) + ETL a partir do OLTP `gas`
-- Esquema em estrela (Star Schema) com grão no nível da leitura de peso.
--
-- Tabelas dimensionais e fato:
--   dim_data      (PK: data_key INT YYYYMMDD)
--   dim_hora      (PK: hora_key INT HHMM)
--   dim_medidor   (PK: medidor_key INT AUTO_INCREMENT)
--   fato_consumo  (PK: id BIGINT AUTO_INCREMENT)
--
-- Como executar (MySQL 8.0+):
--   mysql -u root -p < db/olap_dw.sql
--   mysql -u root -p gas_dw -e "CALL sp_etl_carregar_dw();"
-- =====================================================================

SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS gas_dw
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_0900_ai_ci;

USE gas_dw;

-- ---------------------------------------------------------------------
-- DIMENSÃO: dim_data
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dim_data (
    data_key       INT          NOT NULL PRIMARY KEY,
    data           DATE         NOT NULL UNIQUE,
    ano            SMALLINT     NOT NULL,
    mes            TINYINT      NOT NULL,
    dia            TINYINT      NOT NULL,
    dia_semana     VARCHAR(20)  NOT NULL,
    fim_de_semana  BOOLEAN      NOT NULL DEFAULT FALSE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- DIMENSÃO: dim_hora
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dim_hora (
    hora_key       INT          NOT NULL PRIMARY KEY,
    hora           TINYINT      NOT NULL,
    minuto         TINYINT      NOT NULL,
    periodo_dia    VARCHAR(20)  NOT NULL,
    CONSTRAINT uq_dim_hora UNIQUE (hora, minuto)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- DIMENSÃO: dim_medidor
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dim_medidor (
    medidor_key           INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
    identificador_esp32   VARCHAR(100)  NOT NULL UNIQUE,
    capacidade_botijao_kg DECIMAL(6,2)  NOT NULL,
    nome_apelido          VARCHAR(100)  NULL,
    residencia            VARCHAR(200)  NOT NULL,
    tipo_local            VARCHAR(20)   NOT NULL DEFAULT 'RESIDENCIAL'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- FATO: fato_consumo (grão: cada leitura de peso enviada pelo ESP32)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fato_consumo (
    id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    medidor_key        INT             NOT NULL,
    data_key           INT             NOT NULL,
    hora_key           INT             NOT NULL,
    leitura_oltp_id    INT             NOT NULL,
    peso_kg            DECIMAL(6,2)    NOT NULL,
    consumo_kg         DECIMAL(6,2)    NOT NULL DEFAULT 0.00,
    flag_troca_botijao BOOLEAN         NOT NULL DEFAULT FALSE,
    UNIQUE KEY uq_fato_leitura_oltp (medidor_key, leitura_oltp_id),
    KEY idx_fato_data (data_key),
    KEY idx_fato_medidor_data (medidor_key, data_key),
    CONSTRAINT fk_fato_medidor FOREIGN KEY (medidor_key) REFERENCES dim_medidor (medidor_key),
    CONSTRAINT fk_fato_data    FOREIGN KEY (data_key)    REFERENCES dim_data (data_key),
    CONSTRAINT fk_fato_hora    FOREIGN KEY (hora_key)    REFERENCES dim_hora (hora_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- PROCEDURE ETL: carrega dim_data, dim_hora, dim_medidor e fato_consumo
-- a partir do banco OLTP `gas` (Mobile/PWA). Idempotente.
-- ---------------------------------------------------------------------
DELIMITER $$

DROP PROCEDURE IF EXISTS sp_etl_carregar_dw$$

CREATE PROCEDURE sp_etl_carregar_dw()
BEGIN
    -- 1. Carrega dim_medidor a partir de gas.tb_medidores + gas.tb_locais
    INSERT INTO gas_dw.dim_medidor
        (identificador_esp32, capacidade_botijao_kg, nome_apelido, residencia, tipo_local)
    SELECT
        m.identificador_esp32,
        m.capacidade_botijao_kg,
        m.nome_apelido,
        loc.nome_local,
        loc.tipo_local
    FROM gas.tb_medidores m
    JOIN gas.tb_locais loc ON loc.id = m.local_id
    ON DUPLICATE KEY UPDATE
        capacidade_botijao_kg = VALUES(capacidade_botijao_kg),
        nome_apelido          = VALUES(nome_apelido),
        residencia            = VALUES(residencia),
        tipo_local            = VALUES(tipo_local);

    -- 2. Carrega dim_data a partir das datas distintas de leituras
    INSERT IGNORE INTO gas_dw.dim_data
        (data_key, data, ano, mes, dia, dia_semana, fim_de_semana)
    SELECT DISTINCT
        CAST(DATE_FORMAT(DATE(l.data_hora), '%Y%m%d') AS UNSIGNED) AS data_key,
        DATE(l.data_hora) AS data,
        YEAR(l.data_hora) AS ano,
        MONTH(l.data_hora) AS mes,
        DAY(l.data_hora) AS dia,
        ELT(DAYOFWEEK(l.data_hora),
            'Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado') AS dia_semana,
        DAYOFWEEK(l.data_hora) IN (1, 7) AS fim_de_semana
    FROM gas.tb_leituras l;

    -- 3. Carrega dim_hora a partir dos horários distintos de leituras
    INSERT IGNORE INTO gas_dw.dim_hora
        (hora_key, hora, minuto, periodo_dia)
    SELECT DISTINCT
        HOUR(l.data_hora) * 100 + MINUTE(l.data_hora) AS hora_key,
        HOUR(l.data_hora) AS hora,
        MINUTE(l.data_hora) AS minuto,
        CASE
            WHEN HOUR(l.data_hora) < 6  THEN 'Madrugada'
            WHEN HOUR(l.data_hora) < 12 THEN 'Manhã'
            WHEN HOUR(l.data_hora) < 18 THEN 'Tarde'
            ELSE 'Noite'
        END AS periodo_dia
    FROM gas.tb_leituras l;

    -- 4. Carrega fato_consumo calculando delta de peso e marcando trocas
    INSERT INTO gas_dw.fato_consumo
        (medidor_key, data_key, hora_key, leitura_oltp_id, peso_kg, consumo_kg, flag_troca_botijao)
    WITH leituras_ordenadas AS (
        SELECT
            l.id AS leitura_id,
            l.medidor_id,
            m.identificador_esp32,
            l.data_hora,
            l.peso_total_kg,
            LAG(l.peso_total_kg) OVER (PARTITION BY l.medidor_id ORDER BY l.data_hora) AS peso_anterior,
            EXISTS (
                SELECT 1 FROM gas.tb_trocas_botijao t
                 WHERE t.medidor_id = l.medidor_id
                   AND t.data_hora = l.data_hora
            ) AS houve_troca
        FROM gas.tb_leituras l
        JOIN gas.tb_medidores m ON m.id = l.medidor_id
    )
    SELECT
        dm.medidor_key,
        CAST(DATE_FORMAT(DATE(lo.data_hora), '%Y%m%d') AS UNSIGNED) AS data_key,
        HOUR(lo.data_hora) * 100 + MINUTE(lo.data_hora) AS hora_key,
        lo.leitura_id,
        lo.peso_total_kg,
        CASE
            WHEN lo.peso_anterior IS NULL OR lo.houve_troca OR (lo.peso_total_kg - lo.peso_anterior) > 2.00 THEN 0.00
            ELSE ROUND(GREATEST(lo.peso_anterior - lo.peso_total_kg, 0.00), 2)
        END AS consumo_kg,
        CASE
            WHEN lo.houve_troca OR (lo.peso_anterior IS NOT NULL AND (lo.peso_total_kg - lo.peso_anterior) > 2.00) THEN TRUE
            ELSE FALSE
        END AS flag_troca_botijao
    FROM leituras_ordenadas lo
    JOIN gas_dw.dim_medidor dm ON dm.identificador_esp32 = lo.identificador_esp32
    ON DUPLICATE KEY UPDATE
        peso_kg            = VALUES(peso_kg),
        consumo_kg         = VALUES(consumo_kg),
        flag_troca_botijao = VALUES(flag_troca_botijao);
END$$

-- Evento diário de carga do Data Warehouse (00:20 BRT, logo após ev_processar_consumo_diario às 00:10)
SET time_zone = '-03:00'$$

DROP EVENT IF EXISTS ev_etl_carregar_dw$$
CREATE EVENT ev_etl_carregar_dw
    ON SCHEDULE EVERY 1 DAY
    STARTS TIMESTAMP(CURDATE() + INTERVAL 1 DAY, '00:20:00')
DO
BEGIN
    CALL gas_dw.sp_etl_carregar_dw();
END$$

DELIMITER ;
