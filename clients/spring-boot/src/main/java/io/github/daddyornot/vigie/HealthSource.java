package io.github.daddyornot.vigie;

import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.springframework.boot.health.contributor.CompositeHealthContributor;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthContributor;
import org.springframework.boot.health.contributor.HealthContributors;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.boot.health.contributor.Status;
import io.github.daddyornot.vigie.VigieReport.Level;
import io.github.daddyornot.vigie.VigieReport.Unit;

/** Les contrôles d'Actuator. Leurs détails ne sont jamais envoyés, sauf la place du disque : ils contiennent des messages d'erreur bruts. */
final class HealthSource implements Part {

    /** Ils parlent du démarrage de l'appli elle-même : si elle envoie ce rapport, ils n'apprennent rien. */
    private static final Set<String> SKIPPED = Set.of("ping", "livenessState", "readinessState");

    private static final Map<String, String> LABELS = Map.of(
            "db", "Base de données",
            "database", "Base de données",
            "diskSpace", "Disque",
            "mail", "E-mails",
            "redis", "Redis",
            "ssl", "Certificats");

    private static final Map<String, String> DESCRIPTIONS = Map.of(
            "db", "L’appli arrive à interroger sa base de données.",
            "database", "L’appli arrive à interroger sa base de données.",
            "diskSpace", "Place prise sur le disque du serveur.",
            "mail", "Le serveur d’envoi des e-mails accepte la connexion.",
            "redis", "L’appli arrive à joindre Redis.",
            "ssl", "Les certificats de l’appli sont valables.");

    private final Supplier<Stream<HealthContributors.Entry>> contributors;
    private final Map<String, String> labels;

    HealthSource(Supplier<Stream<HealthContributors.Entry>> contributors, Map<String, String> labels) {
        this.contributors = contributors;
        this.labels = labels;
    }

    @Override
    public String name() {
        return "santé";
    }

    @Override
    public void report(VigieReport report) {
        for (var entry : contributors.get().toList()) {
            var name = entry.name();
            if (SKIPPED.contains(name)) continue;
            var label = labels.getOrDefault(name, LABELS.getOrDefault(name, name));
            var start = System.nanoTime();
            var health = read(entry.contributor());
            var took = Duration.ofNanos(System.nanoTime() - start);
            if (name.equals("diskSpace") && disk(report, label, health)) continue;
            var status = health.getStatus();
            var id = VigieReport.toId(name);
            var check = report.check(id, label, level(status), words(status)).check(id).duration(took);
            var description = DESCRIPTIONS.get(name);
            if (description != null) check.description(description);
        }
    }

    private static Health read(HealthContributor contributor) {
        try {
            return switch (contributor) {
                case HealthIndicator one -> one.health();
                case CompositeHealthContributor many -> many.stream()
                        .map(e -> read(e.contributor()))
                        .max((a, b) -> level(a.getStatus()).compareTo(level(b.getStatus())))
                        .orElseGet(() -> Health.unknown().build());
            };
        } catch (RuntimeException e) {
            return Health.unknown().build();
        }
    }

    private static boolean disk(VigieReport report, String label, Health health) {
        if (!(health.getDetails().get("total") instanceof Long total) || !(health.getDetails().get("free") instanceof Long free)) return false;
        if (total <= 0) return false;
        long used = Math.round(100d * (total - free) / total);
        var level = level(health.getStatus());
        report.check("disk", label, level, used + " % utilisé" + (level == Level.OK ? "" : ", presque plein"))
                .check("disk").description(DESCRIPTIONS.get("diskSpace")).fact("Libre", size(free) + " sur " + size(total));
        report.metric("disk", label, used, Unit.PERCENT);
        return true;
    }

    private static String size(long bytes) {
        double go = bytes / 1024d / 1024 / 1024;
        return go < 10 ? String.format(Locale.FRANCE, "%.1f Go", go) : Math.round(go) + " Go";
    }

    private static Level level(Status status) {
        if (Status.UP.equals(status)) return Level.OK;
        return Status.DOWN.equals(status) || Status.OUT_OF_SERVICE.equals(status) ? Level.BAD : Level.WARN;
    }

    private static String words(Status status) {
        if (Status.UP.equals(status)) return "Répond";
        if (Status.DOWN.equals(status)) return "Ne répond pas";
        return Status.OUT_OF_SERVICE.equals(status) ? "Hors service" : "État inconnu";
    }
}
