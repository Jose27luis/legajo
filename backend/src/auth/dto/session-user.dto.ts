import { ApiProperty } from '@nestjs/swagger';

export class SessionUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  usuario: string;

  @ApiProperty()
  nombreCompleto: string;

  @ApiProperty()
  correo: string;

  @ApiProperty()
  rol: string;

  @ApiProperty({ type: [String] })
  permisos: string[];

  @ApiProperty()
  debeCambiarClave: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  ultimoAcceso: string | null;

  @ApiProperty({ description: 'Módulo de legajos de personal activo' })
  moduloLegajos: boolean;

  @ApiProperty({ description: 'Módulo de archivo documental activo' })
  moduloArchivo: boolean;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Trabajador dueño del archivo documental del usuario' })
  trabajadorId: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Administrador que ingresó a esta cuenta con el acceso maestro' })
  administrador: string | null;
}

export class MessageDto {
  @ApiProperty()
  mensaje: string;
}
