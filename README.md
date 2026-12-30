# SISMEDEX — Sistema Médico Externo

Sistema externo independiente (paralelo a **Portal del Empleador**) diseñado para **médicos externos y especialistas** de la red **Caja de Salud de Caminos y R.A.**, conectado en tiempo real con **INTEGRA (`Consulta Externa`)**.

## Arquitectura
- **Frontend (`SisMedEx/frontend`):** Angular 20 + Ionic 8 (base compartida con `portal-empleador/frontend`).
  - Puerto local: **`http://localhost:4231`**
  - Proxy `/api` → `http://127.0.0.1:3011`
- **Backend unificado (`integranet-main/integranet-main/backend/src/modules/sismedex/`):**
  - Montado en **`/api/sismedex`** sobre el backend principal de INTEGRA (`:3011`).
  - Sin migraciones destructivas: reutiliza los modelos reales de Prisma (`Usuario`, `Persona`, `Afiliacion`, `Reserva`, `Interconsulta`, `NotaConsulta`, `SolicitudLab`, `ResultadoLab`, `SolicitudImagen`, `InformeImagen`, `AlergiaPaciente`, `Especialidad`).

## Endpoints (`/api/sismedex`)
- `POST /auth/login` — Autenticación dedicada (`scope: 'sismedex'`) para roles médicos/externos.
- `GET /auth/me` — Perfil del médico autenticado.
- `GET /resumen` — KPIs (fichas hoy, interconsultas, laboratorio, imagenología y resultados).
- `GET /fichas?q=&estado=&tipo=` — Consulta de fichas (`Reserva`) e interconsultas (`Interconsulta`).
- `GET /pacientes/buscar?q=` — Búsqueda de asegurados por CI o nombre.
- `GET /pacientes/:personaId/expediente` — Historial médico integrado (alergias, fichas, interconsultas, notas SOAP, laboratorio e imagenología).
- `POST /resultados` — Registro de nota médica externa, respuesta de interconsulta, resultado de laboratorio o informe de imagenología sincronizado con INTEGRA.

## Documentación detallada
- Consulta [ARQUITECTURA_Y_FUNCIONAMIENTO.md](ARQUITECTURA_Y_FUNCIONAMIENTO.md) para ver la estructura completa, diagrama de arquitectura, API `/api/sismedex`, tablas de INTEGRA reutilizadas, sistema visual/animaciones y pendientes de integración.

## Ejecución local
1. Asegurar PostgreSQL (`55442`) y backend INTEGRA (`3011`) corriendo.
2. En `SisMedEx/frontend`:
   ```bash
   npm start
   ```
3. Abrir **`http://localhost:4231`**.
