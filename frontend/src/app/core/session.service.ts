import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { UsuarioSesion } from './models';

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  private readonly estado = signal<UsuarioSesion | null>(null);
  private verificacion: Promise<UsuarioSesion | null> | null = null;

  readonly usuario = this.estado.asReadonly();
  readonly autenticado = computed(() => this.estado() !== null);

  asegurar(): Promise<UsuarioSesion | null> {
    const actual = this.estado();
    if (actual !== null) {
      return Promise.resolve(actual);
    }
    this.verificacion ??= firstValueFrom(this.http.get<UsuarioSesion>('/api/auth/me'))
      .then(
        (usuario) => {
          this.estado.set(usuario);
          return usuario;
        },
        () => null,
      )
      .finally(() => {
        this.verificacion = null;
      });
    return this.verificacion;
  }

  async iniciar(identificador: string, clave: string): Promise<UsuarioSesion> {
    const usuario = await firstValueFrom(this.http.post<UsuarioSesion>('/api/auth/login', { identificador, clave }));
    this.estado.set(usuario);
    return usuario;
  }

  async ingresarComo(usuarioId: string): Promise<void> {
    await firstValueFrom(this.http.post<UsuarioSesion>(`/api/auth/enter/${usuarioId}`, {}));
  }

  async volver(): Promise<void> {
    await firstValueFrom(this.http.post<UsuarioSesion>('/api/auth/return', {}));
  }

  async cambiarClave(claveActual: string, claveNueva: string): Promise<UsuarioSesion> {
    const usuario = await firstValueFrom(this.http.post<UsuarioSesion>('/api/auth/change-password', { claveActual, claveNueva }));
    this.estado.set(usuario);
    return usuario;
  }

  async cerrar(): Promise<void> {
    try {
      await firstValueFrom(this.http.post<{ mensaje: string }>('/api/auth/logout', {}));
    } finally {
      this.estado.set(null);
    }
  }

  limpiar(): void {
    this.estado.set(null);
  }

  tiene(permiso: string): boolean {
    return this.estado()?.permisos.includes(permiso) ?? false;
  }

  veArchivo(): boolean {
    return (this.estado()?.moduloArchivo ?? false) || this.tiene('archivo.ver') || this.tiene('archivo.gestionar');
  }

  miArchivo(): string | null {
    const usuario = this.estado();
    return usuario !== null && usuario.moduloArchivo ? usuario.trabajadorId : null;
  }

  tieneAccesoMaestro(): boolean {
    const usuario = this.estado();
    return usuario !== null && usuario.administrador === null && usuario.moduloLegajos && usuario.rol === 'Administrador';
  }

  usaLegajos(): boolean {
    return this.estado()?.moduloLegajos ?? false;
  }
}
