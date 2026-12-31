package io.github.daddyornot.vigie;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.lang.management.ManagementFactory;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class TrafficSourceTest {

    private Instant now = Instant.parse("2026-12-24T12:00:00Z");
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    };
    private final TrafficSource source = new TrafficSource(() -> meters, clock);

    @Test
    void previentQuandUnePartVisibleDesPagesEchoue() {
        requests("SUCCESS", 100, 100);
        requests("SERVER_ERROR", 4, 100);
        var first = report();
        assertThat(check(first, "requests", "level")).as("quatre erreurs ne suffisent pas").isEqualTo("ok");
        assertThat(check(first, "requests", "value")).isEqualTo("4 erreurs sur 104 requêtes en 15 min");
        assertThat(JsonPath.<Integer>read(first, "$.activity.count")).isEqualTo(104);

        now = now.plus(Duration.ofMinutes(5));
        requests("SUCCESS", 20, 100);
        requests("SERVER_ERROR", 6, 100);
        var second = report();
        assertThat(check(second, "requests", "level")).isEqualTo("bad");
        assertThat(check(second, "requests", "value")).as("le premier rapport compte encore").isEqualTo("10 erreurs sur 130 requêtes en 15 min");

        for (int i = 0; i < 4; i++) {
            now = now.plus(Duration.ofMinutes(5));
            report();
        }
        assertThat(check(report(), "requests", "value")).as("oublié après 15 minutes").isEqualTo("Aucune erreur récente");
        assertThat(metric(report(), "request-errors")).as("mais compté pour la journée").isEqualTo(10);

        now = now.plus(Duration.ofDays(1));
        requests("SUCCESS", 1, 700);
        var tomorrow = report();
        assertThat(metric(tomorrow, "request-errors")).isZero();
        assertThat(metric(tomorrow, "request-time")).isEqualTo(700);
    }

    @Test
    void neCompteNiLesControlesDeSanteNiCeQuiManque() {
        assertThat(report()).doesNotContain("requests", "connections", "log-errors", "activity");
        meters.timer("http.server.requests", "uri", "/actuator/health", "outcome", "SERVER_ERROR").record(Duration.ofMillis(5));
        var json = report();
        assertThat(check(json, "requests", "value")).isEqualTo("Aucune erreur récente");
        assertThat(json).doesNotContain("request-time");
    }

    @Test
    void previentQuandLaBaseNaPlusDeConnexionLibre() {
        var active = new AtomicInteger(3);
        var pending = new AtomicInteger();
        Gauge.builder("hikaricp.connections.max", () -> 10).register(meters);
        Gauge.builder("hikaricp.connections.active", active::get).register(meters);
        Gauge.builder("hikaricp.connections.pending", pending::get).register(meters);
        assertThat(check(report(), "connections", "value")).isEqualTo("3 prises sur 10");
        active.set(10);
        assertThat(check(report(), "connections", "level")).as("toutes prises, mais personne n'attend").isEqualTo("ok");
        pending.set(4);
        assertThat(check(report(), "connections", "value")).isEqualTo("10 prises sur 10, 4 en attente");
        assertThat(check(report(), "connections", "level")).isEqualTo("bad");
        active.set(0);
        pending.set(0);
        meters.counter("hikaricp.connections.timeout").increment(2);
        assertThat(check(report(), "connections", "value")).as("vu même entre deux rapports").isEqualTo("2 demandes abandonnées en 15 min");
    }

    @Test
    void nommeSeulementLesServicesChoisis() {
        var services = new ServiceSource(() -> meters, Map.of("api.paiement.example", "Paiements"), clock);
        call("api.paiement.example", "SUCCESS", 7, 100);
        call("api.paiement.example", "UNKNOWN", 2, 100);
        call("lea-dupont.example", "SUCCESS", 5, 9_000);
        var json = new ReportWriter("1", now, () -> List.of(services), Set.of()).write();
        assertThat(check(json, "service:api.paiement.example", "label")).isEqualTo("Paiements");
        assertThat(check(json, "service:api.paiement.example", "value")).isEqualTo("2 échecs sur 9 appels en 15 min");
        assertThat(check(json, "service:api.paiement.example", "level")).isEqualTo("ok");
        assertThat(check(json, "services", "value")).isEqualTo("Très lent : 9,0 s en moyenne");
        assertThat(check(json, "services", "level")).isEqualTo("warn");
        assertThat(json).as("un domaine peut nommer une personne").doesNotContain("dupont");

        call("api.paiement.example", "SERVER_ERROR", 1, 100);
        json = new ReportWriter("1", now, () -> List.of(services), Set.of()).write();
        assertThat(check(json, "service:api.paiement.example", "level")).isEqualTo("bad");
    }

    private void call(String host, String outcome, int count, long millis) {
        var timer = meters.timer("http.client.requests", "client.name", host, "outcome", outcome);
        for (int i = 0; i < count; i++) timer.record(Duration.ofMillis(millis));
    }

    @Test
    void laMemoireNeSeLitQuApresUnNettoyage() {
        var silent = new ReportWriter("1", now, () -> List.of(new MemorySource(List::of, 1000)), Set.of()).write();
        assertThat(silent).doesNotContain("memory");
        System.gc();
        var json = new ReportWriter("1", now, () -> List.of(new MemorySource()), Set.of()).write();
        assertThat(check(json, "memory", "level")).isEqualTo("ok");
        var tight = new ReportWriter("1", now, () -> List.of(new MemorySource(ManagementFactory::getMemoryPoolMXBeans, 1000)), Set.of()).write();
        assertThat(check(tight, "memory", "value")).isEqualTo("100 % utilisée, presque pleine");
        assertThat(check(tight, "memory", "level")).isEqualTo("bad");
    }

    private void requests(String outcome, int count, long millis) {
        var timer = meters.timer("http.server.requests", "uri", "/", "outcome", outcome);
        for (int i = 0; i < count; i++) timer.record(Duration.ofMillis(millis));
    }

    private String report() {
        return new ReportWriter("1", now, () -> List.of(source), Set.of()).write();
    }

    private static Object check(String json, String id, String field) {
        return JsonPath.<List<Object>>read(json, "$.checks[?(@.id == '" + id + "')]." + field).getFirst();
    }

    private static int metric(String json, String id) {
        return JsonPath.<List<Integer>>read(json, "$.metrics[?(@.id == '" + id + "')].value").getFirst();
    }
}
