import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { NIVELES_ACCESO, TEXTO_NIVEL_ACCESO, hoy } from '../../core/labels';
import type { CampoSeccion, FormularioTipo, NivelAcceso, SeccionLegajo, TipoDocumento } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { LinkOptionsService } from '../../services/link-options.service';
import { DatePickerComponent } from '../date-picker/date-picker.component';
import { SearchSelectComponent, type OpcionBuscable } from '../search-select/search-select.component';
import {
  campoExigido,
  campoVisible,
  crearPeriodo,
  opcionesDependientes,
  sincronizarCampos,
  tienePeriodos,
  type FormularioDocumento,
  type FormularioPeriodo,
} from './document-form';

const OPCION_VACIA: OpcionBuscable = { valor: '', etiqueta: 'Seleccionar...' };
const SOLO_VACIA: readonly OpcionBuscable[] = [OPCION_VACIA];
const FORMULARIO_BASE: FormularioTipo = { numero: 'Número de documento', fechaEmision: 'Fecha de emisión' };

@Component({
  selector: 'app-document-fields',
  imports: [ReactiveFormsModule, NgTemplateOutlet, SearchSelectComponent, DatePickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './document-fields.component.html',
  styleUrl: './document-fields.component.css',
})
export class DocumentFieldsComponent {
  private readonly sesion = inject(SessionService);
  private readonly opcionesVinculo = inject(LinkOptionsService);

  readonly grupo = input.required<FormularioDocumento>();
  readonly seccion = input.required<SeccionLegajo>();
  readonly prefijo = input.required<string>();
  readonly compacto = input(false);
  readonly contratos = input<readonly OpcionBuscable[]>([]);
  readonly trabajador = input<string | null>(null);

  protected readonly hoy = hoy();

  protected readonly niveles = computed<readonly NivelAcceso[]>(() =>
    NIVELES_ACCESO.filter(
      (nivel) =>
        nivel === 'NORMAL' ||
        (nivel === 'RESTRINGIDO' && this.sesion.tiene('documentos.restringidos')) ||
        (nivel === 'MUY_RESTRINGIDO' && this.sesion.tiene('documentos.muy_restringidos')),
    ),
  );

  private readonly variantesNivel = computed(() => {
    const armar = (bloquearNormal: boolean): OpcionBuscable[] =>
      this.niveles().map((nivel) => ({
        valor: nivel,
        etiqueta: TEXTO_NIVEL_ACCESO[nivel],
        deshabilitada: bloquearNormal && nivel === 'NORMAL',
      }));
    return { libre: armar(false), restringido: armar(true) };
  });

  protected readonly opcionesTipo = computed<OpcionBuscable[]>(() =>
    this.seccion().tipos.map((tipo) => ({ valor: tipo.id, etiqueta: tipo.nombre })),
  );

  private readonly catalogos = computed(() => {
    const opciones = this.opcionesVinculo.opciones();
    const aOpcion = (item: { id: number; nombre: string }): OpcionBuscable => ({ valor: String(item.id), etiqueta: item.nombre });
    return {
      regimen: [OPCION_VACIA, ...(opciones?.regimenes ?? []).map(aOpcion)],
      cargo: [OPCION_VACIA, ...(opciones?.cargos ?? []).map(aOpcion)],
      contrato: [OPCION_VACIA, ...this.contratos()],
    };
  });

  constructor() {
    void this.opcionesVinculo.cargar();
    effect((alLimpiar) => {
      const grupo = this.grupo();
      const seccion = this.seccion();
      const suscripcion = grupo.controls.tipoDocumentoId.valueChanges.subscribe((id) => {
        const tipo = seccion.tipos.find((item) => item.id === id) ?? null;
        sincronizarCampos(grupo, seccion, tipo, {});
      });
      alLimpiar(() => suscripcion.unsubscribe());
    });
  }

  protected tipoElegido(): TipoDocumento | null {
    const id = this.grupo().controls.tipoDocumentoId.value;
    return this.seccion().tipos.find((tipo) => tipo.id === id) ?? null;
  }

  protected formulario(): FormularioTipo {
    return this.tipoElegido()?.formulario ?? FORMULARIO_BASE;
  }

  protected opcionesEmisor(): readonly OpcionBuscable[] {
    return [OPCION_VACIA, ...(this.formulario().emisorOpciones ?? []).map((opcion) => ({ valor: opcion, etiqueta: opcion }))];
  }

  protected camposDelTipo(): CampoSeccion[] {
    return this.tipoElegido()?.campos ?? [];
  }

  protected guia(): string | null {
    const tipo = this.tipoElegido();
    if (tipo === null || tipo.accion !== 'VINCULO') {
      return null;
    }
    return 'Documento de vínculo laboral: el sistema decide si es primer ingreso, renovación o reingreso según el estado del trabajador y la fecha de inicio.';
  }

  protected opcionesDe(campo: CampoSeccion): readonly OpcionBuscable[] {
    if (campo.tipo === 'area') {
      const tipos = campo.tiposArea;
      const areas = (this.opcionesVinculo.opciones()?.areas ?? []).filter((area) => tipos === undefined || tipos.includes(area.tipo));
      return [OPCION_VACIA, ...areas.map((area) => ({ valor: String(area.id), etiqueta: area.nombre, detalle: area.padreNombre }))];
    }
    if (campo.tipo === 'regimen' || campo.tipo === 'cargo' || campo.tipo === 'contrato') {
      return this.catalogos()[campo.tipo];
    }
    if (campo.tipo !== 'seleccion') {
      return SOLO_VACIA;
    }
    const padre = campo.dependeDe === undefined ? '' : (this.grupo().controls.datos.controls[campo.dependeDe.clave]?.value ?? '');
    return [OPCION_VACIA, ...opcionesDependientes(campo, padre).map((opcion) => ({ valor: opcion, etiqueta: opcion }))];
  }

  protected alCambiarDato(campo: CampoSeccion): void {
    const datos = this.grupo().controls.datos;
    for (const hijo of this.camposDelTipo().filter((item) => item.dependeDe?.clave === campo.clave)) {
      datos.controls[hijo.clave]?.setValue('');
    }
    for (const oculto of this.camposDelTipo().filter((item) => item.visibleSi?.clave === campo.clave)) {
      if (!campoVisible(oculto, datos.getRawValue())) {
        datos.controls[oculto.clave]?.setValue('');
      }
    }
  }

  protected visible(campo: CampoSeccion): boolean {
    return campoVisible(campo, this.grupo().controls.datos.getRawValue());
  }

  protected exigido(campo: CampoSeccion): boolean {
    return campoExigido(campo);
  }

  protected opcionesNivel(): readonly OpcionBuscable[] {
    const variantes = this.variantesNivel();
    return this.tipoElegido()?.restringido === true ? variantes.restringido : variantes.libre;
  }

  protected esSeleccion(campo: CampoSeccion): boolean {
    return (
      campo.tipo === 'seleccion' || campo.tipo === 'regimen' || campo.tipo === 'area' || campo.tipo === 'cargo' || campo.tipo === 'contrato'
    );
  }

  protected id(nombre: string): string {
    return `${this.prefijo()}-${nombre}`;
  }

  protected tipoInvalido(): boolean {
    const control = this.grupo().controls.tipoDocumentoId;
    return control.touched && control.invalid;
  }

  protected campoInvalido(campo: CampoSeccion): boolean {
    const control = this.grupo().controls.datos.controls[campo.clave];
    return control !== undefined && control.touched && (control.invalid || (campoExigido(campo) && control.value.trim() === ''));
  }

  protected tipoEntrada(campo: CampoSeccion): string {
    return campo.tipo === 'numero' ? 'number' : 'text';
  }

  protected conPeriodos(): boolean {
    return tienePeriodos(this.tipoElegido());
  }

  protected periodos(): readonly FormularioPeriodo[] {
    return this.grupo().controls.periodos.controls;
  }

  protected agregarPeriodo(): void {
    const periodos = this.grupo().controls.periodos;
    periodos.push(crearPeriodo());
    const indice = periodos.length - 1;
    queueMicrotask(() => document.getElementById(this.id(`periodo-${indice}-cargo`))?.focus());
  }

  protected quitarPeriodo(indice: number): void {
    const periodos = this.grupo().controls.periodos;
    if (periodos.length > 1) {
      periodos.removeAt(indice);
    }
  }

  protected periodoInvalido(periodo: FormularioPeriodo, campo: 'cargo' | 'lugar' | 'inicio' | 'fin'): boolean {
    const control = periodo.controls[campo];
    return control.touched && control.invalid;
  }

  protected generalInvalido(campo: 'emisor' | 'fechaEmision'): boolean {
    const control = this.grupo().controls[campo];
    return this.conPeriodos() && control.touched && control.value.trim() === '';
  }
}
