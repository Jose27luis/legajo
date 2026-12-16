import { ApiProperty } from '@nestjs/swagger';
import { ROLES_ARCHIVO, type RolArchivoValor } from './create-user.dto';

export class RoleSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  nombre: string;
}

export class RoleDto extends RoleSummaryDto {
  @ApiProperty()
  descripcion: string;
}

export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  usuario: string;

  @ApiProperty()
  nombreCompleto: string;

  @ApiProperty()
  correo: string;

  @ApiProperty({ type: RoleSummaryDto })
  rol: RoleSummaryDto;

  @ApiProperty()
  activo: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  bloqueadoHasta: string | null;

  @ApiProperty()
  debeCambiarClave: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  ultimoAcceso: string | null;

  @ApiProperty({ format: 'date-time' })
  creadoEn: string;

  @ApiProperty()
  moduloLegajos: boolean;

  @ApiProperty()
  moduloArchivo: boolean;

  @ApiProperty({ type: () => LinkedWorkerDto, nullable: true })
  trabajador: LinkedWorkerDto | null;

  @ApiProperty({ type: () => [ArchiveAreaDto] })
  areasArchivo: ArchiveAreaDto[];

  @ApiProperty({ enum: ROLES_ARCHIVO, nullable: true, description: 'Rol en el archivo documental' })
  rolArchivo: RolArchivoValor | null;

  @ApiProperty({ description: 'El operador documental puede subir documentos en el archivo de los trabajadores de sus áreas' })
  archivoPuedeSubir: boolean;

  @ApiProperty({ description: 'Ve el archivo documental de todo el personal, por su rol de legajos o por ser administrador documental' })
  archivoCompleto: boolean;
}

export class LinkedWorkerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  numeroDoc: string;
}

export class ArchiveAreaDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  nombre: string;
}

export class TemporaryPasswordDto {
  @ApiProperty({ type: UserDto })
  usuario: UserDto;

  @ApiProperty({ description: 'Se muestra una sola vez' })
  claveTemporal: string;
}
