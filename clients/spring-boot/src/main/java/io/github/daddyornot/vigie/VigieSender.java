package io.github.daddyornot.vigie;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse.BodyHandlers;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;

/**
 * Envoie le rapport toutes les 5 minutes, sur son propre fil, ou plus tôt si le propriétaire appuie sur « Actualiser » dans
 * Vigie ou si une tâche vient d'échouer. Rien de ce qui se passe ici ne doit gêner l'appli : délais courts, erreurs journalisées une fois, pas de nouvelle
 * tentative.
 *
 * <p>C'est toujours l'appli qui appelle Vigie, jamais l'inverse : rien à ouvrir sur le serveur. De la réponse, seul un « oui »
 * est lu, et il ne peut que faire partir ce même rapport.
 */
final class VigieSender implements SmartLifecycle {

    private static final Logger LOG = LoggerFactory.getLogger(VigieSender.class);
    private static final Duration FIRST = Duration.ofSeconds(10);
    private static final Duration EVERY = Duration.ofMinutes(5);
    private static final Duration ASK_EVERY = Duration.ofSeconds(30);
    private static final String WANTED = "{\"send\":true}";
    private static final Set<String> LOCAL = Set.of("localhost", "127.0.0.1", "[::1]");

    private final String url;
    private final String key;
    private final ReportWriter writer;
    private final Duration first;
    private final Duration every;
    private final Duration askEvery;
    private final Supplier<Set<String>> failing;
    private Set<String> told = Set.of();
    private long sentAt;
    private volatile ScheduledExecutorService executor;
    private HttpClient http;
    private String lastProblem = "";

    /** @param failing les tâches dont le dernier passage a échoué, lues en mémoire : c'est demandé toutes les 30 secondes */
    VigieSender(VigieProperties properties, ReportWriter writer, Supplier<Set<String>> failing) {
        this(properties, writer, failing, FIRST, EVERY, ASK_EVERY);
    }

    VigieSender(
            VigieProperties properties, ReportWriter writer, Supplier<Set<String>> failing, Duration first, Duration every, Duration askEvery) {
        this.url = properties.url();
        this.key = properties.key() == null ? "" : properties.key().strip();
        this.writer = writer;
        this.first = first;
        this.every = every;
        this.askEvery = askEvery;
        this.failing = failing;
    }

    @Override
    public void start() {
        if (key.isEmpty()) {
            LOG.info("Vigie : pas de clé, aucun rapport ne sera envoyé");
            return;
        }
        var target = target(url);
        if (target == null) {
            LOG.warn("Vigie : vigie.url manque ou n'est pas en https, aucun rapport ne sera envoyé");
            return;
        }
        http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        // Interne et non déclaré à Spring : un planificateur de plus pourrait être pris pour celui de l'appli.
        executor = Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("vigie").daemon().factory());
        executor.scheduleWithFixedDelay(() -> regular(target), first.toMillis(), every.toMillis(), TimeUnit.MILLISECONDS);
        var firstAsk = first.plus(askEvery);
        executor.scheduleWithFixedDelay(() -> onDemand(target), firstAsk.toMillis(), askEvery.toMillis(), TimeUnit.MILLISECONDS);
    }

    @Override
    public void stop() {
        var running = executor;
        executor = null;
        if (running == null) return;
        running.shutdownNow();
        http.shutdownNow();
    }

    @Override
    public boolean isRunning() {
        return executor != null;
    }

    /** La clé ne part jamais en clair, sauf vers la machine elle-même pendant le développement. */
    private static URI target(String url) {
        try {
            var base = URI.create(url == null ? "" : url.strip().replaceFirst("/+$", ""));
            if (base.getHost() == null) return null;
            if (!"https".equals(base.getScheme()) && !("http".equals(base.getScheme()) && LOCAL.contains(base.getHost()))) return null;
            return URI.create(base + "/ingest/report");
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** Un rapport vient de partir à la demande : le suivant attend son tour, Vigie le refuserait. */
    private void regular(URI target) {
        if (sentAt == 0 || System.nanoTime() - sentAt > every.toNanos() / 2) send(target);
    }

    /** Une Vigie plus ancienne ne connaît pas cette question. Sans « oui » clair, rien ne part et rien n'est journalisé. */
    private void onDemand(URI target) {
        try {
            if (hasNewFailure()) {
                send(target);
                return;
            }
            var response = http.send(request(target).GET().build(), BodyHandlers.ofString());
            if (response.statusCode() == 200 && WANTED.equals(response.body().strip())) send(target);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Throwable e) {
            LOG.debug("Vigie : demande de nouvelles illisible", e);
        }
    }

    /** Vigie refuse deux rapports à moins de 30 secondes : trop tôt, l'échec partira au tour suivant. */
    private boolean hasNewFailure() {
        return System.nanoTime() - sentAt > askEvery.toNanos() * 31 / 30 && !told.containsAll(failing.get());
    }

    private HttpRequest.Builder request(URI target) {
        return HttpRequest.newBuilder(target).timeout(Duration.ofSeconds(10)).header("Authorization", "Bearer " + key);
    }

    /** Attrape tout : une exception arrêterait les envois pour de bon. */
    private void send(URI target) {
        sentAt = System.nanoTime();
        try {
            told = Set.copyOf(failing.get());
            var request = request(target)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(writer.write()))
                    .build();
            var response = http.send(request, BodyHandlers.ofString());
            if (response.statusCode() / 100 == 2) problem("");
            else problem("réponse " + response.statusCode() + " " + excerpt(response.body()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Throwable e) {
            problem(e.getClass().getSimpleName());
        }
    }

    /** Vigie explique ses refus sans jamais citer la valeur en cause. */
    private static String excerpt(String body) {
        return body.substring(0, Math.min(200, body.length())).replaceAll("\\R", " ");
    }

    /** Un même problème n'est écrit qu'une fois, pas toutes les 5 minutes. */
    private void problem(String now) {
        if (now.equals(lastProblem)) return;
        if (now.isEmpty()) LOG.info("Vigie : les rapports passent à nouveau");
        else LOG.warn("Vigie : rapport non reçu, {}", now);
        lastProblem = now;
    }
}
