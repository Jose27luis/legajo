import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type NombreIcono =
  | 'inicio'
  | 'personal'
  | 'perfil'
  | 'usuarios'
  | 'catalogos'
  | 'carga'
  | 'buscar'
  | 'reportes'
  | 'auditoria'
  | 'historial'
  | 'respaldo'
  | 'legajo'
  | 'alerta'
  | 'estadisticas'
  | 'candado'
  | 'salir'
  | 'menu'
  | 'contraer'
  | 'abajo'
  | 'mas'
  | 'cerrar'
  | 'sol'
  | 'luna'
  | 'calendario'
  | 'importar'
  | 'areas'
  | 'archivo'
  | 'unidad'
  | 'informe';

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icon.component.html',
  styleUrl: './icon.component.css',
})
export class IconComponent {
  readonly nombre = input.required<NombreIcono>();
  readonly tamano = input(20);
}
