import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, Min, ValidateNested } from 'class-validator';
import { ESTADOS, MOTIVOS_CESE, TIPOS_PERSONAL, type EstadoValor, type MotivoCeseValor, type TipoPersonalValor } from './worker.dto';
import { LARGO_CONDICION_LABORAL } from '../../labor-condition-catalog';

export const MAXIMO_IMPORTACION = 3000;
export const TIPOS_DOC_IMPORTACION = ['DNI', 'CE'] as const;
export const SEXOS = ['M', 'F'] as const;
export type TipoDocImportacion = (typeof TIPOS_DOC_IMPORTACION)[number];
export type SexoImportacion = (typeof SEXOS)[number];

export class ImportRowDto {
  @ApiProperty({ description: 'Fila del archivo de origen' })
  @IsInt()
  @Min(2)
  fila: number;

  @ApiProperty({ enum: TIPOS_DOC_IMPORTACION })
  @IsIn(TIPOS_DOC_IMPORTACION)
  tipoDocIdentidad: TipoDocImportacion;

  @ApiProperty({ description: 'DNI de 8 dígitos o carné de extranjería de 9 a 12 caracteres' })
  @Matches(/^([0-9]{8}|[A-Z0-9]{9,12})$/, { message: 'El documento debe ser un DNI de 8 dígitos o un carné de 9 a 12 caracteres' })
  numeroDoc: string;

  @ApiProperty({ type: String, enum: SEXOS, nullable: true })
  @IsOptional()
  @IsIn(SEXOS)
  sexo: SexoImportacion | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @IsISO8601({ strict: true })
  fechaNacimiento: string | null;

  @ApiProperty()
  @IsString()
  @Length(1, 100)
  nombres: string;

  @ApiProperty()
  @IsString()
  @Length(1, 80)
  apellidoPaterno: string;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 80)
  apellidoMaterno: string | null;

  @ApiProperty({ enum: TIPOS_PERSONAL })
  @IsIn(TIPOS_PERSONAL)
  tipoPersonal: TipoPersonalValor;

  @ApiProperty({ description: 'Nombre del régimen en el catálogo' })
  @IsString()
  @Length(1, 80)
  regimen: string;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, LARGO_CONDICION_LABORAL)
  condicionLaboral: string | null = null;

  @ApiProperty()
  @IsString()
  @Length(1, 140)
  area: string;

  @ApiProperty()
  @IsString()
  @Length(1, 120)
  cargo: string;

  @ApiProperty({ enum: ESTADOS })
  @IsIn(ESTADOS)
  estado: EstadoValor;

  @ApiProperty({ format: 'date' })
  @IsISO8601({ strict: true })
  fechaIngreso: string;

  @ApiProperty({ enum: MOTIVOS_CESE, nullable: true })
  @IsOptional()
  @IsIn(MOTIVOS_CESE)
  motivoCese: MotivoCeseValor | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @IsISO8601({ strict: true })
  fechaCese: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Grado de instrucción reconocido en el catálogo de formación' })
  @IsOptional()
  @IsString()
  @Length(1, 40)
  gradoInstruccion: string | null = null;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 120)
  profesion: string | null = null;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 40)
  condicionProfesion: string | null = null;

  @ApiProperty({ type: [String], description: 'Avisos que no impiden importar la fila' })
  @IsArray()
  @IsString({ each: true })
  avisos: string[];
}

export class FormationImportDto {
  @ApiProperty({ enum: TIPOS_DOC_IMPORTACION })
  @IsIn(TIPOS_DOC_IMPORTACION)
  tipoDocIdentidad: TipoDocImportacion;

  @ApiProperty()
  @Matches(/^([0-9]{8}|[A-Z0-9]{9,12})$/, { message: 'El documento debe ser un DNI de 8 dígitos o un carné de 9 a 12 caracteres' })
  numeroDoc: string;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, LARGO_CONDICION_LABORAL)
  condicionLaboral: string | null = null;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 40)
  gradoInstruccion: string | null = null;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 120)
  profesion: string | null = null;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 40)
  condicionProfesion: string | null = null;
}

export class RetireCandidateDto {
  @ApiProperty({ format: 'uuid' })
  trabajadorId: string;

  @ApiProperty({ enum: TIPOS_DOC_IMPORTACION })
  tipoDocIdentidad: TipoDocImportacion;

  @ApiProperty()
  numeroDoc: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  area: string;

  @ApiProperty()
  cargo: string;

  @ApiProperty()
  regimen: string;

  @ApiProperty({ format: 'date', description: 'Inicio del vínculo vigente' })
  fechaIngreso: string;
}

export class ImportPreviewDto {
  @ApiProperty({ type: [ImportRowDto] })
  validos: ImportRowDto[];

  @ApiProperty({ description: 'El archivo es el padrón INFORHUS completo y se comparó con el personal activo' })
  padron: boolean;

  @ApiProperty({ type: [RetireCandidateDto], description: 'Trabajadores activos que ya no figuran en el padrón' })
  cesar: RetireCandidateDto[];

  @ApiProperty({ type: [String], description: 'Trabajadores cesados que figuran en el padrón' })
  reaparecen: string[];

  @ApiProperty({ type: [String], description: 'Documentos del padrón, como TIPO:NUMERO' })
  documentosPadron: string[];

  @ApiProperty({ type: [FormationImportDto], description: 'Trabajadores ya registrados a los que se completarán la condición laboral o la formación' })
  completar: FormationImportDto[];

  @ApiProperty({ type: [String] })
  observaciones: string[];

  @ApiProperty()
  total: number;
}

export class RetireInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  trabajadorId: string;

  @ApiProperty({ enum: MOTIVOS_CESE })
  @IsIn(MOTIVOS_CESE, { message: 'Elige un motivo de cese válido' })
  motivo: MotivoCeseValor;
}

export class ImportCommitDto {
  @ApiProperty({ type: [ImportRowDto] })
  @IsArray()
  @ArrayMaxSize(MAXIMO_IMPORTACION, { message: `Máximo ${MAXIMO_IMPORTACION} trabajadores por importación` })
  @ValidateNested({ each: true })
  @Type(() => ImportRowDto)
  filas: ImportRowDto[];

  @ApiProperty({ type: [FormationImportDto], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_IMPORTACION, { message: `Máximo ${MAXIMO_IMPORTACION} trabajadores por importación` })
  @ValidateNested({ each: true })
  @Type(() => FormationImportDto)
  completar: FormationImportDto[] = [];

  @ApiProperty({ type: [RetireInputDto], required: false, description: 'Trabajadores activos que se cesan por no figurar en el padrón' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_IMPORTACION, { message: `Máximo ${MAXIMO_IMPORTACION} ceses por importación` })
  @ValidateNested({ each: true })
  @Type(() => RetireInputDto)
  cesar: RetireInputDto[] = [];

  @ApiProperty({ type: [String], required: false, description: 'Documentos del padrón, como TIPO:NUMERO' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_IMPORTACION)
  @Matches(/^(DNI:[0-9]{8}|CE:[A-Z0-9]{9,12})$/, { each: true })
  documentosPadron: string[] = [];
}

export class ImportResultDto {
  @ApiProperty()
  importados: number;

  @ApiProperty({ description: 'Trabajadores cesados por no figurar en el padrón' })
  cesados: number;

  @ApiProperty({ description: 'Trabajadores ya registrados a los que se completaron la condición laboral o la formación' })
  completados: number;

  @ApiProperty({ description: 'Áreas y cargos que se agregaron a los catálogos' })
  catalogosCreados: number;
}
