import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  ExpedientePaciente,
  FichaDerivada,
  MedicoExternoSesion,
  PacienteBasico,
  ResumenSisMedEx,
  SisMedExService,
} from '../../services/sismedex.service';

export type VistaSisMedEx = 'inicio' | 'fichas' | 'pacientes' | 'resultados';

export interface EventoTimeline {
  id: string;
  tipo: 'ficha' | 'interconsulta' | 'nota' | 'laboratorio' | 'imagenologia';
  tipoEtiqueta: string;
  fecha: string;
  titulo: string;
  subtitulo: string;
  detalle: string;
  estado: string;
  urgente?: boolean;
  expandido?: boolean;
}

@Component({
  standalone: false,
  selector: 'app-smx-dashboard',
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss'],
})
export class DashboardPage implements OnInit, OnDestroy {
  private readonly api = inject(SisMedExService);
  private readonly router = inject(Router);

  medico: MedicoExternoSesion | null = null;
  vista: VistaSisMedEx = 'inicio';
  menuColapsado = false;
  perfilAbierto = false;
  avatarFoto = '';
  errorFoto = '';
  consultorioDireccion = '';
  oscuro = true;
  movimientoPausado = false;
  busquedaGlobal = '';
  ahora = new Date();
  private relojTimer: number | null = null;

  @ViewChild('perfilWrap') perfilWrap?: ElementRef<HTMLElement>;

  resumen: ResumenSisMedEx | null = null;
  cargando = false;
  error = '';
  exito = '';

  // Fichas derivadas (vista unificada sin separación)
  busquedaFichas = '';
  filtroEstadoFichas: 'todas' | 'pendientes' | 'urgentes' | 'programadas' = 'todas';
  fichasDerivadas: FichaDerivada[] = [];

  // Asignación de horario según disponibilidad del doctor
  fichaEnHorario: FichaDerivada | null = null;
  horarioFecha = '';
  horarioHora = '09:00';
  horarioObs = '';
  guardandoHorario = false;
  readonly slotsDisponibles = [
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
    '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
  ];

  // Pacientes e historial (Master-Detail + PatientBanner + Timeline)
  busquedaPaciente = '';
  pacientes: PacienteBasico[] = [];
  expediente: ExpedientePaciente | null = null;
  cargandoExpediente = false;
  tabExpediente: 'timeline' | 'resumen' | 'fichas' | 'notas' | 'lab' | 'imagen' = 'timeline';
  filtroTimeline: 'todos' | EventoTimeline['tipo'] = 'todos';
  eventosTimeline: EventoTimeline[] = [];

  // Resultados y análisis (modular)
  formResultado = {
    tipo: 'nota_consulta' as 'nota_consulta' | 'interconsulta' | 'laboratorio' | 'imagenologia',
    pacienteId: 0,
    pacienteNombre: '',
    interconsultaId: null as number | null,
    solicitudId: null as number | null,
    estudio: '',
    subjetivo: '',
    objetivo: '',
    analisis: '',
    plan: '',
    indicaciones: '',
    resumen: '',
    hallazgos: '',
    conclusion: '',
    observaciones: '',
    presionArterial: '',
    temperatura: '',
    saturacion: '',
    frecuenciaCardiaca: '',
  };
  guardandoResultado = false;

  get fichasFiltradas(): FichaDerivada[] {
    if (this.filtroEstadoFichas === 'urgentes') return this.fichasDerivadas.filter(f => f.urgente);
    if (this.filtroEstadoFichas === 'pendientes') {
      return this.fichasDerivadas.filter(f => ['pendiente', 'PENDIENTE'].includes(f.estado));
    }
    if (this.filtroEstadoFichas === 'programadas') {
      return this.fichasDerivadas.filter(f => ['programada', 'confirmada'].includes(f.estado.toLowerCase()));
    }
    return this.fichasDerivadas;
  }

  get fichasPrioritarias(): FichaDerivada[] {
    return this.fichasDerivadas.slice(0, 6);
  }

  get timelineFiltrado(): EventoTimeline[] {
    if (this.filtroTimeline === 'todos') return this.eventosTimeline;
    return this.eventosTimeline.filter(e => e.tipo === this.filtroTimeline);
  }

  get pacienteSeleccionadoForm(): PacienteBasico | undefined {
    return this.pacientes.find(p => p.id === Number(this.formResultado.pacienteId));
  }

  ngOnInit(): void {
    this.oscuro = this.api.modoOscuro;
    this.movimientoPausado = this.api.movimientoPausado;
    this.medico = this.api.medicoActual;
    if (!this.api.token || !this.medico) {
      void this.router.navigateByUrl('/login', { replaceUrl: true });
      return;
    }
    this.horarioFecha = new Date().toISOString().slice(0, 10);
    this.cargarAvatarLocal();
    this.cargarDireccionLocal();
    this.relojTimer = window.setInterval(() => {
      this.ahora = new Date();
    }, 1000);
    this.cargarResumen();
    this.cargarFichas();
    this.buscarPacientes();
  }

  ngOnDestroy(): void {
    if (this.relojTimer !== null) {
      window.clearInterval(this.relojTimer);
      this.relojTimer = null;
    }
  }

  private get direccionStorageKey(): string {
    return `sismedex_consultorio_${this.medico?.usuario || 'default'}`;
  }

  private cargarDireccionLocal(): void {
    try {
      this.consultorioDireccion = localStorage.getItem(this.direccionStorageKey) || '';
    } catch {
      this.consultorioDireccion = '';
    }
  }

  guardarDireccionLocal(): void {
    try {
      localStorage.setItem(this.direccionStorageKey, this.consultorioDireccion.trim());
    } catch {
      // ignorar
    }
  }

  private get avatarStorageKey(): string {
    return `sismedex_avatar_${this.medico?.usuario || 'default'}`;
  }

  private cargarAvatarLocal(): void {
    try {
      this.avatarFoto = localStorage.getItem(this.avatarStorageKey) || '';
    } catch {
      this.avatarFoto = '';
    }
  }

  alternarPerfil(event: Event): void {
    event.stopPropagation();
    this.perfilAbierto = !this.perfilAbierto;
    this.errorFoto = '';
  }

  alSeleccionarFoto(event: Event): void {
    this.errorFoto = '';
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.errorFoto = 'Seleccione un archivo de imagen válido (JPG, PNG o WebP).';
      input.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      this.errorFoto = 'La imagen no debe superar los 2 MB.';
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      this.avatarFoto = dataUrl;
      try {
        localStorage.setItem(this.avatarStorageKey, dataUrl);
      } catch {
        this.errorFoto = 'No se pudo guardar la foto en este navegador.';
      }
      input.value = '';
    };
    reader.readAsDataURL(file);
  }

  quitarFoto(): void {
    this.avatarFoto = '';
    this.errorFoto = '';
    try {
      localStorage.removeItem(this.avatarStorageKey);
    } catch {
      // ignorar
    }
  }

  @HostListener('document:click', ['$event'])
  cerrarPerfilFuera(event: MouseEvent): void {
    if (!this.perfilAbierto) return;
    const host = this.perfilWrap?.nativeElement;
    if (host && !host.contains(event.target as Node)) {
      this.perfilAbierto = false;
    }
  }

  @HostListener('document:keydown.escape')
  cerrarPerfilEsc(): void {
    this.perfilAbierto = false;
  }

  cerrarPerfil(): void {
    this.perfilAbierto = false;
  }

  alternarMovimiento(): void {
    this.movimientoPausado = this.api.alternarMovimiento();
  }

  buscarDesdeTopbar(): void {
    const q = this.busquedaGlobal.trim();
    if (!q) return;
    this.busquedaPaciente = q;
    this.vista = 'pacientes';
    this.buscarPacientes();
  }

  alternarTema(): void {
    this.oscuro = !this.oscuro;
    this.api.aplicarTema(this.oscuro);
  }

  irAVista(vista: VistaSisMedEx): void {
    this.vista = vista;
    this.error = '';
    this.exito = '';
    if (vista === 'inicio') { this.cargarResumen(); this.cargarFichas(); }
    if (vista === 'fichas') this.cargarFichas();
    if (vista === 'pacientes' && !this.pacientes.length) this.buscarPacientes();
    if (vista === 'resultados' && !this.pacientes.length) this.buscarPacientes();
  }

  cargarResumen(): void {
    this.cargando = true;
    this.api.resumen().subscribe({
      next: data => { this.resumen = data; this.cargando = false; },
      error: err => { this.manejarError(err); this.cargando = false; },
    });
  }

  cargarFichas(): void {
    this.cargando = true;
    this.api.listarFichas(this.busquedaFichas, 'todos', 'todas').subscribe({
      next: data => {
        this.fichasDerivadas = data.fichasDerivadas || [];
        this.cargando = false;
      },
      error: err => { this.manejarError(err); this.cargando = false; },
    });
  }

  abrirAsignarHorario(ficha: FichaDerivada): void {
    this.fichaEnHorario = ficha;
    this.horarioFecha = ficha.fecha || new Date().toISOString().slice(0, 10);
    this.horarioHora = ficha.hora || '09:00';
    this.horarioObs = '';
    this.error = '';
    this.exito = '';
  }

  cerrarAsignarHorario(): void {
    this.fichaEnHorario = null;
    this.horarioObs = '';
  }

  guardarHorarioAsignado(): void {
    if (!this.fichaEnHorario || !this.horarioFecha || !this.horarioHora) {
      this.error = 'Seleccione fecha y hora para asignar la ficha.';
      return;
    }
    this.guardandoHorario = true;
    this.error = '';
    this.exito = '';
    const f = this.fichaEnHorario;
    this.api.asignarHorario(f.id, f.origen, this.horarioFecha, this.horarioHora, this.horarioObs).subscribe({
      next: res => {
        this.guardandoHorario = false;
        this.exito = res.mensaje;
        this.fichaEnHorario = null;
        this.cargarFichas();
        this.cargarResumen();
      },
      error: err => {
        this.guardandoHorario = false;
        this.manejarError(err);
      },
    });
  }

  buscarPacientes(): void {
    this.cargando = true;
    this.api.buscarPacientes(this.busquedaPaciente).subscribe({
      next: lista => { this.pacientes = lista; this.cargando = false; },
      error: err => { this.manejarError(err); this.cargando = false; },
    });
  }

  abrirExpediente(personaId: number | null): void {
    if (!personaId) return;
    this.vista = 'pacientes';
    this.tabExpediente = 'timeline';
    this.filtroTimeline = 'todos';
    this.cargandoExpediente = true;
    this.error = '';
    this.api.expediente(personaId).subscribe({
      next: exp => {
        this.expediente = exp;
        this.eventosTimeline = this.construirTimeline(exp);
        this.cargandoExpediente = false;
      },
      error: err => { this.manejarError(err); this.cargandoExpediente = false; },
    });
  }

  private construirTimeline(exp: ExpedientePaciente): EventoTimeline[] {
    const eventos: EventoTimeline[] = [];
    for (const f of exp.fichas || []) {
      eventos.push({
        id: `f-${f.id}`,
        tipo: 'ficha',
        tipoEtiqueta: 'Ficha derivada',
        fecha: f.fecha || '',
        titulo: `${f.especialidad} · ${f.hora || 'Sin hora'}`,
        subtitulo: f.medico || 'Por asignar',
        detalle: f.observaciones || `Turno: ${f.turno || '—'} · Estado: ${f.estado}`,
        estado: f.estado,
      });
    }
    for (const ic of exp.interconsultas || []) {
      eventos.push({
        id: `ic-${ic.id}`,
        tipo: 'interconsulta',
        tipoEtiqueta: 'Interconsulta',
        fecha: ic.fechaSolicitud || '',
        titulo: ic.especialidad,
        subtitulo: `Solicita: ${ic.medicoSolicitante || 'INTEGRA'}`,
        detalle: [ic.motivo, ic.respuesta ? `Respuesta: ${ic.respuesta}` : ''].filter(Boolean).join('\n'),
        estado: ic.estado,
        urgente: ic.urgente,
      });
    }
    for (const n of exp.notasConsulta || []) {
      eventos.push({
        id: `n-${n.id}`,
        tipo: 'nota',
        tipoEtiqueta: 'Nota clínica',
        fecha: (n.fecha || '').slice(0, 10),
        titulo: n.analisis ? n.analisis.slice(0, 68) : 'Evaluación médica',
        subtitulo: n.presionArterial ? `PA ${n.presionArterial}${n.temperatura ? ' · ' + n.temperatura + '°C' : ''}` : 'Consulta Externa',
        detalle: [
          n.subjetivo ? `S: ${n.subjetivo}` : '',
          n.objetivo ? `O: ${n.objetivo}` : '',
          n.analisis ? `A: ${n.analisis}` : '',
          n.plan ? `P: ${n.plan}` : '',
          n.observaciones || '',
        ].filter(Boolean).join('\n'),
        estado: 'registrada',
      });
    }
    for (const r of exp.laboratorio?.resultados || []) {
      eventos.push({
        id: `lab-${r.id}`,
        tipo: 'laboratorio',
        tipoEtiqueta: 'Laboratorio',
        fecha: r.fecha || '',
        titulo: r.estudio,
        subtitulo: r.medicoSolicitante || 'Laboratorio Clínico',
        detalle: r.valores?.resumen || 'Resultado emitido.',
        estado: r.estado,
      });
    }
    for (const i of exp.imagenologia?.informes || []) {
      eventos.push({
        id: `img-${i.id}`,
        tipo: 'imagenologia',
        tipoEtiqueta: 'Imagenología',
        fecha: i.fecha || '',
        titulo: i.estudio,
        subtitulo: i.radiologo || 'Imagenología',
        detalle: `Hallazgos: ${i.hallazgos}\nConclusión: ${i.conclusion}`,
        estado: i.estado,
      });
    }
    return eventos.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  }

  alternarEvento(ev: EventoTimeline): void {
    ev.expandido = !ev.expandido;
  }

  alSeleccionarPacienteForm(idRaw: number | string): void {
    const id = Number(idRaw);
    this.formResultado.pacienteId = id;
    const found = this.pacientes.find(p => p.id === id);
    this.formResultado.pacienteNombre = found?.nombreCompleto || '';
  }

  prepararResultadoPara(
    pacienteId: number | null,
    pacienteNombre: string,
    tipo: 'nota_consulta' | 'interconsulta' | 'laboratorio' | 'imagenologia' = 'nota_consulta',
    extra: { interconsultaId?: number; solicitudId?: number; estudio?: string } = {}
  ): void {
    if (!pacienteId) return;
    this.formResultado = {
      ...this.formResultado,
      tipo,
      pacienteId,
      pacienteNombre,
      interconsultaId: extra.interconsultaId ?? null,
      solicitudId: extra.solicitudId ?? null,
      estudio: extra.estudio ?? '',
      resumen: '',
      analisis: '',
      hallazgos: '',
      conclusion: '',
      observaciones: '',
    };
    this.vista = 'resultados';
    this.error = '';
    this.exito = '';
  }

  guardarResultado(): void {
    this.error = '';
    this.exito = '';
    if (!this.formResultado.pacienteId) {
      this.error = 'Seleccione un paciente de la lista.';
      return;
    }
    this.guardandoResultado = true;
    const payload: Record<string, any> = {
      tipo: this.formResultado.tipo,
      pacienteId: Number(this.formResultado.pacienteId),
      interconsultaId: this.formResultado.interconsultaId,
      solicitudId: this.formResultado.solicitudId,
      estudio: this.formResultado.estudio,
      subjetivo: this.formResultado.subjetivo,
      objetivo: this.formResultado.objetivo,
      analisis: this.formResultado.analisis,
      plan: this.formResultado.plan,
      indicaciones: this.formResultado.indicaciones,
      resumen: this.formResultado.resumen || this.formResultado.analisis,
      respuesta: this.formResultado.analisis || this.formResultado.resumen,
      hallazgos: this.formResultado.hallazgos,
      conclusion: this.formResultado.conclusion,
      observaciones: this.formResultado.observaciones,
      presionArterial: this.formResultado.presionArterial,
      temperatura: this.formResultado.temperatura,
      saturacion: this.formResultado.saturacion,
      frecuenciaCardiaca: this.formResultado.frecuenciaCardiaca,
    };

    this.api.registrarResultado(payload).subscribe({
      next: res => {
        this.guardandoResultado = false;
        this.exito = res.mensaje;
        this.cargarResumen();
        if (this.expediente?.paciente.id === Number(this.formResultado.pacienteId)) {
          this.api.expediente(Number(this.formResultado.pacienteId)).subscribe(exp => {
            this.expediente = exp;
            this.eventosTimeline = this.construirTimeline(exp);
          });
        }
      },
      error: err => {
        this.guardandoResultado = false;
        this.manejarError(err);
      },
    });
  }

  claseEstado(estado: string, urgente = false): string {
    if (urgente) return 'is-danger';
    const e = String(estado || '').toLowerCase();
    if (['confirmada', 'programada', 'respondida', 'entregado', 'validado', 'activa', 'activo', 'completada'].includes(e)) return 'is-ok';
    if (['pendiente', 'en_proceso', 'en_curso', 'borrador'].includes(e)) return 'is-warn';
    return 'is-neutral';
  }

  iniciales(nombre: string): string {
    return (nombre || 'P')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(p => p[0]?.toUpperCase() || '')
      .join('');
  }

  textoAlergias(alergias: ExpedientePaciente['alergias']): string {
    return (alergias || []).map(a => `${a.sustancia} (${a.gravedad})`).join(', ');
  }

  cerrarSesion(): void {
    this.api.cerrarSesion();
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  private manejarError(err: any): void {
    if (err?.status === 401) {
      this.cerrarSesion();
      return;
    }
    this.error = err?.error?.error?.message || 'No se pudo completar la operación.';
  }
}
