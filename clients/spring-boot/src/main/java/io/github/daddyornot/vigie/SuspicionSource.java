package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieProperties.Limit;
import io.github.daddyornot.vigie.VigieReport.Level;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Set;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import java.util.regex.Pattern;

/**
 * Ce qui ressemble à une attaque : connexions refusées en série, robot qui cherche une faille, affluence soudaine. Des
 * nombres seulement : ni nom, ni adresse. L'appli ne bloque rien ici, elle prévient.
 */
final class SuspicionSource implements Part {

    /** Beaucoup d'applis vérifient elles-mêmes le code ou la clé, sans Spring Security : leur route de connexion le dit aussi. */
    private static final Pattern LOGIN =
            Pattern.compile("(?i)/(auth|authenticat\\w*|log-?in|sign-?in|connexion|passkeys?|oauth2?|webauthn)(?=[/.-]|$)");
    /** À côté d'une connexion, sans en être une. Une session finie y est refusée tous les jours. */
    private static final Pattern NOT_LOGIN = Pattern.compile("(?i)refresh|log-?out|sign-?(out|up)|regist|enrol|option|request|resend|forgot|e-?mail");
    /** Un compteur que l'appli peut tenir elle-même, si sa connexion ne se voit nulle part ailleurs. */
    private static final String OWN = "vigie.logins.refused";
    private static final long TIMES_USUAL = 5;
    private static final Duration A_DAY = Duration.ofHours(24);

    private final Supplier<MeterRegistry> registry;
    private final LongSupplier passwords;
    private final Set<String> logins;
    private final long manyLogins;
    private final long manyRefused;
    private final long crowd;
    private final Clock clock;
    private final Recent<Seen> recent = new Recent<>();
    private final Deque<Crowd> crowds = new ArrayDeque<>();

    /** @param passwords mots de passe refusés par Spring Security depuis le démarrage */
    SuspicionSource(Supplier<MeterRegistry> registry, LongSupplier passwords, VigieProperties properties, Clock clock) {
        this.registry = registry;
        this.passwords = passwords;
        this.logins = properties.logins();
        this.manyLogins = properties.limit(Limit.LOGINS);
        this.manyRefused = properties.limit(Limit.REFUSED);
        this.crowd = properties.limit(Limit.CROWD);
        this.clock = clock;
    }

    private record Seen(long logins, long requests, long refused) {}

    private record Crowd(Instant at, long requests) {}

    @Override
    public String name() {
        return "activité suspecte";
    }

    @Override
    public void report(VigieReport report) {
        var meters = registry.get();
        long counted = passwords.getAsLong();
        var timers = meters == null ? List.<Timer>of() : meters.find("http.server.requests").timers();
        if (counted == 0 && timers.isEmpty()) return;
        long requests = 0;
        long refused = 0;
        long atTheDoor = meters == null ? 0 : TrafficSource.count(meters.find(OWN));
        var hasDoor = counted > 0 || (meters != null && meters.find(OWN).meter() != null);
        for (var timer : timers) {
            if (!TrafficSource.isUsage(timer)) continue;
            requests += timer.count();
            if (isLogin(timer)) {
                hasDoor = true;
                if (isRefused(timer)) atTheDoor += timer.count();
            }
            if ("CLIENT_ERROR".equals(timer.getId().getTag("outcome"))) refused += timer.count();
        }
        var at = clock.instant();
        // Un même refus peut être vu des deux côtés : on garde le plus grand, sans additionner.
        var now = new Seen(Math.max(counted, atTheDoor), requests, refused);
        var before = recent.add(at, now, new Seen(0, 0, 0));
        describe(report, at, hasDoor, !timers.isEmpty(), new Seen(
                Math.max(0, now.logins - before.logins), Math.max(0, now.requests - before.requests), Math.max(0, now.refused - before.refused)));
    }

    private boolean isLogin(Timer timer) {
        var uri = timer.getId().getTag("uri");
        return uri != null && (logins.contains(uri) || (LOGIN.matcher(uri).find() && !NOT_LOGIN.matcher(uri).find()));
    }

    /** Lire son compte sans être connecté est refusé à tout visiteur. Un blocage pour trop d'essais, lui, ne trompe pas. */
    private boolean isRefused(Timer timer) {
        var id = timer.getId();
        if ("429".equals(id.getTag("status"))) return true;
        return "CLIENT_ERROR".equals(id.getTag("outcome"))
                && !Set.of("404", "405", "415").contains(String.valueOf(id.getTag("status")))
                && ("POST".equals(id.getTag("method")) || logins.contains(id.getTag("uri")));
    }

    private void describe(VigieReport report, Instant at, boolean hasDoor, boolean hasRequests, Seen window) {
        var usual = usual(at);
        crowds.addLast(new Crowd(at, window.requests));

        var found = new ArrayList<String>();
        var attacked = window.logins >= manyLogins;
        if (attacked) found.add(window.logins + " connexions refusées en 15 min");
        if (window.refused >= manyRefused && window.refused * 2 >= window.requests)
            found.add(window.refused + " demandes refusées en 15 min, sans doute un robot");
        if (usual >= 0 && window.requests >= crowd && window.requests >= usual * TIMES_USUAL)
            found.add("affluence soudaine, " + window.requests + " requêtes en 15 min");

        var value = found.isEmpty() ? "Rien d’anormal" : String.join(" ; ", found);
        var check = report.check(
                        "suspicious", "Activité suspecte", attacked ? Level.BAD : found.isEmpty() ? Level.OK : Level.WARN,
                        value.substring(0, 1).toUpperCase() + value.substring(1))
                .check("suspicious")
                .description("Mots de passe essayés en série, robot qui cherche une faille, ou affluence soudaine. "
                        + "Vigie compte et prévient, sans rien bloquer.");
        if (hasDoor) check.fact("Connexions refusées en 15 min", String.valueOf(window.logins));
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
