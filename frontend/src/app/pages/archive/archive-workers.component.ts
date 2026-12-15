import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { SessionService } from '../../core/session.service';
import { ArchiveService } from '../../services/archive.service';

const ESPERA_MS = 300;

@Component({
  selector: 'app-archive-workers',
  imports: [RouterLink, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive-workers.component.html',
  styleUrl: './archive-workers.component.css',
})
export class ArchiveWorkersComponent {
  private readonly servicio = inject(ArchiveService);
  private readonly sesion = inject(SessionService);

  protected readonly veTodo = computed(() => this.sesion.tiene('archivo.ver') || this.sesion.tiene('archivo.gestionar'));
  protected readonly texto = signal('');
  private readonly termino = signal('');

  protected readonly trabajadores = resource({
    params: () => ({ termino: this.termino() }),
    loader: ({ params }) => this.servicio.trabajadores(params.termino),
  });

  protected readonly error = computed(() => (this.trabajadores.error() === undefined ? null : mensajeDeError(this.trabajadores.error())));
  protected readonly lista = computed(() => (this.trabajadores.hasValue() ? this.trabajadores.value() : []));
  protected readonly esperaBusqueda = computed(() => this.veTodo() && this.termino() === '');

  constructor() {
    effect((alLimpiar) => {
      const texto = this.texto().trim();
      const temporizador = setTimeout(() => this.termino.set(texto), ESPERA_MS);
      alLimpiar(() => clearTimeout(temporizador));
    });
  }

  protected escribir(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.texto.set(evento.target.value);
    }
  }
}
