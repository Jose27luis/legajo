import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StackableTablesDirective } from '../../src/app/directives/stackable-tables.directive';

@Component({
  imports: [StackableTablesDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main appStackableTables>
      <table class="tabla lista">
        <thead>
          <tr>
            <th>Trabajador</th>
            <th>Estado</th>
            <th><span class="solo-lector">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          @for (nombre of nombres(); track nombre) {
            <tr>
              <td>{{ nombre }}</td>
              <td>Activo</td>
              <td>Abrir</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="3">Sin resultados</td>
            </tr>
          }
        </tbody>
      </table>
      @if (nombres().length > 0) {
        <table class="tabla matriz">
          <tbody>
            <tr>
              <td>Celda</td>
            </tr>
          </tbody>
        </table>
      }
    </main>
  `,
})
class PaginaComponent {
  readonly nombres = signal<string[]>([]);
}

describe('StackableTablesDirective', () => {
  async function mostrar(nombres: string[]): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(PaginaComponent);
    fixture.detectChanges();
    fixture.componentInstance.nombres.set(nombres);
    fixture.detectChanges();
    await new Promise((resolver) => setTimeout(resolver));
    return fixture.nativeElement as HTMLElement;
  }

  function etiquetas(elemento: HTMLElement): (string | null)[] {
    return Array.from(elemento.querySelectorAll('.lista td'), (celda) => celda.getAttribute('data-etiqueta'));
  }

  it('toma la etiqueta de cada celda del encabezado y deja sin ella las acciones', async () => {
    const elemento = await mostrar(['Ana']);
    expect(elemento.querySelector('.lista')?.classList.contains('apilable')).toBe(true);
    expect(etiquetas(elemento)).toEqual(['Trabajador', 'Estado', null]);
  });

  it('no etiqueta la fila sin resultados', async () => {
    expect(etiquetas(await mostrar([]))).toEqual([null]);
  });

  it('no cambia las matrices', async () => {
    const matriz = (await mostrar(['Ana'])).querySelector('.matriz');
    expect(matriz?.classList.contains('apilable')).toBe(false);
  });
});
