-- Expansión OLTP: reconstruye composición antes de retirar las columnas antiguas.
BEGIN;
LOCK TABLE dbo.programas,dbo.sesiones,dbo.asignaciones IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM dbo.sesiones s JOIN dbo.cat_practicas t ON t.id_practica=s.id_practica_tecnica WHERE t.es_mixto=1) THEN RAISE EXCEPTION 'Existe una sesión con MIXTO como técnica'; END IF;
 IF EXISTS(SELECT 1 FROM dbo.programas p JOIN dbo.cat_practicas c ON c.id_practica=p.id_practica_principal WHERE c.es_mixto=0 AND EXISTS(SELECT 1 FROM dbo.sesiones s WHERE s.id_programa=p.id_programa AND s.id_practica_tecnica<>p.id_practica_principal)) THEN RAISE EXCEPTION 'Composición histórica unicomponente contradictoria'; END IF;
 IF EXISTS(SELECT 1 FROM dbo.programas p JOIN dbo.cat_practicas c ON c.id_practica=p.id_practica_principal WHERE c.es_mixto=1 AND (SELECT count(DISTINCT id_practica_tecnica) FROM dbo.sesiones s WHERE s.id_programa=p.id_programa)<2) THEN RAISE EXCEPTION 'Falta evidencia para reconstruir un programa mixto'; END IF;
END $$;
CREATE TABLE dbo.programa_practicas(
 id_programa bigint NOT NULL REFERENCES dbo.programas(id_programa),
 id_practica smallint NOT NULL REFERENCES dbo.cat_practicas(id_practica),
 PRIMARY KEY(id_programa,id_practica)
);
INSERT INTO dbo.programa_practicas
 SELECT p.id_programa,p.id_practica_principal FROM dbo.programas p JOIN dbo.cat_practicas c ON c.id_practica=p.id_practica_principal WHERE c.es_mixto=0
 UNION SELECT s.id_programa,s.id_practica_tecnica FROM dbo.sesiones s JOIN dbo.programas p USING(id_programa) JOIN dbo.cat_practicas c ON c.id_practica=p.id_practica_principal WHERE c.es_mixto=1;
CREATE VIEW dbo.programas_resumen AS
 SELECT p.id_programa,p.codigo_programa,p.nombre_programa,p.periodo_academico,p.fecha_inicio,p.fecha_cierre,
 p.dias_ventana_inicial,p.dias_ventana_final,p.ventana_inicial_inicio,p.ventana_inicial_fin,p.ventana_final_inicio,p.ventana_final_fin,p.estado_programa,
 count(c.id_practica)::int numero_tecnicas,
 CASE WHEN count(c.id_practica)=1 THEN min(c.codigo_practica) ELSE 'MIXTO' END codigo_intervencion,
 CASE WHEN count(c.id_practica)=1 THEN min(c.nombre_practica) ELSE 'Combinación de técnicas' END nombre_intervencion,
 COALESCE(jsonb_agg(jsonb_build_object('id_practica',c.id_practica,'codigo_practica',c.codigo_practica,'nombre_practica',c.nombre_practica) ORDER BY c.id_practica) FILTER(WHERE c.id_practica IS NOT NULL),'[]') practicas
 FROM dbo.programas p LEFT JOIN dbo.programa_practicas pp USING(id_programa) LEFT JOIN dbo.cat_practicas c USING(id_practica)
 GROUP BY p.id_programa;
CREATE FUNCTION dbo.programa_en_uso(pid bigint) RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT EXISTS(SELECT 1 FROM dbo.programas WHERE id_programa=pid AND estado_programa<>'PLANIFICADO')
 OR EXISTS(SELECT 1 FROM dbo.asignaciones WHERE id_programa=pid)
 OR EXISTS(SELECT 1 FROM dbo.sesiones WHERE id_programa=pid AND estado_sesion='REALIZADA')
$$;
CREATE FUNCTION dbo.proteger_composicion_programa() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid bigint; BEGIN
 pid:=CASE WHEN TG_OP='DELETE' THEN OLD.id_programa ELSE NEW.id_programa END;
 IF TG_OP='UPDATE' AND (NEW.id_programa,NEW.id_practica) IS DISTINCT FROM (OLD.id_programa,OLD.id_practica) THEN RAISE EXCEPTION 'Cambie la composición con altas y bajas, no reasigne sus claves'; END IF;
 PERFORM 1 FROM dbo.programas WHERE id_programa=pid FOR UPDATE;
 IF dbo.programa_en_uso(pid) THEN RAISE EXCEPTION 'La composición del programa está bloqueada por su estado o uso'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER proteger_composicion BEFORE INSERT OR UPDATE OR DELETE ON dbo.programa_practicas FOR EACH ROW EXECUTE FUNCTION dbo.proteger_composicion_programa();
CREATE FUNCTION dbo.verificar_composicion_programa() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid bigint; BEGIN
 pid:=CASE WHEN TG_OP='DELETE' THEN OLD.id_programa ELSE NEW.id_programa END;
 IF EXISTS(SELECT 1 FROM dbo.programas WHERE id_programa=pid) AND NOT EXISTS(SELECT 1 FROM dbo.programa_practicas WHERE id_programa=pid) THEN RAISE EXCEPTION 'Un programa debe tener al menos una técnica'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER programa_con_tecnicas AFTER INSERT ON dbo.programas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION dbo.verificar_composicion_programa();
CREATE CONSTRAINT TRIGGER composicion_no_vacia AFTER DELETE OR UPDATE OR INSERT ON dbo.programa_practicas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION dbo.verificar_composicion_programa();
CREATE FUNCTION dbo.proteger_configuracion_programa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.codigo_programa<>OLD.codigo_programa THEN RAISE EXCEPTION 'El código del programa es inmutable'; END IF;
 IF dbo.programa_en_uso(OLD.id_programa) AND
 (NEW.periodo_academico,NEW.fecha_inicio,NEW.fecha_cierre,NEW.ventana_inicial_inicio,NEW.ventana_inicial_fin,NEW.ventana_final_inicio,NEW.ventana_final_fin,NEW.dias_ventana_inicial,NEW.dias_ventana_final)
 IS DISTINCT FROM (OLD.periodo_academico,OLD.fecha_inicio,OLD.fecha_cierre,OLD.ventana_inicial_inicio,OLD.ventana_inicial_fin,OLD.ventana_final_inicio,OLD.ventana_final_fin,OLD.dias_ventana_inicial,OLD.dias_ventana_final) THEN RAISE EXCEPTION 'Fechas y ventanas bloqueadas: cree otro programa'; END IF;
 IF OLD.estado_programa<>NEW.estado_programa AND NOT ((OLD.estado_programa='PLANIFICADO' AND NEW.estado_programa IN ('ACTIVO','CANCELADO')) OR (OLD.estado_programa='ACTIVO' AND NEW.estado_programa IN ('FINALIZADO','CANCELADO'))) THEN RAISE EXCEPTION 'Transición de estado de programa no permitida'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER proteger_configuracion BEFORE UPDATE ON dbo.programas FOR EACH ROW EXECUTE FUNCTION dbo.proteger_configuracion_programa();
ALTER TABLE dbo.sesiones ADD CONSTRAINT fk_sesion_composicion FOREIGN KEY(id_programa,id_practica_tecnica) REFERENCES dbo.programa_practicas(id_programa,id_practica);
CREATE OR REPLACE FUNCTION dbo.validar_sesion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p dbo.programas; BEGIN
 SELECT * INTO STRICT p FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 IF TG_OP='INSERT' AND p.estado_programa NOT IN ('PLANIFICADO','ACTIVO') THEN RAISE EXCEPTION 'El programa no admite nuevas sesiones'; END IF;
 IF NEW.fecha_sesion NOT BETWEEN p.fecha_inicio AND p.fecha_cierre THEN RAISE EXCEPTION 'La sesión debe estar dentro de las fechas del programa'; END IF;
 IF (NEW.fecha_hora_inicio AT TIME ZONE 'America/Lima')::date<>NEW.fecha_sesion THEN RAISE EXCEPTION 'Fecha y hora de sesión incoherentes'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION dbo.validar_inscripcion_programa() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p dbo.programas; BEGIN
 SELECT * INTO STRICT p FROM dbo.programas WHERE id_programa=NEW.id_programa FOR UPDATE;
 IF TG_OP='INSERT' AND p.estado_programa NOT IN ('PLANIFICADO','ACTIVO') THEN RAISE EXCEPTION 'El programa no admite inscripciones'; END IF;
 IF NEW.fecha_inscripcion>p.fecha_cierre THEN RAISE EXCEPTION 'La inscripción es posterior al cierre del programa'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validar_inscripcion_programa BEFORE INSERT OR UPDATE ON dbo.asignaciones FOR EACH ROW EXECUTE FUNCTION dbo.validar_inscripcion_programa();
COMMIT;
