package io.github.daddyornot.vigie;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.skyscreamer.jsonassert.JSONAssert;
import io.github.daddyornot.vigie.VigieReport.FeatureState;
import io.github.daddyornot.vigie.VigieReport.JobState;
import io.github.daddyornot.vigie.VigieReport.Level;
import io.github.daddyornot.vigie.VigieReport.Page;
import io.github.daddyornot.vigie.VigieReport.Unit;

class VigieReportTest {

    private static final Instant NOW = Instant.parse("2026-12-24T12:00:00Z");

    /**
     * Le même fichier est passé au vrai validateur de Vigie par {@code server/test/report.test.ts}. Si l'un des deux côtés
     * change de format sans l'autre, un des deux tests casse.
     */
    @Test
    void ecritLeRapportDeReference() throws Exception {
        var writer = new ReportWriter("1.9.0", NOW, () -> List.of(VigieReportTest::full, r -> { throw new IllegalStateException(); }), Set.of());
        JSONAssert.assertEquals(Files.readString(Path.of("../../server/test/rapport-spring-boot.json")), writer.write(), true);
    }

    private static void full(VigieReport r) {
        r.check("stripe", "Paiements", true).check("mail", "E-mails", Level.WARN, "2 refusés \"ce matin\"");
        r.check("stripe").description("Stripe répond.").duration(Duration.ofMillis(120)).fact("Mode", "Réel");
        r.backup(NOW, Duration.ofMinutes(90), true).size(90_177_536).restoreTested(NOW, true);
        var run = VigieReport.run(NOW, JobState.FAILED, Duration.ofSeconds(14));
        r.job("factures").label("Factures").state(JobState.FAILED).lastAt(NOW).cron("0 0 3 * * *", ZoneOffset.UTC)
                .duration(Duration.ofSeconds(14)).counts(12, 10, 2).failedStep("envoi").runs(List.of(run));
        r.job("rappels").label("Rappels").suspended("Suspendue à la main");
        r.job("purge").detail("Purge des accès").description("Retire les accès expirés.");
        r.feature("push", "Notifications", true).feature("tournois", "Tournois", FeatureState.PILOT, "2 clubs pilotes");
        r.feature("tournois").description("Inscriptions et tableaux.").group("Compétition").since(NOW);
        r.metric("clubs", "Clubs", 7).metric("cpu", "Processeur", 12.5, Unit.PERCENT);
        r.clientsLabel("Clubs").client("lac", "Club du Lac", Level.WARN, "Formule dépassée")
                .note("7 équipes pour 6 incluses.").gauge("Équipes", 7, 6).fact("Formule", "Moyenne");
        r.activity("pages vues", 12);
        r.runtime(25, "4.1.2", "0.4.0");
        r.page(Page.JOBS, "/exploitation/taches").page(Page.CLIENTS, "/exploitation/clubs?tri=nom");
    }

    @Test
    void deuxVariablesDEnvironnementSuffisent() {
        var environment = new StandardEnvironment();
        environment.getPropertySources().addFirst(new SystemEnvironmentPropertySource("systemEnvironment-essai",
                Map.of("VIGIE_URL", "https://vigie.example", "VIGIE_KEY", "cle")));
        var properties = Binder.get(environment).bind("vigie", VigieProperties.class).get();
        assertThat(properties.url()).isEqualTo("https://vigie.example");
        assertThat(properties.key()).isEqualTo("cle");
    }

    @Test
    void lesPagesSeReglentParRubrique() {
        var source = new MapConfigurationPropertySource(Map.of("vigie.pages.jobs", "/taches"));
        assertThat(new Binder(source).bind("vigie", VigieProperties.class).get().pages()).isEqualTo(Map.of(Page.JOBS, "/taches"));
    }

    @Test
    void unePageEstUnCheminJamaisUnSite() {
        for (var path : new String[] {null, "", "taches", "https://ailleurs.example", "//ailleurs.example", "/\\ailleurs.example"})
            assertThatIllegalArgumentException().isThrownBy(() -> new VigieReport().page(Page.JOBS, path)).withMessage("chemin invalide");
    }

    @Test
    void uneDescriptionLongueNestCoupeeQuA600() {
        var long600 = "a".repeat(600);
        assertThat(written(r -> r.check("a", "A", Level.OK, "Bien").check("a").description(long600)).get("checks").toString()).contains(long600);
        assertThat(written(r -> r.check("a", "A", Level.OK, "Bien").check("a").description(long600 + "a")).get("checks").toString())
                .contains("a".repeat(599) + "…")
                .doesNotContain(long600);
    }

    @Test
    void uneSauvegardeAbsenteResteVisible() {
        assertThat(written(r -> r.backup(null, Duration.ofHours(26), false)).get("backup"))
                .isEqualTo(new java.util.HashMap<>() {{ put("lastAt", null); put("maxAgeHours", 26d); put("remoteOk", false); }});
    }

    @Test
    void refuseUneDonneePersonnelleSansLaCiter() {
        assertThatIllegalArgumentException().isThrownBy(() -> new VigieReport().check("a", "b", Level.OK, "refusé pour lea@exemple.fr"))
                .withMessage("un texte ressemble à une adresse e-mail");
        assertThatIllegalArgumentException().isThrownBy(() -> new VigieReport().job("a").detail("envoyé au 06 12 34 56 78"))
                .withMessage("un texte ressemble à un numéro de téléphone");
    }

    @Test
    void neCompletePasCeQuiNExistePas() {
        assertThatIllegalArgumentException().isThrownBy(() -> new VigieReport().feature("a"));
        assertThatIllegalArgumentException().isThrownBy(() -> new VigieReport().check("a"));
    }

    @Test
    void coupeUnTexteTropLong() {
        assertThat(job(r -> r.job("a").label("x".repeat(100))).get("label")).isEqualTo("x".repeat(79) + "…");
    }

    @Test
    void lePassageAttenduSuitLeDernierPassage() {
        // Dernier passage il y a deux jours : celui d'hier a été manqué, c'est lui qui est attendu.
        assertThat(job(r -> r.job("a").state(JobState.OK).lastAt(NOW.minus(Duration.ofDays(2))).cron("0 0 3 * * *", ZoneOffset.UTC)))
                .containsEntry("nextAt", "2026-12-23T03:00:00Z");
        assertThat(job(r -> r.job("a").state(JobState.NEVER).cron("0 0 3 * * *", ZoneOffset.UTC))).containsEntry("nextAt", "2026-12-25T03:00:00Z");
        assertThat(job(r -> r.job("a").suspended("Coupée").cron("0 0 3 * * *", ZoneOffset.UTC))).doesNotContainKey("nextAt");
        assertThat(job(r -> r.job("a").cron("-"))).doesNotContainKey("nextAt");
    }

    @Test
    void unPassagePartiUnPeuEnAvanceCompte() {
        assertThat(next("2026-12-24T09:59:59.940Z", "0 */30 * * * *")).isEqualTo("2026-12-24T10:30:00Z");
        assertThat(next("2026-12-24T10:00:00.010Z", "0 */30 * * * *")).isEqualTo("2026-12-24T10:30:00Z");
        assertThat(next("2026-12-24T09:55:00Z", "0 */30 * * * *")).as("lancé à la main").isEqualTo("2026-12-24T10:00:00Z");
        assertThat(next("2026-12-24T09:59:50Z", "*/10 * * * * *")).as("très fréquente").isEqualTo("2026-12-24T10:00:00Z");
    }

    private static Object next(String lastAt, String cron) {
        return job(r -> r.job("a").state(JobState.OK).lastAt(Instant.parse(lastAt)).cron(cron, ZoneOffset.UTC)).get("nextAt");
    }

    @Test
    void uneTacheDontOnNeSaitRienEstInconnue() {
        assertThat(job(r -> r.job("a").label("Purge"))).containsEntry("state", "unknown");
    }

    @Test
    void unePartieQuiEchoueNeLaisseRienEtNEmpecheRien() {
        var json = new ReportWriter("1", NOW, () -> List.of(r -> r.metric("a", "Avant", 1), new Casse(), r -> r.metric("c", "Après", 1)), Set.of()).write();
        assertThat(json).contains("Avant", "Après", "Partie illisible : Casse").doesNotContain("À moitié", "secret");
    }

    static class Casse implements VigieReporter {
        @Override
        public void report(VigieReport report) {
            report.metric("b", "À moitié", 1);
            throw new IllegalStateException("secret");
        }
    }

    @Test
    void lAppliCompleteUneTacheEtRemplaceUnControle() {
        var json = new ReportWriter("1", NOW, () -> List.of(
                r -> { r.job("a").state(JobState.OK).lastAt(NOW); r.check("db", "db", true); r.check("x", "Caché", true); },
                r -> { r.job("a").label("Purge"); r.check("db", "Base", false); }), Set.of("x")).write();
        assertThat(json).contains("\"label\":\"Purge\",\"state\":\"ok\"", "\"label\":\"Base\",\"level\":\"bad\"").doesNotContain("Caché");
    }

    @Test
    void tireUnNomLisibleDuCode() {
        assertThat(Names.words("BatchScheduledJobs", "scheduleOrderCleanupJob")).isEqualTo(Names.words("orderCleanupJob"));
        assertThat(Names.label(Names.words("ExpiredAccessPurgeJob", "run"), "x")).isEqualTo("Expired access purge");
        assertThat(Names.label(Names.words("job", "run"), "x")).isEqualTo("x");
    }

    @Test
    void compteLesRequetesDepuisLeRapportPrecedent() {
        var registry = new SimpleMeterRegistry();
        var source = new TrafficSource(() -> registry, new VigieProperties(null, null, null, null, null, null, null, null, null, null), java.time.Clock.systemUTC());
        assertThat(written(source)).as("appli sans page web").doesNotContainKey("activity");
        registry.timer("http.server.requests", "uri", "/api/clubs").record(Duration.ofMillis(5));
        registry.timer("http.server.requests", "uri", "/api/clubs").record(Duration.ofMillis(5));
        registry.timer("http.server.requests", "uri", "/actuator/health").record(Duration.ofMillis(5));
        assertThat(written(source).get("activity")).isEqualTo(Map.of("label", "requêtes", "count", 2L));
        assertThat(written(source).get("activity")).isEqualTo(Map.of("label", "requêtes", "count", 0L));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> job(VigieReporter reporter) {
        return ((List<Map<String, Object>>) written(reporter).get("jobs")).getFirst();
    }

    private static Map<String, Object> written(VigieReporter reporter) {
        var report = new VigieReport();
        reporter.report(report);
        return report.write("1", NOW, List.of());
    }
}
