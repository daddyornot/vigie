package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieReport.Level;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.function.Supplier;

/**
 * Ce qui ressemble à une attaque : mots de passe essayés en série, robot qui cherche une faille, affluence soudaine. Des
 * nombres seulement : ni nom, ni adresse. L'appli ne bloque rien ici, elle prévient.
 */
final class SuspicionSource implements Part {

    /** Quelques visiteurs étourdis n'arrivent pas là en un quart d'heure. */
    private static final long MANY_PASSWORDS = 30;
    private static final long MANY_REFUSED = 300;
    /** Sous ce nombre, « cinq fois plus » ne veut rien dire. */
    private static final long CROWD = 1000;
    private static final long TIMES_USUAL = 5;
    private static final Duration A_DAY = Duration.ofHours(24);

    private final Supplier<MeterRegistry> registry;
    private final Supplier<Long> passwords;
    private final Clock clock;
    private final Recent<Seen> recent = new Recent<>();
    private final Deque<Crowd> crowds = new ArrayDeque<>();

    /** @param passwords mots de passe refusés depuis le démarrage, ou {@code null} si l'appli ne les compte pas */
    SuspicionSource(Supplier<MeterRegistry> registry, Supplier<Long> passwords, Clock clock) {
        this.registry = registry;
        this.passwords = passwords;
        this.clock = clock;
    }

    private record Seen(long passwords, long requests, long refused) {}

    private record Crowd(Instant at, long requests) {}

    @Override
    public String name() {
        return "activité suspecte";
    }

    @Override
    public void report(VigieReport report) {
        var meters = registry.get();
        var counted = passwords.get();
        var timers = meters == null ? List.<io.micrometer.core.instrument.Timer>of() : meters.find("http.server.requests").timers();
        if (counted == null && timers.isEmpty()) return;
        long requests = 0;
        long refused = 0;
        for (var timer : timers) {
            if (!TrafficSource.isUsage(timer)) continue;
            requests += timer.count();
            if ("CLIENT_ERROR".equals(timer.getId().getTag("outcome"))) refused += timer.count();
        }
        var at = clock.instant();
        var now = new Seen(counted == null ? 0 : counted, requests, refused);
        var before = recent.add(at, now, new Seen(0, 0, 0));
        describe(report, at, counted != null, !timers.isEmpty(),
                new Seen(now.passwords - before.passwords, now.requests - before.requests, now.refused - before.refused));
    }

    private void describe(VigieReport report, Instant at, boolean hasPasswords, boolean hasRequests, Seen window) {
        var usual = usual(at);
        crowds.addLast(new Crowd(at, window.requests));

        var found = new ArrayList<String>();
        var attacked = window.passwords >= MANY_PASSWORDS;
        if (attacked) found.add(window.passwords + " mots de passe refusés en 15 min");
        if (window.refused >= MANY_REFUSED && window.refused * 2 >= window.requests)
            found.add(window.refused + " demandes refusées en 15 min, sans doute un robot");
        if (usual >= 0 && window.requests >= CROWD && window.requests >= usual * TIMES_USUAL)
            found.add("affluence soudaine, " + window.requests + " requêtes en 15 min");

        var value = found.isEmpty() ? "Rien d’anormal" : String.join(" ; ", found);
        var check = report.check(
                        "suspicious", "Activité suspecte", attacked ? Level.BAD : found.isEmpty() ? Level.OK : Level.WARN,
                        value.substring(0, 1).toUpperCase() + value.substring(1))
                .check("suspicious")
                .description("Mots de passe essayés en série, robot qui cherche une faille, ou affluence soudaine. "
                        + "Vigie compte et prévient, sans rien bloquer.");
        if (hasPasswords) check.fact("Mots de passe refusés en 15 min", String.valueOf(window.passwords));
        if (hasRequests)
            check.fact("Demandes refusées en 15 min", String.valueOf(window.refused))
                    .fact("Requêtes en 15 min", String.valueOf(window.requests));
        if (usual >= 0) check.fact("Au plus depuis 24 h, en 15 min", String.valueOf(usual));
    }

    /** Le quart d'heure le plus chargé de la veille, ou -1 tant qu'une journée entière n'a pas été vue. L'affluence en cours n'y compte pas encore. */
    private long usual(Instant at) {
        var known = !crowds.isEmpty() && !crowds.getFirst().at.isAfter(at.minus(A_DAY));
        while (crowds.size() > 1 && crowds.getFirst().at.isBefore(at.minus(A_DAY.plusMinutes(30)))) crowds.removeFirst();
        if (!known) return -1;
        var settled = at.minus(Recent.WINDOW.multipliedBy(2));
        return crowds.stream().filter(c -> c.at.isBefore(settled)).mapToLong(Crowd::requests).max().orElse(-1);
    }
}
