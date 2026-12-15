import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { InternalAreaWorkersComponent } from '../../components/internal-area-workers/internal-area-workers.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import { TEXTO_TIPO_AREA } from '../../core/labels';
import type { Area, TipoArea } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ArchiveService } from '../../services/archive.service';
import { CatalogsService } from '../../services/catalogs.service';

const TIPOS_OFICINA: readonly TipoArea[] = ['DIRECCION', 'OFICINA', 'DEPENDENCIA'];

const ORDEN_TIPO: Record<TipoArea, number> = { DIRECCION: 0, OFICINA: 1, DEPENDENCIA: 2, AREA: 3, MICRORED: 4, EESS: 5 };

interface Oficina {
  oficina: Area;
  areas: Area[];
}

@Component({
  selector: 'app-archive-areas',
  imports: [DialogComponent, SkeletonComponent, InternalAreaWorkersComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive-areas.component.html',
  styleUrl: './archive-areas.component.css',
})
export class ArchiveAreasComponent implements OnInit {
  private readonly servicio = inject(ArchiveService);
  private readonly catalogos = inject(CatalogsService);
  private readonly avisos = inject(ToastService);

  protected readonly areas = signal<Area[]>([]);
  protected readonly cargando = signal(true);
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly busqueda = signal('');
  protected readonly textoTipo = TEXTO_TIPO_AREA;
  protected readonly conTrabajadores = signal<Area | null>(null);

  protected readonly oficinas = computed<Oficina[]>(() => {
    const termino = normalizarTexto(this.busqueda());
    const activas = this.areas().filter((area) => area.activo);
    const hijas = new Map<number, Area[]>();
    for (const area of activas) {
      if (area.tipo === 'AREA' && area.padreId !== null) {
        hijas.set(area.padreId, [...(hijas.get(area.padreId) ?? []), area]);
      }
    }
    return activas
      .filter((area) => TIPOS_OFICINA.includes(area.tipo))
      .map((oficina) => ({ oficina, areas: [...(hijas.get(oficina.id) ?? [])].sort((a, b) => a.nombre.localeCompare(b.nombre)) }))
      .filter(
        ({ oficina, areas }) =>
          termino === '' ||
          normalizarTexto(`${oficina.nombre} ${oficina.padreNombre ?? ''}`).includes(termino) ||
          areas.some((area) => normalizarTexto(area.nombre).includes(termino)),
      )
      .sort((a, b) => ORDEN_TIPO[a.oficina.tipo] - ORDEN_TIPO[b.oficina.tipo] || a.oficina.nombre.localeCompare(b.oficina.nombre));
  });

  protected readonly padreNuevo = signal<Area | null>(null);
  protected readonly nombreNuevo = signal('');
  protected readonly creando = signal(false);
  protected readonly errorNuevo = signal<string | null>(null);

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      this.areas.set(await this.catalogos.areas());
    } catch (error: unknown) {
      this.errorCarga.set(mensajeDeError(error));
    } finally {
      this.cargando.set(false);
    }
  }

  protected buscar(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.busqueda.set(evento.target.value);
    }
  }

  protected agregarEn(oficina: Area): void {
    this.padreNuevo.set(oficina);
    this.nombreNuevo.set('');
    this.errorNuevo.set(null);
  }

  protected escribirNombre(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.nombreNuevo.set(evento.target.value);
    }
  }

  protected cerrarNuevo(): void {
    if (!this.creando()) {
      this.padreNuevo.set(null);
    }
  }

  protected async crear(): Promise<void> {
    const padre = this.padreNuevo();
    const nombre = this.nombreNuevo().trim().replace(/\s+/g, ' ');
    if (padre === null) {
      return;
    }
    if (nombre.length < 2 || nombre.length > 140) {
      this.errorNuevo.set('Escribe un nombre de 2 a 140 caracteres.');
      return;
    }
    this.creando.set(true);
    this.errorNuevo.set(null);
    try {
      const creada = await this.servicio.crearArea(nombre, padre.id);
      this.areas.update((lista) => [...lista, creada]);
      this.padreNuevo.set(null);
      this.avisos.exito(`${creada.nombre} creada en ${padre.nombre}`);
    } catch (error: unknown) {
      this.errorNuevo.set(mensajeDeError(error));
    } finally {
      this.creando.set(false);
    }
  }

  protected async trabajadoresGuardados(): Promise<void> {
    this.conTrabajadores.set(null);
    try {
      this.areas.set(await this.catalogos.areas());
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    }
  }
}
