package io.github.daddyornot.vigie;

import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.batch.core.job.Job;
import org.springframework.batch.core.repository.JobRepository;
import org.springframework.beans.factory.ListableBeanFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.SpringBootVersion;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.health.registry.HealthContributorRegistry;
import org.springframework.boot.info.BuildProperties;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.security.authentication.event.AuthenticationFailureBadCredentialsEvent;
import org.springframework.util.StringUtils;

/** Ajouter la dépendance suffit. Sans clé, rien n'est envoyé. */
@AutoConfiguration
@EnableConfigurationProperties(VigieProperties.class)
public class VigieAutoConfiguration {

    /** Le plus précis passe en dernier et l'emporte : le code, les annotations, les réglages, puis les classes de l'appli. */
    @Bean
    VigieSender vigieSender(
            VigieProperties properties,
            ObjectProvider<Found> found,
            ObjectProvider<VigieReporter> reporters,
            ObjectProvider<BatchNames> batches,
            ObjectProvider<BatchFailed> failures,
            ObjectProvider<ScheduledTaskHolder> tasks,
            ObjectProvider<BuildProperties> build,
            ConfigurableApplicationContext context) {
        // Absente hors du jar publié, comme dans les tests.
        var starter = VigieAutoConfiguration.class.getPackage().getImplementationVersion();
        var fixed = new ArrayList<VigieReporter>();
        fixed.add(new MemorySource());
        fixed.add(r -> r.runtime(Runtime.version().feature(), SpringBootVersion.getVersion(), starter));
        found.stream().map(Found::part).forEach(fixed::add);
        var scheduled = new ScheduledSource(tasks::stream, () -> batches.stream().flatMap(BatchNames::get));
        fixed.add(scheduled);
        var annotated = new AnnotatedSource(context.getBeanFactory());
        return new VigieSender(properties, new ReportWriter(
                version(properties, build.getIfAvailable(), context),
                startedAt(context),
                () -> Stream.of(
                                fixed.stream(),
                                annotated.parts().stream(),
                                Stream.of(new JobNames(properties.jobs()), new Pages(properties.pages())),
                                reporters.orderedStream())
                        .<VigieReporter>flatMap(s -> s)
                        .toList(),
                properties.hidden()),
                () -> Stream.concat(scheduled.failing(), failures.stream().flatMap(BatchFailed::get)).collect(Collectors.toSet()));
    }

    /** Ce qu'une bibliothèque présente dans l'appli permet de lire. */
    record Found(Part part) {}

    @FunctionalInterface
    interface PasswordCount {
        long get();
    }

    @FunctionalInterface
    interface BatchNames {
        Stream<String> get();
    }

    @FunctionalInterface
    interface BatchFailed {
        Stream<String> get();
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(HealthContributorRegistry.class)
    static class HealthConfiguration {

        @Bean
        Found vigieHealth(ObjectProvider<HealthContributorRegistry> registry, VigieProperties properties) {
            return new Found(new HealthSource(() -> registry.stream().flatMap(r -> r.stream()), properties.checks()));
        }
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(MeterRegistry.class)
    static class TrafficConfiguration {

        @Bean
        Found vigieServices(ObjectProvider<MeterRegistry> registry, VigieProperties properties) {
            return new Found(new ServiceSource(registry::getIfUnique, properties, Clock.systemUTC()));
        }

        @Bean
        Found vigieSuspicion(ObjectProvider<MeterRegistry> registry, ObjectProvider<PasswordCount> passwords, VigieProperties properties) {
            return new Found(new SuspicionSource(
                    registry::getIfUnique, () -> passwords.stream().mapToLong(PasswordCount::get).sum(), properties, Clock.systemUTC()));
        }

        @Bean
        Found vigieWork(ObjectProvider<MeterRegistry> registry, ListableBeanFactory beans) {
            return new Found(new WorkSource(
                    registry::getIfUnique, () -> Set.of(beans.getBeanNamesForType(ThreadPoolTaskScheduler.class, true, false)), Clock.systemUTC()));
        }

        @Bean
        Found vigieTraffic(ObjectProvider<MeterRegistry> registry, VigieProperties properties) {
            return new Found(new TrafficSource(registry::getIfUnique, properties, Clock.systemUTC()));
        }
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(AuthenticationFailureBadCredentialsEvent.class)
    static class SecurityConfiguration {

        @Bean
        RefusedPasswords vigieRefusedPasswords() {
            return new RefusedPasswords();
        }

        @Bean
        PasswordCount vigiePasswordCount(RefusedPasswords refused) {
            return refused::count;
        }
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(JobRepository.class)
    static class BatchConfiguration {

        @Bean
        Found vigieBatches(ObjectProvider<JobRepository> repository, ListableBeanFactory beans, ConfigurableApplicationContext context) {
            return new Found(new BatchSource(repository::getObject, () -> labels(beans), startedAt(context)));
        }

        /** « static » : créé avant les batchs, sans entraîner le reste de l'appli. */
        @Bean
        static BatchFailures vigieBatchFailures() {
            return new BatchFailures();
        }

        @Bean
        BatchFailed vigieBatchFailed(BatchFailures failures) {
            return () -> failures.names().stream();
        }

        @Bean
        BatchNames vigieBatchNames(ObjectProvider<Job> jobs) {
            return () -> jobs.stream().map(Job::getName);
        }

        private static Map<Job, String> labels(ListableBeanFactory beans) {
            var out = new LinkedHashMap<Job, String>();
            beans.getBeansOfType(Job.class).forEach((name, job) -> {
                var chosen = beans.findAnnotationOnBean(name, VigieJob.class);
                out.put(job, chosen == null ? null : chosen.value());
            });
            return out;
        }
    }

    private static Instant startedAt(ConfigurableApplicationContext context) {
        return Instant.ofEpochMilli(context.getStartupDate());
    }

    /** Spring Boot remplit {@code spring.application.version} avec la version du projet, lue dans le jar. */
    private static String version(VigieProperties properties, BuildProperties build, ConfigurableApplicationContext context) {
        return Stream.of(
                        properties.version(),
                        build == null ? null : build.getVersion(),
                        context.getEnvironment().getProperty("spring.application.version"))
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse("inconnue");
    }

    record Pages(Map<VigieReport.Page, String> paths) implements Part {

        @Override
        public String name() {
            return "réglage des pages";
        }

        @Override
        public void report(VigieReport report) {
            paths.forEach(report::page);
        }
    }

    /** Une tâche nommée dans les réglages puis renommée dans le code reste visible, sans nouvelles, au lieu de disparaître. */
    record JobNames(Map<String, String> labels) implements Part {

        @Override
        public String name() {
            return "réglages";
        }

        @Override
        public void report(VigieReport report) {
            labels.forEach((id, label) -> report.job(id).label(label));
        }
    }
}
