import { Component, Input } from '@angular/core';

@Component({
  standalone: false,
  selector: 'app-ambient-glass',
  templateUrl: './ambient-glass.component.html',
  styleUrls: ['./ambient-glass.component.scss'],
})
export class AmbientGlassComponent {
  @Input() pausado = false;
}
