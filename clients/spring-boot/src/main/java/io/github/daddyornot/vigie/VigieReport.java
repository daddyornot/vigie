package io.github.daddyornot.vigie;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.UnaryOperator;
import java.util.regex.Pattern;
import org.springframework.scheduling.support.CronExpression;

/**
 * Le rapport en cours d'écriture. Redonner un identifiant complète une tâche et remplace le reste : l'appli peut ainsi
 * corriger ce que le starter a trouvé tout seul.
 *
 * <p>Vigie refuse un rapport entier pour un seul champ invalide. Les mêmes règles sont donc appliquées ici, à l'écriture :
 * un texte trop long est coupé, une valeur invalide ou qui ressemble à une donnée personnelle lève une exception.
 */
public final class VigieReport {

    public enum Level { OK, WARN, BAD }

    public enum JobState { OK, FAILED, RUNNING, NEVER, SUSPENDED, UNKNOWN }

    public enum FeatureState { ON, PILOT, OFF }

    public enum Unit { COUNT, PERCENT, BYTES }

    /** Une rubrique de Vigie qui peut avoir sa page dans l'appli. */
    public enum Page { CLIENTS, JOBS, FEATURES, HEALTH }

    /** Vigie en accepte 40 : le dernier est gardé pour signaler un rapport incomplet. */
    private static final int MAX_CHECKS = 39;
    private static final int MAX_JOBS = 100;
    private static final int MAX_FEATURES = 100;
    private static final int MAX_METRICS = 40;
    private static final int MAX_CLIENTS = 300;
    private static final int MAX_COUNT = 1_000_000_000;

    private static final Pattern ID = Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}");
    private static final Pattern PATH = Pattern.compile("/(?!/)[a-zA-Z0-9_\\-.~/?=&#]{0,199}");
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+", Pattern.UNICODE_CHARACTER_CLASS);
    private static final Pattern PHONE =
            Pattern.compile("(?:\\+33|\\b0)\\s?[1-9](?:[\\s.-]?\\d{2}){4}\\b", Pattern.UNICODE_CHARACTER_CLASS);

    private final Map<String, Map<String, Object>> checks = new LinkedHashMap<>();
    private final Map<String, Job> jobs = new LinkedHashMap<>();
    private final Map<String, Map<String, Object>> features = new LinkedHashMap<>();
    private final Map<String, Map<String, Object>> metrics = new LinkedHashMap<>();
    private final Map<String, Client> clients = new LinkedHashMap<>();
    private final Map<String, Object> pages = new LinkedHashMap<>();
    private String clientsLabel;
    private Backup backup;
    private Map<String, Object> activity;
    private Map<String, Object> runtime;

    VigieReport() {}

    // ---------- Ce que l'appli peut dire ----------

    /** Un contrôle qui répond ou non, par exemple un service extérieur. */
    public VigieReport check(String id, String label, boolean ok) {
        return check(id, label, ok ? Level.OK : Level.BAD, ok ? "Répond" : "Ne répond pas");
    }

    public VigieReport check(String id, String label, Level level, String value) {
        put(checks, id, MAX_CHECKS, "label", text(label, 60), "level", name(level), "value", text(value, 120));
        return this;
    }

    /** Un nombre à suivre dans le temps. L'identifiant ne doit plus changer : l'historique est rangé dessous. */
    public VigieReport metric(String id, String label, long value) {
        return metric(id, label, value, Unit.COUNT);
    }

    public VigieReport metric(String id, String label, double value, Unit unit) {
        if (!Double.isFinite(value) || value < 0 || value > (1L << 53) - 1) throw new IllegalArgumentException("nombre invalide");
        Number written = value == Math.rint(value) ? (Number) (long) value : (Number) value;
        put(metrics, id, MAX_METRICS, "label", text(label, 60), "value", written, "unit", name(unit));
        return this;
    }

    /** Une fonction activable de l'appli. */
    public VigieReport feature(String id, String label, boolean on) {
        return feature(id, label, on ? FeatureState.ON : FeatureState.OFF, null);
    }

    /** @param detail précision affichée sous le nom, ou {@code null} */
    public VigieReport feature(String id, String label, FeatureState state, String detail) {
        put(features, id, MAX_FEATURES, "label", text(label, 80), "state", name(state), "detail", optional(detail, 200));
        return this;
    }

    /** Complète une fonction donnée juste avant, dans la même classe : ce qu'elle fait, sa famille, son dernier changement. */
    public Feature feature(String id) {
        return new Feature(known(features, id));
    }

    /** Complète un contrôle donné juste avant, dans la même classe : ce qu'il vérifie, son temps de réponse, d'autres chiffres. */
    public Check check(String id) {
        return new Check(known(checks, id));
    }

    /** Une tâche : celle que le starter a trouvée sous ce nom, à compléter, ou une nouvelle. */
    public Job job(String id) {
        checkId(id);
        room(jobs, id, MAX_JOBS);
        return jobs.computeIfAbsent(id, i -> new Job());
    }

    /**
     * @param lastAt dernière sauvegarde réussie, ou {@code null} s'il n'y en a aucune
     * @param maxAge au-delà, elle est en retard
     * @param remoteOk une copie existe hors du serveur
     */
    public Backup backup(Instant lastAt, Duration maxAge, boolean remoteOk) {
        if (maxAge.isNegative() || maxAge.isZero() || maxAge.compareTo(Duration.ofDays(31)) > 0)
            throw new IllegalArgumentException("âge maximal invalide");
        backup = new Backup();
        backup.fields.put("lastAt", date(lastAt));
        backup.fields.put("maxAgeHours", maxAge.toMinutes() / 60d);
        backup.fields.put("remoteOk", remoteOk);
        return backup;
    }

    /** Nom des clients au pluriel, par exemple « Clubs ». Obligatoire si l'appli en envoie. */
    public VigieReport clientsLabel(String label) {
        clientsLabel = text(label, 30);
        return this;
    }

    /** Un client de l'appli : une organisation, jamais une personne. */
    public Client client(String id, String name, Level level, String status) {
        checkId(id);
        room(clients, id, MAX_CLIENTS);
        var client = new Client();
        client.fields.put("name", text(name, 80));
        client.fields.put("status", fields("label", text(status, 40), "level", name(level)));
        clients.put(id, client);
        return client;
    }

    /** Usage depuis le rapport précédent, pas depuis le démarrage. */
    public VigieReport activity(String label, long count) {
        activity = fields("label", text(label, 30), "count", count(count));
        return this;
    }

    /**
     * Où régler une rubrique dans l'espace d'exploitation de l'appli. Seulement le chemin, par exemple
     * « /exploitation/taches » : l'adresse du site se règle dans Vigie.
     */
    public VigieReport page(Page rubric, String path) {
        if (path == null || !PATH.matcher(path).matches()) throw new IllegalArgumentException("chemin invalide");
        pages.put(name(rubric), path);
        return this;
    }

    public static final class Feature {

        private final Map<String, Object> fields;

        private Feature(Map<String, Object> fields) {
            this.fields = fields;
        }

        /** Ce que la fonction change pour les visiteurs. Un texte fixe. */
        public Feature description(String description) {
            fields.put("description", text(description, 600));
            return this;
        }

        /** Famille où la ranger, par exemple « Paiements ». */
        public Feature group(String group) {
            fields.put("group", text(group, 40));
            return this;
        }

        /** Dernier changement connu de l'appli, ou {@code null} : Vigie se fie alors à ses propres relevés. */
        public Feature since(Instant at) {
            if (at != null) fields.put("since", date(at));
            return this;
        }
    }

    public static final class Check {

        private final Map<String, Object> fields;
        private final List<Object> facts = new ArrayList<>();

        private Check(Map<String, Object> fields) {
            this.fields = fields;
        }

        /** Ce que le contrôle vérifie. Un texte fixe. */
        public Check description(String description) {
            fields.put("description", text(description, 600));
            return this;
        }

        public Check duration(Duration duration) {
            fields.put("ms", Math.max(0, duration.toMillis()));
            return this;
        }

        public Check fact(String label, String value) {
            if (facts.size() == 12) throw new IllegalArgumentException("plus de 12 précisions");
            facts.add(VigieReport.fields("label", text(label, 40), "value", text(value, 80)));
            fields.put("facts", facts);
            return this;
        }
    }

    public static final class Job {

        private static final Duration EARLY = Duration.ofSeconds(30);

        private final Map<String, Object> fields = new LinkedHashMap<>();
        /** Rend le passage qui doit suivre un instant donné. */
        private UnaryOperator<Instant> expected;
        private boolean fromJournal;

        private Job() {}

        private Job set(String key, Object value) {
            if (value != null) fields.put(key, value);
            return this;
        }

        public Job label(String label) {
            return set("label", text(label, 80));
        }

        public Job state(JobState state) {
            return set("state", name(state));
        }

        /** Texte fixe ou chiffres, jamais un message d'erreur. */
        public Job detail(String detail) {
            return set("detail", text(detail, 200));
        }

        /** À quoi sert la tâche. Un texte fixe. */
        public Job description(String description) {
            return set("description", text(description, 600));
        }

        public Job suspended(String detail) {
            return state(JobState.SUSPENDED).detail(detail);
        }

        public Job lastAt(Instant at) {
            return set("lastAt", date(at));
        }

        public Job nextAt(Instant at) {
            return set("nextAt", date(at));
        }

        /**
         * Quand la tâche doit passer, au format de {@code @Scheduled} et dans le fuseau du serveur. Vigie signale alors un
         * passage manqué. Inutile si la méthode {@code @Scheduled} porte le nom du batch : le starter fait le lien.
         */
        public Job cron(String expression) {
            return cron(expression, ZoneId.systemDefault());
        }

        public Job cron(String expression, ZoneId zone) {
            if ("-".equals(expression)) return expected(after -> null);
            var cron = CronExpression.parse(expression);
            return expected(after -> {
                ZonedDateTime next = cron.next(after.atZone(zone));
                return next == null ? null : next.toInstant();
            });
        }

        Job expected(UnaryOperator<Instant> expected) {
            this.expected = expected;
            return this;
        }

        /** Son dernier passage vient d'un journal : sans état, c'est que ce journal n'a pas pu être lu. */
        Job fromJournal() {
            fromJournal = true;
            return this;
        }

        public Job duration(Duration duration) {
            return set("durationMs", Math.max(0, duration.toMillis()));
        }

        /** Éléments lus, écrits et ignorés par la dernière exécution. */
        public Job counts(long read, long written, long skipped) {
            return set("counts", VigieReport.fields("read", count(read), "written", count(written), "skipped", count(skipped)));
        }

        Job failedStep(String step) {
            return set("failedStep", text(step, 100));
        }

        /** Le type de l'erreur, jamais son message : il peut citer une personne. */
        Job cause(String type) {
            if (type == null || type.isEmpty()) return this;
            var where = fields.get("failedStep");
            return detail((where == null ? "La dernière exécution a échoué" : "Arrêt à l’étape « " + where + " »") + " : " + type);
        }

        Job runs(List<Map<String, Object>> runs) {
            return set("runs", runs);
        }

        private void complete(Job other) {
            fields.putAll(other.fields);
            if (other.expected != null) expected = other.expected;
            fromJournal |= other.fromJournal;
        }

        /**
         * Le passage attendu se compte depuis le dernier, pas depuis maintenant : sinon un passage manqué serait aussitôt
         * remplacé par le suivant, et personne ne le verrait. Si le dernier n'a pas pu être lu, rien n'est attendu : compter
         * depuis le démarrage annoncerait un retard qui n'existe pas.
         */
        private Map<String, Object> write(String id, Instant startedAt) {
            var out = fields("id", id, "label", text(id, 80), "state", name(JobState.UNKNOWN));
            out.putAll(fields);
            if (expected != null && (!fromJournal || fields.containsKey("state"))) {
                var next = date(fields.get("lastAt") instanceof String at ? following(Instant.parse(at)) : expected.apply(startedAt));
                if (next == null) out.remove("nextAt");
                else out.put("nextAt", next);
            }
            if (name(JobState.SUSPENDED).equals(out.get("state"))) out.remove("nextAt");
            return out;
        }

        /**
         * Spring part parfois un peu avant l'heure : 09:59:59 pour 10:00. Ce passage est celui de 10:00, qui n'est donc plus
         * attendu. L'avance reste petite devant le rythme, sinon une tâche très fréquente semblerait toujours en avance.
         */
        private Instant following(Instant last) {
            var next = expected.apply(last);
            if (next == null) return null;
            var early = Duration.between(last, next);
            if (early.compareTo(EARLY) > 0) return next;
            var after = expected.apply(next);
            return after != null && early.multipliedBy(10).compareTo(Duration.between(next, after)) <= 0 ? after : next;
        }
    }

    public static final class Backup {

        private final Map<String, Object> fields = new LinkedHashMap<>();

        private Backup() {}

        public Backup size(long bytes) {
            if (bytes < 0) throw new IllegalArgumentException("nombre invalide");
            fields.put("sizeBytes", bytes);
            return this;
        }

        public Backup restoreTested(Instant at, boolean ok) {
            fields.put("restoreTestedAt", date(at));
            fields.put("restoreOk", ok);
            return this;
        }
    }

    public static final class Client {

        private final Map<String, Object> fields = new LinkedHashMap<>();
        private final List<Object> gauges = new ArrayList<>();
        private final List<Object> facts = new ArrayList<>();

        private Client() {}

        public Client note(String note) {
            fields.put("note", text(note, 240));
            return this;
        }

        /** Une consommation face à une limite, par exemple 5 équipes sur 6. */
        public Client gauge(String label, long used, long max) {
            if (gauges.size() == 6) throw new IllegalArgumentException("plus de 6 jauges");
            gauges.add(fields("label", text(label, 40), "used", count(used), "max", count(max)));
            return this;
        }

        public Client fact(String label, String value) {
            if (facts.size() == 12) throw new IllegalArgumentException("plus de 12 précisions");
            facts.add(fields("label", text(label, 40), "value", text(value, 80)));
            return this;
        }

        private Map<String, Object> write(String id) {
            var out = fields("id", id);
            out.putAll(fields);
            if (!gauges.isEmpty()) out.put("gauges", gauges);
            if (!facts.isEmpty()) out.put("facts", facts);
            return out;
        }
    }

    // ---------- Côté starter ----------

    /** Ajoute une partie, en entier ou pas du tout. */
    void merge(VigieReport part) {
        requireRoom(checks, part.checks, MAX_CHECKS);
        requireRoom(jobs, part.jobs, MAX_JOBS);
        requireRoom(features, part.features, MAX_FEATURES);
        requireRoom(metrics, part.metrics, MAX_METRICS);
        requireRoom(clients, part.clients, MAX_CLIENTS);
        if (!part.clients.isEmpty() && part.clientsLabel == null && clientsLabel == null)
            throw new IllegalArgumentException("clientsLabel manquant");
        checks.putAll(part.checks);
        part.jobs.forEach((id, job) -> jobs.computeIfAbsent(id, i -> new Job()).complete(job));
        features.putAll(part.features);
        metrics.putAll(part.metrics);
        clients.putAll(part.clients);
        pages.putAll(part.pages);
        if (part.clientsLabel != null) clientsLabel = part.clientsLabel;
        if (part.backup != null) backup = part.backup;
        if (part.activity != null) activity = part.activity;
        if (part.runtime != null) runtime = part.runtime;
    }

    /** Ce qui fait tourner l'appli : Vigie sait quand ces versions ne sont plus corrigées. */
    void runtime(int java, String springBoot, String starter) {
        runtime = fields(
                "java", String.valueOf(java), "springBoot", optional(springBoot, 40), "starter", optional(starter, 40));
    }

    void hide(Set<String> ids) {
        checks.keySet().removeAll(ids);
        jobs.keySet().removeAll(ids);
        metrics.keySet().removeAll(ids);
    }

    /** @param missing parties qui n'ont pas pu être lues */
    Map<String, Object> write(String version, Instant startedAt, List<String> missing) {
        var out = fields("v", 1, "version", text(version, 40), "startedAt", date(startedAt), "runtime", runtime);
        var allChecks = new ArrayList<Object>(checks.values());
        if (!missing.isEmpty())
            allChecks.add(fields(
                    "id", "vigie:report", "label", "Rapport incomplet", "level", name(Level.WARN),
                    "value", text("Partie illisible : " + String.join(", ", missing), 120)));
        if (!allChecks.isEmpty()) out.put("checks", allChecks);
        if (backup != null) out.put("backup", backup.fields);
        if (!jobs.isEmpty()) out.put("jobs", jobs.entrySet().stream().map(e -> e.getValue().write(e.getKey(), startedAt)).toList());
        if (!features.isEmpty()) out.put("features", List.copyOf(features.values()));
        if (clientsLabel != null)
            out.put("clients", fields(
                    "label", clientsLabel,
                    "items", clients.entrySet().stream().map(e -> e.getValue().write(e.getKey())).toList()));
        if (!metrics.isEmpty()) out.put("metrics", List.copyOf(metrics.values()));
        if (activity != null) out.put("activity", activity);
        if (!pages.isEmpty()) out.put("pages", pages);
        return out;
    }

    static Map<String, Object> run(Instant at, JobState state, Duration duration) {
        return fields("at", date(at), "state", name(state), "durationMs", duration == null ? null : Math.max(0, duration.toMillis()));
    }

    /** Un nom venu du code, ramené à la forme d'un identifiant. */
    static String toId(String name) {
        var id = name.replaceAll("[^a-zA-Z0-9_.:-]", "-").replaceFirst("^[^a-zA-Z0-9]+", "");
        if (id.isEmpty()) return "x";
        return id.length() > 80 ? id.substring(0, 80) : id;
    }

    private static void put(Map<String, Map<String, Object>> into, String id, int max, Object... pairs) {
        checkId(id);
        room(into, id, max);
        var item = fields("id", id);
        item.putAll(fields(pairs));
        into.put(id, item);
    }

    private static Map<String, Object> known(Map<String, Map<String, Object>> in, String id) {
        var item = in.get(id);
        if (item == null) throw new IllegalArgumentException("à déclarer avant de la compléter");
        return item;
    }

    private static void room(Map<String, ?> into, String id, int max) {
        if (into.size() >= max && !into.containsKey(id)) throw new IllegalArgumentException("plus de " + max + " éléments");
    }

    private static void requireRoom(Map<String, ?> into, Map<String, ?> part, int max) {
        long added = part.keySet().stream().filter(id -> !into.containsKey(id)).count();
        if (into.size() + added > max) throw new IllegalArgumentException("plus de " + max + " éléments");
    }

    /** Les valeurs nulles sont écartées, sauf {@code lastAt} d'une sauvegarde, posé à part : là, Vigie attend un nul. */
    private static Map<String, Object> fields(Object... pairs) {
        var out = new LinkedHashMap<String, Object>();
        for (int i = 0; i < pairs.length; i += 2) if (pairs[i + 1] != null) out.put((String) pairs[i], pairs[i + 1]);
        return out;
    }

    private static void checkId(String id) {
        if (id == null || !ID.matcher(id).matches()) throw new IllegalArgumentException("identifiant invalide");
    }

    /** Le motif ne cite jamais le texte : il pourrait être la donnée à ne pas garder. */
    private static String text(String value, int max) {
        var text = value == null ? "" : value.strip();
        if (text.isEmpty()) throw new IllegalArgumentException("texte vide");
        if (EMAIL.matcher(text).find()) throw new IllegalArgumentException("un texte ressemble à une adresse e-mail");
        if (PHONE.matcher(text).find()) throw new IllegalArgumentException("un texte ressemble à un numéro de téléphone");
        return text.length() > max ? text.substring(0, max - 1).strip() + "…" : text;
    }

    private static String optional(String value, int max) {
        return value == null || value.isBlank() ? null : text(value, max);
    }

    private static long count(long value) {
        if (value < 0) throw new IllegalArgumentException("nombre invalide");
        return Math.min(value, MAX_COUNT);
    }

    private static String date(Instant at) {
        return at == null ? null : at.truncatedTo(ChronoUnit.MILLIS).toString();
    }

    private static String name(Enum<?> value) {
        return value.name().toLowerCase(Locale.ROOT);
    }
}
