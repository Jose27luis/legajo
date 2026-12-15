import { ApiProperty } from '@nestjs/swagger';

export const ACCESOS_ARCHIVO_TODO = ['LECTURA', 'GESTION'] as const;
export type AccesoArchivoTodo = (typeof ACCESOS_ARCHIVO_TODO)[number];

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

  @ApiProperty({ description: 'Interruptor: ver el archivo de todo el personal' })
  archivoVerTodo: boolean;

  @ApiProperty({ description: 'Interruptor: registrar y corregir en todos los archivos' })
  archivoGestionarTodo: boolean;

  @ApiProperty({ enum: ACCESOS_ARCHIVO_TODO, nullable: true, description: 'Acceso al archivo de todo el personal, por rol o por interruptor' })
  archivoTodo: AccesoArchivoTodo | null;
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
