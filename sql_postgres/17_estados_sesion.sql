BEGIN;
-- Incremental: conserva estados e historial existentes, sin inventar autores.
ALTER TABLE dbo.historial_estados_sesion ADD COLUMN id_usuario BIGINT NULL REFERENCES dbo.usuarios_sistema(id_usuario);
ALTER TABLE dbo.historial_estados_sesion ADD COLUMN motivo_detalle VARCHAR(500) NULL;

CREATE FUNCTION dbo.controlar_estado_sesion() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER a_controlar_estado_sesion BEFORE INSERT OR UPDATE OF estado_sesion ON dbo.sesiones FOR EACH ROW EXECUTE FUNCTION dbo.controlar_estado_sesion();

CREATE FUNCTION dbo.auditar_estado_sesion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.estado_sesion IS DISTINCT FROM OLD.estado_sesion THEN
 INSERT INTO dbo.historial_estados_sesion(id_sesion,estado_anterior,estado_nuevo,fecha_cambio,motivo_codigo,id_usuario,motivo_detalle)
 VALUES(NEW.id_sesion,CASE WHEN TG_OP='UPDATE' THEN OLD.estado_sesion END,NEW.estado_sesion,NEW.fecha_cambio_estado,NEW.motivo_estado_codigo,NULLIF(current_setting('mmet.actor_sesion',true),'')::bigint,NULLIF(btrim(current_setting('mmet.motivo_sesion',true)),''));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auditar_estado_sesion AFTER INSERT OR UPDATE OF estado_sesion ON dbo.sesiones FOR EACH ROW EXECUTE FUNCTION dbo.auditar_estado_sesion();

CREATE FUNCTION dbo.serializar_asistencia_sesion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE estado text;
BEGIN
 PERFORM 1 FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 SELECT estado_sesion INTO STRICT estado FROM dbo.sesiones WHERE id_sesion=NEW.id_sesion FOR UPDATE;
 IF NEW.estado_asistencia<>'RETIRO_BAJA' AND estado<>'REALIZADA' THEN RAISE EXCEPTION 'La sesión debe estar REALIZADA para registrar asistencia.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_serializar_asistencia BEFORE INSERT OR UPDATE ON dbo.asistencias FOR EACH ROW EXECUTE FUNCTION dbo.serializar_asistencia_sesion();
-- El rol de conexión OCI requiere UPDATE para la transición y para bloquear el programa.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmet_oltp_app') THEN
  GRANT UPDATE(estado_sesion) ON dbo.sesiones TO mmet_oltp_app;
  GRANT UPDATE(id_programa) ON dbo.programas TO mmet_oltp_app;
 END IF;
END $$;
COMMIT;
