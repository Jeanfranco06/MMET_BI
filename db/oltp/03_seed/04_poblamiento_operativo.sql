-- ============================================================================
-- ARCHIVO: 04_poblamiento_operativo.sql
-- PROPÓSITO: Poblamiento multisesmestre realista para mmet_bi_oltp con >= 11,000
--            estudiantes participantes por cada semestre (2025-II, 2026-I, 2026-II):
--            - 14,000 estudiantes totales (11,200 en 2025-II; 11,400 en 2026-I
--              con 1,400 nuevos + 10,000 continuadores; 11,500 en 2026-II con
--              1,400 nuevos + 10,100 continuadores).
--            - 24 programas (8 por semestre: P-01..P-04 y MIXTO) y 240 sesiones.
--            - 34,100 asignaciones, asistencias, eventos índice, oportunidades,
--              resultados versionados, respuestas por ítem y mediciones.
-- REQUISITO: Ejecutar después de 01_schema/* y 03_seed/01_catalogos_y_formularios.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_pss_ver BIGINT;
  v_pcl_ver BIGINT;

  v_nombres_f TEXT[] := ARRAY[
    'Mariana Isabel','Sofía Rosa','Valeria Lucía','Camila Andrea','Luciana Beatriz',
    'Daniela Paola','Alejandra Sofía','Paula Fernanda','Ximena Patricia','Gabriela Elena',
    'Natalia Carolina','Andrea Victoria','Claudia Milagros','Fiorella Jazmín','Karina Lorena'
  ];
  v_nombres_m TEXT[] := ARRAY[
    'Renato David','Diego Jesús','Fernando Jesús','Mateo Sebastián','Sebastián Alejandro',
    'Rodrigo Alonso','Carlos Eduardo','Luis Enrique','José Antonio','Miguel Ángel',
    'Andrés Felipe','Bruno Martín','Jorge Luis','Álvaro Gabriel','Hugo Daniel'
  ];
  v_apellidos TEXT[] := ARRAY[
    'Torres Lozano','Gutiérrez Espinoza','García Ramos','Morales Alvarado','Sánchez Aguilar',
    'Gonzales Esquivel','Vargas Mendoza','Rojas Paredes','Castillo Chávez','Flores Quispe',
    'Díaz Herrera','Cruz Salazar','Pérez Valderrama','Mendoza Cabrera','Romero Palacios',
    'Vásquez León','Huamán Reyes','Zavaleta Ortiz','Luján Rodríguez','Carranza Silva'
  ];
  v_facultades TEXT[] := ARRAY[
    'Ingeniería',
    'Derecho y Ciencias Políticas',
    'Ciencias Económicas',
    'Farmacia y Bioquímica',
    'Educación y Ciencias de la Comunicación',
    'Ciencias Biológicas',
    'Enfermería',
    'Ciencias Sociales'
  ];
  v_carreras TEXT[] := ARRAY[
    'Ingeniería de Sistemas',
    'Derecho',
    'Administración',
    'Farmacia y Bioquímica',
    'Educación Secundaria',
    'Biología',
    'Enfermería',
    'Trabajo Social',
    'Ingeniería Industrial',
    'Economía',
    'Contabilidad y Finanzas',
    'Psicología'
  ];

  v_prog_id BIGINT;
  v_prac_id SMALLINT;
  v_periodo VARCHAR(20);
  v_fecha_ini DATE;
  v_fecha_cie DATE;
  v_estado_prog VARCHAR(20);
  v_ses_fecha DATE;
  v_ses_estado VARCHAR(20);
  v_modalidad VARCHAR(15);
  v_coh INT;
BEGIN
  IF EXISTS (SELECT 1 FROM dbo.estudiantes LIMIT 1) THEN
    RAISE NOTICE 'dbo.estudiantes ya contiene datos; 04_poblamiento_operativo.sql no realiza cambios.';
    RETURN;
  END IF;

  SELECT id_version_instrumento INTO v_pss_ver
  FROM dbo.instrumento_versiones
  WHERE id_instrumento = (SELECT id_instrumento FROM dbo.cat_instrumentos WHERE codigo_instrumento = 'PSS-10')
    AND estado_contenido = 'PUBLICADO'
  ORDER BY id_version_instrumento DESC
  LIMIT 1;

  SELECT id_version_instrumento INTO v_pcl_ver
  FROM dbo.instrumento_versiones
  WHERE id_instrumento = (SELECT id_instrumento FROM dbo.cat_instrumentos WHERE codigo_instrumento = 'PCL-5')
    AND estado_contenido = 'PUBLICADO'
  ORDER BY id_version_instrumento DESC
  LIMIT 1;

  IF v_pss_ver IS NULL OR v_pcl_ver IS NULL THEN
    RAISE EXCEPTION 'Ejecute primero 03_seed/01_catalogos_y_formularios.sql para publicar PSS-10 y PCL-5.';
  END IF;

  -- ==========================================================================
  -- 1. PROGRAMAS (24 cohortes en 3 semestres: 2025-II, 2026-I, 2026-II)
  -- ==========================================================================
  FOR i IN 1..24 LOOP
    IF i <= 8 THEN
      v_periodo := '2025-II';
      v_coh := i;
      v_fecha_ini := DATE '2025-08-11' + ((v_coh - 1) * 5);
    ELSIF i <= 16 THEN
      v_periodo := '2026-I';
      v_coh := i - 8;
      v_fecha_ini := DATE '2026-03-09' + ((v_coh - 1) * 5);
    ELSE
      v_periodo := '2026-II';
      v_coh := i - 16;
      v_fecha_ini := DATE '2026-08-10' + ((v_coh - 1) * 8);
    END IF;

    v_fecha_cie := v_fecha_ini + 63;
    v_estado_prog := CASE WHEN v_fecha_cie <= DATE '2026-12-01' THEN 'FINALIZADO' ELSE 'ACTIVO' END;

    INSERT INTO dbo.programas (
      codigo_programa, nombre_programa, periodo_academico,
      fecha_inicio, fecha_cierre,
      ventana_inicial_inicio, ventana_inicial_fin,
      ventana_final_inicio, ventana_final_fin,
      estado_programa
    ) VALUES (
      CASE
        WHEN i % 4 = 0 THEN format('UNT-%s-MIXTO-C%s', v_periodo, lpad(i::text, 2, '0'))
        ELSE format('UNT-%s-P-%s-C%s', v_periodo, lpad((((i - 1) % 4) + 1)::text, 2, '0'), lpad(i::text, 2, '0'))
      END,
      CASE
        WHEN i % 4 = 0 THEN format('Programa Mixto %s (Cohorte %s)', v_periodo, lpad(i::text, 2, '0'))
        WHEN ((i - 1) % 4) + 1 = 1 THEN format('Programa Atención plena a la respiración %s (Cohorte %s)', v_periodo, lpad(i::text, 2, '0'))
        WHEN ((i - 1) % 4) + 1 = 2 THEN format('Programa Escaneo corporal %s (Cohorte %s)', v_periodo, lpad(i::text, 2, '0'))
        ELSE format('Programa Meditación caminando %s (Cohorte %s)', v_periodo, lpad(i::text, 2, '0'))
      END,
      v_periodo,
      v_fecha_ini, v_fecha_cie,
      v_fecha_ini - 14, v_fecha_ini,
      v_fecha_cie, v_fecha_cie + 14,
      'PLANIFICADO'
    ) RETURNING id_programa INTO v_prog_id;

    IF i % 4 = 0 THEN
      INSERT INTO dbo.programa_practicas (id_programa, id_practica)
      SELECT v_prog_id, id_practica FROM dbo.cat_practicas WHERE activo = 1;
    ELSE
      v_prac_id := (((i - 1) % 4) + 1)::smallint;
      INSERT INTO dbo.programa_practicas (id_programa, id_practica) VALUES (v_prog_id, v_prac_id);
    END IF;

    UPDATE dbo.programas SET estado_programa = 'ACTIVO' WHERE id_programa = v_prog_id;

    FOR s IN 1..10 LOOP
      v_ses_fecha := v_fecha_ini + ((s - 1) * 7);
      v_ses_estado := CASE
        WHEN v_estado_prog = 'FINALIZADO' AND s = 6 AND i IN (3, 11, 19) THEN 'CANCELADA'
        WHEN v_ses_fecha < (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date THEN 'REALIZADA'
        ELSE 'PROGRAMADA'
      END;
      v_modalidad := CASE
        WHEN s % 3 = 1 THEN 'PRESENCIAL'
        WHEN s % 3 = 2 THEN 'VIRTUAL'
        ELSE 'HIBRIDA'
      END;
      v_prac_id := CASE
        WHEN i % 4 = 0 THEN (((s - 1) % 4) + 1)::smallint
        ELSE (((i - 1) % 4) + 1)::smallint
      END;

      INSERT INTO dbo.sesiones (
        id_programa, numero_sesion, id_practica_tecnica, modalidad,
        duracion_programada_min, fecha_sesion, fecha_hora_inicio, estado_sesion,
        motivo_estado_codigo
      ) VALUES (
        v_prog_id, s, v_prac_id, v_modalidad,
        CASE WHEN v_prac_id IN (2, 4) THEN 50 ELSE 45 END,
        v_ses_fecha,
        (v_ses_fecha::text || ' 16:00:00-05')::timestamptz,
        v_ses_estado,
        CASE WHEN v_ses_estado = 'CANCELADA' THEN 'FERIADO_INSTITUCIONAL' ELSE NULL END
      );
    END LOOP;
  END LOOP;

  -- ==========================================================================
  -- 2. ESTUDIANTES (14,000 universitarios UNT con ingreso progresivo)
  -- ==========================================================================
  INSERT INTO dbo.estudiantes (
    codigo_estudiante, nombres, apellidos, correo_institucional, edad_anios, sexo_codificado,
    facultad, carrera, ciclo_academico
  )
  SELECT
    format('UNT-%s-EST-%s',
      CASE WHEN e <= 11200 THEN '252' WHEN e <= 12600 THEN '261' ELSE '262' END,
      lpad(e::text, 5, '0')),
    CASE WHEN e % 2 = 1 THEN v_nombres_f[((e - 1) % 15) + 1] ELSE v_nombres_m[((e - 1) % 15) + 1] END,
    v_apellidos[((e * 7) % 20) + 1],
    format('est%s@unitru.edu.pe', lpad(e::text, 5, '0')),
    (18 + ((e * 3) % 10))::smallint,
    CASE WHEN e % 2 = 1 THEN 'F' ELSE 'M' END,
    v_facultades[((e - 1) % 8) + 1],
    v_carreras[((e - 1) % 12) + 1],
    (1 + ((e * 5) % 10))::smallint
  FROM generate_series(1, 14000) AS g(e);

  -- ==========================================================================
  -- 3. EVENTOS ÍNDICE (~4,666 estudiantes con antecedente para PCL-5)
  -- ==========================================================================
  INSERT INTO dbo.eventos_indice (
    id_estudiante, id_categoria_evento, codigo_evento_local,
    anio_ocurrencia_aprox, descripcion_evento,
    antecedente_clinico_externo, requiere_derivacion, vigente
  )
  SELECT
    e,
    (((e - 1) % 6) + 1)::smallint,
    'EVT-01',
    (2019 + (e % 7))::smallint,
    CASE (((e - 1) % 6) + 1)
      WHEN 1 THEN 'Incidente vehicular con lesiones leves/moderadas en entorno urbano.'
      WHEN 2 THEN 'Afectación por lluvias intensas e inundación en vivienda familiar.'
      WHEN 3 THEN 'Situación de violencia interpersonal reportada en etapa previa.'
      WHEN 4 THEN 'Fallecimiento repentino de familiar cercano.'
      WHEN 5 THEN 'Hospitalización de urgencia de familiar directo.'
      ELSE 'Evento estresante significativo codificado en entrevista inicial.'
    END,
    CASE WHEN e % 5 = 0 THEN 1 ELSE 0 END,
    CASE WHEN (((e - 1) % 6) + 1) IN (3, 4) AND e % 3 = 0 THEN 1 ELSE 0 END,
    1
  FROM dbo.estudiantes
  JOIN LATERAL (SELECT id_estudiante AS e) x ON true
  WHERE id_estudiante % 3 = 0;

  -- ==========================================================================
  -- 4. ASIGNACIONES MULTISEMESTRE (>= 11,000 estudiantes en cada semestre)
  --    2025-II: 11,200 (1..11,200)
  --    2026-I:  11,400 (1,201..12,600 -> 10,000 continuadores + 1,400 nuevos)
  --    2026-II: 11,500 (2,501..14,000 -> 10,100 continuadores + 1,400 nuevos)
  -- ==========================================================================
  INSERT INTO dbo.asignaciones (
    id_estudiante, id_programa, fecha_inscripcion,
    estado_asignacion, fecha_retiro, motivo_retiro_codigo
  )
  SELECT
    m.id_estudiante,
    p.id_programa,
    p.fecha_inicio - 3,
    CASE WHEN (m.id_estudiante + p.id_programa) % 17 = 0 THEN 'RETIRADO' ELSE 'INSCRITO' END,
    CASE WHEN (m.id_estudiante + p.id_programa) % 17 = 0 THEN p.fecha_inicio + 14 ELSE NULL END,
    CASE WHEN (m.id_estudiante + p.id_programa) % 17 = 0 THEN 'CRUCE_HORARIO' ELSE NULL END
  FROM (
    SELECT e AS id_estudiante, ((e - 1) % 8) + 1 AS prog_id FROM generate_series(1, 11200) AS g(e)
    UNION ALL
    SELECT e AS id_estudiante, 8 + ((e - 1) % 8) + 1 AS prog_id FROM generate_series(1201, 12600) AS g(e)
    UNION ALL
    SELECT e AS id_estudiante, 16 + ((e - 1) % 8) + 1 AS prog_id FROM generate_series(2501, 14000) AS g(e)
  ) m
  JOIN dbo.programas p ON p.id_programa = m.prog_id;

  -- Historial coherente para retiros
  INSERT INTO dbo.historial_estados_asignacion (
    id_asignacion, estado_anterior, estado_nuevo, fecha_efectiva, motivo_codigo
  )
  SELECT a.id_asignacion, v.est_ant, v.est_nue, v.fec, v.mot
  FROM dbo.asignaciones a
  CROSS JOIN LATERAL (VALUES
    (NULL::varchar, 'INSCRITO'::varchar, a.fecha_inscripcion, 'INSCRIPCION_INICIAL'::varchar),
    ('INSCRITO'::varchar, 'RETIRADO'::varchar, a.fecha_retiro, a.motivo_retiro_codigo)
  ) AS v(est_ant, est_nue, fec, mot)
  WHERE a.estado_asignacion = 'RETIRADO';

  -- ==========================================================================
  -- 5. ASISTENCIAS (en sesiones REALIZADA, coherente con inscripción y retiro)
  -- ==========================================================================
  INSERT INTO dbo.asistencias (
    id_programa, id_asignacion, id_sesion, estado_asistencia, minutos_asistidos
  )
  SELECT
    a.id_programa,
    a.id_asignacion,
    s.id_sesion,
    CASE
      WHEN ((a.id_asignacion + s.numero_sesion) % 6) = 0 THEN 'INASISTENCIA'
      ELSE 'ASISTIO'
    END,
    CASE
      WHEN ((a.id_asignacion + s.numero_sesion) % 6) = 0 THEN 0
      ELSE (s.duracion_programada_min - ((a.id_asignacion + s.numero_sesion) % 6))::smallint
    END
  FROM dbo.asignaciones a
  JOIN dbo.sesiones s ON s.id_programa = a.id_programa
  WHERE s.estado_sesion = 'REALIZADA'
    AND s.fecha_sesion >= a.fecha_inscripcion
    AND (a.estado_asignacion <> 'RETIRADO' OR s.fecha_sesion < a.fecha_retiro);

  -- ==========================================================================
  -- 6. OPORTUNIDADES DE EVALUACIÓN (PSS-10 para todos + PCL-5 con evento índice)
  -- ==========================================================================
  INSERT INTO dbo.oportunidades_evaluacion (
    id_asignacion, id_estudiante, id_programa, id_instrumento, codigo_instrumento,
    id_evento_indice, momento, fecha_ventana_inicio, fecha_ventana_fin, fecha_prevista,
    aplicable, id_version_instrumento
  )
  SELECT
    a.id_asignacion, a.id_estudiante, a.id_programa,
    1, 'PSS-10', NULL, m.momento,
    CASE WHEN m.momento = 'INICIAL' THEN p.ventana_inicial_inicio ELSE p.ventana_final_inicio END,
    CASE WHEN m.momento = 'INICIAL' THEN p.ventana_inicial_fin ELSE p.ventana_final_fin END,
    CASE WHEN m.momento = 'INICIAL' THEN p.ventana_inicial_fin ELSE p.ventana_final_inicio END,
    1, v_pss_ver
  FROM dbo.asignaciones a
  JOIN dbo.programas p ON p.id_programa = a.id_programa
  CROSS JOIN (VALUES ('INICIAL'), ('FINAL')) AS m(momento);

  INSERT INTO dbo.oportunidades_evaluacion (
    id_asignacion, id_estudiante, id_programa, id_instrumento, codigo_instrumento,
    id_evento_indice, momento, fecha_ventana_inicio, fecha_ventana_fin, fecha_prevista,
    aplicable, id_version_instrumento
  )
  SELECT
    a.id_asignacion, a.id_estudiante, a.id_programa,
    2, 'PCL-5', ev.id_evento_indice, m.momento,
    CASE WHEN m.momento = 'INICIAL' THEN p.ventana_inicial_inicio ELSE p.ventana_final_inicio END,
    CASE WHEN m.momento = 'INICIAL' THEN p.ventana_inicial_fin ELSE p.ventana_final_fin END,
    CASE WHEN m.momento = 'INICIAL' THEN p.ventana_inicial_fin ELSE p.ventana_final_inicio END,
    1, v_pcl_ver
  FROM dbo.asignaciones a
  JOIN dbo.programas p ON p.id_programa = a.id_programa
  JOIN dbo.eventos_indice ev ON ev.id_estudiante = a.id_estudiante AND ev.vigente = 1
  CROSS JOIN (VALUES ('INICIAL'), ('FINAL')) AS m(momento);

  -- ==========================================================================
  -- 7. RESULTADOS Y RESPUESTAS ÍTEM POR ÍTEM (inserción masiva set-based)
  -- ==========================================================================
  INSERT INTO dbo.resultados_evaluacion (
    id_oportunidad, codigo_instrumento, numero_version, puntaje_total,
    fecha_realizacion, en_ventana, estado_validez, es_vigente
  )
  SELECT
    o.id_oportunidad,
    o.codigo_instrumento,
    1,
    0,
    CASE
      WHEN o.id_oportunidad % 19 = 0 THEN o.fecha_ventana_fin + 3
      ELSE o.fecha_ventana_inicio + ((o.id_oportunidad % GREATEST(1, (o.fecha_ventana_fin - o.fecha_ventana_inicio))))::int
    END,
    CASE WHEN o.id_oportunidad % 19 = 0 THEN 0 ELSE 1 END,
    'VALIDO',
    1
  FROM dbo.oportunidades_evaluacion o
  JOIN dbo.programas p ON p.id_programa = o.id_programa
  JOIN dbo.asignaciones a ON a.id_asignacion = o.id_asignacion
  WHERE a.estado_asignacion <> 'RETIRADO'
    AND (o.momento = 'INICIAL' OR p.fecha_cierre <= DATE '2026-12-01')
    AND o.id_oportunidad % 17 <> 0;

  -- Tasa de asistencia precalculada por asignación para acelerar el cruce masivo
  CREATE TEMP TABLE tmp_tasa_asig ON COMMIT DROP AS
  SELECT id_asignacion, AVG(CASE WHEN estado_asistencia = 'ASISTIO' THEN 1.0 ELSE 0.0 END) AS tasa
  FROM dbo.asistencias
  GROUP BY id_asignacion;
  CREATE INDEX ix_tmp_tasa_asig ON tmp_tasa_asig (id_asignacion);

  INSERT INTO dbo.respuestas_evaluacion (
    id_resultado, id_version_instrumento, id_item, valor_respuesta, valor_puntuado
  )
  SELECT
    r.id_resultado,
    o.id_version_instrumento,
    it.id_item,
    CASE
      WHEN it.puntuacion_inversa = 1 THEN (4 - v.punt)::smallint
      ELSE v.punt
    END AS valor_respuesta,
    v.punt AS valor_puntuado
  FROM dbo.resultados_evaluacion r
  JOIN dbo.oportunidades_evaluacion o ON o.id_oportunidad = r.id_oportunidad
  JOIN dbo.instrumento_items it ON it.id_version_instrumento = o.id_version_instrumento
  LEFT JOIN tmp_tasa_asig t ON t.id_asignacion = o.id_asignacion
  CROSS JOIN LATERAL (
    SELECT LEAST(4, GREATEST(0,
      (CASE
        WHEN o.momento = 'INICIAL' THEN 2 + (o.id_estudiante % 2)
        WHEN COALESCE(t.tasa, 0.75) >= 0.75 THEN 1
        ELSE 2
      END) + (((o.id_oportunidad + it.numero_item) % 3) - 1)
    ))::smallint AS punt
  ) v;

  UPDATE dbo.resultados_evaluacion r
  SET puntaje_total = s.total
  FROM (
    SELECT id_resultado, SUM(valor_puntuado)::smallint AS total
    FROM dbo.respuestas_evaluacion
    GROUP BY id_resultado
  ) s
  WHERE s.id_resultado = r.id_resultado;

  -- Correcciones versionadas (v1 REEMPLAZADO -> v2 VALIDO con sus respuestas completas)
  WITH a_corregir AS (
    SELECT id_resultado, id_oportunidad, codigo_instrumento, puntaje_total, fecha_realizacion, en_ventana
    FROM dbo.resultados_evaluacion
    WHERE id_oportunidad % 97 = 0 AND numero_version = 1
  ),
  marcados AS (
    UPDATE dbo.resultados_evaluacion r
    SET estado_validez = 'REEMPLAZADO',
        es_vigente = 0,
        vigente_hasta = CURRENT_TIMESTAMP
    FROM a_corregir c
    WHERE r.id_resultado = c.id_resultado
    RETURNING c.*
  ),
  insertados_v2 AS (
    INSERT INTO dbo.resultados_evaluacion (
      id_oportunidad, codigo_instrumento, numero_version, puntaje_total,
      fecha_realizacion, en_ventana, estado_validez, es_vigente,
      id_resultado_reemplazado, motivo_correccion
    )
    SELECT
      id_oportunidad, codigo_instrumento, 2, puntaje_total,
      fecha_realizacion, en_ventana, 'VALIDO', 1,
      id_resultado, 'Corrección verificada por equipo de evaluación'
    FROM marcados
    RETURNING id_resultado, id_resultado_reemplazado
  )
  INSERT INTO dbo.respuestas_evaluacion (
    id_resultado, id_version_instrumento, id_item, valor_respuesta, valor_puntuado
  )
  SELECT
    v2.id_resultado,
    re.id_version_instrumento,
    re.id_item,
    re.valor_respuesta,
    re.valor_puntuado
  FROM insertados_v2 v2
  JOIN dbo.respuestas_evaluacion re ON re.id_resultado = v2.id_resultado_reemplazado;

  -- ==========================================================================
  -- 8. MEDICIONES COMPLEMENTARIAS (muestra representativa por semestre)
  -- ==========================================================================
  INSERT INTO dbo.mediciones_complementarias (
    id_estudiante, id_asignacion, id_variable, valor_numerico,
    unidad_medida, metodo_medicion, fecha_hora_medicion
  )
  SELECT
    a.id_estudiante,
    a.id_asignacion,
    v.id_variable,
    CASE v.id_variable
      WHEN 1 THEN CASE WHEN m.momento = 'INICIAL' THEN 38.5 + (a.id_estudiante % 18) ELSE 48.0 + (a.id_estudiante % 20) END
      WHEN 2 THEN CASE WHEN m.momento = 'INICIAL' THEN 5.8 + ((a.id_estudiante % 15) * 0.1) ELSE 6.9 + ((a.id_estudiante % 12) * 0.1) END
      ELSE CASE WHEN m.momento = 'INICIAL' THEN 24.0 + (a.id_estudiante % 10) ELSE 33.0 + (a.id_estudiante % 11) END
    END,
    cv.unidad_medida,
    cv.metodo_medicion,
    ((CASE WHEN m.momento = 'INICIAL' THEN p.fecha_inicio ELSE p.fecha_cierre END)::text || ' 09:00:00-05')::timestamptz
  FROM dbo.asignaciones a
  JOIN dbo.programas p ON p.id_programa = a.id_programa
  CROSS JOIN (VALUES (1), (2), (3)) AS v(id_variable)
  JOIN dbo.cat_variables_complementarias cv ON cv.id_variable = v.id_variable
  CROSS JOIN (VALUES ('INICIAL'), ('FINAL')) AS m(momento)
  WHERE a.id_asignacion % 20 = 0
    AND (m.momento = 'INICIAL' OR p.fecha_cierre <= DATE '2026-12-01');

  -- ==========================================================================
  -- 9. CIERRE DE COHORTES FINALIZADAS (2025-II, 2026-I y C17-C20 de 2026-II)
  -- ==========================================================================
  UPDATE dbo.programas
  SET estado_programa = 'FINALIZADO'
  WHERE fecha_cierre <= DATE '2026-12-01';

  UPDATE dbo.asignaciones a
  SET estado_asignacion = 'COMPLETADO'
  FROM dbo.programas p
  WHERE p.id_programa = a.id_programa
    AND p.estado_programa = 'FINALIZADO'
    AND a.estado_asignacion = 'INSCRITO';

END $$;

-- ============================================================================
-- 10. USUARIOS DE PRUEBA DEL SISTEMA (hashes scrypt compatibles con AuthService)
-- ============================================================================
INSERT INTO dbo.usuarios_sistema (id_estudiante, nombre_usuario, hash_credencial, sal_credencial, rol, activo)
VALUES
  (NULL, 'admin-local',       decode('77d97ca5b8b83cae70fc60e8738243ed71b5eb4d397d2271f212f7c7c47728fe575548bf9889490939a8024a5151a414e8d8338241957cc37c84aebfe529bf9e', 'hex'), decode('e276be83f4036f58ef3983d158d66eff90aeabe19069e1005c3af326c7277012', 'hex'), 'ADMIN', 1),
  (NULL, 'coordinacion-test', decode('33840ae1f5aef5f8af257699b4ff64cd13fbafef308114742a111c46aebc90e93bda973e5b312db2b4d50fdd30d7e5fc2acb7c25016c14e1e1a66e4fe1a167e2', 'hex'), decode('9c94b6d2648a2c7e2f1de6b475ac7db090af701ce94dcd8ce206c37a1e6a8e65', 'hex'), 'COORDINACION', 1),
  (NULL, 'evaluacion-test',   decode('888f432836956ba1569fbf8d1db365179d66cb94e49f577379053ea2511088e507c72e6291ad30b3c35f859de4919022fd515b17beb9c033ae0a3689c20e5708', 'hex'), decode('33097e0ad1ae36728698267567e669337d7ab5bb159d25964fb0c4c82a57ee94', 'hex'), 'EVALUACION', 1),
  (NULL, 'direccion-test',    decode('08aaad41b364bce77905c9fdb9c8cf92dd62d0ea2ef7b9d92d06380b884f54daa5a4775e565b5db6e28547695415d5faeeb79b90b7e257fa1980f03e3d7ed344', 'hex'), decode('4c93bc429aacc94cac555daa6520cfc4c5a66070ac3a422bab05fdc4df0aa39e', 'hex'), 'DIRECCION', 1),
  (1,    'estudiante-test',   decode('246f0458ed62ba9d6ce73eb08a3262bfcb71ffa55a3b03d195594a672d05df8f391b6426920268d32e2215e2961221ec60c3e27939920b9d0b8fb2d97bdb675f', 'hex'), decode('5b7c82b7b3b816e89f73d10befb9ff8b3e3e95c4d9e697b27fbb11d16af3dc03', 'hex'), 'ESTUDIANTE', 1)
ON CONFLICT (nombre_usuario) DO NOTHING;

-- Sincronizar secuencias tras poblamiento
SELECT setval(pg_get_serial_sequence('dbo.programas', 'id_programa'), COALESCE((SELECT MAX(id_programa) FROM dbo.programas), 1));
SELECT setval(pg_get_serial_sequence('dbo.sesiones', 'id_sesion'), COALESCE((SELECT MAX(id_sesion) FROM dbo.sesiones), 1));
SELECT setval(pg_get_serial_sequence('dbo.estudiantes', 'id_estudiante'), COALESCE((SELECT MAX(id_estudiante) FROM dbo.estudiantes), 1));
SELECT setval(pg_get_serial_sequence('dbo.eventos_indice', 'id_evento_indice'), COALESCE((SELECT MAX(id_evento_indice) FROM dbo.eventos_indice), 1));
SELECT setval(pg_get_serial_sequence('dbo.asignaciones', 'id_asignacion'), COALESCE((SELECT MAX(id_asignacion) FROM dbo.asignaciones), 1));
SELECT setval(pg_get_serial_sequence('dbo.asistencias', 'id_asistencia'), COALESCE((SELECT MAX(id_asistencia) FROM dbo.asistencias), 1));
SELECT setval(pg_get_serial_sequence('dbo.oportunidades_evaluacion', 'id_oportunidad'), COALESCE((SELECT MAX(id_oportunidad) FROM dbo.oportunidades_evaluacion), 1));
SELECT setval(pg_get_serial_sequence('dbo.resultados_evaluacion', 'id_resultado'), COALESCE((SELECT MAX(id_resultado) FROM dbo.resultados_evaluacion), 1));
SELECT setval(pg_get_serial_sequence('dbo.historial_estados_asignacion', 'id_historial_asignacion'), COALESCE((SELECT MAX(id_historial_asignacion) FROM dbo.historial_estados_asignacion), 1));
SELECT setval(pg_get_serial_sequence('dbo.mediciones_complementarias', 'id_medicion'), COALESCE((SELECT MAX(id_medicion) FROM dbo.mediciones_complementarias), 1));
SELECT setval(pg_get_serial_sequence('dbo.usuarios_sistema', 'id_usuario'), COALESCE((SELECT MAX(id_usuario) FROM dbo.usuarios_sistema), 1));

COMMIT;
