import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DatePickerComponent } from '../../components/date-picker/date-picker.component';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { PdfPickerComponent } from '../../components/pdf-picker/pdf-picker.component';
import { PersonFieldComponent } from '../../components/person-field/person-field.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { mensajeDeError } from '../../core/errors';
import {
  CATEGORIAS_ARCHIVO,
  CATEGORIAS_CON_CLASE,
  TEXTO_CATEGORIA_SINGULAR,
  TEXTO_CLASE_ARCHIVO,
  TEXTO_PROCEDENCIA,
  TEXTO_TIPO_RESOLUCION,
  hoy,
} from '../../core/labels';
import type {
  Area,
  CategoriaArchivo,
  ClaseArchivo,
  DatosDocumentoArchivo,
  DocumentoArchivo,
  ProcedenciaArchivo,
  TipoResolucion,
} from '../../core/models';
import { ArchiveService } from '../../services/archive.service';
import { DocumentsService, mensajeDeSubida, type SubidaEnCurso } from '../../services/documents.service';

export interface PedidoDocumento {
  categoria: CategoriaArchivo;
  documento: DocumentoArchivo | null;
}

@Component({
  selector: 'app-archive-document-dialog',
  imports: [ReactiveFormsModule, DialogComponent, DatePickerComponent, PdfPickerComponent, PersonFieldComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive-document-dialog.component.html',
  styleUrl: './archive-document-dialog.component.css',
})
export class ArchiveDocumentDialogComponent implements OnDestroy {
  private readonly archivo = inject(ArchiveService);
  private readonly documentos = inject(DocumentsService);

  readonly pedido = input<PedidoDocumento | null>(null);
  readonly trabajadorId = input.required<string>();
  readonly areas = input<Area[]>([]);
  readonly cerrar = output();
  readonly guardado = output<DocumentoArchivo>();

  protected readonly categorias = CATEGORIAS_ARCHIVO;
  protected readonly textoCategoria = TEXTO_CATEGORIA_SINGULAR;
  protected readonly textoProcedencia = TEXTO_PROCEDENCIA;
  protected readonly textoClase = TEXTO_CLASE_ARCHIVO;
  protected readonly textoResolucion = TEXTO_TIPO_RESOLUCION;
  protected readonly procedencias: readonly ProcedenciaArchivo[] = ['EMITIDO', 'RECIBIDO'];
  protected readonly clases: readonly ClaseArchivo[] = ['NORMAL', 'REQUERIMIENTO'];
  protected readonly tiposResolucion: readonly TipoResolucion[] = ['RAR', 'RDR'];
  protected readonly hoy = hoy();

  protected readonly formulario = new FormGroup({
    categoria: new FormControl<CategoriaArchivo>('RESOLUCION', { nonNullable: true }),
    procedencia: new FormControl<ProcedenciaArchivo>('EMITIDO', { nonNullable: true }),
    clase: new FormControl<ClaseArchivo>('NORMAL', { nonNullable: true }),
    numero: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(60)] }),
    fechaEmision: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    asunto: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(3), Validators.maxLength(300)] }),
    referencia: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(300)] }),
    remitente: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), Validators.maxLength(200)] }),
    destinatario: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(200)],
    }),
    meta: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(20)] }),
    monto: new FormControl<number | null>(null, { validators: [Validators.min(0)] }),
    tipoResolucion: new FormControl<TipoResolucion>('RAR', { nonNullable: true }),
    observaciones: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    reservado: new FormControl(false, { nonNullable: true }),
  });

  protected readonly categoria = signal<CategoriaArchivo>('RESOLUCION');
  protected readonly clase = signal<ClaseArchivo>('NORMAL');
  protected readonly conClase = computed(() => CATEGORIAS_CON_CLASE.includes(this.categoria()));
  protected readonly esRequerimiento = computed(() => this.conClase() && this.clase() === 'REQUERIMIENTO');
  protected readonly esResolucion = computed(() => this.categoria() === 'RESOLUCION');
  protected readonly editando = computed(() => this.pedido()?.documento ?? null);

  protected readonly areasNotificadas = signal<number[]>([]);
  protected readonly opcionesArea = computed<OpcionBuscable[]>(() => {
    const elegidas = new Set(this.areasNotificadas());
    return this.areas()
      .filter((area) => area.activo && !elegidas.has(area.id))
      .map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre }));
  });
  protected readonly areasElegidas = computed(() => {
    const porId = new Map(this.areas().map((area) => [area.id, area.nombre]));
    return this.areasNotificadas().map((id) => ({ id, nombre: porId.get(id) ?? `Unidad ${id}` }));
  });

  protected readonly pdf = signal<File | null>(null);
  protected readonly progreso = signal<number | null>(null);
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly intentado = signal(false);
  private subida: SubidaEnCurso | null = null;
  private subidaLista: { archivo: File; id: string } | null = null;

  constructor() {
    effect(() => {
      const pedido = this.pedido();
      if (pedido !== null) {
        untracked(() => this.preparar(pedido));
      }
    });
    this.formulario.controls.categoria.valueChanges.subscribe((valor) => this.categoria.set(valor));
    this.formulario.controls.clase.valueChanges.subscribe((valor) => this.clase.set(valor));
  }

  ngOnDestroy(): void {
    this.subida?.cancelar();
  }

  protected invalido(campo: keyof typeof this.formulario.controls): boolean {
    const control = this.formulario.controls[campo];
    return (control.touched || this.intentado()) && control.invalid;
  }

  protected agregarArea(valor: ValorOpcion): void {
    if (typeof valor === 'number' && !this.areasNotificadas().includes(valor)) {
      this.areasNotificadas.update((lista) => [...lista, valor]);
    }
  }

  protected quitarArea(id: number): void {
    this.areasNotificadas.update((lista) => lista.filter((area) => area !== id));
  }

  protected alCerrar(): void {
    if (!this.guardando()) {
      this.subida?.cancelar();
      this.cerrar.emit();
    }
  }

  protected async guardar(): Promise<void> {
    this.intentado.set(true);
    const faltaRequerimiento =
      this.esRequerimiento() && (this.formulario.controls.meta.value.trim() === '' || this.formulario.controls.monto.value === null);
    const actual = this.editando();
    const archivo = this.pdf();
    if (this.formulario.invalid || faltaRequerimiento) {
      this.formulario.markAllAsTouched();
      this.error.set(faltaRequerimiento ? 'Un requerimiento necesita meta y monto.' : 'Revisa los campos marcados.');
      return;
    }
    if (actual === null && archivo === null) {
      this.error.set('Selecciona el PDF del documento.');
      return;
    }
    this.guardando.set(true);
    this.error.set(null);
    try {
      const datos = this.datos();
      if (actual !== null) {
        this.guardado.emit(await this.archivo.editar(actual.id, datos));
        return;
      }
      const subidaId = await this.subir(archivo);
      if (subidaId === null) {
        return;
      }
      const creado = await this.archivo.registrar(this.trabajadorId(), datos, subidaId);
      this.subidaLista = null;
      this.guardado.emit(creado);
    } catch (error: unknown) {
      this.error.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  private async subir(archivo: File | null): Promise<string | null> {
    if (archivo === null) {
      return null;
    }
    if (this.subidaLista !== null && this.subidaLista.archivo === archivo) {
      return this.subidaLista.id;
    }
    this.progreso.set(0);
    try {
      this.subida = this.documentos.subir(archivo, (avance) => this.progreso.set(avance));
      const id = await this.subida.terminada;
      this.subidaLista = { archivo, id };
      return id;
    } catch (error: unknown) {
      this.error.set(mensajeDeSubida(error));
      return null;
    } finally {
      this.subida = null;
      this.progreso.set(null);
    }
  }

  private datos(): DatosDocumentoArchivo {
    const valores = this.formulario.getRawValue();
    const conClase = CATEGORIAS_CON_CLASE.includes(valores.categoria);
    const requerimiento = conClase && valores.clase === 'REQUERIMIENTO';
    const resolucion = valores.categoria === 'RESOLUCION';
    const opcional = (texto: string) => (texto.trim() === '' ? null : texto.trim());
    return {
      categoria: valores.categoria,
      procedencia: valores.procedencia,
      clase: conClase ? valores.clase : null,
      numero: valores.numero.trim(),
      fechaEmision: valores.fechaEmision,
      asunto: valores.asunto.trim(),
      referencia: opcional(valores.referencia),
      remitente: valores.remitente.trim(),
      destinatario: valores.destinatario.trim(),
      meta: requerimiento ? valores.meta.trim() : null,
      monto: requerimiento ? valores.monto : null,
      tipoResolucion: resolucion ? valores.tipoResolucion : null,
      observaciones: opcional(valores.observaciones),
      reservado: valores.reservado,
      areasNotificadas: resolucion ? this.areasNotificadas() : [],
    };
  }

  private preparar(pedido: PedidoDocumento): void {
    const documento = pedido.documento;
    this.error.set(null);
    this.intentado.set(false);
    this.pdf.set(null);
    this.subidaLista = null;
    this.formulario.reset({
      categoria: documento?.categoria ?? pedido.categoria,
      procedencia: documento?.procedencia ?? 'EMITIDO',
      clase: documento?.clase ?? 'NORMAL',
      numero: documento?.numero ?? '',
      fechaEmision: documento?.fechaEmision ?? '',
      asunto: documento?.asunto ?? '',
      referencia: documento?.referencia ?? '',
      remitente: documento?.remitente ?? '',
      destinatario: documento?.destinatario ?? '',
      meta: documento?.meta ?? '',
      monto: documento?.monto ?? null,
      tipoResolucion: documento?.tipoResolucion ?? 'RAR',
      observaciones: documento?.observaciones ?? '',
      reservado: documento?.reservado ?? false,
    });
    this.categoria.set(this.formulario.controls.categoria.value);
    this.clase.set(this.formulario.controls.clase.value);
    this.areasNotificadas.set(documento?.seguimiento?.notificaciones.map((item) => item.areaId) ?? []);
  }
}
