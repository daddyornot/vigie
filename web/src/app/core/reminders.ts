/** Rythmes proposés, en mois. */
export const RHYTHMS = [1, 3, 6, 12, 24] as const;

export function rhythmName(months: number): string {
  if (months === 1) return 'Tous les mois';
  if (months === 12) return 'Tous les ans';
  return months % 12 ? `Tous les ${months} mois` : `Tous les ${months / 12} ans`;
}

/** Ce qui s'oublie le plus souvent. Des idées à ajuster, pas des obligations. */
export const IDEAS = [
  { title: 'Relire le registre des traitements', everyMonths: 12 },
  { title: 'Tester une restauration', everyMonths: 3 },
  { title: 'S’exercer à une fuite de données', everyMonths: 12 },
  { title: 'Changer les mots de passe et les clés', everyMonths: 12 },
] as const;
