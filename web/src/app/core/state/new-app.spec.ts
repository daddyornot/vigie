import { appView } from '../../testing';
import { addressOf, envOf, lookFor } from './new-app';

describe('nouvelle appli', () => {
  it('comprend une adresse tapée à la main, et refuse ce qui n’est pas sûr', () => {
    expect(addressOf(' monsite.fr ')).toBe('https://monsite.fr/');
    expect(addressOf('https://monsite.fr/accueil')).toBe('https://monsite.fr/accueil');
    for (const bad of ['', 'monsite', 'mon site.fr', 'http://monsite.fr', 'javascript:alert(1)', 'https://moi:secret@monsite.fr'])
      expect(addressOf(bad), bad).toBeNull();
  });

  it('reconnaît un staging, et prend une couleur et une icône libres', () => {
    expect(envOf('https://staging.phare.example/')).toBe('staging');
    expect(envOf('https://phare-preprod.example/')).toBe('staging');
    expect(envOf('https://phare.example/staging')).toBe('production');
    expect(lookFor([appView({ color: 'terre', icon: 'lune' })])).toEqual({ color: 'miel', icon: 'raquette' });
  });
});
