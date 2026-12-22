import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';

const TABLA = 'table.tabla';
const MATRIZ = '.matriz';

@Directive({ selector: '[appStackableTables]' })
export class StackableTablesDirective {
  private readonly contenedor = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const observador = new MutationObserver((cambios) => this.revisar(cambios));
    observador.observe(this.contenedor, { childList: true, subtree: true });
    inject(DestroyRef).onDestroy(() => observador.disconnect());
  }

  private revisar(cambios: MutationRecord[]): void {
    const tablas = new Set<HTMLTableElement>();
    for (const { target, addedNodes } of cambios) {
      if (!(target instanceof Element) || addedNodes.length === 0) {
        continue;
      }
      const propia = target.closest<HTMLTableElement>(TABLA);
      if (propia !== null) {
        tablas.add(propia);
      } else {
        target.querySelectorAll<HTMLTableElement>(TABLA).forEach((tabla) => tablas.add(tabla));
      }
    }
    for (const tabla of tablas) {
      if (tabla.closest(MATRIZ) === null) {
        this.etiquetar(tabla);
      }
    }
  }

  private etiquetar(tabla: HTMLTableElement): void {
    const encabezados = Array.from(tabla.tHead?.rows[0]?.cells ?? [], (celda) =>
      celda.querySelector('.solo-lector') === null ? (celda.textContent ?? '').trim() : '',
    );
    tabla.classList.add('apilable');
    for (const cuerpo of Array.from(tabla.tBodies)) {
      for (const fila of Array.from(cuerpo.rows)) {
        for (const celda of Array.from(fila.cells)) {
          const etiqueta = celda.colSpan > 1 ? '' : (encabezados[celda.cellIndex] ?? '');
          if (etiqueta === '') {
            celda.removeAttribute('data-etiqueta');
          } else if (celda.dataset['etiqueta'] !== etiqueta) {
            celda.dataset['etiqueta'] = etiqueta;
          }
        }
      }
    }
  }
}
