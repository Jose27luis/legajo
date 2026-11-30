import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { leerDatosGuardados } from '../catalogs/section-fields';
import type { DatosCliente } from '../common/client';
import { aTextoOpcional, hoyEnLima } from '../common/dates';
import { nombreTrabajador } from '../common/names';
import type { SesionActiva } from '../common/session';
import { enviarLibro, type CeldaValor } from '../common/xlsx-stream';
import { filtroVisibilidad } from '../documents/document.mapper';
import type { AssignmentDto, HeadshipsDto, SituacionAsignacion } from './dto/headship.dto';
import { CARGOS_JEFATURA, CODIGO_DESIGNACION, leerDesignacion, type Designacion } from './headship-rules';

@Injectable()
export class HeadshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditService,
  ) {}

  async exportar(sesion: SesionActiva, cliente: DatosCliente, respuesta: Response): Promise<void> {
    const { eess, microredes } = await this.listar(sesion);
    await this.auditoria.registrar({
      accion: 'REPORTE_EXPORTAR',
      entidad: 'reporte',
      entidadId: 'jefaturas',
      usuarioId: sesion.usuarioId,
      cliente,
      detalle: { reporte: 'jefaturas' },
    });
    const fila = (cargo: string, sede: string, microred: string | null, actual: AssignmentDto | null, designaciones: number): CeldaValor[] => [
      cargo,
      sede,
      microred,
      actual === null ? 'Sin registro' : 'Vigente',
      actual?.nombre ?? null,
      actual?.documentoIdentidad ?? null,
      actual?.tipoAccion ?? null,
      actual?.desde ?? null,
      actual?.hasta ?? null,
      actual?.numero ?? null,
      designaciones,
    ];
    await enviarLibro(respuesta, {
      nombreArchivo: `jefaturas_${hoyEnLima()}`,
      hoja: 'Jefaturas',
      titulo: 'Jefes de EESS y gerentes de microred',
      descripcion: `Designaciones 0704 registradas en la Sección 07 del legajo, al ${hoyEnLima()}`,
      columnas: [
        { titulo: 'Cargo', ancho: 22 },
        { titulo: 'Establecimiento o microred', ancho: 38 },
        { titulo: 'Microred', ancho: 28 },
        { titulo: 'Estado', ancho: 14, tipo: 'estado' },
        { titulo: 'Jefe o gerente vigente', ancho: 38 },
        { titulo: 'Documento de identidad', ancho: 20 },
        { titulo: 'Tipo de acción', ancho: 20 },
        { titulo: 'Desde', ancho: 12, tipo: 'fecha' },
        { titulo: 'Hasta', ancho: 12, tipo: 'fecha' },
        { titulo: 'Resolución', ancho: 22 },
        { titulo: 'Designaciones', ancho: 14, tipo: 'numero' },
      ],
      filas: [
        ...microredes.map((item) => fila('Gerente de microred', item.nombre, item.nombre, item.actual, item.historial.length)),
        ...eess.map((item) => fila('Jefe de EESS', item.nombre, item.microred, item.actual, item.historial.length)),
      ],
    });
  }

  async listar(sesion: SesionActiva): Promise<HeadshipsDto> {
    const [establecimientos, microredes, personal, designaciones] = await Promise.all([
      this.prisma.area.findMany({ where: { tipo: 'EESS', activo: true }, include: { padre: true }, orderBy: { nombre: 'asc' } }),
      this.prisma.area.findMany({ where: { tipo: 'MICRORED' }, orderBy: { nombre: 'asc' } }),
      this.prisma.vinculo.groupBy({ by: ['areaId'], where: { actual: true, trabajador: { estado: 'ACTIVO' } }, _count: { _all: true } }),
      this.prisma.documento.findMany({
        where: {
          AND: [
            filtroVisibilidad(sesion),
            {
              tipoDocumento: { codigo: CODIGO_DESIGNACION },
              estado: { not: 'ANULADO' },
              OR: CARGOS_JEFATURA.map((cargo) => ({ datos: { path: ['cargoAsignado'], equals: cargo } })),
            },
          ],
        },
        include: { trabajador: true },
      }),
    ]);
    const hoy = hoyEnLima();
    const porArea = new Map<number, AssignmentDto[]>();
    for (const documento of designaciones) {
      const datos = leerDatosGuardados(documento.datos);
      const designacion = leerDesignacion(datos);
      if (designacion === null) {
        continue;
      }
      const { trabajador } = documento;
      const tipoAccion = datos['tipoAccion'];
      const asignacion: AssignmentDto = {
        documentoId: documento.id,
        trabajadorId: trabajador.id,
        nombre: nombreTrabajador(trabajador),
        documentoIdentidad: `${trabajador.tipoDocIdentidad} ${trabajador.numeroDoc}`,
        trabajadorActivo: trabajador.estado === 'ACTIVO',
        tipoAccion: typeof tipoAccion === 'string' ? tipoAccion : null,
        numero: documento.numero,
        fechaEmision: aTextoOpcional(documento.fechaEmision),
        desde: designacion.desde,
        hasta: designacion.hasta,
        situacion: situacion(designacion, trabajador.estado === 'ACTIVO', hoy),
        disponible: documento.estado === 'DISPONIBLE',
      };
      porArea.set(designacion.areaId, [...(porArea.get(designacion.areaId) ?? []), asignacion]);
    }
    const historialDe = (areaId: number) => (porArea.get(areaId) ?? []).sort(masReciente);
    const actualDe = (historial: AssignmentDto[]) => historial.find((item) => item.situacion === 'VIGENTE' && item.disponible) ?? null;
    const personalPorArea = new Map(personal.map((fila) => [fila.areaId, fila._count._all]));
    const eessPorMicrored = new Map<number, number>();
    for (const establecimiento of establecimientos) {
      if (establecimiento.padre?.tipo === 'MICRORED') {
        eessPorMicrored.set(establecimiento.padre.id, (eessPorMicrored.get(establecimiento.padre.id) ?? 0) + 1);
      }
    }
    return {
      eess: establecimientos.map((establecimiento) => {
        const historial = historialDe(establecimiento.id);
        const microred = establecimiento.padre?.tipo === 'MICRORED' ? establecimiento.padre : null;
        return {
          id: establecimiento.id,
          nombre: establecimiento.nombre,
          microredId: microred?.id ?? null,
          microred: microred?.nombre ?? null,
          personal: personalPorArea.get(establecimiento.id) ?? 0,
          actual: actualDe(historial),
          historial,
        };
      }),
      microredes: microredes.map((microred) => {
        const historial = historialDe(microred.id);
        return {
          id: microred.id,
          nombre: microred.nombre,
          activo: microred.activo,
          eess: eessPorMicrored.get(microred.id) ?? 0,
          actual: actualDe(historial),
          historial,
        };
      }),
    };
  }
}

function situacion(designacion: Pick<Designacion, 'desde' | 'hasta'>, trabajadorActivo: boolean, hoy: string): SituacionAsignacion {
  if (designacion.desde !== null && designacion.desde > hoy) {
    return 'PROXIMA';
  }
  if ((designacion.hasta !== null && designacion.hasta < hoy) || !trabajadorActivo) {
    return 'CONCLUIDA';
  }
  return 'VIGENTE';
}

function masReciente(a: AssignmentDto, b: AssignmentDto): number {
  return (b.desde ?? b.fechaEmision ?? '').localeCompare(a.desde ?? a.fechaEmision ?? '');
}
