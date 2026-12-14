import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  ArchivoTrabajador,
  DatosDocumentoArchivo,
  DatosSeguimiento,
  DocumentoArchivo,
  ResumenTrabajadorArchivo,
} from '../core/models';

@Injectable({ providedIn: 'root' })
export class ArchiveService {
  private readonly http = inject(HttpClient);

  trabajadores(consulta: string): Promise<ResumenTrabajadorArchivo[]> {
    const params = consulta.trim() === '' ? new HttpParams() : new HttpParams().set('q', consulta.trim());
    return firstValueFrom(this.http.get<ResumenTrabajadorArchivo[]>('/api/archive/workers', { params }));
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

  urlPdf(id: string, descarga = false): string {
    return `/api/archive/documents/${id}/file${descarga ? '?download=1' : ''}`;
  }
}
