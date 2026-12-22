import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { datosCliente } from '../common/client';
import { SesionActual } from '../common/decorators';
import type { SesionActiva } from '../common/session';
import {
  ArchivePeopleQueryDto,
  ArchiveWorkersQueryDto,
  CreateArchiveDocumentDto,
  ReplaceArchivePdfDto,
  SaveArchiveDocumentDto,
  TrackingInputDto,
  VoidArchiveDocumentDto,
} from './dto/archive-input.dto';
import { ArchiveDocumentDto, ArchiveOverviewDto, ArchivePersonDto, ArchiveWorkerSummaryDto } from './dto/archive.dto';
import { ArchiveService } from './archive.service';

const ID = new ParseUUIDPipe({ version: '4' });

@ApiTags('Archivo documental')
@Controller('archive')
export class ArchiveController {
  constructor(private readonly archivo: ArchiveService) {}

  @Get('workers')
  @ApiOperation({ summary: 'Trabajadores cuyo archivo documental puede consultar el usuario' })
  @ApiResponse({ status: 200, type: [ArchiveWorkerSummaryDto] })
  async trabajadores(@Query() consulta: ArchiveWorkersQueryDto, @SesionActual() sesion: SesionActiva): Promise<ArchiveWorkerSummaryDto[]> {
    return this.archivo.trabajadores(consulta, sesion);
  }

  @Get('people')
  @ApiOperation({ summary: 'Personal que se puede elegir como remitente o destinatario' })
  @ApiResponse({ status: 200, type: [ArchivePersonDto] })
  async personas(@Query() consulta: ArchivePeopleQueryDto, @SesionActual() sesion: SesionActiva): Promise<ArchivePersonDto[]> {
    return this.archivo.personas(consulta.q, sesion);
  }

  @Get('workers/:trabajadorId')
  @ApiOperation({ summary: 'Archivo documental de un trabajador con conteo por sección' })
  @ApiResponse({ status: 200, type: ArchiveOverviewDto })
  async resumen(
    @Param('trabajadorId', ID) trabajadorId: string,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<ArchiveOverviewDto> {
    return this.archivo.resumen(trabajadorId, sesion, datosCliente(solicitud));
  }

  @Post('workers/:trabajadorId/documents')
  @ApiOperation({ summary: 'Registra un documento en el archivo con su PDF' })
  @ApiResponse({ status: 201, type: ArchiveDocumentDto })
  async registrar(
    @Param('trabajadorId', ID) trabajadorId: string,
    @Body() datos: CreateArchiveDocumentDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<ArchiveDocumentDto> {
    return this.archivo.registrar(trabajadorId, datos, sesion, datosCliente(solicitud));
  }

  @Patch('documents/:id')
  @ApiOperation({ summary: 'Corrige los datos de un documento del archivo' })
  @ApiResponse({ status: 200, type: ArchiveDocumentDto })
  async editar(
    @Param('id', ID) id: string,
    @Body() datos: SaveArchiveDocumentDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<ArchiveDocumentDto> {
    return this.archivo.editar(id, datos, sesion, datosCliente(solicitud));
  }

  @Put('documents/:id/tracking')
  @ApiOperation({ summary: 'Actualiza el seguimiento de una resolución' })
  @ApiResponse({ status: 200, type: ArchiveDocumentDto })
  async seguimiento(
    @Param('id', ID) id: string,
    @Body() datos: TrackingInputDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<ArchiveDocumentDto> {
    return this.archivo.seguimiento(id, datos, sesion, datosCliente(solicitud));
  }

  @Post('documents/:id/void')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Anula un documento del archivo con motivo' })
  @ApiResponse({ status: 200, type: ArchiveDocumentDto })
  async anular(
    @Param('id', ID) id: string,
    @Body() datos: VoidArchiveDocumentDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<ArchiveDocumentDto> {
    return this.archivo.anular(id, datos, sesion, datosCliente(solicitud));
  }

  @Post('documents/:id/replace')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sube una nueva versión del PDF' })
  @ApiResponse({ status: 200, type: ArchiveDocumentDto })
  async reemplazar(
    @Param('id', ID) id: string,
    @Body() datos: ReplaceArchivePdfDto,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
  ): Promise<ArchiveDocumentDto> {
    return this.archivo.reemplazar(id, datos, sesion, datosCliente(solicitud));
  }

  @Get('documents/:id/file')
  @ApiQuery({ name: 'download', required: false, enum: ['1'] })
  @ApiOperation({ summary: 'Entrega el PDF por nginx (en línea o como descarga)' })
  @ApiResponse({ status: 200, description: 'PDF' })
  async pdf(
    @Param('id', ID) id: string,
    @Query('download') descargar: string | undefined,
    @SesionActual() sesion: SesionActiva,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    const descarga = descargar === '1';
    const archivo = await this.archivo.pdf(id, descarga, sesion, datosCliente(solicitud));
    respuesta.setHeader('Content-Type', 'application/pdf');
    respuesta.setHeader('Content-Disposition', `${descarga ? 'attachment' : 'inline'}; filename="${archivo.nombre}"`);
    respuesta.setHeader('Cache-Control', 'private, no-store');
    respuesta.setHeader('X-Accel-Redirect', `/internal/files/${archivo.ruta}`);
    respuesta.end();
  }
}
