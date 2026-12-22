import { ApiProperty } from '@nestjs/swagger';

export const TIPOS_PERSONAL = ['ADMINISTRATIVO', 'ASISTENCIAL'] as const;
export const APLICA_A = ['ACTIVO', 'CESADO', 'TODOS'] as const;
export const TIPOS_CAMPO = ['texto', 'fecha', 'numero', 'seleccion', 'parrafo', 'regimen', 'area', 'cargo', 'contrato'] as const;
export const ACCIONES_DOCUMENTO = ['NINGUNA', 'VINCULO', 'MOVIMIENTO', 'CESE'] as const;
export type AccionDocumentoValor = (typeof ACCIONES_DOCUMENTO)[number];
export const TIPOS_AREA = ['DIRECCION', 'OFICINA', 'AREA', 'DEPENDENCIA', 'MICRORED', 'EESS'] as const;
export type TipoAreaValor = (typeof TIPOS_AREA)[number];

export type TipoPersonalValor = (typeof TIPOS_PERSONAL)[number];
export type AplicaAValor = (typeof APLICA_A)[number];

export class SectionFieldDto {
  @ApiProperty()
  clave: string;

  @ApiProperty()
  etiqueta: string;

  @ApiProperty({ enum: TIPOS_CAMPO })
  tipo: (typeof TIPOS_CAMPO)[number];

  @ApiProperty({ type: [String], required: false })
  opciones?: string[];

  @ApiProperty({
    required: false,
    description: 'Opciones que dependen del valor de otro campo: { clave del campo, opciones por valor }',
  })
  dependeDe?: { clave: string; opciones: Record<string, string[]> };

  @ApiProperty({
    required: false,
    description: 'El campo solo se muestra y se exige cuando el campo indicado tiene alguno de esos valores',
  })
  visibleSi?: { clave: string; valores: string[] };

  @ApiProperty({
    enum: TIPOS_AREA,
    isArray: true,
    required: false,
    description: 'En un campo de área, los tipos de área que se pueden elegir',
  })
  tiposArea?: TipoAreaValor[];

  @ApiProperty()
  obligatorio: boolean;
}

export class DocumentFormDto {
  @ApiProperty({ required: false, description: 'Etiqueta del número; si falta, el formulario no lo pide' })
  numero?: string;

  @ApiProperty({ required: false, description: 'Etiqueta de la fecha de emisión; si falta, no se pide' })
  fechaEmision?: string;

  @ApiProperty({ required: false, description: 'Etiqueta del emisor; si falta, no se pide' })
  emisor?: string;

  @ApiProperty({ type: [String], required: false, description: 'Opciones del emisor cuando es una lista' })
  emisorOpciones?: string[];

  @ApiProperty({ required: false, description: 'Etiqueta de la fecha de vencimiento; si falta, no se pide' })
  fechaVencimiento?: string;

  @ApiProperty({ required: false, description: 'Etiqueta del dato automático con el nombre del trabajador; si falta, no se muestra' })
  presentadoPor?: string;

  @ApiProperty({
    required: false,
    description: 'El documento acredita uno o varios períodos laborales; la emisión y el emisor pasan a ser obligatorios',
  })
  periodosLaborales?: boolean;
}

export class DocumentTypeDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  seccionId: number;

  @ApiProperty({ example: '0202' })
  codigo: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  restringido: boolean;

  @ApiProperty()
  requiereNumero: boolean;

  @ApiProperty()
  tieneVencimiento: boolean;

  @ApiProperty()
  activo: boolean;

  @ApiProperty()
  orden: number;

  @ApiProperty({ enum: ACCIONES_DOCUMENTO, description: 'Efecto del documento sobre la ficha del trabajador' })
  accion: AccionDocumentoValor;

  @ApiProperty({ type: [SectionFieldDto], description: 'Campos propios del tipo documental' })
  campos: SectionFieldDto[];

  @ApiProperty({ type: DocumentFormDto, description: 'Campos comunes que pide el formulario de este tipo y sus etiquetas' })
  formulario: DocumentFormDto;
}

export class SectionDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  numero: number;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  carpeta: string;

  @ApiProperty()
  descripcion: string;

  @ApiProperty({ type: [SectionFieldDto] })
  campos: SectionFieldDto[];

  @ApiProperty({ type: [DocumentTypeDto] })
  tipos: DocumentTypeDto[];
}

export class RegimeDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  codigo: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  esLaboral: boolean;

  @ApiProperty()
  activo: boolean;
}

export class AreaDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  nombre: string;

  @ApiProperty({ type: Number, nullable: true })
  padreId: number | null;

  @ApiProperty({ type: String, nullable: true })
  padreNombre: string | null;

  @ApiProperty({ enum: TIPOS_AREA })
  tipo: TipoAreaValor;

  @ApiProperty()
  activo: boolean;

  @ApiProperty({ description: 'Área dentro de una dirección u oficina que ningún vínculo ni movimiento usa; solo se muestra en el archivo documental' })
  interna: boolean;

  @ApiProperty({ description: 'Trabajadores asignados a esta área interna' })
  trabajadoresInternos: number;

  @ApiProperty({ type: () => AreaResponsibleDto, nullable: true, description: 'Trabajador responsable del área, solo informativo' })
  responsable: AreaResponsibleDto | null;
}

export class AreaResponsibleDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  numeroDoc: string;
}

export class InternalAreaWorkerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  numeroDoc: string;

  @ApiProperty({ type: String, nullable: true })
  cargo: string | null;

  @ApiProperty()
  area: string;

  @ApiProperty({ type: Number, nullable: true })
  areaInternaId: number | null;

  @ApiProperty({ type: String, nullable: true })
  areaInterna: string | null;
}

export class PositionDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  nombre: string;

  @ApiProperty()
  activo: boolean;
}

export class RequirementDto {
  @ApiProperty()
  id: number;

  @ApiProperty({ type: DocumentTypeDto })
  tipoDocumento: DocumentTypeDto;

  @ApiProperty({ type: RegimeDto, nullable: true })
  regimen: RegimeDto | null;

  @ApiProperty({ enum: TIPOS_PERSONAL, nullable: true })
  tipoPersonal: TipoPersonalValor | null;

  @ApiProperty({ enum: APLICA_A })
  aplicaA: AplicaAValor;
}
