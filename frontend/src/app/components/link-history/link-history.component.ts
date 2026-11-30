import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { paginar } from '../../core/pagination';
import {
  MOTIVOS_CESE,
  TEXTO_MOTIVO_FIN,
  TEXTO_MOVIMIENTO,
  detalleMovimientoPersonal,
  esMovimientoPersonal,
  esSalidaDocumentada,
  experienciasAcreditadas,
  fechaCorta,
  fechaMovimientoPersonal,
  fechaRenuncia,
  periodoDeLaExperiencia,
  periodoDelMovimiento,
  periodoDelMovimientoPersonal,
  renunciaDelPeriodo,
  textoDato,
  type ExperienciaAcreditada,
} from '../../core/labels';
import type { Documento, MovimientoLaboral, TrabajadorDetalle, Vinculo } from '../../core/models';
import { PagerComponent } from '../pager/pager.component';
import { PeriodDialogComponent } from '../period-dialog/period-dialog.component';

const VINCULOS_POR_PAGINA = 5;

interface Linea {
  texto: string;
  clase: string;
}

@Component({
  selector: 'app-link-history',
  imports: [PagerComponent, PeriodDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './link-history.component.html',
  styleUrl: './link-history.component.css',
})
export class LinkHistoryComponent {
  readonly trabajador = input.required<TrabajadorDetalle>();
  readonly documentos = input<Documento[]>([]);
  readonly registrado = output<Documento>();

  protected readonly fechaCorta = fechaCorta;
  protected readonly textoMovimiento = TEXTO_MOVIMIENTO;
  protected readonly periodo = signal<Vinculo | null>(null);

  private readonly movimientosPorPeriodo = computed(() => {
    const trabajador = this.trabajador();
    const grupos = new Map<string | null, MovimientoLaboral[]>();
    const ordenados = [...trabajador.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
    for (const movimiento of ordenados) {
      const periodo = periodoDelMovimiento(movimiento, trabajador.vinculos, this.documentos());
      grupos.set(periodo, [...(grupos.get(periodo) ?? []), movimiento]);
    }
    return grupos;
  });
  protected readonly sinPeriodo = computed(() => this.movimientosPorPeriodo().get(null) ?? []);

  private readonly personalPorPeriodo = computed(() => {
    const vinculos = this.trabajador().vinculos;
    const grupos = new Map<string | null, Documento[]>();
    const lista = this.documentos()
      .filter(esMovimientoPersonal)
      .sort((a, b) => (fechaMovimientoPersonal(a) ?? '').localeCompare(fechaMovimientoPersonal(b) ?? ''));
    for (const documento of lista) {
      const periodo = periodoDelMovimientoPersonal(documento, vinculos);
      grupos.set(periodo, [...(grupos.get(periodo) ?? []), documento]);
    }
    return grupos;
  });
  protected readonly personalSinPeriodo = computed(() => this.personalPorPeriodo().get(null) ?? []);

  private readonly experienciaPorPeriodo = computed(() => {
    const vinculos = this.trabajador().vinculos;
    const grupos = new Map<string | null, ExperienciaAcreditada[]>();
    for (const experiencia of experienciasAcreditadas(this.documentos())) {
      const periodo = periodoDeLaExperiencia(experiencia, vinculos);
      grupos.set(periodo, [...(grupos.get(periodo) ?? []), experiencia]);
    }
    return grupos;
  });
  protected readonly experienciaSinPeriodo = computed(() => this.experienciaPorPeriodo().get(null) ?? []);

  protected experiencia(vinculo: Vinculo): ExperienciaAcreditada[] {
    return this.experienciaPorPeriodo().get(vinculo.id) ?? [];
  }

  protected lineasExperiencia(experiencia: ExperienciaAcreditada): Linea[] {
    const { periodo, documento } = experiencia;
    const desde = periodo.inicio === null ? 'sin fecha de inicio' : fechaCorta(periodo.inicio);
    const hasta = periodo.fin === null ? 'sin fecha de término' : fechaCorta(periodo.fin);
    return [
      { texto: `${periodo.cargo ?? 'Cargo no registrado'} · ${periodo.lugar ?? 'Lugar no registrado'}`, clase: 'titulo-movimiento' },
      { texto: `Del ${desde} al ${hasta}`, clase: '' },
      { texto: `${documento.tipo.nombre} · ${this.referencia(documento)}`, clase: 'meta-movimiento' },
      { texto: this.archivo(documento), clase: 'archivo-movimiento' },
    ];
  }

  protected movimientos(vinculo: Vinculo): MovimientoLaboral[] {
    return this.movimientosPorPeriodo().get(vinculo.id) ?? [];
  }

  protected personal(vinculo: Vinculo): Documento[] {
    return this.personalPorPeriodo().get(vinculo.id) ?? [];
  }

  protected lineasPersonal(documento: Documento): Linea[] {
    return [
      { texto: documento.tipo.nombre, clase: 'titulo-movimiento' },
      { texto: this.referencia(documento), clase: 'meta-movimiento' },
      ...detalleMovimientoPersonal(documento).map((texto) => ({ texto, clase: '' })),
      { texto: this.archivo(documento), clase: 'archivo-movimiento' },
    ];
  }

  private referencia(documento: Documento): string {
    const partes = [
      documento.numero === null ? null : `N.º ${documento.numero}`,
      documento.fechaEmision === null ? null : `Emitido el ${fechaCorta(documento.fechaEmision)}`,
    ].filter((parte) => parte !== null);
    return partes.length === 0 ? 'Sin número ni fecha de emisión' : partes.join(' · ');
  }

  private archivo(documento: Documento): string {
    return documento.versiones.find((version) => version.actual)?.nombreOriginal ?? documento.tipo.nombre;
  }

  protected lineasMovimiento(movimiento: MovimientoLaboral): Linea[] {
    const documento = this.documentos().find((item) => item.id === movimiento.documentoId) ?? null;
    const desde = `${TEXTO_MOVIMIENTO[movimiento.tipo]} desde el ${fechaCorta(movimiento.fecha)}`;
    if (documento === null) {
      return [
        { texto: TEXTO_MOVIMIENTO[movimiento.tipo], clase: 'titulo-movimiento' },
        { texto: desde, clase: '' },
        { texto: `${movimiento.areaOrigen.nombre} → ${movimiento.areaDestino.nombre}`, clase: '' },
      ];
    }
    const fin = textoDato(documento, 'fechaFinRotacion') ?? textoDato(documento, 'fechaTermino');
    const cargo = textoDato(documento, 'cargoAsignado');
    return [
      { texto: documento.tipo.nombre, clase: 'titulo-movimiento' },
      { texto: this.referencia(documento), clase: 'meta-movimiento' },
      { texto: fin === null ? desde : `${desde} hasta el ${fechaCorta(fin)}`, clase: '' },
      { texto: `${movimiento.areaOrigen.nombre} → ${movimiento.areaDestino.nombre}`, clase: '' },
      ...(cargo === null ? [] : [{ texto: `Cargo o función: ${cargo}`, clase: '' }]),
      { texto: this.archivo(documento), clase: 'archivo-movimiento' },
    ];
  }

  protected readonly vinculos = paginar(
    () => this.trabajador().vinculos,
    VINCULOS_POR_PAGINA,
    () => this.trabajador().id,
  );

  protected esCese(vinculo: Vinculo): boolean {
    return esSalidaDocumentada(vinculo, this.documentos());
  }

  protected estado(vinculo: Vinculo): string {
    if (vinculo.fechaFin === null) {
      return 'ACTIVO';
    }
    return this.esCese(vinculo) ? 'CESADO' : 'CONCLUIDO';
  }

  protected motivoTermino(vinculo: Vinculo, renuncia: string | null): string | null {
    if (renuncia !== null && renunciaDelPeriodo(vinculo, this.documentos()) !== null) {
      return vinculo.fechaFin === null ? 'Renuncia voluntaria presentada' : 'Terminó por renuncia voluntaria';
    }
    if (vinculo.motivoFin === null) {
      return null;
    }
    const texto = `Terminó por ${TEXTO_MOTIVO_FIN[vinculo.motivoFin].toLowerCase()}`;
    return this.sinSustento(vinculo) ? `${texto}, no hay documento de sustento` : texto;
  }

  protected sinSustento(vinculo: Vinculo): boolean {
    const motivo = vinculo.motivoFin;
    if (motivo === null || motivo === 'FIN_CONTRATO' || !MOTIVOS_CESE.some((cese) => cese === motivo)) {
      return false;
    }
    const documentado = this.documentos().some(
      (documento) => documento.vinculoId === vinculo.id && documento.seccion === 11 && documento.estado !== 'ANULADO',
    );
    return !documentado && renunciaDelPeriodo(vinculo, this.documentos()) === null;
  }

  protected esConcluido(vinculo: Vinculo): boolean {
    return vinculo.fechaFin !== null && !this.esCese(vinculo);
  }

  protected renuncia(vinculo: Vinculo): string | null {
    const documento = renunciaDelPeriodo(vinculo, this.documentos());
    if (documento === null && vinculo.motivoFin !== 'RENUNCIA') {
      return null;
    }
    const fecha = documento === null ? vinculo.fechaFin : fechaRenuncia(documento, vinculo);
    return fecha === null ? 'RENUNCIA' : `RENUNCIA · ${fechaCorta(fecha)}`;
  }

  protected pistaPeriodo(vinculo: Vinculo): string {
    if (this.esCese(vinculo)) {
      return 'Ver sustento del cese · Sección 11';
    }
    if (renunciaDelPeriodo(vinculo, this.documentos()) !== null) {
      return 'Ver sustento y carta de renuncia';
    }
    const vinculados = this.documentos().some((documento) => documento.vinculoId === vinculo.id && documento.seccion === 2);
    return vinculados ? 'Ver documento sustentatorio · Sección 02' : 'Sin documento sustentatorio · Sección 02';
  }
}
