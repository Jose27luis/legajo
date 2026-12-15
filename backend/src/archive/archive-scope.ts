import { Prisma } from '../generated/prisma/client';
import type { SesionActiva } from '../common/session';
import type { PrismaService } from '../prisma/prisma.service';

export const PERMISO_ARCHIVO_VER = 'archivo.ver';
export const PERMISO_ARCHIVO_GESTIONAR = 'archivo.gestionar';

export async function areasConDependientes(prisma: PrismaService, raices: number[]): Promise<number[]> {
  if (raices.length === 0) {
    return [];
  }
  const filas = await prisma.$queryRaw<Array<{ id: number }>>`
    WITH RECURSIVE alcance AS (
      SELECT id FROM area WHERE id IN (${Prisma.join(raices)})
      UNION
      SELECT hija.id FROM area hija JOIN alcance ON hija.padre_id = alcance.id
    )
    SELECT id FROM alcance ORDER BY id`;
  return filas.map((fila) => fila.id);
}

export function esDueno(trabajadorId: string, sesion: SesionActiva): boolean {
  return sesion.moduloArchivo && sesion.trabajadorId === trabajadorId;
}

export function veTodo(sesion: SesionActiva): boolean {
  return sesion.permisos.includes(PERMISO_ARCHIVO_VER) || sesion.permisos.includes(PERMISO_ARCHIVO_GESTIONAR);
}

export function puedeGestionar(trabajadorId: string, sesion: SesionActiva): boolean {
  return sesion.permisos.includes(PERMISO_ARCHIVO_GESTIONAR) || esDueno(trabajadorId, sesion);
}

export function puedeVerArea(unidades: number[], sesion: SesionActiva): boolean {
  return sesion.moduloArchivo && unidades.some((areaId) => sesion.areasArchivo.includes(areaId));
}

export function puedeVer(trabajadorId: string, unidades: number[], sesion: SesionActiva): boolean {
  return veTodo(sesion) || esDueno(trabajadorId, sesion) || puedeVerArea(unidades, sesion);
}

export function tieneAccesoAlArchivo(sesion: SesionActiva): boolean {
  return sesion.moduloArchivo || veTodo(sesion);
}
