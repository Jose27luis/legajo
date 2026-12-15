import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import { TEXTO_TIPO_AREA, TIPOS_AREA } from '../../core/labels';
import type { Area, TipoArea, TrabajadorAreaInterna } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { CatalogsService } from '../../services/catalogs.service';

type FiltroEstado = 'activas' | 'inactivas' | 'todas';

const OPCIONES_ESTADO: readonly OpcionBuscable[] = [
  { valor: 'activas', etiqueta: 'Activas' },
  { valor: 'inactivas', etiqueta: 'Inactivas' },
  { valor: 'todas', etiqueta: 'Todas' },
];

const FILTROS: readonly FiltroEstado[] = ['activas', 'inactivas', 'todas'];

const OPCIONES_TIPO: readonly OpcionBuscable[] = TIPOS_AREA.map((tipo) => ({ valor: tipo, etiqueta: TEXTO_TIPO_AREA[tipo] }));

const OPCIONES_FILTRO_TIPO: readonly OpcionBuscable[] = [{ valor: null, etiqueta: 'Todos' }, ...OPCIONES_TIPO];

const ORDEN_TIPO: Record<TipoArea, number> = { DIRECCION: 0, OFICINA: 1, AREA: 2, DEPENDENCIA: 3, MICRORED: 4, EESS: 5 };

const TIPOS_CON_AREAS: readonly TipoArea[] = ['DIRECCION', 'OFICINA', 'DEPENDENCIA'];

interface FilaArea {
  area: Area;
  nivel: number;
  hijas: number;
  abierta: boolean;
}

@Component({
  selector: 'app-areas',
  imports: [ReactiveFormsModule, DialogComponent, SkeletonComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './areas.component.html',
  styleUrl: './areas.component.css',
})
export class AreasComponent implements OnInit {
  private readonly servicio = inject(CatalogsService);
  private readonly avisos = inject(ToastService);

  protected readonly areas = signal<Area[]>([]);
  protected readonly cargando = signal(true);
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly dialogoAbierto = signal(false);
  protected readonly editando = signal<Area | null>(null);
  protected readonly guardando = signal(false);
  protected readonly errorFormulario = signal<string | null>(null);
  protected readonly conTrabajadores = signal<Area | null>(null);
  protected readonly personal = signal<TrabajadorAreaInterna[]>([]);
  protected readonly marcados = signal<ReadonlySet<string>>(new Set());
  protected readonly filtroTrabajador = signal('');
  protected readonly cargandoTrabajadores = signal(false);
  protected readonly guardandoTrabajadores = signal(false);
  protected readonly errorTrabajadores = signal<string | null>(null);
  protected readonly trabajadoresVisibles = computed(() => {
    const termino = normalizarTexto(this.filtroTrabajador());
    return this.personal().filter((trabajador) => termino === '' || normalizarTexto(`${trabajador.nombre} ${trabajador.numeroDoc}`).includes(termino));
  });
  protected readonly porEliminar = signal<Area | null>(null);
  protected readonly eliminando = signal(false);
  protected readonly errorEliminar = signal<string | null>(null);
  protected readonly busqueda = signal('');
  protected readonly estado = signal<FiltroEstado>('activas');
  protected readonly opcionesEstado = OPCIONES_ESTADO;
  protected readonly opcionesTipo = OPCIONES_TIPO;
  protected readonly opcionesFiltroTipo = OPCIONES_FILTRO_TIPO;
  protected readonly tipo = signal<TipoArea | null>(null);
  protected readonly abiertas = signal<ReadonlySet<number>>(new Set());
  protected readonly textoTipo = TEXTO_TIPO_AREA;

  protected readonly resumen = computed(() => {
    const areas = this.areas();
    return {
      activas: areas.filter((area) => area.activo).length,
      inactivas: areas.filter((area) => !area.activo).length,
      dependencias: new Set(areas.filter((area) => area.activo && area.padreId !== null).map((area) => area.padreId)).size,
    };
  });

  protected readonly visibles = computed(() => {
    const termino = normalizarTexto(this.busqueda());
    const estado = this.estado();
    const tipo = this.tipo();
    return this.areas()
      .filter((area) => estado === 'todas' || area.activo === (estado === 'activas'))
      .filter((area) => tipo === null || area.tipo === tipo)
      .filter(
        (area) =>
          termino === '' || normalizarTexto(`${area.nombre} ${area.padreNombre ?? ''} ${TEXTO_TIPO_AREA[area.tipo]}`).includes(termino),
      )
      .sort((a, b) => (a.padreNombre ?? '').localeCompare(b.padreNombre ?? '') || a.nombre.localeCompare(b.nombre));
  });

  protected readonly enArbol = computed(() => this.busqueda().trim() === '' && this.tipo() === null);

  protected readonly filas = computed<FilaArea[]>(() => {
    const visibles = this.visibles();
    if (!this.enArbol()) {
      return visibles.map((area) => ({ area, nivel: 0, hijas: 0, abierta: false }));
    }
    const ids = new Set(visibles.map((area) => area.id));
    const hijas = new Map<number, Area[]>();
    const raices: Area[] = [];
    for (const area of visibles) {
      if (area.padreId === null || !ids.has(area.padreId)) {
        raices.push(area);
      } else {
        hijas.set(area.padreId, [...(hijas.get(area.padreId) ?? []), area]);
      }
    }
    const abiertas = this.abiertas();
    const filas: FilaArea[] = [];
    const ordenar = (lista: Area[]): Area[] => [...lista].sort((a, b) => ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] || a.nombre.localeCompare(b.nombre));
    const recorrer = (area: Area, nivel: number): void => {
      const propias = hijas.get(area.id) ?? [];
      const abierta = abiertas.has(area.id);
      filas.push({ area, nivel, hijas: propias.length, abierta });
      if (abierta) {
        ordenar(propias).forEach((hija) => recorrer(hija, nivel + 1));
      }
    };
    ordenar(raices).forEach((raiz) => recorrer(raiz, 0));
    return filas;
  });

  protected readonly opcionesPadre = computed<OpcionBuscable[]>(() => {
    const actual = this.editando();
    return [
      { valor: null, etiqueta: 'Ninguna' },
      ...this.areas()
        .filter((area) => area.activo && area.id !== actual?.id)
        .map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre })),
    ];
  });
  protected readonly formulario = new FormGroup({
    nombre: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(140)],
    }),
    padreId: new FormControl<number | null>(null),
    tipo: new FormControl<TipoArea>('DEPENDENCIA', { nonNullable: true, validators: [Validators.required] }),
  });

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const areas = await this.servicio.areas();
      this.areas.set(areas);
      this.abiertas.set(new Set(areas.filter((area) => area.padreId === null).map((area) => area.id)));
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

  protected filtrar(valor: ValorOpcion): void {
    this.estado.set(FILTROS.find((filtro) => filtro === valor) ?? 'activas');
  }

  protected filtrarTipo(valor: ValorOpcion): void {
    this.tipo.set(TIPOS_AREA.find((tipo) => tipo === valor) ?? null);
  }

  protected alternarRama(id: number): void {
    this.abiertas.update((actuales) => {
      const nuevas = new Set(actuales);
      if (!nuevas.delete(id)) {
        nuevas.add(id);
      }
      return nuevas;
    });
  }

  protected admiteAreas(area: Area): boolean {
    return area.activo && TIPOS_CON_AREAS.includes(area.tipo);
  }

  protected agrupaTrabajadores(area: Area): boolean {
    return area.activo && area.padreId !== null && area.tipo !== 'EESS' && area.tipo !== 'MICRORED';
  }

  protected async abrirTrabajadores(area: Area): Promise<void> {
    this.conTrabajadores.set(area);
    this.personal.set([]);
    this.marcados.set(new Set());
    this.filtroTrabajador.set('');
    this.errorTrabajadores.set(null);
    this.cargandoTrabajadores.set(true);
    try {
      const lista = await this.servicio.trabajadoresDeArea(area.id);
      this.personal.set(lista);
      this.marcados.set(new Set(lista.filter((trabajador) => trabajador.areaInternaId === area.id).map((trabajador) => trabajador.id)));
    } catch (error: unknown) {
      this.errorTrabajadores.set(mensajeDeError(error));
    } finally {
      this.cargandoTrabajadores.set(false);
    }
  }

  protected buscarTrabajador(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.filtroTrabajador.set(evento.target.value);
    }
  }

  protected alternarTrabajador(id: string): void {
    this.marcados.update((actuales) => {
      const nuevos = new Set(actuales);
      if (!nuevos.delete(id)) {
        nuevos.add(id);
      }
      return nuevos;
    });
  }

  protected cerrarTrabajadores(): void {
    if (!this.guardandoTrabajadores()) {
      this.conTrabajadores.set(null);
    }
  }

  protected async guardarTrabajadores(): Promise<void> {
    const area = this.conTrabajadores();
    if (area === null) {
      return;
    }
    this.guardandoTrabajadores.set(true);
    this.errorTrabajadores.set(null);
    try {
      await this.servicio.asignarTrabajadores(area.id, [...this.marcados()]);
      this.areas.set(await this.servicio.areas());
      this.conTrabajadores.set(null);
      this.avisos.exito(`Trabajadores de ${area.nombre} guardados`);
    } catch (error: unknown) {
      this.errorTrabajadores.set(mensajeDeError(error));
    } finally {
      this.guardandoTrabajadores.set(false);
    }
  }

  protected nuevo(): void {
    this.editando.set(null);
    this.errorFormulario.set(null);
    this.formulario.reset({ nombre: '', padreId: null, tipo: 'OFICINA' });
    this.dialogoAbierto.set(true);
  }

  protected nuevaAreaEn(padre: Area): void {
    this.editando.set(null);
    this.errorFormulario.set(null);
    this.formulario.reset({ nombre: '', padreId: padre.id, tipo: 'AREA' });
    this.abiertas.update((actuales) => new Set(actuales).add(padre.id));
    this.dialogoAbierto.set(true);
  }

  protected editar(area: Area): void {
    this.editando.set(area);
    this.errorFormulario.set(null);
    this.formulario.reset({ nombre: area.nombre, padreId: area.padreId, tipo: area.tipo });
    this.dialogoAbierto.set(true);
  }

  protected cerrar(): void {
    if (!this.guardando()) {
      this.dialogoAbierto.set(false);
    }
  }

  protected nombreInvalido(): boolean {
    const control = this.formulario.controls.nombre;
    return control.touched && control.invalid;
  }

  protected async guardar(): Promise<void> {
    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      this.errorFormulario.set('Escribe un nombre de 2 a 140 caracteres.');
      return;
    }
    this.guardando.set(true);
    this.errorFormulario.set(null);
    const { nombre, padreId, tipo } = this.formulario.getRawValue();
    try {
      const actual = this.editando();
      const datos = { nombre: nombre.trim(), padreId, tipo, activo: actual?.activo ?? true };
      if (actual === null) {
        const creada = await this.servicio.crearArea(datos);
        this.areas.update((lista) => [...lista, creada].sort((a, b) => a.nombre.localeCompare(b.nombre)));
        this.avisos.exito(`Área ${creada.nombre} creada`);
      } else {
        await this.recargarTras(this.servicio.editarArea(actual.id, datos));
        this.avisos.exito('Cambios guardados');
      }
      this.dialogoAbierto.set(false);
    } catch (error: unknown) {
      this.errorFormulario.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActivo(area: Area): Promise<void> {
    try {
      await this.recargarTras(this.servicio.editarArea(area.id, { nombre: area.nombre, padreId: area.padreId, tipo: area.tipo, activo: !area.activo }));
      this.avisos.exito(`Área ${area.activo ? 'desactivada' : 'activada'}`);
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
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
      this.avisos.exito(`Área ${area.nombre} eliminada`);
    } catch (error: unknown) {
      this.errorEliminar.set(mensajeDeError(error));
    } finally {
      this.eliminando.set(false);
    }
  }

  protected async desactivarEnLugar(): Promise<void> {
    const area = this.porEliminar();
    if (area === null || !area.activo) {
      return;
    }
    await this.alternarActivo(area);
    this.porEliminar.set(null);
  }

  private async recargarTras(operacion: Promise<Area>): Promise<void> {
    await operacion;
    this.areas.set(await this.servicio.areas());
  }
}
