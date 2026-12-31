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
    private final TrafficSource source = new TrafficSource(() -> meters, settings(Map.of()), clock);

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
    void ditOuCaCasseSansCiterLeVisiteur() {
        broken("GET", "/clubs/{id}", "IllegalStateException", 5);
        broken("POST", "/api/v1/joueurs/84213", "none", 2);
        broken("GET", "/invitation/k7f9-lea", "TimeoutException", 1);
        broken("GET", "UNKNOWN", "None", 1);
        var json = report();
        assertThat(JsonPath.<List<Map<String, String>>>read(json, "$.checks[?(@.id == 'requests')].facts[*]")).contains(
                Map.of("label", "5 erreurs", "value", "GET /clubs/{id} : IllegalStateException"),
                Map.of("label", "2 erreurs", "value", "POST /api/v1/joueurs/… : erreur 500"));
        assertThat(json).doesNotContain("84213", "lea");
        now = now.plus(Duration.ofMinutes(5));
        report();
        now = now.plus(Duration.ofMinutes(20));
        assertThat(report()).as("oublié ensuite").doesNotContain("IllegalStateException");
    }

    private void broken(String method, String uri, String exception, int count) {
        var timer = meters.timer("http.server.requests", "method", method, "uri", uri, "exception", exception, "status", "500", "outcome", "SERVER_ERROR");
        for (int i = 0; i < count; i++) timer.record(Duration.ofMillis(5));
    }

    @Test
    void previentDuneAttaqueEtDuneAffluence() {
        var passwords = new java.util.concurrent.atomic.AtomicLong();
        var suspicion = new SuspicionSource(() -> meters, passwords::get, settings(Map.of()), clock);
        passwords.set(12);
        requests("SUCCESS", 900, 1);
        requests("CLIENT_ERROR", 200, 1);
        assertThat(suspicion(suspicion, "value")).isEqualTo("Rien d’anormal");
        now = now.plus(Duration.ofMinutes(5));
        passwords.set(45);
        requests("CLIENT_ERROR", 900, 1);
        assertThat(suspicion(suspicion, "value")).isEqualTo("45 connexions refusées en 15 min ; 1100 demandes refusées en 15 min, sans doute un robot");
        assertThat(suspicion(suspicion, "level")).isEqualTo("bad");
        for (int i = 0; i < 25 * 12; i++) {
            now = now.plus(Duration.ofMinutes(5));
            requests("SUCCESS", 100, 1);
            assertThat(suspicion(suspicion, "level")).isEqualTo(i < 3 ? "bad" : "ok");
        }
        requests("SUCCESS", 20_000, 1);
        assertThat(suspicion(suspicion, "level")).as("à surveiller : c'est peut-être une bonne nouvelle").isEqualTo("warn");
        assertThat(suspicion(suspicion, "value").toString()).startsWith("Affluence soudaine, 20");
    }

    /** Une appli qui vérifie elle-même le code ou la clé, sans Spring Security. */
    @Test
    void voitLesConnexionsRefuseesParLAppliElleMeme() {
        var suspicion = new SuspicionSource(() -> meters, () -> 0, settings(Map.of()), clock);
        door("GET", "/articles/{id}", "404", 40);
        assertThat(facts(suspicion)).as("aucune connexion vue : pas de zéro rassurant").doesNotContain("Connexions");
        door("GET", "/api/auth/me", "401", 40);
        door("POST", "/api/auth/refresh", "401", 40);
        door("POST", "/api/auth/passkey/login-options", "400", 40);
        door("POST", "/api/authors", "400", 40);
        assertThat(suspicion(suspicion, "value")).as("une session finie n'est pas une attaque").isEqualTo("Rien d’anormal");
        door("POST", "/api/auth/code/verify", "401", 20);
        door("POST", "/login", "403", 9);
        assertThat(facts(suspicion)).contains("Connexions refusées en 15 min");
        assertThat(suspicion(suspicion, "level")).isEqualTo("ok");
        door("GET", "/api/auth/verify", "429", 1);
        assertThat(suspicion(suspicion, "value")).isEqualTo("30 connexions refusées en 15 min");
        assertThat(suspicion(suspicion, "level")).isEqualTo("bad");
    }

    @Test
    void lesReglagesEvitentDeChangerLeModule() {
        var chosen = new VigieProperties(null, null, null, null, null, null, null, Set.of("/entree"),
                Map.of(VigieProperties.Limit.LOGINS, 10L, VigieProperties.Limit.ERRORS, 0L), null);
        assertThat(chosen.limit(VigieProperties.Limit.ERRORS)).as("zéro préviendrait sans arrêt").isEqualTo(5);
        var suspicion = new SuspicionSource(() -> meters, () -> 0, chosen, clock);
        door("POST", "/entree", "401", 9);
        assertThat(suspicion(suspicion, "level")).isEqualTo("ok");
        meters.counter("vigie.logins.refused").increment();
        assertThat(suspicion(suspicion, "value")).as("un compteur tenu par l'appli").isEqualTo("10 connexions refusées en 15 min");
    }

    @Test
    void uneConnexionGardeeOuverteNestPasUnePageLente() {
        requests("SUCCESS", 100, 50);
        meters.timer("http.server.requests", "uri", "/api/stream", "outcome", "SUCCESS").record(Duration.ofSeconds(12));
        meters.timer("http.server.requests", "uri", "/suivi", "outcome", "SUCCESS").record(Duration.ofMinutes(10));
        meters.timer("http.server.requests", "uri", "/export", "outcome", "SUCCESS").record(Duration.ofSeconds(10));
        assertThat(metric(report(), "request-time")).as("l'export lent compte, pas les connexions ouvertes").isEqualTo(149);
    }

    @Test
    void uneConnexionEnDirectQuiSeTermineNestPasUneErreur() {
        requests("SUCCESS", 20, 50);
        for (var uri : List.of("/api/stream", "/error"))
            for (int i = 0; i < 8; i++)
                meters.timer("http.server.requests", "uri", uri, "status", "503", "outcome", "SERVER_ERROR").record(Duration.ofMinutes(5));
        assertThat(check(report(), "requests", "value")).isEqualTo("Aucune erreur récente");
        for (int i = 0; i < 6; i++)
            meters.timer("http.server.requests", "uri", "/clubs", "status", "500", "outcome", "SERVER_ERROR").record(Duration.ofSeconds(30));
        assertThat(check(report(), "requests", "level")).as("une page qui attend la base 30 s puis échoue compte").isEqualTo("bad");
    }

    private void door(String method, String uri, String status, int count) {
        var timer = meters.timer("http.server.requests", "method", method, "uri", uri, "status", status, "outcome", "CLIENT_ERROR");
        for (int i = 0; i < count; i++) timer.record(Duration.ofMillis(5));
    }

    private static VigieProperties settings(Map<String, String> services) {
        return new VigieProperties(null, null, null, null, null, null, services, null, null, null);
    }

    private String facts(SuspicionSource suspicion) {
        return String.valueOf(suspicion(suspicion, "facts"));
    }

    private Object suspicion(SuspicionSource suspicion, String field) {
        return check(new ReportWriter("1", now, () -> List.of(suspicion), Set.of()).write(), "suspicious", field);
    }

    @Test
    void remarqueUnTravailQuiNavancePlus() {
        var active = new AtomicInteger(1);
        var queued = new AtomicInteger(4);
        Gauge.builder("executor.active", active::get).tag("name", "envois").register(meters);
        Gauge.builder("executor.pool.size", () -> 2).tag("name", "envois").register(meters);
        Gauge.builder("executor.queued", queued::get).tag("name", "envois").register(meters);
        Gauge.builder("executor.active", () -> 1).tag("name", "taskScheduler").register(meters);
        Gauge.builder("executor.pool.size", () -> 1).tag("name", "taskScheduler").register(meters);
        Gauge.builder("executor.queued", () -> 9).tag("name", "taskScheduler").register(meters);
        var done = meters.counter("executor.completed", "name", "envois");
        var work = new WorkSource(() -> meters, () -> Set.of("taskScheduler"), clock);
        java.util.function.Function<String, Object> read =
                field -> check(new ReportWriter("1", now, () -> List.of(work), Set.of()).write(), "background", field);
        assertThat(read.apply("value")).as("un fil est libre").isEqualTo("Rien en attente");
        active.set(2);
        assertThat(read.apply("value")).isEqualTo("4 en attente");
        now = now.plus(Duration.ofMinutes(20));
        done.increment();
        assertThat(read.apply("level")).as("long, mais il avance").isEqualTo("ok");
        now = now.plus(Duration.ofMinutes(20));
        assertThat(read.apply("value")).isEqualTo("4 en attente, rien de terminé depuis 20 min");
        assertThat(read.apply("level")).isEqualTo("bad");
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
        var services = new ServiceSource(() -> meters, settings(Map.of("api.paiement.example", "Paiements")), clock);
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
