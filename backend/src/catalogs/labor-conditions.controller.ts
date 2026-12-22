import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LaborConditionsService } from './labor-conditions.service';

@ApiTags('Catálogos')
@Controller('catalogs')
export class LaborConditionsController {
  constructor(private readonly condiciones: LaborConditionsService) {}

  @Get('labor-conditions')
  @ApiOperation({ summary: 'Condiciones laborales que se pueden elegir en un vínculo' })
  @ApiResponse({ status: 200, type: [String] })
  async listar(): Promise<string[]> {
    return this.condiciones.listar();
  }
}
