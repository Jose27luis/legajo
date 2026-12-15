import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, ParseUUIDPipe, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { datosCliente } from '../common/client';
import { Requiere, SesionActual } from '../common/decorators';
import type { SesionActiva } from '../common/session';
import { InternalAreaWorkerDto } from './dto/catalog.dto';
import { InternalAreaWorkersInputDto, WorkerInternalAreaInputDto } from './dto/catalog-input.dto';
import { InternalAreasService } from './internal-areas.service';

const ID = new ParseUUIDPipe({ version: '4' });

@ApiTags('Catálogos')
@Controller('catalogs/areas')
export class InternalAreasController {
  constructor(private readonly areasInternas: InternalAreasService) {}

  @Requiere('catalogos.gestionar')
  @Get(':id/workers')
  @ApiOperation({ summary: 'Trabajadores de la oficina que pueden quedar en esta área interna' })
  @ApiResponse({ status: 200, type: [InternalAreaWorkerDto] })
  async trabajadores(@Param('id', ParseIntPipe) id: number): Promise<InternalAreaWorkerDto[]> {
    return this.areasInternas.trabajadores(id);
  }

  @Requiere('catalogos.gestionar')
  @Put(':id/workers')
  @ApiOperation({ summary: 'Asigna los trabajadores de esta área interna' })
  @ApiResponse({ status: 200, type: [InternalAreaWorkerDto] })
  async asignar(
    @Param('id', ParseIntPipe) id: number,
    @Body() datos: InternalAreaWorkersInputDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<InternalAreaWorkerDto[]> {
    return this.areasInternas.asignar(id, datos.trabajadorIds, sesion, datosCliente(solicitud));
  }
}

@ApiTags('Trabajadores')
@Controller('workers')
export class WorkerInternalAreaController {
  constructor(private readonly areasInternas: InternalAreasService) {}

  @Requiere('personal.editar')
  @Put(':id/internal-area')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Asigna el área interna del trabajador dentro de su oficina' })
  @ApiResponse({ status: 204, description: 'Área interna guardada' })
  async asignar(
    @Param('id', ID) id: string,
    @Body() datos: WorkerInternalAreaInputDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<void> {
    await this.areasInternas.asignarTrabajador(id, datos.areaId, sesion, datosCliente(solicitud));
  }
}
