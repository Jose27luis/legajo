import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  AccesoArchivo,
  ArchivoTrabajador,
  Area,
  ClaveTemporal,
  CuentaArchivo,
  TrabajadorAreaInterna,
  Usuario,
  DatosDocumentoArchivo,
  DatosSeguimiento,
  DocumentoArchivo,
  FiltroTrabajadoresArchivo,
  PersonaArchivo,
  ResumenTrabajadorArchivo,
} from '../core/models';

@Injectable({ providedIn: 'root' })
export class ArchiveService {
  private readonly http = inject(HttpClient);

  trabajadores(filtro: FiltroTrabajadoresArchivo): Promise<ResumenTrabajadorArchivo[]> {
    const params = new HttpParams({
      fromObject: {
        ...(filtro.texto === '' ? {} : { q: filtro.texto }),
        ...(filtro.estado === null ? {} : { estado: filtro.estado }),
        ...(filtro.tipoUsuario === null ? {} : { tipoUsuario: filtro.tipoUsuario }),
      },
    });
    return firstValueFrom(this.http.get<ResumenTrabajadorArchivo[]>('/api/archive/workers', { params }));
  }

  personas(texto: string): Promise<PersonaArchivo[]> {
    const params = new HttpParams({ fromObject: texto === '' ? {} : { q: texto } });
    return firstValueFrom(this.http.get<PersonaArchivo[]>('/api/archive/people', { params }));
  }

  resumen(trabajadorId: string): Promise<ArchivoTrabajador> {
    return firstValueFrom(this.http.get<ArchivoTrabajador>(`/api/archive/workers/${trabajadorId}`));
  }

  registrar(trabajadorId: string, datos: DatosDocumentoArchivo, subidaId: string): Promise<DocumentoArchivo> {
    return firstValueFrom(this.http.post<DocumentoArchivo>(`/api/archive/workers/${trabajadorId}/documents`, { ...datos, subidaId }));
  }

  editar(id: string, datos: DatosDocumentoArchivo): Promise<DocumentoArchivo> {
    return firstValueFrom(this.http.patch<DocumentoArchivo>(`/api/archive/documents/${id}`, datos));
  }

  seguimiento(id: string, datos: DatosSeguimiento): Promise<DocumentoArchivo> {
    return firstValueFrom(this.http.put<DocumentoArchivo>(`/api/archive/documents/${id}/tracking`, datos));
  }

  anular(id: string, motivo: string): Promise<DocumentoArchivo> {
    return firstValueFrom(this.http.post<DocumentoArchivo>(`/api/archive/documents/${id}/void`, { motivo }));
  }

  reemplazar(id: string, subidaId: string): Promise<DocumentoArchivo> {
    return firstValueFrom(this.http.post<DocumentoArchivo>(`/api/archive/documents/${id}/replace`, { subidaId }));
  }

  accesos(): Promise<Usuario[]> {
    return firstValueFrom(this.http.get<Usuario[]>('/api/archive/access'));
  }

  asignarAcceso(usuarioId: string, datos: AccesoArchivo): Promise<Usuario> {
    return firstValueFrom(this.http.put<Usuario>(`/api/archive/access/${usuarioId}`, datos));
  }

  quitarAcceso(usuarioId: string): Promise<Usuario> {
    return firstValueFrom(this.http.delete<Usuario>(`/api/archive/access/${usuarioId}`));
  }

  crearCuenta(datos: CuentaArchivo): Promise<ClaveTemporal> {
    return firstValueFrom(this.http.post<ClaveTemporal>('/api/archive/access', datos));
  }

  crearArea(nombre: string, padreId: number, responsableId: string | null): Promise<Area> {
    return firstValueFrom(this.http.post<Area>('/api/archive/areas', { nombre, padreId, responsableId }));
  }

  editarArea(id: number, nombre: string, responsableId: string | null): Promise<Area> {
    return firstValueFrom(this.http.patch<Area>(`/api/archive/areas/${id}`, { nombre, responsableId }));
  }

  eliminarArea(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/archive/areas/${id}`));
  }

  trabajadoresArea(areaId: number): Promise<TrabajadorAreaInterna[]> {
    return firstValueFrom(this.http.get<TrabajadorAreaInterna[]>(`/api/archive/areas/${areaId}/workers`));
  }

  asignarTrabajadoresArea(areaId: number, trabajadorIds: string[]): Promise<TrabajadorAreaInterna[]> {
    return firstValueFrom(this.http.put<TrabajadorAreaInterna[]>(`/api/archive/areas/${areaId}/workers`, { trabajadorIds }));
  }

  urlPdf(id: string, descarga = false): string {
    return `/api/archive/documents/${id}/file${descarga ? '?download=1' : ''}`;
  }
}
