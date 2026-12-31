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
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class TrafficSourceTest {

    private Instant now = Instant.parse("2026-12-24T12:00:00Z");
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final TrafficSource source = new TrafficSource(() -> meters, new Clock() {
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
    });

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
