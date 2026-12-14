import { inject } from '@angular/core';
import { Router, type CanActivateFn, type CanMatchFn } from '@angular/router';
import { rutaSeccion } from './labels';
import { SessionService } from './session.service';

export const autenticadoGuard: CanMatchFn = async () => {
  const sesion = inject(SessionService);
  const router = inject(Router);
  const usuario = await sesion.asegurar();
  return usuario === null ? router.createUrlTree(['/login']) : true;
};

export const claveAlDiaGuard: CanMatchFn = () => {
  const sesion = inject(SessionService);
  const router = inject(Router);
  return sesion.usuario()?.debeCambiarClave === true ? router.createUrlTree(['/change-password']) : true;
};

export function permisoGuard(permiso: string): CanMatchFn {
  return () => {
    const sesion = inject(SessionService);
    const router = inject(Router);
    return sesion.tiene(permiso) ? true : router.createUrlTree(['/']);
  };
}

export const archivoGuard: CanMatchFn = () => {
  const sesion = inject(SessionService);
  return sesion.veArchivo() ? true : inject(Router).createUrlTree(['/']);
};

export const legajosGuard: CanMatchFn = () => {
  const sesion = inject(SessionService);
  if (sesion.usaLegajos()) {
    return true;
  }
  return inject(Router).createUrlTree([sesion.veArchivo() ? '/my-archive' : '/profile']);
};

export const seccionCanonicaGuard: CanActivateFn = (ruta) => {
  const texto = ruta.paramMap.get('numero') ?? '';
  const trabajadorId = ruta.parent?.paramMap.get('id') ?? '';
  const numero = Number(texto);
  if (!Number.isInteger(numero) || texto === String(numero)) {
    return true;
  }
  return inject(Router).createUrlTree(rutaSeccion(trabajadorId, numero), { queryParams: ruta.queryParams });
};

export const invitadoGuard: CanMatchFn = async () => {
  const sesion = inject(SessionService);
  const router = inject(Router);
  const usuario = await sesion.asegurar();
  return usuario === null ? true : router.createUrlTree(['/']);
};
