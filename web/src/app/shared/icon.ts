import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { IconName } from '@contract';

const PATHS = {
  lune: 'M19.500 14.600A8 8 0 0 1 9.400 4.500a8 8 0 1 0 10.100 10.100zM17 4v4M15 6h4',
  raquette:
    'M10.800 15.600A6.700 6.700 0 1 0 8.400 13.200zM8.400 13.200l-4.900 4.900 2.400 2.400 4.900-4.900M20.800 19a1.700 1.700 0 1 1-3.400 0 1.700 1.700 0 0 1 3.400 0z',
  flacon:
    'M9.500 10V4.500a1.500 1.500 0 0 1 1.500-1.500h2a1.500 1.500 0 0 1 1.500 1.500V10M7 10h10v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM7 14.500h10',
  tasse: 'M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM17 9.500h1.500a2.500 2.500 0 0 1 0 5H17M9 4.500v-1M13 4.500v-1',
  feuille: 'M5 19C5 10 10 5 19.500 4.500 19.500 14 14 19 5 19zM5 19l7.500-7.500',
  route: 'M7 20L10 4M17 20L14 4M12 5v2M12 11v2M12 17v2',
  photo: 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 16.500a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400z',
  facture: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.500 8h5M9.500 12h5',
  home: 'M3.500 11L12 4l8.500 7M6 9.500V20h12V9.500M10 20v-5.500h4V20',
  apps: 'M4.500 4.500h5.500v5.500H4.500zM14 4.500h5.500v5.500H14zM4.500 14h5.500v5.500H4.500zM14 14h5.500v5.500H14z',
  metrics: 'M4 4v16h16M7.500 15l4-4.500 3 2.500 5-6.500',
  settings:
    'M4 7h9M18 7h2M4 17h2M11 17h9M15.500 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.500 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  edit: 'M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19zM14 6.500l3.500 3.500',
  open: 'M13.500 4.500h6v6M19.500 4.500L11 13M17.500 13.500v6h-13v-13h6',
  journal: 'M8.500 6H20M8.500 12H20M8.500 18H20M4 6h.1M4 12h.1M4 18h.1',
  plus: 'M12 5v14M5 12h14',
  jobs: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.500l3.500 2',
  features:
    'M8 3h8a3.500 3.500 0 0 1 0 7H8a3.500 3.500 0 0 1 0-7zM8 6.400v.2M8 14h8a3.500 3.500 0 0 1 0 7H8a3.500 3.500 0 0 1 0-7zM16 17.400v.2',
  health: 'M3 12.500h4l2.500-7 4.500 13 2.500-6H21',
  versions: 'M12 16V4M7.500 8.500L12 4l4.500 4.500M4 15v5h16v-5',
  clients:
    'M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.4-3.600 3-5.500 6.500-5.500s6.100 1.900 6.500 5.500M16 5a3.300 3.300 0 0 1 0 6.200M18 14.800c2 .8 3.200 2.600 3.500 5.200',
  link: 'M9.500 14.500l5-5M11 6.500l1.500-1.500a4.600 4.600 0 0 1 6.500 6.500L17.500 13M13 17.500L11.500 19A4.600 4.600 0 0 1 5 12.500L6.500 11',
  chevron: 'M9 5.500l6.500 6.500L9 18.500',
  eye: 'M2.500 12C5 7.500 8.300 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-5.800 6.500-9.500 6.500S5 16.500 2.500 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  check: 'M4.500 12.800l4.800 4.800L19.500 7',
  alert: 'M12 3.500L21.500 20h-19zM12 10v4.500M12 17.300v.1',
} as const satisfies Record<IconName, string> & Record<string, string>;

export type Glyph = keyof typeof PATHS;

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'icon' },
  template: `<svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="path()" /></svg>`,
})
export class Icon {
  readonly name = input.required<Glyph>();
  protected readonly path = computed(() => PATHS[this.name()]);
}
