import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { CLASE_MOVIMIENTO, TEXTO_ESTADO, TEXTO_MOVIMIENTO, fechaCorta } from '../../core/labels';
import { SessionService } from '../../core/session.service';
import { ThemeService } from '../../core/theme.service';
import { mensajeDeError } from '../../core/errors';
import { ToastService } from '../../core/toast.service';
import { StackableTablesDirective } from '../../directives/stackable-tables.directive';
import { SelectedWorkerService, type TrabajadorElegido } from '../../services/selected-worker.service';
import { BrandComponent } from '../brand/brand.component';
import { DossierDialogComponent } from '../dossier-dialog/dossier-dialog.component';
import { GlobalSearchComponent } from '../global-search/global-search.component';
import { IconComponent, type NombreIcono } from '../icon/icon.component';
import { MovementDialogComponent } from '../movement-dialog/movement-dialog.component';
import { ToastComponent } from '../toast/toast.component';

type Requisito = string | ((sesion: SessionService) => boolean);

interface EnlaceMenu {
  ruta: string;
  etiqueta: string;
  icono: NombreIcono;
  exacto: boolean;
  permiso: Requisito;
  activoEn: RegExp | null;
}

interface GrupoMenu {
  titulo: string;
  enlaces: EnlaceMenu[];
}

function enlace(
  ruta: string,
  etiqueta: string,
  icono: NombreIcono,
  permiso: Requisito,
  exacto = false,
  activoEn: RegExp | null = null,
): EnlaceMenu {
  return { ruta, etiqueta, icono, exacto, permiso, activoEn };
}

const RUTA_LEGAJO = /^\/workers\/(?!import)[^/]+/;
const RUTA_MI_ARCHIVO = /^\/archive\/[^/]+/;
const GRUPO_ADMINISTRACION = 'Administración';

const MENU: readonly GrupoMenu[] = [
  {
    titulo: 'Legajos',
    enlaces: [
      enlace('/workers', 'Trabajadores', 'personal', 'personal.ver', true),
      enlace('/legajos', 'Legajos digitales', 'legajo', 'personal.ver', true, RUTA_LEGAJO),
      enlace('/search', 'Buscar documentos', 'buscar', 'documentos.ver'),
    ],
  },
  {
    titulo: 'Archivo documental',
    enlaces: [
      enlace('/my-archive', 'Mi archivo', 'archivo', (sesion) => sesion.miArchivo() !== null, false, RUTA_MI_ARCHIVO),
      enlace('/archive', 'Archivo de mi unidad', 'unidad', (sesion) => sesion.veArchivo(), true),
    ],
  },
  {
    titulo: 'Cargas',
    enlaces: [
      enlace('/bulk-upload', 'Carga masiva de PDF', 'carga', 'carga_masiva.usar'),
      enlace('/import', 'Importar Excel / CSV', 'importar', 'personal.editar'),
    ],
  },
  {
    titulo: 'Seguimiento y reportes',
    enlaces: [
      enlace('/alerts', 'Alertas de vencimiento', 'alerta', 'reportes.ver'),
      enlace('/reports', 'Generar reportes', 'informe', 'reportes.ver'),
      enlace('/statistics', 'Estadísticas del personal', 'estadisticas', 'reportes.ver'),
    ],
  },
  {
    titulo: GRUPO_ADMINISTRACION,
    enlaces: [
      enlace('/users', 'Usuarios', 'usuarios', 'usuarios.gestionar'),
      enlace('/permissions', 'Permisos por sección', 'candado', 'usuarios.gestionar'),
      enlace('/areas', 'Áreas y dependencias', 'areas', 'catalogos.gestionar'),
      enlace('/catalogs', 'Catálogos', 'catalogos', 'catalogos.gestionar'),
      enlace('/audit', 'Auditoría', 'historial', 'auditoria.ver'),
      enlace('/backups', 'Copias de seguridad', 'respaldo', 'backup.gestionar'),
    ],
  },
];

const CLAVE_CONTRAIDO = 'legajos.menu-contraido';
const CLAVE_GRUPOS = 'legajos.menu-grupos-cerrados';

function leerContraido(): boolean {
  try {
    return localStorage.getItem(CLAVE_CONTRAIDO) === '1';
  } catch {
    return false;
  }
}

function leerGruposCerrados(): readonly string[] {
  try {
    const guardado: unknown = JSON.parse(localStorage.getItem(CLAVE_GRUPOS) ?? 'null');
    return Array.isArray(guardado) ? guardado.filter((titulo): titulo is string => typeof titulo === 'string') : [GRUPO_ADMINISTRACION];
  } catch {
    return [GRUPO_ADMINISTRACION];
  }
}

function guardar(clave: string, valor: string): void {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    return;
  }
}

@Component({
  selector: 'app-layout',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    BrandComponent,
    GlobalSearchComponent,
    IconComponent,
    ToastComponent,
    DossierDialogComponent,
    MovementDialogComponent,
    StackableTablesDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './layout.component.html',
  styleUrl: './layout.component.css',
  host: {
    '(document:keydown.escape)': 'cerrarMenus()',
  },
})
export class LayoutComponent {
  private readonly router = inject(Router);
  private readonly trabajadorElegido = inject(SelectedWorkerService);
  private readonly avisos = inject(ToastService);
  protected readonly sesion = inject(SessionService);
  protected readonly tema = inject(ThemeService);

  protected readonly textoEstado = TEXTO_ESTADO;
  protected readonly textoMovimiento = TEXTO_MOVIMIENTO;
  protected readonly claseMovimiento = CLASE_MOVIMIENTO;
  protected readonly fechaCorta = fechaCorta;

  protected readonly saliendo = signal(false);
  protected readonly volviendo = signal(false);
  protected readonly contraido = signal(leerContraido());
  protected readonly gruposCerrados = signal<readonly string[]>(leerGruposCerrados());
  protected readonly menuMovil = signal(false);
  protected readonly paraExpediente = signal<TrabajadorElegido | null>(null);
  protected readonly paraMovimiento = signal<string | null>(null);
  protected readonly fechaHoy = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Lima',
  }).format(new Date());

  protected readonly ruta = toSignal(
    this.router.events.pipe(
      filter((evento): evento is NavigationEnd => evento instanceof NavigationEnd),
      map((evento) => evento.urlAfterRedirects.split('?')[0]),
    ),
    { initialValue: this.router.url.split('?')[0] },
  );

  protected readonly elegido = this.trabajadorElegido.actual;
  protected readonly enLegajo = computed(() => RUTA_LEGAJO.test(this.ruta()) && this.elegido() !== null);

  protected readonly grupos = computed<GrupoMenu[]>(() =>
    MENU.map((grupo) => ({
      titulo: grupo.titulo,
      enlaces: grupo.enlaces.filter((item) => this.cumple(item.permiso)),
    })).filter((grupo) => grupo.enlaces.length > 0),
  );

  protected readonly iniciales = computed(() => {
    const nombre = this.sesion.usuario()?.nombreCompleto ?? '';
    return nombre
      .split(/\s+/)
      .filter((parte) => parte.length > 0)
      .slice(0, 2)
      .map((parte) => parte.charAt(0).toUpperCase())
      .join('');
  });

  constructor() {
    this.router.events
      .pipe(
        filter((evento) => evento instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((evento) => {
        this.cerrarMenus();
        this.mostrarGrupoDe(evento.urlAfterRedirects.split('?')[0]);
      });
  }

  private mostrarGrupoDe(ruta: string): void {
    const actual = MENU.find((grupo) => grupo.enlaces.some((item) => ruta === item.ruta || ruta.startsWith(`${item.ruta}/`)));
    if (actual !== undefined) {
      this.gruposCerrados.update((cerrados) => cerrados.filter((titulo) => titulo !== actual.titulo));
    }
  }

  protected activoPorRuta(item: EnlaceMenu): boolean {
    if (item.activoEn === null || !item.activoEn.test(this.ruta())) {
      return false;
    }
    return item.ruta !== '/my-archive' || this.ruta() === `/archive/${this.sesion.miArchivo() ?? ''}`;
  }

  private cumple(requisito: Requisito): boolean {
    return typeof requisito === 'string' ? this.sesion.tiene(requisito) : requisito(this.sesion);
  }

  protected alternarContraido(): void {
    const nuevo = !this.contraido();
    this.contraido.set(nuevo);
    guardar(CLAVE_CONTRAIDO, nuevo ? '1' : '0');
  }

  protected grupoCerrado(titulo: string): boolean {
    return !this.contraido() && this.gruposCerrados().includes(titulo);
  }

  protected alternarGrupo(titulo: string): void {
    const actuales = this.gruposCerrados();
    const nuevos = actuales.includes(titulo) ? actuales.filter((cerrado) => cerrado !== titulo) : [...actuales, titulo];
    this.gruposCerrados.set(nuevos);
    guardar(CLAVE_GRUPOS, JSON.stringify(nuevos));
  }

  protected cerrarMenus(): void {
    this.menuMovil.set(false);
  }

  protected alternarTema(boton: HTMLElement): void {
    const marco = boton.getBoundingClientRect();
    this.tema.alternar({ clientX: marco.left + marco.width / 2, clientY: marco.top + marco.height / 2 });
  }

  protected cambiarTrabajador(): void {
    this.trabajadorElegido.limpiar();
    void this.router.navigateByUrl('/legajos');
  }

  protected async volverAMiCuenta(): Promise<void> {
    this.volviendo.set(true);
    try {
      await this.sesion.volver();
      this.trabajadorElegido.limpiar();
      window.location.assign('/users');
    } catch (error: unknown) {
      this.volviendo.set(false);
      this.avisos.error(mensajeDeError(error));
    }
  }

  protected async cerrarSesion(): Promise<void> {
    this.saliendo.set(true);
    try {
      await this.sesion.cerrar();
    } finally {
      this.trabajadorElegido.limpiar();
      this.saliendo.set(false);
      await this.router.navigateByUrl('/login');
    }
  }
}
