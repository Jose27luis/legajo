ALTER TABLE "area" ADD COLUMN "responsable_id" UUID;

ALTER TABLE "area"
    ADD CONSTRAINT "area_responsable_id_fkey" FOREIGN KEY ("responsable_id") REFERENCES "trabajador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ix_area_responsable" ON "area"("responsable_id");
