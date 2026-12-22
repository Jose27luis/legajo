import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

const SEPARACION = 4;
const ALTO_ESTIMADO = 240;

let siguienteId = 0;

interface Posicion {
  izquierda: number | null;
  derecha: number | null;
  arriba: number | null;
  abajo: number | null;
}

@Component({
  selector: 'app-more-menu',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './more-menu.component.html',
  styleUrl: './more-menu.component.css',
})
export class MoreMenuComponent {
  readonly contexto = input.required<string>();
  readonly texto = input('Más');
  readonly ocupado = input(false);
  readonly puntos = input(false);

  private readonly boton = viewChild.required<ElementRef<HTMLButtonElement>>('boton');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  protected readonly idPanel = `mas-opciones-${siguienteId++}`;
  protected readonly posicion = signal<Posicion>({ izquierda: null, derecha: null, arriba: null, abajo: null });

  private readonly cerrar = (): void => {
    this.panel().nativeElement.hidePopover();
  };

  private readonly cerrarAlElegir = (evento: Event): void => {
    if (evento.target instanceof Node && this.panel().nativeElement.contains(evento.target)) {
      this.cerrar();
    }
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.dejarDeEscuchar());
  }

  protected alAlternar(evento: ToggleEvent): void {
    if (evento.newState !== 'open') {
      this.dejarDeEscuchar();
      return;
    }
    const caja = this.boton().nativeElement.getBoundingClientRect();
    const ancho = document.documentElement.clientWidth;
    const alto = window.innerHeight;
    const aLaIzquierda = caja.left + caja.width / 2 < ancho / 2;
    const haciaArriba = alto - caja.bottom < ALTO_ESTIMADO && caja.top > alto - caja.bottom;
    this.posicion.set({
      izquierda: aLaIzquierda ? caja.left : null,
      derecha: aLaIzquierda ? null : ancho - caja.right,
      arriba: haciaArriba ? null : caja.bottom + SEPARACION,
      abajo: haciaArriba ? alto - caja.top + SEPARACION : null,
    });
    document.addEventListener('scroll', this.cerrar, { capture: true, passive: true });
    document.addEventListener('click', this.cerrarAlElegir);
    window.addEventListener('resize', this.cerrar, { passive: true });
  }

  private dejarDeEscuchar(): void {
    document.removeEventListener('scroll', this.cerrar, { capture: true });
    document.removeEventListener('click', this.cerrarAlElegir);
    window.removeEventListener('resize', this.cerrar);
  }
}
