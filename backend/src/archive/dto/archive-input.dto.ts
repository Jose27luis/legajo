import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ROLES_ARCHIVO } from '../../users/dto/create-user.dto';
import { ESTADOS, type EstadoValor } from '../../workers/dto/worker.dto';

export const TIPOS_USUARIO_ARCHIVO = [...ROLES_ARCHIVO, 'SIN_ACCESO'] as const;
export type TipoUsuarioArchivo = (typeof TIPOS_USUARIO_ARCHIVO)[number];
export const CATEGORIAS_ARCHIVO = ['RESOLUCION', 'INFORME', 'MEMORANDO', 'OFICIO', 'ACTA', 'OTRO'] as const;
export const PROCEDENCIAS_ARCHIVO = ['EMITIDO', 'RECIBIDO'] as const;
export const CLASES_ARCHIVO = ['NORMAL', 'REQUERIMIENTO'] as const;
export const TIPOS_RESOLUCION = ['RAR', 'RDR'] as const;
export const CATEGORIAS_CON_CLASE: readonly CategoriaArchivoValor[] = ['INFORME', 'MEMORANDO', 'OFICIO'];
export const MAXIMO_AREAS_NOTIFICADAS = 60;
const MONTO_MAXIMO = 9999999999.99;

export type CategoriaArchivoValor = (typeof CATEGORIAS_ARCHIVO)[number];
export type ProcedenciaArchivoValor = (typeof PROCEDENCIAS_ARCHIVO)[number];
export type ClaseArchivoValor = (typeof CLASES_ARCHIVO)[number];
export type TipoResolucionValor = (typeof TIPOS_RESOLUCION)[number];

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const opcional = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') {
    return value;
  }
  const limpio = value.trim().replace(/\s+/g, ' ');
  return limpio === '' ? null : limpio;
};

export class SaveArchiveDocumentDto {
  @ApiProperty({ enum: CATEGORIAS_ARCHIVO })
  @IsIn(CATEGORIAS_ARCHIVO, { message: 'Elige la sección documental' })
  categoria: CategoriaArchivoValor;

  @ApiProperty({ enum: PROCEDENCIAS_ARCHIVO })
  @IsIn(PROCEDENCIAS_ARCHIVO, { message: 'Indica si el documento fue emitido o recibido' })
  procedencia: ProcedenciaArchivoValor;

  @ApiPropertyOptional({ enum: CLASES_ARCHIVO, nullable: true, description: 'Solo informes, memorandos y oficios' })
  @ValidateIf((datos: SaveArchiveDocumentDto) => CATEGORIAS_CON_CLASE.includes(datos.categoria))
  @IsIn(CLASES_ARCHIVO, { message: 'Indica si es un documento normal o un requerimiento' })
  clase: ClaseArchivoValor | null = null;

  @ApiProperty({ maxLength: 60 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el número del documento' })
  @Length(1, 60, { message: 'El número debe tener hasta 60 caracteres' })
  numero: string;

  @ApiProperty({ format: 'date' })
  @IsISO8601({ strict: true }, { message: 'Ingresa la fecha de emisión' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ingresa la fecha de emisión' })
  fechaEmision: string;

  @ApiProperty({ minLength: 3, maxLength: 300 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el asunto' })
  @Length(3, 300, { message: 'El asunto debe tener entre 3 y 300 caracteres' })
  asunto: string;

  @ApiPropertyOptional({ type: String, maxLength: 300, nullable: true })
  @Transform(opcional)
  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'La referencia puede tener hasta 300 caracteres' })
  referencia: string | null = null;

  @ApiProperty({ minLength: 2, maxLength: 200 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el remitente' })
  @Length(2, 200, { message: 'El remitente debe tener entre 2 y 200 caracteres' })
  remitente: string;

  @ApiProperty({ minLength: 2, maxLength: 200 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el destinatario' })
  @Length(2, 200, { message: 'El destinatario debe tener entre 2 y 200 caracteres' })
  destinatario: string;

  @ApiPropertyOptional({ type: String, maxLength: 20, nullable: true, description: 'Solo requerimientos' })
  @ValidateIf((datos: SaveArchiveDocumentDto) => datos.clase === 'REQUERIMIENTO' && CATEGORIAS_CON_CLASE.includes(datos.categoria))
  @Transform(recortar)
  @IsString({ message: 'Ingresa la meta' })
  @Length(1, 20, { message: 'La meta puede tener hasta 20 caracteres' })
  meta: string | null = null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Solo requerimientos, en soles' })
  @ValidateIf((datos: SaveArchiveDocumentDto) => datos.clase === 'REQUERIMIENTO' && CATEGORIAS_CON_CLASE.includes(datos.categoria))
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'Ingresa el monto con hasta 2 decimales' })
  @Min(0, { message: 'El monto no puede ser negativo' })
  @Max(MONTO_MAXIMO, { message: 'El monto es demasiado alto' })
  monto: number | null = null;

  @ApiPropertyOptional({ enum: TIPOS_RESOLUCION, nullable: true, description: 'Solo resoluciones' })
  @ValidateIf((datos: SaveArchiveDocumentDto) => datos.categoria === 'RESOLUCION')
  @IsIn(TIPOS_RESOLUCION, { message: 'Elige el tipo de resolución' })
  tipoResolucion: TipoResolucionValor | null = null;

  @ApiPropertyOptional({ type: String, maxLength: 500, nullable: true })
  @Transform(opcional)
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Las observaciones pueden tener hasta 500 caracteres' })
  observaciones: string | null = null;

  @ApiPropertyOptional({ description: 'Reservado: no lo ven los compañeros de unidad del trabajador' })
  @IsOptional()
  @IsBoolean()
  reservado: boolean = false;

  @ApiPropertyOptional({ type: [Number], description: 'Áreas a notificar; solo resoluciones' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_AREAS_NOTIFICADAS, { message: `Elige hasta ${MAXIMO_AREAS_NOTIFICADAS} áreas` })
  @IsInt({ each: true })
  @IsPositive({ each: true })
  areasNotificadas: number[] = [];
}

export class CreateArchiveDocumentDto extends SaveArchiveDocumentDto {
  @ApiProperty({ description: 'Identificador de la subida tus del PDF' })
  @Matches(/^[a-f0-9]{32}$/, { message: 'Selecciona el PDF' })
  subidaId: string;
}

export class ReplaceArchivePdfDto {
  @ApiProperty({ description: 'Identificador de la subida tus del PDF' })
  @Matches(/^[a-f0-9]{32}$/, { message: 'Selecciona el PDF' })
  subidaId: string;
}

export class VoidArchiveDocumentDto {
  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(recortar)
  @IsString({ message: 'Indica el motivo' })
  @Length(5, 500, { message: 'Indica el motivo (mínimo 5 caracteres)' })
  motivo: string;
}

export class NotificationInputDto {
  @ApiProperty()
  @IsInt()
  @IsPositive()
  areaId: number;

  @ApiProperty()
  @IsBoolean()
  notificada: boolean;
}

export class TrackingInputDto {
  @ApiProperty()
  @IsBoolean()
  entregado: boolean;

  @ApiProperty()
  @IsBoolean()
  archivado: boolean;

  @ApiProperty()
  @IsBoolean()
  enLegajo: boolean;

  @ApiProperty({ type: [NotificationInputDto] })
  @IsArray()
  @ArrayMaxSize(MAXIMO_AREAS_NOTIFICADAS, { message: `Elige hasta ${MAXIMO_AREAS_NOTIFICADAS} áreas` })
  @ValidateNested({ each: true })
  @Type(() => NotificationInputDto)
  notificaciones: NotificationInputDto[];
}

export class ArchivePeopleQueryDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @Transform(opcional)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q: string | null = null;
}

export class ArchiveWorkersQueryDto {
  @ApiPropertyOptional({ maxLength: 80 })
  @Transform(opcional)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q: string | null = null;

  @ApiPropertyOptional({ enum: ESTADOS })
  @IsOptional()
  @IsIn(ESTADOS)
  estado: EstadoValor | null = null;

  @ApiPropertyOptional({ enum: TIPOS_USUARIO_ARCHIVO })
  @IsOptional()
  @IsIn(TIPOS_USUARIO_ARCHIVO)
  tipoUsuario: TipoUsuarioArchivo | null = null;
}
