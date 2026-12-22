import { BadRequestException, Injectable } from '@nestjs/common';
import { CONDICIONES_LABORALES } from '../labor-condition-catalog';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class LaborConditionsService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(): Promise<string[]> {
    const registradas = await this.prisma.vinculo.findMany({
      where: { condicionLaboral: { not: null, notIn: [...CONDICIONES_LABORALES] } },
      distinct: ['condicionLaboral'],
      select: { condicionLaboral: true },
      orderBy: { condicionLaboral: 'asc' },
    });
    const adicionales = registradas
      .map((vinculo) => vinculo.condicionLaboral)
      .filter((condicion): condicion is string => condicion !== null);
    return [...CONDICIONES_LABORALES, ...adicionales];
  }

  async exigir(condicion: string | null): Promise<void> {
    if (condicion !== null && !(await this.listar()).includes(condicion)) {
      throw new BadRequestException('La condición laboral no está en la lista');
    }
  }
}
