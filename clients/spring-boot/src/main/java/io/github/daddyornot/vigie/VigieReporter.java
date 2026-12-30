package io.github.daddyornot.vigie;

/**
 * Ce que l'appli ajoute au rapport : fonctions, chiffres métier, clients… Un simple composant Spring suffit.
 *
 * <p>Appelé avant chaque envoi, sur un fil à part. S'il échoue, le reste du rapport part quand même et Vigie signale
 * qu'il en manque une partie. Jamais de donnée personnelle ici : des libellés fixes et des nombres.
 */
@FunctionalInterface
public interface VigieReporter {

    void report(VigieReport report);
}
