import { ChangeDetectionStrategy, Component, computed, effect, forwardRef, inject, input, resource, signal } from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import type { PersonaArchivo } from '../../core/models';
import { ArchiveService } from '../../services/archive.service';
import { SpinnerComponent } from '../spinner/spinner.component';

const ESPERA_MS = 300;
const LIMITE_LISTA = 50;

@Component({
  selector: 'app-person-field',
  imports: [SpinnerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './person-field.component.html',
  styleUrl: './person-field.component.css',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PersonFieldComponent), multi: true }],
})
export class PersonFieldComponent implements ControlValueAccessor {
  private readonly servicio = inject(ArchiveService);

  readonly idCampo = input.required<string>();
  readonly invalido = input(false);
  readonly descripcion = input<string | null>(null);

  protected readonly limite = LIMITE_LISTA;
  protected readonly valor = signal('');
  protected readonly abierto = signal(false);
  protected readonly activa = signal(-1);
  protected readonly deshabilitado = signal(false);
  private readonly filtro = signal('');
  private readonly termino = signal('');

  protected readonly personas = resource({
    params: () => (this.abierto() ? { texto: this.termino() } : undefined),
    loader: ({ params }) => this.servicio.personas(params.texto),
  });
  protected readonly lista = computed(() => (this.personas.hasValue() ? this.personas.value() : []));

  private alCambiar: (valor: string) => void = () => undefined;
  private alTocar: () => void = () => undefined;

  constructor() {
    effect((alLimpiar) => {
      const texto = this.filtro().trim();
      const temporizador = setTimeout(() => this.termino.set(texto), ESPERA_MS);
      alLimpiar(() => clearTimeout(temporizador));
    });
  }

  writeValue(valor: unknown): void {
    this.valor.set(typeof valor === 'string' ? valor : '');
  }

  registerOnChange(funcion: (valor: string) => void): void {
    this.alCambiar = funcion;
  }

  registerOnTouched(funcion: () => void): void {
    this.alTocar = funcion;
  }

  setDisabledState(deshabilitado: boolean): void {
    this.deshabilitado.set(deshabilitado);
  }

  protected detalle(persona: PersonaArchivo): string {
    return [persona.cargo, persona.area, persona.estado === 'CESADO' ? 'Cesado' : null].filter((parte) => parte !== null).join(' · ');
  }

  protected abrir(): void {
    if (!this.abierto() && !this.deshabilitado()) {
      this.filtro.set('');
      this.termino.set('');
      this.activa.set(-1);
      this.abierto.set(true);
    }
  }

  protected escribir(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.abrir();
      this.valor.set(evento.target.value);
      this.filtro.set(evento.target.value);
      this.activa.set(-1);
      this.alCambiar(evento.target.value);
    }
  }

  protected elegir(persona: PersonaArchivo): void {
    this.valor.set(persona.nombre);
    this.alCambiar(persona.nombre);
    this.abierto.set(false);
  }

  protected salir(): void {
    this.abierto.set(false);
    this.alTocar();
  }

  protected teclado(evento: KeyboardEvent): void {
    if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
      evento.preventDefault();
      if (!this.abierto()) {
        this.abrir();
        return;
      }
      this.mover(evento.key === 'ArrowDown' ? 1 : -1);
    } else if (evento.key === 'Enter' && this.abierto()) {
      evento.preventDefault();
      const persona = this.lista()[this.activa()];
      if (persona === undefined) {
        this.abierto.set(false);
      } else {
        this.elegir(persona);
      }
    } else if (evento.key === 'Escape' && this.abierto()) {
      evento.preventDefault();
      evento.stopPropagation();
      this.abierto.set(false);
    }
  }

  private mover(paso: 1 | -1): void {
    const total = this.lista().length;
    if (total === 0) {
      return;
    }
    const actual = this.activa();
    const siguiente = actual === -1 && paso === -1 ? total - 1 : (actual + paso + total) % total;
    this.activa.set(siguiente);
    document.getElementById(`${this.idCampo()}-opcion-${siguiente}`)?.scrollIntoView({ block: 'nearest' });
  }
}
