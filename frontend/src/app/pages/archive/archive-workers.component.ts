import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import type { EstadoTrabajador } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ArchiveService } from '../../services/archive.service';

const ESPERA_MS = 300;

const TEXTO_ESTADO: Record<EstadoTrabajador, string> = { ACTIVO: 'Activo', CESADO: 'Cesado' };

const OPCIONES_ESTADO: readonly OpcionBuscable[] = [
  { valor: 'ACTIVO', etiqueta: 'Activos' },
  { valor: 'CESADO', etiqueta: 'Cesados' },
  { valor: null, etiqueta: 'Todos' },
];

@Component({
  selector: 'app-archive-workers',
  imports: [RouterLink, SkeletonComponent, SearchSelectComponent],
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
  protected readonly encontrados = computed(() => (this.trabajadores.hasValue() ? this.trabajadores.value() : []));
  protected readonly estado = signal<EstadoTrabajador | null>('ACTIVO');
  protected readonly unidad = signal<string | null>(null);
  protected readonly opcionesEstado = OPCIONES_ESTADO;
  protected readonly textoEstado = TEXTO_ESTADO;

  protected readonly opcionesUnidad = computed<OpcionBuscable[]>(() => [
    { valor: null, etiqueta: 'Todas' },
    ...[...new Set(this.encontrados().flatMap((trabajador) => (trabajador.area === null ? [] : [trabajador.area])))]
      .sort((a, b) => a.localeCompare(b))
      .map((area) => ({ valor: area, etiqueta: area })),
  ]);

  protected readonly lista = computed(() => {
    const estado = this.estado();
    const unidad = this.unidad();
    return this.encontrados().filter(
      (trabajador) => (estado === null || trabajador.estado === estado) && (unidad === null || trabajador.area === unidad),
    );
  });

  protected readonly conteo = computed(() => ({
    activos: this.encontrados().filter((trabajador) => trabajador.estado === 'ACTIVO').length,
    cesados: this.encontrados().filter((trabajador) => trabajador.estado === 'CESADO').length,
  }));
  protected readonly esperaBusqueda = computed(() => this.veTodo() && this.termino() === '');

  constructor() {
    effect((alLimpiar) => {
      const texto = this.texto().trim();
      const temporizador = setTimeout(() => this.termino.set(texto), ESPERA_MS);
      alLimpiar(() => clearTimeout(temporizador));
    });
  }

  protected filtrarEstado(valor: ValorOpcion): void {
    this.estado.set(valor === 'ACTIVO' || valor === 'CESADO' ? valor : null);
  }

  protected filtrarUnidad(valor: ValorOpcion): void {
    this.unidad.set(typeof valor === 'string' ? valor : null);
  }

  protected escribir(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.texto.set(evento.target.value);
    }
  }
}
