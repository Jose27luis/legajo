import type { Request } from 'express';
import type { RolArchivoValor } from '../users/dto/create-user.dto';

export interface SesionActiva {
  sid: string;
  usuarioId: string;
  rol: string;
  permisos: string[];
  debeCambiarClave: boolean;
  creadaEn: string;
  seccionesRestringidas: number[];
  moduloLegajos: boolean;
  moduloArchivo: boolean;
  trabajadorId: string | null;
  areasArchivo: number[];
  rolArchivo: RolArchivoValor | null;
  archivoPuedeSubir: boolean;
  unidadPropia: number | null;
}

export interface SolicitudConSesion extends Request {
  sesion?: SesionActiva;
}

export const NOMBRE_COOKIE_SESION = 'legajos_sesion';
