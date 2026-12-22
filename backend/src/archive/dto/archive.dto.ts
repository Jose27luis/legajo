import { ApiProperty } from '@nestjs/swagger';
import { ESTADOS_DOCUMENTO, type EstadoDocumentoValor } from '../../documents/dto/document.dto';
import { ROLES_ARCHIVO, type RolArchivoValor } from '../../users/dto/create-user.dto';
import { ESTADOS, type EstadoValor } from '../../workers/dto/worker.dto';
import {
  CATEGORIAS_ARCHIVO,
  CLASES_ARCHIVO,
  PROCEDENCIAS_ARCHIVO,
  TIPOS_RESOLUCION,
  type CategoriaArchivoValor,
  type ClaseArchivoValor,
  type ProcedenciaArchivoValor,
  type TipoResolucionValor,
} from './archive-input.dto';

export const ESTADOS_SEGUIMIENTO = ['PENDIENTE', 'EN_PROCESO', 'COMPLETADO'] as const;
export type EstadoSeguimientoValor = (typeof ESTADOS_SEGUIMIENTO)[number];

export class ArchivePersonDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty({ type: String, nullable: true })
  cargo: string | null;

  @ApiProperty({ type: String, nullable: true })
  area: string | null;

  @ApiProperty({ enum: ESTADOS })
  estado: EstadoValor;
}

export class ArchiveNotificationDto {
  @ApiProperty()
  areaId: number;

  @ApiProperty()
  area: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  notificadaEn: string | null;
}

export class ArchiveTrackingDto {
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  entregadoEn: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  archivadoEn: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  enLegajoEn: string | null;

  @ApiProperty({ type: [ArchiveNotificationDto] })
  notificaciones: ArchiveNotificationDto[];

  @ApiProperty({ enum: ESTADOS_SEGUIMIENTO })
  estado: EstadoSeguimientoValor;

  @ApiProperty()
  completados: number;

  @ApiProperty()
  total: number;
}

export class ArchiveDocumentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  trabajadorId: string;

  @ApiProperty({ enum: CATEGORIAS_ARCHIVO })
  categoria: CategoriaArchivoValor;

  @ApiProperty({ enum: PROCEDENCIAS_ARCHIVO })
  procedencia: ProcedenciaArchivoValor;

  @ApiProperty({ enum: CLASES_ARCHIVO, nullable: true })
  clase: ClaseArchivoValor | null;

  @ApiProperty()
  numero: string;

  @ApiProperty({ format: 'date' })
  fechaEmision: string;

  @ApiProperty()
  asunto: string;

  @ApiProperty({ type: String, nullable: true })
  referencia: string | null;

  @ApiProperty()
  remitente: string;

  @ApiProperty()
  destinatario: string;

  @ApiProperty({ type: String, nullable: true })
  meta: string | null;

  @ApiProperty({ type: Number, nullable: true })
  monto: number | null;

  @ApiProperty({ enum: TIPOS_RESOLUCION, nullable: true })
  tipoResolucion: TipoResolucionValor | null;

  @ApiProperty({ type: String, nullable: true })
  observaciones: string | null;

  @ApiProperty({ enum: ESTADOS_DOCUMENTO })
  estado: EstadoDocumentoValor;

  @ApiProperty({ type: String, nullable: true })
  detalleError: string | null;

  @ApiProperty({ type: String, nullable: true })
  motivoAnulacion: string | null;

  @ApiProperty({ description: 'No lo ven los compañeros de unidad del trabajador' })
  reservado: boolean;

  @ApiProperty({ description: 'Quien consulta lo subió y puede corregirlo, anularlo, cambiar su PDF o su seguimiento' })
  puedeModificar: boolean;

  @ApiProperty({ type: Number, nullable: true })
  paginas: number | null;

  @ApiProperty({ type: Number, nullable: true })
  version: number | null;

  @ApiProperty({ type: ArchiveTrackingDto, nullable: true })
  seguimiento: ArchiveTrackingDto | null;

  @ApiProperty()
  creadoPor: string;

  @ApiProperty({ format: 'date-time' })
  creadoEn: string;

  @ApiProperty({ type: String, nullable: true })
  modificadoPor: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  modificadoEn: string | null;
}

export class ArchiveWorkerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  numeroDoc: string;

  @ApiProperty({ type: String, nullable: true })
  cargo: string | null;

  @ApiProperty({ type: String, nullable: true })
  area: string | null;

  @ApiProperty({ type: String, nullable: true })
  direccion: string | null;

  @ApiProperty({ enum: ESTADOS })
  estado: EstadoValor;

  @ApiProperty({ enum: ROLES_ARCHIVO, nullable: true, description: 'Rol en el archivo de su cuenta activa; nulo si no ingresa al archivo' })
  rolArchivo: RolArchivoValor | null;
}

export class ArchiveCategoryCountDto {
  @ApiProperty({ enum: CATEGORIAS_ARCHIVO })
  categoria: CategoriaArchivoValor;

  @ApiProperty()
  total: number;
}

export class ArchiveOverviewDto {
  @ApiProperty({ type: ArchiveWorkerDto })
  trabajador: ArchiveWorkerDto;

  @ApiProperty({ description: 'Puede subir documentos en este archivo' })
  puedeSubir: boolean;

  @ApiProperty({ description: 'Es el archivo del propio usuario' })
  propio: boolean;

  @ApiProperty({ type: [ArchiveCategoryCountDto] })
  conteos: ArchiveCategoryCountDto[];

  @ApiProperty({ type: [ArchiveDocumentDto] })
  documentos: ArchiveDocumentDto[];
}

export class ArchiveWorkerSummaryDto extends ArchiveWorkerDto {
  @ApiProperty()
  documentos: number;

  @ApiProperty()
  propio: boolean;
}
