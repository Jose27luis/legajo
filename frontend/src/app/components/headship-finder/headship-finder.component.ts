import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import { fechaCorta } from '../../core/labels';
import type { Asignacion, SituacionAsignacion } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ToastService } from '../../core/toast.service';
import { DocumentsService } from '../../services/documents.service';
import { HeadshipsService } from '../../services/headships.service';
import { BulkDesignationDialogComponent, type SedeDesignable } from '../bulk-designation-dialog/bulk-designation-dialog.component';
import { DialogComponent } from '../dialog/dialog.component';
import type { OpcionBuscable } from '../search-select/search-select.component';

type Masivo = 'jefes' | 'gerentes';

interface Sede {
  id: number;
  nombre: string;
  gerencia: boolean;
  actual: Asignacion | null;
  historial: Asignacion[];
}

interface Grupo {
  clave: string;
  nombre: string;
  gerencia: Sede | null;
  establecimientos: Sede[];
  conJefe: number;
  total: number;
}

const CLAVE_SIN_MICRORED = 'sin-microred';

const TEXTO_SITUACION: Record<SituacionAsignacion, string> = {
  VIGENTE: 'Vigente',
  PROXIMA: 'Próxima',
  CONCLUIDA: 'Concluida',
};

const TONO_SITUACION: Record<SituacionAsignacion, string> = {
  VIGENTE: 'verde',
  PROXIMA: 'ambar',
  CONCLUIDA: 'gris',
};

function coincide(termino: string, nombre: string, historial: readonly Asignacion[]): boolean {
  return normalizarTexto(`${nombre} ${historial.map((asignacion) => `${asignacion.nombre} ${asignacion.documentoIdentidad}`).join(' ')}`).includes(termino);
}

@Component({
  selector: 'app-headship-finder',
  imports: [RouterLink, BulkDesignationDialogComponent, DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './headship-finder.component.html',
  styleUrl: './headship-finder.component.css',
})
export class HeadshipFinderComponent {
  private readonly servicio = inject(HeadshipsService);
  private readonly documentos = inject(DocumentsService);
  private readonly avisos = inject(ToastService);
  protected readonly sesion = inject(SessionService);

  protected readonly datos = resource({ loader: () => this.servicio.listar() });
  protected readonly errorCarga = computed(() => {
    const error = this.datos.error();
    return error === undefined ? null : mensajeDeError(error);
  });

  protected readonly busqueda = signal('');
  protected readonly soloSinJefe = signal(false);
  protected readonly abiertos = signal<ReadonlySet<string>>(new Set());
  protected readonly abierta = signal<Sede | null>(null);
  protected readonly masivo = signal<Masivo | null>(null);

  protected readonly fechaCorta = fechaCorta;
  protected readonly textoSituacion = TEXTO_SITUACION;
  protected readonly tonoSituacion = TONO_SITUACION;

  protected readonly puedeRegistrar = computed(() => this.sesion.tiene('documentos.subir') && this.sesion.tiene('personal.ver'));

  private readonly grupos = computed<Grupo[]>(() => {
    if (!this.datos.hasValue()) {
      return [];
    }
    const { eess, microredes } = this.datos.value();
    const aSede = (item: { id: number; nombre: string; actual: Asignacion | null; historial: Asignacion[] }, gerencia: boolean): Sede => ({
      id: item.id,
      nombre: item.nombre,
      gerencia,
      actual: item.actual,
      historial: item.historial,
    });
    const armar = (clave: string, nombre: string, gerencia: Sede | null, establecimientos: Sede[]): Grupo => ({
      clave,
      nombre,
      gerencia,
      establecimientos,
      conJefe: establecimientos.filter((sede) => sede.actual !== null).length,
      total: establecimientos.length,
    });
    const grupos = microredes.map((microred) =>
      armar(
        String(microred.id),
        microred.nombre,
        aSede(microred, true),
        eess.filter((item) => item.microredId === microred.id).map((item) => aSede(item, false)),
      ),
    );
    const sueltos = eess.filter((item) => item.microredId === null).map((item) => aSede(item, false));
    return sueltos.length === 0 ? grupos : [...grupos, armar(CLAVE_SIN_MICRORED, 'EESS sin microred', null, sueltos)];
  });

  protected readonly filtrando = computed(() => this.busqueda().trim() !== '' || this.soloSinJefe());

  protected readonly visibles = computed<Grupo[]>(() => {
    const termino = normalizarTexto(this.busqueda().trim());
    const soloSinJefe = this.soloSinJefe();
    return this.grupos().flatMap((grupo) => {
      const grupoCoincide = termino !== '' && grupo.gerencia !== null && coincide(termino, grupo.nombre, grupo.gerencia.historial);
      const establecimientos = grupo.establecimientos.filter(
        (sede) => (!soloSinJefe || sede.actual === null) && (termino === '' || grupoCoincide || coincide(termino, sede.nombre, sede.historial)),
      );
      if (this.filtrando() && establecimientos.length === 0 && !(grupoCoincide && !soloSinJefe)) {
        return [];
      }
      return [{ ...grupo, establecimientos }];
    });
  });

  protected readonly resultados = computed(() => this.visibles().reduce((total, grupo) => total + grupo.establecimientos.length, 0));

  protected readonly sedesDesignables = computed<SedeDesignable[]>(() => {
    if (!this.datos.hasValue()) {
      return [];
    }
    const { eess, microredes } = this.datos.value();
    return this.masivo() === 'gerentes'
      ? microredes.map((item) => ({ id: item.id, nombre: item.nombre, detalle: `${item.eess} EESS`, microredId: item.id }))
      : eess.map((item) => ({ id: item.id, nombre: item.nombre, detalle: item.microred ?? 'Sin microred', microredId: item.microredId }));
  });

  protected readonly opcionesMicrored = computed<OpcionBuscable[]>(() => [
    { valor: null, etiqueta: 'Todas las microredes' },
    ...(this.datos.hasValue() ? this.datos.value().microredes : []).map((microred) => ({ valor: microred.id, etiqueta: microred.nombre })),
  ]);

  recargar(): void {
    this.datos.reload();
  }

  protected abierto(grupo: Grupo): boolean {
    return this.filtrando() || this.abiertos().has(grupo.clave);
  }

  protected alternar(grupo: Grupo): void {
    this.abiertos.update((actual) => {
      const siguiente = new Set(actual);
      if (siguiente.has(grupo.clave)) {
        siguiente.delete(grupo.clave);
      } else {
        siguiente.add(grupo.clave);
      }
      return siguiente;
    });
  }

  protected expandirTodo(expandir: boolean): void {
    this.abiertos.set(expandir ? new Set(this.grupos().map((grupo) => grupo.clave)) : new Set());
  }

  protected buscar(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.busqueda.set(evento.target.value);
    }
  }

  protected alternarSinJefe(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.soloSinJefe.set(evento.target.checked);
    }
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.soloSinJefe.set(false);
  }

  protected abrirHistorial(sede: Sede): void {
    this.abierta.set(sede);
  }

  protected cerrarHistorial(): void {
    this.abierta.set(null);
  }

  protected alRegistrar(cantidad: number): void {
    this.masivo.set(null);
    this.avisos.exito(
      `${cantidad} ${cantidad === 1 ? 'designación registrada' : 'designaciones registradas'}. Los PDF se están procesando en cada legajo.`,
    );
    this.recargar();
  }

  protected enlacePdf(asignacion: Asignacion): string {
    return this.documentos.enlaceArchivo(asignacion.documentoId, false);
  }

  protected periodo(asignacion: Asignacion): string {
    const desde = asignacion.desde === null ? 'Sin fecha de inicio' : fechaCorta(asignacion.desde);
    const hasta = asignacion.hasta === null ? 'sin fecha de término' : fechaCorta(asignacion.hasta);
    return `${desde} – ${hasta}`;
  }
}
