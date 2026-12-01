import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import type { ProgramaDto } from './programas.controller';
const fields = ['codigo_programa', 'nombre_programa', 'periodo_academico', 'fecha_inicio', 'fecha_cierre', 'ventana_inicial_inicio', 'ventana_inicial_fin', 'ventana_final_inicio', 'ventana_final_fin'] as const;
@Injectable()
export class ProgramasService {
    constructor(private readonly db: DatabaseService) { }
    list() { return this.db.query(`SELECT p.*,NOT dbo.programa_en_uso(p.id_programa) composicion_editable FROM dbo.programas_resumen p ORDER BY p.fecha_inicio,p.id_programa`); }
    async catalog() { return { programas: await this.list(), practicas: await this.db.query('SELECT id_practica,codigo_practica,nombre_practica FROM dbo.cat_practicas WHERE activo=1 ORDER BY id_practica') }; }
    async save(body: ProgramaDto, id?: number) {
        if (!Array.isArray(body.practicas) || !body.practicas.length || body.practicas.length > 4 || new Set(body.practicas).size !== body.practicas.length || body.practicas.some(x => !Number.isInteger(x)))
            throw new BadRequestException('Seleccione entre una y cuatro técnicas distintas.');
        for (const field of fields) {
            if (typeof body[field] !== 'string' || !body[field].trim())
                throw new BadRequestException('Complete ' + field);
        }
        for (const field of fields.filter(f => f.startsWith('fecha_') || f.startsWith('ventana_'))) {
            const value = body[field];
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)
                throw new BadRequestException('Fecha inválida: ' + field);
        }
        if (body.fecha_inicio > body.fecha_cierre || body.ventana_inicial_inicio > body.ventana_inicial_fin || body.ventana_final_inicio > body.ventana_final_fin || body.ventana_inicial_fin > body.ventana_final_inicio)
            throw new BadRequestException('Intervalos de fechas o ventanas incoherentes.');
        const tx = await this.db.beginTransaction();
        try {
            const techniques = await tx.client.query('SELECT id_practica FROM dbo.cat_practicas WHERE activo=1 AND id_practica=ANY($1::smallint[])', [body.practicas]);
            if (techniques.rowCount !== body.practicas.length)
                throw new BadRequestException('Hay técnicas inexistentes o inactivas.');
            if (id) {
                const found = (await tx.client.query('SELECT * FROM dbo.programas WHERE id_programa=$1 FOR UPDATE', [id])).rows[0];
                if (!found)
                    throw new NotFoundException('Programa no encontrado.');
                const previous = (await tx.client.query('SELECT id_practica FROM dbo.programa_practicas WHERE id_programa=$1 ORDER BY id_practica', [id])).rows.map(r => Number(r.id_practica));
                const changed = JSON.stringify(previous) !== JSON.stringify([...body.practicas].sort((a, b) => a - b));
                if (changed && (await tx.client.query('SELECT dbo.programa_en_uso($1) used', [id])).rows[0].used)
                    throw new ConflictException('La composición está bloqueada: cree otro programa.');
                await tx.client.query(`UPDATE dbo.programas SET ${fields.map((f, i) => `${f}=$${i + 1}`).join(',')} WHERE id_programa=$${fields.length + 1}`, [...fields.map(f => body[f].trim()), id]);
                if (changed) {
                    await tx.client.query('DELETE FROM dbo.programa_practicas WHERE id_programa=$1 AND NOT(id_practica=ANY($2::smallint[]))', [id, body.practicas]);
                    await tx.client.query('INSERT INTO dbo.programa_practicas SELECT $1,unnest($2::smallint[]) ON CONFLICT DO NOTHING', [id, body.practicas]);
                }
            }
            else {
                id = Number((await tx.client.query(`INSERT INTO dbo.programas(${fields.join(',')},estado_programa) VALUES(${fields.map((_, i) => '$' + (i + 1)).join(',')},'PLANIFICADO') RETURNING id_programa`, fields.map(f => body[f].trim()))).rows[0].id_programa);
                await tx.client.query('INSERT INTO dbo.programa_practicas SELECT $1,unnest($2::smallint[])', [id, body.practicas]);
            }
            await tx.commit();
            return (await this.list()).find(p => p.id_programa === id);
        }
        catch (e) {
            await tx.rollback();
            if (e.getStatus)
                throw e;
            if (e.code === '23505')
                throw new ConflictException('Código de programa duplicado.');
            throw new BadRequestException(e.message);
        }
    }
    async state(id: number, state: string) {
        if (!['ACTIVO', 'FINALIZADO', 'CANCELADO'].includes(state))
            throw new BadRequestException('Estado no permitido.');
        try {
            const rows = await this.db.query('UPDATE dbo.programas SET estado_programa=@state WHERE id_programa=@id RETURNING id_programa', { id, state });
            if (!rows.length)
                throw new NotFoundException('Programa no encontrado.');
            return (await this.list()).find(p => p.id_programa === id);
        }
        catch (e) {
            if (e.getStatus)
                throw e;
            throw new BadRequestException(e.message);
        }
    }
}
