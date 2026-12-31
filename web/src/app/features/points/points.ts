import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DashboardStore } from '../../core/state/dashboard-store';
import { PointList } from '../../shared/point-list';
import { StatusLine } from '../../shared/status-line';

@Component({
  selector: 'app-points',
  imports: [PointList, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Points à régler</h1>
      @if (store.points().length) {
        <section class="urgent"><app-point-list [points]="store.points()" /></section>
      } @else {
        <app-status-line tone="good" text="Rien à régler." />
      }
    </div>
  `,
})
export class Points {
  protected readonly store = inject(DashboardStore);
}
