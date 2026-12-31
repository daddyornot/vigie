package io.github.daddyornot.vigie;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.scheduling.config.IntervalTask;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.scheduling.config.TaskExecutionOutcome;
import org.springframework.scheduling.config.TriggerTask;
import org.springframework.scheduling.support.SimpleTriggerContext;
import org.springframework.util.ClassUtils;
import org.springframework.util.ReflectionUtils;
import io.github.daddyornot.vigie.VigieReport.JobState;

/**
 * Les méthodes {@code @Scheduled}. Quand l'une d'elles ne fait que lancer un batch du même nom, elle donne au batch ses
 * horaires au lieu d'apparaître en double.
 *
 * <p>Spring ne garde leur dernier passage qu'en mémoire. Après un redémarrage, l'état est donc « inconnu », pas « jamais ».
 */
final class ScheduledSource implements Part {

    /** Plus fréquente, une tâche est de la mécanique interne : garder une connexion ouverte, vider une file… */
    private static final Duration TOO_OFTEN = Duration.ofMinutes(1);

    private final Supplier<Stream<ScheduledTaskHolder>> holders;
    private final Supplier<Stream<String>> batches;

    ScheduledSource(Supplier<Stream<ScheduledTaskHolder>> holders, Supplier<Stream<String>> batches) {
        this.holders = holders;
        this.batches = batches;
    }

    @Override
    public String name() {
        return "tâches";
    }

    @Override
    public void report(VigieReport report) {
        batches.get().forEach(batch -> report.job(VigieReport.toId(batch)).fromJournal());
        Map<List<String>, String> batchByWords = batches.get().collect(Collectors.toMap(Names::words, n -> n, (a, b) -> a));
        Map<String, List<ScheduledTask>> byName = holders.get()
                .flatMap(h -> h.getScheduledTasks().stream())
                .filter(t -> !t.toString().startsWith("org.springframework."))
                .collect(Collectors.groupingBy(ScheduledTask::toString, LinkedHashMap::new, Collectors.toList()));
        byName.forEach((full, tasks) -> {
            var source = Source.of(full);
            var batch = batchByWords.get(source.words());
            if (batch != null) {
                var job = report.job(VigieReport.toId(batch)).expected(expected(tasks.getFirst()));
                if (source.chosenLabel() != null) job.label(source.chosenLabel());
            } else if (tasks.stream().noneMatch(ScheduledSource::tooOften)) {
                describe(report.job(source.id()).label(source.label()), tasks);
            }
        });
    }

    /** Les tâches dont le dernier passage a échoué. */
    Stream<String> failing() {
        return holders.get()
                .flatMap(h -> h.getScheduledTasks().stream())
                .filter(t -> t.getTask().getLastExecutionOutcome().status() == TaskExecutionOutcome.Status.ERROR)
                .filter(t -> !tooOften(t))
                .map(ScheduledTask::toString);
    }

    /** Une méthode peut porter plusieurs {@code @Scheduled} : on garde le dernier passage et le prochain. */
    private static void describe(VigieReport.Job job, List<ScheduledTask> tasks) {
        TaskExecutionOutcome last = null;
        Instant next = null;
        for (var task : tasks) {
            var outcome = task.getTask().getLastExecutionOutcome();
            if (outcome.executionTime() != null && (last == null || outcome.executionTime().isAfter(last.executionTime()))) last = outcome;
            var planned = task.nextExecution();
            if (planned != null && (next == null || planned.isBefore(next))) next = planned;
        }
        job.nextAt(next);
        if (last == null) {
            job.state(JobState.UNKNOWN);
            return;
        }
        job.lastAt(last.executionTime()).state(switch (last.status()) {
            case SUCCESS -> JobState.OK;
            case ERROR -> JobState.FAILED;
            case STARTED -> JobState.RUNNING;
            case NONE -> JobState.UNKNOWN;
        });
        if (last.status() == TaskExecutionOutcome.Status.ERROR && last.throwable() != null)
            job.cause(last.throwable().getClass().getSimpleName());
    }

    /** Le passage qui doit suivre un instant donné, dans le fuseau choisi par l'appli. */
    private static UnaryOperator<Instant> expected(ScheduledTask scheduled) {
        return switch (scheduled.getTask()) {
            case TriggerTask t -> after -> t.getTrigger().nextExecution(new SimpleTriggerContext(after, after, after));
            case IntervalTask t -> after -> after.plus(t.getIntervalDuration());
            default -> after -> null;
        };
    }

    private static boolean tooOften(ScheduledTask scheduled) {
        var next = expected(scheduled);
        var first = next.apply(Instant.now());
        var second = first == null ? null : next.apply(first);
        return second != null && Duration.between(first, second).compareTo(TOO_OFTEN) < 0;
    }

    /** D'où vient une tâche. Spring la nomme « paquet.Classe.methode », avec un « $ » avant une classe imbriquée. */
    private record Source(String id, List<String> words, String chosenLabel) {

        static Source of(String full) {
            int dot = full.lastIndexOf('.');
            if (dot < 0) return new Source(VigieReport.toId(full), Names.words(full), null);
            var owner = full.substring(0, dot);
            var method = full.substring(dot + 1);
            var type = owner.substring(Math.max(owner.lastIndexOf('.'), owner.lastIndexOf('$')) + 1);
            return new Source(VigieReport.toId(type + "." + method), Names.words(type, method), chosen(owner, method));
        }

        String label() {
            return chosenLabel != null ? chosenLabel : Names.label(words, id);
        }

        private static String chosen(String owner, String method) {
            try {
                var found = ReflectionUtils.findMethod(ClassUtils.forName(owner, null), method, (Class<?>[]) null);
                var annotation = found == null ? null : AnnotatedElementUtils.findMergedAnnotation(found, VigieJob.class);
                return annotation == null ? null : annotation.value();
            } catch (ClassNotFoundException | LinkageError e) {
                return null;
            }
        }
    }
}
