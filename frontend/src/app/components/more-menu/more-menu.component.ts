import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

let siguienteId = 0;

@Component({
  selector: 'app-more-menu',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './more-menu.component.html',
  styleUrl: './more-menu.component.css',
  host: {
    '(document:click)': 'cerrarAlElegir($event)',
    '(focusout)': 'cerrarAlSalir($event)',
    '(keydown.escape)': 'cerrarConTeclado($event)',
  },
})
export class MoreMenuComponent {
  readonly contexto = input.required<string>();
  readonly texto = input('Más');
  readonly ocupado = input(false);

  private readonly anfitrion = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly boton = viewChild.required<ElementRef<HTMLButtonElement>>('boton');

  protected readonly idPanel = `mas-opciones-${siguienteId++}`;
  protected readonly abierto = signal(false);
  protected readonly alInicio = signal(false);

  protected alternar(): void {
    const { left, width } = this.boton().nativeElement.getBoundingClientRect();
    this.alInicio.set(left + width / 2 < window.innerWidth / 2);
    this.abierto.update((abierto) => !abierto);
  }

  protected cerrarAlElegir(evento: Event): void {
    if (evento.target instanceof Node && !this.boton().nativeElement.contains(evento.target)) {
      this.abierto.set(false);
    }
  }

  protected cerrarAlSalir(evento: FocusEvent): void {
    if (evento.relatedTarget instanceof Node && !this.anfitrion.nativeElement.contains(evento.relatedTarget)) {
      this.abierto.set(false);
    }
  }

  protected cerrarConTeclado(evento: Event): void {
    if (this.abierto()) {
      evento.stopPropagation();
      this.abierto.set(false);
      this.boton().nativeElement.focus();
    }
  }
}
