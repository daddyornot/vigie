package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieProperties.Limit;
import io.github.daddyornot.vigie.VigieReport.Level;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.Meter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.search.Search;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.regex.Pattern;

/**
 * Ce qu'Actuator compte déjà : requêtes, erreurs, lenteur, connexions à la base et erreurs des journaux. Des nombres
 * seulement, avec l'endroit du code qui échoue : jamais l'adresse vue par un visiteur, ni un message.
 */
final class TrafficSource implements Part {

    /** Des erreurs isolées arrivent toujours : il en faut plusieurs ({@code limits}), et une part visible des requêtes. */
    private static final double BAD_SHARE = 0.05;
    private static final int PLACES = 3;
    /** Un numéro ou un code dans une adresse peut désigner quelqu'un. */
    private static final Pattern CODE = Pattern.compile("/(?=[^/{}]*\\d)(?!v\\d{1,2}(?:/|$))[^/{}]+");

    /** Une connexion gardée ouverte pour recevoir des nouvelles en direct n'est pas une page lente. */
    private static final Pattern LIVE = Pattern.compile("(?i)stream|event|sse|live|socket|notif|subscri|poll");
    private static final double LONG = 5_000;
    private static final double ENDLESS = 30_000;

    private final Supplier<MeterRegistry> registry;
    private final long many;
    private final Clock clock;
    private final Recent<Totals> recent = new Recent<>();
    private Totals last = Totals.ZERO;
    private Totals midnight = Totals.ZERO;
    private LocalDate day;

    TrafficSource(Supplier<MeterRegistry> registry, VigieProperties properties, Clock clock) {
        this.registry = registry;
        this.many = properties.limit(Limit.ERRORS);
        this.clock = clock;
    }

    /** Des compteurs qui ne font que monter depuis le démarrage. */
    private record Totals(Instant at, long requests, long errors, Map<String, Time> times, long timeouts, long logged, Map<String, Long> places) {

        static final Totals ZERO = new Totals(Instant.EPOCH, 0, 0, Map.of(), 0, 0, Map.of());

        Totals since(Totals before) {
            return new Totals(
                    at,
                    Math.max(0, requests - before.requests),
                    Math.max(0, errors - before.errors),
                    timesSince(before.times),
                    Math.max(0, timeouts - before.timeouts),
                    Math.max(0, logged - before.logged),
                    placesSince(before.places));
        }

        /** Le temps moyen d'une page en millisecondes, ou -1 si aucune n'a été vue. */
        double average() {
            var pages = times.entrySet().stream().filter(e -> !e.getValue().isOpen(e.getKey())).map(Map.Entry::getValue).toList();
            long count = pages.stream().mapToLong(Time::count).sum();
            return count == 0 ? -1 : pages.stream().mapToDouble(Time::millis).sum() / count;
        }

        private Map<String, Time> timesSince(Map<String, Time> before) {
            var out = new HashMap<String, Time>();
            times.forEach((route, time) -> {
                var old = before.getOrDefault(route, Time.NONE);
                if (time.count > old.count) out.put(route, new Time(time.count - old.count, Math.max(0, time.millis - old.millis)));
            });
            return out;
        }

        private Map<String, Long> placesSince(Map<String, Long> before) {
            var out = new HashMap<String, Long>();
            places.forEach((place, count) -> {
                var more = count - before.getOrDefault(place, 0L);
                if (more > 0) out.put(place, more);
            });
            return out;
        }
    }

    private record Time(long count, double millis) {

        static final Time NONE = new Time(0, 0);

        Time plus(Time other) {
            return new Time(count + other.count, millis + other.millis);
        }

        boolean isOpen(String route) {
            var average = millis / count;
            return average >= ENDLESS || (average >= LONG && LIVE.matcher(route).find());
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

        var window = now.since(recent.add(now.at, now, Totals.ZERO));
        var sinceMidnight = now.since(midnight);

        if (!meters.find("http.server.requests").timers().isEmpty()) {
            report.activity("requêtes", now.since(last).requests);
            requests(report, window, sinceMidnight);
        }
        if (meters.find("logback.events").tag("level", "error").meter() != null)
            report.metric("log-errors", "Erreurs dans les journaux", sinceMidnight.logged);
        connections(report, meters, window);

        last = now;
    }

    private void requests(VigieReport report, Totals window, Totals today) {
        var bad = window.errors >= many && window.errors >= window.requests * BAD_SHARE;
        var value = window.errors == 0
                ? "Aucune erreur récente"
                : window.errors + (window.errors > 1 ? " erreurs" : " erreur") + " sur " + window.requests
                        + (window.requests > 1 ? " requêtes" : " requête") + " en 15 min";
        var check = report.check("requests", "Réponses du site", bad ? Level.BAD : Level.OK, value)
                .check("requests")
                .description("Les pages qui échouent par la faute de l’appli (erreurs 500 et plus).");
        if (window.average() >= 0) check.fact("Temps moyen", speed(window.average()));
        window.places.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()))
                .limit(PLACES)
                .forEach(e -> check.fact(e.getValue() + (e.getValue() > 1 ? " erreurs" : " erreur"), e.getKey()));
        report.metric("request-errors", "Pages en erreur", today.errors);
        if (today.average() >= 0) report.metric("request-time", "Temps de réponse moyen (ms)", Math.round(today.average()));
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
        var times = new HashMap<String, Time>();
        var places = new HashMap<String, Long>();
        for (var timer : meters.find("http.server.requests").timers()) {
            if (!isUsage(timer)) continue;
            requests += timer.count();
            times.merge(
                    Objects.requireNonNullElse(timer.getId().getTag("uri"), ""),
                    new Time(timer.count(), timer.totalTime(TimeUnit.MILLISECONDS)),
                    Time::plus);
            if (!"SERVER_ERROR".equals(timer.getId().getTag("outcome")) || isClosing(timer)) continue;
            errors += timer.count();
            places.merge(place(timer.getId()), timer.count(), Long::sum);
        }
        return new Totals(
                clock.instant(),
                requests,
                errors,
                times,
                count(meters.find("hikaricp.connections.timeout")),
                count(meters.find("logback.events").tag("level", "error")),
                places);
    }

    /** Une connexion en direct qui arrive au bout de sa durée finit en 503. Le navigateur se reconnecte : rien n'est cassé. */
    private static boolean isClosing(Timer timer) {
        var uri = timer.getId().getTag("uri");
        return "503".equals(timer.getId().getTag("status"))
                && uri != null
                && LIVE.matcher(uri).find()
                && timer.mean(TimeUnit.MILLISECONDS) >= LONG;
    }

    /** « GET /clubs/{id} : IllegalStateException ». L'adresse telle qu'elle est écrite dans le code, jamais celle du visiteur. */
    private static String place(Meter.Id id) {
        var uri = id.getTag("uri");
        var method = id.getTag("method");
        var cause = id.getTag("exception");
        if (cause == null || cause.equalsIgnoreCase("none")) cause = "erreur " + Objects.requireNonNullElse(id.getTag("status"), "500");
        var page = uri == null || !uri.startsWith("/") ? "page inconnue" : CODE.matcher(uri).replaceAll("/…");
        return (method == null ? "" : method + " ") + page + " : " + cause;
    }

    /** Selon la version de Micrometer, un compteur se présente sous un type ou un autre : la mesure, elle, est la même. */
    static long count(Search found) {
        double total = 0;
        for (var meter : found.meters()) for (var measure : meter.measure()) total += measure.getValue();
        return Math.round(total);
    }

    private static double sum(MeterRegistry meters, String name) {
        // Une source fermée rend « pas un nombre ».
        return meters.find(name).gauges().stream().mapToDouble(Gauge::value).filter(Double::isFinite).sum();
    }

    static String speed(double millis) {
        return millis < 1000 ? Math.round(millis) + " ms" : String.format(Locale.FRANCE, "%.1f s", millis / 1000);
    }

    /** Un contrôle de santé n'est pas un visiteur. « /error » est la suite d'une requête déjà comptée. */
    static boolean isUsage(Timer timer) {
        var uri = timer.getId().getTag("uri");
        return uri == null || !(uri.startsWith("/actuator") || uri.equals("/error") || uri.contains("health"));
    }
}
