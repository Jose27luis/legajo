import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DatosCliente } from '../common/client';
import { nombreTrabajador } from '../common/names';
import type { SesionActiva } from '../common/session';
import { PrismaService } from '../prisma/prisma.service';
import { sinDuplicados } from '../common/unique-violation';
import type { AreaDto, InternalAreaWorkerDto } from './dto/catalog.dto';
import { aAreaDto, incluirArea } from './organization.service';

type Cliente = PrismaService | Prisma.TransactionClient;

const incluirTrabajador = {
  areaInterna: { select: { nombre: true } },
  vinculos: { where: { actual: true }, take: 1, select: { areaId: true, area: { select: { nombre: true } }, cargo: { select: { nombre: true } } } },
} as const satisfies Prisma.TrabajadorInclude;

type TrabajadorConArea = Prisma.TrabajadorGetPayload<{ include: typeof incluirTrabajador }>;

@Injectable()
export class InternalAreasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditService,
  ) {}

  async trabajadores(areaId: number): Promise<InternalAreaWorkerDto[]> {
    const superiores = await this.exigirAreaInterna(this.prisma, areaId);
    const trabajadores = await this.prisma.trabajador.findMany({
      where: {
        OR: [{ estado: 'ACTIVO', vinculos: { some: { actual: true, areaId: { in: superiores } } } }, { areaInternaId: areaId }],
      },
      include: incluirTrabajador,
      orderBy: [{ apellidoPaterno: 'asc' }, { apellidoMaterno: 'asc' }, { nombres: 'asc' }],
    });
    return trabajadores.map(aDto);
  }

  async asignar(areaId: number, trabajadorIds: string[], actor: SesionActiva, cliente: DatosCliente): Promise<InternalAreaWorkerDto[]> {
    const elegidos = [...new Set(trabajadorIds)];
    await this.prisma.$transaction(async (transaccion) => {
      const superiores = await this.exigirAreaInterna(transaccion, areaId);
      const antes = await transaccion.trabajador.findMany({ where: { areaInternaId: areaId }, select: { id: true } });
      const yaAsignados = new Set(antes.map((trabajador) => trabajador.id));
      const nuevos = elegidos.filter((id) => !yaAsignados.has(id));
      const validos = await transaccion.trabajador.count({
        where: { id: { in: nuevos }, estado: 'ACTIVO', vinculos: { some: { actual: true, areaId: { in: superiores } } } },
      });
      if (validos !== nuevos.length) {
        throw new BadRequestException('Solo se asignan trabajadores activos de la oficina o dirección a la que pertenece el área');
      }
      await transaccion.trabajador.updateMany({ where: { areaInternaId: areaId, id: { notIn: elegidos } }, data: { areaInternaId: null } });
      await transaccion.trabajador.updateMany({ where: { id: { in: nuevos } }, data: { areaInternaId: areaId } });
      await this.auditoria.registrar(
        {
          accion: 'AREA_INTERNA_ASIGNAR',
          entidad: 'area',
          entidadId: String(areaId),
          usuarioId: actor.usuarioId,
          cliente,
          detalle: { antes: [...yaAsignados].sort(), despues: [...elegidos].sort() },
        },
        transaccion,
      );
    });
    return this.trabajadores(areaId);
  }

  async asignarTrabajador(trabajadorId: string, areaId: number | null, actor: SesionActiva, cliente: DatosCliente): Promise<void> {
    await this.prisma.$transaction(async (transaccion) => {
      const trabajador = await transaccion.trabajador.findUnique({ where: { id: trabajadorId }, include: incluirTrabajador });
      if (trabajador === null) {
        throw new NotFoundException('El trabajador no existe');
      }
      if (areaId !== null) {
        const superiores = await this.exigirAreaInterna(transaccion, areaId);
        const vinculo = trabajador.vinculos.at(0);
        if (vinculo === undefined || !superiores.includes(vinculo.areaId)) {
          throw new BadRequestException('El área interna debe pertenecer a la oficina o dirección de su vínculo actual');
        }
      }
      if (trabajador.areaInternaId === areaId) {
        return;
      }
      await transaccion.trabajador.update({ where: { id: trabajadorId }, data: { areaInternaId: areaId } });
      await this.auditoria.registrar(
        {
          accion: 'AREA_INTERNA_ASIGNAR',
          entidad: 'trabajador',
          entidadId: trabajadorId,
          trabajadorId,
          usuarioId: actor.usuarioId,
          cliente,
          detalle: { antes: trabajador.areaInternaId, despues: areaId },
        },
        transaccion,
      );
    });
  }

  async exigirOficina(id: number): Promise<void> {
    const oficina = await this.prisma.area.findUnique({ where: { id }, select: { tipo: true, activo: true } });
    if (oficina === null || !oficina.activo || (oficina.tipo !== 'DIRECCION' && oficina.tipo !== 'OFICINA')) {
      throw new BadRequestException('Las áreas internas se crean dentro de una dirección u oficina activa');
    }
  }

  async exigirResponsable(id: string | null): Promise<void> {
    if (id === null) {
      return;
    }
    const trabajador = await this.prisma.trabajador.findUnique({ where: { id }, select: { estado: true } });
    if (trabajador === null || trabajador.estado !== 'ACTIVO') {
      throw new BadRequestException('El responsable debe ser un trabajador activo del padrón');
    }
  }

  async editarAreaInterna(id: number, nombre: string, responsableId: string | null, actor: SesionActiva, cliente: DatosCliente): Promise<AreaDto> {
    const actual = await this.prisma.area.findUnique({ where: { id }, select: { tipo: true, padre: { select: { tipo: true } } } });
    if (actual === null) {
      throw new NotFoundException('El área no existe');
    }
    if (actual.tipo !== 'AREA' || (actual.padre?.tipo !== 'DIRECCION' && actual.padre?.tipo !== 'OFICINA')) {
      throw new BadRequestException('Aquí solo se editan las áreas internas de una dirección u oficina');
    }
    await this.exigirResponsable(responsableId);
    const actualizada = await sinDuplicados(
      () =>
        this.prisma.$transaction(async (transaccion) => {
          const area = await transaccion.area.update({ where: { id }, data: { nombre, responsableId }, include: incluirArea });
          await this.auditoria.registrar(
            {
              accion: 'CATALOGO_EDITAR',
              entidad: 'area',
              entidadId: String(id),
              usuarioId: actor.usuarioId,
              cliente,
              detalle: { nombre, responsableId },
            },
            transaccion,
          );
          return area;
        }),
      'Ya existe un área con ese nombre en la misma dependencia',
    );
    return aAreaDto(actualizada);
  }

  private async exigirAreaInterna(cliente: Cliente, areaId: number): Promise<number[]> {
    const area = await cliente.area.findUnique({ where: { id: areaId }, select: { padreId: true, activo: true } });
    if (area === null) {
      throw new NotFoundException('El área no existe');
    }
    if (area.padreId === null) {
      throw new BadRequestException('Solo un área que depende de una oficina o dirección agrupa trabajadores');
    }
    if (!area.activo) {
      throw new BadRequestException('El área está inactiva');
    }
    const filas = await cliente.$queryRaw<Array<{ id: number }>>`
      WITH RECURSIVE superiores AS (
        SELECT padre_id AS id FROM area WHERE id = ${areaId}
        UNION
        SELECT a.padre_id FROM area a JOIN superiores s ON a.id = s.id WHERE a.padre_id IS NOT NULL
      )
      SELECT id FROM superiores WHERE id IS NOT NULL`;
    return filas.map((fila) => fila.id);
  }
}

function aDto(trabajador: TrabajadorConArea): InternalAreaWorkerDto {
  const vinculo = trabajador.vinculos.at(0);
  return {
    id: trabajador.id,
    nombre: nombreTrabajador(trabajador),
    numeroDoc: trabajador.numeroDoc,
    cargo: vinculo?.cargo.nombre ?? null,
    area: vinculo?.area.nombre ?? 'Sin vínculo vigente',
    areaInternaId: trabajador.areaInternaId,
    areaInterna: trabajador.areaInterna?.nombre ?? null,
  };
}
