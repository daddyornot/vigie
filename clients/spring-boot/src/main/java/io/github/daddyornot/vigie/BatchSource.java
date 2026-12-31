package io.github.daddyornot.vigie;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.springframework.batch.core.BatchStatus;
import org.springframework.batch.core.job.Job;
import org.springframework.batch.core.job.JobExecution;
import org.springframework.batch.core.repository.JobRepository;
import org.springframework.batch.core.step.StepExecution;
import io.github.daddyornot.vigie.VigieReport.JobState;

/**
 * Les batchs Spring Batch, lus dans son propre journal : il survit aux redémarrages, et il garde un échec même quand le
 * code qui lance le batch attrape l'erreur. Ni les paramètres ni les messages d'erreur ne sont envoyés.
 */
final class BatchSource implements Part {

    private static final int RUNS = 5;
    /** Spring Batch garde l'erreur entière : seul son type en sort, jamais son message. */
    private static final Pattern CAUSE = Pattern.compile("(?:[\\w$]+\\.)*(\\w+)(?=[:\\s]|$)");

    private final Supplier<JobRepository> repository;
    /** Chaque batch de l'appli, avec le nom choisi pour lui ou {@code null}. */
    private final Supplier<Map<Job, String>> jobs;
    private final Instant startedAt;
    /** Un lancement réussi ne change plus : inutile de le relire toutes les 5 minutes. */
    private final Map<String, Map<Long, List<JobExecution>>> finished = new HashMap<>();

    BatchSource(Supplier<JobRepository> repository, Supplier<Map<Job, String>> jobs, Instant startedAt) {
        this.repository = repository;
        this.jobs = jobs;
        this.startedAt = startedAt;
    }

    @Override
    public String name() {
        return "batchs";
    }

    @Override
    public void report(VigieReport report) {
        jobs.get().forEach((batch, label) -> {
            var name = batch.getName();
            var job = report.job(VigieReport.toId(name)).label(label != null ? label : Names.label(Names.words(name), name));
            describe(job, executions(name));
        });
    }

    private List<JobExecution> executions(String name) {
        var known = finished.getOrDefault(name, Map.of());
        var still = new HashMap<Long, List<JobExecution>>();
        var all = new ArrayList<JobExecution>();
        var journal = repository.get();
        for (var instance : journal.getJobInstances(name, 0, RUNS)) {
            var executions = known.containsKey(instance.getId()) ? known.get(instance.getId()) : journal.getJobExecutions(instance);
            if (executions.stream().anyMatch(e -> e.getStatus() == BatchStatus.COMPLETED)) still.put(instance.getId(), executions);
            all.addAll(executions);
        }
        finished.put(name, still);
        all.sort(Comparator.comparing(BatchSource::begin).reversed());
        return all.subList(0, Math.min(RUNS, all.size()));
    }

    private void describe(VigieReport.Job job, List<JobExecution> executions) {
        if (executions.isEmpty()) {
            job.state(JobState.NEVER);
            return;
        }
        var last = executions.getFirst();
        var state = state(last);
        job.state(state).lastAt(instant(begin(last)));
        var duration = duration(last);
        if (duration != null) job.duration(duration);

        var steps = last.getStepExecutions();
        long read = steps.stream().mapToLong(StepExecution::getReadCount).sum();
        long written = steps.stream().mapToLong(StepExecution::getWriteCount).sum();
        long skipped = steps.stream().mapToLong(StepExecution::getSkipCount).sum();
        // Une étape sans lecture ni écriture ne compte rien : ne pas laisser croire à « 0 traité ».
        if (read + written + skipped > 0) job.counts(read, written, skipped);

        if (state == JobState.FAILED) {
            if (interrupted(last)) job.detail("Interrompue par un arrêt de l’appli");
            else if (last.getStatus() == BatchStatus.STOPPED) job.detail("Arrêtée avant la fin");
            steps.stream()
                    .filter(s -> s.getStatus() != BatchStatus.COMPLETED)
                    .max(Comparator.comparing(StepExecution::getId))
                    .ifPresent(s -> {
                        job.failedStep(s.getStepName());
                        var cause = CAUSE.matcher(s.getExitStatus().getExitDescription());
                        if (last.getStatus() == BatchStatus.FAILED && cause.lookingAt()) job.cause(cause.group(1));
                    });
        }
        job.runs(executions.stream().map(e -> VigieReport.run(instant(begin(e)), state(e), duration(e))).toList());
    }

    /** Un état qui n'est pas une réussite claire est rendu comme un échec : Vigie ne rassure pas dans le doute. */
    private JobState state(JobExecution e) {
        if (e.getStatus() == BatchStatus.COMPLETED) return JobState.OK;
        return e.getStatus().isRunning() && !interrupted(e) ? JobState.RUNNING : JobState.FAILED;
    }

    /** Après un arrêt brutal, Spring Batch laisse « en cours » pour toujours une exécution que plus personne ne fait avancer. */
    private boolean interrupted(JobExecution e) {
        return e.getStatus().isRunning() && instant(begin(e)).isBefore(startedAt);
    }

    private static LocalDateTime begin(JobExecution e) {
        return e.getStartTime() == null ? e.getCreateTime() : e.getStartTime();
    }

    private static Duration duration(JobExecution e) {
        return e.getStartTime() == null || e.getEndTime() == null ? null : Duration.between(e.getStartTime(), e.getEndTime());
    }

    /** Spring Batch écrit ses dates dans le fuseau du serveur, sans le dire. */
    private static Instant instant(LocalDateTime at) {
        return at.atZone(ZoneId.systemDefault()).toInstant();
    }
}
