package io.github.daddyornot.vigie;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.sun.net.httpserver.HttpServer;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import java.net.InetSocketAddress;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.batch.core.BatchStatus;
import org.springframework.batch.core.job.Job;
import org.springframework.batch.core.job.builder.JobBuilder;
import org.springframework.batch.core.job.parameters.JobParameters;
import org.springframework.batch.core.job.parameters.JobParametersBuilder;
import org.springframework.batch.core.launch.JobOperator;
import org.springframework.batch.core.repository.JobRepository;
import org.springframework.batch.core.step.builder.StepBuilder;
import org.springframework.batch.infrastructure.item.ExecutionContext;
import org.springframework.batch.infrastructure.item.support.ListItemReader;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.persistence.autoconfigure.EntityScan;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.transaction.PlatformTransactionManager;

/** Une vraie petite appli Spring Boot, avec ses batchs, ses tâches et sa santé, face à un faux Vigie. */
class StarterTest {

    private static final BlockingQueue<String[]> RECEIVED = new LinkedBlockingQueue<>();
    private static HttpServer server;
    private static ConfigurableApplicationContext app;

    @BeforeAll
    static void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/ingest/report", exchange -> {
            var headers = exchange.getRequestHeaders();
            RECEIVED.add(new String[] {
                headers.getFirst("Authorization"), headers.getFirst("Content-Length"), new String(exchange.getRequestBody().readAllBytes(), "UTF-8")
            });
            exchange.sendResponseHeaders(500, -1);
            exchange.close();
        });
        server.start();
        app = SpringApplication.run(
                App.class,
                "--spring.datasource.url=jdbc:h2:mem:vigie",
                "--spring.batch.jdbc.initialize-schema=always",
                "--spring.batch.job.enabled=false",
                "--spring.application.version=2.3.4",
                "--vigie.url=http://127.0.0.1:" + server.getAddress().getPort() + "/",
                "--vigie.key=vigie_essai",
                "--spring.jpa.hibernate.ddl-auto=create-drop",
                "--vigie.jobs.jamais=Batch de réserve",
                "--vigie.jobs.Taches.disparue=Tâche renommée");
    }

    @AfterAll
    static void stop() {
        app.close();
        server.stop(0);
    }

    @Test
    void remplitLeRapportToutSeul() throws Exception {
        app.getBean(Clubs.class).save(new Club());
        var operator = app.getBean(JobOperator.class);
        var repository = app.getBean(JobRepository.class);
        operator.start(app.getBean("factures", Job.class), run(1));
        operator.start(app.getBean("rappels", Job.class), run(1));
        operator.start(app.getBean("rappels", Job.class), run(2));
        // Une exécution laissée « en cours » par un arrêt brutal, avant le démarrage de cette appli.
        var abandoned = repository.createJobExecution(repository.createJobInstance("coupe", run(1)), run(1), new ExecutionContext());
        abandoned.setStatus(BatchStatus.STARTED);
        abandoned.setStartTime(LocalDateTime.now().minusHours(3));
        repository.update(abandoned);
        waitFor(() -> app.getBean(Taches.class).nettoyages > 0 && app.getBean(Taches.class).casses > 0);

        assertThat(app.getBean(BatchFailures.class).names()).as("noté sans relire la base").containsExactly("rappels");

        // Le premier envoi a lieu 10 secondes après le démarrage.
        var sent = RECEIVED.poll(20, TimeUnit.SECONDS);
        assertThat(sent).isNotNull();
        assertThat(sent[0]).isEqualTo("Bearer vigie_essai");
        assertThat(sent[1]).as("Vigie refuse un envoi sans taille").isNotNull();
        var json = sent[2];

        assertThat(JsonPath.<String>read(json, "$.version")).isEqualTo("2.3.4");
        assertThat(one(json, "jobs", "factures", "label")).as("@VigieJob sur le batch").isEqualTo("Rattrapage des factures");
        assertThat(one(json, "jobs", "factures", "state")).isEqualTo("ok");
        assertThat(one(json, "jobs", "factures", "counts").toString()).isEqualTo("{read=3, written=3, skipped=0}");
        assertThat(one(json, "jobs", "factures", "nextAt")).as("lu sur la méthode qui lance le batch").isNotNull();
        assertThat(json).as("pas de doublon de ce batch").doesNotContain("lancerFacturesJob");

        assertThat(one(json, "jobs", "rappels", "state")).isEqualTo("failed");
        assertThat(one(json, "jobs", "rappels", "failedStep")).isEqualTo("envoi");
        assertThat((List<?>) one(json, "jobs", "rappels", "runs")).hasSize(2);
        assertThat(one(json, "jobs", "rappels", "label")).isEqualTo("Rappels");
        assertThat(one(json, "jobs", "rappels", "nextAt")).as("ajouté par l'appli").isNotNull();
        assertThat(one(json, "jobs", "jamais", "state")).isEqualTo("never");
        assertThat(one(json, "jobs", "jamais", "label")).as("réglage").isEqualTo("Batch de réserve");
        assertThat(one(json, "jobs", "coupe", "state")).isEqualTo("failed");
        assertThat(one(json, "jobs", "coupe", "detail")).isEqualTo("Interrompue par un arrêt de l’appli");

        assertThat(one(json, "jobs", "Taches.nettoyer", "state")).isEqualTo("ok");
        assertThat(one(json, "jobs", "Taches.nettoyer", "label")).isEqualTo("Nettoyage");
        assertThat(one(json, "jobs", "Taches.casser", "label")).isEqualTo("Casser");
        assertThat(one(json, "jobs", "Taches.casser", "state")).isEqualTo("failed");
        assertThat(one(json, "jobs", "Taches.disparue", "state")).isEqualTo("unknown");
        assertThat(json).as("tâche trop fréquente").doesNotContain("battement");

        assertThat(one(json, "checks", "db", "label")).isEqualTo("Base de données");
        assertThat(one(json, "checks", "partenaire", "level")).isEqualTo("bad");
        assertThat(one(json, "metrics", "disk", "unit")).isEqualTo("percent");
        assertThat(JsonPath.<String>read(json, "$.startedAt")).isNotNull();
        assertThat(one(json, "checks", "connections", "value").toString()).as("lu sur la vraie base").matches("\\d+ prises? sur 10");
        assertThat(((Number) one(json, "metrics", "log-errors", "value")).intValue()).as("les tâches en échec").isPositive();
        assertThat(((Number) one(json, "metrics", "Clubs.count", "value")).intValue()).as("repository").isEqualTo(1);
        assertThat(((Number) one(json, "metrics", "equipes", "value")).intValue()).isEqualTo(4);
        assertThat(one(json, "features", "Metier.tournois", "state")).isEqualTo("off");
        assertThat(one(json, "checks", "Metier.paiements", "level")).as("une exception vaut non").isEqualTo("bad");
        assertThat(one(json, "checks", "vigie:report", "value")).isEqualTo("Partie illisible : Metier.impossible");
        assertThat(json).as("aucun message d'erreur brut").doesNotContain("Léa", "refusé pour");
        assertThat(one(json, "jobs", "rappels", "detail")).isEqualTo("Arrêt à l’étape « envoi » : IllegalStateException");
        assertThat(one(json, "jobs", "Taches.casser", "detail")).isEqualTo("La dernière exécution a échoué : IllegalStateException");
        assertThat(JsonPath.<String>read(json, "$.runtime.springBoot")).matches("\\d+\\.\\d+\\.\\d+.*");
        assertThat(one(json, "checks", "background", "value")).isEqualTo("Rien en attente");
        assertThat(json).as("pas de connexion vue : ne pas dire « 0 refus »").doesNotContain("Connexions refusées");
    }

    @Test
    void compteLesMotsDePasseRefusesMaisPasLesJetonsPerimes() {
        var refused = new RefusedPasswords();
        var who = new org.springframework.security.authentication.TestingAuthenticationToken("lea", "x");
        class InvalidBearerTokenException extends org.springframework.security.core.AuthenticationException {
            InvalidBearerTokenException() {
                super("périmé");
            }
        }
        refused.onApplicationEvent(new org.springframework.security.authentication.event.AuthenticationFailureBadCredentialsEvent(
                who, new org.springframework.security.authentication.BadCredentialsException("non")));
        refused.onApplicationEvent(new org.springframework.security.authentication.event.AuthenticationFailureBadCredentialsEvent(
                who, new InvalidBearerTokenException()));
        assertThat(refused.count()).isEqualTo(1);
    }

    @Test
    void baseInjoignableAucunBatchEnRetard() {
        var startedAt = Instant.now().minus(Duration.ofDays(3));
        var report = new ReportWriter("1", startedAt, () -> List.of(
                new BatchSource(() -> { throw new IllegalStateException("base injoignable"); },
                        () -> Map.of(app.getBean("factures", Job.class), "Factures"), startedAt),
                new ScheduledSource(() -> app.getBeanProvider(ScheduledTaskHolder.class).stream(), () -> Stream.of("factures", "rappels")),
                r -> r.job("rappels").cron("0 0 * * * *")), Set.of()).write();

        for (var batch : List.of("factures", "rappels")) {
            assertThat(one(report, "jobs", batch, "state")).isEqualTo("unknown");
            assertThat(JsonPath.<List<?>>read(report, "$.jobs[?(@.id=='" + batch + "')].nextAt")).as(batch).isEmpty();
        }
        assertThat(report).contains("Partie illisible : batchs");
    }

    @Test
    void sansCleNiHttpsRienNePart() {
        for (var properties : List.of(
                new VigieProperties("https://vigie.example", " ", null, null, null, null, null, null, null, null),
                new VigieProperties("http://vigie.example", "cle", null, null, null, null, null, null, null, null),
                new VigieProperties(null, "cle", null, null, null, null, null, null, null, null),
                new VigieProperties("pas une adresse", "cle", null, null, null, null, null, null, null, null))) {
            var sender = new VigieSender(properties, null, Set::of);
            sender.start();
            assertThat(sender.isRunning()).isFalse();
        }
    }

    @Test
    void continueApresUnEchec() throws Exception {
        var refusals = new LinkedBlockingQueue<Integer>();
        var other = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        other.createContext("/", e -> {
            refusals.add(1);
            e.sendResponseHeaders(422, -1);
            e.close();
        });
        other.start();
        var properties = new VigieProperties("http://localhost:" + other.getAddress().getPort(), "cle", null, null, null, null, null, null, null, null);
        var writer = new ReportWriter("1", java.time.Instant.now(), List::of, java.util.Set.of());
        var sender = new VigieSender(properties, writer, Set::of, Duration.ZERO, Duration.ofMillis(50), Duration.ofHours(1));
        sender.start();
        try {
            for (int i = 0; i < 3; i++) assertThat(refusals.poll(5, TimeUnit.SECONDS)).isNotNull();
        } finally {
            sender.stop();
            other.stop(0);
        }
        assertThat(sender.isRunning()).isFalse();
    }

    @Test
    void envoieToutDeSuiteQuandVigieLeDemande() throws Exception {
        var asks = new LinkedBlockingQueue<String>(List.of("{\"send\":false}", "<html>", "{\"send\":true}"));
        var seen = new LinkedBlockingQueue<String>();
        var other = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        other.createContext("/", e -> {
            seen.add(e.getRequestMethod() + " " + e.getRequestHeaders().getFirst("Authorization"));
            var answer = "GET".equals(e.getRequestMethod()) ? asks.poll() : null;
            var body = answer == null ? new byte[0] : answer.getBytes();
            e.sendResponseHeaders(answer == null ? 404 : 200, body.length == 0 ? -1 : body.length);
            e.getResponseBody().write(body);
            e.close();
        });
        other.start();
        var properties = new VigieProperties("http://localhost:" + other.getAddress().getPort(), "cle", null, null, null, null, null, null, null, null);
        var writer = new ReportWriter("1", Instant.now(), List::of, Set.of());
        var sender = new VigieSender(properties, writer, Set::of, Duration.ZERO, Duration.ofHours(1), Duration.ofMillis(50));
        sender.start();
        try {
            for (var expected : List.of("POST", "GET", "GET", "GET", "POST", "GET", "GET"))
                assertThat(seen.poll(5, TimeUnit.SECONDS)).isEqualTo(expected + " Bearer cle");
        } finally {
            sender.stop();
            other.stop(0);
        }
    }

    @Test
    void envoieToutDeSuiteQuandUneTacheEchoue() throws Exception {
        var posts = new LinkedBlockingQueue<Integer>();
        var other = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        other.createContext("/", e -> {
            if ("POST".equals(e.getRequestMethod())) posts.add(1);
            e.sendResponseHeaders(404, -1);
            e.close();
        });
        other.start();
        var failing = new java.util.concurrent.CopyOnWriteArraySet<String>(Set.of("ancienne"));
        var properties = new VigieProperties("http://localhost:" + other.getAddress().getPort(), "cle", null, null, null, null, null, null, null, null);
        var writer = new ReportWriter("1", Instant.now(), List::of, Set.of());
        var sender = new VigieSender(properties, writer, () -> failing, Duration.ZERO, Duration.ofHours(1), Duration.ofMillis(50));
        sender.start();
        try {
            assertThat(posts.poll(5, TimeUnit.SECONDS)).as("premier rapport").isNotNull();
            assertThat(posts.poll(400, TimeUnit.MILLISECONDS)).as("déjà dit").isNull();
            failing.add("factures");
            assertThat(posts.poll(5, TimeUnit.SECONDS)).isNotNull();
            assertThat(posts.poll(400, TimeUnit.MILLISECONDS)).as("une seule fois").isNull();
        } finally {
            sender.stop();
            other.stop(0);
        }
    }

    private static Object one(String json, String list, String id, String field) {
        List<Object> found = JsonPath.read(json, "$." + list + "[?(@.id == '" + id + "')]." + field);
        assertThat(found).as(list + " " + id + " " + field + " dans " + json).hasSize(1);
        return found.getFirst();
    }

    private static JobParameters run(long number) {
        return new JobParametersBuilder().addLong("run", number).toJobParameters();
    }

    private static void waitFor(java.util.function.BooleanSupplier done) throws InterruptedException {
        for (int i = 0; i < 100 && !done.getAsBoolean(); i++) Thread.sleep(50);
        assertThat(done.getAsBoolean()).isTrue();
    }

    @SpringBootApplication
    @EnableScheduling
    @EnableJpaRepositories(considerNestedRepositories = true)
    @EntityScan(basePackageClasses = StarterTest.class)
    static class App {

        @Bean
        @VigieJob("Rattrapage des factures")
        Job factures(JobRepository repository, PlatformTransactionManager tx) {
            return new JobBuilder("factures", repository)
                    .start(new StepBuilder("lecture", repository)
                            .<Integer, Integer>chunk(2)
                            .transactionManager(tx)
                            .reader(new ListItemReader<>(List.of(1, 2, 3)))
                            .writer(items -> {})
                            .build())
                    .build();
        }

        @Bean
        Job rappels(JobRepository repository) {
            return job(repository, "rappels", "envoi", true);
        }

        @Bean
        Job jamais(JobRepository repository) {
            return job(repository, "jamais", "x", false);
        }

        @Bean
        Job coupe(JobRepository repository) {
            return job(repository, "coupe", "x", false);
        }

        private static Job job(JobRepository repository, String name, String step, boolean fails) {
            return new JobBuilder(name, repository)
                    .start(new StepBuilder(step, repository)
                            .tasklet((contribution, context) -> {
                                if (fails) throw new IllegalStateException("refusé pour Léa");
                                return null;
                            })
                            .build())
                    .build();
        }

        @Bean
        Metier metier() {
            return new Metier();
        }

        @Bean
        Taches taches() {
            return new Taches();
        }

        @Bean
        VigieReporter complement() {
            return r -> r.job("rappels").cron("0 30 2 * * *");
        }

        @Bean
        HealthIndicator partenaireHealthIndicator() {
            return () -> Health.down(new IllegalStateException("refusé pour Léa")).build();
        }
    }

    static class Taches {

        volatile int nettoyages;
        volatile int casses;

        @VigieJob("Nettoyage")
        @Scheduled(fixedDelay = 3_600_000)
        void nettoyer() {
            nettoyages++;
        }

        @Scheduled(fixedDelay = 3_600_000)
        void casser() {
            casses++;
            throw new IllegalStateException("refusé pour Léa");
        }

        @Scheduled(fixedDelay = 25_000)
        void battement() {}

        @Scheduled(cron = "0 30 2 * * *", zone = "Europe/Paris")
        void lancerFacturesJob() {}
    }

    static class Metier {

        @VigieMetric(value = "Équipes", id = "equipes")
        int equipes() {
            return 4;
        }

        @VigieMetric("Impossible")
        int impossible() {
            throw new IllegalStateException("refusé pour Léa");
        }

        @VigieFeature("Tournois")
        boolean tournois() {
            return false;
        }

        @VigieCheck("Paiements")
        boolean paiements() {
            throw new IllegalStateException("refusé pour Léa");
        }
    }

    @Entity
    static class Club {
        @Id
        @GeneratedValue
        Long id;
    }

    interface Clubs extends JpaRepository<Club, Long> {

        @Override
        @VigieMetric("Clubs")
        long count();
    }
}
