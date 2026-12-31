package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieReport.Level;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.search.Search;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/**
 * Ce qu'Actuator compte déjà : requêtes, erreurs, lenteur, connexions à la base et erreurs des journaux. Des nombres
 * seulement, jamais une adresse de page ni un message.
 */
final class TrafficSource implements Part {

    /** Assez long pour qu'une seule erreur ne pèse pas, assez court pour prévenir vite. */
    private static final Duration WINDOW = Duration.ofMinutes(15);
    /** Des erreurs isolées arrivent toujours : il en faut plusieurs, et une part visible des requêtes. */
    private static final long MANY = 5;
    private static final double BAD_SHARE = 0.05;

    private final Supplier<MeterRegistry> registry;
    private final Clock clock;
    private final Deque<Totals> recent = new ArrayDeque<>();
    private Totals last = Totals.ZERO;
    private Totals midnight = Totals.ZERO;
    private LocalDate day;

    TrafficSource(Supplier<MeterRegistry> registry, Clock clock) {
        this.registry = registry;
        this.clock = clock;
    }

    /** Des compteurs qui ne font que monter depuis le démarrage. */
    private record Totals(Instant at, long requests, long errors, double millis, long timeouts, long logged) {

        static final Totals ZERO = new Totals(Instant.EPOCH, 0, 0, 0, 0, 0);

        Totals since(Totals before) {
            return new Totals(
                    at,
                    Math.max(0, requests - before.requests),
                    Math.max(0, errors - before.errors),
                    Math.max(0, millis - before.millis),
                    Math.max(0, timeouts - before.timeouts),
                    Math.max(0, logged - before.logged));
        }
    }

    @Override
    public String name() {
        return "requêtes";
    }

    @Override
    public void report(VigieReport report) {
        var meters = registry.get();
        if (meters == null) return;
        var now = read(meters);
        var today = LocalDate.ofInstant(now.at, ZoneOffset.UTC);
        // Le jour de Vigie est en UTC. Le premier jour commence au démarrage.
        if (day != null && !day.equals(today)) midnight = last;
        day = today;

        // Tout ce qui précède le premier rapport date du démarrage : cela compte aussi, pendant toute la fenêtre.
        if (recent.isEmpty()) recent.add(new Totals(now.at, 0, 0, 0, 0, 0));
        while (recent.size() > 1 && second().at.isBefore(now.at.minus(WINDOW))) recent.removeFirst();
        var window = now.since(recent.getFirst());
        var sinceMidnight = now.since(midnight);

        if (!meters.find("http.server.requests").timers().isEmpty()) {
            report.activity("requêtes", now.since(last).requests);
            requests(report, window, sinceMidnight);
        }
        if (meters.find("logback.events").tag("level", "error").meter() != null)
            report.metric("log-errors", "Erreurs dans les journaux", sinceMidnight.logged);
        connections(report, meters, window);

        recent.addLast(now);
        last = now;
    }

    private Totals second() {
        var all = recent.iterator();
        all.next();
        return all.next();
    }

    private static void requests(VigieReport report, Totals window, Totals today) {
        var bad = window.errors >= MANY && window.errors >= window.requests * BAD_SHARE;
        var value = window.errors == 0
                ? "Aucune erreur récente"
                : window.errors + (window.errors > 1 ? " erreurs" : " erreur") + " sur " + window.requests
                        + (window.requests > 1 ? " requêtes" : " requête") + " en 15 min";
        var check = report.check("requests", "Réponses du site", bad ? Level.BAD : Level.OK, value)
                .check("requests")
                .description("Les pages qui échouent par la faute de l’appli (erreurs 500 et plus).");
        if (window.requests > 0) check.fact("Temps moyen", speed(window.millis / window.requests));
        report.metric("request-errors", "Pages en erreur", today.errors);
        if (today.requests > 0) report.metric("request-time", "Temps de réponse moyen (ms)", Math.round(today.millis / today.requests));
    }

    /** Toutes prises et des demandes qui attendent : le site se fige, alors que la base répond. */
    private static void connections(VigieReport report, MeterRegistry meters, Totals window) {
        double max = sum(meters, "hikaricp.connections.max");
        if (max <= 0) return;
        double active = sum(meters, "hikaricp.connections.active");
        double waiting = sum(meters, "hikaricp.connections.pending");
        var stuck = window.timeouts > 0 || (active >= max && waiting > 0);
        var used = (long) active + (active > 1 ? " prises" : " prise") + " sur " + (long) max;
        var value = window.timeouts > 0
                ? window.timeouts + (window.timeouts > 1 ? " demandes abandonnées" : " demande abandonnée") + " en 15 min"
                : stuck ? used + ", " + (long) waiting + " en attente" : used;
        report.check("connections", "Connexions à la base", stuck ? Level.BAD : Level.OK, value)
                .check("connections")
                .description("Quand elles sont toutes prises, les pages attendent puis échouent.");
    }

    private Totals read(MeterRegistry meters) {
        long requests = 0;
        long errors = 0;
        double millis = 0;
        for (var timer : meters.find("http.server.requests").timers()) {
            if (!isUsage(timer)) continue;
            requests += timer.count();
            millis += timer.totalTime(TimeUnit.MILLISECONDS);
            if ("SERVER_ERROR".equals(timer.getId().getTag("outcome"))) errors += timer.count();
        }
        return new Totals(
                clock.instant(),
                requests,
                errors,
                millis,
                count(meters.find("hikaricp.connections.timeout")),
                count(meters.find("logback.events").tag("level", "error")));
    }

    /** Selon la version de Micrometer, un compteur se présente sous un type ou un autre : la mesure, elle, est la même. */
    private static long count(Search found) {
        double total = 0;
        for (var meter : found.meters()) for (var measure : meter.measure()) total += measure.getValue();
        return Math.round(total);
    }

    private static double sum(MeterRegistry meters, String name) {
        // Une source fermée rend « pas un nombre ».
        return meters.find(name).gauges().stream().mapToDouble(Gauge::value).filter(Double::isFinite).sum();
    }

    private static String speed(double millis) {
        return millis < 1000 ? Math.round(millis) + " ms" : String.format(Locale.FRANCE, "%.1f s", millis / 1000);
    }

    /** Un contrôle de santé n'est pas un visiteur. */
    private static boolean isUsage(Timer timer) {
        var uri = timer.getId().getTag("uri");
        return uri == null || !(uri.startsWith("/actuator") || uri.contains("health"));
    }
}
