import { createReadStream } from 'node:fs';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ZipArchive } from 'archiver';
import type { Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ENTORNO, type Entorno } from '../environment/environment';
import type { DatosCliente } from '../common/client';
import type { SesionActiva } from '../common/session';
import { aFecha, aTextoOpcional, hoyEnLima } from '../common/dates';
import { aTipoDto } from '../catalogs/document-types.service';
import {
  TEXTO_TIPO_AREA,
  leerCampos,
  leerFormulario,
  referenciasACatalogo,
  validarDatos,
  type CatalogoReferido,
  type ValorCampo,
} from '../catalogs/section-fields';
import type { SectionFieldDto } from '../catalogs/dto/catalog.dto';
import { exigirJefaturaSinCruce } from '../headships/headship-rules';
import type {
  AttachDocumentDto,
  CreateDocumentDto,
  DeleteDocumentDto,
  DocumentFieldsDto,
  PreviewDocumentDto,
  ReplaceDocumentDto,
  UpdateDocumentDto,
  VoidDocumentDto,
} from './dto/document-input.dto';
import type { DocumentDto, DocumentHistoryEntryDto, DocumentPreviewDto, LegajoDto, LegajoSectionDto, WorkPeriodDto } from './dto/document.dto';
import { SimulacionLaboral, avisosDeCambio, incluirEstadoLaboral } from '../labor/labor-preview';
import {
  aDocumentoDto,
  aPeriodoDto,
  carpetaTrabajador,
  filtroVisibilidad,
  incluirDocumento,
  nombreDescarga,
  puedeAdjuntar,
  puedeEditar,
  seccionPermitida,
  type DocumentoCompleto,
} from './document.mapper';
import { DocumentQueueService } from './document-queue.service';
import { UploadServerService } from './upload-server.service';
import { LaborService } from '../labor/labor.service';
import { AuthService } from '../auth/auth.service';
import { CODIGO_FICHA_TEXTO } from '../seed-catalogs';

const EVENTOS_DOCUMENTO: Readonly<Record<string, string>> = {
  DOCUMENTO_SUBIR: 'Registrado',
  DOCUMENTO_EDITAR: 'Datos modificados',
  DOCUMENTO_RECLASIFICAR: 'Reclasificado',
  DOCUMENTO_REEMPLAZAR: 'PDF reemplazado por una versión corregida',
  DOCUMENTO_ADJUNTAR: 'PDF adjuntado',
  DOCUMENTO_ANULAR: 'Anulado',
  DOCUMENTO_REINTENTAR: 'Procesamiento reintentado',
  DOCUMENTO_VINCULAR: 'Vinculado al historial de la Sección 01',
  DOCUMENTO_CONFIRMAR: 'Confirmado en la Sección 01',
};

const CAMPOS_HISTORIAL: Readonly<Record<string, string>> = {
  tipo: 'Tipo de documento',
  numero: 'Número de documento',
  fechaEmision: 'Fecha de emisión',
  fechaVencimiento: 'Fecha de vencimiento',
  emisor: 'Emisor',
  observaciones: 'Descripción',
  ubicacionFisica: 'Ubicación física',
  nivelAcceso: 'Nivel de acceso',
  periodos: 'Períodos laborales',
};

const FECHAS_HISTORIAL = new Set(['fechaEmision', 'fechaVencimiento']);
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const datosHistorial = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));

function leerDatosHistorial(texto: string | null | undefined): Record<string, ValorCampo> {
  if (texto === null || texto === undefined || texto === '') {
    return {};
  }
  try {
    const crudo: unknown = JSON.parse(texto);
    const resultado = datosHistorial.safeParse(crudo);
    return resultado.success ? resultado.data : {};
  } catch {
    return {};
  }
}

function fechaLegible(texto: string): string {
  const [anio, mes, dia] = texto.split('-');
  return `${dia}/${mes}/${anio}`;
}

function periodoLegible(periodo: WorkPeriodDto): string {
  const fecha = (valor: string | null) => (valor === null ? 'sin fecha' : fechaLegible(valor));
  return `${periodo.orden}. ${periodo.cargo ?? 'Sin cargo'} · ${periodo.lugar ?? 'Sin lugar'} · ${fecha(periodo.inicio)} al ${fecha(periodo.fin)}`;
}

const valoresHistorial = z.record(z.string(), z.union([z.string(), z.null()]));
const esquemaDetalle = z.object({
  motivo: z.string().optional(),
  antes: valoresHistorial.optional(),
  despues: valoresHistorial.optional(),
});

export interface ArchivoParaEntregar {
  ruta: string;
  nombre: string;
}

interface EntradaZip {
  ruta: string;
  nombre: string;
}

export interface NuevoDocumento {
  trabajadorId: string;
  validados: DatosValidados;
  subidaId: string | null;
  nombreOriginal: string | null;
  sesion: SesionActiva;
  cliente: DatosCliente;
  loteItemId: string | null;
  vinculoId: string | null;
}

export interface DatosValidados {
  tipoDocumentoId: number;
  numero: string | null;
  fechaEmision: Date | null;
  fechaVencimiento: Date | null;
  emisor: string | null;
  observaciones: string | null;
  ubicacionFisica: string | null;
  nivelAcceso: 'NORMAL' | 'RESTRINGIDO' | 'MUY_RESTRINGIDO';
  datos: Prisma.InputJsonObject;
  periodos: PeriodoValidado[];
}

export interface PeriodoValidado {
  orden: number;
  cargo: string;
  lugar: string;
  inicio: Date;
  fin: Date;
}

function validarPeriodos(conPeriodos: boolean, datos: DocumentFieldsDto): PeriodoValidado[] {
  if (!conPeriodos) {
    if (datos.periodos.length > 0) {
      throw new BadRequestException('Este tipo de documento no registra períodos laborales');
    }
    return [];
  }
  if (datos.emisor === null) {
    throw new BadRequestException('Indica la entidad que emite el documento');
  }
  if (datos.fechaEmision === null) {
    throw new BadRequestException('Indica la fecha de emisión');
  }
  return datos.periodos.map((periodo, indice) => {
    if (periodo.fin < periodo.inicio) {
      throw new BadRequestException(`Período ${indice + 1}: la fecha de término es anterior a la de inicio`);
    }
    return { orden: indice + 1, cargo: periodo.cargo, lugar: periodo.lugar, inicio: aFecha(periodo.inicio), fin: aFecha(periodo.fin) };
  });
}

function separarPeriodos(validados: DatosValidados): { campos: Omit<DatosValidados, 'periodos'>; periodos: PeriodoValidado[] } {
  const { periodos, ...campos } = validados;
  return { campos, periodos };
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditService,
    private readonly cola: DocumentQueueService,
    private readonly subidas: UploadServerService,
    private readonly laboral: LaborService,
    private readonly autenticacion: AuthService,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async secciones(sesion: SesionActiva): Promise<LegajoSectionDto[]> {
    const verRestringidos = sesion.permisos.includes('documentos.restringidos');
    const secciones = await this.prisma.seccion.findMany({
      orderBy: { numero: 'asc' },
      include: {
        tipos: {
          where: { activo: true, codigo: { not: CODIGO_FICHA_TEXTO }, ...(verRestringidos ? {} : { restringido: false }) },
          orderBy: [{ orden: 'asc' }, { codigo: 'asc' }],
        },
      },
    });
    return secciones.map((seccion) => {
      const restringida = !seccionPermitida(sesion, seccion.numero);
      return {
        id: seccion.id,
        numero: seccion.numero,
        nombre: seccion.nombre,
        descripcion: seccion.descripcion,
        campos: leerCampos(seccion.campos),
        tipos: restringida ? [] : seccion.tipos.map(aTipoDto),
        total: 0,
        restringida,
      };
    });
  }

  async legajo(trabajadorId: string, sesion: SesionActiva): Promise<LegajoDto> {
    await this.exigirTrabajador(trabajadorId);
    const [secciones, documentos] = await Promise.all([
      this.secciones(sesion),
      this.prisma.documento.findMany({
        where: { trabajadorId, ...filtroVisibilidad(sesion) },
        include: incluirDocumento,
        orderBy: [{ tipoDocumento: { orden: 'asc' } }, { fechaEmision: 'desc' }, { creadoEn: 'desc' }],
      }),
    ]);
    return {
      secciones: secciones.map((seccion) => ({
        ...seccion,
        total: documentos.filter(
          (documento) => documento.tipoDocumento.seccionId === seccion.id && documento.estado !== 'ANULADO',
        ).length,
      })),
      documentos: documentos.map((documento) => aDocumentoDto(documento, sesion)),
    };
  }

  async registrar(trabajadorId: string, datos: CreateDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentDto> {
    await this.exigirTrabajador(trabajadorId);
    const validados = await this.validar(datos, sesion, null);
    const subidaId = datos.sinArchivo ? null : datos.subidaId;
    if (subidaId === null) {
      const tipo = await this.prisma.tipoDocumento.findUniqueOrThrow({ where: { id: validados.tipoDocumentoId }, select: { accion: true } });
      if (!datos.sinArchivo || tipo.accion !== 'VINCULO') {
        throw new BadRequestException('Solo los contratos, adendas y resoluciones del vínculo laboral se registran sin PDF. Elige el PDF.');
      }
    }
    const nombreOriginal = subidaId === null ? null : await this.exigirSubida(subidaId, sesion);
    const creado = await this.prisma.$transaction((transaccion) =>
      this.crearDocumento(transaccion, {
        trabajadorId,
        validados,
        subidaId,
        nombreOriginal,
        sesion,
        cliente,
        loteItemId: null,
        vinculoId: datos.vinculoId,
      }),
    );
    if (subidaId !== null && nombreOriginal !== null) {
      await this.encolar(creado.id, subidaId, nombreOriginal, sesion.usuarioId);
    }
    return aDocumentoDto(creado, sesion);
  }

  async simular(trabajadorId: string, datos: PreviewDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentPreviewDto> {
    await this.exigirTrabajador(trabajadorId);
    const validados = await this.validar(datos, sesion, null);
    const tipo = await this.prisma.tipoDocumento.findUniqueOrThrow({ where: { id: validados.tipoDocumentoId }, select: { accion: true } });
    if (tipo.accion !== 'VINCULO') {
      return { avisos: [] };
    }
    const antes = await this.prisma.trabajador.findUniqueOrThrow({ where: { id: trabajadorId }, include: incluirEstadoLaboral });
    try {
      await this.prisma.$transaction(async (transaccion) => {
        const { campos, periodos } = separarPeriodos(validados);
        const documento = await transaccion.documento.create({
          data: { ...campos, trabajadorId, creadoPorId: sesion.usuarioId, periodos: { create: periodos } },
          include: incluirDocumento,
        });
        await this.laboral.alRegistrar(transaccion, documento, datos.vinculoId, sesion, cliente);
        const despues = await transaccion.trabajador.findUniqueOrThrow({ where: { id: trabajadorId }, include: incluirEstadoLaboral });
        throw new SimulacionLaboral(despues);
      });
    } catch (error: unknown) {
      if (error instanceof SimulacionLaboral) {
        return { avisos: avisosDeCambio(antes, error.estado) };
      }
      throw error;
    }
    return { avisos: [] };
  }

  async crearDocumento(transaccion: Prisma.TransactionClient, nuevo: NuevoDocumento): Promise<DocumentoCompleto> {
    await exigirJefaturaSinCruce(transaccion, {
      tipoDocumentoId: nuevo.validados.tipoDocumentoId,
      datos: nuevo.validados.datos,
      trabajadorId: nuevo.trabajadorId,
      documentoId: null,
    });
    const { campos, periodos } = separarPeriodos(nuevo.validados);
    const documento = await transaccion.documento.create({
      data: {
        ...campos,
        trabajadorId: nuevo.trabajadorId,
        creadoPorId: nuevo.sesion.usuarioId,
        subidaPendiente: nuevo.subidaId,
        estado: nuevo.subidaId === null ? 'SIN_ARCHIVO' : 'PROCESANDO',
        loteItemId: nuevo.loteItemId,
        periodos: { create: periodos },
      },
      include: incluirDocumento,
    });
    await this.auditoria.registrar(
      {
        accion: 'DOCUMENTO_SUBIR',
        entidad: 'documento',
        entidadId: documento.id,
        trabajadorId: nuevo.trabajadorId,
        usuarioId: nuevo.sesion.usuarioId,
        cliente: nuevo.cliente,
        detalle: {
          tipo: documento.tipoDocumento.codigo,
          numero: documento.numero,
          archivo: nuevo.nombreOriginal,
          lote: nuevo.loteItemId,
          ...(nuevo.subidaId === null ? { sinArchivo: true } : {}),
        },
      },
      transaccion,
    );
    await this.laboral.alRegistrar(transaccion, documento, nuevo.vinculoId, nuevo.sesion, nuevo.cliente);
    return transaccion.documento.findUniqueOrThrow({ where: { id: documento.id }, include: incluirDocumento });
  }

  async encolar(documentoId: string, subidaId: string, nombreOriginal: string, usuarioId: string): Promise<void> {
    await this.cola.encolar({ documentoId, subidaId, nombreOriginal, usuarioId });
  }

  async editar(id: string, datos: UpdateDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentDto> {
    const actual = await this.cargarVisible(id, sesion);
    this.exigirEditable(actual, sesion);
    const validados = await this.validar(datos, sesion, actual.tipoDocumento.seccionId);
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      await exigirJefaturaSinCruce(transaccion, {
        tipoDocumentoId: validados.tipoDocumentoId,
        datos: validados.datos,
        trabajadorId: actual.trabajadorId,
        documentoId: id,
      });
      const { campos, periodos } = separarPeriodos(validados);
      const documento = await transaccion.documento.update({
        where: { id },
        data: {
          ...campos,
          periodos: { deleteMany: {}, create: periodos },
          modificadoPorId: sesion.usuarioId,
          modificadoEn: new Date(),
          motivoModificacion: datos.motivo,
        },
        include: incluirDocumento,
      });
      await this.auditoria.registrar(
        {
          accion: actual.tipoDocumentoId === validados.tipoDocumentoId ? 'DOCUMENTO_EDITAR' : 'DOCUMENTO_RECLASIFICAR',
          entidad: 'documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { motivo: datos.motivo, antes: this.resumen(actual), despues: this.resumen(documento) },
        },
        transaccion,
      );
      await this.laboral.alEditar(transaccion, documento, actual.datos, sesion, cliente);
      return documento;
    });
    return aDocumentoDto(actualizado, sesion);
  }

  async anular(id: string, datos: VoidDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentDto> {
    const actual = await this.cargarVisible(id, sesion);
    if (actual.estado === 'ANULADO') {
      throw new BadRequestException('El documento ya está anulado');
    }
    const anulado = await this.prisma.$transaction(async (transaccion) => {
      const documento = await transaccion.documento.update({
        where: { id },
        data: {
          estado: 'ANULADO',
          motivoAnulacion: datos.motivo,
          subidaPendiente: null,
          modificadoPorId: sesion.usuarioId,
          modificadoEn: new Date(),
          motivoModificacion: datos.motivo,
        },
        include: incluirDocumento,
      });
      await this.auditoria.registrar(
        {
          accion: 'DOCUMENTO_ANULAR',
          entidad: 'documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { motivo: datos.motivo, tipo: actual.tipoDocumento.codigo },
        },
        transaccion,
      );
      return documento;
    });
    if (actual.subidaPendiente !== null) {
      await this.subidas.almacen.remove(actual.subidaPendiente).catch(() => undefined);
    }
    return aDocumentoDto(anulado, sesion);
  }

  async eliminar(id: string, datos: DeleteDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<void> {
    const actual = await this.cargarVisible(id, sesion);
    await this.autenticacion.confirmarClave(sesion, datos.clave, cliente);
    const versionActual = actual.archivos.find((archivo) => archivo.id === actual.archivoActualId) ?? null;
    await this.prisma.$transaction(async (transaccion) => {
      await transaccion.$executeRaw`SELECT set_config('legajos.eliminar_documento', 'on', true)`;
      await transaccion.documento.update({
        where: { id },
        data: { archivoActualId: null, estado: 'ANULADO', motivoAnulacion: datos.motivo, detalleError: null },
      });
      const movimientos = await transaccion.movimientoLaboral.updateMany({ where: { documentoId: id }, data: { documentoId: null } });
      const archivos = await transaccion.documentoArchivo.deleteMany({ where: { documentoId: id } });
      await transaccion.documento.delete({ where: { id } });
      const periodoEliminado = await this.laboral.alEliminar(transaccion, actual, sesion, cliente);
      await this.auditoria.registrar(
        {
          accion: 'DOCUMENTO_ELIMINAR',
          entidad: 'documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: {
            motivo: datos.motivo,
            tipo: actual.tipoDocumento.codigo,
            nombreTipo: actual.tipoDocumento.nombre,
            numero: actual.numero,
            nombreOriginal: versionActual?.nombreOriginal ?? null,
            archivos: archivos.count,
            vinculo: actual.vinculoId,
            movimientoDesvinculado: movimientos.count > 0,
            periodoEliminado,
          },
        },
        transaccion,
      );
    });
    if (actual.subidaPendiente !== null) {
      await this.subidas.almacen.remove(actual.subidaPendiente).catch(() => undefined);
    }
    await this.cola.eliminarArchivos({ trabajadorId: actual.trabajadorId, documentoId: id });
  }

  async reemplazar(id: string, datos: ReplaceDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentDto> {
    const actual = await this.cargarVisible(id, sesion);
    this.exigirEditable(actual, sesion);
    const nombreOriginal = await this.exigirSubida(datos.subidaId, sesion);
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const documento = await transaccion.documento.update({
        where: { id },
        data: {
          estado: 'PROCESANDO',
          detalleError: null,
          subidaPendiente: datos.subidaId,
          modificadoPorId: sesion.usuarioId,
          modificadoEn: new Date(),
          motivoModificacion: datos.motivo,
        },
        include: incluirDocumento,
      });
      await this.auditoria.registrar(
        {
          accion: 'DOCUMENTO_REEMPLAZAR',
          entidad: 'documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { motivo: datos.motivo, archivo: nombreOriginal },
        },
        transaccion,
      );
      return documento;
    });
    if (actual.subidaPendiente !== null && actual.subidaPendiente !== datos.subidaId) {
      await this.subidas.almacen.remove(actual.subidaPendiente).catch(() => undefined);
    }
    await this.cola.encolar({ documentoId: id, subidaId: datos.subidaId, nombreOriginal, usuarioId: sesion.usuarioId });
    return aDocumentoDto(actualizado, sesion);
  }

  async adjuntar(id: string, datos: AttachDocumentDto, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentDto> {
    const actual = await this.cargarVisible(id, sesion);
    if (!puedeAdjuntar(actual, sesion)) {
      throw new ConflictException('Este documento ya tiene un PDF o no admite adjuntar uno');
    }
    const nombreOriginal = await this.exigirSubida(datos.subidaId, sesion);
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const { count } = await transaccion.documento.updateMany({
        where: { id, archivoActualId: null, estado: { in: ['SIN_ARCHIVO', 'ERROR'] } },
        data: {
          estado: 'PROCESANDO',
          detalleError: null,
          subidaPendiente: datos.subidaId,
          modificadoPorId: sesion.usuarioId,
          modificadoEn: new Date(),
          motivoModificacion: 'PDF adjuntado',
        },
      });
      if (count === 0) {
        throw new ConflictException('Este documento ya tiene un PDF o no admite adjuntar uno');
      }
      await this.auditoria.registrar(
        {
          accion: 'DOCUMENTO_ADJUNTAR',
          entidad: 'documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
          detalle: { archivo: nombreOriginal },
        },
        transaccion,
      );
      return transaccion.documento.findUniqueOrThrow({ where: { id }, include: incluirDocumento });
    });
    if (actual.subidaPendiente !== null && actual.subidaPendiente !== datos.subidaId) {
      await this.subidas.almacen.remove(actual.subidaPendiente).catch(() => undefined);
    }
    await this.cola.encolar({ documentoId: id, subidaId: datos.subidaId, nombreOriginal, usuarioId: sesion.usuarioId });
    return aDocumentoDto(actualizado, sesion);
  }

  async reintentar(id: string, sesion: SesionActiva, cliente: DatosCliente): Promise<DocumentDto> {
    const actual = await this.cargarVisible(id, sesion);
    const subidaId = actual.subidaPendiente;
    if (subidaId === null || actual.detalleError === null || actual.estado === 'ANULADO') {
      throw new BadRequestException('Este documento no tiene un procesamiento pendiente de reintentar');
    }
    const subida = await this.subidas.obtener(subidaId);
    if (subida === null) {
      throw new BadRequestException('El archivo subido ya no está disponible. Sube el PDF de nuevo.');
    }
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const documento = await transaccion.documento.update({
        where: { id },
        data: { estado: 'PROCESANDO', detalleError: null },
        include: incluirDocumento,
      });
      await this.auditoria.registrar(
        {
          accion: 'DOCUMENTO_REINTENTAR',
          entidad: 'documento',
          entidadId: id,
          trabajadorId: actual.trabajadorId,
          usuarioId: sesion.usuarioId,
          cliente,
        },
        transaccion,
      );
      return documento;
    });
    await this.cola.encolar({
      documentoId: id,
      subidaId,
      nombreOriginal: subida.metadata?.['filename'] ?? 'documento.pdf',
      usuarioId: sesion.usuarioId,
    });
    return aDocumentoDto(actualizado, sesion);
  }

  async archivo(id: string, descarga: boolean, sesion: SesionActiva, cliente: DatosCliente): Promise<ArchivoParaEntregar> {
    if (descarga && !sesion.permisos.includes('documentos.descargar')) {
      throw new ForbiddenException('No tienes permiso para descargar documentos');
    }
    const documento = await this.cargarVisible(id, sesion);
    const archivo = documento.archivos.find((item) => item.id === documento.archivoActualId);
    if (archivo === undefined) {
      throw new NotFoundException('El documento todavía no tiene un archivo disponible');
    }
    await this.auditoria.registrar({
      accion: descarga ? 'DOCUMENTO_DESCARGAR' : 'DOCUMENTO_VER',
      entidad: 'documento',
      entidadId: id,
      trabajadorId: documento.trabajadorId,
      usuarioId: sesion.usuarioId,
      cliente,
      detalle: { version: archivo.version },
    });
    return { ruta: archivo.ruta, nombre: nombreDescarga(documento) };
  }

  async zip(
    trabajadorId: string,
    secciones: number[] | null,
    sesion: SesionActiva,
    cliente: DatosCliente,
    respuesta: Response,
  ): Promise<void> {
    const trabajador = await this.prisma.trabajador.findUnique({ where: { id: trabajadorId } });
    if (trabajador === null) {
      throw new NotFoundException('El trabajador no existe');
    }
    const documentos = await this.prisma.documento.findMany({
      where: {
        trabajadorId,
        estado: 'DISPONIBLE',
        ...filtroVisibilidad(sesion),
        ...(secciones === null ? {} : { tipoDocumento: { seccion: { numero: { in: secciones } } } }),
      },
      include: incluirDocumento,
      orderBy: [{ tipoDocumento: { codigo: 'asc' } }, { fechaEmision: 'asc' }],
    });
    if (documentos.length === 0) {
      throw new NotFoundException('No hay documentos disponibles para descargar');
    }
    await this.auditoria.registrar({
      accion: 'LEGAJO_DESCARGAR',
      entidad: 'trabajador',
      entidadId: trabajadorId,
      trabajadorId,
      usuarioId: sesion.usuarioId,
      cliente,
      detalle: { secciones, documentos: documentos.map((documento) => documento.id) },
    });

    const raiz = carpetaTrabajador(trabajador);
    await this.enviarZip(respuesta, raiz, this.entradas(documentos, (documento) => `${raiz}/${documento.tipoDocumento.seccion.carpeta}`));
  }

  async zipSeleccion(ids: string[], sesion: SesionActiva, cliente: DatosCliente, respuesta: Response): Promise<void> {
    const documentos = await this.prisma.documento.findMany({
      where: { id: { in: ids }, estado: 'DISPONIBLE', ...filtroVisibilidad(sesion) },
      include: {
        ...incluirDocumento,
        trabajador: { select: { numeroDoc: true, nombres: true, apellidoPaterno: true, apellidoMaterno: true } },
      },
      orderBy: [{ trabajador: { apellidoPaterno: 'asc' } }, { tipoDocumento: { codigo: 'asc' } }, { fechaEmision: 'asc' }],
    });
    if (documentos.length === 0) {
      throw new NotFoundException('No hay documentos disponibles para descargar');
    }
    await this.auditoria.registrar({
      accion: 'DOCUMENTOS_DESCARGAR_SELECCION',
      entidad: 'documento',
      usuarioId: sesion.usuarioId,
      cliente,
      detalle: { documentos: documentos.map((documento) => documento.id) },
    });

    const raiz = `seleccion_${hoyEnLima()}`;
    const carpetas = new Map(documentos.map((documento) => [documento.trabajadorId, carpetaTrabajador(documento.trabajador)]));
    await this.enviarZip(
      respuesta,
      raiz,
      this.entradas(documentos, (documento) => `${raiz}/${carpetas.get(documento.trabajadorId) ?? ''}/${documento.tipoDocumento.seccion.carpeta}`),
    );
  }

  private entradas(documentos: DocumentoCompleto[], carpeta: (documento: DocumentoCompleto) => string): EntradaZip[] {
    const entradas: EntradaZip[] = [];
    for (const documento of documentos) {
      const archivo = documento.archivos.find((item) => item.id === documento.archivoActualId);
      if (archivo !== undefined) {
        entradas.push({ ruta: archivo.ruta, nombre: `${carpeta(documento)}/${nombreDescarga(documento)}` });
      }
    }
    return entradas;
  }

  private async enviarZip(respuesta: Response, nombreArchivo: string, entradas: EntradaZip[]): Promise<void> {
    respuesta.setHeader('Content-Type', 'application/zip');
    respuesta.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}.zip"`);
    respuesta.setHeader('X-Accel-Buffering', 'no');

    const archivador = new ZipArchive({ store: true });
    const usados = new Map<string, number>();
    respuesta.on('close', () => {
      if (!respuesta.writableFinished) {
        void archivador.abort();
      }
    });
    archivador.on('error', () => respuesta.destroy());
    archivador.pipe(respuesta);
    for (const entrada of entradas) {
      const repeticion = (usados.get(entrada.nombre) ?? 0) + 1;
      usados.set(entrada.nombre, repeticion);
      const nombre = repeticion === 1 ? entrada.nombre : entrada.nombre.replace(/\.pdf$/, `_${repeticion}.pdf`);
      archivador.append(createReadStream(`${this.entorno.DIR_ARCHIVOS}/${entrada.ruta}`), { name: nombre, store: true });
    }
    await archivador.finalize();
  }

  async validar(datos: DocumentFieldsDto, sesion: SesionActiva, seccionId: number | null): Promise<DatosValidados> {
    const tipo = await this.prisma.tipoDocumento.findUnique({
      where: { id: datos.tipoDocumentoId },
      include: { seccion: true },
    });
    if (tipo === null || !tipo.activo) {
      throw new BadRequestException('El tipo de documento no existe o está inactivo');
    }
    if (tipo.codigo === CODIGO_FICHA_TEXTO) {
      throw new BadRequestException('La ficha de datos del servidor civil es solo texto y se completa en la Sección 01');
    }
    if (seccionId !== null && tipo.seccionId !== seccionId) {
      throw new BadRequestException('Solo se puede reclasificar dentro de la misma sección');
    }
    if (!seccionPermitida(sesion, tipo.seccion.numero)) {
      throw new ForbiddenException('No tienes permiso para registrar documentos en esta sección');
    }
    const verRestringidos = sesion.permisos.includes('documentos.restringidos');
    if (tipo.restringido && !verRestringidos) {
      throw new ForbiddenException('No tienes permiso para registrar documentos restringidos');
    }
    let nivel = datos.nivelAcceso;
    if (tipo.restringido && nivel === 'NORMAL') {
      nivel = 'RESTRINGIDO';
    }
    if (nivel === 'RESTRINGIDO' && !verRestringidos) {
      throw new ForbiddenException('No tienes permiso para marcar documentos como restringidos');
    }
    if (nivel === 'MUY_RESTRINGIDO' && !sesion.permisos.includes('documentos.muy_restringidos')) {
      throw new ForbiddenException('Solo el Administrador marca documentos como muy restringidos');
    }
    if (tipo.requiereNumero && datos.numero === null) {
      throw new BadRequestException('Este tipo de documento exige su número');
    }
    if (datos.fechaEmision !== null && datos.fechaEmision > hoyEnLima()) {
      throw new BadRequestException('La fecha de emisión no puede ser futura');
    }
    if (datos.fechaVencimiento !== null && datos.fechaEmision !== null && datos.fechaVencimiento < datos.fechaEmision) {
      throw new BadRequestException('El vencimiento no puede ser anterior a la emisión');
    }
    const campos = [...leerCampos(tipo.seccion.campos), ...leerCampos(tipo.campos)];
    const propios = validarDatos(campos, datos.datos);
    await this.exigirReferencias(referenciasACatalogo(campos, propios));
    await this.exigirTiposArea(campos, propios);
    const periodos = validarPeriodos(leerFormulario(tipo.formulario).periodosLaborales === true, datos);
    return {
      tipoDocumentoId: tipo.id,
      numero: datos.numero,
      fechaEmision: datos.fechaEmision === null ? null : aFecha(datos.fechaEmision),
      fechaVencimiento: datos.fechaVencimiento === null ? null : aFecha(datos.fechaVencimiento),
      emisor: datos.emisor,
      observaciones: datos.observaciones,
      ubicacionFisica: datos.ubicacionFisica,
      nivelAcceso: nivel,
      datos: propios,
      periodos,
    };
  }

  async historial(id: string, sesion: SesionActiva): Promise<DocumentHistoryEntryDto[]> {
    const documento = await this.cargarVisible(id, sesion);
    const [seccion, registros] = await Promise.all([
      this.prisma.seccion.findUnique({ where: { id: documento.tipoDocumento.seccionId }, select: { campos: true } }),
      this.prisma.auditoria.findMany({
        where: { entidad: 'documento', entidadId: id, accion: { in: Object.keys(EVENTOS_DOCUMENTO) } },
        include: { usuario: { select: { nombreCompleto: true } } },
        orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const campos = [...leerCampos(seccion?.campos ?? []), ...leerCampos(documento.tipoDocumento.campos)];
    const lecturas = registros.map((registro) => {
      const detalle = esquemaDetalle.safeParse(registro.detalle);
      const datos = detalle.success ? detalle.data : {};
      const antes = datos.antes ?? {};
      const despues = datos.despues ?? {};
      return { registro, datos, antes, despues, datosAntes: leerDatosHistorial(antes['datos']), datosDespues: leerDatosHistorial(despues['datos']) };
    });
    const nombres = await this.nombresHistorial(
      campos,
      lecturas.flatMap((lectura) => [lectura.datosAntes, lectura.datosDespues]),
    );
    const mostrar = (campo: SectionFieldDto | undefined, valor: ValorCampo | undefined): string | null => {
      if (valor === undefined || valor === null || valor === '') {
        return null;
      }
      if (campo?.tipo === 'fecha' && typeof valor === 'string' && FECHA_ISO.test(valor)) {
        return fechaLegible(valor);
      }
      if ((campo?.tipo === 'regimen' || campo?.tipo === 'area' || campo?.tipo === 'cargo') && typeof valor === 'number') {
        return nombres[campo.tipo].get(valor) ?? String(valor);
      }
      if (campo?.tipo === 'contrato' && typeof valor === 'string') {
        return nombres.contrato.get(valor) ?? 'Contrato no disponible';
      }
      return String(valor);
    };
    return lecturas.map(({ registro, datos, antes, despues, datosAntes, datosDespues }) => {
      const generales = Object.entries(CAMPOS_HISTORIAL)
        .filter(([clave]) => (antes[clave] ?? null) !== (despues[clave] ?? null))
        .map(([clave, campo]) => {
          const formatear = (valor: string | null) => (valor !== null && FECHAS_HISTORIAL.has(clave) && FECHA_ISO.test(valor) ? fechaLegible(valor) : valor);
          return { campo, antes: formatear(antes[clave] ?? null), despues: formatear(despues[clave] ?? null) };
        });
      const claves = [
        ...campos.map((campo) => campo.clave),
        ...[...Object.keys(datosAntes), ...Object.keys(datosDespues)].filter((clave) => !campos.some((campo) => campo.clave === clave)),
      ].filter((clave, indice, lista) => lista.indexOf(clave) === indice);
      const propios = claves
        .filter((clave) => (datosAntes[clave] ?? null) !== (datosDespues[clave] ?? null))
        .map((clave) => {
          const campo = campos.find((item) => item.clave === clave);
          return { campo: campo?.etiqueta ?? clave, antes: mostrar(campo, datosAntes[clave]), despues: mostrar(campo, datosDespues[clave]) };
        });
      return {
        fecha: registro.fecha.toISOString(),
        evento: EVENTOS_DOCUMENTO[registro.accion] ?? registro.accion,
        usuario: registro.usuario?.nombreCompleto ?? null,
        motivo: datos.motivo ?? null,
        cambios: [...generales, ...propios],
      };
    });
  }

  private async nombresHistorial(
    campos: SectionFieldDto[],
    valores: Record<string, ValorCampo>[],
  ): Promise<Record<CatalogoReferido | 'contrato', Map<number | string, string>>> {
    const ids = (tipo: SectionFieldDto['tipo']) =>
      campos
        .filter((campo) => campo.tipo === tipo)
        .flatMap((campo) => valores.map((datos) => datos[campo.clave]))
        .filter((valor): valor is number => typeof valor === 'number');
    const contratos = campos
      .filter((campo) => campo.tipo === 'contrato')
      .flatMap((campo) => valores.map((datos) => datos[campo.clave]))
      .filter((valor): valor is string => typeof valor === 'string' && valor !== '');
    const [regimenes, areas, cargos, documentos] = await Promise.all([
      this.prisma.regimen.findMany({ where: { id: { in: ids('regimen') } }, select: { id: true, nombre: true } }),
      this.prisma.area.findMany({ where: { id: { in: ids('area') } }, select: { id: true, nombre: true } }),
      this.prisma.cargo.findMany({ where: { id: { in: ids('cargo') } }, select: { id: true, nombre: true } }),
      this.prisma.documento.findMany({
        where: { id: { in: contratos } },
        select: { id: true, numero: true, tipoDocumento: { select: { nombre: true } } },
      }),
    ]);
    return {
      regimen: new Map(regimenes.map((item) => [item.id, item.nombre])),
      area: new Map(areas.map((item) => [item.id, item.nombre])),
      cargo: new Map(cargos.map((item) => [item.id, item.nombre])),
      contrato: new Map(documentos.map((item) => [item.id, `${item.tipoDocumento.nombre} N.º ${item.numero ?? 'sin número'}`])),
    };
  }

  private async exigirReferencias(referencias: Record<CatalogoReferido, number[]>): Promise<void> {
    const [regimenes, areas, cargos] = await Promise.all([
      this.prisma.regimen.count({ where: { id: { in: referencias.regimen }, activo: true } }),
      this.prisma.area.count({ where: { id: { in: referencias.area }, activo: true } }),
      this.prisma.cargo.count({ where: { id: { in: referencias.cargo }, activo: true } }),
    ]);
    if (regimenes !== new Set(referencias.regimen).size) {
      throw new BadRequestException('El régimen elegido no existe o está inactivo');
    }
    if (areas !== new Set(referencias.area).size) {
      throw new BadRequestException('El área elegida no existe o está inactiva');
    }
    if (cargos !== new Set(referencias.cargo).size) {
      throw new BadRequestException('El cargo elegido no existe o está inactivo');
    }
  }

  private async exigirTiposArea(campos: SectionFieldDto[], datos: Record<string, ValorCampo>): Promise<void> {
    const elegidas = campos.flatMap((campo) => {
      const valor = datos[campo.clave];
      return campo.tipo === 'area' && campo.tiposArea !== undefined && typeof valor === 'number'
        ? [{ campo, tiposArea: campo.tiposArea, areaId: valor }]
        : [];
    });
    if (elegidas.length === 0) {
      return;
    }
    const tipos = new Map(
      (await this.prisma.area.findMany({ where: { id: { in: elegidas.map((item) => item.areaId) } }, select: { id: true, tipo: true } })).map(
        (area) => [area.id, area.tipo],
      ),
    );
    for (const { campo, tiposArea, areaId } of elegidas) {
      const tipo = tipos.get(areaId);
      if (tipo === undefined || !tiposArea.includes(tipo)) {
        throw new BadRequestException(`"${campo.etiqueta}": elige ${tiposArea.map((valor) => TEXTO_TIPO_AREA[valor]).join(' o ')}`);
      }
    }
  }

  async exigirSubida(subidaId: string, sesion: SesionActiva): Promise<string> {
    const subida = await this.subidas.obtener(subidaId);
    if (subida === null || subida.metadata?.['usuario'] !== sesion.usuarioId) {
      throw new BadRequestException('No se encontró el archivo subido. Vuelve a seleccionarlo.');
    }
    if (subida.size === undefined || subida.offset !== subida.size) {
      throw new BadRequestException('El archivo todavía no termina de subirse');
    }
    const enUso = await this.prisma.documento.count({ where: { subidaPendiente: subidaId } });
    if (enUso > 0) {
      throw new ConflictException('Ese archivo ya está registrado en un documento');
    }
    return subida.metadata['filename'] ?? 'documento.pdf';
  }

  private exigirEditable(documento: DocumentoCompleto, sesion: SesionActiva): void {
    if (documento.estado === 'ANULADO' || documento.estado === 'PROCESANDO') {
      throw new BadRequestException(
        documento.estado === 'ANULADO' ? 'Un documento anulado no se modifica' : 'Espera a que termine de procesarse',
      );
    }
    if (!puedeEditar(documento, sesion)) {
      throw new ForbiddenException('Solo puedes corregir documentos que subiste en las últimas 48 horas');
    }
  }

  private async cargarVisible(id: string, sesion: SesionActiva): Promise<DocumentoCompleto> {
    const documento = await this.prisma.documento.findFirst({
      where: { id, ...filtroVisibilidad(sesion) },
      include: incluirDocumento,
    });
    if (documento === null) {
      throw new NotFoundException('El documento no existe');
    }
    return documento;
  }

  private async exigirTrabajador(id: string): Promise<void> {
    if ((await this.prisma.trabajador.count({ where: { id } })) === 0) {
      throw new NotFoundException('El trabajador no existe');
    }
  }

  private resumen(documento: DocumentoCompleto): Record<string, string | null> {
    return {
      tipo: documento.tipoDocumento.codigo,
      numero: documento.numero,
      fechaEmision: aTextoOpcional(documento.fechaEmision),
      fechaVencimiento: aTextoOpcional(documento.fechaVencimiento),
      emisor: documento.emisor,
      observaciones: documento.observaciones,
      ubicacionFisica: documento.ubicacionFisica,
      nivelAcceso: documento.nivelAcceso,
      datos: JSON.stringify(documento.datos),
      periodos: documento.periodos.length === 0 ? null : documento.periodos.map(aPeriodoDto).map(periodoLegible).join('; '),
    };
  }
}
