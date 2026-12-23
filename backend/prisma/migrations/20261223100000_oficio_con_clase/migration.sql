ALTER TABLE "archivo_documento" DROP CONSTRAINT "ck_archivo_clase";

UPDATE "archivo_documento" SET "clase" = 'NORMAL' WHERE "categoria" = 'OFICIO' AND "clase" IS NULL;

ALTER TABLE "archivo_documento"
    ADD CONSTRAINT "ck_archivo_clase" CHECK (("categoria" IN ('INFORME', 'MEMORANDO', 'OFICIO')) = ("clase" IS NOT NULL));
