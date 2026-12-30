'use strict';

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const prisma = require('../../config/prisma-client');
const env = require('../../config/env');
const ApiError = require('../../utils/api-error');

const ROLES_SISMEDEX = new Set(['admin', 'medico', 'medico_externo', 'especialista', 'laboratorio', 'imagenologia']);

function nombreCompleto(p) {
  if (!p) return '';
  return [p.nombres, p.primerApellido, p.segundoApellido].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function mapPersonaBasica(p) {
  const af = Array.isArray(p.afiliaciones) ? p.afiliaciones[0] : null;
  return {
    id: p.id,
    nombreCompleto: nombreCompleto(p),
    nombres: p.nombres,
    primerApellido: p.primerApellido,
    segundoApellido: p.segundoApellido || '',
    tipoDocumento: p.tipoDocumento || 'CI',
    numeroDocumento: p.numeroDocumento || '',
    complemento: p.complemento || '',
    ciCompleto: [p.numeroDocumento, p.complemento].filter(Boolean).join('-'),
    fechaNacimiento: p.fechaNacimiento ? p.fechaNacimiento.toISOString().slice(0, 10) : null,
    sexo: p.sexo || '',
    telefono: p.telefono || '',
    email: p.email || '',
    direccion: p.direccion || '',
    estadoAfiliacion: af?.estado || 'SIN_REGISTRO',
    matricula: af?.numeroPatronal || '',
    cargo: af?.cargo || '',
    regional: af?.regional || '',
    alergiasActivas: Array.isArray(p.alergias) ? p.alergias.length : 0,
  };
}

async function listarEspecialidadesPublico() {
  const rows = await prisma.especialidad
    .findMany({
      where: { activa: true },
      select: { id: true, nombre: true },
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      take: 100,
    })
    .catch(() =>
      prisma.especialidad.findMany({
        select: { id: true, nombre: true },
        orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
        take: 100,
      })
    );
  const vistas = new Set();
  return rows.filter(r => {
    const k = String(r.nombre || '').trim().toLowerCase();
    if (!k || vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

async function iniciarSesion({ usuario, contrasena, especialidadId }) {
  const usuarioLimpio = String(usuario || '').trim();
  const clave = String(contrasena || '');
  if (!usuarioLimpio || !clave) {
    throw new ApiError(400, 'datos_invalidos', 'Seleccione la especialidad e ingrese su usuario y contraseña.');
  }

  let especialidad = null;
  if (especialidadId !== undefined && especialidadId !== null && especialidadId !== '') {
    const espId = Number(especialidadId);
    if (!Number.isSafeInteger(espId) || espId < 1) {
      throw new ApiError(400, 'especialidad_invalida', 'Seleccione una especialidad médica válida.');
    }
    especialidad = await prisma.especialidad.findUnique({
      where: { id: espId },
      select: { id: true, nombre: true },
    });
    if (!especialidad) {
      throw new ApiError(400, 'especialidad_invalida', 'La especialidad médica seleccionada no existe.');
    }
  }

  const registro = await prisma.usuario.findUnique({
    where: { usuario: usuarioLimpio },
    include: { rol: true },
  });

  if (!registro || registro.estado !== 'activo') {
    throw new ApiError(401, 'credenciales_invalidas', 'Usuario o contraseña incorrectos.');
  }

  const coincide = await bcrypt.compare(clave, registro.passwordHash);
  if (!coincide) {
    throw new ApiError(401, 'credenciales_invalidas', 'Usuario o contraseña incorrectos.');
  }

  const rolCodigo = String(registro.rol?.codigo || '').toLowerCase();
  if (!ROLES_SISMEDEX.has(rolCodigo)) {
    throw new ApiError(
      403,
      'rol_no_autorizado',
      'Esta cuenta no tiene permisos para acceder al Sistema Médico Externo (SISMEDEX).'
    );
  }

  const token = jwt.sign(
    {
      sub: registro.id,
      scope: 'sismedex',
      rolId: registro.rolId,
      rolCodigo,
      establecimientoId: registro.establecimientoId || null,
      especialidadId: especialidad?.id || null,
      especialidadNombre: especialidad?.nombre || null,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );

  const sede = registro.establecimientoId
    ? await prisma.establecimiento.findUnique({ where: { id: registro.establecimientoId }, select: { nombre: true } })
    : null;

  return {
    token,
    medico: {
      id: registro.id,
      usuario: registro.usuario,
      nombre: registro.nombre,
      apellido: registro.apellido,
      nombreCompleto: [registro.nombre, registro.apellido].filter(Boolean).join(' ').trim(),
      email: registro.email || '',
      cargo: registro.cargo || 'Médico Externo',
      telefono: registro.telefono || '',
      rolCodigo,
      rolNombre: registro.rol?.nombre || 'Médico Externo',
      establecimientoId: registro.establecimientoId || null,
      establecimientoNombre: sede?.nombre || 'Red Externa CSCyRA',
      especialidadId: especialidad?.id || null,
      especialidadNombre: especialidad?.nombre || 'Medicina General',
    },
  };
}

async function obtenerPerfil(usuarioId) {
  const registro = await prisma.usuario.findUnique({
    where: { id: usuarioId },
    include: { rol: true },
  });
  if (!registro || registro.estado !== 'activo') {
    throw new ApiError(401, 'sesion_invalida', 'La sesión ya no es válida.');
  }
  const sede = registro.establecimientoId
    ? await prisma.establecimiento.findUnique({ where: { id: registro.establecimientoId }, select: { nombre: true } })
    : null;
  return {
    id: registro.id,
    usuario: registro.usuario,
    nombre: registro.nombre,
    apellido: registro.apellido,
    nombreCompleto: [registro.nombre, registro.apellido].filter(Boolean).join(' ').trim(),
    email: registro.email || '',
    cargo: registro.cargo || 'Médico Externo',
    telefono: registro.telefono || '',
    rolCodigo: String(registro.rol?.codigo || '').toLowerCase(),
    rolNombre: registro.rol?.nombre || 'Médico Externo',
    establecimientoId: registro.establecimientoId || null,
    establecimientoNombre: sede?.nombre || 'Red Externa CSCyRA',
  };
}

async function obtenerResumen() {
  const hoy = new Date();
  const inicioHoy = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()));

  const [
    fichasHoy,
    interconsultasPendientes,
    solicitudesLabPendientes,
    solicitudesImagenPendientes,
    resultadosEmitidos,
    especialidades,
  ] = await Promise.all([
    prisma.reserva.count({ where: { fecha: { gte: inicioHoy } } }),
    prisma.interconsulta.count({ where: { estado: { in: ['pendiente', 'en_curso', 'PENDIENTE'] } } }),
    prisma.solicitudLab.count({ where: { estado: { in: ['pendiente', 'en_proceso', 'PENDIENTE'] } } }),
    prisma.solicitudImagen.count({ where: { estado: { in: ['pendiente', 'en_proceso', 'PENDIENTE'] } } }),
    prisma.resultadoLab.count(),
    prisma.especialidad.findMany({
      where: { activa: true },
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
      take: 40,
    }).catch(() => prisma.especialidad.findMany({
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
      take: 40,
    })),
  ]);

  return {
    fechaConsulta: new Date().toISOString(),
    kpis: {
      fichasHoy,
      interconsultasPendientes,
      solicitudesLabPendientes,
      solicitudesImagenPendientes,
      resultadosEmitidos,
    },
    especialidades,
  };
}

async function listarFichas({
  q = '',
  estado = '',
  tipo = 'todas',
  limite = 50,
  medicoId = null,
  especialidadId = null,
  establecimientoId = null,
  orden = 'prioridad',
}) {
  const take = Math.min(Math.max(Number(limite) || 50, 1), 100);
  const texto = String(q || '').trim();
  const estFiltro = String(estado || '').trim();

  const whereReservas = {};
  const whereInterconsultas = {};

  if (estFiltro && estFiltro !== 'todos') {
    whereReservas.estado = estFiltro;
    whereInterconsultas.estado = estFiltro;
  }

  // Filtros opcionales preparados para integración acotada por médico/especialidad/sede.
  if (medicoId && Number.isSafeInteger(Number(medicoId)) && Number(medicoId) > 0) {
    whereReservas.medicoId = Number(medicoId);
    whereInterconsultas.medicoId = Number(medicoId);
  }
  if (especialidadId && Number.isSafeInteger(Number(especialidadId)) && Number(especialidadId) > 0) {
    whereReservas.especialidadId = Number(especialidadId);
    whereInterconsultas.especialidadId = Number(especialidadId);
  }
  if (establecimientoId && Number.isSafeInteger(Number(establecimientoId)) && Number(establecimientoId) > 0) {
    whereReservas.establecimientoId = Number(establecimientoId);
    whereInterconsultas.sedeId = Number(establecimientoId);
  }

  if (texto) {
    whereReservas.persona = {
      OR: [
        { numeroDocumento: { contains: texto, mode: 'insensitive' } },
        { nombres: { contains: texto, mode: 'insensitive' } },
        { primerApellido: { contains: texto, mode: 'insensitive' } },
        { segundoApellido: { contains: texto, mode: 'insensitive' } },
      ],
    };
    whereInterconsultas.OR = [
      { pacienteNombre: { contains: texto, mode: 'insensitive' } },
      { motivo: { contains: texto, mode: 'insensitive' } },
      { medicoSolicitante: { contains: texto, mode: 'insensitive' } },
    ];
  }

  const [reservas, interconsultas] = await Promise.all([
    tipo === 'interconsultas'
      ? []
      : prisma.reserva.findMany({
          where: whereReservas,
          include: {
            persona: {
              select: {
                id: true,
                nombres: true,
                primerApellido: true,
                segundoApellido: true,
                numeroDocumento: true,
                complemento: true,
                telefono: true,
                afiliaciones: {
                  orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }],
                  take: 1,
                  select: { estado: true, numeroPatronal: true },
                },
              },
            },
            especialidad: { select: { id: true, nombre: true } },
            medico: { select: { id: true, nombre: true, apellidoPaterno: true, apellidoMaterno: true } },
          },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take,
        }),
    tipo === 'reservas'
      ? []
      : prisma.interconsulta.findMany({
          where: whereInterconsultas,
          include: {
            especialidad: { select: { id: true, nombre: true } },
            medico: { select: { id: true, nombre: true, apellidoPaterno: true, apellidoMaterno: true } },
          },
          orderBy: [{ fechaSolicitud: 'desc' }, { id: 'desc' }],
          take,
        }),
  ]);

  // Cruza en tiempo real los datos de contacto/CI de interconsultas que tengan pacienteId.
  const icPersonaIds = [...new Set(interconsultas.map(ic => ic.pacienteId).filter(id => Number.isSafeInteger(id) && id > 0))];
  const icPersonasMap = new Map();
  if (icPersonaIds.length) {
    const personasIc = await prisma.persona.findMany({
      where: { id: { in: icPersonaIds } },
      select: {
        id: true,
        numeroDocumento: true,
        complemento: true,
        telefono: true,
        afiliaciones: {
          orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { estado: true, numeroPatronal: true },
        },
      },
    });
    for (const p of personasIc) icPersonasMap.set(p.id, p);
  }

  const formatearNumeroFicha = (prefijo, num) => `${prefijo}-${String(num).padStart(6, '0')}`;

  const fichasDerivadas = [
    ...reservas.map(r => {
      const af = Array.isArray(r.persona?.afiliaciones) ? r.persona.afiliaciones[0] : null;
      return {
        uid: `reserva-${r.id}`,
        id: r.id,
        numeroFicha: formatearNumeroFicha('R', r.id),
        origen: 'reserva',
        pacienteId: r.personaId,
        pacienteNombre: nombreCompleto(r.persona),
        ci: [r.persona?.numeroDocumento, r.persona?.complemento].filter(Boolean).join('-'),
        telefono: r.persona?.telefono || '',
        estadoAfiliacion: af?.estado || 'SIN_REGISTRO',
        numeroPatronal: af?.numeroPatronal || '',
        especialidad: r.especialidad?.nombre || 'Consulta General',
        medico: r.medico ? [r.medico.nombre, r.medico.apellidoPaterno, r.medico.apellidoMaterno].filter(Boolean).join(' ') : 'Por asignar',
        motivo: r.observaciones || 'Ficha derivada de Consulta Externa',
        fecha: r.fecha ? r.fecha.toISOString().slice(0, 10) : '',
        hora: r.hora || '',
        turno: r.turno || '',
        urgente: false,
        estado: r.estado || 'pendiente',
      };
    }),
    ...interconsultas.map(ic => {
      const pIc = ic.pacienteId ? icPersonasMap.get(ic.pacienteId) : null;
      const afIc = Array.isArray(pIc?.afiliaciones) ? pIc.afiliaciones[0] : null;
      return {
        uid: `interconsulta-${ic.id}`,
        id: ic.id,
        numeroFicha: formatearNumeroFicha('IC', ic.id),
        origen: 'interconsulta',
        pacienteId: ic.pacienteId || null,
        pacienteNombre: ic.pacienteNombre,
        ci: pIc ? [pIc.numeroDocumento, pIc.complemento].filter(Boolean).join('-') : '',
        telefono: pIc?.telefono || '',
        estadoAfiliacion: afIc?.estado || 'SIN_REGISTRO',
        numeroPatronal: afIc?.numeroPatronal || '',
        especialidad: ic.especialidad?.nombre || 'Especialidad',
        medico: ic.medico ? [ic.medico.nombre, ic.medico.apellidoPaterno, ic.medico.apellidoMaterno].filter(Boolean).join(' ') : 'Por asignar',
        motivo: ic.motivo || 'Derivación de Consulta Externa',
        fecha: ic.fechaSolicitud ? ic.fechaSolicitud.toISOString().slice(0, 10) : '',
        hora: '',
        turno: '',
        urgente: Boolean(ic.urgente),
        estado: ic.estado || 'pendiente',
      };
    }),
  ].sort((a, b) => {
    if (orden === 'agenda') {
      const cmpFecha = (a.fecha || '').localeCompare(b.fecha || '');
      if (cmpFecha !== 0) return cmpFecha;
      return (a.hora || '99:99').localeCompare(b.hora || '99:99');
    }
    return (b.urgente ? 1 : 0) - (a.urgente ? 1 : 0) || b.fecha.localeCompare(a.fecha);
  });

  return {
    fichasDerivadas,
    reservas: reservas.map(r => ({
      id: r.id,
      tipo: 'reserva',
      pacienteId: r.personaId,
      pacienteNombre: nombreCompleto(r.persona),
      ci: [r.persona?.numeroDocumento, r.persona?.complemento].filter(Boolean).join('-'),
      especialidad: r.especialidad?.nombre || 'Consulta General',
      medico: r.medico ? [r.medico.nombre, r.medico.apellidoPaterno, r.medico.apellidoMaterno].filter(Boolean).join(' ') : 'Sin asignar',
      fecha: r.fecha ? r.fecha.toISOString().slice(0, 10) : '',
      hora: r.hora || '',
      turno: r.turno || '',
      modalidad: r.modalidad || 'presencial',
      estado: r.estado || 'pendiente',
      observaciones: r.observaciones || '',
    })),
    interconsultas: interconsultas.map(ic => ({
      id: ic.id,
      tipo: 'interconsulta',
      pacienteId: ic.pacienteId || null,
      pacienteNombre: ic.pacienteNombre,
      especialidad: ic.especialidad?.nombre || 'Especialidad',
      medicoSolicitante: ic.medicoSolicitante || '',
      medicoAsignado: ic.medico ? [ic.medico.nombre, ic.medico.apellidoPaterno, ic.medico.apellidoMaterno].filter(Boolean).join(' ') : '',
      motivo: ic.motivo || '',
      urgente: Boolean(ic.urgente),
      estado: ic.estado || 'pendiente',
      fechaSolicitud: ic.fechaSolicitud ? ic.fechaSolicitud.toISOString().slice(0, 10) : '',
      fechaRespuesta: ic.fechaRespuesta ? ic.fechaRespuesta.toISOString().slice(0, 10) : null,
      respuesta: ic.respuesta || '',
    })),
  };
}

async function buscarPacientes(q = '') {
  const texto = String(q || '').trim();
  const where = texto
    ? {
        OR: [
          { numeroDocumento: { contains: texto, mode: 'insensitive' } },
          { nombres: { contains: texto, mode: 'insensitive' } },
          { primerApellido: { contains: texto, mode: 'insensitive' } },
          { segundoApellido: { contains: texto, mode: 'insensitive' } },
        ],
      }
    : {};

  const personas = await prisma.persona.findMany({
    where,
    include: {
      afiliaciones: {
        orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { estado: true, numeroPatronal: true, cargo: true, regional: true },
      },
      alergias: {
        where: { estado: 'activa' },
        select: { id: true },
      },
    },
    orderBy: { id: 'desc' },
    take: 30,
  });

  return personas.map(mapPersonaBasica);
}

async function obtenerExpedientePaciente(personaId) {
  const id = Number(personaId);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new ApiError(400, 'paciente_invalido', 'Identificador de paciente no válido.');
  }

  const persona = await prisma.persona.findUnique({
    where: { id },
    include: {
      afiliaciones: {
        orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }],
        take: 3,
      },
      alergias: {
        where: { estado: 'activa' },
        orderBy: { id: 'asc' },
      },
    },
  });

  if (!persona) {
    throw new ApiError(404, 'paciente_no_encontrado', 'No se encontró el paciente en INTEGRA.');
  }

  const ci = String(persona.numeroDocumento || '').trim();

  const [reservas, interconsultas, notas, solicitudesLab, resultadosLab, solicitudesImagen, informesImagen] = await Promise.all([
    prisma.reserva.findMany({
      where: { personaId: id },
      include: {
        especialidad: { select: { nombre: true } },
        medico: { select: { nombre: true, apellidoPaterno: true, apellidoMaterno: true } },
      },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      take: 25,
    }),
    prisma.interconsulta.findMany({
      where: { pacienteId: id },
      include: { especialidad: { select: { nombre: true } } },
      orderBy: [{ fechaSolicitud: 'desc' }, { id: 'desc' }],
      take: 25,
    }),
    prisma.notaConsulta.findMany({
      where: { pacienteId: id },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      take: 25,
    }),
    ci
      ? prisma.solicitudLab.findMany({
          where: { OR: [{ fichajePacienteId: id }, { ci }] },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take: 25,
        })
      : prisma.solicitudLab.findMany({
          where: { fichajePacienteId: id },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take: 25,
        }),
    ci
      ? prisma.resultadoLab.findMany({
          where: { ci },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take: 25,
        })
      : [],
    ci
      ? prisma.solicitudImagen.findMany({
          where: { ci },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take: 25,
        })
      : [],
    ci
      ? prisma.informeImagen.findMany({
          where: { ci },
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          take: 25,
        })
      : [],
  ]);

  return {
    paciente: mapPersonaBasica(persona),
    alergias: persona.alergias.map(a => ({
      id: a.id,
      tipo: a.tipo,
      sustancia: a.sustancia,
      reaccion: a.reaccion || '',
      gravedad: a.gravedad,
      observaciones: a.observaciones || '',
    })),
    fichas: reservas.map(r => ({
      id: r.id,
      fecha: r.fecha ? r.fecha.toISOString().slice(0, 10) : '',
      hora: r.hora || '',
      turno: r.turno || '',
      especialidad: r.especialidad?.nombre || 'Consulta General',
      medico: r.medico ? [r.medico.nombre, r.medico.apellidoPaterno, r.medico.apellidoMaterno].filter(Boolean).join(' ') : 'Sin asignar',
      estado: r.estado || 'pendiente',
      observaciones: r.observaciones || '',
    })),
    interconsultas: interconsultas.map(ic => ({
      id: ic.id,
      especialidad: ic.especialidad?.nombre || 'Especialidad',
      medicoSolicitante: ic.medicoSolicitante || '',
      motivo: ic.motivo || '',
      urgente: Boolean(ic.urgente),
      estado: ic.estado || 'pendiente',
      fechaSolicitud: ic.fechaSolicitud ? ic.fechaSolicitud.toISOString().slice(0, 10) : '',
      fechaRespuesta: ic.fechaRespuesta ? ic.fechaRespuesta.toISOString().slice(0, 10) : null,
      respuesta: ic.respuesta || '',
    })),
    notasConsulta: notas.map(n => ({
      id: n.id,
      fecha: n.fecha ? n.fecha.toISOString() : null,
      subjetivo: n.subjetivo || '',
      objetivo: n.objetivo || '',
      analisis: n.analisis || '',
      plan: n.plan || '',
      indicaciones: n.indicaciones || '',
      observaciones: n.observaciones || '',
      peso: n.peso,
      talla: n.talla,
      temperatura: n.temperatura,
      presionArterial: n.presionArterial || '',
      saturacion: n.saturacion,
      frecuenciaCardiaca: n.frecuenciaCardiaca,
      frecuenciaRespiratoria: n.frecuenciaRespiratoria,
    })),
    laboratorio: {
      solicitudes: solicitudesLab.map(s => ({
        id: s.id,
        estudios: s.estudios || [],
        medicoSolicitante: s.medicoSolicitante || '',
        fecha: s.fecha ? s.fecha.toISOString().slice(0, 10) : '',
        hora: s.hora || '',
        estado: s.estado || 'pendiente',
        urgente: Boolean(s.urgente),
      })),
      resultados: resultadosLab.map(r => ({
        id: r.id,
        solicitudId: r.solicitudId || null,
        estudio: r.estudio || '',
        fecha: r.fecha ? r.fecha.toISOString().slice(0, 10) : '',
        valores: r.valores || {},
        estado: r.estado || 'pendiente',
        medicoSolicitante: r.medicoSolicitante || '',
      })),
    },
    imagenologia: {
      solicitudes: solicitudesImagen.map(s => ({
        id: s.id,
        estudio: s.estudio || '',
        tipo: s.tipo || '',
        medicoSolicitante: s.medicoSolicitante || '',
        fecha: s.fecha ? s.fecha.toISOString().slice(0, 10) : '',
        estado: s.estado || 'pendiente',
        urgente: Boolean(s.urgente),
      })),
      informes: informesImagen.map(i => ({
        id: i.id,
        solicitudId: i.solicitudId || null,
        estudio: i.estudio || '',
        fecha: i.fecha ? i.fecha.toISOString().slice(0, 10) : '',
        radiologo: i.radiologo || '',
        hallazgos: i.hallazgos || '',
        conclusion: i.conclusion || '',
        estado: i.estado || 'borrador',
      })),
    },
  };
}

async function registrarResultado(medicoSesion, payload) {
  const tipo = String(payload?.tipo || 'nota_consulta').trim();
  const pacienteId = Number(payload?.pacienteId);
  if (!Number.isSafeInteger(pacienteId) || pacienteId < 1) {
    throw new ApiError(400, 'paciente_invalido', 'Seleccione un paciente válido.');
  }

  const persona = await prisma.persona.findUnique({ where: { id: pacienteId } });
  if (!persona) {
    throw new ApiError(404, 'paciente_no_encontrado', 'No se encontró el paciente en INTEGRA.');
  }

  const nombrePaciente = nombreCompleto(persona);
  const ci = String(persona.numeroDocumento || 'S/D').trim();
  const medicoNombre = [medicoSesion.nombre, medicoSesion.apellido].filter(Boolean).join(' ').trim() || medicoSesion.usuario;
  const hoy = new Date();

  if (tipo === 'interconsulta') {
    const interconsultaId = Number(payload?.interconsultaId);
    const respuesta = String(payload?.respuesta || '').trim();
    if (!Number.isSafeInteger(interconsultaId) || interconsultaId < 1 || !respuesta) {
      throw new ApiError(400, 'datos_invalidos', 'Indique la interconsulta y la respuesta médica.');
    }
    const actualizada = await prisma.interconsulta.update({
      where: { id: interconsultaId },
      data: {
        respuesta,
        fechaRespuesta: hoy,
        estado: 'respondida',
      },
    });
    return { tipo, registroId: actualizada.id, mensaje: 'Respuesta de interconsulta registrada en INTEGRA.' };
  }

  if (tipo === 'laboratorio') {
    const estudio = String(payload?.estudio || '').trim();
    const resumen = String(payload?.resumen || '').trim();
    const solicitudId = payload?.solicitudId ? Number(payload.solicitudId) : null;
    if (!estudio || !resumen) {
      throw new ApiError(400, 'datos_invalidos', 'Indique el estudio y el resultado del análisis.');
    }
    const creado = await prisma.resultadoLab.create({
      data: {
        sedeId: medicoSesion.establecimientoId || null,
        solicitudId: Number.isSafeInteger(solicitudId) && solicitudId > 0 ? solicitudId : null,
        paciente: nombrePaciente,
        ci,
        estudio,
        fecha: hoy,
        valores: {
          origen: 'SISMEDEX',
          resumen,
          observaciones: String(payload?.observaciones || '').trim(),
          parametros: Array.isArray(payload?.parametros) ? payload.parametros : [],
          emitidoPor: medicoNombre,
        },
        estado: 'entregado',
        medicoSolicitante: String(payload?.medicoSolicitante || medicoNombre).trim(),
      },
    });
    if (Number.isSafeInteger(solicitudId) && solicitudId > 0) {
      await prisma.solicitudLab.update({
        where: { id: solicitudId },
        data: { estado: 'completada' },
      }).catch(() => undefined);
    }
    return { tipo, registroId: creado.id, mensaje: 'Resultado de laboratorio registrado y sincronizado con INTEGRA.' };
  }

  if (tipo === 'imagenologia') {
    const estudio = String(payload?.estudio || '').trim();
    const hallazgos = String(payload?.hallazgos || '').trim();
    const conclusion = String(payload?.conclusion || '').trim();
    const solicitudId = payload?.solicitudId ? Number(payload.solicitudId) : null;
    if (!estudio || !hallazgos || !conclusion) {
      throw new ApiError(400, 'datos_invalidos', 'Indique el estudio, los hallazgos y la conclusión.');
    }
    const creado = await prisma.informeImagen.create({
      data: {
        sedeId: medicoSesion.establecimientoId || null,
        solicitudId: Number.isSafeInteger(solicitudId) && solicitudId > 0 ? solicitudId : null,
        paciente: nombrePaciente,
        ci,
        estudio,
        fecha: hoy,
        radiologo: medicoNombre,
        hallazgos,
        conclusion,
        estado: 'validado',
      },
    });
    if (Number.isSafeInteger(solicitudId) && solicitudId > 0) {
      await prisma.solicitudImagen.update({
        where: { id: solicitudId },
        data: { estado: 'completada' },
      }).catch(() => undefined);
    }
    return { tipo, registroId: creado.id, mensaje: 'Informe de imagenología registrado y sincronizado con INTEGRA.' };
  }

  // Default: Nota de consulta / evolución médica externa
  const analisis = String(payload?.analisis || payload?.resumen || '').trim();
  if (!analisis) {
    throw new ApiError(400, 'datos_invalidos', 'Ingrese el análisis o evaluación médica del paciente.');
  }
  const nota = await prisma.notaConsulta.create({
    data: {
      sedeId: medicoSesion.establecimientoId || null,
      pacienteId,
      reservaId: payload?.reservaId ? Number(payload.reservaId) : null,
      fecha: hoy,
      subjetivo: String(payload?.subjetivo || '').trim() || null,
      objetivo: String(payload?.objetivo || '').trim() || null,
      analisis,
      plan: String(payload?.plan || '').trim() || null,
      indicaciones: String(payload?.indicaciones || '').trim() || null,
      observaciones: `[SISMEDEX · ${medicoNombre}] ${String(payload?.observaciones || '').trim()}`.trim(),
      peso: payload?.peso != null && payload.peso !== '' ? Number(payload.peso) : null,
      talla: payload?.talla != null && payload.talla !== '' ? Number(payload.talla) : null,
      temperatura: payload?.temperatura != null && payload.temperatura !== '' ? Number(payload.temperatura) : null,
      presionArterial: String(payload?.presionArterial || '').trim() || null,
      saturacion: payload?.saturacion != null && payload.saturacion !== '' ? Number(payload.saturacion) : null,
      frecuenciaCardiaca: payload?.frecuenciaCardiaca != null && payload.frecuenciaCardiaca !== '' ? Number(payload.frecuenciaCardiaca) : null,
    },
  });

  return { tipo: 'nota_consulta', registroId: nota.id, mensaje: 'Nota médica externa registrada en el historial de INTEGRA.' };
}

async function asignarHorarioFicha(medicoSesion, { id, origen, fecha, hora, observaciones, validarDisponibilidad = false }) {
  const numId = Number(id);
  if (!Number.isSafeInteger(numId) || numId < 1) {
    throw new ApiError(400, 'ficha_invalida', 'Identificador de ficha no válido.');
  }
  const fechaIso = String(fecha || '').trim();
  const horaTxt = String(hora || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIso) || !/^\d{2}:\d{2}$/.test(horaTxt)) {
    throw new ApiError(400, 'horario_invalido', 'Seleccione una fecha (AAAA-MM-DD) y hora (HH:MM) válidas.');
  }
  const medicoNombre = [medicoSesion.nombre, medicoSesion.apellido].filter(Boolean).join(' ').trim() || medicoSesion.usuario;
  const turno = Number(horaTxt.slice(0, 2)) < 13 ? 'manana' : 'tarde';

  if (origen === 'interconsulta') {
    const actual = await prisma.interconsulta.findUnique({ where: { id: numId } });
    if (!actual) throw new ApiError(404, 'ficha_no_encontrada', 'No se encontró la ficha derivada.');
    const notaHorario = `Horario asignado en SISMEDEX: ${fechaIso} ${horaTxt} (${turno}) — Dr. ${medicoNombre}${observaciones ? '. ' + String(observaciones).trim() : ''}`;
    const actualizada = await prisma.interconsulta.update({
      where: { id: numId },
      data: {
        estado: 'programada',
        respuesta: actual.respuesta ? `${actual.respuesta}\n${notaHorario}` : notaHorario,
      },
    });
    return {
      id: actualizada.id,
      origen: 'interconsulta',
      fecha: fechaIso,
      hora: horaTxt,
      turno,
      estado: actualizada.estado,
      mensaje: `Horario asignado: ${fechaIso} a las ${horaTxt}.`,
    };
  }

  const actual = await prisma.reserva.findUnique({ where: { id: numId } });
  if (!actual) throw new ApiError(404, 'ficha_no_encontrada', 'No se encontró la ficha derivada.');

  if (validarDisponibilidad) {
    const conflicto = await prisma.reserva.findFirst({
      where: {
        id: { not: numId },
        medicoId: actual.medicoId,
        fecha: new Date(`${fechaIso}T00:00:00Z`),
        hora: horaTxt,
        estado: { notIn: ['cancelada', 'inasistencia'] },
      },
      select: { id: true },
    });
    if (conflicto) {
      throw new ApiError(409, 'horario_ocupado', `El horario ${fechaIso} ${horaTxt} ya está asignado a otra ficha (#${conflicto.id}).`);
    }
  }

  const obsNueva = [
    actual.observaciones || '',
    `[SISMEDEX ${medicoNombre}] Horario asignado: ${fechaIso} ${horaTxt}`,
    observaciones ? String(observaciones).trim() : '',
  ].filter(Boolean).join(' · ').slice(0, 500);

  const actualizada = await prisma.reserva.update({
    where: { id: numId },
    data: {
      fecha: new Date(`${fechaIso}T00:00:00Z`),
      hora: horaTxt,
      turno,
      estado: 'confirmada',
      observaciones: obsNueva,
    },
  });
  return {
    id: actualizada.id,
    origen: 'reserva',
    fecha: fechaIso,
    hora: horaTxt,
    turno,
    estado: actualizada.estado,
    mensaje: `Horario asignado: ${fechaIso} a las ${horaTxt}.`,
  };
}

/* ═══════════════════════════════════════════════════════════════════════
   Funciones preparadas para futura integración completa con INTEGRA
   (disponibles vía API sin alterar las vistas actuales del sistema)
   ═══════════════════════════════════════════════════════════════════════ */
const SLOTS_ESTANDAR = [
  '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
];

function generarSlotsDesdeRango(horaInicio, horaFin, duracionMinutos = 30) {
  const toMin = h => {
    const [hh, mm] = String(h || '').split(':').map(Number);
    return Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : NaN;
  };
  const inicio = toMin(horaInicio);
  const fin = toMin(horaFin);
  const paso = Math.max(10, Math.min(Number(duracionMinutos) || 30, 120));
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin <= inicio) return [];
  const res = [];
  for (let m = inicio; m < fin; m += paso) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    res.push(`${hh}:${mm}`);
  }
  return res;
}

async function obtenerEstadoIntegracion() {
  const [usuarios, personas, reservas, interconsultas, planificaciones] = await Promise.all([
    prisma.usuario.count(),
    prisma.persona.count(),
    prisma.reserva.count(),
    prisma.interconsulta.count(),
    prisma.planificacionMedica.count(),
  ]);
  return {
    ok: true,
    modo: 'bd_compartida_integra',
    verificadoEn: new Date().toISOString(),
    conteos: { usuarios, personas, reservas, interconsultas, planificaciones },
    capacidades: {
      conexionActivaIntegra: true,
      filtroPorMedicoEspecialidadSede: true,
      numeroFichaFormateado: true,
      verificacionPacienteEnTiempoReal: true,
      disponibilidadRealPorPlanificacion: true,
      reordenamientoAgendaBatch: true,
      webhooksTiempoReal: false,
    },
  };
}

async function verificarPacienteFicha(personaId) {
  const id = Number(personaId);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new ApiError(400, 'paciente_invalido', 'Identificador de paciente no válido.');
  }
  const persona = await prisma.persona.findUnique({
    where: { id },
    include: {
      afiliaciones: {
        orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }],
        take: 1,
      },
      alergias: {
        where: { estado: 'activa' },
        select: { id: true, sustancia: true, gravedad: true },
      },
    },
  });
  if (!persona) {
    throw new ApiError(404, 'paciente_no_encontrado', 'No se encontró el paciente en INTEGRA.');
  }
  const af = Array.isArray(persona.afiliaciones) ? persona.afiliaciones[0] : null;
  return {
    verificadoEn: new Date().toISOString(),
    fuente: 'INTEGRA_BD_TIEMPO_REAL',
    paciente: {
      id: persona.id,
      nombreCompleto: nombreCompleto(persona),
      tipoDocumento: persona.tipoDocumento || 'CI',
      numeroDocumento: persona.numeroDocumento || '',
      complemento: persona.complemento || '',
      ciCompleto: [persona.numeroDocumento, persona.complemento].filter(Boolean).join('-'),
      fechaNacimiento: persona.fechaNacimiento ? persona.fechaNacimiento.toISOString().slice(0, 10) : null,
      sexo: persona.sexo || '',
      telefono: persona.telefono || '',
      email: persona.email || '',
      direccion: persona.direccion || '',
      estadoAfiliacion: af?.estado || 'SIN_REGISTRO',
      numeroPatronal: af?.numeroPatronal || '',
      regional: af?.regional || '',
      alergiasActivas: persona.alergias.length,
      alergias: persona.alergias,
    },
  };
}

async function consultarDisponibilidadAgenda({ fecha, medicoId = null, especialidadId = null }) {
  const fechaIso = String(fecha || new Date().toISOString().slice(0, 10)).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) {
    throw new ApiError(400, 'fecha_invalida', 'Indique una fecha válida en formato AAAA-MM-DD.');
  }
  const fechaDate = new Date(`${fechaIso}T00:00:00Z`);
  const medId = medicoId && Number.isSafeInteger(Number(medicoId)) && Number(medicoId) > 0 ? Number(medicoId) : null;
  const espId = especialidadId && Number.isSafeInteger(Number(especialidadId)) && Number(especialidadId) > 0 ? Number(especialidadId) : null;

  const wherePlan = { fecha: fechaDate, estado: 'activo' };
  const whereRes = { fecha: fechaDate, estado: { notIn: ['cancelada', 'inasistencia'] } };
  if (medId) {
    wherePlan.medicoId = medId;
    whereRes.medicoId = medId;
  }
  if (espId) {
    wherePlan.especialidadId = espId;
    whereRes.especialidadId = espId;
  }

  const [planificaciones, ausencias, reservas] = await Promise.all([
    prisma.planificacionMedica.findMany({ where: wherePlan, orderBy: { horaInicio: 'asc' } }),
    medId
      ? prisma.ausencia.findMany({
          where: {
            medicoId: medId,
            fechaDesde: { lte: fechaDate },
            fechaHasta: { gte: fechaDate },
          },
          select: { id: true, tipo: true, motivo: true },
        })
      : [],
    prisma.reserva.findMany({
      where: whereRes,
      select: { id: true, hora: true, estado: true, personaId: true },
    }),
  ]);

  const ocupadoPorHora = new Map();
  for (const r of reservas) {
    if (r.hora) ocupadoPorHora.set(String(r.hora).slice(0, 5), r);
  }

  let baseHoras = [];
  let origenSlots = 'estandar';
  if (planificaciones.length) {
    origenSlots = 'planificacion_medica';
    const setHoras = new Set();
    for (const pl of planificaciones) {
      for (const h of generarSlotsDesdeRango(pl.horaInicio, pl.horaFin, pl.duracionCitaMinutos)) {
        setHoras.add(h);
      }
    }
    baseHoras = [...setHoras].sort();
  } else {
    baseHoras = [...SLOTS_ESTANDAR];
  }

  const tieneAusencia = ausencias.length > 0;
  const slots = baseHoras.map(hora => {
    const res = ocupadoPorHora.get(hora) || null;
    const turno = Number(hora.slice(0, 2)) < 13 ? 'manana' : 'tarde';
    return {
      hora,
      turno,
      estado: tieneAusencia ? 'ausente' : res ? 'ocupado' : 'disponible',
      reservaId: res?.id || null,
      estadoReserva: res?.estado || null,
    };
  });

  return {
    fecha: fechaIso,
    medicoId: medId,
    especialidadId: espId,
    origenSlots,
    tieneAusencia,
    ausencias,
    slots,
  };
}

async function reordenarAgendaFichas(medicoSesion, { items = [], validarDisponibilidad = true }) {
  if (!Array.isArray(items) || !items.length) {
    throw new ApiError(400, 'agenda_vacia', 'Envíe al menos una ficha para actualizar su horario.');
  }
  if (items.length > 50) {
    throw new ApiError(400, 'limite_excedido', 'Se permite actualizar un máximo de 50 fichas por lote.');
  }

  const horasVistas = new Set();
  const normalizados = items.map((item, idx) => {
    const id = Number(item?.id);
    const origen = item?.origen === 'interconsulta' ? 'interconsulta' : 'reserva';
    const fecha = String(item?.fecha || '').trim();
    const hora = String(item?.hora || '').trim();
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new ApiError(400, 'ficha_invalida', `Ficha inválida en la posición ${idx + 1}.`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{2}:\d{2}$/.test(hora)) {
      throw new ApiError(400, 'horario_invalido', `Fecha u hora inválida en la posición ${idx + 1}.`);
    }
    if (validarDisponibilidad) {
      const clave = `${fecha}|${hora}`;
      if (horasVistas.has(clave)) {
        throw new ApiError(409, 'horario_duplicado_lote', `Dos fichas tienen asignado el mismo horario (${fecha} ${hora}).`);
      }
      horasVistas.add(clave);
    }
    return {
      id,
      origen,
      fecha,
      hora,
      turno: Number(hora.slice(0, 2)) < 13 ? 'manana' : 'tarde',
      observaciones: String(item?.observaciones || '').trim(),
    };
  });

  const medicoNombre = [medicoSesion.nombre, medicoSesion.apellido].filter(Boolean).join(' ').trim() || medicoSesion.usuario;

  const actualizadas = await prisma.$transaction(async tx => {
    const resultados = [];
    for (const f of normalizados) {
      if (f.origen === 'interconsulta') {
        const ic = await tx.interconsulta.findUnique({ where: { id: f.id } });
        if (!ic) throw new ApiError(404, 'ficha_no_encontrada', `No se encontró la interconsulta #${f.id}.`);
        const nota = `Horario reordenado en SISMEDEX: ${f.fecha} ${f.hora} (${f.turno}) — Dr. ${medicoNombre}`;
        const upd = await tx.interconsulta.update({
          where: { id: f.id },
          data: {
            estado: 'programada',
            respuesta: ic.respuesta ? `${ic.respuesta}\n${nota}` : nota,
          },
        });
        resultados.push({ id: upd.id, origen: 'interconsulta', fecha: f.fecha, hora: f.hora, estado: upd.estado });
      } else {
        const r = await tx.reserva.findUnique({ where: { id: f.id } });
        if (!r) throw new ApiError(404, 'ficha_no_encontrada', `No se encontró la reserva #${f.id}.`);
        const upd = await tx.reserva.update({
          where: { id: f.id },
          data: {
            fecha: new Date(`${f.fecha}T00:00:00Z`),
            hora: f.hora,
            turno: f.turno,
            estado: 'confirmada',
            observaciones: [r.observaciones || '', `[SISMEDEX ${medicoNombre}] Agenda: ${f.fecha} ${f.hora}`, f.observaciones]
              .filter(Boolean)
              .join(' · ')
              .slice(0, 500),
          },
        });
        resultados.push({ id: upd.id, origen: 'reserva', fecha: f.fecha, hora: f.hora, estado: upd.estado });
      }
    }
    return resultados;
  });

  return {
    actualizadas: actualizadas.length,
    items: actualizadas,
    mensaje: `Se actualizó el horario de ${actualizadas.length} ficha(s) en INTEGRA.`,
  };
}

module.exports = {
  listarEspecialidadesPublico,
  iniciarSesion,
  obtenerPerfil,
  obtenerResumen,
  listarFichas,
  asignarHorarioFicha,
  buscarPacientes,
  obtenerExpedientePaciente,
  registrarResultado,
  obtenerEstadoIntegracion,
  verificarPacienteFicha,
  consultarDisponibilidadAgenda,
  reordenarAgendaFichas,
};
