import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENTORNO, type Entorno } from '../environment/environment';
import { PrismaService } from '../prisma/prisma.service';
import { CARPETA_ARCHIVO_DOCUMENTAL, rutaSubida, type TrabajoProcesarArchivo } from '../documents/document-queue';
import { hashArchivo } from '../documents/pdf-tools';
import { FalloDefinitivo, prepararPdf } from '../documents/pdf-pipeline';

@Injectable()
export class ArchiveProcessorService {
  private readonly bitacora = new Logger('ProcesadorArchivo');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async procesar(datos: TrabajoProcesarArchivo): Promise<void> {
    const documento = await this.prisma.archivoDocumento.findUnique({
      where: { id: datos.archivoDocumentoId },
      select: { id: true, trabajadorId: true, estado: true, subidaPendiente: true },
    });
    if (documento === null || documento.estado === 'ANULADO' || documento.subidaPendiente !== datos.subidaId) {
      await this.borrarSubida(datos.subidaId);
      return;
    }
    const original = rutaSubida(this.entorno.DIR_SUBIDAS, datos.subidaId);
    const trabajo = `${original}.trabajo`;
    try {
      await rm(trabajo, { recursive: true, force: true });
      await mkdir(trabajo, { recursive: true });

      const tamanoOriginal = (await stat(original)).size;
      const hashOriginal = await hashArchivo(original);
      const duplicado = await this.prisma.archivoDocumentoPdf.findFirst({
        where: {
          hashOriginal,
          archivoDocumento: { trabajadorId: documento.trabajadorId, estado: { not: 'ANULADO' }, id: { not: documento.id } },
        },
        select: { archivoDocumento: { select: { numero: true } } },
      });
      if (duplicado !== null) {
        throw new FalloDefinitivo(`Este PDF ya está en el archivo como el documento ${duplicado.archivoDocumento.numero}`);
      }

      const preparado = await prepararPdf(original, trabajo, {
        ppp: this.entorno.OPTIMIZAR_PPP,
        grises: this.entorno.OPTIMIZAR_GRISES,
      });

      const anterior = await this.prisma.archivoDocumentoPdf.aggregate({
        where: { archivoDocumentoId: documento.id },
        _max: { version: true },
      });
      const version = (anterior._max.version ?? 0) + 1;
      const carpeta = `${CARPETA_ARCHIVO_DOCUMENTAL}/${documento.trabajadorId}/${documento.id}`;
      const relativa = `${carpeta}/v${version}.pdf`;
      const destino = `${this.entorno.DIR_ARCHIVOS}/${relativa}`;
      await mkdir(`${this.entorno.DIR_ARCHIVOS}/${carpeta}`, { recursive: true });
      await copyFile(preparado.final, `${destino}.tmp`);
      await rename(`${destino}.tmp`, destino);

      const aplicado = await this.prisma.$transaction(async (transaccion) => {
        const vigente = await transaccion.archivoDocumento.findUnique({
          where: { id: documento.id },
          select: { estado: true, subidaPendiente: true },
        });
        if (vigente === null || vigente.estado === 'ANULADO' || vigente.subidaPendiente !== datos.subidaId) {
          return false;
        }
        const pdf = await transaccion.archivoDocumentoPdf.create({
          data: {
            archivoDocumentoId: documento.id,
            version,
            ruta: relativa,
            nombreOriginal: datos.nombreOriginal.slice(0, 200),
            tamanoOriginal: BigInt(tamanoOriginal),
            tamanoFinal: BigInt(preparado.tamanoFinal),
            hashOriginal,
            hashFinal: preparado.hashFinal,
            paginas: preparado.paginas,
            optimizado: preparado.optimizado,
            subidoPorId: datos.usuarioId,
          },
        });
        await transaccion.archivoDocumento.update({
          where: { id: documento.id },
          data: { archivoActualId: pdf.id, estado: 'DISPONIBLE', detalleError: null, subidaPendiente: null },
        });
        return true;
      });
      if (!aplicado) {
        await rm(destino, { force: true });
      }
      await this.borrarSubida(datos.subidaId);
      if (aplicado) {
        this.bitacora.log(`Archivo documental ${documento.id} disponible (v${version}, ${preparado.paginas} folios)`);
      }
    } catch (error: unknown) {
      if (error instanceof FalloDefinitivo) {
        await this.marcarFallo(datos, error.message, true);
        return;
      }
      throw error;
    } finally {
      await rm(trabajo, { recursive: true, force: true });
    }
  }

  async marcarFallo(datos: TrabajoProcesarArchivo, mensaje: string, definitivo: boolean): Promise<void> {
    this.bitacora.warn(`Archivo documental ${datos.archivoDocumentoId}: ${mensaje}`);
    const documento = await this.prisma.archivoDocumento.findUnique({
      where: { id: datos.archivoDocumentoId },
      select: { estado: true, archivoActualId: true, subidaPendiente: true },
    });
    if (documento === null || documento.estado === 'ANULADO' || documento.subidaPendiente !== datos.subidaId) {
      return;
    }
    const conVersionPrevia = documento.archivoActualId !== null;
    await this.prisma.archivoDocumento.update({
      where: { id: datos.archivoDocumentoId },
      data: {
        estado: conVersionPrevia ? 'DISPONIBLE' : 'ERROR',
        detalleError: (conVersionPrevia ? `No se aplicó el reemplazo: ${mensaje}` : mensaje).slice(0, 300),
        subidaPendiente: definitivo ? null : datos.subidaId,
      },
    });
    if (definitivo) {
      await this.borrarSubida(datos.subidaId);
    }
  }

  private async borrarSubida(subidaId: string): Promise<void> {
    const base = rutaSubida(this.entorno.DIR_SUBIDAS, subidaId);
    await Promise.all([
      rm(base, { force: true }),
      rm(`${base}.json`, { force: true }),
      rm(`${base}.trabajo`, { recursive: true, force: true }),
    ]);
  }
}
