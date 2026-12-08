import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { NIVELES_ACCESO, type NivelAccesoValor } from './document.dto';

const vacioANulo = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') {
    return value;
  }
  const limpio = value.trim().replace(/\s+/g, ' ');
  return limpio === '' ? null : limpio;
};
const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const fechaMensaje = { message: 'Usa una fecha válida (AAAA-MM-DD)' };
const SUBIDA = /^[a-f0-9]{32}$/;

export const MAXIMO_PERIODOS = 30;

export class WorkPeriodInputDto {
  @ApiProperty({ maxLength: 220 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el cargo desempeñado' })
  @Length(1, 220, { message: 'Ingresa el cargo desempeñado (hasta 220 caracteres)' })
  cargo: string;

  @ApiProperty({ maxLength: 250, description: 'Texto libre: establecimiento, institución, empresa u oficina' })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el lugar donde laboró' })
  @Length(1, 250, { message: 'Ingresa el lugar donde laboró (hasta 250 caracteres)' })
  lugar: string;

  @ApiProperty({ format: 'date' })
  @IsISO8601({ strict: true }, { message: 'Ingresa la fecha de inicio del período (AAAA-MM-DD)' })
  inicio: string;

  @ApiProperty({ format: 'date' })
  @IsISO8601({ strict: true }, { message: 'Ingresa la fecha de término del período (AAAA-MM-DD)' })
  fin: string;
}

export class DocumentFieldsDto {
  @ApiProperty()
  @IsInt({ message: 'Selecciona el tipo de documento' })
  @IsPositive({ message: 'Selecciona el tipo de documento' })
  tipoDocumentoId: number;

  @ApiPropertyOptional({ maxLength: 60 })
  @Transform(vacioANulo)
  @IsOptional()
  @IsString()
  @Length(1, 60)
  numero: string | null = null;

  @ApiPropertyOptional({ format: 'date' })
  @Transform(vacioANulo)
  @IsOptional()
  @IsISO8601({ strict: true }, fechaMensaje)
  fechaEmision: string | null = null;

  @ApiPropertyOptional({ format: 'date' })
  @Transform(vacioANulo)
  @IsOptional()
  @IsISO8601({ strict: true }, fechaMensaje)
  fechaVencimiento: string | null = null;

  @ApiPropertyOptional({ maxLength: 160 })
  @Transform(vacioANulo)
  @IsOptional()
  @IsString()
  @Length(1, 160)
  emisor: string | null = null;

  @ApiPropertyOptional({ maxLength: 500 })
  @Transform(vacioANulo)
  @IsOptional()
  @IsString()
  @Length(1, 500)
  observaciones: string | null = null;

  @ApiPropertyOptional({ maxLength: 120 })
  @Transform(vacioANulo)
  @IsOptional()
  @IsString()
  @Length(1, 120)
  ubicacionFisica: string | null = null;

  @ApiProperty({ enum: NIVELES_ACCESO })
  @IsIn(NIVELES_ACCESO, { message: 'Nivel de acceso no válido' })
  nivelAcceso: NivelAccesoValor = 'NORMAL';

  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Campos propios de la sección' })
  @IsObject()
  datos: Record<string, unknown> = {};

  @ApiPropertyOptional({
    type: () => [WorkPeriodInputDto],
    maxItems: MAXIMO_PERIODOS,
    description: 'Períodos laborales que acredita el documento; solo en los tipos con períodos laborales',
  })
  @IsArray()
  @ArrayMaxSize(MAXIMO_PERIODOS, { message: `Un documento acredita hasta ${MAXIMO_PERIODOS} períodos laborales` })
  @ValidateNested({ each: true })
  @Type(() => WorkPeriodInputDto)
  periodos: WorkPeriodInputDto[] = [];
}

export class CreateDocumentDto extends DocumentFieldsDto {
  @ApiPropertyOptional({ default: false, description: 'Registra solo los datos de un documento laboral, sin PDF' })
  @IsOptional()
  @IsBoolean({ message: 'Indica si se registra sin PDF' })
  sinArchivo: boolean = false;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Identificador de la subida tus completada; no va si se registra sin PDF' })
  @ValidateIf((datos: CreateDocumentDto) => datos.sinArchivo !== true)
  @Matches(SUBIDA, { message: 'Elige el PDF que vas a registrar' })
  subidaId: string | null = null;

  @ApiPropertyOptional({ format: 'uuid', description: 'Vínculo del historial que sustenta el documento' })
  @Transform(vacioANulo)
  @IsOptional()
  @IsUUID('4', { message: 'El vínculo no es válido' })
  vinculoId: string | null = null;
}

export class PreviewDocumentDto extends DocumentFieldsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Vínculo del historial que sustentaría el documento' })
  @Transform(vacioANulo)
  @IsOptional()
  @IsUUID('4', { message: 'El vínculo no es válido' })
  vinculoId: string | null = null;
}

export class UpdateDocumentDto extends DocumentFieldsDto {
  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(recortar)
  @IsString({ message: 'Explica qué se corrigió' })
  @Length(5, 500, { message: 'Explica qué se corrigió (mínimo 5 caracteres)' })
  motivo: string;
}

export class VoidDocumentDto {
  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(recortar)
  @IsString({ message: 'Indica el motivo' })
  @Length(5, 500, { message: 'Indica el motivo (mínimo 5 caracteres)' })
  motivo: string;
}

export class DeleteDocumentDto {
  @ApiProperty({ minLength: 10, maxLength: 500 })
  @Transform(recortar)
  @IsString({ message: 'Indica el motivo' })
  @Length(10, 500, { message: 'Indica el motivo de la eliminación (mínimo 10 caracteres)' })
  motivo: string;

  @ApiProperty({ minLength: 1, maxLength: 200, description: 'Contraseña del usuario que elimina' })
  @IsString({ message: 'Ingresa tu contraseña' })
  @Length(1, 200, { message: 'Ingresa tu contraseña' })
  clave: string;
}

export class AttachDocumentDto {
  @ApiProperty()
  @Matches(SUBIDA, { message: 'La subida no es válida' })
  subidaId: string;
}

export class ReplaceDocumentDto extends VoidDocumentDto {
  @ApiProperty()
  @Matches(SUBIDA, { message: 'La subida no es válida' })
  subidaId: string;
}
