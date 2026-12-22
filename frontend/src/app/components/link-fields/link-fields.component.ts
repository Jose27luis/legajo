import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { ReactiveFormsModule, type FormGroup } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeDeError } from '../../core/errors';
import { SessionService } from '../../core/session.service';
import { LinkOptionsService } from '../../services/link-options.service';
import { SearchSelectComponent, type OpcionBuscable } from '../search-select/search-select.component';
import type { CamposVinculo } from './link-form';

let siguienteId = 1;

const OPCIONES_TIPO_PERSONAL: readonly OpcionBuscable[] = [
  { valor: 'ADMINISTRATIVO', etiqueta: 'Administrativo' },
  { valor: 'ASISTENCIAL', etiqueta: 'Asistencial' },
];

@Component({
  selector: 'app-link-fields',
  imports: [ReactiveFormsModule, RouterLink, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './link-fields.component.html',
  styleUrl: './link-fields.component.css',
})
export class LinkFieldsComponent implements OnInit {
  private readonly servicio = inject(LinkOptionsService);
  protected readonly sesion = inject(SessionService);

  readonly grupo = input.required<FormGroup<CamposVinculo>>();
  readonly etiquetaReferencia = input('Documento de sustento');

  protected readonly prefijo = `vinculo-${siguienteId++}`;
  protected readonly opciones = this.servicio.opciones;
  protected readonly error = signal<string | null>(null);
  protected readonly opcionesTipoPersonal = OPCIONES_TIPO_PERSONAL;
  protected readonly regimenes = computed<OpcionBuscable[]>(() =>
    (this.opciones()?.regimenes ?? []).map((regimen) => ({ valor: regimen.id, etiqueta: regimen.nombre })),
  );
  protected readonly condiciones = computed<OpcionBuscable[]>(() => [
    { valor: '', etiqueta: 'No registrada' },
    ...(this.opciones()?.condicionesLaborales ?? []).map((condicion) => ({ valor: condicion, etiqueta: condicion })),
  ]);
  protected readonly cargos = computed<OpcionBuscable[]>(() =>
    (this.opciones()?.cargos ?? []).map((cargo) => ({ valor: cargo.id, etiqueta: cargo.nombre })),
  );
  protected readonly areas = computed<OpcionBuscable[]>(() =>
    (this.opciones()?.areasDeTrabajo ?? []).map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre })),
  );
  protected readonly faltanCatalogos = computed(() => {
    const opciones = this.opciones();
    return opciones !== null && (opciones.cargos.length === 0 || opciones.areasDeTrabajo.length === 0);
  });

  ngOnInit(): void {
    this.servicio.cargar(true).catch((error: unknown) => this.error.set(mensajeDeError(error)));
  }

  protected invalido(campo: keyof CamposVinculo): boolean {
    const control = this.grupo().controls[campo];
    return control.touched && control.invalid;
  }
}
