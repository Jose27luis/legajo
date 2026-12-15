import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { datosCliente } from '../common/client';
import { Requiere, SesionActual } from '../common/decorators';
import type { SesionActiva } from '../common/session';
import { WorkerInternalAreaInputDto } from './dto/catalog-input.dto';
import { InternalAreasService } from './internal-areas.service';

const ID = new ParseUUIDPipe({ version: '4' });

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
