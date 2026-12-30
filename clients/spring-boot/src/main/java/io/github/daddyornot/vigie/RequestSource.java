package io.github.daddyornot.vigie;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.util.function.Supplier;

/** L'usage de l'appli : les requêtes reçues depuis le rapport précédent, déjà comptées par Actuator. */
final class RequestSource implements Part {

    private final Supplier<MeterRegistry> registry;
    private long seen;

    RequestSource(Supplier<MeterRegistry> registry) {
        this.registry = registry;
    }

    @Override
    public String name() {
        return "requêtes";
    }

    @Override
    public void report(VigieReport report) {
        var meters = registry.get();
        if (meters == null) return;
        var timers = meters.find("http.server.requests").timers();
        if (timers.isEmpty()) return;
        long total = timers.stream().filter(RequestSource::isUsage).mapToLong(Timer::count).sum();
        report.activity("requêtes", Math.max(0, total - seen));
        seen = total;
    }

    /** Un contrôle de santé n'est pas un visiteur. */
    private static boolean isUsage(Timer timer) {
        var uri = timer.getId().getTag("uri");
        return uri == null || !(uri.startsWith("/actuator") || uri.contains("health"));
    }
}
