import { inject } from '@angular/core';
import type { Routes } from '@angular/router';
import {
  archivoGuard,
  autenticadoGuard,
  claveAlDiaGuard,
  invitadoGuard,
  legajosGuard,
  permisoGuard,
  seccionCanonicaGuard,
} from './core/guards';
import { SessionService } from './core/session.service';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Iniciar sesión - Legajos de Personal',
    canMatch: [invitadoGuard],
    loadComponent: () => import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'change-password',
    title: 'Crea tu contraseña - Legajos de Personal',
    canMatch: [autenticadoGuard],
    loadComponent: () => import('./pages/change-password/change-password.component').then((m) => m.ChangePasswordComponent),
  },
  {
    path: '',
    canMatch: [autenticadoGuard, claveAlDiaGuard],
    loadComponent: () => import('./components/layout/layout.component').then((m) => m.LayoutComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Inicio - Legajos de Personal',
        canMatch: [legajosGuard],
        loadComponent: () => import('./pages/home/home.component').then((m) => m.HomeComponent),
      },
      {
        path: 'my-archive',
        canMatch: [archivoGuard],
        redirectTo: () => {
          const propio = inject(SessionService).miArchivo();
          return propio === null ? '/archive' : `/archive/${propio}`;
        },
      },
      {
        path: 'archive',
        title: 'Archivo documental - Legajos de Personal',
        canMatch: [archivoGuard],
        loadComponent: () => import('./pages/archive/archive-workers.component').then((m) => m.ArchiveWorkersComponent),
      },
      {
        path: 'archive/:trabajadorId',
        title: 'Archivo Documental del Trabajador - Legajos de Personal',
        canMatch: [archivoGuard],
        loadComponent: () => import('./pages/archive/archive.component').then((m) => m.ArchiveComponent),
      },
      {
        path: 'workers',
        title: 'Personal - Legajos de Personal',
        canMatch: [permisoGuard('personal.ver')],
        loadComponent: () => import('./pages/workers/workers.component').then((m) => m.WorkersComponent),
      },
      {
        path: 'legajos',
        title: 'Legajos digitales - Legajos de Personal',
        canMatch: [permisoGuard('personal.ver')],
        loadComponent: () => import('./pages/legajos/legajos.component').then((m) => m.LegajosComponent),
      },
      {
        path: 'import',
        title: 'Importar trabajadores - Legajos de Personal',
        canMatch: [permisoGuard('personal.editar')],
        loadComponent: () => import('./pages/import/import.component').then((m) => m.ImportComponent),
      },
      {
        path: 'alerts',
        title: 'Alertas de vencimiento - Legajos de Personal',
        canMatch: [permisoGuard('reportes.ver')],
        loadComponent: () => import('./pages/alerts/alerts.component').then((m) => m.AlertsComponent),
      },
      {
        path: 'statistics',
        title: 'Estadísticas del personal - Legajos de Personal',
        canMatch: [permisoGuard('reportes.ver')],
        loadComponent: () => import('./pages/statistics/statistics.component').then((m) => m.StatisticsComponent),
      },
      {
        path: 'permissions',
        title: 'Permisos por sección - Legajos de Personal',
        canMatch: [permisoGuard('usuarios.gestionar')],
        loadComponent: () => import('./pages/permissions/permissions.component').then((m) => m.PermissionsComponent),
      },
      {
        path: 'workers/:id',
        title: 'Legajo del trabajador - Legajos de Personal',
        canMatch: [permisoGuard('personal.ver')],
        loadComponent: () => import('./pages/worker-detail/worker-detail.component').then((m) => m.WorkerDetailComponent),
        children: [
          {
            path: '',
            pathMatch: 'full',
            canMatch: [() => inject(SessionService).tiene('documentos.ver')],
            loadComponent: () => import('./pages/worker-detail/overview/legajo-overview.component').then((m) => m.LegajoOverviewComponent),
          },
          {
            path: '',
            pathMatch: 'full',
            redirectTo: 'sections/1',
          },
          {
            path: 'record',
            redirectTo: 'sections/1',
          },
          {
            path: 'sections/1',
            loadComponent: () => import('./pages/worker-detail/record/worker-record.component').then((m) => m.WorkerRecordComponent),
          },
          {
            path: 'missing',
            canMatch: [permisoGuard('reportes.ver')],
            loadComponent: () => import('./pages/worker-detail/missing/legajo-missing.component').then((m) => m.LegajoMissingComponent),
          },
          {
            path: 'history',
            canMatch: [permisoGuard('auditoria.ver')],
            loadComponent: () => import('./pages/worker-detail/history/legajo-history.component').then((m) => m.LegajoHistoryComponent),
          },
          {
            path: 'sections/:numero',
            canMatch: [permisoGuard('documentos.ver')],
            canActivate: [seccionCanonicaGuard],
            loadComponent: () => import('./pages/worker-detail/section/legajo-section.component').then((m) => m.LegajoSectionComponent),
          },
          {
            path: '**',
            redirectTo: '',
          },
        ],
      },
      {
        path: 'bulk-upload',
        title: 'Carga masiva - Legajos de Personal',
        canMatch: [permisoGuard('carga_masiva.usar')],
        loadComponent: () => import('./pages/batches/batches.component').then((m) => m.BatchesComponent),
      },
      {
        path: 'bulk-upload/:id',
        title: 'Lote de carga - Legajos de Personal',
        canMatch: [permisoGuard('carga_masiva.usar')],
        loadComponent: () => import('./pages/batch-detail/batch-detail.component').then((m) => m.BatchDetailComponent),
      },
      {
        path: 'search',
        title: 'Búsqueda avanzada - Legajos de Personal',
        canMatch: [permisoGuard('personal.ver')],
        loadComponent: () => import('./pages/search/search.component').then((m) => m.SearchComponent),
      },
      {
        path: 'reports',
        title: 'Reportes - Legajos de Personal',
        canMatch: [permisoGuard('reportes.ver')],
        loadComponent: () => import('./pages/reports/reports.component').then((m) => m.ReportsComponent),
        children: [
          {
            path: '',
            pathMatch: 'full',
            redirectTo: 'general',
          },
          {
            path: 'general',
            loadComponent: () => import('./pages/reports/general/general-report.component').then((m) => m.GeneralReportComponent),
          },
          {
            path: 'staff',
            loadComponent: () => import('./pages/reports/staff/staff-report.component').then((m) => m.StaffReportComponent),
          },
          {
            path: 'missing-summary',
            loadComponent: () =>
              import('./pages/reports/missing-summary/missing-summary-report.component').then((m) => m.MissingSummaryReportComponent),
          },
          {
            path: 'missing',
            loadComponent: () => import('./pages/reports/missing/missing-report.component').then((m) => m.MissingReportComponent),
          },
          {
            path: 'expiring',
            loadComponent: () => import('./pages/reports/expiring/expiring-report.component').then((m) => m.ExpiringReportComponent),
          },
          {
            path: 'digitization',
            loadComponent: () =>
              import('./pages/reports/digitization/digitization-report.component').then((m) => m.DigitizationReportComponent),
          },
          {
            path: 'progress',
            loadComponent: () => import('./pages/reports/progress/progress-report.component').then((m) => m.ProgressReportComponent),
          },
          {
            path: '**',
            redirectTo: 'general',
          },
        ],
      },
      {
        path: 'profile',
        title: 'Mi perfil - Legajos de Personal',
        loadComponent: () => import('./pages/profile/profile.component').then((m) => m.ProfileComponent),
      },
      {
        path: 'users',
        title: 'Usuarios - Legajos de Personal',
        canMatch: [permisoGuard('usuarios.gestionar')],
        loadComponent: () => import('./pages/users/users.component').then((m) => m.UsersComponent),
      },
      {
        path: 'areas',
        title: 'Áreas y dependencias - Legajos de Personal',
        canMatch: [permisoGuard('catalogos.gestionar')],
        loadComponent: () => import('./pages/areas/areas.component').then((m) => m.AreasComponent),
      },
      {
        path: 'catalogs',
        title: 'Catálogos - Legajos de Personal',
        canMatch: [permisoGuard('catalogos.gestionar')],
        loadComponent: () => import('./pages/catalogs/catalogs.component').then((m) => m.CatalogsComponent),
      },
      {
        path: 'audit',
        title: 'Auditoría - Legajos de Personal',
        canMatch: [permisoGuard('auditoria.ver')],
        loadComponent: () => import('./pages/audit/audit.component').then((m) => m.AuditComponent),
      },
      {
        path: 'backups',
        title: 'Copias de seguridad - Legajos de Personal',
        canMatch: [permisoGuard('backup.gestionar')],
        loadComponent: () => import('./pages/backups/backups.component').then((m) => m.BackupsComponent),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
