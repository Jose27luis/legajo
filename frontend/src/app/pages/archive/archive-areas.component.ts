import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { IconComponent } from '../../components/icon/icon.component';
import { InternalAreaWorkersComponent } from '../../components/internal-area-workers/internal-area-workers.component';
import { MoreMenuComponent } from '../../components/more-menu/more-menu.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { WorkerPickerComponent } from '../../components/worker-picker/worker-picker.component';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import { TEXTO_TIPO_AREA } from '../../core/labels';
import type { Area, TipoArea, TrabajadorAreaInterna, TrabajadorLote } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ArchiveService } from '../../services/archive.service';
import { CatalogsService } from '../../services/catalogs.service';

const TIPOS_OFICINA: readonly TipoArea[] = ['DIRECCION', 'OFICINA'];

const ORDEN_TIPO: Record<TipoArea, number> = { OFICINA: 0, DIRECCION: 1, DEPENDENCIA: 2, AREA: 3, MICRORED: 4, EESS: 5 };

interface Oficina {
  oficina: Area;
  areas: Area[];
}

@Component({
  selector: 'app-archive-areas',
  imports: [DialogComponent, IconComponent, MoreMenuComponent, SkeletonComponent, SearchSelectComponent, WorkerPickerComponent, InternalAreaWorkersComponent],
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
  private readonly abiertas = signal<ReadonlySet<number>>(new Set());
  private readonly plegadasAlBuscar = signal<ReadonlySet<number>>(new Set());
  protected readonly textoTipo = TEXTO_TIPO_AREA;
  protected readonly conTrabajadores = signal<Area | null>(null);

  private readonly oficinasActivas = computed(() => this.areas().filter((area) => area.activo && TIPOS_OFICINA.includes(area.tipo)));

  protected readonly oficinas = computed<Oficina[]>(() => {
    const termino = normalizarTexto(this.busqueda());
    const hijas = new Map<number, Area[]>();
    for (const area of this.areas()) {
      if (area.activo && area.tipo === 'AREA' && area.padreId !== null) {
        hijas.set(area.padreId, [...(hijas.get(area.padreId) ?? []), area]);
      }
    }
    return this.oficinasActivas()
      .map((oficina) => ({ oficina, areas: [...(hijas.get(oficina.id) ?? [])].sort((a, b) => a.nombre.localeCompare(b.nombre)) }))
      .filter(
        ({ oficina, areas }) =>
          termino === '' ||
          normalizarTexto(`${oficina.nombre} ${oficina.padreNombre ?? ''}`).includes(termino) ||
          areas.some((area) => normalizarTexto(`${area.nombre} ${area.responsable?.nombre ?? ''}`).includes(termino)),
      )
      .sort((a, b) => ORDEN_TIPO[a.oficina.tipo] - ORDEN_TIPO[b.oficina.tipo] || a.oficina.nombre.localeCompare(b.oficina.nombre));
  });

  protected readonly opcionesOficina = computed<OpcionBuscable[]>(() =>
    [...this.oficinasActivas()]
      .sort((a, b) => ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] || a.nombre.localeCompare(b.nombre))
      .map((oficina) => ({ valor: oficina.id, etiqueta: oficina.nombre, detalle: TEXTO_TIPO_AREA[oficina.tipo] })),
  );

  protected readonly viendo = signal<Area | null>(null);
  protected readonly asignados = signal<TrabajadorAreaInterna[]>([]);
  protected readonly cargandoAsignados = signal(false);
  protected readonly errorAsignados = signal<string | null>(null);
  protected readonly quitandoId = signal<string | null>(null);

  protected readonly porEliminar = signal<Area | null>(null);
  protected readonly eliminando = signal(false);
  protected readonly errorEliminar = signal<string | null>(null);

  protected readonly dialogoAbierto = signal(false);
  protected readonly editando = signal<Area | null>(null);
  protected readonly oficinaId = signal<number | null>(null);
  protected readonly nombre = signal('');
  protected readonly responsable = signal<TrabajadorLote | null>(null);
  protected readonly guardando = signal(false);
  protected readonly errorFormulario = signal<string | null>(null);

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
      this.plegadasAlBuscar.set(new Set());
    }
  }

  protected estaAbierta(oficinaId: number): boolean {
    return this.busqueda().trim() === '' ? this.abiertas().has(oficinaId) : !this.plegadasAlBuscar().has(oficinaId);
  }

  protected alternar(oficinaId: number): void {
    const conjunto = this.busqueda().trim() === '' ? this.abiertas : this.plegadasAlBuscar;
    conjunto.update((actuales) => {
      const nuevas = new Set(actuales);
      if (!nuevas.delete(oficinaId)) {
        nuevas.add(oficinaId);
      }
      return nuevas;
    });
  }

  protected nueva(oficina: Area | null): void {
    this.editando.set(null);
    this.oficinaId.set(oficina?.id ?? null);
    this.nombre.set('');
    this.responsable.set(null);
    this.errorFormulario.set(null);
    this.dialogoAbierto.set(true);
  }

  protected editar(area: Area): void {
    this.editando.set(area);
    this.oficinaId.set(area.padreId);
    this.nombre.set(area.nombre);
    this.responsable.set(area.responsable);
    this.errorFormulario.set(null);
    this.dialogoAbierto.set(true);
  }

  protected elegirOficina(valor: ValorOpcion): void {
    this.oficinaId.set(typeof valor === 'number' ? valor : null);
  }

  protected escribirNombre(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.nombre.set(evento.target.value);
    }
  }

  protected cerrar(): void {
    if (!this.guardando()) {
      this.dialogoAbierto.set(false);
    }
  }

  protected async guardar(): Promise<void> {
    const oficinaId = this.oficinaId();
    const nombre = this.nombre().trim().replace(/\s+/g, ' ');
    if (oficinaId === null) {
      this.errorFormulario.set('Elige la oficina o dirección.');
      return;
    }
    if (nombre.length < 2 || nombre.length > 140) {
      this.errorFormulario.set('Escribe un nombre de 2 a 140 caracteres.');
      return;
    }
    const responsableId = this.responsable()?.id ?? null;
    const actual = this.editando();
    this.guardando.set(true);
    this.errorFormulario.set(null);
    try {
      if (actual === null) {
        const creada = await this.servicio.crearArea(nombre, oficinaId, responsableId);
        this.areas.update((lista) => [...lista, creada]);
        this.abiertas.update((actuales) => new Set(actuales).add(oficinaId));
        this.avisos.exito(`${creada.nombre} creada`);
      } else {
        const editada = await this.servicio.editarArea(actual.id, nombre, responsableId);
        this.areas.update((lista) => lista.map((area) => (area.id === editada.id ? editada : area)));
        this.avisos.exito('Cambios guardados');
      }
      this.dialogoAbierto.set(false);
    } catch (error: unknown) {
      this.errorFormulario.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  protected pedirEliminar(area: Area): void {
    this.errorEliminar.set(null);
    this.porEliminar.set(area);
  }

  protected cerrarEliminar(): void {
    if (!this.eliminando()) {
      this.porEliminar.set(null);
    }
  }

  protected async eliminar(): Promise<void> {
    const area = this.porEliminar();
    if (area === null || this.eliminando()) {
      return;
    }
    this.eliminando.set(true);
    this.errorEliminar.set(null);
    try {
      await this.servicio.eliminarArea(area.id);
      this.areas.update((lista) => lista.filter((item) => item.id !== area.id));
      this.porEliminar.set(null);
      this.avisos.exito(`${area.nombre} eliminada`);
    } catch (error: unknown) {
      this.errorEliminar.set(mensajeDeError(error));
    } finally {
      this.eliminando.set(false);
    }
  }

  protected async ver(area: Area): Promise<void> {
    this.viendo.set(area);
    this.asignados.set([]);
    this.errorAsignados.set(null);
    this.cargandoAsignados.set(true);
    try {
      await this.cargarAsignados(area);
    } catch (error: unknown) {
      this.errorAsignados.set(mensajeDeError(error));
    } finally {
      this.cargandoAsignados.set(false);
    }
  }

  protected cerrarVer(): void {
    if (this.quitandoId() === null) {
      this.viendo.set(null);
    }
  }

  protected editarTrabajadores(area: Area): void {
    this.viendo.set(null);
    this.conTrabajadores.set(area);
  }

  protected async quitarTrabajador(trabajador: TrabajadorAreaInterna): Promise<void> {
    const area = this.viendo();
    if (area === null || this.quitandoId() !== null) {
      return;
    }
    this.quitandoId.set(trabajador.id);
    this.errorAsignados.set(null);
    try {
      const restantes = this.asignados()
        .filter((item) => item.id !== trabajador.id)
        .map((item) => item.id);
      const lista = await this.servicio.asignarTrabajadoresArea(area.id, restantes);
      this.asignados.set(lista.filter((item) => item.areaInternaId === area.id));
      this.actualizarCantidad(area.id, this.asignados().length);
      this.avisos.exito(`${trabajador.nombre} salió de ${area.nombre}`);
    } catch (error: unknown) {
      this.errorAsignados.set(mensajeDeError(error));
    } finally {
      this.quitandoId.set(null);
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

  private async cargarAsignados(area: Area): Promise<void> {
    const lista = await this.servicio.trabajadoresArea(area.id);
    if (this.viendo()?.id === area.id) {
      this.asignados.set(lista.filter((item) => item.areaInternaId === area.id));
    }
  }

  private actualizarCantidad(areaId: number, cantidad: number): void {
    this.areas.update((lista) => lista.map((area) => (area.id === areaId ? { ...area, trabajadoresInternos: cantidad } : area)));
  }
}
