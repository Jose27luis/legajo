import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { MoreMenuComponent } from '../../components/more-menu/more-menu.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { WorkerPickerComponent } from '../../components/worker-picker/worker-picker.component';
import { mensajeDeError } from '../../core/errors';
import { fechaHora, normalizarTexto } from '../../core/format';
import { AYUDA_ROL_ARCHIVO, ETIQUETA_AREAS_ROL, ROLES_ARCHIVO, ROLES_ARCHIVO_CON_AREAS, TEXTO_ROL_ARCHIVO, areaAdmitidaPorRol } from '../../core/labels';
import type { Area, ClaveTemporal, DatosUsuario, Rol, RolArchivo, TrabajadorLote, Usuario } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ToastService } from '../../core/toast.service';
import { CatalogsService } from '../../services/catalogs.service';
import { SelectedWorkerService } from '../../services/selected-worker.service';
import { UsersService } from '../../services/users.service';
import { WorkersService } from '../../services/workers.service';

type CampoUsuario = 'usuario' | 'nombreCompleto' | 'correo' | 'rolId';

interface Confirmacion {
  tipo: 'desactivar' | 'restablecer' | 'ingresar';
  usuario: Usuario;
}

const TEXTO_CONFIRMACION: Record<Confirmacion['tipo'], { titulo: string; boton: string }> = {
  desactivar: { titulo: 'Desactivar cuenta', boton: 'Desactivar' },
  restablecer: { titulo: 'Restablecer contraseña', boton: 'Restablecer contraseña' },
  ingresar: { titulo: 'Ingresar a su cuenta', boton: 'Ingresar' },
};

const OPCIONES_ROL_ARCHIVO: readonly OpcionBuscable[] = ROLES_ARCHIVO.map((rol) => ({ valor: rol, etiqueta: TEXTO_ROL_ARCHIVO[rol] }));

@Component({
  selector: 'app-users',
  imports: [ReactiveFormsModule, DialogComponent, MoreMenuComponent, SkeletonComponent, SearchSelectComponent, WorkerPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './users.component.html',
  styleUrl: './users.component.css',
})
export class UsersComponent implements OnInit {
  private readonly servicio = inject(UsersService);
  private readonly avisos = inject(ToastService);
  private readonly sesion = inject(SessionService);
  private readonly catalogos = inject(CatalogsService);
  private readonly trabajadores = inject(WorkersService);
  private readonly trabajadorElegido = inject(SelectedWorkerService);

  protected readonly fechaHora = fechaHora;
  protected readonly usuarios = signal<Usuario[]>([]);
  protected readonly roles = signal<Rol[]>([]);
  protected readonly opcionesRol = computed<OpcionBuscable[]>(() => this.roles().map((rol) => ({ valor: rol.id, etiqueta: rol.nombre })));
  protected readonly cargando = signal(true);
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly busqueda = signal('');

  protected readonly filtrados = computed(() => {
    const termino = normalizarTexto(this.busqueda());
    if (termino === '') {
      return this.usuarios();
    }
    return this.usuarios().filter((usuario) =>
      normalizarTexto(`${usuario.nombreCompleto} ${usuario.usuario} ${usuario.correo} ${usuario.rol.nombre}`).includes(termino),
    );
  });

  protected readonly resumen = computed(() => {
    const lista = this.usuarios();
    return {
      total: lista.length,
      activos: lista.filter((usuario) => usuario.activo).length,
      bloqueados: lista.filter((usuario) => usuario.bloqueadoHasta !== null).length,
    };
  });

  protected readonly formularioAbierto = signal(false);
  protected readonly editando = signal<Usuario | null>(null);
  protected readonly guardando = signal(false);
  protected readonly errorFormulario = signal<string | null>(null);
  protected readonly formulario = new FormGroup({
    usuario: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[a-z0-9._-]{4,30}$/)],
    }),
    nombreCompleto: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3), Validators.maxLength(120)],
    }),
    correo: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(120)],
    }),
    rolId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly moduloLegajos = signal(true);
  protected readonly moduloArchivo = signal(false);
  protected readonly rolArchivo = signal<RolArchivo>('TRABAJADOR');
  protected readonly opcionesRolArchivo = OPCIONES_ROL_ARCHIVO;
  protected readonly ayudaRolArchivo = AYUDA_ROL_ARCHIVO;
  protected readonly etiquetaAreas = ETIQUETA_AREAS_ROL;
  protected readonly trabajadorArchivo = signal<TrabajadorLote | null>(null);
  protected readonly areasArchivo = signal<number[]>([]);
  protected readonly puedeSubir = signal(false);
  protected readonly conAreas = computed(() => this.moduloArchivo() && ROLES_ARCHIVO_CON_AREAS.includes(this.rolArchivo()));
  protected readonly areas = signal<Area[]>([]);
  protected readonly opcionesArea = computed<OpcionBuscable[]>(() => {
    const elegidas = new Set(this.areasArchivo());
    const rol = this.rolArchivo();
    return this.areas()
      .filter((area) => area.activo && !elegidas.has(area.id) && areaAdmitidaPorRol(rol, area.tipo))
      .map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre }));
  });
  protected readonly areasElegidas = computed(() => {
    const porId = new Map(this.areas().map((area) => [area.id, area]));
    return this.areasArchivo().map((id) => ({ id, nombre: porId.get(id)?.nombre ?? `Unidad ${id}`, padre: porId.get(id)?.padreNombre ?? null }));
  });

  protected readonly claveGenerada = signal<ClaveTemporal | null>(null);
  protected readonly copiada = signal(false);

  protected readonly confirmacion = signal<Confirmacion | null>(null);
  protected readonly textoConfirmacion = computed(() => TEXTO_CONFIRMACION[this.confirmacion()?.tipo ?? 'restablecer']);
  protected readonly procesando = signal(false);

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const [usuarios, roles, areas] = await Promise.all([this.servicio.listar(), this.servicio.listarRoles(), this.catalogos.areas()]);
      this.usuarios.set(usuarios);
      this.roles.set(roles);
      this.areas.set(areas);
    } catch (error: unknown) {
      this.errorCarga.set(mensajeDeError(error));
    } finally {
      this.cargando.set(false);
    }
  }

  protected actualizarBusqueda(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.busqueda.set(evento.target.value);
    }
  }

  protected puedeIngresar(usuario: Usuario): boolean {
    return usuario.activo && !this.esPropio(usuario) && this.sesion.tieneAccesoMaestro();
  }

  protected esPropio(usuario: Usuario): boolean {
    return usuario.id === this.sesion.usuario()?.id;
  }

  protected nuevo(): void {
    const operador = this.roles().find((rol) => rol.nombre === 'Operador');
    this.editando.set(null);
    this.errorFormulario.set(null);
    this.formulario.reset({ usuario: '', nombreCompleto: '', correo: '', rolId: operador?.id ?? '' });
    this.formulario.controls.usuario.enable();
    this.ponerModulos(true, false, null, []);
    this.rolArchivo.set('TRABAJADOR');
    this.puedeSubir.set(false);
    this.formularioAbierto.set(true);
  }

  protected alternarLegajos(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.ponerModulos(evento.target.checked, this.moduloArchivo(), this.trabajadorArchivo(), this.areasArchivo());
    }
  }

  protected alternarArchivo(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.moduloArchivo.set(evento.target.checked);
    }
  }

  protected async elegirTrabajador(trabajador: TrabajadorLote | null): Promise<void> {
    this.trabajadorArchivo.set(trabajador);
    if (trabajador !== null && this.areasArchivo().length === 0) {
      await this.proponerAreas(trabajador);
    }
  }

  private async proponerAreas(trabajador: TrabajadorLote): Promise<void> {
    const rol = this.rolArchivo();
    if (!ROLES_ARCHIVO_CON_AREAS.includes(rol)) {
      return;
    }
    const aCargo = this.areas()
      .filter((area) => area.activo && area.responsable?.id === trabajador.id && areaAdmitidaPorRol(rol, area.tipo))
      .map((area) => area.id);
    if (aCargo.length > 0) {
      this.areasArchivo.set(aCargo);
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
      if (propuesta !== undefined && this.trabajadorArchivo()?.id === trabajador.id && this.rolArchivo() === rol && this.areasArchivo().length === 0) {
        this.areasArchivo.set([propuesta]);
      }
    } catch {
      return;
    }
  }

  protected alternarPuedeSubir(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.puedeSubir.set(evento.target.checked);
    }
  }

  protected agregarArea(valor: ValorOpcion): void {
    if (typeof valor === 'number' && !this.areasArchivo().includes(valor)) {
      this.areasArchivo.update((lista) => [...lista, valor]);
    }
  }

  protected quitarArea(id: number): void {
    this.areasArchivo.update((lista) => lista.filter((area) => area !== id));
  }

  protected elegirRolArchivo(valor: ValorOpcion): void {
    const rol = ROLES_ARCHIVO.find((opcion) => opcion === valor) ?? 'TRABAJADOR';
    this.rolArchivo.set(rol);
    if (rol !== 'OPERADOR') {
      this.puedeSubir.set(false);
    }
    const tipos = new Map(this.areas().map((area) => [area.id, area.tipo]));
    this.areasArchivo.update((lista) =>
      lista.filter((id) => {
        const tipo = tipos.get(id);
        return tipo !== undefined && areaAdmitidaPorRol(rol, tipo);
      }),
    );
    const trabajador = this.trabajadorArchivo();
    if (trabajador !== null && this.areasArchivo().length === 0) {
      void this.proponerAreas(trabajador);
    }
  }

  protected modulos(usuario: Usuario): string {
    const archivo = usuario.archivoCompleto
      ? 'Archivo documental de todo el personal'
      : usuario.moduloArchivo && usuario.rolArchivo !== null
        ? `Archivo: ${TEXTO_ROL_ARCHIVO[usuario.rolArchivo]}`
        : null;
    return [usuario.moduloLegajos ? 'Legajos' : null, archivo]
      .filter((texto) => texto !== null)
      .join(' · ');
  }

  private ponerModulos(legajos: boolean, archivo: boolean, trabajador: TrabajadorLote | null, areas: number[]): void {
    this.moduloLegajos.set(legajos);
    this.moduloArchivo.set(archivo);
    this.trabajadorArchivo.set(trabajador);
    this.areasArchivo.set(areas);
    const rol = this.formulario.controls.rolId;
    rol.setValidators(legajos ? [Validators.required] : []);
    rol.updateValueAndValidity();
  }

  protected editar(usuario: Usuario): void {
    this.editando.set(usuario);
    this.errorFormulario.set(null);
    this.formulario.reset({
      usuario: usuario.usuario,
      nombreCompleto: usuario.nombreCompleto,
      correo: usuario.correo,
      rolId: usuario.moduloLegajos ? usuario.rol.id : '',
    });
    this.formulario.controls.usuario.disable();
    this.ponerModulos(
      usuario.moduloLegajos,
      usuario.moduloArchivo,
      usuario.trabajador === null ? null : { id: usuario.trabajador.id, nombre: usuario.trabajador.nombre, numeroDoc: usuario.trabajador.numeroDoc },
      usuario.areasArchivo.map((area) => area.id),
    );
    this.rolArchivo.set(usuario.rolArchivo ?? 'TRABAJADOR');
    this.puedeSubir.set(usuario.archivoPuedeSubir);
    this.formularioAbierto.set(true);
  }

  protected cerrarFormulario(): void {
    if (!this.guardando()) {
      this.formularioAbierto.set(false);
    }
  }

  protected invalido(campo: CampoUsuario): boolean {
    const control = this.formulario.controls[campo];
    return control.touched && control.invalid;
  }

  protected descripcionRol(): string {
    const rolId = this.formulario.controls.rolId.value;
    return this.roles().find((rol) => rol.id === rolId)?.descripcion ?? '';
  }

  protected async guardar(): Promise<void> {
    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      this.errorFormulario.set('Revisa los campos marcados.');
      return;
    }
    if (!this.moduloLegajos() && !this.moduloArchivo()) {
      this.errorFormulario.set('Activa al menos un módulo.');
      return;
    }
    if (this.moduloArchivo() && this.trabajadorArchivo() === null) {
      this.errorFormulario.set('El archivo documental necesita el trabajador del padrón.');
      return;
    }
    const conAreas = this.conAreas();
    if (conAreas && this.areasArchivo().length === 0) {
      this.errorFormulario.set(`Elige al menos una opción en «${ETIQUETA_AREAS_ROL[this.rolArchivo()]}».`);
      return;
    }
    this.guardando.set(true);
    this.errorFormulario.set(null);
    const { usuario, nombreCompleto, correo, rolId } = this.formulario.getRawValue();
    const archivo = this.moduloArchivo();
    const datos: DatosUsuario = {
      nombreCompleto: nombreCompleto.trim(),
      correo: correo.trim().toLowerCase(),
      rolId: this.moduloLegajos() ? rolId : null,
      moduloLegajos: this.moduloLegajos(),
      moduloArchivo: archivo,
      rolArchivo: archivo ? this.rolArchivo() : null,
      trabajadorId: archivo ? (this.trabajadorArchivo()?.id ?? null) : null,
      areasArchivo: conAreas ? this.areasArchivo() : [],
      archivoPuedeSubir: archivo && this.rolArchivo() === 'OPERADOR' && this.puedeSubir(),
    };
    try {
      const actual = this.editando();
      if (actual === null) {
        const resultado = await this.servicio.crear({ ...datos, usuario: usuario.trim().toLowerCase() });
        this.usuarios.update((lista) => [...lista, resultado.usuario]);
        this.formularioAbierto.set(false);
        this.mostrarClave(resultado);
        this.avisos.exito(`Cuenta ${resultado.usuario.usuario} creada`);
      } else {
        const actualizado = await this.servicio.editar(actual.id, datos);
        this.reemplazar(actualizado);
        this.formularioAbierto.set(false);
        this.avisos.exito('Cambios guardados');
      }
    } catch (error: unknown) {
      this.errorFormulario.set(mensajeDeError(error));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async activar(usuario: Usuario): Promise<void> {
    try {
      this.reemplazar(await this.servicio.activar(usuario.id));
      this.avisos.exito(`Cuenta ${usuario.usuario} activada`);
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    }
  }

  protected async desbloquear(usuario: Usuario): Promise<void> {
    try {
      this.reemplazar(await this.servicio.desbloquear(usuario.id));
      this.avisos.exito(`Cuenta ${usuario.usuario} desbloqueada`);
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    }
  }

  protected pedirConfirmacion(tipo: Confirmacion['tipo'], usuario: Usuario): void {
    this.confirmacion.set({ tipo, usuario });
  }

  protected cerrarConfirmacion(): void {
    if (!this.procesando()) {
      this.confirmacion.set(null);
    }
  }

  protected async confirmar(): Promise<void> {
    const pendiente = this.confirmacion();
    if (pendiente === null) {
      return;
    }
    this.procesando.set(true);
    try {
      if (pendiente.tipo === 'ingresar') {
        await this.sesion.ingresarComo(pendiente.usuario.id);
        this.trabajadorElegido.limpiar();
        window.location.assign('/');
        return;
      }
      if (pendiente.tipo === 'desactivar') {
        this.reemplazar(await this.servicio.desactivar(pendiente.usuario.id));
        this.avisos.exito(`Cuenta ${pendiente.usuario.usuario} desactivada`);
      } else {
        const resultado = await this.servicio.restablecerClave(pendiente.usuario.id);
        this.reemplazar(resultado.usuario);
        this.mostrarClave(resultado);
      }
      this.confirmacion.set(null);
    } catch (error: unknown) {
      this.avisos.error(mensajeDeError(error));
    } finally {
      this.procesando.set(false);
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

  protected cerrarClave(): void {
    this.claveGenerada.set(null);
  }

  private mostrarClave(resultado: ClaveTemporal): void {
    this.copiada.set(false);
    this.claveGenerada.set(resultado);
  }

  private reemplazar(actualizado: Usuario): void {
    this.usuarios.update((lista) => lista.map((usuario) => (usuario.id === actualizado.id ? actualizado : usuario)));
  }
}
