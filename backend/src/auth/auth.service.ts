import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { DatosCliente } from '../common/client';
import { ROL_ADMINISTRADOR } from '../common/roles';
import type { AdministradorIngresado, SesionActiva } from '../common/session';
import { SessionService } from './session.service';
import { RateLimitService } from './rate-limit.service';
import type { LoginDto } from './dto/login.dto';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { SessionUserDto } from './dto/session-user.dto';
import { PERMISO_ARCHIVO_GESTIONAR, PERMISO_ARCHIVO_VER, areasConDependientes } from '../archive/archive-scope';
import { ROLES_ARCHIVO_CON_AREAS } from '../users/dto/create-user.dto';

const MAXIMO_INTENTOS_FALLIDOS = 5;
const MINUTOS_DE_BLOQUEO = 15;
const MENSAJE_CREDENCIALES = 'Usuario o contraseña incorrectos';

const incluirPermisos = { rol: { include: { permisos: true } }, areasArchivo: { select: { areaId: true } } } as const;

type UsuarioConPermisos = Prisma.UsuarioGetPayload<{ include: typeof incluirPermisos }>;

export interface ResultadoInicioSesion {
  sesion: SesionActiva;
  usuario: SessionUserDto;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private hashDeReferencia = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly sesiones: SessionService,
    private readonly limite: RateLimitService,
    private readonly auditoria: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.hashDeReferencia = await argon2.hash(randomBytes(24).toString('base64url'), { type: argon2.argon2id });
  }

  async iniciarSesion(datos: LoginDto, cliente: DatosCliente): Promise<ResultadoInicioSesion> {
    const permitido = await this.limite.consumir(`login:ip:${cliente.ip ?? 'desconocida'}`, 10, 60);
    if (!permitido) {
      throw new HttpException('Demasiados intentos desde este equipo. Espera un minuto.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const usuario = await this.prisma.usuario.findUnique({
      where: datos.identificador.includes('@') ? { correo: datos.identificador } : { usuario: datos.identificador },
      include: incluirPermisos,
    });

    if (usuario === null || !usuario.activo) {
      await argon2.verify(this.hashDeReferencia, datos.clave);
      await this.auditoria.registrar({
        accion: 'LOGIN_FALLIDO',
        entidad: 'usuario',
        entidadId: usuario?.id ?? null,
        usuarioId: usuario?.id ?? null,
        cliente,
        detalle: { motivo: usuario === null ? 'usuario_inexistente' : 'cuenta_inactiva' },
      });
      throw new UnauthorizedException(MENSAJE_CREDENCIALES);
    }

    const ahora = new Date();
    if (usuario.bloqueadoHasta !== null && usuario.bloqueadoHasta > ahora) {
      await this.auditoria.registrar({
        accion: 'LOGIN_FALLIDO',
        entidad: 'usuario',
        entidadId: usuario.id,
        usuarioId: usuario.id,
        cliente,
        detalle: { motivo: 'cuenta_bloqueada' },
      });
      const minutos = Math.max(1, Math.ceil((usuario.bloqueadoHasta.getTime() - ahora.getTime()) / 60000));
      throw new HttpException(
        `Cuenta bloqueada temporalmente. Intenta de nuevo en ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} o pide al administrador que la desbloquee.`,
        HttpStatus.LOCKED,
      );
    }

    const claveValida = await argon2.verify(usuario.claveHash, datos.clave);
    if (!claveValida) {
      const quedoBloqueada = await this.registrarIntentoFallido(usuario.id, ahora, cliente);
      if (quedoBloqueada) {
        throw new HttpException(
          `Cuenta bloqueada por ${MINUTOS_DE_BLOQUEO} minutos tras ${MAXIMO_INTENTOS_FALLIDOS} intentos fallidos.`,
          HttpStatus.LOCKED,
        );
      }
      throw new UnauthorizedException(MENSAJE_CREDENCIALES);
    }

    await this.prisma.$transaction(async (transaccion) => {
      await transaccion.usuario.update({
        where: { id: usuario.id },
        data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: ahora },
      });
      await this.auditoria.registrar(
        { accion: 'LOGIN', entidad: 'usuario', entidadId: usuario.id, usuarioId: usuario.id, cliente },
        transaccion,
      );
    });

    return this.abrirSesion(usuario, null);
  }

  async ingresarComo(usuarioId: string, sesion: SesionActiva, cliente: DatosCliente): Promise<ResultadoInicioSesion> {
    if (sesion.administrador !== null) {
      throw new BadRequestException('Vuelve a tu cuenta antes de ingresar a otra');
    }
    if (sesion.rol !== ROL_ADMINISTRADOR || !sesion.moduloLegajos) {
      await this.auditoria.registrar({
        accion: 'ACCESO_DENEGADO',
        entidad: 'usuario',
        entidadId: usuarioId,
        usuarioId: sesion.usuarioId,
        cliente,
        detalle: { motivo: 'acceso_maestro' },
      });
      throw new ForbiddenException('Solo el Administrador puede ingresar a otra cuenta');
    }
    if (usuarioId === sesion.usuarioId) {
      throw new BadRequestException('Ya estás en tu cuenta');
    }
    const [administrador, usuario] = await Promise.all([
      this.administradorVigente(sesion.usuarioId),
      this.prisma.usuario.findUnique({ where: { id: usuarioId }, include: incluirPermisos }),
    ]);
    if (administrador === null) {
      await this.sesiones.cerrar(sesion);
      throw new UnauthorizedException('Sesión no válida');
    }
    if (usuario === null) {
      throw new NotFoundException('El usuario no existe');
    }
    if (!usuario.activo) {
      throw new BadRequestException('La cuenta está inactiva. Actívala para poder ingresar.');
    }
    await this.auditoria.registrar({
      accion: 'ACCESO_MAESTRO',
      entidad: 'usuario',
      entidadId: usuario.id,
      usuarioId: administrador.id,
      cliente,
      detalle: { usuario: usuario.usuario, nombreCompleto: usuario.nombreCompleto },
    });
    const resultado = await this.abrirSesion(usuario, {
      id: administrador.id,
      usuario: administrador.usuario,
      nombreCompleto: administrador.nombreCompleto,
    });
    await this.sesiones.cerrar(sesion);
    return resultado;
  }

  async volver(sesion: SesionActiva, cliente: DatosCliente): Promise<ResultadoInicioSesion> {
    if (sesion.administrador === null) {
      throw new BadRequestException('Ya estás en tu cuenta');
    }
    const administrador = await this.administradorVigente(sesion.administrador.id);
    await this.registrarFinDeAccesoMaestro(sesion, sesion.administrador.id, cliente);
    await this.sesiones.cerrar(sesion);
    if (administrador === null) {
      throw new UnauthorizedException('Tu cuenta ya no es de Administrador. Vuelve a iniciar sesión.');
    }
    return this.abrirSesion(administrador, null);
  }

  private async administradorVigente(id: string): Promise<UsuarioConPermisos | null> {
    const usuario = await this.prisma.usuario.findUnique({ where: { id }, include: incluirPermisos });
    return usuario !== null && usuario.activo && usuario.moduloLegajos && usuario.rol.nombre === ROL_ADMINISTRADOR ? usuario : null;
  }

  private async registrarFinDeAccesoMaestro(sesion: SesionActiva, administradorId: string, cliente: DatosCliente): Promise<void> {
    await this.auditoria.registrar({
      accion: 'ACCESO_MAESTRO_FIN',
      entidad: 'usuario',
      entidadId: sesion.usuarioId,
      usuarioId: administradorId,
      cliente,
    });
  }

  private async abrirSesion(usuario: UsuarioConPermisos, administrador: AdministradorIngresado | null): Promise<ResultadoInicioSesion> {
    const permisos = this.permisosDe(usuario);
    const sesion = await this.sesiones.crear({
      usuarioId: usuario.id,
      rol: usuario.rol.nombre,
      permisos,
      debeCambiarClave: administrador === null && usuario.debeCambiarClave,
      moduloLegajos: usuario.moduloLegajos,
      moduloArchivo: usuario.moduloArchivo,
      trabajadorId: usuario.moduloArchivo ? usuario.trabajadorId : null,
      rolArchivo: usuario.moduloArchivo ? usuario.rolArchivo : null,
      archivoPuedeSubir: usuario.moduloArchivo && usuario.archivoPuedeSubir,
      areasArchivo:
        usuario.moduloArchivo && usuario.rolArchivo !== null && ROLES_ARCHIVO_CON_AREAS.includes(usuario.rolArchivo)
          ? await areasConDependientes(this.prisma, usuario.areasArchivo.map((item) => item.areaId))
          : [],
      unidadPropia: usuario.moduloArchivo && usuario.rolArchivo === 'TRABAJADOR' ? await this.unidadPropia(usuario.trabajadorId) : null,
      administrador,
    });
    return { sesion, usuario: this.aUsuarioSesion(usuario, permisos, administrador) };
  }

  async perfil(sesion: SesionActiva): Promise<SessionUserDto> {
    const usuario = await this.prisma.usuario.findUnique({ where: { id: sesion.usuarioId }, include: incluirPermisos });
    if (usuario === null || !usuario.activo) {
      await this.sesiones.cerrar(sesion);
      throw new UnauthorizedException('Sesión no válida');
    }
    return this.aUsuarioSesion(usuario, this.permisosDe(usuario), sesion.administrador);
  }

  async cerrarSesion(sesion: SesionActiva, cliente: DatosCliente): Promise<void> {
    await this.sesiones.cerrar(sesion);
    if (sesion.administrador !== null) {
      await this.registrarFinDeAccesoMaestro(sesion, sesion.administrador.id, cliente);
      return;
    }
    await this.auditoria.registrar({
      accion: 'LOGOUT',
      entidad: 'usuario',
      entidadId: sesion.usuarioId,
      usuarioId: sesion.usuarioId,
      cliente,
    });
  }

  async cambiarClave(sesion: SesionActiva, datos: ChangePasswordDto, cliente: DatosCliente): Promise<SessionUserDto> {
    if (sesion.administrador !== null) {
      throw new ForbiddenException('No puedes cambiar la contraseña desde la cuenta de otro usuario');
    }
    const permitido = await this.limite.consumir(`clave:${sesion.usuarioId}`, 5, 15 * 60);
    if (!permitido) {
      throw new HttpException('Demasiados intentos. Espera 15 minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const usuario = await this.prisma.usuario.findUnique({ where: { id: sesion.usuarioId }, include: incluirPermisos });
    if (usuario === null || !usuario.activo) {
      await this.sesiones.cerrar(sesion);
      throw new UnauthorizedException('Sesión no válida');
    }

    const actualValida = await argon2.verify(usuario.claveHash, datos.claveActual);
    if (!actualValida) {
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    if (datos.claveNueva === datos.claveActual) {
      throw new BadRequestException('La nueva contraseña debe ser distinta de la actual');
    }

    const claveHash = await argon2.hash(datos.claveNueva, { type: argon2.argon2id });
    const actualizado = await this.prisma.$transaction(async (transaccion) => {
      const resultado = await transaccion.usuario.update({
        where: { id: usuario.id },
        data: { claveHash, debeCambiarClave: false },
        include: incluirPermisos,
      });
      await this.auditoria.registrar(
        { accion: 'CLAVE_CAMBIAR', entidad: 'usuario', entidadId: usuario.id, usuarioId: usuario.id, cliente },
        transaccion,
      );
      return resultado;
    });

    await this.sesiones.cerrarTodasDeUsuario(usuario.id, sesion.sid);
    await this.sesiones.actualizar({ ...sesion, debeCambiarClave: false });
    return this.aUsuarioSesion(actualizado, this.permisosDe(actualizado), null);
  }

  async confirmarClave(sesion: SesionActiva, clave: string, cliente: DatosCliente): Promise<void> {
    if (sesion.administrador !== null) {
      throw new ForbiddenException('Esta acción pide la contraseña del usuario. Vuelve a tu cuenta para hacerla.');
    }
    const permitido = await this.limite.consumir(`confirmar:${sesion.usuarioId}`, 5, 15 * 60);
    if (!permitido) {
      throw new HttpException('Demasiados intentos con la contraseña. Espera 15 minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const usuario = await this.prisma.usuario.findUnique({ where: { id: sesion.usuarioId }, select: { activo: true, claveHash: true } });
    if (usuario === null || !usuario.activo) {
      await this.sesiones.cerrar(sesion);
      throw new UnauthorizedException('Sesión no válida');
    }
    if (!(await argon2.verify(usuario.claveHash, clave))) {
      await this.auditoria.registrar({
        accion: 'CLAVE_CONFIRMAR_FALLIDA',
        entidad: 'usuario',
        entidadId: sesion.usuarioId,
        usuarioId: sesion.usuarioId,
        cliente,
      });
      throw new BadRequestException('La contraseña no es correcta');
    }
  }

  private async registrarIntentoFallido(usuarioId: string, ahora: Date, cliente: DatosCliente): Promise<boolean> {
    return this.prisma.$transaction(async (transaccion) => {
      const { intentosFallidos } = await transaccion.usuario.update({
        where: { id: usuarioId },
        data: { intentosFallidos: { increment: 1 } },
        select: { intentosFallidos: true },
      });
      const bloquear = intentosFallidos >= MAXIMO_INTENTOS_FALLIDOS;
      if (bloquear) {
        await transaccion.usuario.update({
          where: { id: usuarioId },
          data: { intentosFallidos: 0, bloqueadoHasta: new Date(ahora.getTime() + MINUTOS_DE_BLOQUEO * 60000) },
        });
      }
      await this.auditoria.registrar(
        {
          accion: 'LOGIN_FALLIDO',
          entidad: 'usuario',
          entidadId: usuarioId,
          usuarioId,
          cliente,
          detalle: { motivo: 'clave_incorrecta', cuentaBloqueada: bloquear },
        },
        transaccion,
      );
      return bloquear;
    });
  }

  private async unidadPropia(trabajadorId: string | null): Promise<number | null> {
    if (trabajadorId === null) {
      return null;
    }
    const trabajador = await this.prisma.trabajador.findUnique({
      where: { id: trabajadorId },
      select: { areaInternaId: true, vinculos: { where: { actual: true }, take: 1, select: { areaId: true } } },
    });
    return trabajador?.areaInternaId ?? trabajador?.vinculos[0]?.areaId ?? null;
  }

  private permisosDe(usuario: UsuarioConPermisos): string[] {
    const permisos = new Set(usuario.moduloLegajos ? usuario.rol.permisos.map((permiso) => permiso.permisoCodigo) : []);
    if (usuario.moduloArchivo && usuario.rolArchivo === 'ADMINISTRADOR') {
      permisos.add(PERMISO_ARCHIVO_VER);
      permisos.add(PERMISO_ARCHIVO_GESTIONAR);
    }
    return [...permisos].sort();
  }

  private aUsuarioSesion(usuario: UsuarioConPermisos, permisos: string[], administrador: AdministradorIngresado | null): SessionUserDto {
    return {
      id: usuario.id,
      usuario: usuario.usuario,
      nombreCompleto: usuario.nombreCompleto,
      correo: usuario.correo,
      rol: usuario.rol.nombre,
      permisos,
      debeCambiarClave: administrador === null && usuario.debeCambiarClave,
      administrador: administrador?.nombreCompleto ?? null,
      ultimoAcceso: usuario.ultimoAcceso === null ? null : usuario.ultimoAcceso.toISOString(),
      moduloLegajos: usuario.moduloLegajos,
      moduloArchivo: usuario.moduloArchivo,
      trabajadorId: usuario.moduloArchivo ? usuario.trabajadorId : null,
    };
  }
}
