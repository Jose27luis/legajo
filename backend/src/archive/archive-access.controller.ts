import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { OrganizationService } from '../catalogs/organization.service';
import { InternalAreasService } from '../catalogs/internal-areas.service';
import { AreaDto, InternalAreaWorkerDto } from '../catalogs/dto/catalog.dto';
import { InternalAreaWorkersInputDto } from '../catalogs/dto/catalog-input.dto';
import { datosCliente } from '../common/client';
import { Requiere, SesionActual } from '../common/decorators';
import type { SesionActiva } from '../common/session';
import { TemporaryPasswordDto, UserDto } from '../users/dto/user.dto';
import { UsersService } from '../users/users.service';
import { ArchiveAccessInputDto, CreateArchiveAccountDto, InternalAreaInputDto, InternalAreaUpdateDto } from './dto/archive-access.dto';

const ID = new ParseUUIDPipe({ version: '4' });

@ApiTags('Archivo documental')
@Controller('archive')
export class ArchiveAccessController {
  constructor(
    private readonly usuarios: UsersService,
    private readonly organizacion: OrganizationService,
    private readonly areasInternas: InternalAreasService,
  ) {}

  @Requiere('archivo.gestionar')
  @Get('access')
  @ApiOperation({ summary: 'Cuentas activas y su acceso al archivo documental' })
  @ApiResponse({ status: 200, type: [UserDto] })
  async accesos(): Promise<UserDto[]> {
    return this.usuarios.listarActivos();
  }

  @Requiere('archivo.gestionar')
  @Post('access')
  @ApiOperation({ summary: 'Crea una cuenta solo con el archivo documental' })
  @ApiResponse({ status: 201, type: TemporaryPasswordDto })
  async crearCuenta(
    @Body() datos: CreateArchiveAccountDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<TemporaryPasswordDto> {
    const { usuario, nombreCompleto, correo, rolArchivo, trabajadorId, areasArchivo, archivoPuedeSubir } = datos;
    return this.usuarios.crearCuentaArchivo(
      { usuario, nombreCompleto, correo },
      { rolArchivo, trabajadorId, areasArchivo, archivoPuedeSubir },
      sesion,
      datosCliente(solicitud),
    );
  }

  @Requiere('archivo.gestionar')
  @Put('access/:usuarioId')
  @ApiOperation({ summary: 'Da o cambia el acceso de una cuenta al archivo documental, sin tocar legajos' })
  @ApiResponse({ status: 200, type: UserDto })
  async asignar(
    @Param('usuarioId', ID) usuarioId: string,
    @Body() datos: ArchiveAccessInputDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<UserDto> {
    return this.usuarios.asignarArchivo(usuarioId, datos, sesion, datosCliente(solicitud));
  }

  @Requiere('archivo.gestionar')
  @Delete('access/:usuarioId')
  @ApiOperation({ summary: 'Quita el archivo documental de una cuenta que también usa legajos' })
  @ApiResponse({ status: 200, type: UserDto })
  async quitar(@Param('usuarioId', ID) usuarioId: string, @SesionActual() sesion: SesionActiva, @Req() solicitud: Request): Promise<UserDto> {
    return this.usuarios.quitarArchivo(usuarioId, sesion, datosCliente(solicitud));
  }

  @Requiere('archivo.gestionar')
  @Post('areas')
  @ApiOperation({ summary: 'Registra un área interna dentro de una oficina o dirección' })
  @ApiResponse({ status: 201, type: AreaDto })
  async crearArea(@Body() datos: InternalAreaInputDto, @SesionActual() sesion: SesionActiva, @Req() solicitud: Request): Promise<AreaDto> {
    await this.areasInternas.exigirOficina(datos.padreId);
    await this.areasInternas.exigirResponsable(datos.responsableId);
    return this.organizacion.crearArea(
      { nombre: datos.nombre, padreId: datos.padreId, tipo: 'AREA', activo: true },
      sesion,
      datosCliente(solicitud),
      datos.responsableId,
    );
  }

  @Requiere('archivo.gestionar')
  @Patch('areas/:id')
  @ApiOperation({ summary: 'Cambia el nombre o el responsable de un área interna' })
  @ApiResponse({ status: 200, type: AreaDto })
  async editarArea(
    @Param('id', ParseIntPipe) id: number,
    @Body() datos: InternalAreaUpdateDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<AreaDto> {
    return this.areasInternas.editarAreaInterna(id, datos.nombre, datos.responsableId, sesion, datosCliente(solicitud));
  }

  @Requiere('archivo.gestionar')
  @Delete('areas/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Elimina un área interna sin trabajadores, accesos ni resoluciones' })
  @ApiResponse({ status: 204, description: 'Área eliminada' })
  async eliminarArea(@Param('id', ParseIntPipe) id: number, @SesionActual() sesion: SesionActiva, @Req() solicitud: Request): Promise<void> {
    await this.areasInternas.exigirEliminable(id);
    await this.organizacion.eliminarArea(id, sesion, datosCliente(solicitud));
  }

  @Requiere('archivo.gestionar')
  @Get('areas/:id/workers')
  @ApiOperation({ summary: 'Trabajadores de la oficina que pueden quedar en esta área interna' })
  @ApiResponse({ status: 200, type: [InternalAreaWorkerDto] })
  async trabajadores(@Param('id', ParseIntPipe) id: number): Promise<InternalAreaWorkerDto[]> {
    return this.areasInternas.trabajadores(id);
  }

  @Requiere('archivo.gestionar')
  @Put('areas/:id/workers')
  @ApiOperation({ summary: 'Asigna los trabajadores de esta área interna' })
  @ApiResponse({ status: 200, type: [InternalAreaWorkerDto] })
  async asignarTrabajadores(
    @Param('id', ParseIntPipe) id: number,
    @Body() datos: InternalAreaWorkersInputDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<InternalAreaWorkerDto[]> {
    return this.areasInternas.asignar(id, datos.trabajadorIds, sesion, datosCliente(solicitud));
  }
}
