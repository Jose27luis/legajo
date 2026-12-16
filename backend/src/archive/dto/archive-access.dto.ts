import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsPositive, IsString, IsUUID, Length, Matches } from 'class-validator';
import { MAXIMO_AREAS_ARCHIVO, ROLES_ARCHIVO, type RolArchivoValor } from '../../users/dto/create-user.dto';

const normalizar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);

export class ArchiveAccessInputDto {
  @ApiProperty({ enum: ROLES_ARCHIVO })
  @IsIn(ROLES_ARCHIVO, { message: 'Elige el rol en el archivo' })
  rolArchivo: RolArchivoValor;

  @ApiProperty({ format: 'uuid', description: 'Trabajador del padrón dueño del archivo' })
  @IsUUID('4', { message: 'Elige el trabajador del padrón' })
  trabajadorId: string;

  @ApiProperty({ type: [Number], description: 'Áreas a cargo del jefe de área' })
  @IsArray()
  @ArrayMaxSize(MAXIMO_AREAS_ARCHIVO, { message: `Elige hasta ${MAXIMO_AREAS_ARCHIVO} áreas` })
  @IsInt({ each: true })
  @IsPositive({ each: true })
  areasArchivo: number[];

  @ApiPropertyOptional({ description: 'El operador documental puede subir documentos en el archivo de los trabajadores de sus áreas' })
  @IsOptional()
  @IsBoolean()
  archivoPuedeSubir: boolean = false;
}

export class CreateArchiveAccountDto extends ArchiveAccessInputDto {
  @ApiProperty({ minLength: 4, maxLength: 30, description: 'Letras minúsculas, números, punto, guion y guion bajo' })
  @Transform(normalizar)
  @IsString({ message: 'Ingresa el nombre de usuario' })
  @Matches(/^[a-z0-9._-]{4,30}$/, {
    message: 'El usuario debe tener de 4 a 30 caracteres: letras, números, punto, guion o guion bajo',
  })
  usuario: string;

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
}

export class InternalAreaUpdateDto {
  @ApiProperty({ minLength: 2, maxLength: 140 })
  @Transform(recortar)
  @IsString({ message: 'Ingresa el nombre del área' })
  @Length(2, 140, { message: 'El nombre debe tener entre 2 y 140 caracteres' })
  nombre: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Trabajador responsable, solo informativo' })
  @IsOptional()
  @IsUUID('4', { message: 'Elige un responsable del padrón' })
  responsableId: string | null = null;
}

export class InternalAreaInputDto extends InternalAreaUpdateDto {
  @ApiProperty({ description: 'Oficina o dirección a la que pertenece' })
  @IsInt({ message: 'Elige la oficina' })
  @IsPositive({ message: 'Elige la oficina' })
  padreId: number;
}
