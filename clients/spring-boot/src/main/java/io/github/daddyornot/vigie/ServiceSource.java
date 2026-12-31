package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieProperties.Limit;
import io.github.daddyornot.vigie.VigieReport.Level;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/**
 * Les services que l'appli appelle : paiement, envoi d'e-mails… Leur page de statut dit rarement ce que l'appli vit. Un nom de
 * domaine peut désigner une personne : seuls ceux choisis dans les réglages sont nommés, les autres sont comptés ensemble.
 */
final class ServiceSource implements Part {

    /** Une moyenne sur moins d'appels ne dit rien. */
    private static final long ENOUGH = 3;
    private static final double BAD_SHARE = 0.2;
    private static final double SLOW = 5_000;
    private static final String OTHERS = "";

    private final Supplier<MeterRegistry> registry;
    private final Map<String, String> labels;
    private final long many;
    private final Clock clock;
    private final Recent<Map<String, Calls>> recent = new Recent<>();

    ServiceSource(Supplier<MeterRegistry> registry, VigieProperties properties, Clock clock) {
        this.registry = registry;
        this.labels = properties.services();
        this.many = properties.limit(Limit.SERVICE_ERRORS);
        this.clock = clock;
    }

    private record Calls(long total, long failed, double millis) {

        static final Calls NONE = new Calls(0, 0, 0);

        Calls plus(Calls other) {
            return new Calls(total + other.total, failed + other.failed, millis + other.millis);
        }

        Calls since(Calls before) {
            // Certains registres repartent de zéro à chaque relevé.
            return new Calls(Math.max(0, total - before.total), Math.max(0, failed - before.failed), Math.max(0, millis - before.millis));
        }
    }

    @Override
    public String name() {
        return "services externes";
    }

    @Override
    public void report(VigieReport report) {
        var meters = registry.get();
        if (meters == null) return;
        var now = read(meters);
        var before = recent.add(clock.instant(), now, Map.of());
        now.forEach((host, calls) -> describe(report, host, calls.since(before.getOrDefault(host, Calls.NONE))));
    }

    private void describe(VigieReport report, String host, Calls calls) {
        var id = host.equals(OTHERS) ? "services" : VigieReport.toId("service:" + host);
        var label = host.equals(OTHERS) ? "Autres services externes" : labels.get(host);
        var average = calls.total == 0 ? 0 : calls.millis / calls.total;
        var failing = calls.failed >= many && calls.failed >= calls.total * BAD_SHARE;
        var slow = calls.total >= ENOUGH && average >= SLOW;
        var value = calls.total == 0
                ? "Aucun appel récent"
                : calls.failed > 0
                        ? calls.failed + (calls.failed > 1 ? " échecs" : " échec") + " sur " + calls.total
                                + (calls.total > 1 ? " appels" : " appel") + " en 15 min"
                        : slow ? "Très lent : " + TrafficSource.speed(average) + " en moyenne" : "Répond";
        var check = report.check(id, label, failing ? Level.BAD : slow ? Level.WARN : Level.OK, value)
                .check(id)
                .description("Vu depuis l’appli : ses propres appels, ratés ou lents.");
        if (calls.total > 0) check.fact("Temps moyen", TrafficSource.speed(average)).fact("Appels en 15 min", String.valueOf(calls.total));
    }

    /** Un refus (4xx) vient de la demande, pas du service : il ne compte pas comme un échec. */
    private Map<String, Calls> read(MeterRegistry meters) {
        var out = new LinkedHashMap<String, Calls>();
        for (var timer : meters.find("http.client.requests").timers()) {
            var host = timer.getId().getTag("client.name");
            // L'envoi des rapports n'y passe pas : il a son propre client.
            var key = host != null && labels.containsKey(host) ? host : OTHERS;
            var outcome = timer.getId().getTag("outcome");
            var failed = "SERVER_ERROR".equals(outcome) || "UNKNOWN".equals(outcome);
            out.merge(key, new Calls(timer.count(), failed ? timer.count() : 0, timer.totalTime(TimeUnit.MILLISECONDS)), Calls::plus);
        }
        return out;
    }
}
