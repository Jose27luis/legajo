import { stat } from 'node:fs/promises';
import { argumentosGhostscript, ejecutar, hashArchivo } from './pdf-tools';

const UMBRAL_OPTIMIZACION = 0.95;

export class FalloDefinitivo extends Error {}

export interface OpcionesOptimizacion {
  ppp: number;
  grises: boolean;
}

export interface PdfPreparado {
  final: string;
  paginas: number;
  tamanoFinal: number;
  hashFinal: string;
  optimizado: boolean;
}

export async function prepararPdf(original: string, trabajo: string, opciones: OpcionesOptimizacion): Promise<PdfPreparado> {
  const revision = await ejecutar('qpdf', ['--check', original]);
  if (revision.codigo === 2) {
    throw new FalloDefinitivo('El PDF está dañado y no se puede abrir');
  }

  let fuente = original;
  const clave = await ejecutar('qpdf', ['--requires-password', original]);
  if (clave.codigo === 0) {
    throw new FalloDefinitivo('El PDF está protegido con contraseña. Quita la contraseña y súbelo de nuevo.');
  }
  if (clave.codigo === 3) {
    const descifrado = `${trabajo}/descifrado.pdf`;
    const resultado = await ejecutar('qpdf', ['--decrypt', original, descifrado]);
    if (resultado.codigo !== 0 && resultado.codigo !== 3) {
      throw new FalloDefinitivo('No se pudieron quitar las restricciones del PDF');
    }
    fuente = descifrado;
  }

  const optimizado = `${trabajo}/optimizado.pdf`;
  const ghostscript = await ejecutar('gs', argumentosGhostscript(fuente, optimizado, opciones.ppp, opciones.grises));
  if (ghostscript.codigo !== 0) {
    throw new Error(`Ghostscript terminó con código ${ghostscript.codigo}`);
  }
  const tamanoOptimizado = (await stat(optimizado)).size;
  const usarOptimizado = tamanoOptimizado > 0 && tamanoOptimizado < (await stat(fuente)).size * UMBRAL_OPTIMIZACION;

  const final = `${trabajo}/final.pdf`;
  const linealizado = await ejecutar('qpdf', ['--linearize', '--object-streams=generate', usarOptimizado ? optimizado : fuente, final]);
  if (linealizado.codigo !== 0 && linealizado.codigo !== 3) {
    throw new Error(`qpdf terminó con código ${linealizado.codigo}`);
  }
  const paginas = Number((await ejecutar('qpdf', ['--show-npages', final])).salida.trim());
  if (!Number.isInteger(paginas) || paginas < 1) {
    throw new FalloDefinitivo('El PDF no tiene páginas legibles');
  }
  return { final, paginas, tamanoFinal: (await stat(final)).size, hashFinal: await hashArchivo(final), optimizado: usarOptimizado };
}
