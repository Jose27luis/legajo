UPDATE "area" SET "tipo" = 'DIRECCION' WHERE "tipo" = 'DEPENDENCIA' AND upper("nombre") ~ '^DIRECCI';
UPDATE "area" SET "tipo" = 'OFICINA' WHERE "tipo" = 'DEPENDENCIA' AND upper("nombre") ~ '^OFICINA';
UPDATE "area" SET "tipo" = 'AREA' WHERE "tipo" = 'DEPENDENCIA' AND upper("nombre") ~ '^(ÁREA|AREA|UNIDAD)';
