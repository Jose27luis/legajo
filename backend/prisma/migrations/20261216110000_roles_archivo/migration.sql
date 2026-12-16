ALTER TYPE "RolArchivo" RENAME TO "RolArchivo_anterior";

CREATE TYPE "RolArchivo" AS ENUM ('ADMINISTRADOR', 'RESPONSABLE_OFICINA', 'RESPONSABLE_AREA', 'OPERADOR', 'TRABAJADOR', 'CONSULTOR');

ALTER TABLE "usuario" DROP CONSTRAINT "ck_usuario_rol_archivo";

ALTER TABLE "usuario"
    ALTER COLUMN "rol_archivo" TYPE "RolArchivo" USING (
        CASE "rol_archivo"::text
            WHEN 'GESTOR' THEN 'ADMINISTRADOR'
            WHEN 'JEFE_AREA' THEN 'RESPONSABLE_AREA'
            ELSE "rol_archivo"::text
        END
    )::"RolArchivo";

DROP TYPE "RolArchivo_anterior";

ALTER TABLE "usuario" ADD COLUMN "archivo_puede_subir" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "usuario"
    ADD CONSTRAINT "ck_usuario_rol_archivo" CHECK ("modulo_archivo" = ("rol_archivo" IS NOT NULL)),
    ADD CONSTRAINT "ck_usuario_puede_subir_operador" CHECK (NOT "archivo_puede_subir" OR "rol_archivo" = 'OPERADOR');

ALTER TABLE "archivo_documento" ADD COLUMN "reservado" BOOLEAN NOT NULL DEFAULT false;
