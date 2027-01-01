import { Service } from '@angular/core';
import { Remembered } from '../../core/device/remembered';

/** Tous les groupes d'une liste sont ouverts, sauf ceux que tu replies : cet appareil les retient, appli par appli. */
@Service()
export class FoldedGroups {
  private readonly folded = new Remembered('vigie.groups');

  isFolded(list: string, title: string): boolean {
    return this.folded.get(`${list} ${title}`);
  }

  fold(list: string, title: string, folded: boolean): void {
    this.folded.set(`${list} ${title}`, folded);
  }
}
