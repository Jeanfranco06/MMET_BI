-- ============================================================================
-- 07. Triggers de integridad y auditoría
-- ============================================================================

-- Trigger: sesiones a_controlar_estado_sesion

CREATE TRIGGER a_controlar_estado_sesion BEFORE INSERT OR UPDATE OF estado_sesion ON dbo.sesiones FOR EACH ROW EXECUTE FUNCTION dbo.controlar_estado_sesion();

-- Trigger: asistencias a_serializar_asistencia

CREATE TRIGGER a_serializar_asistencia BEFORE INSERT OR UPDATE ON dbo.asistencias FOR EACH ROW EXECUTE FUNCTION dbo.serializar_asistencia_sesion();

-- Trigger: asistencias auditar_asistencia

CREATE TRIGGER auditar_asistencia AFTER INSERT OR DELETE OR UPDATE ON dbo.asistencias FOR EACH ROW EXECUTE FUNCTION dbo.auditar_asistencia();

-- Trigger: sesiones auditar_estado_sesion

CREATE TRIGGER auditar_estado_sesion AFTER INSERT OR UPDATE OF estado_sesion ON dbo.sesiones FOR EACH ROW EXECUTE FUNCTION dbo.auditar_estado_sesion();

-- Trigger: programa_practicas composicion_no_vacia

CREATE CONSTRAINT TRIGGER composicion_no_vacia AFTER INSERT OR DELETE OR UPDATE ON dbo.programa_practicas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION dbo.verificar_composicion_programa();

-- Trigger: programas programa_con_tecnicas

CREATE CONSTRAINT TRIGGER programa_con_tecnicas AFTER INSERT ON dbo.programas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION dbo.verificar_composicion_programa();

-- Trigger: programa_practicas proteger_composicion

CREATE TRIGGER proteger_composicion BEFORE INSERT OR DELETE OR UPDATE ON dbo.programa_practicas FOR EACH ROW EXECUTE FUNCTION dbo.proteger_composicion_programa();

-- Trigger: programas proteger_configuracion

CREATE TRIGGER proteger_configuracion BEFORE UPDATE ON dbo.programas FOR EACH ROW EXECUTE FUNCTION dbo.proteger_configuracion_programa();

-- Trigger: instrumento_items proteger_items

CREATE TRIGGER proteger_items BEFORE INSERT OR DELETE OR UPDATE ON dbo.instrumento_items FOR EACH ROW EXECUTE FUNCTION dbo.proteger_contenido();

-- Trigger: instrumento_opciones_respuesta proteger_opciones

CREATE TRIGGER proteger_opciones BEFORE INSERT OR DELETE OR UPDATE ON dbo.instrumento_opciones_respuesta FOR EACH ROW EXECUTE FUNCTION dbo.proteger_contenido();

-- Trigger: instrumento_versiones proteger_version

CREATE TRIGGER proteger_version BEFORE DELETE OR UPDATE ON dbo.instrumento_versiones FOR EACH ROW EXECUTE FUNCTION dbo.proteger_version();

-- Trigger: asistencias validar_asistencia

CREATE TRIGGER validar_asistencia BEFORE INSERT OR UPDATE ON dbo.asistencias FOR EACH ROW EXECUTE FUNCTION dbo.validar_asistencia();

-- Trigger: asignaciones validar_inscripcion_programa

CREATE TRIGGER validar_inscripcion_programa BEFORE INSERT OR UPDATE ON dbo.asignaciones FOR EACH ROW EXECUTE FUNCTION dbo.validar_inscripcion_programa();

-- Trigger: resultados_evaluacion validar_resultado

CREATE TRIGGER validar_resultado BEFORE INSERT OR UPDATE ON dbo.resultados_evaluacion FOR EACH ROW EXECUTE FUNCTION dbo.validar_resultado();

-- Trigger: sesiones validar_sesion

CREATE TRIGGER validar_sesion BEFORE INSERT OR UPDATE ON dbo.sesiones FOR EACH ROW EXECUTE FUNCTION dbo.validar_sesion();
