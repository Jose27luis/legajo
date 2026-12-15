import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { sinDuplicados } from '../common/unique-violation';
import { AuditService } from '../audit/audit.service';
import { SessionService } from '../auth/session.service';
import type { DatosCliente } from '../common/client';
import type { SesionActiva } from '../common/session';
import type { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import type { AccesoArchivoTodo, RoleDto, TemporaryPasswordDto, UserDto } from './dto/user.dto';
import { generarClaveTemporal } from './temporary-password';
import { ROL_ADMINISTRADOR, ROL_TRABAJADOR } from '../common/roles';
import { PERMISO_ARCHIVO_GESTIONAR, PERMISO_ARCHIVO_VER } from '../archive/archive-scope';
import { nombreTrabajador } from '../common/names';

const incluirRol = {
  rol: { include: { permisos: { where: { permisoCodigo: { in: [PERMISO_ARCHIVO_VER, PERMISO_ARCHIVO_GESTIONAR] } } } } },
  trabajador: { select: { id: true, numeroDoc: true, nombres: true, apellidoPaterno: true, apellidoMaterno: true } },
  areasArchivo: { select: { areaId: true, area: { select: { nombre: true } } }, orderBy: { area: { nombre: 'asc' } } },
} as const satisfies Prisma.UsuarioInclude;

type UsuarioConRol = Prisma.UsuarioGetPayload<{ include: typeof incluirRol }>;

interface ModulosResueltos {
  rol: { id: string; nombre: string };
  moduloLegajos: boolean;
  moduloArchivo: boolean;
  archivoVerTodo: boolean;
  archivoGestionarTodo: boolean;
  trabajadorId: string | null;
  areas: number[];
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditService,
    private readonly sesiones: SessionService,
  ) {}

  async listar(): Promise<UserDto[]> {
    const usuarios = await this.prisma.usuario.findMany({
      include: incluirRol,
      orderBy: [{ activo: 'desc' }, { nombreCompleto: 'asc' }],
    });
    return usuarios.map((usuario) => this.aDto(usuario));
  }

  async listarRoles(): Promise<RoleDto[]> {
    const roles = await this.prisma.rol.findMany({ where: { nombre: { not: ROL_TRABAJADOR } }, orderBy: { nombre: 'asc' } });
    return roles.map((rol) => ({ id: rol.id, nombre: rol.nombre, descripcion: rol.descripcion }));
  }

  async crear(datos: CreateUserDto, actor: SesionActiva, cliente: DatosCliente): Promise<TemporaryPasswordDto> {
    const modulos = await this.resolverModulos(datos, null);
    await this.exigirDisponible(datos.usuario, datos.correo);
    const claveTemporal = generarClaveTemporal();
    const claveHash = await argon2.hash(claveTemporal, { type: argon2.argon2id });

    const creado = await this.ejecutarSinDuplicados(() =>
      this.prisma.$transaction(async (transaccion) => {
        const usuario = await transaccion.usuario.create({
          data: {
            usuario: datos.usuario,
            nombreCompleto: datos.nombreCompleto,
            correo: datos.correo,
            rolId: modulos.rol.id,
            moduloLegajos: modulos.moduloLegajos,
            moduloArchivo: modulos.moduloArchivo,
            archivoVerTodo: modulos.archivoVerTodo,
            archivoGestionarTodo: modulos.archivoGestionarTodo,
            trabajadorId: modulos.trabajadorId,
            areasArchivo: { create: modulos.areas.map((areaId) => ({ areaId })) },
            claveHash,
            debeCambiarClave: true,
          },
          include: incluirRol,
        });
        await this.auditoria.registrar(
          {
            accion: 'USUARIO_CREAR',
            entidad: 'usuario',
            entidadId: usuario.id,
            usuarioId: actor.usuarioId,
            cliente,
            detalle: { usuario: usuario.usuario, correo: usuario.correo, ...this.resumenAcceso(usuario) },
          },
          transaccion,
        );
        return usuario;
      }),
    );
    return { usuario: this.aDto(creado), claveTemporal };
  }

  async editar(id: string, datos: UpdateUserDto, actor: SesionActiva, cliente: DatosCliente): Promise<UserDto> {
    const actual = await this.obtener(id);
    const modulos = await this.resolverModulos(datos, actual.id);
    const cambiaRol = actual.rolId !== modulos.rol.id;
    const areasAntes = actual.areasArchivo.map((item) => item.areaId).sort((a, b) => a - b);
    const cambiaAcceso =
      cambiaRol ||
      actual.moduloLegajos !== modulos.moduloLegajos ||
      actual.moduloArchivo !== modulos.moduloArchivo ||
      actual.archivoVerTodo !== modulos.archivoVerTodo ||
      actual.archivoGestionarTodo !== modulos.archivoGestionarTodo ||
      actual.trabajadorId !== modulos.trabajadorId ||
      areasAntes.join(',') !== modulos.areas.join(',');

    if (cambiaAcceso && actual.id === actor.usuarioId) {
      throw new BadRequestException('No puedes cambiar tu propio rol ni tus módulos');
    }
    const eraAdministrador = actual.activo && actual.moduloLegajos && actual.rol.nombre === ROL_ADMINISTRADOR;
    const siguesAdministrador = modulos.moduloLegajos && modulos.rol.nombre === ROL_ADMINISTRADOR;
    if (eraAdministrador && !siguesAdministrador) {
      await this.exigirOtroAdministrador(actual.id);
    }
    if (datos.correo !== actual.correo) {
      await this.exigirDisponible(null, datos.correo);
    }

    const actualizado = await this.ejecutarSinDuplicados(() =>
      this.prisma.$transaction(async (transaccion) => {
        await transaccion.usuarioAreaArchivo.deleteMany({ where: { usuarioId: id } });
        const usuario = await transaccion.usuario.update({
          where: { id },
          data: {
            nombreCompleto: datos.nombreCompleto,
            correo: datos.correo,
            rolId: modulos.rol.id,
            moduloLegajos: modulos.moduloLegajos,
            moduloArchivo: modulos.moduloArchivo,
            archivoVerTodo: modulos.archivoVerTodo,
            archivoGestionarTodo: modulos.archivoGestionarTodo,
            trabajadorId: modulos.trabajadorId,
            areasArchivo: { create: modulos.areas.map((areaId) => ({ areaId })) },
          },
          include: incluirRol,
        });
        await this.auditoria.registrar(
          {
            accion: 'USUARIO_EDITAR',
            entidad: 'usuario',
            entidadId: id,
            usuarioId: actor.usuarioId,
            cliente,
            detalle: {
              antes: { nombreCompleto: actual.nombreCompleto, correo: actual.correo, ...this.resumenAcceso(actual) },
              despues: { nombreCompleto: usuario.nombreCompleto, correo: usuario.correo, ...this.resumenAcceso(usuario) },
            },
          },
          transaccion,
        );
        return usuario;
      }),
    );

    if (cambiaAcceso) {
      await this.sesiones.cerrarTodasDeUsuario(id);
    }
    return this.aDto(actualizado);
  }

  private async resolverModulos(datos: UpdateUserDto, usuarioId: string | null): Promise<ModulosResueltos> {
    const verTodo = datos.archivoVerTodo || datos.archivoGestionarTodo;
    const gestionarTodo = datos.archivoGestionarTodo;
    if (!datos.moduloLegajos && !datos.moduloArchivo && !verTodo) {
      throw new BadRequestException('Activa al menos un acceso');
    }
    const rol = datos.moduloLegajos && datos.rolId !== null ? await this.exigirRol(datos.rolId) : await this.rolTrabajador();
    const base = { rol, moduloLegajos: datos.moduloLegajos, archivoVerTodo: verTodo, archivoGestionarTodo: gestionarTodo };
    if (!datos.moduloArchivo) {
      return { ...base, moduloArchivo: false, trabajadorId: null, areas: [] };
    }
    if (datos.trabajadorId === null) {
      throw new BadRequestException('El archivo documental necesita el trabajador del padrón');
    }
    const trabajador = await this.prisma.trabajador.findUnique({
      where: { id: datos.trabajadorId },
      select: { id: true, usuario: { select: { id: true, usuario: true } } },
    });
    if (trabajador === null) {
      throw new BadRequestException('El trabajador elegido no existe');
    }
    if (trabajador.usuario !== null && trabajador.usuario.id !== usuarioId) {
      throw new ConflictException(`Ese trabajador ya tiene la cuenta «${trabajador.usuario.usuario}»`);
    }
    const areas = verTodo ? [] : [...new Set(datos.areasArchivo)].sort((a, b) => a - b);
    const encontradas = await this.prisma.area.count({ where: { id: { in: areas } } });
    if (encontradas !== areas.length) {
      throw new BadRequestException('Alguna de las unidades elegidas no existe');
    }
    return { ...base, moduloArchivo: true, trabajadorId: trabajador.id, areas };
  }

  private async rolTrabajador(): Promise<{ id: string; nombre: string }> {
    const rol = await this.prisma.rol.findUnique({ where: { nombre: ROL_TRABAJADOR }, select: { id: true, nombre: true } });
    if (rol === null) {
      throw new ConflictException('Falta el rol «Trabajador». Reinicia la API para que se cree.');
    }
    return rol;
  }

  private resumenAcceso(usuario: UsuarioConRol): Record<string, string | boolean | number[] | null> {
    return {
      rol: usuario.rol.nombre,
      moduloLegajos: usuario.moduloLegajos,
      moduloArchivo: usuario.moduloArchivo,
      archivoVerTodo: usuario.archivoVerTodo,
      archivoGestionarTodo: usuario.archivoGestionarTodo,
      trabajador: usuario.trabajador?.numeroDoc ?? null,
      areasArchivo: usuario.areasArchivo.map((item) => item.areaId),
    };
  }

  private accesoArchivoTodo(usuario: UsuarioConRol): AccesoArchivoTodo | null {
    const delRol = usuario.moduloLegajos ? usuario.rol.permisos.map((permiso) => permiso.permisoCodigo) : [];
    if (usuario.archivoGestionarTodo || delRol.includes(PERMISO_ARCHIVO_GESTIONAR)) {
      return 'GESTION';
    }
    if (usuario.archivoVerTodo || delRol.includes(PERMISO_ARCHIVO_VER)) {
      return 'LECTURA';
    }
    return null;
  }

  async cambiarEstado(id: string, activo: boolean, actor: SesionActiva, cliente: DatosCliente): Promise<UserDto> {
    const actual = await this.obtener(id);
    if (actual.activo === activo) {
      return this.aDto(actual);
    }
    if (!activo && actual.id === actor.usuarioId) {
      throw new BadRequestException('No puedes desactivar tu propia cuenta');
    }
    if (!activo && actual.moduloLegajos && actual.rol.nombre === ROL_ADMINISTRADOR) {
      await this.exigirOtroAdministrador(actual.id);
    }

    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const usuario = await transaccion.usuario.update({ where: { id }, data: { activo }, include: incluirRol });
      await this.auditoria.registrar(
        {
          accion: activo ? 'USUARIO_ACTIVAR' : 'USUARIO_DESACTIVAR',
          entidad: 'usuario',
          entidadId: id,
          usuarioId: actor.usuarioId,
          cliente,
        },
        transaccion,
      );
      return usuario;
    });

    if (!activo) {
      await this.sesiones.cerrarTodasDeUsuario(id);
    }
    return this.aDto(actualizado);
  }

  async desbloquear(id: string, actor: SesionActiva, cliente: DatosCliente): Promise<UserDto> {
    await this.obtener(id);
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const usuario = await transaccion.usuario.update({
        where: { id },
        data: { bloqueadoHasta: null, intentosFallidos: 0 },
        include: incluirRol,
      });
      await this.auditoria.registrar(
        { accion: 'USUARIO_DESBLOQUEAR', entidad: 'usuario', entidadId: id, usuarioId: actor.usuarioId, cliente },
        transaccion,
      );
      return usuario;
    });
    return this.aDto(actualizado);
  }

  async restablecerClave(id: string, actor: SesionActiva, cliente: DatosCliente): Promise<TemporaryPasswordDto> {
    const actual = await this.obtener(id);
    if (actual.id === actor.usuarioId) {
      throw new BadRequestException('Para cambiar tu propia contraseña usa Mi perfil');
    }
    const claveTemporal = generarClaveTemporal();
    const claveHash = await argon2.hash(claveTemporal, { type: argon2.argon2id });

    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const usuario = await transaccion.usuario.update({
        where: { id },
        data: { claveHash, debeCambiarClave: true, bloqueadoHasta: null, intentosFallidos: 0 },
        include: incluirRol,
      });
      await this.auditoria.registrar(
        { accion: 'USUARIO_RESTABLECER_CLAVE', entidad: 'usuario', entidadId: id, usuarioId: actor.usuarioId, cliente },
        transaccion,
      );
      return usuario;
    });

    await this.sesiones.cerrarTodasDeUsuario(id);
    return { usuario: this.aDto(actualizado), claveTemporal };
  }

  private async obtener(id: string): Promise<UsuarioConRol> {
    const usuario = await this.prisma.usuario.findUnique({ where: { id }, include: incluirRol });
    if (usuario === null) {
      throw new NotFoundException('El usuario no existe');
    }
    return usuario;
  }

  private async exigirRol(rolId: string): Promise<{ id: string; nombre: string }> {
    const rol = await this.prisma.rol.findUnique({ where: { id: rolId }, select: { id: true, nombre: true } });
    if (rol === null) {
      throw new BadRequestException('El rol seleccionado no existe');
    }
    return rol;
  }

  private async exigirDisponible(usuario: string | null, correo: string): Promise<void> {
    const existente = await this.prisma.usuario.findFirst({
      where: { OR: [...(usuario === null ? [] : [{ usuario }]), { correo }] },
      select: { usuario: true, correo: true },
    });
    if (existente === null) {
      return;
    }
    throw new ConflictException(
      usuario !== null && existente.usuario === usuario
        ? 'Ya existe una cuenta con ese nombre de usuario'
        : 'Ya existe una cuenta con ese correo',
    );
  }

  private async exigirOtroAdministrador(excluirId: string): Promise<void> {
    const otros = await this.prisma.usuario.count({
      where: { id: { not: excluirId }, activo: true, moduloLegajos: true, rol: { nombre: ROL_ADMINISTRADOR } },
    });
    if (otros === 0) {
      throw new BadRequestException('Debe quedar al menos un Administrador activo');
    }
  }

  private ejecutarSinDuplicados<T>(operacion: () => Promise<T>): Promise<T> {
    return sinDuplicados(operacion, 'Ya existe una cuenta con ese nombre de usuario o correo');
  }

  private aDto(usuario: UsuarioConRol): UserDto {
    return {
      id: usuario.id,
      usuario: usuario.usuario,
      nombreCompleto: usuario.nombreCompleto,
      correo: usuario.correo,
      rol: { id: usuario.rol.id, nombre: usuario.rol.nombre },
      archivoTodo: this.accesoArchivoTodo(usuario),
      activo: usuario.activo,
      bloqueadoHasta:
        usuario.bloqueadoHasta !== null && usuario.bloqueadoHasta > new Date() ? usuario.bloqueadoHasta.toISOString() : null,
      debeCambiarClave: usuario.debeCambiarClave,
      ultimoAcceso: usuario.ultimoAcceso === null ? null : usuario.ultimoAcceso.toISOString(),
      creadoEn: usuario.creadoEn.toISOString(),
      moduloLegajos: usuario.moduloLegajos,
      moduloArchivo: usuario.moduloArchivo,
      archivoVerTodo: usuario.archivoVerTodo,
      archivoGestionarTodo: usuario.archivoGestionarTodo,
      trabajador:
        usuario.trabajador === null
          ? null
          : { id: usuario.trabajador.id, nombre: nombreTrabajador(usuario.trabajador), numeroDoc: usuario.trabajador.numeroDoc },
      areasArchivo: usuario.areasArchivo.map((item) => ({ id: item.areaId, nombre: item.area.nombre })),
    };
  }
}
