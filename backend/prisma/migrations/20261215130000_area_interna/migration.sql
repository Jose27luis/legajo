ALTER TABLE "trabajador" ADD COLUMN "area_interna_id" INTEGER;

ALTER TABLE "trabajador"
    ADD CONSTRAINT "trabajador_area_interna_id_fkey" FOREIGN KEY ("area_interna_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ix_trabajador_area_interna" ON "trabajador"("area_interna_id");

CREATE FUNCTION fn_vinculo_area_interna() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.actual THEN
        UPDATE trabajador t
        SET area_interna_id = NULL
        WHERE t.id = NEW.trabajador_id
          AND t.area_interna_id IS NOT NULL
          AND NOT EXISTS (
              WITH RECURSIVE superiores AS (
                  SELECT a.id, a.padre_id FROM area a WHERE a.id = t.area_interna_id
                  UNION
                  SELECT p.id, p.padre_id FROM area p JOIN superiores s ON p.id = s.padre_id
              )
              SELECT 1 FROM superiores WHERE superiores.padre_id = NEW.area_id
          );
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER tg_vinculo_area_interna
    AFTER INSERT OR UPDATE OF area_id, actual ON vinculo
    FOR EACH ROW EXECUTE FUNCTION fn_vinculo_area_interna();
