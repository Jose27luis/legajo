import { FormArray, FormControl, FormGroup, FormRecord, Validators } from '@angular/forms';
import type {
  CampoSeccion,
  DatosDocumento,
  Documento,
  NivelAcceso,
  PeriodoLaboral,
  SeccionLegajo,
  TipoDocumento,
  ValorCampo,
} from '../../core/models';

export type FormularioPeriodo = FormGroup<{
  cargo: FormControl<string>;
  lugar: FormControl<string>;
  inicio: FormControl<string>;
  fin: FormControl<string>;
}>;

export type FormularioDocumento = FormGroup<{
  tipoDocumentoId: FormControl<number | null>;
  numero: FormControl<string>;
  fechaEmision: FormControl<string>;
  fechaVencimiento: FormControl<string>;
  emisor: FormControl<string>;
  observaciones: FormControl<string>;
  ubicacionFisica: FormControl<string>;
  nivelAcceso: FormControl<NivelAcceso>;
  datos: FormRecord<FormControl<string>>;
  periodos: FormArray<FormularioPeriodo>;
}>;

interface ValoresPeriodo {
  cargo: string;
  lugar: string;
  inicio: string;
  fin: string;
}

const PERIODO_VACIO: ValoresPeriodo = { cargo: '', lugar: '', inicio: '', fin: '' };

export function crearPeriodo(valores: ValoresPeriodo = PERIODO_VACIO): FormularioPeriodo {
  const requerido = (valor: string, maximo: number | null) =>
    new FormControl(valor, { nonNullable: true, validators: maximo === null ? [Validators.required] : [Validators.required, Validators.maxLength(maximo)] });
  return new FormGroup({
    cargo: requerido(valores.cargo, 220),
    lugar: requerido(valores.lugar, 250),
    inicio: requerido(valores.inicio, null),
    fin: requerido(valores.fin, null),
  });
}

export function tienePeriodos(tipo: TipoDocumento | null | undefined): boolean {
  return tipo?.formulario.periodosLaborales === true;
}

function valoresDePeriodo(periodo: PeriodoLaboral): ValoresPeriodo {
  return { cargo: periodo.cargo ?? '', lugar: periodo.lugar ?? '', inicio: periodo.inicio ?? '', fin: periodo.fin ?? '' };
}

function sincronizarPeriodos(formulario: FormularioDocumento, tipo: TipoDocumento | null, guardados: readonly PeriodoLaboral[]): void {
  const periodos = formulario.controls.periodos;
  if (!tienePeriodos(tipo)) {
    periodos.clear({ emitEvent: false });
    return;
  }
  if (periodos.length > 0) {
    return;
  }
  const iniciales = guardados.length > 0 ? guardados.map(valoresDePeriodo) : [PERIODO_VACIO];
  for (const valores of iniciales) {
    periodos.push(crearPeriodo(valores), { emitEvent: false });
  }
}

const CAMPOS_NUMERICOS = new Set(['regimen', 'area', 'cargo', 'numero']);

const opcional = (valor: string): string | null => {
  const limpio = valor.trim().replace(/\s+/g, ' ');
  return limpio === '' ? null : limpio;
};

export function campoVisible(campo: CampoSeccion, datos: Readonly<Record<string, string | undefined>>): boolean {
  if (campo.visibleSi === undefined) {
    return true;
  }
  const valor = datos[campo.visibleSi.clave];
  return valor !== undefined && campo.visibleSi.valores.includes(valor);
}

export function campoExigido(campo: CampoSeccion): boolean {
  return campo.obligatorio || campo.visibleSi !== undefined;
}

export function opcionesDependientes(campo: CampoSeccion, valorPadre: string): readonly string[] {
  return campo.dependeDe?.opciones[valorPadre] ?? campo.opciones ?? [];
}

export function opcionesContrato(documentos: readonly Documento[]): { valor: string; etiqueta: string; detalle: string | null }[] {
  return documentos
    .filter((documento) => documento.tipo.accion === 'VINCULO' && documento.estado !== 'ANULADO' && !esAdenda(documento))
    .map((documento) => ({
      valor: documento.id,
      etiqueta: `${documento.tipo.nombre} N.º ${documento.numero ?? 'sin número'}`,
      detalle: documento.fechaEmision,
    }));
}

function esAdenda(documento: Documento): boolean {
  return documento.tipo.campos.some((campo) => campo.tipo === 'contrato');
}

export function camposDelDocumento(seccion: SeccionLegajo, tipo: TipoDocumento | null): CampoSeccion[] {
  return [...seccion.campos, ...(tipo?.campos ?? [])];
}

export function crearFormularioDocumento(): FormularioDocumento {
  return new FormGroup({
    tipoDocumentoId: new FormControl<number | null>(null, { validators: [Validators.required] }),
    numero: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(60)] }),
    fechaEmision: new FormControl('', { nonNullable: true }),
    fechaVencimiento: new FormControl('', { nonNullable: true }),
    emisor: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(160)] }),
    observaciones: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    ubicacionFisica: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(120)] }),
    nivelAcceso: new FormControl<NivelAcceso>('NORMAL', { nonNullable: true }),
    datos: new FormRecord<FormControl<string>>({}),
    periodos: new FormArray<FormularioPeriodo>([]),
  });
}

export function sincronizarCampos(
  formulario: FormularioDocumento,
  seccion: SeccionLegajo,
  tipo: TipoDocumento | null,
  guardados: Record<string, ValorCampo>,
  periodosGuardados: readonly PeriodoLaboral[] = [],
): void {
  sincronizarPeriodos(formulario, tipo, periodosGuardados);
  const datos = formulario.controls.datos;
  const campos = camposDelDocumento(seccion, tipo);
  const claves = new Set(campos.map((campo) => campo.clave));
  for (const clave of Object.keys(datos.controls)) {
    if (!claves.has(clave)) {
      datos.removeControl(clave, { emitEvent: false });
    }
  }
  for (const campo of campos) {
    if (datos.contains(campo.clave)) {
      continue;
    }
    const guardado = guardados[campo.clave] ?? null;
    datos.addControl(
      campo.clave,
      new FormControl(guardado === null ? '' : String(guardado), {
        nonNullable: true,
        validators: campo.obligatorio ? [Validators.required] : [],
      }),
      { emitEvent: false },
    );
  }
  bloquearSinTipo(formulario, tipo === null);
}

function bloquearSinTipo(formulario: FormularioDocumento, bloquear: boolean): void {
  for (const [clave, control] of Object.entries(formulario.controls)) {
    if (clave === 'tipoDocumentoId') {
      continue;
    }
    if (bloquear) {
      control.disable({ emitEvent: false });
    } else {
      control.enable({ emitEvent: false });
    }
  }
}

export function prepararFormularioDocumento(formulario: FormularioDocumento, seccion: SeccionLegajo, documento: Documento | null): void {
  const tipoId = documento?.tipo.id ?? (seccion.tipos.length === 1 ? seccion.tipos[0].id : null);
  const tipo = seccion.tipos.find((item) => item.id === tipoId) ?? documento?.tipo ?? null;
  for (const clave of Object.keys(formulario.controls.datos.controls)) {
    formulario.controls.datos.removeControl(clave, { emitEvent: false });
  }
  formulario.controls.periodos.clear({ emitEvent: false });
  sincronizarCampos(formulario, seccion, tipo, documento?.datos ?? {}, documento?.periodos ?? []);
  formulario.reset(
    {
      tipoDocumentoId: tipoId,
      numero: documento?.numero ?? '',
      fechaEmision: documento?.fechaEmision ?? '',
      fechaVencimiento: documento?.fechaVencimiento ?? '',
      emisor: documento?.emisor ?? '',
      observaciones: documento?.observaciones ?? '',
      ubicacionFisica: documento?.ubicacionFisica ?? '',
      nivelAcceso: documento?.nivelAcceso ?? 'NORMAL',
      periodos: formulario.controls.periodos.getRawValue(),
    },
    { emitEvent: false },
  );
  for (const [clave, control] of Object.entries(formulario.controls.datos.controls)) {
    const guardado = documento?.datos[clave] ?? null;
    control.setValue(guardado === null ? '' : String(guardado), { emitEvent: false });
  }
}

export function leerFormularioDocumento(formulario: FormularioDocumento, seccion: SeccionLegajo): DatosDocumento | string {
  formulario.markAllAsTouched();
  const valores = formulario.getRawValue();
  const tipo = seccion.tipos.find((item) => item.id === valores.tipoDocumentoId);
  if (tipo === undefined) {
    return 'Selecciona el tipo de documento.';
  }
  if (tipo.requiereNumero && valores.numero.trim() === '') {
    return 'Este tipo de documento exige su número.';
  }
  if (formulario.invalid) {
    return 'Revisa los campos marcados.';
  }
  if (valores.fechaVencimiento !== '' && valores.fechaEmision !== '' && valores.fechaVencimiento < valores.fechaEmision) {
    return 'El vencimiento no puede ser anterior a la emisión.';
  }
  const datos: Record<string, ValorCampo> = {};
  for (const campo of camposDelDocumento(seccion, tipo)) {
    if (!campoVisible(campo, valores.datos)) {
      datos[campo.clave] = null;
      continue;
    }
    const valor = opcional(valores.datos[campo.clave] ?? '');
    if (valor === null && campoExigido(campo)) {
      return `Completa el campo "${campo.etiqueta}".`;
    }
    const padre = campo.dependeDe === undefined ? null : opcional(valores.datos[campo.dependeDe.clave] ?? '');
    if (valor !== null && padre !== null && !opcionesDependientes(campo, padre).includes(valor)) {
      return `"${campo.etiqueta}" no corresponde a lo elegido antes.`;
    }
    datos[campo.clave] = valor !== null && CAMPOS_NUMERICOS.has(campo.tipo) ? Number(valor) : valor;
  }
  const inicio = datos['inicio'];
  const fin = datos['fin'];
  if (typeof inicio === 'string' && typeof fin === 'string' && fin < inicio) {
    return 'La fecha de término no puede ser anterior a la fecha de inicio.';
  }
  const periodos = leerPeriodos(tipo, valores.periodos, valores.fechaEmision, valores.emisor);
  if (typeof periodos === 'string') {
    return periodos;
  }
  return {
    tipoDocumentoId: tipo.id,
    numero: opcional(valores.numero),
    fechaEmision: opcional(valores.fechaEmision),
    fechaVencimiento: opcional(valores.fechaVencimiento),
    emisor: opcional(valores.emisor),
    observaciones: opcional(valores.observaciones),
    ubicacionFisica: opcional(valores.ubicacionFisica),
    nivelAcceso: tipo.restringido && valores.nivelAcceso === 'NORMAL' ? 'RESTRINGIDO' : valores.nivelAcceso,
    datos,
    periodos,
  };
}

function leerPeriodos(
  tipo: TipoDocumento,
  periodos: readonly ValoresPeriodo[],
  fechaEmision: string,
  emisor: string,
): DatosDocumento['periodos'] | string {
  if (!tienePeriodos(tipo)) {
    return [];
  }
  if (opcional(emisor) === null) {
    return `Completa el campo "${tipo.formulario.emisor ?? 'Entidad emisora'}".`;
  }
  if (fechaEmision === '') {
    return `Completa el campo "${tipo.formulario.fechaEmision ?? 'Fecha de emisión'}".`;
  }
  if (periodos.length === 0) {
    return 'Agrega al menos un período laboral.';
  }
  const leidos: DatosDocumento['periodos'] = [];
  for (const [indice, periodo] of periodos.entries()) {
    const cargo = opcional(periodo.cargo);
    const lugar = opcional(periodo.lugar);
    if (cargo === null || lugar === null || periodo.inicio === '' || periodo.fin === '') {
      return `Período ${indice + 1}: completa el cargo, el lugar y las dos fechas.`;
    }
    if (periodo.fin < periodo.inicio) {
      return `Período ${indice + 1}: la fecha de término es anterior a la de inicio.`;
    }
    if (periodo.fin > fechaEmision) {
      return `Período ${indice + 1}: la fecha de término es posterior a la emisión del documento.`;
    }
    leidos.push({ cargo, lugar, inicio: periodo.inicio, fin: periodo.fin });
  }
  return leidos;
}
