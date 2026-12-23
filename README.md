# Sistema de Legajos de Personal

## Descripción

Sistema web del área de Legajos de la Oficina de Personal. Registra a los trabajadores con sus vínculos laborales y digitaliza su legajo personal en 12 secciones.

Incluye subida por partes y carga masiva de PDFs, descarga del legajo en ZIP, acceso restringido a documentos disciplinarios y médicos, auditoría de cada acción y copias de seguridad automáticas.

## Stack

| Capa | Tecnología | Uso |
|---|---|---|
| Frontend | Angular 22 (SPA, componentes standalone, OnPush, signals) | Cada componente en tres archivos: `.ts`, `.html` (`templateUrl`) y `.css` (`styleUrl`) |
| Estilos | CSS por componente + `styles.css` global | Variables CSS para colores y espaciado |
| Formularios | Reactive Forms | Validación tipada |
| Animaciones | Motion (`motion`, API `animate`) + `animate.enter` / `animate.leave` de Angular | Transiciones de pantallas, modales, listas y estados |
| Visor de PDF | pdf.js (`pdfjs-dist`) | Vista en el navegador con carga progresiva por rangos |
| Subida de archivos | tus (`tus-js-client` y `@tus/server`) | Subida por partes y reanudable |
| API | NestJS 11 sobre Node 22 | REST, sesiones, subidas tus, ZIP en streaming, eventos SSE |
| Worker | NestJS 11 (mismo código, otro proceso) | Procesa PDFs, carga masiva, limpieza y backup |
| ORM | Prisma 7 | Esquema y migraciones; los índices especiales y triggers van en SQL dentro de las migraciones |
| Base de datos | PostgreSQL 17 con `pg_trgm` y `unaccent` | Datos y metadatos; los PDF van en disco |
| Colas, sesiones y eventos | Redis 7 + BullMQ | Colas de trabajo, sesiones de usuario y pub/sub de eventos |
| Procesamiento de PDF | Ghostscript y qpdf | Optimización, linealización, validación, conteo de folios y división |
| ZIP | `archiver` | ZIP en streaming, en modo `store` |
| Excel | `exceljs` en modo streaming | Exportación de reportes |
| Contraseñas | argon2id | Hash de contraseñas |
| Backup | `pg_dump` + restic | Copias incrementales, deduplicadas, comprimidas y cifradas |
| Servidor web | nginx | Estáticos, proxy, X-Accel-Redirect y gzip |
| Despliegue | Docker Compose | Instalación en el servidor de la entidad |
| Gestor de paquetes | pnpm (workspace) | `frontend`, `backend` y `compartido` |

## Arquitectura

```mermaid
flowchart LR
    subgraph cliente["Navegador del usuario"]
        UI["Angular 22<br/>componentes .ts + .html + .css"]
        TUS["tus-js-client<br/>subida por partes de 8 MB"]
        PDFJS["pdf.js<br/>visor por rangos"]
        SSE["EventSource<br/>estado de documentos"]
    end

    subgraph servidor["Servidor de la entidad - Docker Compose"]
        NGX["nginx<br/>estáticos, proxy a la API,<br/>X-Accel-Redirect, gzip, TLS"]
        API["api - NestJS<br/>REST, sesiones, tus,<br/>ZIP en streaming, SSE"]
        WRK["worker - NestJS<br/>BullMQ: procesar-documento,<br/>carga-masiva, limpieza, backup"]
        PG[("PostgreSQL 17<br/>datos y metadatos")]
        RDS[("Redis 7<br/>sesiones, colas, pub/sub")]
        SUB[("Volumen subidas<br/>partes tus temporales")]
        ARC[("Volumen archivos<br/>PDF optimizados")]
    end

    REPO[("Repositorio restic<br/>disco secundario y copia remota")]

    UI -->|"HTTPS, cookie de sesión"| NGX
    TUS -->|"partes del archivo"| NGX
    PDFJS -->|"GET con Range"| NGX
    SSE -->|"eventos"| NGX
    NGX -->|"proxy"| API
    NGX -.->|"location interna"| ARC
    API --> PG
    API --> RDS
    API -->|"escribe partes"| SUB
    API -->|"lee para el ZIP"| ARC
    WRK --> RDS
    WRK --> PG
    WRK -->|"lee original"| SUB
    WRK -->|"escribe optimizado"| ARC
    WRK -->|"pg_dump y restic"| REPO

    classDef borde fill:#1f3a5f,stroke:#16283f,color:#ffffff
    classDef proceso fill:#a96a00,stroke:#7d4f00,color:#ffffff
    classDef datos fill:#eef2f6,stroke:#9aa3a9,color:#1a1d21
    class NGX borde
    class API,WRK proceso
    class PG,RDS,SUB,ARC,REPO datos
```

- El worker corre aparte de la API para que Ghostscript no frene las pantallas.
- La sesión va en cookie HttpOnly. Los enlaces de descarga y el visor la envían sin código adicional.
- Los PDF los entrega nginx con X-Accel-Redirect, con soporte de Range para el visor. La API solo valida permisos.
- El ZIP va en modo `store`: los PDF ya llegan optimizados desde la subida.
- Los archivos se guardan por trabajador y documento. Reclasificar un documento no mueve el archivo.
- Lo normal es anular un documento con motivo: queda guardado y se puede consultar. El Administrador puede además eliminarlo de forma definitiva, con motivo y volviendo a escribir su contraseña. Lo mismo se pide para eliminar un archivo de la carga masiva. Tras cinco contraseñas incorrectas, la eliminación se bloquea por 15 minutos. Se borran el documento, sus versiones y el PDF, y solo queda el registro en la auditoría. Las copias de respaldo conservan el PDF hasta que vence su retención.

## Despliegue

```mermaid
flowchart TB
    subgraph host["Servidor de la entidad"]
        subgraph compose["docker compose - proyecto legajos"]
            C_NGX["nginx<br/>único servicio publicado"]
            C_API["api"]
            C_WRK["worker"]
            C_PG["postgres"]
            C_RDS["redis"]
        end
        V_PG[("vol: datos_pg")]
        V_RDS[("vol: datos_redis")]
        V_SUB[("vol: subidas")]
        V_ARC[("vol: archivos")]
        V_WEB[("vol: frontend compilado<br/>solo lectura")]
        V_TLS[("certificados TLS<br/>solo lectura")]
        DISCO2[("Disco secundario<br/>copias restic")]
    end
    REMOTO[("Copia remota<br/>SFTP de la entidad")]

    C_NGX --- V_WEB
    C_NGX --- V_TLS
    C_NGX ---|"solo lectura"| V_ARC
    C_API --- V_SUB
    C_API ---|"solo lectura"| V_ARC
    C_WRK --- V_SUB
    C_WRK --- V_ARC
    C_WRK --- DISCO2
    C_PG --- V_PG
    C_RDS --- V_RDS
    C_NGX --> C_API
    C_API --> C_PG
    C_API --> C_RDS
    C_WRK --> C_PG
    C_WRK --> C_RDS
    C_WRK -->|"restic copy"| REMOTO
```

- Solo nginx publica puertos. PostgreSQL y Redis quedan en la red interna de Compose.
- La imagen de la `api` incluye `qpdf` y `restic`, que usa para la descarga de copias. La del `worker` agrega `ghostscript` y `postgresql-client-17`.
- La API monta el volumen de archivos en solo lectura. Solo el worker escribe ahí.

## Estructura del legajo

Cada trabajador tiene una ficha de datos y 12 secciones de documentos, según el catálogo «Contenido de las secciones del legajo».

```mermaid
flowchart LR
    T["Trabajador"] --> F["Ficha de datos<br/>identificación, contacto,<br/>familiares, vínculos"]
    T --> L["Legajo digital"]
    L --> S01["01 Información personal y familiar"]
    L --> S02["02 Incorporación"]
    L --> S03["03 Formación académica y capacitación"]
    L --> S04["04 Experiencia laboral"]
    L --> S05["05 Movimientos del personal<br/>vacaciones, licencias y permisos"]
    L --> S06["06 Compensaciones"]
    L --> S07["07 Evaluación de desempeño, progresión<br/>en la carrera y desplazamiento"]
    L --> S08["08 Reconocimientos y sanciones disciplinarias"]
    L --> S09["09 Relaciones laborales individuales y colectivas"]
    L --> S10["10 Seguridad y Salud en el Trabajo y bienestar social"]
    L --> S11["11 Desvinculación"]
    L --> S12["12 Otros que considere la entidad"]

    classDef restringida fill:#7a1f1f,stroke:#521414,color:#ffffff
    class S08,S10 restringida
```

En rojo, las secciones restringidas: todos sus tipos se guardan como Restringido o Muy restringido.

### Reglas de clasificación

| Documento | Dónde va |
|---|---|
| Contratos con número (CAS N.° 036-2022) | Tipo 0206 Contrato, con `036-2022` en el campo número |
| Tipo de personal, régimen, cargo, área y fecha de ingreso | Campos de la ficha y del vínculo, no se suben como PDF |
| Ficha de datos del servidor civil | 0101, solo texto: es la ficha de la Sección 01, no se sube como PDF |
| Resoluciones de designación, renovación y del servicio civil de carrera | 02 Incorporación |
| Vacaciones, licencias y permisos | 05 Movimientos del personal |
| Designación, rotación, destaque y encargo | 07 Evaluación de desempeño, progresión en la carrera y desplazamiento |
| Descansos médicos | 10, restringido |
| Constancias y certificados de trabajo | 04 Experiencia laboral |
| Memorandos | Según su finalidad: funciones en la 04, desplazamiento en la 07, felicitación en la 08, término de vínculo en la 11 |

### Catálogo de tipos de documento

Código de cuatro dígitos: sección y tipo. R = restringido, Nº = número obligatorio, V = tiene vencimiento. El administrador puede agregar, desactivar o reordenar tipos. Los tipos del catálogo anterior quedaron inactivos con códigos que empiezan en 9.

**01 Información personal y familiar** (carpeta `01_Informacion_Personal_y_Familiar`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0101 | Ficha de datos del servidor civil (SOLO TEXTO) | | | |
| 0102 | Copia del DNI o documento equivalente | | | Sí |
| 0103 | Declaración jurada o certificado de antecedentes penales | | | |
| 0104 | Declaración jurada o certificado de antecedentes policiales | | | |
| 0105 | Declaración jurada de bienes y rentas, cuando corresponda | | | |
| 0106 | Declaración jurada de no tener impedimentos para designación, según Ley N.º 31419 | | | |
| 0107 | Partida de matrimonio o constancia de unión de hecho | | | |
| 0108 | Información de impedimentos e inhabilitaciones (RNSSC, REDJUM, entre otros) | | | |
| 0109 | Copia del DNI del cónyuge o conviviente | | | |
| 0110 | Copia del DNI de los hijos menores de edad | | | |
| 0111 | Certificado de discapacidad emitido por CONADIS, cuando corresponda | | | |
| 0112 | Otras declaraciones juradas que correspondan | | | |

**02 Incorporación** (carpeta `02_Incorporacion`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0201 | Resultado final del proceso de selección donde el servidor resultó ganador | | | |
| 0202 | Informe de Recursos Humanos que verifica el cumplimiento de los requisitos del puesto, cuando corresponda | | | |
| 0203 | Resolución administrativa de designación | | | |
| 0204 | Resolución administrativa de renovación | | | |
| 0205 | Resolución administrativa del servicio civil de carrera | | | |
| 0206 | Contrato | | | |
| 0207 | Adenda | | | |
| 0208 | Registro de inducción general y específica | | | |
| 0209 | Cargo de entrega del perfil del puesto y funciones | | | |
| 0210 | Cargo de entrega del reglamento interno de servidores civiles | | | |
| 0211 | Cargo de entrega del código de conducta y ética | | | |
| 0212 | Otros documentos similares | | | |
| 0213 | Evaluación y resultados del período de prueba | | | |

Las resoluciones 0203 a 0205, el contrato y la adenda crean o actualizan el vínculo laboral de la ficha.

**03 Formación académica y capacitación** (carpeta `03_Formacion_Academica_y_Capacitacion`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0301 | Certificado oficial de estudios básicos, cuando corresponda | | | |
| 0302 | Títulos o grados de estudios superiores técnicos o universitarios | | | |
| 0303 | Colegiatura y habilitación profesional | | | Sí |
| 0304 | Certificados o diplomas de postgrado (diplomados o programas de especialización) | | | |
| 0305 | Diploma de grado académico de Maestría o Doctorado | | | |
| 0306 | Certificados, constancias o diplomas de cursos y programas de capacitación | | | |
| 0307 | Constancias de participación en congresos, convenciones, seminarios, talleres, fórums, simposios, conferencias, charlas y similares | | | |
| 0308 | Otros documentos relacionados con la formación académica y capacitación | | | |

**04 Experiencia laboral** (carpeta `04_Experiencia_Laboral`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0401 | Documentos que acreditan tiempo de servicio | | | |
| 0402 | Documentos que acreditan funciones desempeñadas | | | |

**05 Movimientos del personal** (carpeta `05_Movimientos_del_Personal`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0501 | Documento de aprobación de licencias y permisos | | | |
| 0502 | Documentos de goce vacacional | | | |
| 0503 | Documentos de adelanto o postergación de vacaciones | | | |
| 0504 | Rol de vacaciones | | | |
| 0505 | Licencias otorgadas | | | |

**06 Compensaciones** (carpeta `06_Compensaciones`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0601 | Reconocimiento de tiempo de servicios | | | |
| 0602 | Pago de compensaciones económicas y no económicas | | | |
| 0603 | Certificados de retenciones tributarias | | | |
| 0604 | Liquidación de beneficios sociales | | | |

**07 Evaluación de desempeño, progresión en la carrera y desplazamiento** (carpeta `07_Desempeno_Carrera_y_Desplazamiento`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0701 | Formato para la gestión del rendimiento | | | |
| 0702 | Actas de retroalimentación y plan de mejora | | | |
| 0703 | Resolución de progresión en la carrera | | | |
| 0704 | Designación | | | |
| 0705 | Rotación | | | |
| 0706 | Destaque | | | |
| 0707 | Encargo de puestos o funciones | | | |
| 0708 | Otros documentos de desplazamiento | | | |

Los tipos 0705 a 0708 se confirman como movimiento laboral y actualizan el área de la ficha. La designación (0704) registra el cargo o la función asignada sin mover al servidor de dependencia, por eso no se confirma como movimiento. La designación ocupa formalmente un cargo; el encargo cubre un puesto de forma temporal y no es un ascenso.

El inicio muestra, entre los indicadores y el buscador de personal, el buscador de jefes de EESS y gerentes de microred. Sale de las designaciones 0704 con cargo «Jefe/a de Establecimiento de Salud» o «Gerente de Microred» y del EESS o la microred que cada una indica.

- Dos pestañas: EESS, con todos los EESS y su microred, y Microredes, con las microredes y su número de EESS. Cada fila muestra la persona vigente con su documento de identidad, desde cuándo y la resolución, o que no hay nadie registrado.
- Se filtra por texto (EESS, microred, nombre o documento, sin importar tildes), por microred y por estado: todos, con jefe o sin jefe.
- «Historial» lista todas las designaciones de esa sede, de la más reciente a la más antigua, con su situación (vigente, próxima o concluida), tipo de acción, resolución, emisión y fechas. Desde cada una se abre el legajo del trabajador en la Sección 07 y, con permiso para ver documentos, su PDF.
- Vigente es la designación disponible de un trabajador activo cuyo inicio de funciones ya llegó y cuyo término no pasó o está vacío. Las designaciones anuladas no aparecen y las demás siguen la visibilidad de documentos de la sesión.
- «Registro masivo» registra una resolución que designa a varios jefes de EESS o gerentes de microred de una vez (ver «Registro masivo de designaciones» en Flujos).

**08 Reconocimientos y sanciones disciplinarias** (carpeta `08_Reconocimientos_y_Sanciones`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0801 | Reconocimientos por participación en proyectos o eventos | Sí | | |
| 0802 | Reconocimientos por labor docente | Sí | | |
| 0803 | Reconocimientos por tiempo de servicios | Sí | | |
| 0804 | Documentos de sanciones disciplinarias | Sí | | |
| 0805 | Documentos sobre recursos impugnatorios de sanciones | Sí | | |

**09 Relaciones laborales individuales y colectivas** (carpeta `09_Relaciones_Laborales`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 0901 | Documentos de controversias individuales | | | |
| 0902 | Documentos de controversias colectivas | | | |
| 0903 | Documentos de afiliación sindical | | | |

**10 Seguridad y Salud en el Trabajo (SST) y bienestar social** (carpeta `10_SST_y_Bienestar_Social`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 1001 | Cargo de entrega del Reglamento de SST | Sí | | |
| 1002 | Registro de entrenamientos y simulacros de emergencia | Sí | | |
| 1003 | Lista de asistencia a capacitaciones de SST | Sí | | |
| 1004 | Trámites y gestiones de seguros | Sí | | |
| 1005 | Trámites y gestiones de subsidios | Sí | | |
| 1006 | Descansos médicos | Sí | | |
| 1007 | Afiliaciones a Entidades Prestadoras de Salud (EPS) | Sí | | |
| 1008 | Certificados médicos y psicológicos | Sí | | |

**11 Desvinculación** (carpeta `11_Desvinculacion`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 1101 | Resolución de término de designación | | | |
| 1102 | Resolución de término del servicio civil de carrera | | | |
| 1103 | Memorando de término del vínculo laboral | | | |
| 1104 | Informe de gestión | | | |
| 1105 | Entrega de cargo o puesto | | | |
| 1106 | Liquidación de beneficios sociales y/o pensión | | | |
| 1107 | Carta de no renovación de contrato a plazo determinado (D. Leg. N.º 1057) | | | |

Solo 1102, 1103 y 1107 sustentan la confirmación del cese. El término de designación no cesa: el servidor puede volver a su puesto de origen. El informe de gestión, la entrega de cargo y la liquidación tampoco cambian el estado laboral.

**12 Otros que considere la entidad** (carpeta `12_Otros_que_Considere_la_Entidad`)

| Código | Tipo | R | Nº | V |
|---|---|---|---|---|
| 1201 | Otros documentos administrativos del trabajador | | | |
| 1202 | Comunicaciones administrativas relevantes | | | |
| 1203 | Informes relacionados con la trayectoria laboral | | | |
| 1204 | Documentos complementarios de recursos humanos | | | |
| 1205 | Documentación de fiscalización posterior | | | |
| 1206 | Otros documentos no clasificados | | | |

### Campos de cada formulario

Cada tipo de documento tiene su propio formulario, según el documento de contenido de las secciones. Al subir un PDF el formulario queda bloqueado hasta elegir el tipo. Todos los campos son opcionales salvo el tipo, el archivo y el tipo de certificado del 1008. En todos se registran la descripción y observaciones, el nivel de acceso y el estado automático «Registrado».

El número, la fecha de emisión, el emisor y el vencimiento cambian de nombre según el tipo («Número de contrato», «Fecha de emisión o entrega», «Entidad o institución emisora»…) y solo aparecen donde el tipo los pide. El vencimiento solo se pide en la colegiatura, como fecha de vencimiento de habilitación. El detalle del documento muestra los mismos campos y nombres que su formulario.

| Tipo | Campos propios |
|---|---|
| 0201, 0202 Selección | Concurso / convocatoria; el emisor se elige de una lista (comité de selección) |
| 0203 Designación | Inicio y fin de designación, cargo designado, área de dependencia |
| 0204 Renovación | Inicio y fin de la renovación, cargo, área de dependencia |
| 0205 Servicio civil de carrera | Fecha de efecto, acción administrativa (nombramiento, ascenso, cambio de nivel, reasignación, otra), cargo |
| 0206 Contrato | Régimen o modalidad, inicio y fin del vínculo, cargo, área de dependencia |
| 0207 Adenda | Contrato relacionado, motivo de la adenda, inicio y fin del período modificado |
| 0213 Período de prueba | Período desde y hasta, resultado (aprobado o no aprobado); el emisor es «Evaluado por» |
| 0301 Estudios básicos | Nivel de estudios (primaria o secundaria), nombre del documento |
| 0302 Títulos o grados | Tipo de grado o título, nombre del título o grado |
| 0303 Colegiatura | Tipo de acreditación, colegio profesional, número de colegiatura |
| 0304 a 0308 | Nombre del documento |
| 0401, 0402, 0403 | Número de certificado (opcional), fecha de emisión y entidad que lo emite (obligatorias). Períodos laborales opcionales: ninguno, uno o varios, cada uno con cargo desempeñado, lugar donde laboró (texto libre: establecimiento, institución pública, empresa u oficina, sin limitarse al catálogo de áreas), fecha de inicio y de término; si se agrega un período, sus cuatro datos son obligatorios. El término no es anterior al inicio; puede ser posterior a la emisión, como en una constancia que indica hasta cuándo va el contrato. Los períodos se guardan en `periodo_laboral`; los documentos registrados antes de este cambio pasaron su cargo, inicio y fin a un período 1 cuyo lugar es la entidad emisora |
| 0501 Licencias y permisos | Tipo de solicitud (licencia o permiso) y su motivo, inicio y fin |
| 0502, 0503 Vacaciones | Período vacacional e inicio y fin; en 0503 también adelanto o postergación |
| 0504 Rol de vacaciones | Año del rol, dependencia o área |
| 0505 Licencias otorgadas | Tipo de licencia, inicio y fin |
| 0601 | Tiempo de servicios reconocido, fecha de reconocimiento o efecto |
| 0602 a 0604, 0701 a 0703 | Concepto o motivo, período de inicio y de fin |
| 0704 Designación | Tipo de acción (designación, asignación de funciones, ratificación de funciones, asignación y ratificación de funciones); cargo o función asignada (director/a general, director/a ejecutivo/a, director/a de red de salud, jefe/a de oficina, de unidad, de área, de establecimiento de salud o de servicio, gerente de microred, coordinador/a, responsable de área o de programa, otro); fecha de inicio de funciones y de término. «Otro (especificar)» habilita «Especificar cargo o función», que entonces es obligatorio. «Jefe/a de Establecimiento de Salud» habilita «EESS donde ejerce la jefatura» y «Gerente de Microred» habilita «Microred que dirige»; cada uno ofrece solo áreas de ese tipo y entonces es obligatorio. Un EESS tiene un solo jefe y una microred un solo gerente a la vez: se rechaza la designación cuyas fechas se cruzan con otra no anulada de otro trabajador para la misma sede; el mismo trabajador puede tener varias (designación y ratificación) y una fecha vacía deja el período abierto |
| 0705 a 0708 Desplazamiento | Dependencia de origen y de destino, cargo o función, fecha de inicio o efecto |
| 0801 a 0803 Reconocimientos | Motivo y fecha del reconocimiento |
| 0804 Sanciones | Tipo de sanción (amonestación escrita, suspensión, destitución), fecha de inicio o efecto |
| 0805 Recursos | Resultado del recurso (fundado, infundado, improcedente), fecha de inicio o efecto |
| 0901 a 0903 | Asunto o motivo, fecha de resolución |
| 1001 a 1003 | Asunto o motivo, fecha de recepción o participación |
| 1004 a 1007 | Asunto o motivo, fecha de inicio o efecto |
| 1008 | Tipo de certificado, obligatorio (médico de buena salud, psicológico, médico y psicológico, aptitud médica ocupacional, otros); número o referencia, fecha de emisión, emitido por y presentado por, que se toma del trabajador |
| 1101, 1104 a 1106 | Asunto o motivo, fecha de término o efecto |
| 1102, 1103, 1107 | Motivo de cese, asunto o motivo, fecha de término o efecto |
| 1201 a 1206 | Nombre del documento, asunto o motivo |

En contratos y resoluciones el sistema decide si se trata de un primer ingreso, una renovación o un reingreso. Si el trabajador está CESADO, es un reingreso. Si el documento empieza después del período actual, abre un período nuevo. Si empieza el mismo día, se suma al período actual. Si una resolución no indica régimen, se toma el del vínculo actual. La adenda se suma al período de su contrato relacionado, y el fin del período modificado extiende el fin del contrato vigente.

### Formación del trabajador

La ficha registra el grado de instrucción, la profesión y la condición de la profesión. Las listas dependen del grado elegido: por ejemplo, «Superior completo» admite bachiller, constancia de egresado, título u otro documento. Es un dato distinto del cargo, que es el puesto institucional del vínculo. Al importar el padrón INFORHUS se leen «Grado Educativo / Sustento», «Profesión 1» y «Condición Profesión 1». A los trabajadores que ya están registrados solo se les completan estos datos cuando están vacíos.

Nivel de acceso por documento: **Restringido** (Administrador y Operador) o **Muy restringido** (solo Administrador). Los tipos marcados con R nunca bajan de Restringido. En la sección 10 no se registran diagnósticos ni datos clínicos en campos abiertos.

## Módulos

| Módulo | Función |
|---|---|
| Usuarios | Crear usuarios, roles y permisos |
| Personal | Registrar trabajadores, familiares y vínculos laborales |
| Legajo | Consultar el expediente completo por secciones, ver y descargar documentos |
| Documentos | Subir PDFs y clasificarlos, de uno en uno o por carga masiva |
| Búsqueda | Por DNI, nombre, documento y fecha |
| Reportes | Listados y documentos faltantes |
| Auditoría | Registrar quién realizó cada acción |
| Backup | Copias de seguridad |
| Catálogos | Secciones, tipos de documento, documentos obligatorios, regímenes, áreas y cargos (lo administra el rol Administrador). Cada área es una dirección, una oficina, un área, otra dependencia, una microred o un EESS |
| Archivo documental | Resoluciones, informes, memorandos, oficios, actas y otros documentos que el trabajador emite o recibe en sus funciones |

## Archivo documental

Se abre desde el legajo, en «Documentación complementaria», debajo de las 12 secciones, y desde el menú «Archivo documental». No forma parte del legajo: guarda lo que el trabajador produce y recibe en su puesto.

Secciones: Resoluciones, Informes, Memorandos, Oficios, Actas y Otros. Cada una se filtra por Todos, Emitidos o Recibidos, con búsqueda rápida y filtros avanzados por número, fecha, remitente, destinatario, asunto, referencia, clase, meta, monto, tipo de resolución, área notificada y estado del seguimiento.

En cada documento quedan a la vista «Ver PDF», «Descargar» y, en las resoluciones, «Ver seguimiento». Corregir los datos, subir un PDF nuevo y anular están en «Más», que solo aparece a quien puede modificar el documento.

| Campo | Cuándo se pide |
|---|---|
| Procedencia, número, fecha de emisión, asunto, remitente, destinatario y PDF | Siempre |
| Referencia y observaciones | Opcionales |
| Clase (normal o de requerimiento) | Informes, memorandos y oficios |
| Meta y monto total | Informes, memorandos y oficios de requerimiento |
| Tipo de resolución (R.A.R. o R.D.R.) y áreas notificadas | Resoluciones |

Remitente y destinatario se piden y se muestran en las seis secciones. Al entrar al campo se despliega el personal del padrón, con su cargo y área, y se busca por nombre o apellidos. Si la persona o entidad es de fuera, se escribe su nombre. Se guarda el nombre tal como quedó en el documento, aunque después cambie en el padrón. La lista no muestra el número de documento y solo la ven las cuentas que pueden registrar en el archivo; el Consultor no.

La base de datos rechaza las combinaciones que no corresponden: una resolución sin tipo, un acta con meta o un requerimiento sin monto.

Seguimiento de una resolución: cada área notificada se marca cuando recibe la notificación, y además se marcan la entrega al interesado, el archivo y el registro en el legajo. Cada marca guarda su fecha. El estado es Pendiente si no hay nada marcado, Completado si está todo y En proceso en los demás casos. Desde el seguimiento se agregan o quitan áreas.

El PDF pasa por el mismo procesamiento que los del legajo: se revisa, se quita la contraseña de restricciones, se optimiza y se cuentan los folios. Un PDF que ya está en el archivo del mismo trabajador se rechaza. Corregir los datos no cambia el PDF; para cambiarlo se sube una nueva versión y la anterior se conserva. Los documentos no se borran: se anulan con motivo.

Roles del archivo, según la tabla de DIRESA:

| Rol | Ve | Sube documentos | Modifica documentos de otros |
|---|---|---|---|
| Administrador Documental | Todo el archivo documental | Solo en su propio archivo | No |
| Responsable de Oficina | Su archivo y el de los trabajadores de sus oficinas y de todas las áreas de esas oficinas | Solo en su propio archivo | No |
| Responsable de Área | Su archivo y el de los trabajadores de sus áreas | Solo en su propio archivo | No |
| Operador Documental | Su archivo y el de los trabajadores de sus áreas | En su propio archivo y, si tiene «Puede subir documentos», en el de los trabajadores de sus áreas | No |
| Trabajador | Su archivo y el de los compañeros de su unidad, sin los documentos reservados | Solo en su propio archivo | No |
| Consultor Documental | El archivo de los trabajadores de las áreas autorizadas | No | No |

Lo que la tabla deja abierto se resolvió así:

- Un documento lo corrige, anula, cambia de PDF o le da seguimiento solo quien lo subió, aunque esté en el archivo de otro trabajador. Ni el Administrador Documental modifica lo que subió otra persona. El Consultor no modifica nada.
- La unidad del Trabajador es su área interna. Si no tiene, es el área de su vínculo actual, sin las que dependen de ella.
- Quien sube un documento puede marcarlo «Reservado». Un documento reservado no lo ven los compañeros de unidad; sí lo ven el dueño del archivo, quien lo subió y los demás roles que alcanzan a ese trabajador.
- Al Consultor se le autorizan áreas, igual que a los responsables y al operador.
- Los responsables se asignan en Accesos. Al elegir al trabajador, se proponen las áreas donde figura como responsable en la pestaña Áreas.
- El Responsable de Oficina recibe direcciones u oficinas; el Responsable de Área, áreas internas. El Operador y el Consultor reciben cualquier unidad.

En el rol de legajos, `archivo.ver` da la vista de todo el archivo, como el Administrador Documental, y `archivo.gestionar` añade las pestañas Accesos y Áreas. Ninguno de los dos permite subir ni modificar en el archivo de otro trabajador.

Un área asignada incluye a las que dependen de ella. Para los responsables, el operador y el consultor, un trabajador pertenece al área de su vínculo actual y también a su área interna, si la tiene. Las unidades se calculan al iniciar sesión, y cambiar los módulos o las unidades de un usuario cierra sus sesiones. Todo se valida en el servidor; la pantalla solo oculta los botones que el usuario no puede usar. Un intento fuera de alcance queda en la auditoría como acceso denegado.

La lista de trabajadores y la cabecera de cada archivo muestran el estado del trabajador (Activo o Cesado) y su tipo de usuario, que es el rol de su cuenta en el archivo. Si no tiene cuenta, está desactivada o no incluye el archivo, dice «Sin acceso al archivo». La lista se filtra por estado y por tipo de usuario, y muestra hasta 100 trabajadores. Quien ve todo el archivo tiene que escribir en el buscador o elegir un tipo de usuario para que aparezca la lista.

Quien tiene `archivo.gestionar` (el Administrador y los Administradores Documentales) ve dos pestañas más en la pantalla del archivo:

- **Accesos**: las cuentas que entran al archivo, con su rol y sus áreas. «Dar acceso» elige una cuenta existente o crea una nueva para un trabajador del padrón, con contraseña temporal, y fija el trabajador dueño del archivo, el rol y, para los responsables, el operador y el consultor, sus áreas. Al operador se le marca además si puede subir documentos. Dar o cambiar este acceso no toca los permisos de legajos de la cuenta. A una cuenta que también usa legajos se le puede quitar el archivo; una cuenta que solo usa el archivo se desactiva en Usuarios. Nadie cambia su propio acceso.
- **Áreas**: cada dirección y oficina registrada con sus áreas internas, el responsable y cuántos trabajadores tiene cada una. «Nueva área» pide la oficina, el nombre del área y el responsable; «Agregar área» hace lo mismo con la oficina ya elegida. Las direcciones y oficinas no se crean aquí: son las del catálogo. El responsable es un trabajador activo del padrón y es solo un dato: no le da acceso al archivo, que se da en Accesos. Las oficinas aparecen cerradas con su cantidad de áreas y se abren al pulsarlas; al buscar se abren las que coinciden. En cada área, «Ver trabajadores» queda a la vista y lo demás está en «Más». «Editar área» cambia el nombre o el responsable, y «Agregar o quitar trabajadores» agrega a quien se busque en el padrón y quita a quien ya no esté en el área. «Eliminar área» borra el área de forma definitiva, siempre que no tenga trabajadores asignados, cuentas en Accesos ni resoluciones notificadas; no aparece en las áreas que figuran en un contrato o movimiento. «Ver trabajadores» lista a los asignados con su documento y cargo; desde ahí se quita a uno del área, y la lista y la cantidad se actualizan al momento. Lo que se desmarca en «Agregar o quitar trabajadores» también deja de aparecer en esa lista. Así, un Responsable de Área con el Área de Legajos a su cargo ve solo el archivo de quienes están en esa área.

Las áreas internas se ven solo en el archivo documental. En legajos no aparecen en la pantalla de áreas, la ficha del trabajador, los formularios, los filtros, los reportes ni la importación. La excepción es un área que ya figura en un contrato o movimiento: sigue en legajos porque es parte de ese registro. El contrato y el legajo del trabajador no cambian.

En la auditoría quedan el registro, la corrección (antes y después), la anulación, la nueva versión del PDF, el seguimiento y cada vez que se abre o descarga un PDF. Las copias de seguridad incluyen estos PDF en la carpeta `archivo_documental`, ordenados por trabajador y sección.

## Modelo de datos

```mermaid
erDiagram
    ROL ||--o{ USUARIO : "asignado a"
    ROL ||--o{ ROL_PERMISO : agrupa
    PERMISO ||--o{ ROL_PERMISO : "incluido en"

    TRABAJADOR ||--o{ FAMILIAR : registra
    TRABAJADOR ||--o{ VINCULO : tiene
    REGIMEN ||--o{ VINCULO : clasifica
    CARGO ||--o{ VINCULO : ocupa
    AREA ||--o{ VINCULO : "ubica en"
    AREA |o--o{ AREA : "depende de"

    SECCION ||--|{ TIPO_DOCUMENTO : agrupa
    TIPO_DOCUMENTO ||--o{ REQUISITO : "es exigido por"
    REGIMEN |o--o{ REQUISITO : "filtra"

    TRABAJADOR ||--o{ DOCUMENTO : "legajo de"
    TIPO_DOCUMENTO ||--o{ DOCUMENTO : clasifica
    DOCUMENTO ||--|{ DOCUMENTO_ARCHIVO : versiones
    DOCUMENTO ||--o{ PERIODO_LABORAL : acredita
    USUARIO ||--o{ DOCUMENTO : registra
    USUARIO ||--o{ DOCUMENTO_ARCHIVO : sube

    USUARIO ||--o{ LOTE_CARGA : crea
    LOTE_CARGA ||--|{ LOTE_ITEM : contiene
    LOTE_ITEM |o--o{ DOCUMENTO : origina
    TRABAJADOR |o--o{ LOTE_ITEM : "se asigna a"
    TIPO_DOCUMENTO |o--o{ LOTE_ITEM : "se clasifica como"

    USUARIO |o--o{ AUDITORIA : genera
    TRABAJADOR |o--o{ AUDITORIA : "afecta a"
    USUARIO |o--o{ BACKUP_EJECUCION : "lanza manualmente"
    USUARIO ||--o{ CODIGO_RECUPERACION : solicita

    TRABAJADOR |o--o| USUARIO : "es dueño del archivo de"
    USUARIO ||--o{ USUARIO_AREA_ARCHIVO : consulta
    AREA ||--o{ USUARIO_AREA_ARCHIVO : "visible para"
    TRABAJADOR ||--o{ ARCHIVO_DOCUMENTO : "archivo de"
    ARCHIVO_DOCUMENTO ||--o{ ARCHIVO_DOCUMENTO_PDF : versiones
    ARCHIVO_DOCUMENTO ||--o{ ARCHIVO_NOTIFICACION : notifica
    AREA ||--o{ ARCHIVO_NOTIFICACION : recibe
    USUARIO ||--o{ ARCHIVO_DOCUMENTO : registra

    USUARIO {
        uuid id PK
        varchar usuario UK
        varchar nombre_completo
        varchar correo UK "para iniciar sesión y recuperar la clave"
        text clave_hash "argon2id"
        uuid rol_id FK
        bool modulo_legajos
        bool modulo_archivo
        varchar rol_archivo "ADMINISTRADOR, RESPONSABLE_OFICINA, RESPONSABLE_AREA, OPERADOR, TRABAJADOR o CONSULTOR"
        bool archivo_puede_subir "solo para OPERADOR"
        uuid trabajador_id FK "UK, dueño del archivo documental"
        bool activo
        int intentos_fallidos
        timestamptz bloqueado_hasta
        bool debe_cambiar_clave
        timestamptz ultimo_acceso
        timestamptz creado_en
        timestamptz actualizado_en
    }
    ROL {
        uuid id PK
        varchar nombre UK
        text descripcion
        bool es_sistema "no se puede borrar"
    }
    PERMISO {
        varchar codigo PK "ej. documentos.subir"
        varchar modulo
        text descripcion
    }
    ROL_PERMISO {
        uuid rol_id PK, FK
        varchar permiso_codigo PK, FK
    }
    REGIMEN {
        int id PK
        varchar codigo UK "DL276, DL728, DL1057, L30057, LOCACION"
        varchar nombre
        bool es_laboral "false en locación"
        bool activo
    }
    AREA {
        int id PK
        varchar nombre
        int padre_id FK "dependencia superior"
        varchar tipo "DIRECCION, OFICINA, AREA, DEPENDENCIA, MICRORED o EESS"
        bool activo
        uuid responsable_id FK "trabajador responsable, informativo"
    }
    CARGO {
        int id PK
        varchar nombre UK
        bool activo
    }
    TRABAJADOR {
        uuid id PK
        varchar tipo_doc_identidad "DNI o CE"
        varchar numero_doc UK
        varchar apellido_paterno
        varchar apellido_materno
        varchar nombres
        text nombre_busqueda "columna generada sin tildes"
        date fecha_nacimiento
        varchar sexo
        varchar estado_civil
        text direccion
        varchar departamento
        varchar provincia
        varchar distrito
        varchar telefono
        varchar correo
        date fecha_ingreso "ingreso a la institución"
        varchar estado "ACTIVO o CESADO"
        varchar movimiento_actual "SIN_MOVIMIENTO, ROTACION, DESTAQUE, ENCARGATURA, REASIGNACION"
        date movimiento_fecha
        int area_interna_id FK "área interna dentro de su oficina"
        timestamptz creado_en
        timestamptz actualizado_en
    }
    FAMILIAR {
        uuid id PK
        uuid trabajador_id FK
        varchar parentesco
        varchar numero_doc
        varchar nombres_apellidos
        date fecha_nacimiento
    }
    VINCULO {
        uuid id PK
        uuid trabajador_id FK
        int regimen_id FK
        varchar condicion_laboral "nombrado, contratado, SERUMS; nulo si no se conoce"
        varchar tipo_personal "ADMINISTRATIVO o ASISTENCIAL"
        int cargo_id FK
        int area_id FK
        date fecha_inicio
        date fecha_fin "nulo mientras está vigente"
        varchar motivo_fin
        varchar referencia "documento de sustento"
        bool actual "uno por trabajador, se conserva al cesar"
    }
    SECCION {
        int id PK
        int numero UK "1 a 12"
        varchar nombre
        varchar carpeta "nombre de carpeta en el ZIP"
        text descripcion
        jsonb campos "campos propios de la sección"
    }
    CODIGO_RECUPERACION {
        uuid id PK
        uuid usuario_id FK
        char codigo_hash "SHA-256 del código de 6 dígitos"
        timestamptz expira_en "10 minutos"
        int intentos "máximo 5"
        timestamptz usado_en
        inet ip
        timestamptz creado_en
    }
    TIPO_DOCUMENTO {
        int id PK
        int seccion_id FK
        varchar codigo UK "4 dígitos"
        varchar nombre
        bool restringido
        bool requiere_numero
        bool tiene_vencimiento
        bool activo
        int orden
    }
    REQUISITO {
        int id PK
        int tipo_documento_id FK
        int regimen_id FK "nulo = todos"
        varchar tipo_personal "nulo = ambos"
        varchar aplica_a "ACTIVO, CESADO o TODOS"
    }
    DOCUMENTO {
        uuid id PK
        uuid trabajador_id FK
        int tipo_documento_id FK
        varchar numero
        date fecha_emision
        date fecha_vencimiento
        varchar emisor
        text observaciones
        varchar ubicacion_fisica "caja o archivador del original"
        jsonb datos "campos propios de la sección"
        varchar nivel_acceso "NORMAL, RESTRINGIDO, MUY_RESTRINGIDO"
        varchar estado "PROCESANDO, DISPONIBLE, ERROR, ANULADO"
        text detalle_error
        text motivo_anulacion
        uuid archivo_actual_id FK
        uuid lote_item_id FK "si vino de una carga masiva"
        uuid creado_por FK
        timestamptz creado_en
        uuid modificado_por FK
        timestamptz modificado_en
        text motivo_modificacion
        timestamptz actualizado_en
    }
    PERIODO_LABORAL {
        uuid id PK
        uuid documento_id FK
        int orden "1, 2, ... dentro del documento"
        varchar cargo
        varchar lugar "texto libre, no limitado al catálogo"
        date inicio
        date fin "no anterior al inicio"
    }
    DOCUMENTO_ARCHIVO {
        uuid id PK
        uuid documento_id FK
        int version
        varchar ruta "relativa al volumen archivos"
        bigint tamano_original
        bigint tamano_final
        char hash_original "SHA-256 del PDF subido"
        char hash_final "SHA-256 del PDF guardado"
        int paginas "folios"
        bool optimizado
        uuid subido_por FK
        timestamptz creado_en
    }
    LOTE_CARGA {
        uuid id PK
        uuid usuario_id FK
        varchar estado "SUBIENDO, EN_BANDEJA, TERMINADO"
        int total
        int clasificados
        int pendientes
        int con_error
        timestamptz creado_en
        timestamptz terminado_en
    }
    LOTE_ITEM {
        uuid id PK
        uuid lote_id FK
        int orden
        varchar nombre_archivo
        bigint tamano
        varchar subida_id "id tus"
        uuid trabajador_id FK
        int tipo_documento_id FK
        varchar estado "SUBIENDO, PENDIENTE, CLASIFICADO, DIVIDIDO, ERROR"
        varchar motivo
        timestamptz creado_en
        timestamptz actualizado_en
    }
    AUDITORIA {
        bigint id PK
        timestamptz fecha
        uuid usuario_id FK
        varchar accion
        varchar entidad
        varchar entidad_id
        uuid trabajador_id FK "para filtrar por legajo"
        inet ip
        text user_agent
        jsonb detalle "antes y después, filtros, lista de documentos"
    }
    BACKUP_EJECUCION {
        uuid id PK
        varchar origen "PROGRAMADO o MANUAL"
        uuid usuario_id FK
        timestamptz inicio
        timestamptz fin
        varchar estado "EN_CURSO, CORRECTO, ERROR"
        varchar snapshot_bd
        varchar snapshot_archivos
        bigint bytes_agregados
        bool verificado
        text error
    }
    USUARIO_AREA_ARCHIVO {
        uuid usuario_id PK
        int area_id PK
    }
    ARCHIVO_DOCUMENTO {
        uuid id PK
        uuid trabajador_id FK
        varchar categoria "RESOLUCION, INFORME, MEMORANDO, OFICIO, ACTA, OTRO"
        varchar procedencia "EMITIDO o RECIBIDO"
        varchar clase "NORMAL o REQUERIMIENTO, solo informes, memorandos y oficios"
        varchar numero
        date fecha_emision
        varchar asunto
        varchar referencia
        varchar remitente
        varchar destinatario
        varchar meta "solo requerimientos"
        numeric monto "solo requerimientos"
        varchar tipo_resolucion "RAR o RDR, solo resoluciones"
        varchar observaciones
        timestamptz entregado_en
        timestamptz archivado_en
        timestamptz en_legajo_en
        varchar estado "PROCESANDO, DISPONIBLE, ERROR, ANULADO"
        bool reservado "no lo ven los compañeros de unidad"
        varchar motivo_anulacion
        uuid archivo_actual_id FK
        uuid creado_por FK
        uuid modificado_por FK
    }
    ARCHIVO_DOCUMENTO_PDF {
        uuid id PK
        uuid archivo_documento_id FK
        int version
        varchar ruta
        char hash_original
        char hash_final
        int paginas
        uuid subido_por FK
    }
    ARCHIVO_NOTIFICACION {
        uuid archivo_documento_id PK
        int area_id PK
        timestamptz notificada_en
    }
```

Restricciones e índices que se crean con SQL en las migraciones:

| Objeto | Definición | Para qué |
|---|---|---|
| `f_unaccent(text)` | Envoltorio `IMMUTABLE` de `unaccent` | Permite usar `unaccent` en columnas generadas e índices |
| `trabajador.nombre_busqueda` | Columna generada: `lower(f_unaccent(apellido_paterno || ' ' || apellido_materno || ' ' || nombres))` | Búsqueda sin tildes ni mayúsculas |
| `ix_trabajador_nombre_trgm` | GIN `gin_trgm_ops` sobre `nombre_busqueda` | Búsqueda parcial por nombre |
| `ux_trabajador_doc` | Único sobre `(tipo_doc_identidad, numero_doc)` | Un trabajador por documento de identidad |
| `ux_vinculo_actual` | Único parcial sobre `trabajador_id` donde `actual` | Un solo vínculo actual por trabajador; si no tiene fecha de fin, está vigente |
| `ix_documento_numero_trgm` | GIN `gin_trgm_ops` sobre `lower(numero)` | Búsqueda por número de documento |
| `ix_documento_legajo` | B-tree sobre `(trabajador_id, tipo_documento_id, fecha_emision)` | Carga del legajo ordenado |
| `ix_documento_fecha` | B-tree sobre `fecha_emision` | Búsqueda por rango de fechas |
| `ux_archivo_hash` | Único sobre `(documento_id, hash_original)` | Impide subir dos veces el mismo PDF como versión del mismo documento |
| `ix_archivo_hash_original` | B-tree sobre `hash_original` | Detección de duplicados dentro del legajo |
| `ix_auditoria_legajo` | B-tree sobre `(trabajador_id, fecha DESC)` | Historial de un legajo |
| `ix_auditoria_usuario` | B-tree sobre `(usuario_id, fecha DESC)` | Actividad de un usuario |
| `tg_auditoria_inmutable` | Trigger `BEFORE UPDATE OR DELETE` que lanza una excepción | La auditoría no se puede modificar ni borrar |
| `ck_archivo_clase`, `ck_archivo_requerimiento`, `ck_archivo_resolucion`, `ck_archivo_seguimiento` | CHECK sobre `archivo_documento` | Cada categoría lleva solo sus campos: clase en informes, memorandos y oficios, meta y monto en requerimientos, tipo y seguimiento en resoluciones |
| `ck_usuario_archivo_trabajador`, `ck_usuario_algun_modulo`, `ck_usuario_rol_archivo` | CHECK sobre `usuario` | El archivo documental exige trabajador y rol en el archivo, y toda cuenta tiene al menos un módulo |
| `ck_usuario_puede_subir_operador` | CHECK sobre `usuario` | El permiso de subir documentos de otros solo existe para el Operador Documental |
| `area_responsable_id_fkey`, `ix_area_responsable` | FK `ON DELETE SET NULL` e índice B-tree sobre `area.responsable_id` | Si se elimina el trabajador, el área queda sin responsable |
| `tg_documento_archivo_inmutable` | Trigger `BEFORE UPDATE OR DELETE` | Las versiones de archivo no se modifican: se agrega una nueva. Solo se borran al eliminar el documento, dentro de la transacción que activa `legajos.eliminar_documento` |

## Ciclos de vida

### Trabajador y vínculo

Trabajador:

```mermaid
stateDiagram-v2
    [*] --> ACTIVO : registro con vínculo inicial
    ACTIVO --> ACTIVO : nuevo vínculo que reemplaza al vigente
    ACTIVO --> CESADO : se finaliza el vínculo vigente sin abrir otro
    CESADO --> ACTIVO : reingreso con un vínculo nuevo
```

Vínculo:

```mermaid
stateDiagram-v2
    [*] --> VIGENTE : alta, renovación, cambio de régimen, cargo o área
    VIGENTE --> FINALIZADO : fecha de fin y motivo
    FINALIZADO --> [*]
```

Motivos de cese: `RENUNCIA`, `JUBILACION`, `FALLECIMIENTO`, `FIN_CONTRATO`, `DESTITUCION`, `OTRA_CAUSA`. Motivos de fin de vínculo sin cese: `RENOVACION`, `CAMBIO_REGIMEN`, `CAMBIO_CARGO_O_AREA`.

- El reingreso exige una fecha posterior al último cese y no se permite si el motivo fue fallecimiento. El último cese es la fecha del documento de cese confirmado (por ejemplo, la carta de renuncia) cuando es anterior al fin del contrato; el período anterior conserva las fechas de su contrato.
- El movimiento actual (rotación, destaque, encargatura, reasignación) no es un estado laboral: un trabajador rotado sigue ACTIVO. Se actualiza con la fecha del movimiento y su sustento va en la sección 07. Un movimiento se puede registrar aunque el trabajador esté cesado o sea de un período anterior; el movimiento cuya fecha cae dentro del período actual, aunque el trabajador ya esté cesado, actualiza el movimiento actual de la ficha y el área del período; los de períodos anteriores quedan solo en el historial.
- En la Sección 01, el historial de vínculos laborales muestra dentro de cada período las licencias, permisos y vacaciones de la sección 05, con su tipo, número, fechas y archivo. Al abrir el período aparecen también en sus documentos vinculados, en el grupo «Movimientos del personal · Sección 05», con su PDF. Van en el período que tengan asignado; si no tienen uno, en el período que contiene su fecha de inicio o, si esta falta, su fecha de emisión. Los que no caen en ningún período se listan aparte. No cambian el estado laboral ni las fechas del período.
- Registrar un PDF de cese no cambia el estado: el cese se registra en la ficha con motivo y fecha.
- Un contrato con el trabajador ACTIVO no exige cese. Si el contrato empieza después del período actual, cierra ese período el día anterior (por renovación, cambio de régimen o cambio de cargo o área, según lo que cambie) y abre uno nuevo con el régimen, área y cargo del contrato; el trabajador sigue ACTIVO y conserva su fecha de ingreso. Si empieza el mismo día, se suma al período actual.
- Un reingreso cuyo contrato empieza al día siguiente del fin del anterior se registra como continuidad: el período previo queda cerrado por renovación, no por fin de contrato.
- El contrato manda sobre el estado. Los contratos, adendas y resoluciones de la sección 02 llevan fecha de fin; la más lejana entre los enlazados al vínculo actual es el fin del contrato vigente y se muestra en la ficha. Cuando esa fecha ya pasó, el trabajador queda CESADO por `FIN_CONTRATO` en esa fecha: al registrar el contrato si ya venció, o en la revisión diaria del worker cuando vence después. Un contrato posterior se registra como reingreso y vuelve a activarlo.
- El padrón nominal INFORHUS manda sobre quién sigue laborando. Al importar el padrón completo, reconocido por sus columnas «ID RRHH» y «Código Unidad Ejecutora», el sistema lo compara con el personal: los ACTIVOS cuyo documento no figura en el archivo se listan con casilla, todos marcados, antes de confirmar. Se desmarca a quien sea un ingreso reciente que aún no aparece en INFORHUS. Al confirmar, los marcados quedan CESADOS con la fecha de ese día y el motivo elegido en cada fila (renuncia, fin de contrato, fallecimiento, jubilación, destitución u otra causa; por defecto otra causa), sin PDF de la sección 11, y la auditoría guarda el cese (`VINCULO_FINALIZAR`, origen padrón, «No figura en el padrón INFORHUS»). Si el archivo contiene menos de la mitad del personal activo, no se propone ningún cese porque no parece el padrón completo. Un CSV o la plantilla nunca cesan a nadie. Quienes figuran en el padrón pero están CESADOS solo se informan: su reingreso se registra desde la ficha. Un cese por padrón equivocado se corrige con un reingreso.
- Los períodos respetan el orden de las fechas. Un contrato que empieza antes del período vigente y tiene fecha de fin es un período anterior: crea su propio período cerrado por fin de contrato, con el régimen, cargo y área del contrato, y nunca toca los datos ni las fechas del período vigente. Si sus fechas se cruzan con cualquier período del historial, el contrato se rechaza con el detalle del cruce. Un contrato que empieza el mismo día que el período vigente es su sustento; uno que empieza después abre un período nuevo como renovación. Las adendas de un período anterior lo extienden como máximo hasta el día antes del período siguiente.
- Editar el inicio de un contrato no mueve su período. Si el nuevo inicio queda fuera del período que el contrato sustenta, la edición se rechaza: el documento se elimina y se vuelve a subir con las fechas correctas, y al eliminarlo el período anterior se restaura como indica la regla de eliminación.
- Las direcciones, oficinas y demás dependencias forman un árbol. La pantalla de áreas las muestra así, con un botón para desplegar cada una; al buscar o filtrar por tipo se ve la lista plana con su dependencia. Todas son lugares de trabajo, salvo las microredes. Las áreas internas de una dirección u oficina no se ven ni se crean ahí: se manejan en la pestaña Áreas del archivo documental.
- Cada trabajador puede tener un área interna, que es un área registrada dentro de una dirección u oficina, por ejemplo el Área de Remuneraciones dentro de la Oficina de Personal. Es organización interna: el legajo y el vínculo no cambian, y no hay movimiento ni documento. Se asigna con el botón «Trabajadores» de cada área, buscando a cualquier trabajador del padrón por nombre o documento, sin importar la oficina de su vínculo. Un trabajador está en una sola área interna: si se agrega a otra, pasa a la nueva. El área interna se mantiene aunque cambie su vínculo; se quita a mano. Cada asignación queda en la auditoría.
- Una microred agrupa EESS y no es un lugar de trabajo: no se elige como área de un vínculo, de un contrato ni como destino de un movimiento, y la importación de trabajadores rechaza las filas que la indican. Los campos de área de cada formulario solo ofrecen los tipos de área que les corresponden.
- Editar el régimen, el cargo o el área de dependencia (EESS) de un contrato actualiza su período en la Sección 01, siempre que sea el contrato más reciente de ese período. Las adendas no cambian estos datos del período.
- Cada vínculo guarda la condición laboral junto al régimen: nombrado, contratado a plazo indeterminado, contratado a plazo determinado, contratado 276 a plazo fijo, contrato CLAS, encargado o destacado, más las que traiga el padrón, como las de cada promoción SERUMS. Es opcional; sin dato, la ficha muestra «No registrada». Se elige en el nuevo ingreso, el reingreso y el cambio de vínculo, y se corrige en «Editar ficha» sin abrir otro período.
- Un contrato que renueva o continúa el período con el mismo régimen conserva la condición laboral. Si cambia el régimen, o si es un reingreso o un período anterior, la condición queda sin registrar hasta que se indique.
- Al importar, la condición se lee de la columna «Condición Laboral». A los trabajadores ya registrados solo se les completa cuando está vacía. Cada cambio queda en la auditoría con el valor anterior y el nuevo.
- La fecha de ingreso de la ficha es el inicio del período actual. Al editarla en la ficha, el período actual pasa a empezar en esa fecha. Si la fecha se cruza con un período cerrado del historial o queda después del fin del período actual, la edición se rechaza.
- Editar la fecha de cese de un documento de desvinculación ya confirmado lo reubica. Si al confirmarlo solo anotó el motivo de un período ya cerrado, pasa al período cerrado que contiene la nueva fecha y le anota su motivo; si ningún período cerrado la contiene, la edición se rechaza. Si al confirmarlo cerró el período, la nueva fecha pasa a ser el fin de ese período, sin ser anterior a su inicio ni futura.
- Antes de subir un contrato, adenda o resolución desde una sección, el sistema simula su registro sin guardar nada. Si va a cerrar el período vigente, abrir uno posterior, cambiar su inicio, régimen, cargo o área, cambiar la fecha de ingreso o dejar cesado al trabajador, muestra esos cambios y pide confirmarlos; con «Revisar datos» no se sube nada. Los contratos de años anteriores que solo agregan un período cerrado al historial pasan sin aviso. Si los datos no se pueden registrar (por ejemplo, fechas que se cruzan con otro período), el error aparece antes de subir el PDF. La carga masiva no pasa por este aviso.
- Un documento de cese de la sección 11 se confirma sobre el período de su contrato relacionado. Sin contrato, se usa el período vigente si la fecha del cese cae dentro de él; si no, el período que termina o contiene esa fecha, aunque el trabajador esté activo en un período posterior. Si ese período sigue abierto, se cierra y el trabajador pasa a CESADO. Si ya estaba cerrado, solo cambia su motivo de término según el documento, sin tocar las fechas ni el estado (`VINCULO_MOTIVO`).

El trabajador no se borra. Al cesar, su legajo sigue consultable y en faltantes se le exigen los documentos de cese.

### Documento

```mermaid
stateDiagram-v2
    [*] --> PROCESANDO : registro con subida completa
    [*] --> SIN_ARCHIVO : contrato registrado sin PDF
    SIN_ARCHIVO --> PROCESANDO : adjuntar PDF
    SIN_ARCHIVO --> SIN_ARCHIVO : editar metadatos
    SIN_ARCHIVO --> ANULADO : anular con motivo
    ERROR --> PROCESANDO : adjuntar otro PDF si no tiene archivo
    PROCESANDO --> DISPONIBLE : optimizado, linealizado y guardado
    PROCESANDO --> ERROR : PDF dañado, con contraseña, duplicado o falla tras 3 reintentos
    ERROR --> PROCESANDO : reintentar (falla técnica)
    ERROR --> ANULADO : descartar con motivo
    DISPONIBLE --> DISPONIBLE : editar metadatos o reclasificar
    DISPONIBLE --> PROCESANDO : reemplazar archivo (nueva versión)
    DISPONIBLE --> ANULADO : anular con motivo
    ANULADO --> [*]
```

- Mientras un reemplazo está en proceso, la versión anterior sigue visible.
- Los contratos, adendas y resoluciones del vínculo laboral (tipos con acción de vínculo) se pueden registrar sin PDF con el interruptor «Registrar sin PDF». Se guardan solo los datos y el documento queda «Sin PDF»: igual que con PDF, crea o extiende el período del historial, fija el fin del contrato, cesa al vencer y permite confirmar el reingreso. No cuenta como PDF: el requisito sigue faltante, no suma en los contadores de PDF ni entra en el ZIP ni en el expediente, y el índice lo lista como «Sin PDF». Cualquier usuario con `documentos.editar` le adjunta el PDF después desde el detalle, sin el plazo de 48 horas de las correcciones; el PDF se procesa como cualquier otro y el documento queda registrado. Si el procesamiento falla, queda con error y se puede adjuntar otro PDF. La auditoría registra `DOCUMENTO_SUBIR` con «sin archivo» y luego `DOCUMENTO_ADJUNTAR`.
- Un documento anulado no aparece en el legajo ni en las descargas, pero lo pueden ver con un filtro los roles con permiso `documentos.anular`.
- Con el permiso `documentos.eliminar` un documento se elimina en cualquier estado, sin anularlo antes. Si sustentaba un movimiento o un cese, esos registros se mantienen sin el PDF. Si era el contrato de una adenda, la adenda muestra «Contrato no disponible».
- Si el documento eliminado es el contrato, la adenda o la resolución de un período del historial y ningún otro lo sustenta, el período también se elimina, aunque sea el único. Los datos del período quedan en la auditoría (`VINCULO_ELIMINAR`). Si era el período vigente, el anterior vuelve a serlo: se reabre si se había cerrado por renovación, cambio de régimen o cambio de cargo o área, y se mantiene cerrado si terminó en un cese. Si no queda ningún período, el trabajador pasa a cesado sin régimen, cargo ni área, y para darle uno nuevo se registra su reingreso desde la ficha.
- Una adenda que amplía el plazo extiende el fin del período cerrado por fin de contrato hasta la fecha de fin mayor entre el contrato y sus adendas, también cuando se registra o se corrige después del vencimiento (`VINCULO_EXTENDER`). Si el nuevo fin es de hoy en adelante, el período vigente se reabre y el trabajador vuelve a activo hasta esa fecha. Un período anterior se extiende como máximo hasta el día antes de que empiece el siguiente. Si al corregir el contrato o la adenda la fecha de fin mayor queda antes que el fin registrado, el período se acorta a esa fecha (`VINCULO_ACORTAR`). Esto también vale para un período cerrado por renovación o por cambio de régimen, de cargo o de área: al acortarse ya no continúa en el siguiente y su motivo pasa a fin de contrato.

## Flujos

### Alta de trabajador y cese

```mermaid
flowchart TD
    A(["Personal: Nuevo trabajador"]) --> B["Ingresa tipo y número de documento"]
    B --> C{"¿Ya existe?"}
    C -->|"sí, ACTIVO"| D["Abre su ficha<br/>sin duplicar"]
    C -->|"sí, CESADO"| E["Abre su ficha<br/>opción Reingreso: nuevo vínculo"]
    C -->|"no"| F["Datos personales<br/>nombres, nacimiento, sexo, estado civil"]
    F --> G["Domicilio y contacto"]
    G --> H["Vínculo inicial<br/>régimen, tipo de personal, cargo,<br/>área, fecha de inicio"]
    H --> I{"¿Fecha de ingreso indicada?"}
    I -->|"no"| J["fecha_ingreso = fecha de inicio del vínculo"]
    I -->|"sí"| K["Guarda la indicada"]
    J --> L["Transacción: trabajador + vínculo vigente<br/>auditoría TRABAJADOR_CREAR"]
    K --> L
    E --> H
    L --> M["Abre el legajo con las 12 secciones vacías<br/>y la lista de faltantes según su régimen"]
    M --> N["Familiares opcionales"]
    M --> O["Subida de documentos"]

    P(["Registrar cese"]) --> Q["Fecha de fin y motivo"]
    Q --> R["Documento sustento opcional<br/>ej. resolución de cese"]
    R --> S["Vínculo FINALIZADO<br/>trabajador CESADO<br/>auditoría VINCULO_FINALIZAR"]
    S --> T["Faltantes exige requisitos con aplica_a CESADO"]
```

### Inicio de sesión

```mermaid
sequenceDiagram
    actor U as Usuario
    participant N as Navegador
    participant X as nginx
    participant A as API
    participant R as Redis
    participant P as PostgreSQL

    U->>N: Ingresa usuario o correo y contraseña
    N->>X: solicitud de inicio de sesión
    X->>A: reenvía
    A->>A: límite de 10 intentos por minuto por IP
    A->>P: busca usuario activo
    alt usuario inexistente o inactivo
        A->>P: auditoría LOGIN_FALLIDO
        A-->>N: 401 credenciales inválidas
    else bloqueado_hasta en el futuro
        A-->>N: 423 cuenta bloqueada temporalmente
    else contraseña incorrecta
        A->>P: intentos_fallidos más 1
        A->>P: al llegar a 5, bloqueado_hasta = ahora más 15 minutos
        A->>P: auditoría LOGIN_FALLIDO
        A-->>N: 401 credenciales inválidas
    else contraseña correcta
        A->>P: intentos_fallidos = 0, ultimo_acceso = ahora
        A->>P: carga rol y permisos
        A->>R: guarda la sesión con usuario y permisos, expira en 30 minutos
        A->>R: la asocia a la lista de sesiones del usuario
        A->>P: auditoría LOGIN
        A-->>N: 200 y cookie sid HttpOnly, Secure, SameSite=Strict
        alt debe_cambiar_clave
            N->>N: abre Cambiar clave
        else
            N->>N: abre Inicio
        end
    end
```

- La sesión se renueva con cada petición y expira tras 30 minutos sin actividad.
- Al cambiar el rol de un usuario o los permisos de un rol, se cierran las sesiones afectadas y el cambio rige de inmediato.
- Al cerrar sesión se borra la clave en Redis y se registra `LOGOUT`.
- El Administrador puede desbloquear una cuenta antes de los 15 minutos.

### Recuperación de contraseña

```mermaid
sequenceDiagram
    actor U as Usuario
    participant N as Navegador
    participant A as API
    participant P as PostgreSQL
    participant C as Servidor de correo

    U->>N: Olvidé mi contraseña e ingresa su usuario o correo
    N->>A: solicita el código
    A->>A: límite de 3 solicitudes cada 15 minutos por usuario e IP
    A->>P: busca usuario activo con correo
    alt existe
        A->>P: invalida códigos anteriores y guarda el hash del nuevo, vence en 10 minutos
        A->>C: envía el código de 6 dígitos
        A->>P: auditoría RECUPERACION_SOLICITADA
    end
    A-->>N: misma respuesta exista o no, con el correo enmascarado si existe
    U->>N: ingresa el código
    N->>A: verifica el código
    alt vencido, usado o más de 5 intentos
        A-->>N: 400 solicita otro código
    else incorrecto
        A->>P: intentos más 1
        A-->>N: 400 código incorrecto
    else correcto
        A->>P: marca el código como verificado
        A-->>N: 200 con un token de un solo uso válido 10 minutos
    end
    U->>N: nueva contraseña dos veces
    N->>A: guarda la contraseña con el token
    A->>P: clave_hash nueva, desbloquea la cuenta, código usado
    A->>A: cierra todas las sesiones del usuario
    A->>P: auditoría CLAVE_RECUPERADA
    A-->>N: 200 vuelve al inicio de sesión
```

### Autorización de cada petición

```mermaid
flowchart TD
    A(["Petición a la API"]) --> B{"¿Es el inicio de sesión?"}
    B -->|"sí"| Z["Ejecuta"]
    B -->|"no"| C{"¿Cookie sid?"}
    C -->|"no"| E401["401: el frontend redirige al login"]
    C -->|"sí"| D{"¿La sesión existe en Redis?"}
    D -->|"no"| E401
    D -->|"sí"| F["Renueva la expiración a 30 minutos"]
    F --> G{"¿Método POST, PATCH o DELETE?"}
    G -->|"sí"| H{"¿Trae la cabecera anti-CSRF?"}
    H -->|"no"| E403C["403: protección CSRF"]
    H -->|"sí"| I
    G -->|"no"| I{"¿La ruta exige un permiso?<br/>decorador Permiso"}
    I -->|"no"| K
    I -->|"sí"| J{"¿La sesión tiene ese permiso?"}
    J -->|"no"| E403["403 y auditoría ACCESO_DENEGADO"]
    J -->|"sí"| K{"¿Toca un documento de tipo restringido?"}
    K -->|"no"| Z
    K -->|"sí"| L{"¿Tiene documentos.restringidos?"}
    L -->|"no"| E404["404: no revela que el documento existe"]
    L -->|"sí"| Z
    Z --> M["Interceptor de auditoría"]
    M --> N(["Respuesta"])
```

Sin `documentos.restringidos`, los tipos restringidos se filtran en SQL: no salen en el legajo, la búsqueda, los conteos ni los ZIP.

### Subida de un documento

El archivo se empieza a subir al soltarlo, mientras el operador llena los datos.

```mermaid
sequenceDiagram
    actor D as Operador
    participant N as Navegador
    participant X as nginx
    participant A as API
    participant S as Volumen subidas
    participant P as PostgreSQL
    participant Q as Redis y BullMQ
    participant W as Worker
    participant F as Volumen archivos

    D->>N: Suelta el PDF en una sección del legajo
    N->>N: valida extensión .pdf y tamaño máximo de 200 MB
    par Subida del archivo
        N->>X: crea la subida con Upload-Length
        X->>A: reenvía
        A->>A: valida sesión y permiso documentos.subir
        A->>S: crea el archivo vacío y su metadata con el usuario dueño
        A-->>N: 201 con el identificador de la subida
        loop cada parte de 8 MB
            N->>X: envía la parte con Upload-Offset
            X->>A: reenvía sin buffer
            A->>S: escribe la parte directo a disco
            A-->>N: 204 con el nuevo Upload-Offset
        end
        Note over N,A: si se corta la red, HEAD devuelve el offset y la subida continúa desde ahí
        A->>S: al completar, comprueba que el archivo empiece con la firma de PDF
    and Datos del documento
        D->>N: tipo, número, fecha de emisión, vencimiento, emisor, observaciones, ubicación física
        N->>N: valida número y vencimiento obligatorios según el tipo
    end
    N->>X: registra el documento con la subida y sus datos
    X->>A: reenvía
    A->>S: comprueba que la subida sea del usuario y esté completa
    A->>P: INSERT documento en PROCESANDO
    A->>Q: encola procesar-documento
    A->>P: auditoría DOCUMENTO_SUBIR
    A-->>N: 202 documento en proceso
    N-->>D: el documento aparece en la sección como Procesando
    Note over D,N: el operador ya puede soltar el siguiente archivo
    Q->>W: entrega el trabajo
    W->>S: lee el original
    W->>W: valida, optimiza, linealiza, calcula hash y folios
    W->>F: escribe trabajador/documento/v1.pdf
    W->>P: INSERT documento_archivo y documento DISPONIBLE
    W->>S: borra la subida temporal
    W->>Q: PUBLISH evento documento-listo
    Q-->>A: recibe el evento por pub/sub
    A-->>N: SSE documento-listo
    N-->>D: el documento pasa a Disponible
```

- Hasta 3 archivos en paralelo; el resto queda en cola con barra de progreso.
- Las subidas pasan por nginx con `proxy_request_buffering off` y `client_max_body_size 10m`.
- Una subida que no se registra como documento en 24 horas la borra el trabajo `limpiar-subidas`, que corre cada hora.

### Procesamiento del PDF en el worker

```mermaid
flowchart TD
    I(["Trabajo procesar-documento"]) --> L["Lee la subida temporal"]
    L --> HO["Calcula SHA-256 del original"]
    HO --> DUP{"¿El mismo hash_original ya existe<br/>en un documento no anulado del trabajador?"}
    DUP -->|"sí"| E3["ERROR: duplicado del documento existente"]
    DUP -->|"no"| CHK{"qpdf --check"}
    CHK -->|"dañado"| E1["ERROR: PDF dañado"]
    CHK -->|"válido"| ENC{"¿Cifrado?"}
    ENC -->|"con contraseña de apertura"| E2["ERROR: PDF protegido con contraseña"]
    ENC -->|"solo restricciones de edición"| DEC["qpdf --decrypt"]
    ENC -->|"no"| GS
    DEC --> GS["Ghostscript pdfwrite<br/>imágenes a 150 ppp, JPEG,<br/>fuentes subconjunto"]
    GS --> GSOK{"¿Ghostscript terminó bien?"}
    GSOK -->|"no"| RT{"¿Quedan reintentos?<br/>3 con espera creciente"}
    RT -->|"sí"| GS
    RT -->|"no"| E4["ERROR: no se pudo procesar"]
    GSOK -->|"sí"| CMP{"¿Resultado menor al 95 %<br/>del tamaño original?"}
    CMP -->|"sí"| OPT["Usa el optimizado"]
    CMP -->|"no"| ORI["Conserva el original"]
    OPT --> LIN["qpdf --linearize --object-streams=generate"]
    ORI --> LIN
    LIN --> PAG["qpdf --show-npages: folios<br/>SHA-256 del final"]
    PAG --> MV["Escribe vN.pdf.tmp y rename atómico<br/>a trabajador/documento/vN.pdf"]
    MV --> TX["Transacción: INSERT documento_archivo,<br/>archivo_actual_id y estado DISPONIBLE"]
    TX --> DEL["Borra la subida temporal"]
    DEL --> OK(["Evento documento-listo"])
    E1 --> KO(["Evento documento-error con el motivo"])
    E2 --> KO
    E3 --> KO
    E4 --> KO
```

Parámetros de Ghostscript:

```
gs -sDEVICE=pdfwrite -dCompatibilityLevel=1.7 -dPDFSETTINGS=/ebook
   -dDownsampleColorImages=true -dColorImageResolution=150
   -dDownsampleGrayImages=true -dGrayImageResolution=150
   -dDownsampleMonoImages=true -dMonoImageResolution=300
   -dDetectDuplicateImages=true -dSubsetFonts=true
   -dNOPAUSE -dBATCH -dSAFER -dQUIET
   -sOutputFile=<salida> <entrada>
```

- En escala de grises se agregan `-sColorConversionStrategy=Gray -dProcessColorModel=/DeviceGray`. Por defecto se mantiene el color (sellos y firmas).
- Resolución configurable, 150 ppp por defecto.
- Concurrencia configurable, por defecto núcleos menos uno.
- Del original solo se guarda el hash.

### Carga masiva

Para digitalizar los legajos en papel. Se selecciona una carpeta o varios PDFs.

Convención de nombres:

```
<DNI>_<CÓDIGO>[_<NÚMERO>][_<AAAAMMDD>].pdf

45781236_0102.pdf                          DNI del trabajador
45781236_0206_036-2022_20220115.pdf        Contrato N.° 036-2022 del 15/01/2022
45781236_0302_20190520.pdf                 Título profesional del 20/05/2019
```

La fecha siempre va al final. Si hay un solo dato después del código y es una fecha válida de 8 dígitos, se toma como fecha; si no, como número.

```mermaid
flowchart TD
    A(["Carga masiva"]) --> B["Selecciona una carpeta o varios PDFs"]
    B --> C["El navegador interpreta cada nombre<br/>sin subir nada todavía"]
    C --> D["Vista previa: reconocidos y no reconocidos,<br/>trabajador y tipo detectados"]
    D --> E["Crea el lote con la lista de archivos"]
    E --> F["Sube con tus, 3 en paralelo,<br/>progreso por archivo y total"]
    F --> G["Al completar cada archivo<br/>la API intenta clasificarlo"]
    G --> H{"¿El nombre sigue la convención?"}
    H -->|"no"| PEN["Ítem PENDIENTE<br/>motivo: nombre no reconocido"]
    H -->|"sí"| I{"¿Existe el trabajador con ese DNI?"}
    I -->|"no"| PEN2["Ítem PENDIENTE<br/>motivo: trabajador no registrado"]
    I -->|"sí"| J{"¿Existe el código de tipo y está activo?"}
    J -->|"no"| PEN3["Ítem PENDIENTE<br/>motivo: tipo desconocido"]
    J -->|"sí"| K{"¿El tipo exige número y no viene?"}
    K -->|"sí"| PEN4["Ítem PENDIENTE<br/>motivo: falta el número"]
    K -->|"no"| K2{"¿La sección pide datos propios obligatorios<br/>o el tipo es restringido para esta cuenta?"}
    K2 -->|"sí"| PEN5["Ítem PENDIENTE<br/>motivo: hay que completarlo a mano"]
    K2 -->|"no"| L["Crea documento PROCESANDO<br/>encola procesar-documento"]
    L --> M["Ítem CLASIFICADO"]

    PEN --> BAN
    PEN2 --> BAN
    PEN3 --> BAN
    PEN4 --> BAN
    PEN5 --> BAN
    BAN["Bandeja del lote"] --> O{"Acción del operador"}
    O -->|"Clasificar"| P["Elige trabajador, tipo y datos<br/>viendo el PDF en el visor"]
    P --> L
    O -->|"Dividir"| Q["Ve las páginas del PDF,<br/>marca rangos y asigna tipo y datos a cada uno"]
    Q --> R["qpdf --pages extrae cada rango<br/>como una subida nueva"]
    R --> S["Un documento por rango<br/>ítem original DIVIDIDO"]
    S --> L
    O -->|"Descartar"| T["Ítem ERROR con motivo<br/>se borra la subida temporal"]
    O -->|"Eliminar"| V["El ítem sale del lote<br/>si era el último, se elimina el lote"]
    T -->|"Eliminar"| V

    M --> FIN{"¿Quedan ítems pendientes?"}
    T --> FIN
    V --> FIN
    FIN -->|"no"| U(["Lote TERMINADO"])
    FIN -->|"sí"| BAN
```

- Dividir: para cuando el escáner saca un solo PDF con todo el legajo.
- Cada PDF del lote pasa por el mismo procesamiento que una subida individual.
- Los totales del lote alimentan el reporte de digitalización.
- Si un archivo no termina de subirse en 24 horas, su ítem queda en ERROR y se libera el espacio.

### Registro masivo de designaciones

Una resolución que designa a varios jefes de EESS o gerentes de microred se registra una sola vez desde el buscador del inicio. Lo usa quien tiene `documentos.subir` y `personal.ver`, y queda una designación 0704 en el legajo de cada persona, con su propia copia del PDF.

```mermaid
flowchart TD
    A(["Registro masivo<br/>desde la pestaña EESS o Microredes"]) --> B["PDF de la resolución, número, emisión,<br/>tipo de acción e inicio y término comunes"]
    B --> C["Por cada sede, elige a la persona entre<br/>su personal a la fecha de inicio de funciones;<br/>puede ajustar sus fechas"]
    C --> D["Revisar: valida todas las filas sin guardar"]
    D --> E{"¿Hay problemas?"}
    E -->|"sí"| F["Se muestran en su fila:<br/>no elegible, cruce con otra jefatura<br/>o con otra fila de la misma resolución"]
    F --> C
    E -->|"no"| G["Sube el PDF y lo copia una vez por persona"]
    G --> H["Una transacción crea una 0704 por persona<br/>y vuelve a validar los cruces"]
    H --> I{"¿Falló alguna?"}
    I -->|"sí"| J["No se guarda ninguna<br/>se borran las copias"]
    I -->|"no"| K(["Cada PDF pasa al worker<br/>el buscador muestra las nuevas jefaturas"])
```

- Elegibles: para jefe de un EESS, un trabajador con un período en ese EESS que incluye la fecha de inicio de funciones de su fila; para gerente de una microred, uno con un período así en algún EESS de esa microred. Vale para resoluciones antiguas: la persona puede estar hoy en otra sede o cesada. Quien no está registrado en el sistema primero se registra como trabajador con su período.
- La designación queda en la Sección 07 del legajo de la persona elegida; desde el buscador, «Ver legajo» abre ese legajo.
- Las fechas de inicio y término de funciones se ingresan una vez y cada fila puede cambiarlas.
- Es todo o nada: si una fila no es válida no se registra ninguna. La misma sede no puede repetirse con otra persona en fechas que se cruzan.
- Cada designación se audita como la subida de un documento (`DOCUMENTO_SUBIR`) y la subida original se borra al terminar.

### Ver y descargar un documento

```mermaid
sequenceDiagram
    actor U as Usuario
    participant N as Navegador
    participant X as nginx
    participant A as API
    participant P as PostgreSQL
    participant F as Volumen archivos

    U->>N: Abre un documento del legajo
    N->>X: pide el archivo para verlo
    X->>A: reenvía
    A->>A: sesión, permiso documentos.ver y regla de restringidos
    A->>P: busca la versión actual del archivo
    A->>P: auditoría DOCUMENTO_VER
    A-->>X: 200 con X-Accel-Redirect y Content-Disposition inline
    X->>F: lee el archivo
    X-->>N: primeros bytes del PDF linealizado
    N-->>U: pdf.js muestra la primera página
    loop páginas siguientes a medida que se navega
        N->>X: GET con Range de bytes
        X->>F: lee solo ese rango
        X-->>N: 206 contenido parcial
    end

    U->>N: Descargar
    N->>X: pide el archivo para descargarlo
    X->>A: reenvía
    A->>A: además exige documentos.descargar
    A->>P: auditoría DOCUMENTO_DESCARGAR
    A-->>X: X-Accel-Redirect con Content-Disposition attachment
    X->>F: lee el archivo
    X-->>N: PDF completo
```

- La location de archivos es `internal` en nginx.
- Nombre de descarga: `<CÓDIGO>_<TIPO>_<NÚMERO>_<AAAA-MM-DD>.pdf`.

### Descarga comprimida en ZIP

Legajo completo, secciones marcadas o documentos seleccionados.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant N as Navegador
    participant X as nginx
    participant A as API
    participant P as PostgreSQL
    participant F as Volumen archivos

    U->>N: Descargar legajo completo, secciones marcadas o documentos seleccionados
    N->>X: pide el ZIP con las secciones elegidas
    X->>A: reenvía
    A->>A: sesión y permiso documentos.descargar
    A->>P: documentos DISPONIBLES del trabajador, sin restringidos si no tiene el permiso
    A->>P: auditoría LEGAJO_DESCARGAR con la lista de documentos incluidos
    A-->>X: 200 application/zip con X-Accel-Buffering no
    loop por cada documento, en orden de sección, tipo y fecha
        A->>F: abre el PDF como stream
        F-->>A: bytes
        A-->>X: entrada del ZIP en modo store
        X-->>N: envía el bloque
    end
    A-->>X: directorio central del ZIP
    X-->>N: fin de la descarga
    alt el usuario cancela
        N--xX: cierra la conexión
        X--xA: cierra la conexión
        A->>A: aborta el archivador y cierra los streams abiertos
    end
```

Estructura del ZIP:

```
45781236_PEREZ_QUISPE_JUAN.zip
└── 45781236_PEREZ_QUISPE_JUAN/
    ├── 01_Informacion_Personal_y_Familiar/
    │   ├── 0102_Copia_del_DNI_o_documento_equivalente.pdf
    │   └── 0103_Declaracion_jurada_o_certificado_de_antecedentes_penales.pdf
    ├── 02_Incorporacion/
    │   ├── 0201_Resultado_final_del_proceso_de_seleccion.pdf
    │   ├── 0206_Contrato_036-2022_2022-01-15.pdf
    │   └── 0207_Adenda_0089-2022_2022-03-01.pdf
    └── 03_Formacion_Academica_y_Capacitacion/
        └── 0302_Titulos_o_grados_de_estudios_superiores_2019-05-20.pdf
```

- Sin archivos temporales; memoria constante.
- Nombres repetidos llevan sufijo `_2`, `_3`.
- Los documentos seleccionados pueden ser de varios trabajadores.

### Búsqueda

```mermaid
flowchart TD
    A(["Texto de búsqueda y filtros"]) --> B{"¿El texto es un número de 8 dígitos?"}
    B -->|"sí"| C["Busca DNI exacto<br/>índice único"]
    B -->|"no"| D{"¿El texto tiene dígitos y guiones?"}
    D -->|"sí"| E["Busca número de documento<br/>trigramas sobre lower(numero)"]
    D -->|"no"| F["Normaliza: minúsculas y sin tildes"]
    F --> G["Busca nombre<br/>nombre_busqueda con trigramas,<br/>ordenado por similitud"]
    C --> H["Aplica filtros"]
    E --> H
    G --> H
    H --> I["Filtros: sección, tipo de documento,<br/>fecha de emisión desde y hasta,<br/>área, régimen, tipo de personal, estado"]
    I --> J{"¿Tiene documentos.restringidos?"}
    J -->|"no"| K["Excluye tipos restringidos en SQL"]
    J -->|"sí"| L["Sin exclusión"]
    K --> M["Resultados agrupados:<br/>trabajadores y documentos,<br/>paginados de 25 en 25"]
    L --> M
    M --> N(["Clic en un trabajador abre su legajo<br/>clic en un documento abre el visor"])
```

Búsqueda rápida en la cabecera de todas las pantallas: se abre con Ctrl K, espera un cuarto de segundo desde la última tecla y muestra hasta seis trabajadores y cuatro documentos, con una última opción que lleva a la búsqueda avanzada. Cuando el texto no es un documento de identidad ni un número, también se compara contra los nombres de cargo, área y tipo de documento, sin tildes.

La búsqueda avanzada tiene todos los filtros y descarga en ZIP los documentos marcados, hasta 100 por descarga, en carpetas por trabajador y sección.

### Documentos faltantes

Los obligatorios se configuran en Catálogos > Documentos obligatorios, por régimen, tipo de personal y estado del trabajador.

```mermaid
flowchart TD
    A(["Reporte de faltantes"]) --> B["Trabajadores según filtros:<br/>área, régimen, tipo de personal, estado"]
    B --> C["Para cada trabajador toma su vínculo vigente<br/>o el último si está cesado"]
    C --> D["Requisitos que aplican:<br/>regimen_id nulo o igual al del vínculo<br/>tipo_personal nulo o igual<br/>aplica_a TODOS o igual al estado"]
    D --> E{"¿El usuario tiene documentos.restringidos?"}
    E -->|"no"| F["Descarta requisitos de tipos restringidos"]
    E -->|"sí"| G["Todos los requisitos"]
    F --> H
    G --> H["Para cada requisito busca un documento<br/>DISPONIBLE de ese tipo"]
    H --> I{"¿Existe?"}
    I -->|"no"| J["FALTANTE"]
    I -->|"sí"| K{"¿El tipo vence y la fecha de vencimiento ya pasó?"}
    K -->|"sí"| L["VENCIDO"]
    K -->|"no"| M["COMPLETO"]
    J --> N["Completitud = completos / requisitos"]
    L --> N
    M --> N
    N --> O(["En pantalla o en Excel:<br/>por trabajador y consolidado por área"])
```

Se calcula en una sola consulta con `LEFT JOIN` entre trabajadores, requisitos y documentos.

Requisitos iniciales de la semilla:

| Tipo | Régimen | Tipo de personal | Estado |
|---|---|---|---|
| 0102 Copia del DNI o documento equivalente | Todos | Ambos | Todos |
| 0206 Contrato | D. Leg. 1057 | Ambos | Todos |
| 0205 Resolución administrativa del servicio civil de carrera | D. Leg. 276 | Ambos | Todos |
| 0302 Títulos o grados de estudios superiores técnicos o universitarios | Todos | Asistencial | Todos |
| 1102 Resolución de término del servicio civil de carrera | D. Leg. 276 | Ambos | Cesado |
| 1107 Carta de no renovación de contrato a plazo determinado | D. Leg. 1057 | Ambos | Cesado |

### Auditoría

```mermaid
flowchart TD
    A(["Controlador con el decorador Auditar"]) --> B{"¿Es lectura sensible?<br/>ver, descargar, ZIP, exportar"}
    B -->|"sí"| C["Inserta la auditoría ANTES de entregar el archivo"]
    C --> D["Entrega"]
    B -->|"no, es un cambio"| E["Ejecuta el cambio en una transacción"]
    E --> F["Inserta la auditoría en la MISMA transacción<br/>con los datos de antes y después"]
    F --> G{"¿Commit correcto?"}
    G -->|"sí"| H["Respuesta"]
    G -->|"no"| I["Rollback de los dos: no hay cambio sin auditoría"]
    J(["Intento de UPDATE o DELETE<br/>sobre la tabla auditoria"]) --> K["Trigger tg_auditoria_inmutable"]
    K --> L["Excepción: operación no permitida"]
```

Acciones registradas:

| Módulo | Acciones |
|---|---|
| Sesión | `LOGIN`, `LOGIN_FALLIDO`, `LOGOUT`, `ACCESO_MAESTRO`, `ACCESO_MAESTRO_FIN`, `CLAVE_CAMBIAR`, `ACCESO_DENEGADO`, `RECUPERACION_SOLICITADA`, `CLAVE_RECUPERADA` |
| Usuarios | `USUARIO_CREAR`, `USUARIO_EDITAR`, `USUARIO_DESACTIVAR`, `USUARIO_ACTIVAR`, `USUARIO_DESBLOQUEAR`, `USUARIO_RESTABLECER_CLAVE`, `ROL_CREAR`, `ROL_EDITAR` |
| Catálogos | `CATALOGO_CREAR`, `CATALOGO_EDITAR`, `REQUISITO_CREAR`, `REQUISITO_EDITAR`, `REQUISITO_QUITAR` |
| Personal | `TRABAJADOR_CREAR`, `TRABAJADOR_EDITAR`, `FAMILIAR_CREAR`, `FAMILIAR_EDITAR`, `FAMILIAR_QUITAR`, `VINCULO_CREAR`, `VINCULO_ACTUALIZAR`, `VINCULO_FINALIZAR` |
| Documentos | `DOCUMENTO_SUBIR`, `DOCUMENTO_EDITAR`, `DOCUMENTO_RECLASIFICAR`, `DOCUMENTO_REEMPLAZAR`, `DOCUMENTO_ANULAR`, `DOCUMENTO_REINTENTAR`, `DOCUMENTO_VER`, `DOCUMENTO_DESCARGAR` |
| Legajo | `LEGAJO_VER`, `LEGAJO_DESCARGAR`, `DOCUMENTOS_DESCARGAR_SELECCION` |
| Carga masiva | `LOTE_CREAR`, `LOTE_ITEM_CLASIFICAR`, `LOTE_ITEM_DIVIDIR`, `LOTE_ITEM_DESCARTAR` |
| Reportes | `REPORTE_EXPORTAR` |
| Backup | `BACKUP_MANUAL`, `BACKUP_CORRECTO`, `BACKUP_ERROR` |

Cada registro: fecha, usuario, acción, entidad e id, trabajador, IP, navegador y detalle en JSON. Filtros por usuario, acción, trabajador y fechas, con exportación a Excel. En el legajo, la pestaña Historial muestra la auditoría del trabajador. No se depura.

### Copias de seguridad

```mermaid
sequenceDiagram
    participant Q as BullMQ
    participant W as Worker
    participant P as PostgreSQL
    participant F as Volumen archivos
    participant R as Repositorio restic local
    participant M as Repositorio remoto

    Q->>W: backup programado a la 01:00 o manual desde el panel
    W->>P: INSERT backup_ejecucion EN_CURSO
    W->>P: pg_dump en formato custom
    P-->>W: volcado por stdout
    W->>R: restic backup --stdin, etiqueta bd
    R-->>W: snapshot de la base
    W->>F: restic backup del volumen archivos, etiqueta archivos
    F-->>R: solo bloques nuevos o cambiados, comprimidos y cifrados
    R-->>W: snapshot de archivos y bytes agregados
    W->>R: restic forget --prune con 7 diarias, 4 semanales y 12 mensuales
    W->>M: restic copy a la copia remota
    opt domingo
        W->>R: restic check con lectura de una muestra del 5 %
        W->>P: verificado = true o error
    end
    alt todo correcto
        W->>P: backup_ejecucion CORRECTO con snapshots y bytes
    else algún paso falla
        W->>P: backup_ejecucion ERROR con el mensaje
        Note over W,P: el panel de Backup y la pantalla de inicio del Administrador muestran el aviso
    end
```

- Concurrencia 1.
- `pg_dump` corre en caliente.
- Copias cifradas.
- Panel: última copia, historial, snapshots, espacio usado y copia manual. La restauración se hace por consola.
- Descarga por rango de fechas: un solo .zip con una carpeta por copia que solo trae su `legajos.dump` (formato de `pg_dump`). Los PDF van una sola vez para todo el rango, en la carpeta `legajos`, ordenados por DNI y nombre del trabajador, por sección y por tipo de documento, cada uno con el nombre con que se subió (las versiones anteriores llevan `(vN)` y los nombres repetidos un número entre paréntesis). Como un PDF guardado no cambia, el mismo archivo de varios días es uno solo; los que se borraron dentro del rango siguen apareciendo porque se toman de la copia más antigua que los tenga. `indice.csv`, en la raíz, relaciona cada nombre con su ruta original en el servidor. Los PDF de documentos que ya no existen van en `sin_registro`. En el servidor los archivos siguen guardados por identificador. El .zip pesa como el sistema completo más una base de datos por cada día adicional. Solo la hace quien tiene el permiso de copias, y queda en la auditoría.

### Restauración

```mermaid
flowchart TD
    A(["Script de restauración con la snapshot"]) --> B["Lista las snapshots si no se indica una"]
    B --> C["Confirmación escrita del operador"]
    C --> D["docker compose stop api worker"]
    D --> E["restic restore de archivos<br/>a una carpeta nueva"]
    E --> F["restic dump del volcado de la base"]
    F --> G["pg_restore --clean --if-exists"]
    G --> H["Cambia la carpeta de archivos por la restaurada<br/>la anterior queda renombrada con la fecha"]
    H --> I["docker compose start api worker"]
    I --> J["Verificación: cuenta documentos DISPONIBLES<br/>y comprueba que cada ruta exista en disco"]
    J --> K{"¿Coinciden?"}
    K -->|"sí"| L(["Restauración correcta"])
    K -->|"no"| M(["Reporte de rutas faltantes"])
```

## Roles y permisos

Roles en Usuarios > Roles. La semilla crea estos tres y el rol de sistema «Trabajador», sin permisos, que se asigna a las cuentas que solo usan el archivo documental. En cada arranque el Administrador recibe los permisos nuevos.

Cada cuenta tiene dos módulos que el administrador activa al crearla o editarla:

- **Legajos de personal**: lo que permita su rol. Apagado, la cuenta no recibe ningún permiso de rol.
- **Archivo documental**: exige elegir al trabajador del padrón dueño del archivo, uno por cuenta, y su rol en el archivo: Administrador Documental, Responsable de Oficina, Responsable de Área, Operador Documental, Trabajador o Consultor Documental. Lo que ve y sube cada rol está en la tabla del archivo documental. Los responsables, el operador y el consultor llevan al menos un área, que se elige debajo; al operador se le marca si puede subir documentos de los trabajadores de sus áreas.

Debe quedar al menos un módulo activo. Una cuenta sin legajos entra directo al archivo y su menú muestra solo el archivo; su perfil se abre desde su nombre, en la barra superior.

En la lista de usuarios, las acciones de cada cuenta están en el botón de tres puntos: ingresar a su cuenta, editar, desbloquear, restablecer la clave y activar o desactivar.

**Acceso maestro.** Solo el rol Administrador puede ingresar a la cuenta de otro usuario, sin su contraseña. Entra a cualquier cuenta activa, menos la suya, y trabaja con los permisos, módulos y áreas de ese usuario. Una franja fija dice en qué cuenta está y tiene el botón «Volver a mi cuenta»; «Salir» cierra la sesión del todo. Desde una cuenta ajena no se entra a otra.

- El ingreso no cambia la contraseña, el bloqueo ni el último ingreso del usuario, y no pide renovar una clave temporal.
- No se puede cambiar la contraseña del usuario ni hacer las acciones que la piden para confirmar.
- La auditoría registra cuándo entra y cuándo termina. Si la sesión expira por inactividad, solo queda el ingreso. Lo que se hace dentro queda a nombre del usuario, con el Administrador en el detalle, como `accesoMaestro`.
- Si al Administrador lo desactivan o le restablecen la clave, también se cierran las cuentas ajenas que tenga abiertas.
- La sesión es la misma en todas las pestañas del navegador: al ingresar a otra cuenta, cambian todas.

| Permiso | Administrador | Operador | Consulta |
|---|---|---|---|
| `usuarios.gestionar` | Sí | No | No |
| `catalogos.gestionar` | Sí | No | No |
| `personal.ver` | Sí | Sí | Sí |
| `personal.editar` | Sí | Sí | No |
| `documentos.ver` | Sí | Sí | Sí |
| `documentos.subir` | Sí | Sí | No |
| `documentos.editar` | Sí | Sí | No |
| `documentos.anular` | Sí | Sí | No |
| `documentos.eliminar` | Sí | No | No |
| `documentos.descargar` | Sí | Sí | Sí |
| `documentos.restringidos` | Sí | Sí | No |
| `documentos.muy_restringidos` | Sí | No | No |
| `carga_masiva.usar` | Sí | Sí | No |
| `reportes.ver` | Sí | Sí | Sí |
| `reportes.exportar` | Sí | Sí | Sí |
| `auditoria.ver` | Sí | No | No |
| `backup.gestionar` | Sí | No | No |
| `archivo.ver` | Sí | No | No |
| `archivo.gestionar` | Sí | No | No |

Reglas:

- El Operador edita o reclasifica solo lo que subió en las últimas 48 horas. Después, el Administrador.
- Editar los datos de un documento, reemplazarlo o anularlo exige un motivo, que queda en la auditoría.
- Nadie se quita a sí mismo `usuarios.gestionar` ni cambia sus propios módulos, y siempre queda un Administrador activo con el módulo de legajos.
- Los usuarios se desactivan, no se borran.

## Pantallas

El sistema tiene tema claro y tema oscuro. Se alternan con un botón de la barra superior y la elección queda guardada en el navegador. El menú lateral es azul marino en los dos temas; el inicio de sesión y el cambio de contraseña se muestran siempre en claro.

```mermaid
flowchart LR
    LOGIN["Inicio de sesión"] --> CC["Cambiar clave<br/>primer ingreso"]
    LOGIN --> REC["Recuperar contraseña<br/>código al correo"]
    REC --> LOGIN
    LOGIN --> INI["Inicio<br/>total, activos, cesados,<br/>rotados, destacados,<br/>buscador de jefes de EESS<br/>y gerentes con historial"]
    INI --> PRF["Mi perfil<br/>datos y cambio de clave"]
    CC --> INI
    INI --> PER["Personal<br/>listado con filtros"]
    PER --> TRA["Trabajador<br/>ficha, familiares, vínculos"]
    TRA --> LEG["Legajo<br/>12 secciones, visor,<br/>subida, ZIP, historial"]
    PER --> LEG
    INI --> BUS["Búsqueda avanzada"]
    BUS --> LEG
    INI --> CM["Carga masiva<br/>nueva carga y lotes"]
    CM --> LOT["Lote<br/>bandeja, clasificar, dividir"]
    INI --> REP["Reportes<br/>personal, faltantes,<br/>digitalización, avance"]
    REP --> LEG
    INI --> AUD["Auditoría"]
    INI --> USU["Usuarios"]
    USU --> ROL["Roles"]
    INI --> CAT["Catálogos<br/>tipos, obligatorios,<br/>regímenes, áreas, cargos"]
    INI --> BAK["Backup"]
```

El menú se arma según los permisos. Cada pantalla tiene un guard con su permiso; sin permiso vuelve a Inicio.

En el celular, cada fila de una tabla se muestra como una tarjeta: el nombre de cada columna a la izquierda, su dato a la derecha y las acciones al final. Las matrices «Permisos por sección» y «Faltantes consolidado» siguen como cuadrícula y se deslizan de lado.

### Menú lateral

Arriba quedan siempre «Registrar nuevo ingreso», para quien puede hacerlo, y «Panel principal». Lo demás va en grupos que se abren y se cierran:

| Grupo | Opciones |
|---|---|
| Legajos | Trabajadores, Legajos digitales, Buscar documentos |
| Archivo documental | Mi archivo, Archivo de mi unidad |
| Cargas | Carga masiva de PDF, Importar Excel / CSV |
| Seguimiento y reportes | Alertas de vencimiento, Generar reportes, Estadísticas del personal |
| Administración | Usuarios, Permisos por sección, Áreas y dependencias, Catálogos, Auditoría, Copias de seguridad |

Administración empieza cerrado. El navegador recuerda los grupos que cada persona abre o cierra, y el grupo de la pantalla actual se abre solo. «Mi perfil» se abre desde el nombre del usuario, en la barra superior.

### Panel principal

De arriba abajo: «Por atender», los totales del personal, el buscador de trabajadores y el de jefes de EESS y gerentes de microred.

«Por atender» muestra solo lo que tiene pendientes, con su cantidad; al pulsarlo se abre la pantalla correspondiente. Cada cuenta ve lo que sus permisos le permiten, y lo urgente va primero. Si no hay nada, lo dice.

| Pendiente | Abre | Urgente |
|---|---|---|
| Copias de seguridad sin configurar, con la última fallida o sin una correcta en 36 horas | Copias de seguridad | Sí |
| PDF con error | Búsqueda de documentos, filtrada | Sí |
| Documentos vencidos | Alertas de vencimiento | Sí |
| Registros sin PDF | Búsqueda de documentos, filtrada | No |
| PDF por clasificar de las cargas masivas | La carga, o la lista si hay varias | No |
| Documentos por vencer en 60 días | Alertas de vencimiento | No |

### Pantalla del legajo

| Zona | Contenido |
|---|---|
| Cabecera | DNI, nombre, estado, régimen, tipo de personal, cargo, área, fecha de ingreso y completitud |
| Columna izquierda | 12 secciones en acordeón con conteo y faltantes; documentos por tipo y fecha con número, folios y estado |
| Panel derecho | Visor, datos, versiones y acciones: editar, reemplazar, anular, descargar |
| Barra de acciones | Subir (o soltar sobre una sección), ZIP del legajo, ZIP de secciones marcadas |
| Pestañas | Documentos, Faltantes, Vínculos, Historial |

### Componentes reutilizables

| Selector | Función |
|---|---|
| `app-cabecera` | Logo, búsqueda global, usuario y cierre de sesión |
| `app-menu` | Menú lateral filtrado por permisos |
| `app-tabla-datos` | Tabla con paginación, orden y filtros desde la API |
| `app-visor-pdf` | pdf.js con zoom, páginas y miniaturas; también lo usa la división de PDFs |
| `app-zona-subida` | Arrastrar y soltar, cola de subidas tus, progreso y reanudación |
| `app-dialogo` | Formularios y confirmaciones |
| `app-selector-trabajador` | Autocompletado por DNI o nombre |
| `app-aviso` | Mensajes de éxito y error |

Al iniciar, la app pide a la API el usuario y sus permisos y los guarda en un servicio con signals. El interceptor HTTP envía la cookie y la cabecera anti-CSRF, y ante un 401 vuelve al inicio de sesión.

## Reportes

| Reporte | Contenido | Filtros |
|---|---|---|
| Listado de personal | DNI, nombre, régimen, tipo de personal, cargo, área, fecha de ingreso, estado, completitud | Área, régimen, tipo de personal, cargo, estado, fecha de ingreso desde y hasta |
| Faltantes por trabajador | Requisitos que le aplican con su estado: completo, faltante o vencido | Trabajador |
| Faltantes consolidado | Matriz trabajador por tipo obligatorio, con totales por área | Área, régimen, tipo de personal, estado, solo incompletos |
| Documentos por vencer y vencidos | Documentos con fecha de vencimiento próxima o pasada | Días de anticipación, área, tipo |
| Digitalización | Documentos cargados por usuario y por día, con folios y tamaño | Usuario, fecha desde y hasta |
| Avance de legajos | Legajos al 100 %, parciales y vacíos, por área | Área, régimen |

Todos se ven en pantalla y se exportan a Excel. El archivo `.xlsx` se arma en streaming: la hoja se escribe fila por fila mientras se comprime, con la primera fila fija y las fechas como fecha, así que la memoria no depende del tamaño del reporte. El listado de personal se exporta con el mismo escritor desde la pantalla Personal.

El reporte de faltantes de un trabajador también aparece dentro de su legajo, como una pestaña más.

## Rendimiento

| Aspecto | Objetivo o límite |
|---|---|
| Tamaño máximo por PDF | 200 MB |
| Parte de subida tus | 8 MB |
| Subidas paralelas por navegador | 3 |
| Reducción esperada en escaneos | Entre 60 y 80 % |
| Primera página en el visor | Menos de 1 segundo en la red local, gracias a la linealización |
| Búsqueda | Menos de 300 ms con 10 000 trabajadores y 500 000 documentos |
| Apertura del legajo | Una consulta para todo el legajo, menos de 200 ms |
| Memoria de la API durante un ZIP | Constante, sin importar el tamaño del legajo |
| JSON, JS y CSS | gzip en nginx |
| Recursos del frontend | Nombres con hash y caché de 1 año (`immutable`) |
| `index.html` | Sin caché |

## Seguridad

- Contraseñas con argon2id, con mínimo de 10 caracteres. Bloqueo de 15 minutos tras 5 intentos fallidos. Cambio obligatorio en el primer ingreso y después de un restablecimiento.
- Cookie de sesión `HttpOnly`, `Secure` y `SameSite=Strict`. Las peticiones que modifican datos exigen además una cabecera anti-CSRF.
- Los archivos están fuera de la raíz pública de nginx y solo se entregan después de que la API valida los permisos.
- Los documentos restringidos se filtran en SQL y responden 404 a quien no tiene el permiso.
- Solo se aceptan PDF: se validan la extensión, la firma del archivo y la estructura con `qpdf --check`. Ghostscript corre con `-dSAFER`.
- Cabeceras en nginx: `Strict-Transport-Security`, `Content-Security-Policy` sin scripts en línea (todo el TypeScript va empaquetado), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` y `X-Frame-Options: SAMEORIGIN` (el visor carga el PDF desde el mismo origen).
- Validación de todas las entradas con `class-validator` en los DTO de NestJS.
- PostgreSQL y Redis no exponen puertos fuera de Docker.

## Configuración

| Parámetro | Valor por defecto |
|---|---|
| Tamaño máximo por archivo | 200 MB |
| Resolución de imágenes optimizadas | 150 ppp |
| Escaneos en escala de grises | No |
| PDFs procesados a la vez | Núcleos del servidor menos uno |
| Expiración de sesión por inactividad | 30 minutos |
| Hora de la copia diaria | 01:00 |
| Vigencia del código de recuperación | 10 minutos, 5 intentos |

Las credenciales, conexiones y ubicaciones de almacenamiento van en variables de entorno del servidor.

## Orden de construcción

1. Base: Docker Compose, nginx, Prisma, semilla, sesión, roles, permisos y auditoría.
2. Usuarios y catálogos.
3. Personal: trabajadores, familiares, vínculos, alta, cese y reingreso.
4. Documentos: subida tus, worker, SSE, legajo, visor, descargas, ZIP, versiones y anulación.
5. Carga masiva: lotes, bandeja, clasificación y división.
6. Búsqueda y reportes.
7. Backup y script de restauración.
8. Seguridad, pruebas de carga con escaneos reales y manual de instalación.
