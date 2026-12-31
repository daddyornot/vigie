import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { linePath, type Trend } from '../../core/reading/trends';

@Component({
  selector: 'app-trend-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="panel trend">
      <figcaption>
        <h2>{{ trend().title }}</h2>
        <p class="headline">
          <strong>{{ trend().value }}</strong> <span class="muted">{{ trend().note }}</span>
        </p>
      </figcaption>
      <p class="readout muted" aria-hidden="true">
        @if (picked(); as p) {
          {{ p.when }} : {{ p.text }}
        } @else {
          Maximum de l’échelle : {{ trend().top }}
        }
      </p>
      <div
        class="plot"
        [class.dense]="trend().points.length > 60"
        [class.strip]="trend().kind === 'strip'"
        aria-hidden="true"
        (pointerleave)="leave($event)"
      >
        @if (trend().kind === 'line') {
          <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path [attr.d]="path()" /></svg>
        }
        @for (p of trend().points; track $index) {
          <span [class.on]="at() === $index" (pointerenter)="at.set($index)">
            @if (trend().kind !== 'line' && p.height !== null) {
              <i
                [class.bad]="p.bad"
                [class.now]="p.partial"
                [style.height.%]="trend().kind === 'strip' && p.bad ? 100 : p.height * 100"
              ></i>
            }
          </span>
        }
      </div>
      <div class="axis" aria-hidden="true">
        <span>{{ trend().points[0]?.when }}</span><span>{{ trend().points.at(-1)?.when }}</span>
      </div>
      <details>
        <summary>
          Voir les valeurs<span class="sr-only"> : {{ trend().title }}</span>
        </summary>
        <dl class="facts">
          @for (p of known(); track $index) {
            <div>
              <dt>{{ p.when }}</dt>
              <dd>{{ p.text }}</dd>
            </div>
          }
        </dl>
      </details>
    </figure>
  `,
})
export class TrendChart {
  readonly trend = input.required<Trend>();
  /** Jour survolé ou touché. Oublié dès que la courbe change. */
  protected readonly at = linkedSignal<Trend, number | null>({ source: this.trend, computation: () => null });
  protected readonly picked = computed(() => this.trend().points[this.at() ?? -1]);
  protected readonly path = computed(() => linePath(this.trend().points));
  /** Au doigt, la valeur reste affichée une fois le doigt levé. */
  protected leave(event: PointerEvent): void {
    if (event.pointerType !== 'touch') this.at.set(null);
  }
  protected readonly known = computed(() =>
    this.trend()
      .points.filter((p) => p.height !== null)
      .toReversed(),
  );
}
