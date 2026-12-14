import type { Request } from 'express';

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
}

export interface SolicitudConSesion extends Request {
  sesion?: SesionActiva;
}

export const NOMBRE_COOKIE_SESION = 'legajos_sesion';
