import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { mensajeDeError } from '../../core/errors';
import { fechaCorta, TEXTO_PROCEDENCIA, TEXTO_SEGUIMIENTO, TEXTO_TIPO_RESOLUCION } from '../../core/labels';
import type { Area, DatosSeguimiento, DocumentoArchivo, EstadoSeguimiento } from '../../core/models';
import { ArchiveService } from '../../services/archive.service';

interface AreaSeguimiento {
  areaId: number;
  nombre: string;
  notificada: boolean;
}

type Paso = 'entregado' | 'archivado' | 'enLegajo';

@Component({
  selector: 'app-archive-tracking-dialog',
  imports: [DialogComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive-tracking-dialog.component.html',
  styleUrl: './archive-tracking-dialog.component.css',
})
export class ArchiveTrackingDialogComponent {
  private readonly servicio = inject(ArchiveService);

  readonly documento = input<DocumentoArchivo | null>(null);
  readonly editable = input(false);
  readonly areas = input<Area[]>([]);
  readonly cerrar = output();
  readonly guardado = output<DocumentoArchivo>();

  protected readonly fechaCorta = fechaCorta;
  protected readonly textoProcedencia = TEXTO_PROCEDENCIA;
  protected readonly textoResolucion = TEXTO_TIPO_RESOLUCION;
  protected readonly textoSeguimiento = TEXTO_SEGUIMIENTO;
  protected readonly pasos: readonly { clave: Paso; texto: string }[] = [
    { clave: 'entregado', texto: 'Entregado al interesado' },
    { clave: 'archivado', texto: 'Archivado' },
    { clave: 'enLegajo', texto: 'Registrado en el legajo' },
  ];

  protected readonly notificaciones = signal<AreaSeguimiento[]>([]);
  protected readonly marcas = signal<Record<Paso, boolean>>({ entregado: false, archivado: false, enLegajo: false });
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly opcionesArea = computed<OpcionBuscable[]>(() => {
    const elegidas = new Set(this.notificaciones().map((item) => item.areaId));
    return this.areas()
      .filter((area) => area.activo && !elegidas.has(area.id))
      .map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre }));
  });

  protected readonly avance = computed(() => {
    const lista = this.notificaciones();
    const marcas = this.marcas();
    const pasos = [marcas.entregado, marcas.archivado, marcas.enLegajo, ...lista.map((item) => item.notificada)];
    const hechos = pasos.filter((paso) => paso).length;
    const estado: EstadoSeguimiento = hechos === 0 ? 'PENDIENTE' : hechos === pasos.length ? 'COMPLETADO' : 'EN_PROCESO';
    return { estado, notificadas: lista.filter((item) => item.notificada).length, total: lista.length };
  });

  protected readonly cambiado = computed(() => {
    const documento = this.documento();
    const seguimiento = documento?.seguimiento ?? null;
    if (seguimiento === null) {
      return false;
    }
    const marcas = this.marcas();
    const original = seguimiento.notificaciones.map((item) => `${item.areaId}:${item.notificadaEn !== null}`).join(',');
    const actual = this.notificaciones()
      .map((item) => `${item.areaId}:${item.notificada}`)
      .join(',');
    return (
      original !== actual ||
      marcas.entregado !== (seguimiento.entregadoEn !== null) ||
      marcas.archivado !== (seguimiento.archivadoEn !== null) ||
      marcas.enLegajo !== (seguimiento.enLegajoEn !== null)
    );
  });

  constructor() {
    effect(() => {
      const documento = this.documento();
      if (documento !== null) {
        untracked(() => this.preparar(documento));
      }
    });
  }

  protected fechaDe(paso: Paso): string | null {
    const seguimiento = this.documento()?.seguimiento;
    if (seguimiento === undefined || seguimiento === null) {
      return null;
    }
    const valor = paso === 'entregado' ? seguimiento.entregadoEn : paso === 'archivado' ? seguimiento.archivadoEn : seguimiento.enLegajoEn;
    return valor === null ? null : fechaCorta(valor.slice(0, 10));
  }

  protected fechaNotificacion(areaId: number): string | null {
    const valor = this.documento()?.seguimiento?.notificaciones.find((item) => item.areaId === areaId)?.notificadaEn ?? null;
    return valor === null ? null : fechaCorta(valor.slice(0, 10));
  }

  protected alternarPaso(paso: Paso, evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      const marcado = evento.target.checked;
      this.marcas.update((actual) => ({ ...actual, [paso]: marcado }));
    }
  }

  protected alternarArea(areaId: number, evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      const marcado = evento.target.checked;
      this.notificaciones.update((lista) => lista.map((item) => (item.areaId === areaId ? { ...item, notificada: marcado } : item)));
    }
  }

  protected agregarArea(valor: ValorOpcion): void {
    const area = this.areas().find((item) => item.id === valor);
    if (area !== undefined && !this.notificaciones().some((item) => item.areaId === area.id)) {
      this.notificaciones.update((lista) => [...lista, { areaId: area.id, nombre: area.nombre, notificada: false }]);
    }
  }

  protected quitarArea(areaId: number): void {
    this.notificaciones.update((lista) => lista.filter((item) => item.areaId !== areaId));
  }

  protected alCerrar(): void {
    if (!this.guardando()) {
      this.cerrar.emit();
    }
  }

  protected async guardar(): Promise<void> {
    const documento = this.documento();
    if (documento === null) {
      return;
    }
    const marcas = this.marcas();
    const datos: DatosSeguimiento = {
      entregado: marcas.entregado,
      archivado: marcas.archivado,
      enLegajo: marcas.enLegajo,
      notificaciones: this.notificaciones().map((item) => ({ areaId: item.areaId, notificada: item.notificada })),
    };
    this.guardando.set(true);
    this.error.set(null);
    try {
      this.guardado.emit(await this.servicio.seguimiento(documento.id, datos));
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  private preparar(documento: DocumentoArchivo): void {
    const seguimiento = documento.seguimiento;
    this.error.set(null);
    this.notificaciones.set(
      seguimiento?.notificaciones.map((item) => ({ areaId: item.areaId, nombre: item.area, notificada: item.notificadaEn !== null })) ?? [],
    );
    this.marcas.set({
      entregado: (seguimiento?.entregadoEn ?? null) !== null,
      archivado: (seguimiento?.archivadoEn ?? null) !== null,
      enLegajo: (seguimiento?.enLegajoEn ?? null) !== null,
    });
  }
}
