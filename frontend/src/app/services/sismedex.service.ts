import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../environments/environment';

export interface MedicoExternoSesion {
  id: number;
  usuario: string;
  nombre: string;
  apellido: string;
  nombreCompleto: string;
  email: string;
  cargo: string;
  telefono: string;
  rolCodigo: string;
  rolNombre: string;
  establecimientoId: number | null;
  establecimientoNombre: string;
  especialidadId?: number | null;
  especialidadNombre?: string;
}

export interface ResumenSisMedEx {
  fechaConsulta: string;
  kpis: {
    fichasHoy: number;
    interconsultasPendientes: number;
    solicitudesLabPendientes: number;
    solicitudesImagenPendientes: number;
    resultadosEmitidos: number;
  };
  especialidades: { id: number; nombre: string }[];
}

export interface PacienteBasico {
  id: number;
  nombreCompleto: string;
  tipoDocumento: string;
  numeroDocumento: string;
  ciCompleto: string;
  fechaNacimiento: string | null;
  sexo: string;
  telefono: string;
  email: string;
  estadoAfiliacion: string;
  matricula: string;
  cargo: string;
  regional: string;
  alergiasActivas: number;
}

export interface FichaDerivada {
  uid: string;
  id: number;
  numeroFicha?: string;
  origen: 'reserva' | 'interconsulta';
  pacienteId: number | null;
  pacienteNombre: string;
  ci: string;
  telefono?: string;
  estadoAfiliacion?: string;
  numeroPatronal?: string;
  especialidad: string;
  medico: string;
  motivo: string;
  fecha: string;
  hora: string;
  turno: string;
  urgente: boolean;
  estado: string;
}

export interface EstadoIntegracionSisMedEx {
  ok: boolean;
  modo: string;
  verificadoEn: string;
  conteos: { usuarios: number; personas: number; reservas: number; interconsultas: number; planificaciones: number };
  capacidades: Record<string, boolean>;
}

export interface SlotAgendaDisponible {
  hora: string;
  turno: string;
  estado: 'disponible' | 'ocupado' | 'ausente';
  reservaId: number | null;
  estadoReserva: string | null;
}

export interface DisponibilidadAgendaResp {
  fecha: string;
  medicoId: number | null;
  especialidadId: number | null;
  origenSlots: 'planificacion_medica' | 'estandar';
  tieneAusencia: boolean;
  ausencias: { id: number; tipo: string; motivo: string }[];
  slots: SlotAgendaDisponible[];
}

export interface FichaReserva {
  id: number;
  tipo: 'reserva';
  pacienteId: number;
  pacienteNombre: string;
  ci: string;
  especialidad: string;
  medico: string;
  fecha: string;
  hora: string;
  turno: string;
  modalidad: string;
  estado: string;
  observaciones: string;
}

export interface FichaInterconsulta {
  id: number;
  tipo: 'interconsulta';
  pacienteId: number | null;
  pacienteNombre: string;
  especialidad: string;
  medicoSolicitante: string;
  medicoAsignado: string;
  motivo: string;
  urgente: boolean;
  estado: string;
  fechaSolicitud: string;
  fechaRespuesta: string | null;
  respuesta: string;
}

export interface ExpedientePaciente {
  paciente: PacienteBasico;
  alergias: { id: number; tipo: string; sustancia: string; reaccion: string; gravedad: string; observaciones: string }[];
  fichas: { id: number; fecha: string; hora: string; turno: string; especialidad: string; medico: string; estado: string; observaciones: string }[];
  interconsultas: { id: number; especialidad: string; medicoSolicitante: string; motivo: string; urgente: boolean; estado: string; fechaSolicitud: string; fechaRespuesta: string | null; respuesta: string }[];
  notasConsulta: {
    id: number; fecha: string | null; subjetivo: string; objetivo: string; analisis: string; plan: string;
    indicaciones: string; observaciones: string; peso: number | null; talla: number | null;
    temperatura: number | null; presionArterial: string; saturacion: number | null; frecuenciaCardiaca: number | null;
  }[];
  laboratorio: {
    solicitudes: { id: number; estudios: string[]; medicoSolicitante: string; fecha: string; hora: string; estado: string; urgente: boolean }[];
    resultados: { id: number; solicitudId: number | null; estudio: string; fecha: string; valores: any; estado: string; medicoSolicitante: string }[];
  };
  imagenologia: {
    solicitudes: { id: number; estudio: string; tipo: string; medicoSolicitante: string; fecha: string; estado: string; urgente: boolean }[];
    informes: { id: number; solicitudId: number | null; estudio: string; fecha: string; radiologo: string; hallazgos: string; conclusion: string; estado: string }[];
  };
}

const TOKEN_KEY = 'sismedex_token';
const MEDICO_KEY = 'sismedex_medico';
const TEMA_KEY = 'sismedex_tema';
const MOTION_KEY = 'sismedex_motion_paused';

@Injectable({ providedIn: 'root' })
export class SisMedExService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/sismedex`;

  private headers(): HttpHeaders {
    const token = localStorage.getItem(TOKEN_KEY) || '';
    return new HttpHeaders(token ? { Authorization: `Bearer ${token}` } : {});
  }

  get token(): string {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  get medicoActual(): MedicoExternoSesion | null {
    try {
      const raw = localStorage.getItem(MEDICO_KEY);
      return raw ? (JSON.parse(raw) as MedicoExternoSesion) : null;
    } catch {
      return null;
    }
  }

  get modoOscuro(): boolean {
    const guardado = localStorage.getItem(TEMA_KEY);
    return guardado ? guardado === 'oscuro' : true;
  }

  get movimientoPausado(): boolean {
    return localStorage.getItem(MOTION_KEY) === '1';
  }

  alternarMovimiento(): boolean {
    const nuevo = !this.movimientoPausado;
    localStorage.setItem(MOTION_KEY, nuevo ? '1' : '0');
    return nuevo;
  }

  aplicarTema(oscuro: boolean): void {
    document.documentElement.classList.toggle('ion-palette-dark', oscuro);
    localStorage.setItem(TEMA_KEY, oscuro ? 'oscuro' : 'claro');
  }

  listarEspecialidades(): Observable<{ id: number; nombre: string }[]> {
    return this.http
      .get<{ data: { id: number; nombre: string }[] }>(`${this.base}/especialidades`)
      .pipe(map(r => r.data));
  }

  iniciarSesion(usuario: string, contrasena: string, especialidadId?: number | null): Observable<{ token: string; medico: MedicoExternoSesion }> {
    return this.http
      .post<{ data: { token: string; medico: MedicoExternoSesion } }>(`${this.base}/auth/login`, {
        usuario,
        contrasena,
        especialidadId: especialidadId || null,
      })
      .pipe(
        map(r => r.data),
        tap(data => {
          localStorage.setItem(TOKEN_KEY, data.token);
          localStorage.setItem(MEDICO_KEY, JSON.stringify(data.medico));
        })
      );
  }

  cerrarSesion(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(MEDICO_KEY);
  }

  resumen(): Observable<ResumenSisMedEx> {
    return this.http.get<{ data: ResumenSisMedEx }>(`${this.base}/resumen`, { headers: this.headers() }).pipe(map(r => r.data));
  }

  listarFichas(q = '', estado = 'todos', tipo = 'todas'): Observable<{ fichasDerivadas: FichaDerivada[]; reservas: FichaReserva[]; interconsultas: FichaInterconsulta[] }> {
    return this.http
      .get<{ data: { fichasDerivadas: FichaDerivada[]; reservas: FichaReserva[]; interconsultas: FichaInterconsulta[] } }>(`${this.base}/fichas`, {
        headers: this.headers(),
        params: { q, estado, tipo },
      })
      .pipe(map(r => r.data));
  }

  asignarHorario(id: number, origen: 'reserva' | 'interconsulta', fecha: string, hora: string, observaciones = ''): Observable<{ id: number; origen: string; fecha: string; hora: string; turno: string; estado: string; mensaje: string }> {
    return this.http
      .patch<{ data: { id: number; origen: string; fecha: string; hora: string; turno: string; estado: string; mensaje: string } }>(
        `${this.base}/fichas/${id}/horario`,
        { origen, fecha, hora, observaciones },
        { headers: this.headers() }
      )
      .pipe(map(r => r.data));
  }

  buscarPacientes(q = ''): Observable<PacienteBasico[]> {
    return this.http
      .get<{ data: PacienteBasico[] }>(`${this.base}/pacientes/buscar`, {
        headers: this.headers(),
        params: { q },
      })
      .pipe(map(r => r.data));
  }

  expediente(personaId: number): Observable<ExpedientePaciente> {
    return this.http
      .get<{ data: ExpedientePaciente }>(`${this.base}/pacientes/${personaId}/expediente`, { headers: this.headers() })
      .pipe(map(r => r.data));
  }

  registrarResultado(payload: Record<string, any>): Observable<{ tipo: string; registroId: number; mensaje: string }> {
    return this.http
      .post<{ data: { tipo: string; registroId: number; mensaje: string } }>(`${this.base}/resultados`, payload, {
        headers: this.headers(),
      })
      .pipe(map(r => r.data));
  }

  /* Métodos preparados para futura integración completa (sin efecto visual actual) */
  estadoIntegracion(): Observable<EstadoIntegracionSisMedEx> {
    return this.http
      .get<{ data: EstadoIntegracionSisMedEx }>(`${this.base}/integracion/estado`, { headers: this.headers() })
      .pipe(map(r => r.data));
  }

  verificarPaciente(personaId: number): Observable<{ verificadoEn: string; fuente: string; paciente: PacienteBasico }> {
    return this.http
      .get<{ data: { verificadoEn: string; fuente: string; paciente: PacienteBasico } }>(
        `${this.base}/pacientes/${personaId}/verificacion`,
        { headers: this.headers() }
      )
      .pipe(map(r => r.data));
  }

  consultarDisponibilidadAgenda(fecha: string, medicoId?: number | null, especialidadId?: number | null): Observable<DisponibilidadAgendaResp> {
    const params: Record<string, string> = { fecha };
    if (medicoId) params['medicoId'] = String(medicoId);
    if (especialidadId) params['especialidadId'] = String(especialidadId);
    return this.http
      .get<{ data: DisponibilidadAgendaResp }>(`${this.base}/agenda/disponibilidad`, {
        headers: this.headers(),
        params,
      })
      .pipe(map(r => r.data));
  }

  reordenarAgenda(
    items: { id: number; origen: 'reserva' | 'interconsulta'; fecha: string; hora: string; observaciones?: string }[],
    validarDisponibilidad = true
  ): Observable<{ actualizadas: number; items: { id: number; origen: string; fecha: string; hora: string; estado: string }[]; mensaje: string }> {
    return this.http
      .post<{ data: { actualizadas: number; items: { id: number; origen: string; fecha: string; hora: string; estado: string }[]; mensaje: string } }>(
        `${this.base}/agenda/reordenar`,
        { items, validarDisponibilidad },
        { headers: this.headers() }
      )
      .pipe(map(r => r.data));
  }
}
