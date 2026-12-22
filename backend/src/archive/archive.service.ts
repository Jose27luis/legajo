import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { DatosCliente } from '../common/client';
import type { SesionActiva } from '../common/session';
import { normalizarBusqueda } from '../common/dates';
import { nombreTrabajador } from '../common/names';
import { DocumentQueueService } from '../documents/document-queue.service';
import { UploadServerService } from '../documents/upload-server.service';
import {
  CATEGORIAS_ARCHIVO,
  CATEGORIAS_CON_CLASE,
  type ArchiveWorkersQueryDto,
  type CreateArchiveDocumentDto,
  type ReplaceArchivePdfDto,
  type SaveArchiveDocumentDto,
  type TipoUsuarioArchivo,
  type TrackingInputDto,
  type VoidArchiveDocumentDto,
} from './dto/archive-input.dto';
import type {
  ArchiveDocumentDto,
  ArchiveOverviewDto,
  ArchivePersonDto,
  ArchiveTrackingDto,
  ArchiveWorkerDto,
  ArchiveWorkerSummaryDto,
} from './dto/archive.dto';
import {
  esDueno,
  puedeModificar,
  puedeSubir,
  puedeVer,
  tieneAccesoAlArchivo,
  veReservados,
  veTodo,
  type UbicacionTrabajador,
} from './archive-scope';

const LIMITE_TRABAJADORES = 100;
const LIMITE_PERSONAS = 50;

const incluirArchivo = {
  archivoActual: { select: { version: true, paginas: true, ruta: true } },
  notificaciones: { select: { areaId: true, notificadaEn: true, area: { select: { nombre: true } } }, orderBy: { area: { nombre: 'asc' } } },
  creadoPor: { select: { nombreCompleto: true } },
  modificadoPor: { select: { nombreCompleto: true } },
} as const satisfies Prisma.ArchivoDocumentoInclude;

const incluirTrabajador = {
  vinculos: {
    where: { actual: true },
    take: 1,
    select: {
      areaId: true,
      cargo: { select: { nombre: true } },
      area: { select: { nombre: true, padre: { select: { nombre: true } } } },
    },
  },
  areaInterna: { select: { nombre: true } },
  usuario: { select: { activo: true, moduloArchivo: true, rolArchivo: true } },
} as const satisfies Prisma.TrabajadorInclude;

function filtroNombre(texto: string): Prisma.TrabajadorWhereInput {
  const palabras = normalizarBusqueda(texto)
    .split(/[\s,]+/)
    .filter((palabra) => palabra !== '');
  return { AND: palabras.map((palabra) => ({ nombreBusqueda: { contains: palabra } })) };
}

function filtroTipoUsuario(tipo: TipoUsuarioArchivo | null): Prisma.TrabajadorWhereInput {
  if (tipo === null) {
    return {};
  }
  if (tipo === 'SIN_ACCESO') {
    return { OR: [{ usuario: { is: null } }, { usuario: { is: { OR: [{ activo: false }, { moduloArchivo: false }] } } }] };
  }
  return { usuario: { is: { activo: true, moduloArchivo: true, rolArchivo: tipo } } };
}

function ubicacionDe(trabajador: { areaInternaId: number | null; vinculos: Array<{ areaId: number }> }): UbicacionTrabajador {
  return { areaVinculo: trabajador.vinculos[0]?.areaId ?? null, areaInterna: trabajador.areaInternaId };
}

const seleccionUbicacion = {
  areaInternaId: true,
  vinculos: { where: { actual: true }, take: 1, select: { areaId: true } },
} as const satisfies Prisma.TrabajadorSelect;

type DocumentoArchivo = Prisma.ArchivoDocumentoGetPayload<{ include: typeof incluirArchivo }>;
type TrabajadorConVinculo = Prisma.TrabajadorGetPayload<{ include: typeof incluirTrabajador }>;

interface DatosNormalizados {
  categoria: SaveArchiveDocumentDto['categoria'];
  procedencia: SaveArchiveDocumentDto['procedencia'];
  clase: SaveArchiveDocumentDto['clase'];
  numero: string;
  fechaEmision: Date;
  asunto: string;
  referencia: string | null;
  remitente: string;
  destinatario: string;
  meta: string | null;
  monto: Prisma.Decimal | null;
  tipoResolucion: SaveArchiveDocumentDto['tipoResolucion'];
  observaciones: string | null;
  reservado: boolean;
}

export interface PdfParaEntregar {
  ruta: string;
  nombre: string;
}

@Injectable()
export class ArchiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditService,
    private readonly cola: DocumentQueueService,
    private readonly subidas: UploadServerService,
  ) {}

  async trabajadores(consulta: ArchiveWorkersQueryDto, sesion: SesionActiva): Promise<ArchiveWorkerSummaryDto[]> {
    this.exigirAcceso(sesion);
    const texto = consulta.q?.trim() ?? '';
    const filtroEstado: Prisma.TrabajadorWhereInput = consulta.estado === null ? {} : { estado: consulta.estado };
    const filtroTexto: Prisma.TrabajadorWhereInput =
      texto === ''
        ? {}
        : {
            OR: [
              { numeroDoc: { contains: texto } },
              filtroNombre(texto),
            ],
          };
    const unidad = sesion.rolArchivo === 'TRABAJADOR' ? sesion.unidadPropia : null;
    const alcance: Prisma.TrabajadorWhereInput = veTodo(sesion)
      ? {}
      : {
          OR: [
            ...(sesion.trabajadorId === null ? [] : [{ id: sesion.trabajadorId }]),
            { vinculos: { some: { actual: true, areaId: { in: sesion.areasArchivo } } } },
            { areaInternaId: { in: sesion.areasArchivo } },
            ...(unidad === null ? [] : [{ areaInternaId: unidad }, { areaInternaId: null, vinculos: { some: { actual: true, areaId: unidad } } }]),
          ],
        };
    if (veTodo(sesion) && texto === '' && consulta.tipoUsuario === null) {
      return [];
    }
    const filtroReservados: Prisma.ArchivoDocumentoWhereInput =
      veTodo(sesion) || unidad === null
        ? {}
        : {
            OR: [
              { reservado: false },
              { creadoPorId: sesion.usuarioId },
              ...(sesion.trabajadorId === null ? [] : [{ trabajadorId: sesion.trabajadorId }]),
            ],
          };
    const trabajadores = await this.prisma.trabajador.findMany({
      where: { AND: [alcance, filtroTexto, filtroEstado, filtroTipoUsuario(consulta.tipoUsuario)] },
      include: { ...incluirTrabajador, _count: { select: { archivo: { where: { estado: { not: 'ANULADO' }, ...filtroReservados } } } } },
      orderBy: [{ apellidoPaterno: 'asc' }, { apellidoMaterno: 'asc' }, { nombres: 'asc' }],
      take: LIMITE_TRABAJADORES,
    });
    return trabajadores.map((trabajador) => ({
      ...this.aTrabajadorDto(trabajador),
      documentos: trabajador._count.archivo,
      propio: esDueno(trabajador.id, sesion),
    }));
  }

  async personas(consulta: string | null, sesion: SesionActiva): Promise<ArchivePersonDto[]> {
    if (!sesion.moduloArchivo || sesion.rolArchivo === null || sesion.rolArchivo === 'CONSULTOR') {
      throw new ForbiddenException('No puedes registrar documentos en el archivo');
    }
    const trabajadores = await this.prisma.trabajador.findMany({
      where: filtroNombre(consulta ?? ''),
      select: {
        id: true,
        nombres: true,
        apellidoPaterno: true,
        apellidoMaterno: true,
        estado: true,
        vinculos: {
          where: { actual: true },
          take: 1,
          select: { cargo: { select: { nombre: true } }, area: { select: { nombre: true } } },
        },
      },
      orderBy: [{ estado: 'asc' }, { apellidoPaterno: 'asc' }, { apellidoMaterno: 'asc' }, { nombres: 'asc' }],
      take: LIMITE_PERSONAS,
    });
    return trabajadores.map((trabajador) => ({
      id: trabajador.id,
      nombre: nombreTrabajador(trabajador),
      cargo: trabajador.vinculos[0]?.cargo?.nombre ?? null,
      area: trabajador.vinculos[0]?.area.nombre ?? null,
      estado: trabajador.estado,
    }));
  }

  async resumen(trabajadorId: string, sesion: SesionActiva, cliente: DatosCliente): Promise<ArchiveOverviewDto> {
    const trabajador = await this.cargarTrabajadorVisible(trabajadorId, sesion, cliente);
    const ubicacion = ubicacionDe(trabajador);
    const reservados = veReservados(trabajadorId, ubicacion, sesion);
    const documentos = await this.prisma.archivoDocumento.findMany({
      where: { trabajadorId, ...(reservados ? {} : { OR: [{ reservado: false }, { creadoPorId: sesion.usuarioId }] }) },
      include: incluirArchivo,
      orderBy: [{ fechaEmision: 'desc' }, { creadoEn: 'desc' }],
    });
    const vigentes = documentos.filter((documento) => documento.estado !== 'ANULADO');
    return {
      trabajador: this.aTrabajadorDto(trabajador),
      puedeSubir: puedeSubir(trabajadorId, ubicacion, sesion),
      propio: esDueno(trabajadorId, sesion),
      conteos: CATEGORIAS_ARCHIVO.map((categoria) => ({
        categoria,
        total: vigentes.filter((documento) => documento.categoria === categoria).length,
      })),
      documentos: documentos.map((documento) => this.aDto(documento, sesion)),
    };
  }

  async registrar(
    trabajadorId: string,
    datos: CreateArchiveDocumentDto,
    sesion: SesionActiva,
    cliente: DatosCliente,
  ): Promise<ArchiveDocumentDto> {
    await this.exigirSubir(trabajadorId, sesion);
    const normalizados = this.normalizar(datos);
    const areas = await this.validarAreas(normalizados.categoria === 'RESOLUCION' ? datos.areasNotificadas : []);
    const nombreOriginal = await this.exigirSubida(datos.subidaId, sesion);

    const creado = await this.prisma.$transaction(async (transaccion) => {
      const documento = await transaccion.archivoDocumento.create({
        data: {
          ...normalizados,
          trabajadorId,
          estado: 'PROCESANDO',
          subidaPendiente: datos.subidaId,
          creadoPorId: sesion.usuarioId,
          notificaciones: { create: areas.map((areaId) => ({ areaId })) },
        },
        include: incluirArchivo,
      });
      await this.auditoria.registrar(
        {
          accion: 'ARCHIVO_REGISTRAR',
          entidad: 'archivo_documento',
          entidadId: documento.id,
          trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { ...this.resumenAuditoria(documento), archivo: nombreOriginal },
        },
        transaccion,
      );
      return documento;
    });
    await this.cola.encolarArchivo({ archivoDocumentoId: creado.id, subidaId: datos.subidaId, nombreOriginal, usuarioId: sesion.usuarioId });
    return this.aDto(creado, sesion);
  }

  async editar(id: string, datos: SaveArchiveDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<ArchiveDocumentDto> {
    const actual = await this.cargarGestionable(id, sesion);
    const normalizados = this.normalizar(datos);
    const esResolucion = normalizados.categoria === 'RESOLUCION';
    const areas = await this.validarAreas(esResolucion ? datos.areasNotificadas : []);
    const notificadas = new Map(actual.notificaciones.map((item) => [item.areaId, item.notificadaEn]));

    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      await transaccion.archivoNotificacion.deleteMany({ where: { archivoDocumentoId: id, areaId: { notIn: areas } } });
      await transaccion.archivoNotificacion.createMany({
        data: areas.filter((areaId) => !notificadas.has(areaId)).map((areaId) => ({ archivoDocumentoId: id, areaId })),
        skipDuplicates: true,
      });
      const documento = await transaccion.archivoDocumento.update({
        where: { id },
        data: {
          ...normalizados,
          ...(esResolucion ? {} : { entregadoEn: null, archivadoEn: null, enLegajoEn: null }),
          modificadoPorId: sesion.usuarioId,
          modificadoEn: new Date(),
        },
        include: incluirArchivo,
      });
      await this.auditoria.registrar(
        {
          accion: 'ARCHIVO_EDITAR',
          entidad: 'archivo_documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { antes: this.resumenAuditoria(actual), despues: this.resumenAuditoria(documento) },
        },
        transaccion,
      );
      return documento;
    });
    return this.aDto(actualizado, sesion);
  }

  async seguimiento(id: string, datos: TrackingInputDto, sesion: SesionActiva, cliente: DatosCliente): Promise<ArchiveDocumentDto> {
    const actual = await this.cargarGestionable(id, sesion);
    if (actual.categoria !== 'RESOLUCION') {
      throw new BadRequestException('El seguimiento solo aplica a resoluciones');
    }
    const areas = await this.validarAreas(datos.notificaciones.map((item) => item.areaId));
    if (areas.length !== datos.notificaciones.length) {
      throw new BadRequestException('Hay áreas repetidas en el seguimiento');
    }
    const ahora = new Date();
    const marcar = (marcado: boolean, antes: Date | null) => (marcado ? (antes ?? ahora) : null);
    const previas = new Map(actual.notificaciones.map((item) => [item.areaId, item.notificadaEn]));

    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      await transaccion.archivoNotificacion.deleteMany({ where: { archivoDocumentoId: id } });
      await transaccion.archivoNotificacion.createMany({
        data: datos.notificaciones.map((item) => ({
          archivoDocumentoId: id,
          areaId: item.areaId,
          notificadaEn: marcar(item.notificada, previas.get(item.areaId) ?? null),
        })),
      });
      const documento = await transaccion.archivoDocumento.update({
        where: { id },
        data: {
          entregadoEn: marcar(datos.entregado, actual.entregadoEn),
          archivadoEn: marcar(datos.archivado, actual.archivadoEn),
          enLegajoEn: marcar(datos.enLegajo, actual.enLegajoEn),
          modificadoPorId: sesion.usuarioId,
          modificadoEn: ahora,
        },
        include: incluirArchivo,
      });
      await this.auditoria.registrar(
        {
          accion: 'ARCHIVO_SEGUIMIENTO',
          entidad: 'archivo_documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { antes: this.resumenSeguimiento(actual), despues: this.resumenSeguimiento(documento) },
        },
        transaccion,
      );
      return documento;
    });
    return this.aDto(actualizado, sesion);
  }

  async anular(id: string, datos: VoidArchiveDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<ArchiveDocumentDto> {
    const actual = await this.cargarGestionable(id, sesion);
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const cambiados = await transaccion.archivoDocumento.updateMany({
        where: { id, estado: { not: 'ANULADO' } },
        data: {
          estado: 'ANULADO',
          motivoAnulacion: datos.motivo,
          subidaPendiente: null,
          modificadoPorId: sesion.usuarioId,
          modificadoEn: new Date(),
        },
      });
      if (cambiados.count === 0) {
        throw new ConflictException('El documento ya fue anulado');
      }
      await this.auditoria.registrar(
        {
          accion: 'ARCHIVO_ANULAR',
          entidad: 'archivo_documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { numero: actual.numero, categoria: actual.categoria, motivo: datos.motivo },
        },
        transaccion,
      );
      return transaccion.archivoDocumento.findUniqueOrThrow({ where: { id }, include: incluirArchivo });
    });
    if (actual.subidaPendiente !== null) {
      await this.subidas.almacen.remove(actual.subidaPendiente).catch(() => undefined);
    }
    return this.aDto(actualizado, sesion);
  }

  async reemplazar(id: string, datos: ReplaceArchivePdfDto, sesion: SesionActiva, cliente: DatosCliente): Promise<ArchiveDocumentDto> {
    const actual = await this.cargarGestionable(id, sesion);
    if (actual.estado === 'PROCESANDO') {
      throw new BadRequestException('Espera a que termine de procesarse el PDF anterior');
    }
    const nombreOriginal = await this.exigirSubida(datos.subidaId, sesion);
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const cambiados = await transaccion.archivoDocumento.updateMany({
        where: { id, estado: { in: ['DISPONIBLE', 'ERROR'] } },
        data: { estado: 'PROCESANDO', subidaPendiente: datos.subidaId, detalleError: null, modificadoPorId: sesion.usuarioId, modificadoEn: new Date() },
      });
      if (cambiados.count === 0) {
        throw new ConflictException('El documento cambió mientras lo editabas. Vuelve a abrirlo.');
      }
      await this.auditoria.registrar(
        {
          accion: 'ARCHIVO_REEMPLAZAR',
          entidad: 'archivo_documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { numero: actual.numero, versionAnterior: actual.archivoActual?.version ?? null, archivo: nombreOriginal },
        },
        transaccion,
      );
      return transaccion.archivoDocumento.findUniqueOrThrow({ where: { id }, include: incluirArchivo });
    });
    await this.cola.encolarArchivo({ archivoDocumentoId: id, subidaId: datos.subidaId, nombreOriginal, usuarioId: sesion.usuarioId });
    return this.aDto(actualizado, sesion);
  }

  async pdf(id: string, descarga: boolean, sesion: SesionActiva, cliente: DatosCliente): Promise<PdfParaEntregar> {
    const documento = await this.cargarVisible(id, sesion, cliente);
    if (documento.archivoActual === null) {
      throw new NotFoundException('El documento todavía no tiene un PDF disponible');
    }
    await this.auditoria.registrar({
      accion: descarga ? 'ARCHIVO_DESCARGAR' : 'ARCHIVO_VER',
      entidad: 'archivo_documento',
      entidadId: id,
      trabajadorId: documento.trabajadorId,
      usuarioId: sesion.usuarioId,
      cliente,
      detalle: { version: documento.archivoActual.version },
    });
    const nombre = `${documento.categoria}-${documento.numero}`.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 120);
    return { ruta: documento.archivoActual.ruta, nombre: `${nombre}.pdf` };
  }

  private normalizar(datos: SaveArchiveDocumentDto): DatosNormalizados {
    const conClase = CATEGORIAS_CON_CLASE.includes(datos.categoria);
    const clase = conClase ? datos.clase : null;
    const requerimiento = clase === 'REQUERIMIENTO';
    if (conClase && clase === null) {
      throw new BadRequestException('Indica si es un documento normal o un requerimiento');
    }
    if (requerimiento && (datos.meta === null || datos.monto === null)) {
      throw new BadRequestException('Un requerimiento necesita meta y monto');
    }
    const esResolucion = datos.categoria === 'RESOLUCION';
    if (esResolucion && datos.tipoResolucion === null) {
      throw new BadRequestException('Elige el tipo de resolución');
    }
    const fechaEmision = new Date(`${datos.fechaEmision}T00:00:00.000Z`);
    if (Number.isNaN(fechaEmision.getTime()) || fechaEmision.toISOString().slice(0, 10) !== datos.fechaEmision) {
      throw new BadRequestException('La fecha de emisión no es válida');
    }
    return {
      categoria: datos.categoria,
      procedencia: datos.procedencia,
      clase,
      numero: datos.numero,
      fechaEmision,
      asunto: datos.asunto,
      referencia: datos.referencia,
      remitente: datos.remitente,
      destinatario: datos.destinatario,
      meta: requerimiento ? datos.meta : null,
      monto: requerimiento && datos.monto !== null ? new Prisma.Decimal(datos.monto.toFixed(2)) : null,
      tipoResolucion: esResolucion ? datos.tipoResolucion : null,
      observaciones: datos.observaciones,
      reservado: datos.reservado,
    };
  }

  private async validarAreas(ids: number[]): Promise<number[]> {
    const unicas = [...new Set(ids)];
    if (unicas.length === 0) {
      return [];
    }
    const encontradas = await this.prisma.area.count({ where: { id: { in: unicas } } });
    if (encontradas !== unicas.length) {
      throw new BadRequestException('Alguna de las áreas elegidas no existe');
    }
    return unicas;
  }

  private async exigirSubida(subidaId: string, sesion: SesionActiva): Promise<string> {
    const subida = await this.subidas.obtener(subidaId);
    if (subida === null || subida.metadata?.['usuario'] !== sesion.usuarioId) {
      throw new BadRequestException('No se encontró el archivo subido. Vuelve a seleccionarlo.');
    }
    if (subida.size === undefined || subida.offset !== subida.size) {
      throw new BadRequestException('El archivo todavía no termina de subirse');
    }
    const [enLegajo, enArchivo] = await Promise.all([
      this.prisma.documento.count({ where: { subidaPendiente: subidaId } }),
      this.prisma.archivoDocumento.count({ where: { subidaPendiente: subidaId } }),
    ]);
    if (enLegajo + enArchivo > 0) {
      throw new ConflictException('Ese archivo ya está registrado en un documento');
    }
    return subida.metadata['filename'] ?? 'documento.pdf';
  }

  private exigirAcceso(sesion: SesionActiva): void {
    if (!tieneAccesoAlArchivo(sesion)) {
      throw new ForbiddenException('No tienes acceso al archivo documental');
    }
  }

  private async exigirSubir(trabajadorId: string, sesion: SesionActiva): Promise<void> {
    this.exigirAcceso(sesion);
    const trabajador = await this.prisma.trabajador.findUnique({ where: { id: trabajadorId }, select: seleccionUbicacion });
    if (trabajador === null) {
      throw new NotFoundException('El trabajador no existe');
    }
    if (!puedeSubir(trabajadorId, ubicacionDe(trabajador), sesion)) {
      throw new ForbiddenException('Tu rol no permite subir documentos en este archivo');
    }
  }

  private async cargarTrabajadorVisible(trabajadorId: string, sesion: SesionActiva, cliente: DatosCliente): Promise<TrabajadorConVinculo> {
    this.exigirAcceso(sesion);
    const trabajador = await this.prisma.trabajador.findUnique({ where: { id: trabajadorId }, include: incluirTrabajador });
    if (trabajador === null) {
      throw new NotFoundException('El trabajador no existe');
    }
    await this.exigirVisible(trabajador.id, ubicacionDe(trabajador), sesion, cliente);
    return trabajador;
  }

  private async cargarVisible(id: string, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentoArchivo> {
    this.exigirAcceso(sesion);
    const documento = await this.prisma.archivoDocumento.findUnique({ where: { id }, include: incluirArchivo });
    if (documento === null) {
      throw new NotFoundException('El documento no existe');
    }
    const trabajador = await this.prisma.trabajador.findUniqueOrThrow({ where: { id: documento.trabajadorId }, select: seleccionUbicacion });
    const ubicacion = ubicacionDe(trabajador);
    await this.exigirVisible(documento.trabajadorId, ubicacion, sesion, cliente);
    if (documento.reservado && documento.creadoPorId !== sesion.usuarioId && !veReservados(documento.trabajadorId, ubicacion, sesion)) {
      await this.denegar(documento.trabajadorId, sesion, cliente, 'documento_reservado');
      throw new ForbiddenException('El documento es reservado');
    }
    return documento;
  }

  private async cargarGestionable(id: string, sesion: SesionActiva): Promise<DocumentoArchivo> {
    this.exigirAcceso(sesion);
    const documento = await this.prisma.archivoDocumento.findUnique({ where: { id }, include: incluirArchivo });
    if (documento === null) {
      throw new NotFoundException('El documento no existe');
    }
    if (!puedeModificar(documento.creadoPorId, sesion)) {
      throw new ForbiddenException('Solo quien subió el documento puede modificarlo');
    }
    if (documento.estado === 'ANULADO') {
      throw new BadRequestException('Un documento anulado no se modifica');
    }
    return documento;
  }

  private async exigirVisible(trabajadorId: string, ubicacion: UbicacionTrabajador, sesion: SesionActiva, cliente: DatosCliente): Promise<void> {
    if (puedeVer(trabajadorId, ubicacion, sesion)) {
      return;
    }
    await this.denegar(trabajadorId, sesion, cliente, 'fuera_de_alcance');
    throw new ForbiddenException('Ese trabajador no está en las áreas que puedes consultar');
  }

  private async denegar(trabajadorId: string, sesion: SesionActiva, cliente: DatosCliente, motivo: string): Promise<void> {
    await this.auditoria.registrar({
      accion: 'ACCESO_DENEGADO',
      entidad: 'archivo_documento',
      trabajadorId,
      usuarioId: sesion.usuarioId,
      cliente,
      detalle: { motivo },
    });
  }

  private aTrabajadorDto(trabajador: TrabajadorConVinculo): ArchiveWorkerDto {
    const vinculo = trabajador.vinculos.at(0);
    return {
      id: trabajador.id,
      nombre: nombreTrabajador(trabajador),
      numeroDoc: trabajador.numeroDoc,
      cargo: vinculo?.cargo.nombre ?? null,
      area: trabajador.areaInterna?.nombre ?? vinculo?.area.nombre ?? null,
      direccion: trabajador.areaInterna === null ? (vinculo?.area.padre?.nombre ?? null) : (vinculo?.area.nombre ?? null),
      estado: trabajador.estado,
      rolArchivo: trabajador.usuario?.activo === true && trabajador.usuario.moduloArchivo ? trabajador.usuario.rolArchivo : null,
    };
  }

  private aSeguimiento(documento: DocumentoArchivo): ArchiveTrackingDto {
    const pasos = [documento.entregadoEn, documento.archivadoEn, documento.enLegajoEn, ...documento.notificaciones.map((item) => item.notificadaEn)];
    const completados = pasos.filter((paso) => paso !== null).length;
    return {
      entregadoEn: documento.entregadoEn?.toISOString() ?? null,
      archivadoEn: documento.archivadoEn?.toISOString() ?? null,
      enLegajoEn: documento.enLegajoEn?.toISOString() ?? null,
      notificaciones: documento.notificaciones.map((item) => ({
        areaId: item.areaId,
        area: item.area.nombre,
        notificadaEn: item.notificadaEn?.toISOString() ?? null,
      })),
      estado: completados === 0 ? 'PENDIENTE' : completados === pasos.length ? 'COMPLETADO' : 'EN_PROCESO',
      completados,
      total: pasos.length,
    };
  }

  private aDto(documento: DocumentoArchivo, sesion: SesionActiva): ArchiveDocumentDto {
    return {
      id: documento.id,
      trabajadorId: documento.trabajadorId,
      categoria: documento.categoria,
      procedencia: documento.procedencia,
      clase: documento.clase,
      numero: documento.numero,
      fechaEmision: documento.fechaEmision.toISOString().slice(0, 10),
      asunto: documento.asunto,
      referencia: documento.referencia,
      remitente: documento.remitente,
      destinatario: documento.destinatario,
      meta: documento.meta,
      monto: documento.monto === null ? null : documento.monto.toNumber(),
      tipoResolucion: documento.tipoResolucion,
      observaciones: documento.observaciones,
      estado: documento.estado,
      detalleError: documento.detalleError,
      motivoAnulacion: documento.motivoAnulacion,
      reservado: documento.reservado,
      puedeModificar: documento.estado !== 'ANULADO' && puedeModificar(documento.creadoPorId, sesion),
      paginas: documento.archivoActual?.paginas ?? null,
      version: documento.archivoActual?.version ?? null,
      seguimiento: documento.categoria === 'RESOLUCION' ? this.aSeguimiento(documento) : null,
      creadoPor: documento.creadoPor.nombreCompleto,
      creadoEn: documento.creadoEn.toISOString(),
      modificadoPor: documento.modificadoPor?.nombreCompleto ?? null,
      modificadoEn: documento.modificadoEn?.toISOString() ?? null,
    };
  }

  private resumenAuditoria(documento: DocumentoArchivo): Record<string, string | number | null> {
    return {
      categoria: documento.categoria,
      procedencia: documento.procedencia,
      clase: documento.clase,
      numero: documento.numero,
      fechaEmision: documento.fechaEmision.toISOString().slice(0, 10),
      asunto: documento.asunto,
      referencia: documento.referencia,
      remitente: documento.remitente,
      destinatario: documento.destinatario,
      meta: documento.meta,
      monto: documento.monto === null ? null : documento.monto.toFixed(2),
      tipoResolucion: documento.tipoResolucion,
      observaciones: documento.observaciones,
      areasNotificadas: documento.notificaciones.map((item) => item.area.nombre).join(', '),
    };
  }

  private resumenSeguimiento(documento: DocumentoArchivo): Record<string, boolean | string> {
    return {
      entregado: documento.entregadoEn !== null,
      archivado: documento.archivadoEn !== null,
      enLegajo: documento.enLegajoEn !== null,
      notificadas: documento.notificaciones
        .filter((item) => item.notificadaEn !== null)
        .map((item) => item.area.nombre)
        .join(', '),
      pendientes: documento.notificaciones
        .filter((item) => item.notificadaEn === null)
        .map((item) => item.area.nombre)
        .join(', '),
    };
  }
}
