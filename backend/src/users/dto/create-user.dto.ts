import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';

export const MAXIMO_AREAS_ARCHIVO = 50;
export const ROLES_ARCHIVO = ['ADMINISTRADOR', 'RESPONSABLE_OFICINA', 'RESPONSABLE_AREA', 'OPERADOR', 'TRABAJADOR', 'CONSULTOR'] as const;
export type RolArchivoValor = (typeof ROLES_ARCHIVO)[number];
export const ROLES_ARCHIVO_CON_AREAS: readonly RolArchivoValor[] = ['RESPONSABLE_OFICINA', 'RESPONSABLE_AREA', 'OPERADOR', 'CONSULTOR'];

const normalizar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);

export class UpdateUserDto {
  @ApiProperty({ minLength: 3, maxLength: 120 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el nombre completo' })
  @Length(3, 120, { message: 'El nombre completo debe tener entre 3 y 120 caracteres' })
  nombreCompleto: string;

  @ApiProperty({ maxLength: 120 })
  @Transform(normalizar)
  @IsEmail({}, { message: 'Ingresa un correo válido' })
  @Length(3, 120, { message: 'El correo no puede superar los 120 caracteres' })
  correo: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Rol de legajos; no va si el módulo de legajos está apagado' })
  @ValidateIf((datos: UpdateUserDto) => datos.moduloLegajos)
  @IsUUID('4', { message: 'Selecciona un rol' })
  rolId: string | null = null;

  @ApiPropertyOptional({ default: true, description: 'Módulo de legajos de personal' })
  @IsOptional()
  @IsBoolean()
  moduloLegajos: boolean = true;

  @ApiPropertyOptional({ default: false, description: 'Módulo de archivo documental' })
  @IsOptional()
  @IsBoolean()
  moduloArchivo: boolean = false;

  @ApiPropertyOptional({ enum: ROLES_ARCHIVO, nullable: true, description: 'Rol en el archivo documental' })
  @ValidateIf((datos: UpdateUserDto) => datos.moduloArchivo)
  @IsIn(ROLES_ARCHIVO, { message: 'Elige el rol en el archivo' })
  rolArchivo: RolArchivoValor | null = null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Trabajador dueño del archivo documental' })
  @ValidateIf((datos: UpdateUserDto) => datos.moduloArchivo)
  @IsUUID('4', { message: 'Elige el trabajador del padrón' })
  trabajadorId: string | null = null;

  @ApiPropertyOptional({ type: [Number], description: 'Áreas, oficinas o direcciones cuyo archivo puede consultar' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_AREAS_ARCHIVO, { message: `Elige hasta ${MAXIMO_AREAS_ARCHIVO} unidades` })
  @IsInt({ each: true })
  @IsPositive({ each: true })
  areasArchivo: number[] = [];

  @ApiPropertyOptional({ description: 'El operador documental puede subir documentos en el archivo de los trabajadores de sus áreas' })
  @IsOptional()
  @IsBoolean()
  archivoPuedeSubir: boolean = false;
}

export class CreateUserDto extends UpdateUserDto {
  @ApiProperty({ minLength: 4, maxLength: 30, description: 'Letras minúsculas, números, punto, guion y guion bajo' })
  @Transform(normalizar)
  @IsString({ message: 'Ingresa el nombre de usuario' })
  @Matches(/^[a-z0-9._-]{4,30}$/, {
    message: 'El usuario debe tener de 4 a 30 caracteres: letras, números, punto, guion o guion bajo',
  })
  usuario: string;
}
