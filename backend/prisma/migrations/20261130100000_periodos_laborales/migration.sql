CREATE TABLE "periodo_laboral" (
    "id" UUID NOT NULL,
    "documento_id" UUID NOT NULL,
    "orden" INTEGER NOT NULL,
    "cargo" VARCHAR(220),
    "lugar" VARCHAR(250),
    "inicio" DATE,
    "fin" DATE,

    CONSTRAINT "periodo_laboral_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_periodo_laboral_orden" CHECK ("orden" >= 1),
    CONSTRAINT "ck_periodo_laboral_fechas" CHECK ("inicio" IS NULL OR "fin" IS NULL OR "fin" >= "inicio")
);

CREATE UNIQUE INDEX "ux_periodo_laboral_orden" ON "periodo_laboral"("documento_id", "orden");

ALTER TABLE "periodo_laboral" ADD CONSTRAINT "periodo_laboral_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "periodo_laboral" ("id", "documento_id", "orden", "cargo", "lugar", "inicio", "fin")
SELECT
    gen_random_uuid(),
    d."id",
    1,
    NULLIF(btrim(d."datos"->>'cargo'), ''),
    d."emisor",
    NULLIF(d."datos"->>'inicio', '')::date,
    NULLIF(d."datos"->>'fin', '')::date
FROM "documento" d
JOIN "tipo_documento" t ON t."id" = d."tipo_documento_id"
WHERE t."codigo" IN ('0401', '0402', '0403')
  AND (
    NULLIF(btrim(d."datos"->>'cargo'), '') IS NOT NULL
    OR NULLIF(d."datos"->>'inicio', '') IS NOT NULL
    OR NULLIF(d."datos"->>'fin', '') IS NOT NULL
  );

UPDATE "documento" d
SET "datos" = d."datos" - 'cargo' - 'inicio' - 'fin'
FROM "tipo_documento" t
WHERE t."id" = d."tipo_documento_id"
  AND t."codigo" IN ('0401', '0402', '0403');
