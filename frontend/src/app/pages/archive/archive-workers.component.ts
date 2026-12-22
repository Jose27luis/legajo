import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { CLASE_ROL_ARCHIVO, ROLES_ARCHIVO, TEXTO_ESTADO, TEXTO_ROL_ARCHIVO } from '../../core/labels';
import type { EstadoTrabajador, TipoUsuarioArchivo } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ArchiveService } from '../../services/archive.service';
import { ArchiveAccessComponent } from './archive-access.component';
import { ArchiveAreasComponent } from './archive-areas.component';

const ESPERA_MS = 300;
const LIMITE_LISTA = 100;

const ESTADOS: readonly EstadoTrabajador[] = ['ACTIVO', 'CESADO'];
const TIPOS_USUARIO: readonly TipoUsuarioArchivo[] = [...ROLES_ARCHIVO, 'SIN_ACCESO'];

const OPCIONES_ESTADO: readonly OpcionBuscable[] = [
  { valor: null, etiqueta: 'Todos' },
  ...ESTADOS.map((estado) => ({ valor: estado, etiqueta: TEXTO_ESTADO[estado] })),
];

const OPCIONES_TIPO: readonly OpcionBuscable[] = [
  { valor: null, etiqueta: 'Todos' },
  ...ROLES_ARCHIVO.map((rol) => ({ valor: rol, etiqueta: TEXTO_ROL_ARCHIVO[rol] })),
  { valor: 'SIN_ACCESO', etiqueta: 'Sin acceso al archivo' },
];

type Pestana = 'personal' | 'accesos' | 'areas';

const PESTANAS: readonly { valor: Pestana; texto: string }[] = [
  { valor: 'personal', texto: 'Personal' },
  { valor: 'accesos', texto: 'Accesos' },
  { valor: 'areas', texto: 'Áreas' },
];

@Component({
  selector: 'app-archive-workers',
  imports: [RouterLink, SearchSelectComponent, SkeletonComponent, ArchiveAccessComponent, ArchiveAreasComponent],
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
  protected readonly estado = signal<EstadoTrabajador | null>(null);
  protected readonly tipoUsuario = signal<TipoUsuarioArchivo | null>(null);
  protected readonly opcionesEstado = OPCIONES_ESTADO;
  protected readonly opcionesTipo = OPCIONES_TIPO;
  protected readonly limite = LIMITE_LISTA;

  protected readonly trabajadores = resource({
    params: () => ({ texto: this.termino(), estado: this.estado(), tipoUsuario: this.tipoUsuario() }),
    loader: ({ params }) => this.servicio.trabajadores(params),
  });

  protected readonly error = computed(() => (this.trabajadores.error() === undefined ? null : mensajeDeError(this.trabajadores.error())));
  protected readonly lista = computed(() => (this.trabajadores.hasValue() ? this.trabajadores.value() : []));
  protected readonly esperaBusqueda = computed(() => this.veTodo() && this.termino() === '' && this.tipoUsuario() === null);

  constructor() {
    effect((alLimpiar) => {
      const texto = this.texto().trim();
      const temporizador = setTimeout(() => this.termino.set(texto), ESPERA_MS);
      alLimpiar(() => clearTimeout(temporizador));
    });
  }

  protected filtrarEstado(valor: ValorOpcion): void {
    this.estado.set(ESTADOS.find((estado) => estado === valor) ?? null);
  }

  protected filtrarTipo(valor: ValorOpcion): void {
    this.tipoUsuario.set(TIPOS_USUARIO.find((tipo) => tipo === valor) ?? null);
  }

  protected escribir(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.texto.set(evento.target.value);
    }
  }
}
