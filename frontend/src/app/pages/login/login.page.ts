import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Router } from '@angular/router';
import { SisMedExService } from '../../services/sismedex.service';

@Component({
  standalone: false,
  selector: 'app-smx-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
})
export class LoginPage implements OnInit, AfterViewInit, OnDestroy {
  private readonly api = inject(SisMedExService);
  private readonly router = inject(Router);

  @ViewChild('logoTarget', { read: ElementRef }) logoTarget?: ElementRef<HTMLElement>;

  especialidades: { id: number; nombre: string }[] = [];
  especialidadId: number | null = null;
  cargandoEspecialidades = false;
  usuario = '';
  contrasena = '';
  mostrarClave = false;
  cargando = false;
  error = '';
  oscuro = false;

  /** Secuencia de entrada: 'hero' (logo grande centrado) → 'settling' (viaja a su lugar) → 'done' */
  introFase: 'hero' | 'settling' | 'done' = 'hero';
  heroTransform = 'translate3d(-50%, -50%, 0) scale(1.42)';
  private timers: number[] = [];

  ngOnInit(): void {
    this.oscuro = this.api.modoOscuro;
    if (this.api.token && this.api.medicoActual) {
      void this.router.navigateByUrl('/dashboard', { replaceUrl: true });
      return;
    }

    const reduceMotion = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      this.introFase = 'done';
    }

    this.cargandoEspecialidades = true;
    this.api.listarEspecialidades().subscribe({
      next: lista => {
        this.especialidades = lista || [];
        this.cargandoEspecialidades = false;
      },
      error: () => {
        this.especialidades = [];
        this.cargandoEspecialidades = false;
      },
    });
  }

  ngAfterViewInit(): void {
    if (this.introFase === 'done') return;

    // 1. Mantener el logo protagonista brevemente y luego calcular su posición final exacta
    const t1 = window.setTimeout(() => {
      const target = this.logoTarget?.nativeElement;
      if (target) {
        const rect = target.getBoundingClientRect();
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        const targetCx = rect.left + rect.width / 2;
        const targetCy = rect.top + rect.height / 2;
        const baseWidth = Math.min(320, window.innerWidth * 0.72);
        const scale = baseWidth > 0 ? Math.min(1, rect.width / baseWidth) : 1;
        const dx = Math.round(targetCx - cx);
        const dy = Math.round(targetCy - cy);
        this.heroTransform = `translate3d(calc(-50% + ${dx}px), calc(-50% + ${dy}px), 0) scale(${scale.toFixed(4)})`;
      }
      this.introFase = 'settling';
    }, 520);

    // 2. Terminar transición, mostrar el logo fijo real y liberar la capa de intro
    const t2 = window.setTimeout(() => {
      this.introFase = 'done';
    }, 1480);

    this.timers.push(t1, t2);
  }

  ngOnDestroy(): void {
    this.timers.forEach(id => window.clearTimeout(id));
    this.timers = [];
  }

  alternarTema(): void {
    this.oscuro = !this.oscuro;
    this.api.aplicarTema(this.oscuro);
  }

  ingresar(): void {
    this.error = '';
    if (!this.especialidadId) {
      this.error = 'Seleccione la especialidad médica que va a atender.';
      return;
    }
    if (!this.usuario.trim() || !this.contrasena.trim()) {
      this.error = 'Ingrese su usuario y contraseña.';
      return;
    }
    this.cargando = true;
    this.api.iniciarSesion(this.usuario.trim(), this.contrasena, this.especialidadId).subscribe({
      next: () => {
        this.cargando = false;
        void this.router.navigateByUrl('/dashboard', { replaceUrl: true });
      },
      error: (err) => {
        this.cargando = false;
        this.error = err?.error?.error?.message || 'No se pudo iniciar sesión. Verifique sus credenciales.';
      },
    });
  }
}
