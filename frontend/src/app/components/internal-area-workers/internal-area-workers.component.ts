import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { DialogComponent } from '../dialog/dialog.component';
import { SkeletonComponent } from '../skeleton/skeleton.component';
import { WorkerPickerComponent } from '../worker-picker/worker-picker.component';
import { mensajeDeError } from '../../core/errors';
import type { Area, TrabajadorAreaInterna, TrabajadorLote } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ArchiveService } from '../../services/archive.service';
import { WorkersService } from '../../services/workers.service';

@Component({
  selector: 'app-internal-area-workers',
  imports: [DialogComponent, SkeletonComponent, WorkerPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './internal-area-workers.component.html',
  styleUrl: './internal-area-workers.component.css',
})
export class InternalAreaWorkersComponent {
  private readonly servicio = inject(ArchiveService);
  private readonly trabajadores = inject(WorkersService);
  private readonly avisos = inject(ToastService);
  private readonly buscador = viewChild(WorkerPickerComponent);

  readonly area = input.required<Area | null>();
  readonly cerrar = output();
  readonly guardado = output();

  protected readonly lista = signal<TrabajadorAreaInterna[]>([]);
  protected readonly cargando = signal(false);
  protected readonly agregando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const area = this.area();
      if (area !== null) {
        untracked(() => void this.cargar(area));
      }
    });
  }

  protected async agregar(elegido: TrabajadorLote | null): Promise<void> {
    this.buscador()?.limpiar();
    if (elegido === null || this.lista().some((trabajador) => trabajador.id === elegido.id)) {
      return;
    }
    this.agregando.set(true);
    this.error.set(null);
    try {
      const detalle = await this.trabajadores.obtener(elegido.id);
      const vigente = detalle.vinculos.find((vinculo) => vinculo.actual);
      const nuevo: TrabajadorAreaInterna = {
        id: elegido.id,
        nombre: elegido.nombre,
        numeroDoc: elegido.numeroDoc,
        cargo: vigente?.cargo.nombre ?? null,
        area: vigente?.area.nombre ?? 'Sin vínculo vigente',
        areaInternaId: detalle.areaInterna?.id ?? null,
        areaInterna: detalle.areaInterna?.nombre ?? null,
      };
      this.lista.update((actuales) => (actuales.some((trabajador) => trabajador.id === nuevo.id) ? actuales : [nuevo, ...actuales]));
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.agregando.set(false);
    }
  }

  protected quitar(id: string): void {
    this.lista.update((actuales) => actuales.filter((trabajador) => trabajador.id !== id));
  }

  protected salir(): void {
    if (!this.guardando()) {
      this.cerrar.emit();
    }
  }

  protected async guardar(): Promise<void> {
    const area = this.area();
    if (area === null) {
      return;
    }
    this.guardando.set(true);
    this.error.set(null);
    try {
      await this.servicio.asignarTrabajadoresArea(
        area.id,
        this.lista().map((trabajador) => trabajador.id),
      );
      this.avisos.exito(`Trabajadores de ${area.nombre} guardados`);
      this.guardado.emit();
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  private async cargar(area: Area): Promise<void> {
    this.lista.set([]);
    this.error.set(null);
    this.cargando.set(true);
    try {
      this.lista.set(await this.servicio.trabajadoresArea(area.id));
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.cargando.set(false);
    }
  }
}
