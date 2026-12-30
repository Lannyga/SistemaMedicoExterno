import { Component, OnInit, inject } from '@angular/core';
import { SisMedExService } from './services/sismedex.service';

@Component({
  standalone: false,
  selector: 'app-root',
  template: '<ion-app><app-ambient-glass [pausado]="api.movimientoPausado"></app-ambient-glass><ion-router-outlet></ion-router-outlet></ion-app>',
})
export class AppComponent implements OnInit {
  readonly api = inject(SisMedExService);

  ngOnInit(): void {
    this.api.aplicarTema(this.api.modoOscuro);
  }
}
