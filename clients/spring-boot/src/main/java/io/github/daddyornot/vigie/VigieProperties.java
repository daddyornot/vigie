package io.github.daddyornot.vigie;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Réglages du starter.
 *
 * @param url adresse de Vigie, en https
 * @param key clé de l'appli, donnée par Vigie à l'ajout. Vide : rien n'est envoyé
 * @param version version affichée. Par défaut, celle du projet Maven ou Gradle
 * @param jobs nom affiché d'une tâche, si {@code @VigieJob} ne convient pas : nom du batch, ou « Classe.methode »
 * @param checks nom affiché de chaque contrôle de santé, par nom de contrôle Actuator
 * @param hidden identifiants de tâches ou de contrôles à ne pas envoyer
 */
@ConfigurationProperties("vigie")
public record VigieProperties(
        String url, String key, String version, Map<String, String> jobs, Map<String, String> checks, Set<String> hidden) {

    public VigieProperties {
        jobs = jobs == null ? Map.of() : new LinkedHashMap<>(jobs);
        checks = checks == null ? Map.of() : new LinkedHashMap<>(checks);
        hidden = hidden == null ? Set.of() : Set.copyOf(hidden);
    }

    /** La clé ne doit apparaître dans aucun journal. */
    @Override
    public String toString() {
        return "VigieProperties[url=" + url + "]";
    }
}
