import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { CLASE_ROL_ARCHIVO, TEXTO_ESTADO, TEXTO_ROL_ARCHIVO } from '../../core/labels';
import { SessionService } from '../../core/session.service';
import { ArchiveService } from '../../services/archive.service';
import { ArchiveAccessComponent } from './archive-access.component';
import { ArchiveAreasComponent } from './archive-areas.component';

const ESPERA_MS = 300;

type Pestana = 'personal' | 'accesos' | 'areas';

const PESTANAS: readonly { valor: Pestana; texto: string }[] = [
  { valor: 'personal', texto: 'Personal' },
  { valor: 'accesos', texto: 'Accesos' },
  { valor: 'areas', texto: 'Áreas' },
];

@Component({
  selector: 'app-archive-workers',
  imports: [RouterLink, SkeletonComponent, ArchiveAccessComponent, ArchiveAreasComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive-workers.component.html',
  styleUrl: './archive-workers.component.css',
})
export class ArchiveWorkersComponent {
  private readonly servicio = inject(ArchiveService);
  private readonly sesion = inject(SessionService);

  protected readonly veTodo = computed(() => this.sesion.tiene('archivo.ver') || this.sesion.tiene('archivo.gestionar'));
  protected readonly gestiona = computed(() => this.sesion.tiene('archivo.gestionar'));
  protected readonly textoEstado = TEXTO_ESTADO;
  protected readonly textoRol = TEXTO_ROL_ARCHIVO;
  protected readonly claseRol = CLASE_ROL_ARCHIVO;
  protected readonly pestanas = PESTANAS;
  protected readonly pestana = signal<Pestana>('personal');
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
