import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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
    await this.exigirAreaInterna(this.prisma, areaId);
    const trabajadores = await this.prisma.trabajador.findMany({
      where: { areaInternaId: areaId },
      include: incluirTrabajador,
      orderBy: [{ apellidoPaterno: 'asc' }, { apellidoMaterno: 'asc' }, { nombres: 'asc' }],
    });
    return trabajadores.map(aDto);
  }

  async asignar(areaId: number, trabajadorIds: string[], actor: SesionActiva, cliente: DatosCliente): Promise<InternalAreaWorkerDto[]> {
    const elegidos = [...new Set(trabajadorIds)];
    await this.prisma.$transaction(async (transaccion) => {
      await this.exigirAreaInterna(transaccion, areaId);
      const antes = await transaccion.trabajador.findMany({ where: { areaInternaId: areaId }, select: { id: true } });
      const yaAsignados = new Set(antes.map((trabajador) => trabajador.id));
      const nuevos = elegidos.filter((id) => !yaAsignados.has(id));
      const existentes = await transaccion.trabajador.count({ where: { id: { in: nuevos } } });
      if (existentes !== nuevos.length) {
        throw new BadRequestException('Algún trabajador elegido no existe');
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

  async exigirEliminable(id: number): Promise<void> {
    const area = await this.prisma.area.findUnique({
      where: { id },
      include: {
        ...incluirArea,
        _count: { select: { ...incluirArea._count.select, usuariosArchivo: true, notificacionesArchivo: true } },
      },
    });
    if (area === null) {
      throw new NotFoundException('El área no existe');
    }
    if (!aAreaDto(area).interna) {
      throw new BadRequestException('Aquí solo se eliminan áreas internas que ningún contrato ni movimiento usa');
    }
    const { trabajadoresInternos, usuariosArchivo, notificacionesArchivo } = area._count;
    const usos = [
      trabajadoresInternos > 0 ? `${trabajadoresInternos} ${trabajadoresInternos === 1 ? 'trabajador asignado' : 'trabajadores asignados'}` : null,
      usuariosArchivo > 0 ? `${usuariosArchivo} ${usuariosArchivo === 1 ? 'cuenta en Accesos' : 'cuentas en Accesos'}` : null,
      notificacionesArchivo > 0
        ? `${notificacionesArchivo} ${notificacionesArchivo === 1 ? 'resolución notificada' : 'resoluciones notificadas'}`
        : null,
    ].filter((uso) => uso !== null);
    if (usos.length > 0) {
      throw new ConflictException(`No se puede eliminar «${area.nombre}» porque tiene ${usos.join(', ')}.`);
    }
  }

  private async exigirAreaInterna(cliente: Cliente, areaId: number): Promise<void> {
    const area = await cliente.area.findUnique({ where: { id: areaId }, select: { tipo: true, activo: true, padre: { select: { tipo: true } } } });
    if (area === null) {
      throw new NotFoundException('El área no existe');
    }
    if (area.tipo !== 'AREA' || (area.padre?.tipo !== 'DIRECCION' && area.padre?.tipo !== 'OFICINA')) {
      throw new BadRequestException('Solo un área interna de una dirección u oficina agrupa trabajadores');
    }
    if (!area.activo) {
      throw new BadRequestException('El área está inactiva');
    }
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
