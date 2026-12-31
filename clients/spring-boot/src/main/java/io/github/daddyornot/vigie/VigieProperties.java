package io.github.daddyornot.vigie;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import io.github.daddyornot.vigie.VigieReport.Page;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Réglages du starter.
 *
 * @param url adresse de Vigie, en https
 * @param key clé de l'appli, donnée par Vigie à l'ajout. Vide : rien n'est envoyé
 * @param version version affichée. Par défaut, celle du projet Maven ou Gradle
 * @param jobs nom affiché d'une tâche, si {@code @VigieJob} ne convient pas : nom du batch, ou « Classe.methode »
 * @param checks nom affiché de chaque contrôle de santé, par nom de contrôle Actuator
 * @param pages page de l'appli où régler chaque rubrique ({@code clients}, {@code jobs}, {@code features}, {@code health}) : le
 *     chemin seul, par exemple « /exploitation/taches »
 * @param services nom affiché de chaque service externe appelé par l'appli, par nom de domaine : « api.exemple.fr ». Les
 *     autres sont comptés ensemble, sans être nommés
 * @param hidden identifiants de tâches, de contrôles ou de mesures à ne pas envoyer
 */
@ConfigurationProperties("vigie")
public record VigieProperties(
        String url,
        String key,
        String version,
        Map<String, String> jobs,
        Map<String, String> checks,
        Map<Page, String> pages,
        Map<String, String> services,
        Set<String> hidden) {

    public VigieProperties {
        jobs = jobs == null ? Map.of() : new LinkedHashMap<>(jobs);
        checks = checks == null ? Map.of() : new LinkedHashMap<>(checks);
        pages = pages == null ? Map.of() : new LinkedHashMap<>(pages);
        services = services == null ? Map.of() : new LinkedHashMap<>(services);
        hidden = hidden == null ? Set.of() : Set.copyOf(hidden);
    }

    /** La clé ne doit apparaître dans aucun journal. */
    @Override
    public String toString() {
        return "VigieProperties[url=" + url + "]";
    }
}
