CREATE TYPE "RolArchivo" AS ENUM ('TRABAJADOR', 'JEFE_AREA', 'GESTOR');

ALTER TABLE "usuario" ADD COLUMN "rol_archivo" "RolArchivo";

UPDATE "usuario" u
SET "rol_archivo" = CASE
    WHEN EXISTS (SELECT 1 FROM "usuario_area_archivo" a WHERE a."usuario_id" = u."id") THEN 'JEFE_AREA'::"RolArchivo"
    ELSE 'TRABAJADOR'::"RolArchivo"
END
WHERE u."modulo_archivo";

ALTER TABLE "usuario" DROP CONSTRAINT "ck_usuario_gestionar_implica_ver";
ALTER TABLE "usuario" DROP CONSTRAINT "ck_usuario_algun_modulo";

ALTER TABLE "usuario"
    DROP COLUMN "archivo_ver_todo",
    DROP COLUMN "archivo_gestionar_todo";

ALTER TABLE "usuario"
    ADD CONSTRAINT "ck_usuario_algun_modulo" CHECK ("modulo_legajos" OR "modulo_archivo"),
    ADD CONSTRAINT "ck_usuario_rol_archivo" CHECK ("modulo_archivo" = ("rol_archivo" IS NOT NULL));
