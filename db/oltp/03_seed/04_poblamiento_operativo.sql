-- ============================================================================
-- ARCHIVO: 04_poblamiento_operativo.sql
-- PROPÓSITO: Poblamiento operativo y clínico realista para mmet_bi_oltp
--            (10 semestres 2022-I a 2026-II, 14,000 estudiantes sintéticos,
--             1,000 asignaciones, ~10,000+ asistencias, ~450 eventos índice,
--             oportunidades PSS-10/PCL-5, resultados versionados y respuestas
--             ítem por ítem consistentes con la puntuación psicométrica real).
-- REQUISITO: Ejecutar después de 01_schema/* y 03_seed/01_catalogos_y_formularios.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  plan RECORD;
  v_periodo TEXT;
  e INT;
  v_cohort INT;
  v_first INT;
  v_count INT;
  v_local INT;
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
  v_est_id BIGINT;
  v_asig_id BIGINT;
  v_evt_id BIGINT;
  v_op_id BIGINT;
  v_res_id BIGINT;
  v_res_old BIGINT;

  v_fecha_ini DATE;
  v_fecha_cie DATE;
  v_estado_prog VARCHAR(20);
  v_ses_fecha DATE;
  v_ses_estado VARCHAR(20);
  v_modalidad VARCHAR(15);
  v_idx INT;
  v_cat SMALLINT;
  v_asig_estado VARCHAR(20);
  v_fecha_retiro DATE;
  v_asistencia_rate DOUBLE PRECISION;
  op RECORD;
  v_item RECORD;
  v_val SMALLINT;
  v_punt SMALLINT;
  v_sum SMALLINT;
  v_res_corregido BIGINT;
  v_faltante INT;
  v_target INT;
  v_baseline INT;
  v_escenario INT;
  v_umbral INT;
  v_modulo INT;
  v_en_ventana SMALLINT;
  v_fecha_real DATE;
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

  -- Plan reproducible: estudiantes nuevos por semestre; 10% repite una vez al semestre siguiente.
  CREATE TEMP TABLE seed_cohort ON COMMIT DROP AS
  SELECT n::int AS coh, nuevos,
    (SUM(nuevos) OVER (ORDER BY n)-nuevos+1)::int AS primero,
    SUM(nuevos) OVER (ORDER BY n)::int AS ultimo,
    (2022+(n-1)/2)::text || CASE WHEN n%2=1 THEN '-I' ELSE '-II' END AS periodo,
    make_date((2022+(n-1)/2)::int,CASE WHEN n%2=1 THEN 3 ELSE 8 END,15) AS inicio
  FROM unnest(ARRAY[900,1000,1100,1200,1300,1400,1500,1600,1800,2200]) WITH ORDINALITY AS t(nuevos,n);
  CREATE TEMP TABLE seed_inscripcion ON COMMIT DROP AS
  SELECT g.student AS estudiante,c.coh, row_number() OVER(PARTITION BY c.coh ORDER BY g.student)::int AS posicion
  FROM seed_cohort c CROSS JOIN LATERAL generate_series(c.primero,c.ultimo) AS g(student);
  INSERT INTO seed_inscripcion
  SELECT g.student,c.coh+1,0
  FROM seed_cohort c CROSS JOIN LATERAL generate_series(c.primero,c.ultimo) AS g(student)
  WHERE c.coh<10 AND g.student%10=0;
  -- Numeración consecutiva por cohorte después de incluir participantes que regresan.
  CREATE TEMP TABLE seed_matricula ON COMMIT DROP AS
  SELECT estudiante,coh,row_number() OVER(PARTITION BY coh ORDER BY estudiante)::int AS posicion
  FROM seed_inscripcion;
  CREATE TEMP TABLE seed_programas(coh int,grupo int,id_programa bigint) ON COMMIT DROP;
  -- ==========================================================================
  -- 1. PROGRAMAS (grupos de hasta 30 estudiantes) + PRÁCTICAS + SESIONES (10 por cohorte)
  -- ==========================================================================
  FOR plan IN SELECT c.*,ceil(count(m.estudiante)/30.0)::int grupos FROM seed_cohort c
    JOIN seed_matricula m USING(coh) GROUP BY c.coh,c.nuevos,c.primero,c.ultimo,c.periodo,c.inicio ORDER BY c.coh LOOP
  v_periodo := plan.periodo;
  FOR i IN 1..plan.grupos LOOP
    v_fecha_ini := plan.inicio + ((i-1)%4)*3;
    v_fecha_cie := v_fecha_ini + 63;
    v_estado_prog := CASE WHEN v_fecha_cie <= DATE '2026-12-03' THEN 'FINALIZADO' ELSE 'ACTIVO' END;

    INSERT INTO dbo.programas (
      codigo_programa, nombre_programa, periodo_academico,
      fecha_inicio, fecha_cierre,
      ventana_inicial_inicio, ventana_inicial_fin,
      ventana_final_inicio, ventana_final_fin,
      estado_programa
    ) VALUES (
      CASE
        WHEN i % 5 = 0 THEN format('UNT-%s-MIXTO-C%s',v_periodo, lpad(i::text, 3, '0'))
        ELSE format('UNT-%s-P-%s-C%s',v_periodo, lpad((((i - 1) % 4) + 1)::text, 2, '0'), lpad(i::text, 2, '0'))
      END,
      CASE
        WHEN i % 5 = 0 THEN format('Programa Mixto %s (Cohorte %s)', v_periodo,lpad(i::text, 2, '0'))
        WHEN ((i - 1) % 4) + 1 = 1 THEN format('Programa Atención plena a la respiración %s (Cohorte %s)', v_periodo,lpad(i::text, 2, '0'))
        WHEN ((i - 1) % 4) + 1 = 2 THEN format('Programa Escaneo corporal %s (Cohorte %s)', v_periodo,lpad(i::text, 2, '0'))
        WHEN ((i - 1) % 4) + 1 = 3 THEN format('Programa Meditación caminando %s (Cohorte %s)', v_periodo,lpad(i::text, 2, '0'))
        ELSE format('Programa Meditación de bondad amorosa %s (Cohorte %s)', v_periodo,lpad(i::text, 2, '0'))
      END,
      v_periodo,
      v_fecha_ini, v_fecha_cie,
      v_fecha_ini - 14, v_fecha_ini,
      v_fecha_cie, v_fecha_cie + 14,
      'PLANIFICADO'
    ) RETURNING id_programa INTO v_prog_id;

    INSERT INTO seed_programas VALUES(plan.coh,i,v_prog_id);
    IF i % 5 = 0 THEN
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
        WHEN v_estado_prog = 'FINALIZADO' AND s = 6 AND i IN (3, 7, 11) THEN 'CANCELADA'
        WHEN v_estado_prog = 'FINALIZADO' THEN 'REALIZADA'
        WHEN s <= 7 THEN 'REALIZADA'
        ELSE 'PROGRAMADA'
      END;
      v_modalidad := CASE
        WHEN s % 3 = 1 THEN 'PRESENCIAL'
        WHEN s % 3 = 2 THEN 'VIRTUAL'
        ELSE 'HIBRIDA'
      END;
      v_prac_id := CASE
        WHEN i % 5 = 0 THEN (((s - 1) % 4) + 1)::smallint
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
  END LOOP;

  -- ==========================================================================
  -- 2. ESTUDIANTES (14,000 personas sintéticas)
  -- ==========================================================================
  FOR e IN 1..14000 LOOP
    SELECT coh INTO v_cohort FROM seed_cohort WHERE e BETWEEN primero AND ultimo;
    v_idx := ((e - 1) % 8) + 1;
    INSERT INTO dbo.estudiantes (
      codigo_estudiante, nombres, apellidos, correo_institucional, edad_anios, sexo_codificado,
      facultad, carrera, ciclo_academico
    ) VALUES (
      format('SINT-EST-%s', lpad(e::text, 5, '0')),
      CASE WHEN e % 2 = 1 THEN v_nombres_f[((e - 1) % 15) + 1] ELSE v_nombres_m[((e - 1) % 15) + 1] END,
      v_apellidos[((e * 7) % 20) + 1],
      format('est%s@unitru.edu.pe', lpad(e::text, 5, '0')),
      (18 + (e % 7) + (10-v_cohort)/2 + 2026-(2022+(v_cohort-1)/2))::smallint,
      CASE WHEN e % 2 = 1 THEN 'F' ELSE 'M' END,
      v_facultades[v_idx],
      v_carreras[v_idx],
      LEAST(10,1+10-v_cohort)::smallint
    );
  END LOOP;

  -- ==========================================================================
  -- 3. EVENTOS ÍNDICE (45% de la población con antecedente para PCL-5)
  -- ==========================================================================
  FOR e IN 1..6300 LOOP
    v_est_id := e * 2;
    SELECT coh INTO v_cohort FROM seed_cohort WHERE v_est_id BETWEEN primero AND ultimo;
    v_cat := (((e - 1) % 6) + 1)::smallint;
    INSERT INTO dbo.eventos_indice (
      id_estudiante, id_categoria_evento, codigo_evento_local,
      anio_ocurrencia_aprox, descripcion_evento,
      antecedente_clinico_externo, requiere_derivacion, vigente
    ) VALUES (
      v_est_id, v_cat, 'EVT-01',
      (2021+(v_cohort-1)/2)::smallint,
      CASE v_cat
        WHEN 1 THEN 'Incidente vehicular con lesiones leves/moderadas en entorno urbano.'
        WHEN 2 THEN 'Afectación por lluvias intensas e inundación en vivienda familiar.'
        WHEN 3 THEN 'Situación de violencia interpersonal reportada en etapa previa.'
        WHEN 4 THEN 'Fallecimiento repentino de familiar cercano.'
        WHEN 5 THEN 'Hospitalización de urgencia de familiar directo.'
        ELSE 'Evento estresante significativo codificado en entrevista inicial.'
      END,
      CASE WHEN e % 5 = 0 THEN 1 ELSE 0 END,
      CASE WHEN v_cat IN (3, 4) AND e % 3 = 0 THEN 1 ELSE 0 END,
      1
    );
  END LOOP;

  -- ==========================================================================
  -- 4. ASIGNACIONES (participaciones consecutivas) + HISTORIAL DE RETIROS
  -- ==========================================================================
  -- La instalación de demostración se ejecuta en una base aislada antes de
  -- habilitar usuarios concurrentes. El trigger conserva la validación de
  -- solapamientos y limita sus advisory locks a una clave durante esta carga.
  CREATE TEMP TABLE seed_validated_students(id_estudiante BIGINT PRIMARY KEY) ON COMMIT DROP;
  PERFORM set_config('mmet.seed_bulk','on',true);
  FOR plan IN SELECT m.*,p.id_programa FROM seed_matricula m
    JOIN seed_programas p ON p.coh=m.coh AND p.grupo=(m.posicion-1)/30+1
    ORDER BY m.coh,m.posicion LOOP
    e := plan.estudiante;
    v_prog_id := plan.id_programa;
    SELECT fecha_inicio, fecha_cierre, estado_programa
      INTO v_fecha_ini, v_fecha_cie, v_estado_prog
      FROM dbo.programas WHERE id_programa = v_prog_id;

    v_asig_estado := CASE
      WHEN e % 13 = 0 THEN 'RETIRADO'
      ELSE 'INSCRITO'
    END;
    v_fecha_retiro := CASE WHEN v_asig_estado = 'RETIRADO' THEN v_fecha_ini + CASE WHEN e%2=0 THEN 35 ELSE 14 END ELSE NULL END;

    INSERT INTO dbo.asignaciones (
      id_estudiante, id_programa, fecha_inscripcion,
      estado_asignacion, fecha_retiro, motivo_retiro_codigo
    ) VALUES (
      e, v_prog_id, v_fecha_ini - 3,
      v_asig_estado, v_fecha_retiro,
      CASE WHEN v_asig_estado = 'RETIRADO' THEN 'CRUCE_HORARIO' ELSE NULL END
    ) RETURNING id_asignacion INTO v_asig_id;

    IF v_asig_estado = 'RETIRADO' THEN
      INSERT INTO dbo.historial_estados_asignacion (
        id_asignacion, estado_anterior, estado_nuevo, fecha_efectiva, motivo_codigo
      ) VALUES
        (v_asig_id, NULL, 'INSCRITO', v_fecha_ini - 3, 'INSCRIPCION_INICIAL'),
        (v_asig_id, 'INSCRITO', 'RETIRADO', v_fecha_retiro, 'CRUCE_HORARIO');
    END IF;

    -- Una inscripción por estudiante; las siguientes participaciones deben ser consecutivas.
  END LOOP;

  -- ==========================================================================
  -- 5. ASISTENCIAS (~10,000+ registros en sesiones REALIZADA)
  -- ==========================================================================
  INSERT INTO dbo.asistencias (
    id_programa, id_asignacion, id_sesion, estado_asistencia, minutos_asistidos
  )
  SELECT
    a.id_programa,
    a.id_asignacion,
    s.id_sesion,
    CASE
      WHEN a.estado_asignacion = 'RETIRADO' AND s.fecha_sesion >= a.fecha_retiro THEN 'RETIRO_BAJA'
      WHEN ((a.id_asignacion * 7 + s.numero_sesion * 3) % 100) <
        CASE WHEN a.id_asignacion % 10 IN (0,1) THEN 50
             WHEN a.id_asignacion % 10 IN (2,3,4) THEN 36
             WHEN a.id_asignacion % 10 IN (5,6,7) THEN 24
             ELSE 14 END THEN 'INASISTENCIA'
      ELSE 'ASISTIO'
    END,
    CASE
      WHEN a.estado_asignacion = 'RETIRADO' AND s.fecha_sesion >= a.fecha_retiro THEN 0
      WHEN ((a.id_asignacion * 7 + s.numero_sesion * 3) % 100) <
        CASE WHEN a.id_asignacion % 10 IN (0,1) THEN 50
             WHEN a.id_asignacion % 10 IN (2,3,4) THEN 36
             WHEN a.id_asignacion % 10 IN (5,6,7) THEN 24
             ELSE 14 END THEN 0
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
  -- 7. RESULTADOS SINTÉTICOS Y RESPUESTAS ÍTEM POR ÍTEM (suma consistente)
  -- ==========================================================================
  CREATE TEMP TABLE seed_intervencion_programa ON COMMIT DROP AS
  SELECT pp.id_programa,
    CASE WHEN count(*)>1 THEN 'MIXTO' ELSE min(c.codigo_practica) END AS codigo_intervencion
  FROM dbo.programa_practicas pp JOIN dbo.cat_practicas c USING(id_practica)
  GROUP BY pp.id_programa;
  FOR op IN
    SELECT
      o.id_oportunidad, o.id_asignacion, o.id_estudiante, o.id_programa, o.codigo_instrumento,
      o.momento, o.fecha_ventana_inicio, o.fecha_ventana_fin, o.id_version_instrumento,
      sip.codigo_intervencion,
      p.estado_programa, a.estado_asignacion,
      COALESCE((
        SELECT AVG(CASE WHEN asis.estado_asistencia = 'ASISTIO' THEN 1.0 ELSE 0.0 END)
        FROM dbo.asistencias asis WHERE asis.id_asignacion = o.id_asignacion
      ), 0.75) AS tasa_asistencia
    FROM dbo.oportunidades_evaluacion o
    JOIN seed_intervencion_programa sip USING(id_programa)
    JOIN dbo.programas p ON p.id_programa = o.id_programa
    JOIN dbo.asignaciones a ON a.id_asignacion = o.id_asignacion
    WHERE (a.estado_asignacion <> 'RETIRADO' OR (o.momento='INICIAL' AND o.fecha_ventana_fin<a.fecha_retiro))
      AND (o.momento = 'INICIAL' OR p.fecha_cierre <= DATE '2026-12-01')
    ORDER BY CASE WHEN o.momento='INICIAL' THEN 0 ELSE 1 END, o.id_oportunidad
  LOOP
    IF op.momento='FINAL' AND NOT EXISTS(
      SELECT 1 FROM dbo.oportunidades_evaluacion ini JOIN dbo.resultados_evaluacion ri USING(id_oportunidad)
      WHERE ini.id_asignacion=op.id_asignacion AND ini.codigo_instrumento=op.codigo_instrumento
        AND ini.id_evento_indice IS NOT DISTINCT FROM (SELECT id_evento_indice FROM dbo.oportunidades_evaluacion WHERE id_oportunidad=op.id_oportunidad)
        AND ini.momento='INICIAL' AND ri.es_vigente=1 AND ri.estado_validez='VALIDO'
    ) THEN CONTINUE; END IF;
    -- Omitir algunas respuestas y dejar finales pendientes cuando falta la inicial.
    IF op.id_oportunidad % 17 = 0 THEN
      CONTINUE;
    END IF;

    v_asistencia_rate := op.tasa_asistencia;
    v_en_ventana := CASE WHEN op.id_oportunidad % 19 = 0 THEN 0 ELSE 1 END;
    v_fecha_real := CASE
      WHEN v_en_ventana = 1 THEN op.fecha_ventana_inicio + ((op.id_oportunidad % GREATEST(1, (op.fecha_ventana_fin - op.fecha_ventana_inicio))))::int
      ELSE op.fecha_ventana_fin + 3
    END;

    -- Respuestas sintéticas variadas: grupos con mejoría, estabilidad y empeoramiento.
    -- Las tasas de asistencia condicionan la mejoría, pero no la determinan por completo.
    v_baseline := 1 + ((op.id_estudiante * 7 + op.id_estudiante / 11 +
      CASE WHEN op.codigo_instrumento='PCL-5' THEN 1 ELSE 0 END) % 3);
    v_escenario := (op.id_estudiante * 17 + op.id_estudiante / 13) % 10;
    IF op.momento = 'INICIAL' THEN
      v_target := v_baseline;
    ELSE
      v_target := LEAST(4,GREATEST(0,v_baseline + CASE
        WHEN v_escenario IN (0,1,2) THEN -1
        WHEN v_escenario IN (3,4,5) THEN 0
        WHEN v_escenario IN (6,7) THEN 1
        WHEN v_asistencia_rate >= 0.80 THEN -1
        WHEN v_asistencia_rate < 0.55 THEN 1
        ELSE 0 END));
    END IF;

    -- Insertar cabecera provisional con puntaje 0 y luego actualizar con suma exacta
    INSERT INTO dbo.resultados_evaluacion (
      id_oportunidad, codigo_instrumento, numero_version, puntaje_total,
      fecha_realizacion, en_ventana, estado_validez, es_vigente, vigente_desde
    ) VALUES (
      op.id_oportunidad, op.codigo_instrumento, 1, 0,
      v_fecha_real, v_en_ventana, 'VALIDO', 1, (v_fecha_real::TEXT || ' 18:00:00-05')::TIMESTAMPTZ
    ) RETURNING id_resultado INTO v_res_id;

    v_sum := 0;
    FOR v_item IN
      SELECT id_item, numero_item, puntuacion_inversa
      FROM dbo.instrumento_items
      WHERE id_version_instrumento = op.id_version_instrumento
      ORDER BY numero_item
    LOOP
      v_punt := LEAST(4, GREATEST(0, v_target + (((op.id_estudiante + v_item.numero_item) % 3) - 1)))::smallint;
      v_modulo := CASE WHEN op.codigo_instrumento='PSS-10' THEN 10 ELSE 20 END;
      v_umbral := CASE
          WHEN op.codigo_instrumento='PSS-10' THEN
            CASE op.codigo_intervencion
                 WHEN 'MIXTO' THEN 3
                 WHEN 'P-01' THEN 3
                 WHEN 'P-02' THEN 4
                 WHEN 'P-03' THEN 5
                 ELSE 4 END
          ELSE
            CASE op.codigo_intervencion
                 WHEN 'MIXTO' THEN 6
                 WHEN 'P-01' THEN 5
                 WHEN 'P-02' THEN 9
                 WHEN 'P-03' THEN 8
                 ELSE 6 END
        END;
      IF op.momento='FINAL' AND
         ((v_item.numero_item * 7 + op.id_estudiante * 3) % v_modulo) < v_umbral THEN
        v_punt := GREATEST(0,v_punt-1);
      END IF;
      v_val := CASE WHEN v_item.puntuacion_inversa = 1 THEN (4 - v_punt)::smallint ELSE v_punt END;
      v_sum := v_sum + v_punt;

      INSERT INTO dbo.respuestas_evaluacion (
        id_resultado, id_version_instrumento, id_item, valor_respuesta, valor_puntuado
      ) VALUES (
        v_res_id, op.id_version_instrumento, v_item.id_item, v_val, v_punt
      );
    END LOOP;

    UPDATE dbo.resultados_evaluacion SET puntaje_total = v_sum WHERE id_resultado = v_res_id;

    -- Generar algunas correcciones versionadas (v1 REEMPLAZADO -> v2 VALIDO) para auditoría
    IF op.id_oportunidad % 97 = 0 THEN
      UPDATE dbo.resultados_evaluacion
      SET estado_validez = 'REEMPLAZADO',
          es_vigente = 0,
          vigente_hasta = (v_fecha_real::TEXT || ' 19:00:00-05')::TIMESTAMPTZ
      WHERE id_resultado = v_res_id;

      INSERT INTO dbo.resultados_evaluacion (
        id_oportunidad, codigo_instrumento, numero_version, puntaje_total,
        fecha_realizacion, en_ventana, estado_validez, es_vigente,
        id_resultado_reemplazado, motivo_correccion, vigente_desde
      ) VALUES (
        op.id_oportunidad, op.codigo_instrumento, 2, GREATEST(0, v_sum - 2),
        v_fecha_real, v_en_ventana, 'VALIDO', 1,
        v_res_id, 'Corrección verificada por equipo de evaluación', (v_fecha_real::TEXT || ' 19:00:00-05')::TIMESTAMPTZ
      ) RETURNING id_resultado INTO v_res_corregido;

      -- Cada versión corregida conserva un formulario completo y su propia suma.
      v_faltante := 2;
      FOR v_item IN SELECT re.*, it.puntuacion_inversa FROM dbo.respuestas_evaluacion re
        JOIN dbo.instrumento_items it USING(id_item) WHERE re.id_resultado=v_res_id ORDER BY it.numero_item LOOP
        v_punt := GREATEST(0, v_item.valor_puntuado - v_faltante);
        v_faltante := v_faltante - (v_item.valor_puntuado - v_punt);
        v_val := CASE WHEN v_item.puntuacion_inversa=1 THEN 4-v_punt ELSE v_punt END;
        INSERT INTO dbo.respuestas_evaluacion(id_resultado,id_version_instrumento,id_item,valor_respuesta,valor_puntuado)
        VALUES(v_res_corregido,v_item.id_version_instrumento,v_item.id_item,v_val,v_punt);
      END LOOP;
    END IF;
  END LOOP;

  -- ==========================================================================
  -- 8. MEDICIONES COMPLEMENTARIAS (HRV, sueño, afecto positivo)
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
  -- 9. CIERRE DE COHORTES FINALIZADAS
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

  -- Historial sintético fechado en los hechos simulados, no en el día de instalación.
  UPDATE dbo.historial_estados_sesion h SET fecha_cambio = s.fecha_hora_inicio + MAKE_INTERVAL(mins=>s.duracion_programada_min)
    FROM dbo.sesiones s WHERE s.id_sesion=h.id_sesion;
  UPDATE dbo.historial_asistencias h SET fecha_cambio = s.fecha_hora_inicio + MAKE_INTERVAL(mins=>s.duracion_programada_min+1),
    fecha_registro_original = s.fecha_hora_inicio + MAKE_INTERVAL(mins=>s.duracion_programada_min+1)
    FROM dbo.sesiones s WHERE s.id_sesion=h.id_sesion;
  UPDATE dbo.historial_estados_asignacion SET fecha_registro = (fecha_efectiva::TEXT || ' 08:00:00-05')::TIMESTAMPTZ;
END $$;

-- ============================================================================
-- 10. USUARIOS DE PRUEBA DEL SISTEMA (hashes scrypt compatibles con AuthService)
-- ============================================================================
INSERT INTO dbo.usuarios_sistema (id_estudiante, nombre_usuario, hash_credencial, sal_credencial, rol, activo)
VALUES
  (NULL, 'admin-local',       decode('671630a1f713e8479ae92f194c0c3c80fec7ea5f33274dfdac8653b243773e9b281d70fe3988899690398afc46d946998eb8f73ad9b959334b949e39a8e37e8e', 'hex'), decode('e276be83f4036f58ef3983d158d66eff90aeabe19069e1005c3af326c7277012', 'hex'), 'ADMIN', 1),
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
