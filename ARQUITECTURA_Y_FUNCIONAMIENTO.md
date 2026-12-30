# SISMEDEX — Funcionamiento y Estructura del Sistema

> **Sistema Médico Externo (SISMEDEX)** — Plataforma clínica web para médicos externos y especialistas que trabajan en conjunto con la **Caja de Salud de Caminos y R.A.**, conectada al ecosistema **INTEGRA**.

---

## 1. Visión general

SISMEDEX nace como una aplicación externa independiente (análoga en enfoque al Portal del Empleador) enfocada en la **atención médica externa**:

- Recibir y gestionar **fichas derivadas** desde Consulta Externa de INTEGRA (`reservas` e `interconsultas`).
- Asignar fecha y hora de atención a cada ficha (con persistencia directa en INTEGRA).
- Consultar **expedientes clínicos en tiempo real** (datos de afiliación, alergias activas, línea de tiempo longitudinal, laboratorio e imagenología).
- Registrar **notas clínicas SOAP, respuestas de interconsulta, resultados de laboratorio e informes de imagenología** sincronizados directamente en INTEGRA.

---

## 2. Arquitectura y flujo de comunicación

```mermaid
flowchart LR
    U["Médico Externo\n(Navegador)"] --> FE["SISMEDEX Frontend\nAngular 20 + Ionic 8\nlocalhost:4231"]
    FE -->|"Proxy /api → :3011"| API["INTEGRA Backend\nExpress + Prisma\n/api/sismedex/*"]
    API --> DB[("PostgreSQL 18\nBase de datos INTEGRA")]
```

- **Frontend (`frontend/`)**: aplicación Angular 20 + Ionic 8 sin backend propio. En desarrollo usa [proxy.conf.json](frontend/proxy.conf.json) para reenviar `/api` a `http://127.0.0.1:3011`.
- **Módulo backend (`backend-module/sismedex/`)**: copia sincronizada del módulo que vive y se monta en el backend de INTEGRA (`src/modules/sismedex/` → `app.use('/api/sismedex', ...)`).
- **Base de datos**: no crea tablas ni migraciones destructivas; reutiliza el esquema Prisma existente de INTEGRA.

---

## 3. Estructura del repositorio

```text
SistemaMedicoExterno/
├── README.md                              # Resumen rápido y arranque local
├── ARQUITECTURA_Y_FUNCIONAMIENTO.md       # Esta documentación técnica
├── .gitignore
├── backend-module/
│   └── sismedex/                          # Módulo Express montado en INTEGRA (/api/sismedex)
│       ├── sismedex.routes.js             # Rutas, middleware JWT (scope: 'sismedex') y contratos HTTP
│       └── sismedex.service.js            # Lógica de negocio y consultas Prisma en tiempo real
└── frontend/                              # Aplicación web Angular 20 + Ionic 8
    ├── angular.json
    ├── package.json
    ├── proxy.conf.json                    # /api -> http://127.0.0.1:3011
    └── src/
        ├── index.html                     # Google Fonts (Geist Sans + Geist Mono) + favicon SVG
        ├── global.scss                    # Tokens de color (claro/oscuro), vidrio y tipografía
        ├── environments/
        │   └── environment.ts
        ├── assets/
        │   ├── sismedex-logo-claro.png    # Logo transparente para modo claro
        │   └── sismedex-logo-oscuro.png   # Logo transparente para modo oscuro
        └── app/
            ├── app.component.*            # Monta <app-ambient-glass> + router-outlet
            ├── app-routing.module.ts      # Rutas /login y /dashboard
            ├── components/
            │   └── ambient-glass/         # Fondo animado de tarjetas superpuestas azul petróleo en loop
            ├── services/
            │   └── sismedex.service.ts    # Cliente HTTP tipado, sesión, tema y funciones preparadas
            └── pages/
                ├── login/                 # Login por especialidad + intro animada del logo
                └── dashboard/             # Shell principal, 4 vistas clínicas y drawer lateral de perfil
```

---

## 4. Cómo funciona cada módulo

### 4.1 Autenticación por especialidad (`/login`)
1. El frontend consulta `GET /api/sismedex/especialidades` (lista pública y deduplicada desde `prisma.especialidad`).
2. El usuario ingresa **3 campos**: `1. Especialidad médica`, `2. Usuario`, `3. Contraseña`.
3. `POST /api/sismedex/auth/login` valida contra `prisma.usuario` (`bcrypt.compare`) y verifica que el rol esté permitido:
   - `admin`, `medico`, `medico_externo`, `especialista`, `laboratorio`, `imagenologia`.
4. Emite un **JWT con `scope: 'sismedex'`**. Todas las rutas protegidas pasan por `authSisMedEx`, que rechaza tokens sin ese `scope`.

### 4.2 Panel clínico (`vista = 'inicio'`)
- Muestra KPIs en tiempo real (`GET /api/sismedex/resumen`): fichas desde hoy, interconsultas pendientes, laboratorio pendiente, imagenología pendiente y resultados emitidos.
- Tabla de cola clínica prioritaria con acceso directo para asignar horario.

### 4.3 Fichas derivadas (`vista = 'fichas'`)
- Lista unificada (`fichasDerivadas`) combinando `Reserva` e `Interconsulta`.
- Filtros rápidos: *Todas*, *Pendientes*, *Urgentes*, *Con horario*.
- Panel inline para **asignar fecha y hora** (`PATCH /api/sismedex/fichas/:id/horario`):
  - Si es `reserva`: actualiza `rsr_fecha`, `rsr_hora`, `rsr_turno`, `rsr_estado = 'confirmada'` y registra nota en `rsr_observaciones`.
  - Si es `interconsulta`: actualiza `itc_estado = 'programada'` y agrega el horario como texto en `itc_respuesta`.

### 4.4 Expedientes (`vista = 'pacientes'`)
- Patrón **Master-Detail**: buscador por CI o nombre en la columna izquierda (`GET /api/sismedex/pacientes/buscar`) y detalle clínico a la derecha (`GET /api/sismedex/pacientes/:personaId/expediente`).
- **PatientBanner** persistente con nombre, CI, afiliación, nacimiento y teléfono.
- Alerta visual roja cuando el paciente tiene **alergias activas**.
- **Línea de tiempo longitudinal desplegable** (filtrable por fichas, interconsultas, notas, laboratorio e imagenología) y pestañas de *Resumen*, *Notas*, *Laboratorio* e *Imagen*.

### 4.5 Resultados y notas (`vista = 'resultados'`)
- Formulario modular para registrar y enviar directamente a INTEGRA (`POST /api/sismedex/resultados`):
  - `nota_consulta` (SOAP + signos vitales opcionales)
  - `interconsulta` (respuesta médica)
  - `laboratorio` (resultado e interpretación)
  - `imagenologia` (hallazgos y conclusión)

### 4.6 Perfil lateral derecho del médico
- Se abre desde la píldora del usuario en la barra superior como **columna lateral desplegable derecha** (`position: fixed; z-index: 900`).
- Permite ver datos de contacto (teléfono y correo), establecimiento, **subir/cambiar/quitar foto de perfil** (máx. 2 MB, PNG/JPG/WebP) y registrar la **dirección exacta del consultorio**.
- La foto y la dirección se guardan localmente en `localStorage` (`sismedex_avatar_<usuario>` y `sismedex_consultorio_<usuario>`), listas para sincronizarse con INTEGRA cuando exista soporte en su perfil médico.

---

## 5. API completa (`/api/sismedex`)

| Método | Ruta | Auth | Propósito |
|---|---|---|---|
| `GET` | `/especialidades` | Pública | Lista de especialidades médicas activas (sin duplicados) |
| `POST` | `/auth/login` | Pública | Login con `usuario`, `contrasena` y `especialidadId` |
| `GET` | `/auth/me` | `Bearer` | Perfil del médico autenticado |
| `GET` | `/resumen` | `Bearer` | KPIs clínicos del día y especialidades |
| `GET` | `/fichas` | `Bearer` | Fichas unificadas (`q`, `estado`, `tipo`, `limite`, más filtros opcionales `medicoId`, `especialidadId`, `establecimientoId`, `orden`) |
| `PATCH` | `/fichas/:id/horario` | `Bearer` | Asigna fecha y hora a una ficha (admite `validarDisponibilidad: true`) |
| `GET` | `/pacientes/buscar` | `Bearer` | Búsqueda de pacientes por CI o nombre |
| `GET` | `/pacientes/:personaId/expediente` | `Bearer` | Expediente clínico completo |
| `POST` | `/resultados` | `Bearer` | Registra nota SOAP, respuesta de interconsulta, laboratorio o imagenología |
| `GET` | `/integracion/estado` | `Bearer` | *(Preparado)* Diagnóstico de conexión, conteos y capacidades |
| `GET` | `/pacientes/:personaId/verificacion` | `Bearer` | *(Preparado)* Verificación ligera del paciente en tiempo real |
| `GET` | `/agenda/disponibilidad` | `Bearer` | *(Preparado)* Slots reales desde `PlanificacionMedica`, `Ausencia` y `Reserva` |
| `POST` | `/agenda/reordenar` | `Bearer` | *(Preparado)* Reordenamiento de horarios en lote (`prisma.$transaction`, máx. 50) |

---

## 6. Tablas de INTEGRA reutilizadas (Prisma)

`Usuario`, `Rol`, `Establecimiento`, `Especialidad`, `Persona`, `Afiliacion`, `AlergiaPaciente`, `Reserva`, `Interconsulta`, `NotaConsulta`, `SolicitudLab`, `ResultadoLab`, `SolicitudImagen`, `InformeImagen`, `PlanificacionMedica`, `Ausencia`.

---

## 7. Sistema visual, tipografía y animaciones

- **Tema claro y modo oscuro** con persistencia en `localStorage` (`sismedex_tema`), predeterminado en oscuro profundo azul petróleo con acentos naranja institucional (`#EE7901` / `#FF9A2E`) y cian petróleo (`#02CECB` / `#2DD4BF`).
- **Tipografía**:
  - Interfaz general: **Geist Sans** (respaldo `SF Pro Display` / system font).
  - Datos clínicos, IDs, fechas, horas, CI y KPIs: **Geist Mono** con `tabular-nums`.
- **Fondo ambiental (`AmbientGlassComponent`)**: 5 planos/tarjetas superpuestas en abanico en tonos azul petróleo con movimiento orbital continuo en loop (`linear infinite`), pausables desde la barra superior (`is-paused`).
- **Animaciones**:
  - Entrada del login: logotipo grande centrado que se traslada a su posición final + aparición escalonada de textos y formulario.
  - Entrada post-login y cambio de pestañas: animaciones diferenciadas para bloques (`smxBlockIn`) y tipografía (`smxTextIn`).
  - Botón colapsar barra: morph de 3 barras horizontales → 1 barra vertical + barrido luminoso en el sidebar.
  - Botón claro/oscuro: rotación y cruce suave sol ↔ luna.
  - Reloj central en tiempo real con marco luminoso giratorio (`conic-gradient`).
  - Respeto total a `@media (prefers-reduced-motion: reduce)`.

---

## 8. Arranque local

1. Tener PostgreSQL de INTEGRA activo (`127.0.0.1:55442`) y el backend de INTEGRA escuchando en `http://localhost:3011` con `backend-module/sismedex` montado en `/api/sismedex`.
2. Instalar dependencias en `frontend/` (si es una clonación nueva):
   ```bash
   cd frontend
   npm install
   ```
3. Levantar el servidor de desarrollo:
   ```bash
   npm start
   ```
4. Abrir **`http://localhost:4231`**.

---

## 9. Estado actual y pendientes para producción

- **Completado**: UI glassmorphic adaptativa (claro/oscuro), login por especialidad, fichas unificadas, asignación de horario persistida en INTEGRA, expedientes *master-detail* con timeline, registro de resultados, panel lateral derecho de perfil y funciones backend de integración futura.
- **Pendiente antes de lanzamiento**:
  1. Activar filtrado automático de fichas por médico/especialidad/sede de la sesión.
  2. Conectar en UI los endpoints ya preparados de disponibilidad real y reordenamiento de agenda.
  3. Añadir soporte de foto de perfil y dirección de consultorio en el backend/esquema de INTEGRA.
  4. Definir un campo oficial de número de ficha en `Reserva` (hoy se formatea desde `id`: `R-000001` / `IC-000001`).
