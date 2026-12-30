'use strict';

const { Router } = require('express');
const jwt = require('jsonwebtoken');
const asyncHandler = require('../../middleware/async-handler');
const ApiError = require('../../utils/api-error');
const env = require('../../config/env');
const service = require('./sismedex.service');

const router = Router();

function authSisMedEx(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return next(new ApiError(401, 'no_autenticado', 'Inicie sesión en SISMEDEX para continuar.'));
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload.scope !== 'sismedex') {
      return next(new ApiError(403, 'scope_invalido', 'El token no corresponde a una sesión de SISMEDEX.'));
    }
    req.sismedex = {
      id: payload.sub,
      rolId: payload.rolId,
      rolCodigo: payload.rolCodigo,
      establecimientoId: payload.establecimientoId || null,
    };
    // Permite que la capa Prisma multi-sede y auditoría reconozcan la sesión SISMEDEX.
    req.usuario = {
      id: payload.sub,
      rolId: payload.rolId,
      rolCodigo: payload.rolCodigo,
      establecimientoId: payload.establecimientoId || -1,
      alcanceDatos: 'global_local',
    };
    return next();
  } catch {
    return next(new ApiError(401, 'token_invalido', 'Su sesión en SISMEDEX expiró. Vuelva a iniciar sesión.'));
  }
}

router.get('/especialidades', asyncHandler(async (_req, res) => {
  const data = await service.listarEspecialidadesPublico();
  res.json({ data });
}));

router.post('/auth/login', asyncHandler(async (req, res) => {
  const data = await service.iniciarSesion(req.body || {});
  res.json({ data });
}));

router.get('/auth/me', authSisMedEx, asyncHandler(async (req, res) => {
  const data = await service.obtenerPerfil(req.sismedex.id);
  res.json({ data });
}));

router.get('/resumen', authSisMedEx, asyncHandler(async (_req, res) => {
  const data = await service.obtenerResumen();
  res.json({ data });
}));

router.get('/fichas', authSisMedEx, asyncHandler(async (req, res) => {
  const data = await service.listarFichas({
    q: req.query.q,
    estado: req.query.estado,
    tipo: req.query.tipo,
    limite: req.query.limite,
    medicoId: req.query.medicoId,
    especialidadId: req.query.especialidadId,
    establecimientoId: req.query.establecimientoId,
    orden: req.query.orden,
  });
  res.json({ data });
}));

router.patch('/fichas/:id/horario', authSisMedEx, asyncHandler(async (req, res) => {
  const medico = await service.obtenerPerfil(req.sismedex.id);
  const data = await service.asignarHorarioFicha(medico, {
    id: req.params.id,
    origen: req.body?.origen || 'reserva',
    fecha: req.body?.fecha,
    hora: req.body?.hora,
    observaciones: req.body?.observaciones,
    validarDisponibilidad: Boolean(req.body?.validarDisponibilidad),
  });
  res.json({ data });
}));

/* Endpoints preparados para futura integración completa (sin impacto en UI actual) */
router.get('/integracion/estado', authSisMedEx, asyncHandler(async (_req, res) => {
  const data = await service.obtenerEstadoIntegracion();
  res.json({ data });
}));

router.get('/pacientes/:personaId/verificacion', authSisMedEx, asyncHandler(async (req, res) => {
  const data = await service.verificarPacienteFicha(req.params.personaId);
  res.json({ data });
}));

router.get('/agenda/disponibilidad', authSisMedEx, asyncHandler(async (req, res) => {
  const data = await service.consultarDisponibilidadAgenda({
    fecha: req.query.fecha,
    medicoId: req.query.medicoId,
    especialidadId: req.query.especialidadId,
  });
  res.json({ data });
}));

router.post('/agenda/reordenar', authSisMedEx, asyncHandler(async (req, res) => {
  const medico = await service.obtenerPerfil(req.sismedex.id);
  const data = await service.reordenarAgendaFichas(medico, {
    items: req.body?.items,
    validarDisponibilidad: req.body?.validarDisponibilidad !== false,
  });
  res.json({ data });
}));

router.get('/pacientes/buscar', authSisMedEx, asyncHandler(async (req, res) => {
  const data = await service.buscarPacientes(req.query.q);
  res.json({ data });
}));

router.get('/pacientes/:personaId/expediente', authSisMedEx, asyncHandler(async (req, res) => {
  const data = await service.obtenerExpedientePaciente(req.params.personaId);
  res.json({ data });
}));

router.post('/resultados', authSisMedEx, asyncHandler(async (req, res) => {
  const medico = await service.obtenerPerfil(req.sismedex.id);
  const data = await service.registrarResultado(medico, req.body || {});
  res.status(201).json({ data });
}));

module.exports = router;
