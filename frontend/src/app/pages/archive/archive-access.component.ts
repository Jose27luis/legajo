import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { WorkerPickerComponent } from '../../components/worker-picker/worker-picker.component';
import { mensajeDeError } from '../../core/errors';
import { normalizarTexto } from '../../core/format';
import { AYUDA_ROL_ARCHIVO, CLASE_ROL_ARCHIVO, ETIQUETA_AREAS_ROL, ROLES_ARCHIVO, ROLES_ARCHIVO_CON_AREAS, TEXTO_ROL_ARCHIVO, areaAdmitidaPorRol } from '../../core/labels';
import type { AccesoArchivo, Area, ClaveTemporal, RolArchivo, TrabajadorLote, Usuario } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ToastService } from '../../core/toast.service';
import { ArchiveService } from '../../services/archive.service';
import { CatalogsService } from '../../services/catalogs.service';
import { WorkersService } from '../../services/workers.service';

const CUENTA_NUEVA = 'nueva';

const OPCIONES_ROL: readonly OpcionBuscable[] = ROLES_ARCHIVO.map((rol) => ({ valor: rol, etiqueta: TEXTO_ROL_ARCHIVO[rol] }));

@Component({
  selector: 'app-archive-access',
  imports: [ReactiveFormsModule, DialogComponent, SearchSelectComponent, SkeletonComponent, WorkerPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './archive-access.component.html',
  styleUrl: './archive-access.component.css',
})
export class ArchiveAccessComponent implements OnInit {
  private readonly servicio = inject(ArchiveService);
  private readonly catalogos = inject(CatalogsService);
  private readonly trabajadores = inject(WorkersService);
  private readonly sesion = inject(SessionService);
  private readonly avisos = inject(ToastService);

  protected readonly cuentas = signal<Usuario[]>([]);
  protected readonly areas = signal<Area[]>([]);
  protected readonly cargando = signal(true);
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly busqueda = signal('');
  protected readonly textoRol = TEXTO_ROL_ARCHIVO;
  protected readonly opcionesRol = OPCIONES_ROL;
  protected readonly ayudaRol = AYUDA_ROL_ARCHIVO;
  protected readonly claseRol = CLASE_ROL_ARCHIVO;
  protected readonly etiquetaAreas = ETIQUETA_AREAS_ROL;
  protected readonly cuentaNueva = CUENTA_NUEVA;

  protected readonly conAcceso = computed(() => {
    const termino = normalizarTexto(this.busqueda());
    return this.cuentas()
      .filter((cuenta) => cuenta.moduloArchivo)
      .filter(
        (cuenta) =>
          termino === '' || normalizarTexto(`${cuenta.nombreCompleto} ${cuenta.usuario} ${cuenta.trabajador?.numeroDoc ?? ''}`).includes(termino),
      );
  });

  protected readonly dialogoAbierto = signal(false);
  protected readonly editando = signal<Usuario | null>(null);
  protected readonly cuentaElegida = signal<string | null>(null);
  protected readonly rol = signal<RolArchivo>('TRABAJADOR');
  protected readonly trabajador = signal<TrabajadorLote | null>(null);
  protected readonly areasElegidas = signal<number[]>([]);
  protected readonly puedeSubir = signal(false);
  protected readonly conAreas = computed(() => ROLES_ARCHIVO_CON_AREAS.includes(this.rol()));
  protected readonly guardando = signal(false);
  protected readonly errorFormulario = signal<string | null>(null);
  protected readonly nueva = new FormGroup({
    usuario: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^[a-z0-9._-]{4,30}$/)] }),
    nombreCompleto: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(3), Validators.maxLength(120)] }),
    correo: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email, Validators.maxLength(120)] }),
  });

  protected readonly opcionesCuenta = computed<OpcionBuscable[]>(() => [
    { valor: CUENTA_NUEVA, etiqueta: 'Crear cuenta nueva' },
    ...this.cuentas()
      .filter((cuenta) => cuenta.id !== this.sesion.usuario()?.id)
      .map((cuenta) => ({
        valor: cuenta.id,
        etiqueta: cuenta.nombreCompleto,
        detalle: cuenta.moduloArchivo && cuenta.rolArchivo !== null ? `${cuenta.usuario} · ${TEXTO_ROL_ARCHIVO[cuenta.rolArchivo]}` : cuenta.usuario,
      })),
  ]);

  protected readonly opcionesArea = computed<OpcionBuscable[]>(() => {
    const elegidas = new Set(this.areasElegidas());
    const rol = this.rol();
    return this.areas()
      .filter((area) => area.activo && !elegidas.has(area.id) && areaAdmitidaPorRol(rol, area.tipo))
      .map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre }));
  });

  protected readonly listaAreas = computed(() => {
    const porId = new Map(this.areas().map((area) => [area.id, area]));
    return this.areasElegidas().map((id) => ({ id, nombre: porId.get(id)?.nombre ?? `Área ${id}`, padre: porId.get(id)?.padreNombre ?? null }));
  });

  protected readonly porQuitar = signal<Usuario | null>(null);
  protected readonly quitando = signal(false);
  protected readonly claveGenerada = signal<ClaveTemporal | null>(null);
  protected readonly copiada = signal(false);

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const [cuentas, areas] = await Promise.all([this.servicio.accesos(), this.catalogos.areas()]);
      this.cuentas.set(cuentas);
      this.areas.set(areas);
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

  protected esPropia(cuenta: Usuario): boolean {
    return cuenta.id === this.sesion.usuario()?.id;
  }

  protected darAcceso(): void {
    this.editando.set(null);
    this.cuentaElegida.set(null);
    this.ponerAcceso('TRABAJADOR', null, []);
    this.nueva.reset();
    this.errorFormulario.set(null);
    this.dialogoAbierto.set(true);
  }

  protected editar(cuenta: Usuario): void {
    this.editando.set(cuenta);
    this.cuentaElegida.set(cuenta.id);
    this.cargarCuenta(cuenta);
    this.errorFormulario.set(null);
    this.dialogoAbierto.set(true);
  }

  protected elegirCuenta(valor: ValorOpcion): void {
    const id = typeof valor === 'string' ? valor : null;
    this.cuentaElegida.set(id);
    const cuenta = this.cuentas().find((item) => item.id === id);
    if (cuenta === undefined) {
      this.ponerAcceso('TRABAJADOR', null, []);
      return;
    }
    this.cargarCuenta(cuenta);
  }

  protected elegirRol(valor: ValorOpcion): void {
    const rol = ROLES_ARCHIVO.find((opcion) => opcion === valor) ?? 'TRABAJADOR';
    this.rol.set(rol);
    if (rol !== 'OPERADOR') {
      this.puedeSubir.set(false);
    }
    const tipos = new Map(this.areas().map((area) => [area.id, area.tipo]));
    this.areasElegidas.update((lista) => lista.filter((id) => {
      const tipo = tipos.get(id);
      return tipo !== undefined && areaAdmitidaPorRol(rol, tipo);
    }));
    const trabajador = this.trabajador();
    if (trabajador !== null && this.areasElegidas().length === 0) {
      void this.proponerAreas(trabajador);
    }
  }

  protected async elegirTrabajador(trabajador: TrabajadorLote | null): Promise<void> {
    this.trabajador.set(trabajador);
    if (trabajador === null) {
      return;
    }
    if (this.cuentaElegida() === CUENTA_NUEVA && this.nueva.controls.nombreCompleto.value.trim() === '') {
      this.nueva.controls.nombreCompleto.setValue(trabajador.nombre);
    }
    if (this.areasElegidas().length === 0) {
      await this.proponerAreas(trabajador);
    }
  }

  private async proponerAreas(trabajador: TrabajadorLote): Promise<void> {
    const rol = this.rol();
    if (!ROLES_ARCHIVO_CON_AREAS.includes(rol)) {
      return;
    }
    const aCargo = this.areas()
      .filter((area) => area.activo && area.responsable?.id === trabajador.id && areaAdmitidaPorRol(rol, area.tipo))
      .map((area) => area.id);
    if (aCargo.length > 0) {
      this.areasElegidas.set(aCargo);
      return;
    }
    try {
      const detalle = await this.trabajadores.obtener(trabajador.id);
      const vigente = detalle.vinculos.find((vinculo) => vinculo.actual);
      const tipos = new Map(this.areas().map((area) => [area.id, area.tipo]));
      const propuesta = [detalle.areaInterna?.id, vigente?.area.id].find((id) => {
        const tipo = id === undefined ? undefined : tipos.get(id);
        return tipo !== undefined && areaAdmitidaPorRol(rol, tipo);
      });
      if (propuesta !== undefined && this.trabajador()?.id === trabajador.id && this.rol() === rol && this.areasElegidas().length === 0) {
        this.areasElegidas.set([propuesta]);
      }
    } catch {
      return;
    }
  }

  protected agregarArea(valor: ValorOpcion): void {
    if (typeof valor === 'number' && !this.areasElegidas().includes(valor)) {
      this.areasElegidas.update((lista) => [...lista, valor]);
    }
  }

  protected quitarArea(id: number): void {
    this.areasElegidas.update((lista) => lista.filter((area) => area !== id));
  }

  protected cerrar(): void {
    if (!this.guardando()) {
      this.dialogoAbierto.set(false);
    }
  }

  protected async guardar(): Promise<void> {
    const cuenta = this.cuentaElegida();
    const trabajador = this.trabajador();
    if (cuenta === null) {
      this.errorFormulario.set('Elige la cuenta o crea una nueva.');
      return;
    }
    if (cuenta === CUENTA_NUEVA && this.nueva.invalid) {
      this.nueva.markAllAsTouched();
      this.errorFormulario.set('Completa usuario (4 a 30 caracteres: minúsculas, números, punto o guion), nombre y correo.');
      return;
    }
    if (trabajador === null) {
      this.errorFormulario.set('Elige el trabajador del padrón dueño del archivo.');
      return;
    }
    const conAreas = this.conAreas();
    if (conAreas && this.areasElegidas().length === 0) {
      this.errorFormulario.set(`Elige al menos una opción en «${ETIQUETA_AREAS_ROL[this.rol()]}».`);
      return;
    }
    const acceso: AccesoArchivo = {
      rolArchivo: this.rol(),
      trabajadorId: trabajador.id,
      areasArchivo: conAreas ? this.areasElegidas() : [],
      archivoPuedeSubir: this.rol() === 'OPERADOR' && this.puedeSubir(),
    };
    this.guardando.set(true);
    this.errorFormulario.set(null);
    try {
      if (cuenta === CUENTA_NUEVA) {
        const { usuario, nombreCompleto, correo } = this.nueva.getRawValue();
        const resultado = await this.servicio.crearCuenta({ ...acceso, usuario: usuario.trim(), nombreCompleto: nombreCompleto.trim(), correo: correo.trim() });
        this.cuentas.update((lista) => [...lista, resultado.usuario].sort((a, b) => a.nombreCompleto.localeCompare(b.nombreCompleto)));
        this.copiada.set(false);
        this.claveGenerada.set(resultado);
      } else {
        this.reemplazar(await this.servicio.asignarAcceso(cuenta, acceso));
        this.avisos.exito('Acceso guardado');
      }
      this.dialogoAbierto.set(false);
    } catch (error: unknown) {
      this.errorFormulario.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  protected pedirQuitar(cuenta: Usuario): void {
    this.porQuitar.set(cuenta);
  }

  protected cerrarQuitar(): void {
    if (!this.quitando()) {
      this.porQuitar.set(null);
    }
  }

  protected async quitar(): Promise<void> {
    const cuenta = this.porQuitar();
    if (cuenta === null) {
      return;
    }
    this.quitando.set(true);
    try {
      this.reemplazar(await this.servicio.quitarAcceso(cuenta.id));
      this.porQuitar.set(null);
      this.avisos.exito(`Acceso de ${cuenta.nombreCompleto} quitado`);
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    } finally {
      this.quitando.set(false);
    }
  }

  protected async copiarClave(): Promise<void> {
    const generada = this.claveGenerada();
    if (generada === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(generada.claveTemporal);
      this.copiada.set(true);
    } catch {
      this.avisos.error('No se pudo copiar. Selecciona la contraseña y cópiala manualmente.');
    }
  }

  private cargarCuenta(cuenta: Usuario): void {
    this.ponerAcceso(
      cuenta.rolArchivo ?? 'TRABAJADOR',
      cuenta.trabajador === null ? null : { id: cuenta.trabajador.id, nombre: cuenta.trabajador.nombre, numeroDoc: cuenta.trabajador.numeroDoc },
      cuenta.areasArchivo.map((area) => area.id),
      cuenta.archivoPuedeSubir,
    );
  }

  private ponerAcceso(rol: RolArchivo, trabajador: TrabajadorLote | null, areas: number[], puedeSubir = false): void {
    this.rol.set(rol);
    this.trabajador.set(trabajador);
    this.areasElegidas.set(areas);
    this.puedeSubir.set(puedeSubir);
  }

  protected alternarPuedeSubir(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.puedeSubir.set(evento.target.checked);
    }
  }

  private reemplazar(actualizado: Usuario): void {
    this.cuentas.update((lista) => lista.map((cuenta) => (cuenta.id === actualizado.id ? actualizado : cuenta)));
  }
}
