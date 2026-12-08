import { ApiProperty } from '@nestjs/swagger';
import { DocumentTypeDto, SectionFieldDto } from '../../catalogs/dto/catalog.dto';

export const NIVELES_ACCESO = ['NORMAL', 'RESTRINGIDO', 'MUY_RESTRINGIDO'] as const;
export const ESTADOS_DOCUMENTO = ['PROCESANDO', 'DISPONIBLE', 'ERROR', 'ANULADO', 'SIN_ARCHIVO'] as const;

export type NivelAccesoValor = (typeof NIVELES_ACCESO)[number];
export type EstadoDocumentoValor = (typeof ESTADOS_DOCUMENTO)[number];

export class DocumentPreviewDto {
  @ApiProperty({ type: [String], description: 'Cambios que el registro haría en el período vigente y en el estado del trabajador' })
  avisos: string[];
}

export class FileVersionDto {
  @ApiProperty()
  version: number;

  @ApiProperty()
  nombreOriginal: string;

  @ApiProperty()
  paginas: number;

  @ApiProperty()
  tamanoOriginal: number;

  @ApiProperty()
  tamanoFinal: number;

  @ApiProperty()
  optimizado: boolean;

  @ApiProperty()
  subidoPor: string;

  @ApiProperty({ format: 'date-time' })
  creadoEn: string;

  @ApiProperty()
  actual: boolean;
}

export class WorkPeriodDto {
  @ApiProperty({ description: 'Posición dentro del documento, desde 1' })
  orden: number;

  @ApiProperty({ type: String, nullable: true })
  cargo: string | null;

  @ApiProperty({ type: String, nullable: true })
  lugar: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date' })
  inicio: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date' })
  fin: string | null;
}

export class DocumentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  seccion: number;

  @ApiProperty({ type: DocumentTypeDto })
  tipo: DocumentTypeDto;

  @ApiProperty({ type: String, nullable: true })
  numero: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  fechaEmision: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  fechaVencimiento: string | null;

  @ApiProperty({ type: String, nullable: true })
  emisor: string | null;

  @ApiProperty({ type: String, nullable: true })
  observaciones: string | null;

  @ApiProperty({ type: String, nullable: true })
  ubicacionFisica: string | null;

  @ApiProperty({ type: 'object', additionalProperties: { oneOf: [{ type: 'string' }, { type: 'number' }] } })
  datos: Record<string, string | number | null>;

  @ApiProperty({ type: () => [WorkPeriodDto], description: 'Períodos laborales que acredita (Sección 04)' })
  periodos: WorkPeriodDto[];

  @ApiProperty({ enum: NIVELES_ACCESO })
  nivelAcceso: NivelAccesoValor;

  @ApiProperty({ enum: ESTADOS_DOCUMENTO })
  estado: EstadoDocumentoValor;

  @ApiProperty({ type: String, nullable: true })
  detalleError: string | null;

  @ApiProperty({ type: String, nullable: true })
  motivoAnulacion: string | null;

  @ApiProperty()
  creadoPor: string;

  @ApiProperty({ format: 'date-time' })
  creadoEn: string;

  @ApiProperty({ type: String, nullable: true })
  modificadoPor: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  modificadoEn: string | null;

  @ApiProperty({ type: String, nullable: true })
  motivoModificacion: string | null;

  @ApiProperty()
  reintentable: boolean;

  @ApiProperty()
  editable: boolean;

  @ApiProperty({ description: 'Registrado sin PDF: se le puede adjuntar el archivo' })
  adjuntable: boolean;

  @ApiProperty({ type: [FileVersionDto] })
  versiones: FileVersionDto[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Vínculo laboral que sustenta' })
  vinculoId: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Quién confirmó el reingreso, movimiento o cese' })
  confirmadoPor: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmadoEn: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Movimiento laboral que confirmó' })
  movimientoId: string | null;
}

export class HistoryChangeDto {
  @ApiProperty()
  campo: string;

  @ApiProperty({ type: String, nullable: true })
  antes: string | null;

  @ApiProperty({ type: String, nullable: true })
  despues: string | null;
}

export class DocumentHistoryEntryDto {
  @ApiProperty({ format: 'date-time' })
  fecha: string;

  @ApiProperty({ description: 'Qué se hizo con el documento' })
  evento: string;

  @ApiProperty({ type: String, nullable: true })
  usuario: string | null;

  @ApiProperty({ type: String, nullable: true })
  motivo: string | null;

  @ApiProperty({ type: [HistoryChangeDto] })
  cambios: HistoryChangeDto[];
}

export class LegajoSectionDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  numero: number;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  descripcion: string;

  @ApiProperty({ type: [SectionFieldDto] })
  campos: SectionFieldDto[];

  @ApiProperty({ type: [DocumentTypeDto] })
  tipos: DocumentTypeDto[];

  @ApiProperty()
  total: number;

  @ApiProperty({ description: 'El rol de la cuenta no puede consultar esta sección' })
  restringida: boolean;
}

export class LegajoDto {
  @ApiProperty({ type: [LegajoSectionDto] })
  secciones: LegajoSectionDto[];

  @ApiProperty({ type: [DocumentDto] })
  documentos: DocumentDto[];
}
