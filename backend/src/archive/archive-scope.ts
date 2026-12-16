import { Prisma } from '../generated/prisma/client';
import type { SesionActiva } from '../common/session';
import type { PrismaService } from '../prisma/prisma.service';

export const PERMISO_ARCHIVO_VER = 'archivo.ver';
export const PERMISO_ARCHIVO_GESTIONAR = 'archivo.gestionar';

export interface UbicacionTrabajador {
  areaVinculo: number | null;
  areaInterna: number | null;
}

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

export function puedeVerArea(ubicacion: UbicacionTrabajador, sesion: SesionActiva): boolean {
  return (
    sesion.moduloArchivo &&
    [ubicacion.areaVinculo, ubicacion.areaInterna].some((areaId) => areaId !== null && sesion.areasArchivo.includes(areaId))
  );
}

export function esCompaneroDeUnidad(ubicacion: UbicacionTrabajador, sesion: SesionActiva): boolean {
  const unidad = ubicacion.areaInterna ?? ubicacion.areaVinculo;
  return sesion.moduloArchivo && sesion.rolArchivo === 'TRABAJADOR' && sesion.unidadPropia !== null && unidad === sesion.unidadPropia;
}

export function veReservados(trabajadorId: string, ubicacion: UbicacionTrabajador, sesion: SesionActiva): boolean {
  return veTodo(sesion) || esDueno(trabajadorId, sesion) || puedeVerArea(ubicacion, sesion);
}

export function puedeVer(trabajadorId: string, ubicacion: UbicacionTrabajador, sesion: SesionActiva): boolean {
  return veReservados(trabajadorId, ubicacion, sesion) || esCompaneroDeUnidad(ubicacion, sesion);
}

export function puedeSubir(trabajadorId: string, ubicacion: UbicacionTrabajador, sesion: SesionActiva): boolean {
  if (!sesion.moduloArchivo || sesion.rolArchivo === null || sesion.rolArchivo === 'CONSULTOR') {
    return false;
  }
  if (esDueno(trabajadorId, sesion)) {
    return true;
  }
  return sesion.rolArchivo === 'OPERADOR' && sesion.archivoPuedeSubir && puedeVerArea(ubicacion, sesion);
}

export function puedeModificar(creadoPorId: string, sesion: SesionActiva): boolean {
  return sesion.moduloArchivo && sesion.rolArchivo !== 'CONSULTOR' && creadoPorId === sesion.usuarioId;
}

export function tieneAccesoAlArchivo(sesion: SesionActiva): boolean {
  return sesion.moduloArchivo || veTodo(sesion);
}
