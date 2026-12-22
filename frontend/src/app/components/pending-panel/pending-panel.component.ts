import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { EstadoDocumento } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { BackupsService } from '../../services/backups.service';
import { BatchesService } from '../../services/batches.service';
import { ReportsService } from '../../services/reports.service';
import { FILTROS_VACIOS, SearchService } from '../../services/search.service';
import { SkeletonComponent } from '../skeleton/skeleton.component';

const LIMITE_SIN_COPIA_MS = 36 * 60 * 60 * 1000;
const DIAS_POR_VENCER = 60;

interface Pendiente {
  clave: string;
  cantidad: number | null;
  titulo: string;
  nota: string;
  ruta: string[];
  parametros: Record<string, string>;
  urgente: boolean;
}

@Component({
  selector: 'app-pending-panel',
  imports: [RouterLink, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pending-panel.component.html',
  styleUrl: './pending-panel.component.css',
})
export class PendingPanelComponent {
  private readonly sesion = inject(SessionService);
  private readonly copias = inject(BackupsService);
  private readonly lotes = inject(BatchesService);
  private readonly reportes = inject(ReportsService);
  private readonly busqueda = inject(SearchService);

  private readonly fuentes: readonly (() => Promise<Pendiente[]>)[] = [
    ...(this.sesion.tiene('backup.gestionar') ? [() => this.respaldo()] : []),
    ...(this.sesion.tiene('personal.ver') && this.sesion.tiene('documentos.ver')
      ? [
          () => this.documentos('ERROR', 'PDF con error', 'No se pudieron procesar', true),
          () => this.documentos('SIN_ARCHIVO', 'Registros sin PDF', 'Falta adjuntar el archivo', false),
        ]
      : []),
    ...(this.sesion.tiene('carga_masiva.usar') ? [() => this.cargas()] : []),
    ...(this.sesion.tiene('reportes.ver') ? [() => this.vencimientos()] : []),
  ];

  protected readonly visible = this.fuentes.length > 0;
  protected readonly carga = resource({
    loader: async () => {
      const resultados = await Promise.allSettled(this.fuentes.map((fuente) => fuente()));
      return {
        pendientes: resultados
          .flatMap((resultado) => (resultado.status === 'fulfilled' ? resultado.value : []))
          .sort((a, b) => Number(b.urgente) - Number(a.urgente)),
        incompleta: resultados.some((resultado) => resultado.status === 'rejected'),
      };
    },
  });
  protected readonly datos = computed(() => (this.carga.hasValue() ? this.carga.value() : null));

  recargar(): void {
    this.carga.reload();
  }

  private async respaldo(): Promise<Pendiente[]> {
    const estado = await this.copias.estado();
    const correcta = estado.ultimaCorrecta === null ? 0 : Date.parse(estado.ultimaCorrecta.inicio);
    let nota: string | null = null;
    if (!estado.configurado) {
      nota = 'No están configuradas en el servidor';
    } else if (estado.ultima?.estado === 'ERROR') {
      nota = 'La última copia falló';
    } else if (!estado.pendiente && Date.now() - correcta > LIMITE_SIN_COPIA_MS) {
      nota = 'Sin una copia correcta en las últimas 36 horas';
    }
    return nota === null
      ? []
      : [{ clave: 'respaldo', cantidad: null, titulo: 'Copias de seguridad', nota, ruta: ['/backups'], parametros: {}, urgente: true }];
  }

  private async documentos(estado: EstadoDocumento, titulo: string, nota: string, urgente: boolean): Promise<Pendiente[]> {
    const { documentos } = await this.busqueda.avanzada({ ...FILTROS_VACIOS, estadoDocumento: estado }, 1);
    return documentos.total === 0
      ? []
      : [{ clave: estado, cantidad: documentos.total, titulo, nota, ruta: ['/search'], parametros: { estadoDocumento: estado }, urgente }];
  }

  private async cargas(): Promise<Pendiente[]> {
    const abiertos = (await this.lotes.listar()).filter((lote) => lote.estado === 'EN_BANDEJA');
    const cantidad = abiertos.reduce((suma, lote) => suma + lote.pendientes + lote.conError, 0);
    if (cantidad === 0) {
      return [];
    }
    return [
      {
        clave: 'cargas',
        cantidad,
        titulo: 'PDF por clasificar',
        nota: abiertos.length === 1 ? 'En una carga masiva' : `En ${abiertos.length} cargas masivas`,
        ruta: abiertos.length === 1 ? ['/bulk-upload', abiertos[0].id] : ['/bulk-upload'],
        parametros: {},
        urgente: false,
      },
    ];
  }

  private async vencimientos(): Promise<Pendiente[]> {
    const { vencidos, porVencer } = await this.reportes.vencimientos({ dias: DIAS_POR_VENCER, areaId: null, tipoDocumentoId: null });
    const base = { ruta: ['/alerts'], parametros: {} };
    return [
      { ...base, clave: 'vencidos', cantidad: vencidos, titulo: 'Documentos vencidos', nota: 'Pasó su fecha de vencimiento', urgente: true },
      {
        ...base,
        clave: 'por-vencer',
        cantidad: porVencer,
        titulo: 'Documentos por vencer',
        nota: `En los próximos ${DIAS_POR_VENCER} días`,
        urgente: false,
      },
    ].filter((pendiente) => pendiente.cantidad > 0);
  }
}
