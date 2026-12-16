import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { sinDuplicados } from '../common/unique-violation';
import { AuditService } from '../audit/audit.service';
import { SessionService } from '../auth/session.service';
import type { DatosCliente } from '../common/client';
import type { SesionActiva } from '../common/session';
import { ROLES_ARCHIVO_CON_AREAS, type CreateUserDto, type RolArchivoValor, type UpdateUserDto } from './dto/create-user.dto';
import type { RoleDto, TemporaryPasswordDto, UserDto } from './dto/user.dto';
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

export interface AccesoArchivo {
  rolArchivo: RolArchivoValor;
  trabajadorId: string;
  areasArchivo: number[];
  archivoPuedeSubir: boolean;
}

interface ModulosResueltos {
  rol: { id: string; nombre: string };
  moduloLegajos: boolean;
  moduloArchivo: boolean;
  rolArchivo: RolArchivoValor | null;
  archivoPuedeSubir: boolean;
  trabajadorId: string | null;
  areas: number[];
}

const TEXTO_ROL_ARCHIVO: Record<RolArchivoValor, string> = {
  ADMINISTRADOR: 'El administrador documental',
  RESPONSABLE_OFICINA: 'El responsable de oficina',
  RESPONSABLE_AREA: 'El responsable de área',
  OPERADOR: 'El operador documental',
  TRABAJADOR: 'El trabajador',
  CONSULTOR: 'El consultor documental',
};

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
            rolArchivo: modulos.rolArchivo,
            archivoPuedeSubir: modulos.archivoPuedeSubir,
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
      actual.rolArchivo !== modulos.rolArchivo ||
      actual.archivoPuedeSubir !== modulos.archivoPuedeSubir ||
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
            rolArchivo: modulos.rolArchivo,
            archivoPuedeSubir: modulos.archivoPuedeSubir,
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
    if (!datos.moduloLegajos && !datos.moduloArchivo) {
      throw new BadRequestException('Activa al menos un módulo: legajos de personal o archivo documental');
    }
    const rol = datos.moduloLegajos && datos.rolId !== null ? await this.exigirRol(datos.rolId) : await this.rolTrabajador();
    if (!datos.moduloArchivo) {
      return { rol, moduloLegajos: datos.moduloLegajos, moduloArchivo: false, rolArchivo: null, archivoPuedeSubir: false, trabajadorId: null, areas: [] };
    }
    if (datos.rolArchivo === null) {
      throw new BadRequestException('Elige el rol en el archivo');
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
    const conAreas = ROLES_ARCHIVO_CON_AREAS.includes(datos.rolArchivo);
    const areas = conAreas ? [...new Set(datos.areasArchivo)].sort((a, b) => a - b) : [];
    if (conAreas && areas.length === 0) {
      throw new BadRequestException(`${TEXTO_ROL_ARCHIVO[datos.rolArchivo]} necesita al menos un área`);
    }
    const encontradas = await this.prisma.area.findMany({ where: { id: { in: areas } }, select: { tipo: true } });
    if (encontradas.length !== areas.length) {
      throw new BadRequestException('Alguna de las áreas elegidas no existe');
    }
    if (datos.rolArchivo === 'RESPONSABLE_OFICINA' && encontradas.some((area) => area.tipo !== 'DIRECCION' && area.tipo !== 'OFICINA')) {
      throw new BadRequestException('El responsable de oficina solo recibe direcciones u oficinas');
    }
    if (datos.rolArchivo === 'RESPONSABLE_AREA' && encontradas.some((area) => area.tipo !== 'AREA')) {
      throw new BadRequestException('El responsable de área solo recibe áreas internas');
    }
    return {
      rol,
      moduloLegajos: datos.moduloLegajos,
      moduloArchivo: true,
      rolArchivo: datos.rolArchivo,
      archivoPuedeSubir: datos.rolArchivo === 'OPERADOR' && datos.archivoPuedeSubir,
      trabajadorId: trabajador.id,
      areas,
    };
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
      rolArchivo: usuario.rolArchivo,
      archivoPuedeSubir: usuario.archivoPuedeSubir,
      trabajador: usuario.trabajador?.numeroDoc ?? null,
      areasArchivo: usuario.areasArchivo.map((item) => item.areaId),
    };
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

  async listarActivos(): Promise<UserDto[]> {
    const usuarios = await this.prisma.usuario.findMany({ where: { activo: true }, include: incluirRol, orderBy: { nombreCompleto: 'asc' } });
    return usuarios.map((usuario) => this.aDto(usuario));
  }

  async asignarArchivo(id: string, archivo: AccesoArchivo, actor: SesionActiva, cliente: DatosCliente): Promise<UserDto> {
    const actual = await this.obtener(id);
    return this.editar(id, { ...this.datosActuales(actual), moduloArchivo: true, ...archivo }, actor, cliente);
  }

  async quitarArchivo(id: string, actor: SesionActiva, cliente: DatosCliente): Promise<UserDto> {
    const actual = await this.obtener(id);
    if (!actual.moduloLegajos) {
      throw new BadRequestException('Esta cuenta solo usa el archivo; desactívala en Usuarios');
    }
    return this.editar(
      id,
      { ...this.datosActuales(actual), moduloArchivo: false, rolArchivo: null, trabajadorId: null, areasArchivo: [], archivoPuedeSubir: false },
      actor,
      cliente,
    );
  }

  async crearCuentaArchivo(
    cuenta: { usuario: string; nombreCompleto: string; correo: string },
    archivo: AccesoArchivo,
    actor: SesionActiva,
    cliente: DatosCliente,
  ): Promise<TemporaryPasswordDto> {
    return this.crear({ ...cuenta, rolId: null, moduloLegajos: false, moduloArchivo: true, ...archivo }, actor, cliente);
  }

  private datosActuales(actual: UsuarioConRol): UpdateUserDto {
    return {
      nombreCompleto: actual.nombreCompleto,
      correo: actual.correo,
      rolId: actual.moduloLegajos ? actual.rolId : null,
      moduloLegajos: actual.moduloLegajos,
      moduloArchivo: actual.moduloArchivo,
      rolArchivo: actual.rolArchivo,
      trabajadorId: actual.trabajadorId,
      areasArchivo: actual.areasArchivo.map((item) => item.areaId),
      archivoPuedeSubir: actual.archivoPuedeSubir,
    };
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
      archivoCompleto: (usuario.moduloArchivo && usuario.rolArchivo === 'ADMINISTRADOR') || (usuario.moduloLegajos && usuario.rol.permisos.length > 0),
      archivoPuedeSubir: usuario.archivoPuedeSubir,
      activo: usuario.activo,
      bloqueadoHasta:
        usuario.bloqueadoHasta !== null && usuario.bloqueadoHasta > new Date() ? usuario.bloqueadoHasta.toISOString() : null,
      debeCambiarClave: usuario.debeCambiarClave,
      ultimoAcceso: usuario.ultimoAcceso === null ? null : usuario.ultimoAcceso.toISOString(),
      creadoEn: usuario.creadoEn.toISOString(),
      moduloLegajos: usuario.moduloLegajos,
      moduloArchivo: usuario.moduloArchivo,
      rolArchivo: usuario.rolArchivo,
      trabajador:
        usuario.trabajador === null
          ? null
          : { id: usuario.trabajador.id, nombre: nombreTrabajador(usuario.trabajador), numeroDoc: usuario.trabajador.numeroDoc },
      areasArchivo: usuario.areasArchivo.map((item) => ({ id: item.areaId, nombre: item.area.nombre })),
    };
  }
}
