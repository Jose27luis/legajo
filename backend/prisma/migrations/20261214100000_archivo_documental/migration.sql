CREATE TYPE "CategoriaArchivo" AS ENUM ('RESOLUCION', 'INFORME', 'MEMORANDO', 'OFICIO', 'ACTA', 'OTRO');
CREATE TYPE "ProcedenciaArchivo" AS ENUM ('EMITIDO', 'RECIBIDO');
CREATE TYPE "ClaseArchivo" AS ENUM ('NORMAL', 'REQUERIMIENTO');
CREATE TYPE "TipoResolucion" AS ENUM ('RAR', 'RDR');

ALTER TABLE "usuario"
    ADD COLUMN "trabajador_id" UUID,
    ADD COLUMN "modulo_legajos" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "modulo_archivo" BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT "ck_usuario_archivo_trabajador" CHECK (NOT "modulo_archivo" OR "trabajador_id" IS NOT NULL),
    ADD CONSTRAINT "ck_usuario_algun_modulo" CHECK ("modulo_legajos" OR "modulo_archivo");

CREATE UNIQUE INDEX "usuario_trabajador_id_key" ON "usuario"("trabajador_id");

ALTER TABLE "usuario" ADD CONSTRAINT "usuario_trabajador_id_fkey" FOREIGN KEY ("trabajador_id") REFERENCES "trabajador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "usuario_area_archivo" (
    "usuario_id" UUID NOT NULL,
    "area_id" INTEGER NOT NULL,

    CONSTRAINT "usuario_area_archivo_pkey" PRIMARY KEY ("usuario_id", "area_id")
);

CREATE INDEX "ix_usuario_area_archivo_area" ON "usuario_area_archivo"("area_id");

ALTER TABLE "usuario_area_archivo" ADD CONSTRAINT "usuario_area_archivo_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "usuario_area_archivo" ADD CONSTRAINT "usuario_area_archivo_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "archivo_documento" (
    "id" UUID NOT NULL,
    "trabajador_id" UUID NOT NULL,
    "categoria" "CategoriaArchivo" NOT NULL,
    "procedencia" "ProcedenciaArchivo" NOT NULL,
    "clase" "ClaseArchivo",
    "numero" VARCHAR(60) NOT NULL,
    "fecha_emision" DATE NOT NULL,
    "asunto" VARCHAR(300) NOT NULL,
    "referencia" VARCHAR(300),
    "remitente" VARCHAR(200) NOT NULL,
    "destinatario" VARCHAR(200) NOT NULL,
    "meta" VARCHAR(20),
    "monto" DECIMAL(12,2),
    "tipo_resolucion" "TipoResolucion",
    "observaciones" VARCHAR(500),
    "entregado_en" TIMESTAMPTZ(3),
    "archivado_en" TIMESTAMPTZ(3),
    "en_legajo_en" TIMESTAMPTZ(3),
    "estado" "EstadoDocumento" NOT NULL DEFAULT 'PROCESANDO',
    "detalle_error" VARCHAR(300),
    "motivo_anulacion" VARCHAR(500),
    "subida_pendiente" VARCHAR(64),
    "archivo_actual_id" UUID,
    "creado_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modificado_por" UUID,
    "modificado_en" TIMESTAMPTZ(3),
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "archivo_documento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_archivo_clase" CHECK (("categoria" IN ('INFORME', 'MEMORANDO')) = ("clase" IS NOT NULL)),
    CONSTRAINT "ck_archivo_requerimiento" CHECK (
        ("clase" = 'REQUERIMIENTO' AND "meta" IS NOT NULL AND "monto" IS NOT NULL AND "monto" >= 0)
        OR ("clase" IS DISTINCT FROM 'REQUERIMIENTO' AND "meta" IS NULL AND "monto" IS NULL)
    ),
    CONSTRAINT "ck_archivo_resolucion" CHECK (("categoria" = 'RESOLUCION') = ("tipo_resolucion" IS NOT NULL)),
    CONSTRAINT "ck_archivo_seguimiento" CHECK (
        "categoria" = 'RESOLUCION' OR ("entregado_en" IS NULL AND "archivado_en" IS NULL AND "en_legajo_en" IS NULL)
    )
);

CREATE UNIQUE INDEX "archivo_documento_archivo_actual_id_key" ON "archivo_documento"("archivo_actual_id");
CREATE INDEX "ix_archivo_documento_trabajador" ON "archivo_documento"("trabajador_id", "categoria", "fecha_emision");
CREATE INDEX "ix_archivo_documento_estado" ON "archivo_documento"("estado");

CREATE TABLE "archivo_documento_pdf" (
    "id" UUID NOT NULL,
    "archivo_documento_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "ruta" VARCHAR(200) NOT NULL,
    "nombre_original" VARCHAR(200) NOT NULL,
    "tamano_original" BIGINT NOT NULL,
    "tamano_final" BIGINT NOT NULL,
    "hash_original" CHAR(64) NOT NULL,
    "hash_final" CHAR(64) NOT NULL,
    "paginas" INTEGER NOT NULL,
    "optimizado" BOOLEAN NOT NULL,
    "subido_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archivo_documento_pdf_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ux_archivo_documento_pdf_version" ON "archivo_documento_pdf"("archivo_documento_id", "version");
CREATE INDEX "ix_archivo_documento_pdf_hash" ON "archivo_documento_pdf"("hash_original");

CREATE TABLE "archivo_notificacion" (
    "archivo_documento_id" UUID NOT NULL,
    "area_id" INTEGER NOT NULL,
    "notificada_en" TIMESTAMPTZ(3),

    CONSTRAINT "archivo_notificacion_pkey" PRIMARY KEY ("archivo_documento_id", "area_id")
);

ALTER TABLE "archivo_documento" ADD CONSTRAINT "archivo_documento_trabajador_id_fkey" FOREIGN KEY ("trabajador_id") REFERENCES "trabajador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archivo_documento" ADD CONSTRAINT "archivo_documento_creado_por_fkey" FOREIGN KEY ("creado_por") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archivo_documento" ADD CONSTRAINT "archivo_documento_modificado_por_fkey" FOREIGN KEY ("modificado_por") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archivo_documento" ADD CONSTRAINT "archivo_documento_archivo_actual_id_fkey" FOREIGN KEY ("archivo_actual_id") REFERENCES "archivo_documento_pdf"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archivo_documento_pdf" ADD CONSTRAINT "archivo_documento_pdf_archivo_documento_id_fkey" FOREIGN KEY ("archivo_documento_id") REFERENCES "archivo_documento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archivo_documento_pdf" ADD CONSTRAINT "archivo_documento_pdf_subido_por_fkey" FOREIGN KEY ("subido_por") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archivo_notificacion" ADD CONSTRAINT "archivo_notificacion_archivo_documento_id_fkey" FOREIGN KEY ("archivo_documento_id") REFERENCES "archivo_documento"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "archivo_notificacion" ADD CONSTRAINT "archivo_notificacion_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
