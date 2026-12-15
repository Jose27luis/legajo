import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { IconComponent } from '../../components/icon/icon.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import {
  CATEGORIAS_ARCHIVO,
  CATEGORIAS_CON_CLASE,
  CLASE_ESTADO_DOCUMENTO,
  CLASE_SEGUIMIENTO,
  TEXTO_CATEGORIA_ARCHIVO,
  TEXTO_CLASE_ARCHIVO,
  TEXTO_ESTADO_DOCUMENTO,
  TEXTO_PROCEDENCIA,
  TEXTO_SEGUIMIENTO,
  TEXTO_TIPO_RESOLUCION,
  fechaCorta,
  montoSoles,
} from '../../core/labels';
import type { Area, CategoriaArchivo, DocumentoArchivo, EstadoDocumento, ProcedenciaArchivo } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ToastService } from '../../core/toast.service';
import { ArchiveService } from '../../services/archive.service';
import { CatalogsService } from '../../services/catalogs.service';
import { DocumentsService, mensajeDeSubida } from '../../services/documents.service';
import { ArchiveDocumentDialogComponent, type PedidoDocumento } from './archive-document-dialog.component';
import { ArchiveTrackingDialogComponent } from './archive-tracking-dialog.component';

type Pestana = 'TODOS' | ProcedenciaArchivo;
type ClaveFiltro =
  | 'estado'
  | 'numero'
  | 'fechaEmision'
  | 'remitente'
  | 'destinatario'
  | 'asunto'
  | 'referencia'
  | 'clase'
  | 'meta'
  | 'monto'
  | 'tipoResolucion'
  | 'areaNotificada'
  | 'seguimiento';

interface DefinicionFiltro {
  clave: ClaveFiltro;
  etiqueta: string;
  tipo: 'texto' | 'fecha' | 'numero' | 'opciones';
  opciones: readonly { valor: string; texto: string }[];
  alcance: 'todos' | 'con-clase' | 'resolucion';
}

const ESTADOS_ARCHIVO: readonly EstadoDocumento[] = ['DISPONIBLE', 'PROCESANDO', 'ERROR', 'ANULADO'];

const FILTROS: readonly DefinicionFiltro[] = [
  {
    clave: 'estado',
    etiqueta: 'Estado del documento',
    tipo: 'opciones',
    opciones: ESTADOS_ARCHIVO.map((estado) => ({ valor: estado, texto: TEXTO_ESTADO_DOCUMENTO[estado] })),
    alcance: 'todos',
  },
  { clave: 'numero', etiqueta: 'Número', tipo: 'texto', opciones: [], alcance: 'todos' },
  { clave: 'fechaEmision', etiqueta: 'Fecha de emisión', tipo: 'fecha', opciones: [], alcance: 'todos' },
  { clave: 'remitente', etiqueta: 'Remitente', tipo: 'texto', opciones: [], alcance: 'todos' },
  { clave: 'destinatario', etiqueta: 'Destinatario', tipo: 'texto', opciones: [], alcance: 'todos' },
  { clave: 'asunto', etiqueta: 'Asunto', tipo: 'texto', opciones: [], alcance: 'todos' },
  { clave: 'referencia', etiqueta: 'Referencia', tipo: 'texto', opciones: [], alcance: 'todos' },
  {
    clave: 'clase',
    etiqueta: 'Clase',
    tipo: 'opciones',
    opciones: [
      { valor: 'NORMAL', texto: TEXTO_CLASE_ARCHIVO.NORMAL },
      { valor: 'REQUERIMIENTO', texto: TEXTO_CLASE_ARCHIVO.REQUERIMIENTO },
    ],
    alcance: 'con-clase',
  },
  { clave: 'meta', etiqueta: 'Meta', tipo: 'texto', opciones: [], alcance: 'con-clase' },
  { clave: 'monto', etiqueta: 'Monto (S/)', tipo: 'numero', opciones: [], alcance: 'con-clase' },
  {
    clave: 'tipoResolucion',
    etiqueta: 'Tipo de resolución',
    tipo: 'opciones',
    opciones: [
      { valor: 'RAR', texto: TEXTO_TIPO_RESOLUCION.RAR },
      { valor: 'RDR', texto: TEXTO_TIPO_RESOLUCION.RDR },
    ],
    alcance: 'resolucion',
  },
  { clave: 'areaNotificada', etiqueta: 'Área notificada', tipo: 'texto', opciones: [], alcance: 'resolucion' },
  {
    clave: 'seguimiento',
    etiqueta: 'Estado de seguimiento',
    tipo: 'opciones',
    opciones: [
      { valor: 'PENDIENTE', texto: TEXTO_SEGUIMIENTO.PENDIENTE },
      { valor: 'EN_PROCESO', texto: TEXTO_SEGUIMIENTO.EN_PROCESO },
      { valor: 'COMPLETADO', texto: TEXTO_SEGUIMIENTO.COMPLETADO },
    ],
    alcance: 'resolucion',
  },
];

const INTERVALO_PROCESO_MS = 4000;

function contiene(valor: string | null, buscado: string): boolean {
  return normalizarTexto(valor ?? '').includes(normalizarTexto(buscado));
}

function cumpleFiltro(documento: DocumentoArchivo, clave: ClaveFiltro, valor: string): boolean {
  switch (clave) {
    case 'estado':
      return documento.estado === valor;
    case 'fechaEmision':
      return documento.fechaEmision === valor;
    case 'clase':
      return documento.clase === valor;
    case 'tipoResolucion':
      return documento.tipoResolucion === valor;
    case 'monto':
      return documento.monto !== null && documento.monto === Number(valor);
    case 'seguimiento':
      return documento.seguimiento?.estado === valor;
    case 'areaNotificada':
      return (documento.seguimiento?.notificaciones ?? []).some((item) => item.notificadaEn !== null && contiene(item.area, valor));
    default:
      return contiene(documento[clave], valor);
  }
}

@Component({
  selector: 'app-archive',
  imports: [RouterLink, DialogComponent, IconComponent, SkeletonComponent, ArchiveDocumentDialogComponent, ArchiveTrackingDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive.component.html',
  styleUrl: './archive.component.css',
})
export class ArchiveComponent implements OnInit {
  private readonly servicio = inject(ArchiveService);
  private readonly documentos = inject(DocumentsService);
  private readonly catalogos = inject(CatalogsService);
  private readonly avisos = inject(ToastService);
  private readonly destruir = inject(DestroyRef);
  protected readonly sesion = inject(SessionService);

  protected readonly categorias = CATEGORIAS_ARCHIVO;
  protected readonly textoCategoria = TEXTO_CATEGORIA_ARCHIVO;
  protected readonly textoProcedencia = TEXTO_PROCEDENCIA;
  protected readonly textoClase = TEXTO_CLASE_ARCHIVO;
  protected readonly textoResolucion = TEXTO_TIPO_RESOLUCION;
  protected readonly textoSeguimiento = TEXTO_SEGUIMIENTO;
  protected readonly claseSeguimiento = CLASE_SEGUIMIENTO;
  protected readonly textoEstado = TEXTO_ESTADO_DOCUMENTO;
  protected readonly claseEstado = CLASE_ESTADO_DOCUMENTO;
  protected readonly fechaCorta = fechaCorta;
  protected readonly montoSoles = montoSoles;
  protected readonly pestanas: readonly { valor: Pestana; texto: string }[] = [
    { valor: 'TODOS', texto: 'Todos' },
    { valor: 'EMITIDO', texto: 'Emitidos' },
    { valor: 'RECIBIDO', texto: 'Recibidos' },
  ];

  protected readonly trabajadorId = toSignal(inject(ActivatedRoute).paramMap.pipe(map((parametros) => parametros.get('trabajadorId') ?? '')), {
    initialValue: '',
  });

  protected readonly archivo = resource({
    params: () => (this.trabajadorId() === '' ? undefined : this.trabajadorId()),
    loader: ({ params }) => this.servicio.resumen(params),
  });

  protected readonly error = computed(() => (this.archivo.error() === undefined ? null : mensajeDeError(this.archivo.error())));
  protected readonly datos = computed(() => (this.archivo.hasValue() ? this.archivo.value() : null));
  protected readonly gestiona = computed(() => this.datos()?.puedeGestionar ?? false);

  protected readonly areas = signal<Area[]>([]);
  protected readonly categoria = signal<CategoriaArchivo | null>(null);
  protected readonly pestana = signal<Pestana>('TODOS');
  protected readonly busqueda = signal('');
  protected readonly aplicados = signal<Partial<Record<ClaveFiltro, string>>>({});
  protected readonly borrador = signal<Partial<Record<ClaveFiltro, string>>>({});
  protected readonly filtrosAbiertos = signal(false);

  protected readonly pedido = signal<PedidoDocumento | null>(null);
  protected readonly enSeguimiento = signal<DocumentoArchivo | null>(null);
  protected readonly paraAnular = signal<DocumentoArchivo | null>(null);
  protected readonly motivo = signal('');
  protected readonly anulando = signal(false);
  protected readonly reemplazando = signal<{ id: string; avance: number | null } | null>(null);

  protected readonly filtrosVisibles = computed(() => {
    const actual = this.categoria();
    const conClase = actual !== null && CATEGORIAS_CON_CLASE.includes(actual);
    return FILTROS.filter(
      (filtro) => filtro.alcance === 'todos' || (filtro.alcance === 'con-clase' ? conClase : actual === 'RESOLUCION'),
    );
  });

  protected readonly chips = computed(() => {
    const aplicados = this.aplicados();
    return FILTROS.flatMap((filtro) => {
      const valor = aplicados[filtro.clave];
      if (valor === undefined || valor === '') {
        return [];
      }
      const texto =
        filtro.tipo === 'opciones'
          ? (filtro.opciones.find((opcion) => opcion.valor === valor)?.texto ?? valor)
          : filtro.tipo === 'fecha'
            ? fechaCorta(valor)
            : valor;
      return [{ clave: filtro.clave, texto: `${filtro.etiqueta}: ${texto}` }];
    });
  });

  protected readonly conteo = computed(() => {
    const datos = this.datos();
    const mapa = new Map<CategoriaArchivo, number>();
    for (const item of datos?.conteos ?? []) {
      mapa.set(item.categoria, item.total);
    }
    return mapa;
  });

  protected readonly visibles = computed(() => {
    const datos = this.datos();
    const categoria = this.categoria();
    if (datos === null || categoria === null) {
      return [];
    }
    const pestana = this.pestana();
    const busqueda = this.busqueda().trim();
    const aplicados = Object.entries(this.aplicados()).filter((entrada): entrada is [ClaveFiltro, string] => entrada[1] !== undefined && entrada[1] !== '');
    return datos.documentos.filter(
      (documento) =>
        documento.categoria === categoria &&
        (pestana === 'TODOS' || documento.procedencia === pestana) &&
        aplicados.every(([clave, valor]) => cumpleFiltro(documento, clave, valor)) &&
        (busqueda === '' ||
          [documento.numero, documento.asunto, documento.remitente, documento.destinatario, documento.referencia, documento.meta].some((valor) =>
            contiene(valor, busqueda),
          )),
    );
  });

  protected readonly porEstado = computed(() => {
    const datos = this.datos();
    const categoria = this.categoria();
    const documentos = (datos?.documentos ?? []).filter((documento) => documento.categoria === categoria);
    return ESTADOS_ARCHIVO.flatMap((estado) => {
      const total = documentos.filter((documento) => documento.estado === estado).length;
      return total === 0 ? [] : [{ estado, total, texto: `${total} ${TEXTO_ESTADO_DOCUMENTO[estado].toLowerCase()}` }];
    });
  });

  ngOnInit(): void {
    void this.catalogos.areas().then(
      (areas) => this.areas.set(areas),
      () => this.areas.set([]),
    );
    const temporizador = setInterval(() => {
      const datos = this.datos();
      if (datos !== null && datos.documentos.some((documento) => documento.estado === 'PROCESANDO') && this.pedido() === null) {
        this.archivo.reload();
      }
    }, INTERVALO_PROCESO_MS);
    this.destruir.onDestroy(() => clearInterval(temporizador));
  }

  protected abrirCategoria(categoria: CategoriaArchivo): void {
    this.categoria.set(categoria);
    this.pestana.set('TODOS');
    this.busqueda.set('');
    this.aplicados.set({});
  }

  protected volverACategorias(): void {
    this.categoria.set(null);
  }

  protected actualizarBusqueda(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.busqueda.set(evento.target.value);
    }
  }

  protected abrirFiltros(): void {
    this.borrador.set({ ...this.aplicados() });
    this.filtrosAbiertos.set(true);
  }

  protected escribirFiltro(clave: ClaveFiltro, evento: Event): void {
    if (evento.target instanceof HTMLInputElement || evento.target instanceof HTMLSelectElement) {
      const valor = evento.target.value.trim();
      this.borrador.update((actual) => ({ ...actual, [clave]: valor }));
    }
  }

  protected limpiarBorrador(): void {
    this.borrador.set({});
  }

  protected aplicarFiltros(): void {
    this.aplicados.set({ ...this.borrador() });
    this.filtrosAbiertos.set(false);
  }

  protected quitarFiltro(clave: ClaveFiltro): void {
    this.aplicados.update((actual) => ({ ...actual, [clave]: '' }));
  }

  protected limpiarFiltros(): void {
    this.aplicados.set({});
  }

  protected registrar(): void {
    this.pedido.set({ categoria: this.categoria() ?? 'RESOLUCION', documento: null });
  }

  protected corregir(documento: DocumentoArchivo): void {
    this.pedido.set({ categoria: documento.categoria, documento });
  }

  protected alGuardar(documento: DocumentoArchivo): void {
    const nuevo = this.pedido()?.documento === null;
    this.pedido.set(null);
    this.categoria.set(documento.categoria);
    this.archivo.reload();
    this.avisos.exito(nuevo ? 'Documento registrado. El PDF se está procesando.' : 'Cambios guardados');
  }

  protected alGuardarSeguimiento(documento: DocumentoArchivo): void {
    this.enSeguimiento.set(null);
    this.reemplazarLocal(documento);
    this.avisos.exito('Seguimiento actualizado');
  }

  protected verPdf(documento: DocumentoArchivo, descarga = false): void {
    window.open(this.servicio.urlPdf(documento.id, descarga), '_blank', 'noopener');
  }

  protected pedirAnulacion(documento: DocumentoArchivo): void {
    this.motivo.set('');
    this.paraAnular.set(documento);
  }

  protected escribirMotivo(evento: Event): void {
    if (evento.target instanceof HTMLTextAreaElement) {
      this.motivo.set(evento.target.value);
    }
  }

  protected cerrarAnulacion(): void {
    if (!this.anulando()) {
      this.paraAnular.set(null);
    }
  }

  protected async anular(): Promise<void> {
    const documento = this.paraAnular();
    if (documento === null || this.motivo().trim().length < 5) {
      return;
    }
    this.anulando.set(true);
    try {
      this.reemplazarLocal(await this.servicio.anular(documento.id, this.motivo().trim()));
      this.paraAnular.set(null);
      this.archivo.reload();
      this.avisos.exito('Documento anulado');
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    } finally {
      this.anulando.set(false);
    }
  }

  protected async nuevoPdf(documento: DocumentoArchivo, evento: Event): Promise<void> {
    if (!(evento.target instanceof HTMLInputElement)) {
      return;
    }
    const entrada = evento.target;
    const archivo = entrada.files?.item(0) ?? null;
    entrada.value = '';
    if (archivo === null) {
      return;
    }
    this.reemplazando.set({ id: documento.id, avance: 0 });
    try {
      const subida = this.documentos.subir(archivo, (avance) => this.reemplazando.set({ id: documento.id, avance }));
      let subidaId: string;
      try {
        subidaId = await subida.terminada;
      } catch (error: unknown) {
        this.avisos.error(mensajeDeSubida(error));
        return;
      }
      this.reemplazando.set({ id: documento.id, avance: null });
      this.reemplazarLocal(await this.servicio.reemplazar(documento.id, subidaId));
      this.avisos.exito('PDF recibido. Se está procesando la nueva versión.');
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    } finally {
      this.reemplazando.set(null);
    }
  }

  protected notificadas(documento: DocumentoArchivo): string {
    const lista = documento.seguimiento?.notificaciones ?? [];
    return `${lista.filter((item) => item.notificadaEn !== null).length} de ${lista.length}`;
  }

  private reemplazarLocal(documento: DocumentoArchivo): void {
    this.archivo.update((actual) =>
      actual === undefined ? actual : { ...actual, documentos: actual.documentos.map((item) => (item.id === documento.id ? documento : item)) },
    );
  }
}
