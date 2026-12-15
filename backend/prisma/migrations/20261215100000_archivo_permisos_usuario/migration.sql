ALTER TABLE "usuario"
    ADD COLUMN "archivo_ver_todo" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "archivo_gestionar_todo" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "usuario" DROP CONSTRAINT "ck_usuario_algun_modulo";

ALTER TABLE "usuario"
    ADD CONSTRAINT "ck_usuario_algun_modulo" CHECK ("modulo_legajos" OR "modulo_archivo" OR "archivo_ver_todo"),
    ADD CONSTRAINT "ck_usuario_gestionar_implica_ver" CHECK (NOT "archivo_gestionar_todo" OR "archivo_ver_todo");
