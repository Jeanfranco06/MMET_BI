-- ============================================================================
-- 06. Funciones de validación y auditoría
-- ============================================================================

-- Función: auditar_asistencia()

CREATE FUNCTION dbo.auditar_asistencia() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='DELETE' THEN
 INSERT INTO dbo.historial_asistencias(id_asistencia,id_programa,id_asignacion,id_sesion,tipo_operacion,estado_anterior,minutos_anteriores,fecha_registro_original)
 VALUES(OLD.id_asistencia,OLD.id_programa,OLD.id_asignacion,OLD.id_sesion,TG_OP,OLD.estado_asistencia,OLD.minutos_asistidos,OLD.registrado_en);
 RETURN OLD;
 END IF;
 INSERT INTO dbo.historial_asistencias(id_asistencia,id_programa,id_asignacion,id_sesion,tipo_operacion,estado_anterior,estado_nuevo,minutos_anteriores,minutos_nuevos,fecha_registro_original)
 VALUES(NEW.id_asistencia,NEW.id_programa,NEW.id_asignacion,NEW.id_sesion,TG_OP,CASE WHEN TG_OP='UPDATE' THEN OLD.estado_asistencia END,NEW.estado_asistencia,CASE WHEN TG_OP='UPDATE' THEN OLD.minutos_asistidos END,NEW.minutos_asistidos,NEW.registrado_en);
 RETURN NEW;
END $$;

-- Función: auditar_estado_sesion()

CREATE FUNCTION dbo.auditar_estado_sesion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.estado_sesion IS DISTINCT FROM OLD.estado_sesion THEN
 INSERT INTO dbo.historial_estados_sesion(id_sesion,estado_anterior,estado_nuevo,fecha_cambio,motivo_codigo,id_usuario,motivo_detalle)
 VALUES(NEW.id_sesion,CASE WHEN TG_OP='UPDATE' THEN OLD.estado_sesion END,NEW.estado_sesion,NEW.fecha_cambio_estado,NEW.motivo_estado_codigo,NULLIF(current_setting('mmet.actor_sesion',true),'')::bigint,NULLIF(btrim(current_setting('mmet.motivo_sesion',true)),''));
 END IF;
 RETURN NEW;
END $$;

-- Función: controlar_estado_sesion()

CREATE FUNCTION dbo.controlar_estado_sesion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE p dbo.programas; actor bigint; rol_actor text; motivo text;
BEGIN
 SELECT * INTO STRICT p FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 IF TG_OP='UPDATE' AND NEW.estado_sesion=OLD.estado_sesion THEN RETURN NEW; END IF;
 IF NEW.estado_sesion IN ('REALIZADA','NO_REALIZADA') AND clock_timestamp()<NEW.fecha_hora_inicio+make_interval(mins=>NEW.duracion_programada_min) THEN
   RAISE EXCEPTION 'La sesión todavía no terminó según su horario previsto.' USING ERRCODE='23514';
 END IF;
 actor:=NULLIF(current_setting('mmet.actor_sesion',true),'')::bigint;
 motivo:=NULLIF(btrim(current_setting('mmet.motivo_sesion',true)),'');
 IF TG_OP='UPDATE' THEN
   SELECT rol INTO rol_actor FROM dbo.usuarios_sistema WHERE id_usuario=actor AND activo=1;
   IF rol_actor IS NULL OR rol_actor NOT IN ('ADMIN','COORDINACION') THEN RAISE EXCEPTION 'Usuario no autorizado para cambiar el estado de sesión.' USING ERRCODE='42501'; END IF;
   IF p.estado_programa IN ('FINALIZADO','CANCELADO') AND rol_actor<>'ADMIN' THEN RAISE EXCEPTION 'Solo ADMIN puede regularizar sesiones de programas cerrados.' USING ERRCODE='42501'; END IF;
   IF NEW.estado_sesion='PROGRAMADA' THEN RAISE EXCEPTION 'La reprogramación no pertenece a este flujo.' USING ERRCODE='23514'; END IF;
   IF (OLD.estado_sesion<>'PROGRAMADA' OR NEW.estado_sesion<>'REALIZADA' OR p.estado_programa IN ('FINALIZADO','CANCELADO')) AND (motivo IS NULL OR length(motivo)<6) THEN RAISE EXCEPTION 'Indique un motivo de al menos seis caracteres.' USING ERRCODE='23514'; END IF;
   IF OLD.estado_sesion='REALIZADA' AND NEW.estado_sesion<>'REALIZADA' AND EXISTS(SELECT 1 FROM dbo.asistencias WHERE id_sesion=OLD.id_sesion) THEN RAISE EXCEPTION 'La sesión tiene registros de asistencia o retiro; no se puede cambiar a un estado no realizado.' USING ERRCODE='23514'; END IF;
 END IF;
 NEW.fecha_cambio_estado:=clock_timestamp();
 NEW.motivo_estado_codigo:=CASE WHEN TG_OP='UPDATE' AND p.estado_programa IN ('FINALIZADO','CANCELADO') THEN 'REGULARIZACION' WHEN TG_OP='UPDATE' AND OLD.estado_sesion<>'PROGRAMADA' THEN 'CORRECCION_ESTADO' WHEN NEW.estado_sesion='PROGRAMADA' THEN 'PROGRAMACION_INICIAL' ELSE 'CIERRE_SESION' END;
 RETURN NEW;
END $$;

-- Función: estado_asignacion_en_fecha(bigint, date)

CREATE FUNCTION dbo.estado_asignacion_en_fecha(p_id_asignacion bigint, p_fecha date) RETURNS character varying
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
  v_estado VARCHAR(20);
  v_insc DATE;
  v_ret DATE;
  v_est_actual VARCHAR(20);
BEGIN
  SELECT h.estado_nuevo INTO v_estado
  FROM dbo.historial_estados_asignacion h
  WHERE h.id_asignacion = p_id_asignacion
    AND h.estado_registro = 'VIGENTE'
    AND h.fecha_efectiva <= p_fecha
  ORDER BY h.fecha_efectiva DESC, h.id_historial_asignacion DESC
  LIMIT 1;

  IF v_estado IS NOT NULL THEN
    RETURN v_estado;
  END IF;

  SELECT fecha_inscripcion, fecha_retiro, estado_asignacion
  INTO v_insc, v_ret, v_est_actual
  FROM dbo.asignaciones
  WHERE id_asignacion = p_id_asignacion;

  IF v_insc IS NULL OR p_fecha < v_insc THEN
    RETURN 'NO_INSCRITO';
  END IF;
  IF v_ret IS NOT NULL AND p_fecha >= v_ret THEN
    RETURN 'RETIRADO';
  END IF;
  RETURN v_est_actual;
END $$;

-- Función: programa_en_uso(bigint)

CREATE FUNCTION dbo.programa_en_uso(pid bigint) RETURNS boolean
    LANGUAGE sql
    AS $$
 SELECT EXISTS(SELECT 1 FROM dbo.programas WHERE id_programa=pid AND estado_programa<>'PLANIFICADO')
 OR EXISTS(SELECT 1 FROM dbo.asignaciones WHERE id_programa=pid)
 OR EXISTS(SELECT 1 FROM dbo.sesiones WHERE id_programa=pid AND estado_sesion='REALIZADA')
$$;

-- Función: proteger_composicion_programa()

CREATE FUNCTION dbo.proteger_composicion_programa() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE pid bigint; BEGIN
 pid:=CASE WHEN TG_OP='DELETE' THEN OLD.id_programa ELSE NEW.id_programa END;
 IF TG_OP='UPDATE' AND (NEW.id_programa,NEW.id_practica) IS DISTINCT FROM (OLD.id_programa,OLD.id_practica) THEN RAISE EXCEPTION 'Cambie la composición con altas y bajas, no reasigne sus claves'; END IF;
 PERFORM 1 FROM dbo.programas WHERE id_programa=pid FOR UPDATE;
 IF dbo.programa_en_uso(pid) THEN RAISE EXCEPTION 'La composición del programa está bloqueada por su estado o uso'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

-- Función: proteger_configuracion_programa()

CREATE FUNCTION dbo.proteger_configuracion_programa() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF NEW.codigo_programa<>OLD.codigo_programa THEN RAISE EXCEPTION 'El código del programa es inmutable'; END IF;
 IF dbo.programa_en_uso(OLD.id_programa) AND
 (NEW.periodo_academico,NEW.fecha_inicio,NEW.fecha_cierre,NEW.ventana_inicial_inicio,NEW.ventana_inicial_fin,NEW.ventana_final_inicio,NEW.ventana_final_fin,NEW.dias_ventana_inicial,NEW.dias_ventana_final)
 IS DISTINCT FROM (OLD.periodo_academico,OLD.fecha_inicio,OLD.fecha_cierre,OLD.ventana_inicial_inicio,OLD.ventana_inicial_fin,OLD.ventana_final_inicio,OLD.ventana_final_fin,OLD.dias_ventana_inicial,OLD.dias_ventana_final) THEN RAISE EXCEPTION 'Fechas y ventanas bloqueadas: cree otro programa'; END IF;
 IF OLD.estado_programa<>NEW.estado_programa AND NOT ((OLD.estado_programa='PLANIFICADO' AND NEW.estado_programa IN ('ACTIVO','CANCELADO')) OR (OLD.estado_programa='ACTIVO' AND NEW.estado_programa IN ('FINALIZADO','CANCELADO'))) THEN RAISE EXCEPTION 'Transición de estado de programa no permitida'; END IF;
 RETURN NEW;
END $$;

-- Función: proteger_contenido()

CREATE FUNCTION dbo.proteger_contenido() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM dbo.instrumento_versiones WHERE id_version_instrumento=OLD.id_version_instrumento AND estado_contenido='PUBLICADO') THEN RAISE EXCEPTION 'Contenido publicado inmutable.'; END IF;
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM dbo.instrumento_versiones WHERE id_version_instrumento=NEW.id_version_instrumento AND estado_contenido='PUBLICADO') THEN RAISE EXCEPTION 'Contenido publicado inmutable.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

-- Función: proteger_version()

CREATE FUNCTION dbo.proteger_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF OLD.estado_contenido='PUBLICADO' THEN RAISE EXCEPTION 'La versión publicada es inmutable; cree otra versión.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

-- Función: serializar_asistencia_sesion()

CREATE FUNCTION dbo.serializar_asistencia_sesion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE estado text;
BEGIN
 PERFORM 1 FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 SELECT estado_sesion INTO STRICT estado FROM dbo.sesiones WHERE id_sesion=NEW.id_sesion FOR UPDATE;
 IF NEW.estado_asistencia<>'RETIRO_BAJA' AND estado<>'REALIZADA' THEN RAISE EXCEPTION 'La sesión debe estar REALIZADA para registrar asistencia.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- Función: validar_asistencia()

CREATE FUNCTION dbo.validar_asistencia() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  ses_estado text;
  ses_fecha date;
  asig_inscripcion date;
  estado_en_sesion text;
BEGIN
  SELECT estado_sesion, fecha_sesion INTO STRICT ses_estado, ses_fecha
  FROM dbo.sesiones WHERE id_sesion = NEW.id_sesion;

  SELECT fecha_inscripcion INTO STRICT asig_inscripcion
  FROM dbo.asignaciones WHERE id_asignacion = NEW.id_asignacion;

  IF ses_fecha < asig_inscripcion THEN
    RAISE EXCEPTION 'La sesión (%) es anterior a la inscripción (%).', ses_fecha, asig_inscripcion USING ERRCODE = '23514';
  END IF;

  IF NEW.estado_asistencia IN ('ASISTIO', 'INASISTENCIA') THEN
    IF ses_estado <> 'REALIZADA' THEN
      RAISE EXCEPTION 'Solo una sesión realizada admite asistencias o inasistencias.' USING ERRCODE = '23514';
    END IF;
    estado_en_sesion := dbo.estado_asignacion_en_fecha(NEW.id_asignacion, ses_fecha);
    IF estado_en_sesion = 'RETIRADO' THEN
      RAISE EXCEPTION 'El estudiante estuvo retirado en la fecha de la sesión (%); no admite asistencia.', ses_fecha USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.registrado_en := OLD.registrado_en;
    NEW.actualizado_en := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;

-- Función: validar_inscripcion_programa()

CREATE FUNCTION dbo.validar_inscripcion_programa() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE p dbo.programas; BEGIN
 SELECT * INTO STRICT p FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 IF TG_OP='INSERT' AND p.estado_programa NOT IN ('PLANIFICADO','ACTIVO') THEN RAISE EXCEPTION 'El programa no admite inscripciones'; END IF;
 IF NEW.fecha_inscripcion>p.fecha_cierre THEN RAISE EXCEPTION 'La inscripción es posterior al cierre del programa'; END IF;
 RETURN NEW;
END $$;

-- Función: validar_resultado()

CREATE FUNCTION dbo.validar_resultado() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE op dbo.oportunidades_evaluacion;
BEGIN
 SELECT * INTO STRICT op FROM dbo.oportunidades_evaluacion WHERE id_oportunidad=NEW.id_oportunidad;
 IF op.aplicable<>1 THEN RAISE EXCEPTION 'Oportunidad no aplicable.'; END IF;
 IF NEW.en_ventana<>(CASE WHEN NEW.fecha_realizacion BETWEEN op.fecha_ventana_inicio AND op.fecha_ventana_fin THEN 1 ELSE 0 END) THEN RAISE EXCEPTION 'en_ventana no coincide con las fechas.'; END IF;
 RETURN NEW;
END $$;

-- Función: validar_sesion()

CREATE FUNCTION dbo.validar_sesion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE p dbo.programas; BEGIN
 SELECT * INTO STRICT p FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 IF TG_OP='INSERT' AND p.estado_programa NOT IN ('PLANIFICADO','ACTIVO') THEN RAISE EXCEPTION 'El programa no admite nuevas sesiones'; END IF;
 IF NEW.fecha_sesion NOT BETWEEN p.fecha_inicio AND p.fecha_cierre THEN RAISE EXCEPTION 'La sesión debe estar dentro de las fechas del programa'; END IF;
 IF (NEW.fecha_hora_inicio AT TIME ZONE 'America/Lima')::date<>NEW.fecha_sesion THEN RAISE EXCEPTION 'Fecha y hora de sesión incoherentes'; END IF;
 RETURN NEW;
END $$;

-- Función: verificar_composicion_programa()

CREATE FUNCTION dbo.verificar_composicion_programa() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE pid bigint; BEGIN
 pid:=CASE WHEN TG_OP='DELETE' THEN OLD.id_programa ELSE NEW.id_programa END;
 IF EXISTS(SELECT 1 FROM dbo.programas WHERE id_programa=pid) AND NOT EXISTS(SELECT 1 FROM dbo.programa_practicas WHERE id_programa=pid) THEN RAISE EXCEPTION 'Un programa debe tener al menos una técnica'; END IF;
 RETURN NULL;
END $$;

SET default_tablespace = '';

SET default_table_access_method = heap;
