-- Actualización de contenido proporcionado por el responsable del proyecto, 30/11/2026.
-- OLTP únicamente. No altera el esquema, las versiones publicadas ni resultados históricos.
BEGIN;
-- Impide envíos/borradores concurrentes mientras se decide qué parejas siguen sin iniciar.
LOCK TABLE dbo.oportunidades_evaluacion, dbo.resultados_evaluacion,
    dbo.respuestas_borrador, dbo.instrumento_versiones IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE contenido_20261130 (
    codigo text, numero smallint, texto text, inversa smallint,
    PRIMARY KEY(codigo, numero)
) ON COMMIT DROP;
INSERT INTO contenido_20261130 VALUES
('PSS-10',1,'En el último mes, ¿con qué frecuencia ha estado afectado por algo que ha ocurrido inesperadamente?',0),
('PSS-10',2,'En el último mes, ¿con qué frecuencia se ha sentido incapaz de controlar las cosas importantes en su vida?',0),
('PSS-10',3,'En el último mes, ¿con qué frecuencia se ha sentido nervioso o estresado?',0),
('PSS-10',4,'En el último mes, ¿con qué frecuencia ha estado seguro sobre su capacidad para manejar sus problemas personales?',1),
('PSS-10',5,'En el último mes, ¿con qué frecuencia ha sentido que las cosas le van bien?',1),
('PSS-10',6,'En el último mes, ¿con qué frecuencia ha sentido que no podía afrontar todas las cosas que tenía que hacer?',0),
('PSS-10',7,'En el último mes, ¿con qué frecuencia ha podido controlar las dificultades de su vida?',1),
('PSS-10',8,'En el último mes, ¿con qué frecuencia ha sentido al control de todo?',1),
('PSS-10',9,'En el último mes, ¿con qué frecuencia ha estado enfadado porque las cosas que le han ocurrido estaban fuera de su control?',0),
('PSS-10',10,'En el último mes, ¿con qué frecuencia ha sentido que las dificultades se acumulan tanto que no puede superarlas?',0),
('PCL-5',1,'Recuerdos repetitivos, perturbadores e indeseados de la experiencia estresante',0),
('PCL-5',2,'Sueños repetitivos y perturbadores sobre la experiencia estresante',0),
('PCL-5',3,'Sentir o actuar de repente como si la experiencia estresante estuviera ocurriendo realmente de nuevo (como si estuviera realmente allí reviviéndola)',0),
('PCL-5',4,'Sentirse muy alterado cuando algo le recordó la experiencia estresante',0),
('PCL-5',5,'Tener reacciones físicas fuertes cuando algo le recordó la experiencia estresante (por ejemplo, palpitaciones, dificultad para respirar, sudoración)',0),
('PCL-5',6,'Evitar recuerdos, pensamientos o sentimientos relacionados con la experiencia estresante',0),
('PCL-5',7,'Evitar recordatorios externos de la experiencia estresante (por ejemplo, personas, lugares, conversaciones, actividades, objetos o situaciones)',0),
('PCL-5',8,'Problemas para recordar partes importantes de la experiencia estresante',0),
('PCL-5',9,'Tener creencias negativas fuertes sobre usted mismo, otras personas o el mundo (por ejemplo, tener pensamientos como: soy malo, hay algo muy mal en mí, no se puede confiar en nadie, el mundo es completamente peligroso)',0),
('PCL-5',10,'Culparse a sí mismo o a alguien más por la experiencia estresante o por lo que pasó después de ella',0),
('PCL-5',11,'Tener sentimientos negativos fuertes como miedo, horror, enfado, culpa o vergüenza',0),
('PCL-5',12,'Pérdida de interés en actividades que solía disfrutar',0),
('PCL-5',13,'Sentirse distante o aislado de otras personas',0),
('PCL-5',14,'Problemas para experimentar sentimientos positivos (por ejemplo, ser incapaz de sentir felicidad o tener sentimientos amorosos por personas cercanas a usted)',0),
('PCL-5',15,'Comportamiento irritable, arrebatos de furia o actuar agresivamente',0),
('PCL-5',16,'Correr demasiados riesgos o hacer cosas que podrían causarle daño',0),
('PCL-5',17,'Estar "súper alerta", vigilante o en guardia',0),
('PCL-5',18,'Sentirse sobresaltado o asustarse fácilmente',0),
('PCL-5',19,'Tener dificultad para concentrarse',0),
('PCL-5',20,'Problemas para quedarse o permanecer dormido',0);

DO $$
DECLARE inst record; vid bigint; esperados integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM dbo.cat_instrumentos WHERE codigo_instrumento='PSS-10')
     OR NOT EXISTS(SELECT 1 FROM dbo.cat_instrumentos WHERE codigo_instrumento='PCL-5') THEN
    RAISE EXCEPTION 'Faltan los catálogos PSS-10/PCL-5. Esta migración no inicializa ni repuebla datos.';
  END IF;
  FOR inst IN SELECT id_instrumento, codigo_instrumento FROM dbo.cat_instrumentos
      WHERE codigo_instrumento IN ('PSS-10','PCL-5') LOOP
    esperados := CASE WHEN inst.codigo_instrumento='PSS-10' THEN 10 ELSE 20 END;
    SELECT id_version_instrumento INTO vid FROM dbo.instrumento_versiones
      WHERE id_instrumento=inst.id_instrumento AND numero_version='MMET-ES-2026-11-30' AND idioma='es';
    IF vid IS NULL THEN
      INSERT INTO dbo.instrumento_versiones(id_instrumento,numero_version,idioma,periodo_referencia,
          instrucciones,texto_periodo,fuente,estado_contenido,condiciones_uso)
      VALUES(inst.id_instrumento,'MMET-ES-2026-11-30','es','Último mes',
        CASE WHEN inst.codigo_instrumento='PSS-10' THEN
          'En esta escala las preguntas se refieren a sentimientos y pensamientos durante el último mes. Indique cómo se ha sentido o pensado en cada situación seleccionando una respuesta por pregunta.'
        ELSE 'Teniendo en mente su Evento Índice (su peor evento), responda cuánto le molestaron los siguientes problemas durante el último mes. Mantenga el mismo evento para la evaluación inicial y final. El puntaje no constituye un diagnóstico clínico.' END,
        CASE WHEN inst.codigo_instrumento='PSS-10' THEN 'Seleccione la frecuencia correspondiente en cada pregunta.'
        ELSE 'En el último mes, ¿cuánto le molestaron los siguientes problemas?' END,
        'Textos facilitados por el responsable de MMET_BI el 30/11/2026. PSS-10: referencias aportadas Cohen & Williamson (1988) y Remor (2006). PCL-5: redacción aportada por el responsable.',
        'BORRADOR',
        'Versión de contenido del proyecto; no acredita una nueva validación psicométrica ni autorización de uso. PSS-10: inversión 4,5,7,8; rango 0-40. PCL-5: puntuación directa; rango 0-80; sin diagnóstico.')
      RETURNING id_version_instrumento INTO vid;
      INSERT INTO dbo.instrumento_items(id_version_instrumento,numero_item,texto_item,puntuacion_inversa)
        SELECT vid,numero,texto,inversa FROM contenido_20261130 WHERE codigo=inst.codigo_instrumento ORDER BY numero;
      INSERT INTO dbo.instrumento_opciones_respuesta(id_version_instrumento,valor,etiqueta)
        SELECT vid,n,CASE WHEN inst.codigo_instrumento='PSS-10'
          THEN (ARRAY['Nunca','Casi nunca','De vez en cuando','A menudo','Muy a menudo'])[n+1]
          ELSE (ARRAY['En absoluto','Un poco','Moderadamente','Bastante','Extremadamente'])[n+1] END
        FROM generate_series(0,4) n;
      UPDATE dbo.instrumento_versiones SET estado_contenido='PUBLICADO' WHERE id_version_instrumento=vid;
    END IF;
    -- Reejecución segura: un identificador ya existente debe tener el mismo contenido completo.
    IF (SELECT estado_contenido FROM dbo.instrumento_versiones WHERE id_version_instrumento=vid) <> 'PUBLICADO'
       OR (SELECT count(*) FROM dbo.instrumento_items WHERE id_version_instrumento=vid) <> esperados
       OR EXISTS(SELECT 1 FROM contenido_20261130 c LEFT JOIN dbo.instrumento_items it
          ON it.id_version_instrumento=vid AND it.numero_item=c.numero
          WHERE c.codigo=inst.codigo_instrumento AND (it.texto_item IS DISTINCT FROM c.texto OR it.puntuacion_inversa IS DISTINCT FROM c.inversa))
       OR (SELECT count(*) FROM dbo.instrumento_opciones_respuesta WHERE id_version_instrumento=vid) <> 5
       OR EXISTS(SELECT 1 FROM generate_series(0,4) n LEFT JOIN dbo.instrumento_opciones_respuesta o
          ON o.id_version_instrumento=vid AND o.valor=n
          WHERE o.etiqueta IS DISTINCT FROM CASE WHEN inst.codigo_instrumento='PSS-10'
            THEN (ARRAY['Nunca','Casi nunca','De vez en cuando','A menudo','Muy a menudo'])[n+1]
            ELSE (ARRAY['En absoluto','Un poco','Moderadamente','Bastante','Extremadamente'])[n+1] END) THEN
      RAISE EXCEPTION 'Contenido inesperado para versión MMET-ES-2026-11-30, instrumento %', inst.id_instrumento;
    END IF;
  END LOOP;
END $$;

-- Solo parejas completas sin ningún resultado (incluido histórico) ni borrador.
-- Si la inicial ya empezó, la final conserva su versión: evita perder compatibilidad en el DM.
WITH parejas_sin_iniciar AS (
  SELECT op.id_asignacion,op.id_estudiante,op.id_programa,op.id_instrumento,op.id_evento_indice
  FROM dbo.oportunidades_evaluacion op
  WHERE op.codigo_instrumento IN ('PSS-10','PCL-5') AND op.aplicable=1
  GROUP BY op.id_asignacion,op.id_estudiante,op.id_programa,op.id_instrumento,op.id_evento_indice
  HAVING count(*)=2 AND count(*) FILTER(WHERE op.momento='INICIAL')=1
      AND count(*) FILTER(WHERE op.momento='FINAL')=1
      AND bool_and(NOT EXISTS(SELECT 1 FROM dbo.resultados_evaluacion r WHERE r.id_oportunidad=op.id_oportunidad))
      AND bool_and(NOT EXISTS(SELECT 1 FROM dbo.respuestas_borrador b WHERE b.id_oportunidad=op.id_oportunidad))
)
UPDATE dbo.oportunidades_evaluacion op SET id_version_instrumento=v.id_version_instrumento
FROM parejas_sin_iniciar p,dbo.instrumento_versiones v
WHERE op.id_asignacion=p.id_asignacion AND op.id_estudiante=p.id_estudiante AND op.id_programa=p.id_programa
  AND op.id_instrumento=p.id_instrumento AND op.id_evento_indice IS NOT DISTINCT FROM p.id_evento_indice
  AND op.aplicable=1 AND v.id_instrumento=op.id_instrumento
  AND v.numero_version='MMET-ES-2026-11-30' AND v.idioma='es'
  AND op.id_version_instrumento IS DISTINCT FROM v.id_version_instrumento;
COMMIT;
