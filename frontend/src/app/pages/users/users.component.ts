import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogComponent } from '../../components/dialog/dialog.component';
import { SearchSelectComponent, type OpcionBuscable, type ValorOpcion } from '../../components/search-select/search-select.component';
import { SkeletonComponent } from '../../components/skeleton/skeleton.component';
import { WorkerPickerComponent } from '../../components/worker-picker/worker-picker.component';
import { mensajeDeError } from '../../core/errors';
import { fechaHora, normalizarTexto } from '../../core/format';
import type { Area, ClaveTemporal, DatosUsuario, Rol, TrabajadorLote, Usuario } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { ToastService } from '../../core/toast.service';
import { CatalogsService } from '../../services/catalogs.service';
import { UsersService } from '../../services/users.service';
import { WorkersService } from '../../services/workers.service';

type CampoUsuario = 'usuario' | 'nombreCompleto' | 'correo' | 'rolId';

interface Confirmacion {
  tipo: 'desactivar' | 'restablecer';
  usuario: Usuario;
}

type FiltroEstado = 'todas' | 'activas' | 'inactivas' | 'bloqueadas';
type FiltroAcceso = 'legajos' | 'propio' | 'todos';

const FILTROS_ESTADO: readonly FiltroEstado[] = ['todas', 'activas', 'inactivas', 'bloqueadas'];
const FILTROS_ACCESO: readonly FiltroAcceso[] = ['legajos', 'propio', 'todos'];

const OPCIONES_ESTADO: readonly OpcionBuscable[] = [
  { valor: 'todas', etiqueta: 'Todas' },
  { valor: 'activas', etiqueta: 'Activas' },
  { valor: 'inactivas', etiqueta: 'Inactivas' },
  { valor: 'bloqueadas', etiqueta: 'Bloqueadas' },
];

const OPCIONES_ACCESO: readonly OpcionBuscable[] = [
  { valor: null, etiqueta: 'Todos' },
  { valor: 'legajos', etiqueta: 'Legajos' },
  { valor: 'propio', etiqueta: 'Su archivo' },
  { valor: 'todos', etiqueta: 'Archivo de todos' },
];

function cumpleEstado(usuario: Usuario, estado: FiltroEstado): boolean {
  switch (estado) {
    case 'activas':
      return usuario.activo;
    case 'inactivas':
      return !usuario.activo;
    case 'bloqueadas':
      return usuario.bloqueadoHasta !== null;
    case 'todas':
      return true;
  }
}

function cumpleAcceso(usuario: Usuario, acceso: FiltroAcceso): boolean {
  switch (acceso) {
    case 'legajos':
      return usuario.moduloLegajos;
    case 'propio':
      return usuario.moduloArchivo;
    case 'todos':
      return usuario.archivoTodo !== null;
  }
}

@Component({
  selector: 'app-users',
  imports: [ReactiveFormsModule, DialogComponent, SkeletonComponent, SearchSelectComponent, WorkerPickerComponent],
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

  protected readonly fechaHora = fechaHora;
  protected readonly usuarios = signal<Usuario[]>([]);
  protected readonly roles = signal<Rol[]>([]);
  protected readonly opcionesRol = computed<OpcionBuscable[]>(() => this.roles().map((rol) => ({ valor: rol.id, etiqueta: rol.nombre })));
  protected readonly cargando = signal(true);
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly busqueda = signal('');

  protected readonly filtroEstado = signal<FiltroEstado>('todas');
  protected readonly filtroAcceso = signal<FiltroAcceso | null>(null);
  protected readonly opcionesEstado = OPCIONES_ESTADO;
  protected readonly opcionesAcceso = OPCIONES_ACCESO;

  protected readonly filtrados = computed(() => {
    const termino = normalizarTexto(this.busqueda());
    const estado = this.filtroEstado();
    const acceso = this.filtroAcceso();
    return this.usuarios().filter(
      (usuario) =>
        cumpleEstado(usuario, estado) &&
        (acceso === null || cumpleAcceso(usuario, acceso)) &&
        (termino === '' ||
          normalizarTexto(`${usuario.nombreCompleto} ${usuario.usuario} ${usuario.correo} ${usuario.rol.nombre}`).includes(termino)),
    );
  });

  protected readonly resumen = computed(() => {
    const lista = this.usuarios();
    return {
      total: lista.length,
      activos: lista.filter((usuario) => usuario.activo).length,
      bloqueados: lista.filter((usuario) => usuario.bloqueadoHasta !== null).length,
      conArchivo: lista.filter((usuario) => usuario.moduloArchivo || usuario.archivoTodo !== null).length,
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
  protected readonly verTodo = signal(false);
  protected readonly gestionarTodo = signal(false);
  protected readonly trabajadorArchivo = signal<TrabajadorLote | null>(null);
  protected readonly areasArchivo = signal<number[]>([]);
  protected readonly areas = signal<Area[]>([]);
  protected readonly opcionesArea = computed<OpcionBuscable[]>(() => {
    const elegidas = new Set(this.areasArchivo());
    return this.areas()
      .filter((area) => area.activo && !elegidas.has(area.id))
      .map((area) => ({ valor: area.id, etiqueta: area.nombre, detalle: area.padreNombre }));
  });
  protected readonly areasElegidas = computed(() => {
    const porId = new Map(this.areas().map((area) => [area.id, area]));
    return this.areasArchivo().map((id) => ({ id, nombre: porId.get(id)?.nombre ?? `Unidad ${id}`, padre: porId.get(id)?.padreNombre ?? null }));
  });

  protected readonly claveGenerada = signal<ClaveTemporal | null>(null);
  protected readonly copiada = signal(false);

  protected readonly confirmacion = signal<Confirmacion | null>(null);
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
    this.verTodo.set(false);
    this.gestionarTodo.set(false);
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
    if (trabajador === null || this.areasArchivo().length > 0) {
      return;
    }
    try {
      const detalle = await this.trabajadores.obtener(trabajador.id);
      const vigente = detalle.vinculos.find((vinculo) => vinculo.actual);
      if (vigente !== undefined && this.trabajadorArchivo()?.id === trabajador.id && this.areasArchivo().length === 0) {
        this.areasArchivo.set([vigente.area.id]);
      }
    } catch {
      return;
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

  protected alternarVerTodo(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.verTodo.set(evento.target.checked);
      if (!evento.target.checked) {
        this.gestionarTodo.set(false);
      }
    }
  }

  protected alternarGestionarTodo(evento: Event): void {
    if (evento.target instanceof HTMLInputElement) {
      this.gestionarTodo.set(evento.target.checked);
      if (evento.target.checked) {
        this.verTodo.set(true);
      }
    }
  }

  protected accesos(usuario: Usuario): string[] {
    const todos = usuario.archivoTodo === 'GESTION' ? 'Archivo de todos (gestión)' : usuario.archivoTodo === 'LECTURA' ? 'Archivo de todos (lectura)' : null;
    return [usuario.moduloLegajos ? 'Legajos' : null, usuario.moduloArchivo ? 'Su archivo' : null, todos].filter((texto) => texto !== null);
  }

  protected filtrarEstado(valor: ValorOpcion): void {
    this.filtroEstado.set(FILTROS_ESTADO.find((filtro) => filtro === valor) ?? 'todas');
  }

  protected filtrarAcceso(valor: ValorOpcion): void {
    this.filtroAcceso.set(FILTROS_ACCESO.find((filtro) => filtro === valor) ?? null);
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
    this.verTodo.set(usuario.archivoVerTodo);
    this.gestionarTodo.set(usuario.archivoGestionarTodo);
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
    if (!this.moduloLegajos() && !this.moduloArchivo() && !this.verTodo()) {
      this.errorFormulario.set('Activa al menos un acceso.');
      return;
    }
    if (this.moduloArchivo() && this.trabajadorArchivo() === null) {
      this.errorFormulario.set('El archivo documental necesita el trabajador del padrón.');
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
      archivoVerTodo: this.verTodo(),
      archivoGestionarTodo: this.gestionarTodo(),
      trabajadorId: archivo ? (this.trabajadorArchivo()?.id ?? null) : null,
      areasArchivo: archivo && !this.verTodo() ? this.areasArchivo() : [],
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
