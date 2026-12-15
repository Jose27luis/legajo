import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DialogComponent } from '../dialog/dialog.component';
import { SkeletonComponent } from '../skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import type { Area, TrabajadorAreaInterna } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ArchiveService } from '../../services/archive.service';

@Component({
  selector: 'app-internal-area-workers',
  imports: [DialogComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './internal-area-workers.component.html',
  styleUrl: './internal-area-workers.component.css',
})
export class InternalAreaWorkersComponent {
  private readonly servicio = inject(ArchiveService);
  private readonly avisos = inject(ToastService);

  readonly area = input.required<Area | null>();
  readonly cerrar = output();
  readonly guardado = output();

  protected readonly personal = signal<TrabajadorAreaInterna[]>([]);
  protected readonly marcados = signal<ReadonlySet<string>>(new Set());
  protected readonly filtro = signal('');
  protected readonly cargando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly visibles = computed(() => {
    const termino = normalizarTexto(this.filtro());
    return this.personal().filter((trabajador) => termino === '' || normalizarTexto(`${trabajador.nombre} ${trabajador.numeroDoc}`).includes(termino));
  });

  constructor() {
    effect(() => {
      const area = this.area();
      if (area !== null) {
        untracked(() => void this.cargar(area));
      }
    });
  }

  protected buscar(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.filtro.set(evento.target.value);
    }
  }

  protected alternar(id: string): void {
    this.marcados.update((actuales) => {
      const nuevos = new Set(actuales);
      if (!nuevos.delete(id)) {
        nuevos.add(id);
      }
      return nuevos;
    });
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
      await this.servicio.asignarTrabajadoresArea(area.id, [...this.marcados()]);
      this.avisos.exito(`Trabajadores de ${area.nombre} guardados`);
      this.guardado.emit();
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  private async cargar(area: Area): Promise<void> {
    this.personal.set([]);
    this.marcados.set(new Set());
    this.filtro.set('');
    this.error.set(null);
    this.cargando.set(true);
    try {
      const lista = await this.servicio.trabajadoresArea(area.id);
      this.personal.set(lista);
      this.marcados.set(new Set(lista.filter((trabajador) => trabajador.areaInternaId === area.id).map((trabajador) => trabajador.id)));
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.cargando.set(false);
    }
  }
}
