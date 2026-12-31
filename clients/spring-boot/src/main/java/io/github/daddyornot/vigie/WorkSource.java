package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieReport.Level;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Supplier;

/**
 * Le travail confié à l'arrière-plan ({@code @Async}) : quand tout est occupé et que rien ne se termine, il s'empile sans
 * qu'aucune page n'échoue. Personne ne le voit avant longtemps.
 */
final class WorkSource implements Part {

    private static final Duration STUCK = Duration.ofMinutes(15);

    private final Supplier<MeterRegistry> registry;
    private final Supplier<Set<String>> schedulers;
    private final Clock clock;
    private final Map<String, Progress> progress = new HashMap<>();

    /**
     * @param schedulers les planificateurs, à laisser de côté : leur file contient les prochains passages, pas du retard. Une
     *     tâche planifiée en retard est déjà signalée.
     */
    WorkSource(Supplier<MeterRegistry> registry, Supplier<Set<String>> schedulers, Clock clock) {
        this.registry = registry;
        this.schedulers = schedulers;
        this.clock = clock;
    }

    /** @param since depuis quand tout est occupé sans que rien ne se termine */
    private record Progress(long done, Instant since) {}

    @Override
    public String name() {
        return "arrière-plan";
    }

    @Override
    public void report(VigieReport report) {
        var meters = registry.get();
        if (meters == null) return;
        var now = clock.instant();
        long waiting = 0;
        long blocked = 0;
        var longest = Duration.ZERO;
        var found = false;
        var skipped = schedulers.get();
        for (var queue : meters.find("executor.queued").gauges()) {
            var name = Objects.requireNonNullElse(queue.getId().getTag("name"), "");
            if (skipped.contains(name)) continue;
            double busy = value(meters, "executor.active", name);
            double size = value(meters, "executor.pool.size", name);
            long queued = Math.round(queue.value());
            found = true;
            var full = size > 0 && busy >= size && queued > 0;
            var done = TrafficSource.count(meters.find("executor.completed").tag("name", name));
            var before = progress.get(name);
            var still = full && before != null && before.done == done ? before : new Progress(done, now);
            progress.put(name, still);
            if (!full) continue;
            waiting += queued;
            var since = Duration.between(still.since, now);
            if (since.compareTo(STUCK) < 0) continue;
            blocked += queued;
            if (since.compareTo(longest) > 0) longest = since;
        }
        if (!found) return;
        var value = blocked > 0
                ? blocked + " en attente, rien de terminé depuis " + longest.toMinutes() + " min"
                : waiting > 0 ? waiting + " en attente" : "Rien en attente";
        report.check("background", "Travail en arrière-plan", blocked > 0 ? Level.BAD : Level.OK, value)
                .check("background")
                .description("Ce que l’appli fait sans faire attendre le visiteur : envois, calculs…");
    }

    private static double value(MeterRegistry meters, String meter, String name) {
        return meters.find(meter).tag("name", name).gauges().stream().mapToDouble(Gauge::value).filter(Double::isFinite).sum();
    }
}
