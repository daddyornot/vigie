package io.github.daddyornot.vigie;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.batch.core.BatchStatus;
import org.springframework.batch.core.job.AbstractJob;
import org.springframework.batch.core.job.JobExecution;
import org.springframework.batch.core.listener.JobExecutionListener;
import org.springframework.beans.factory.config.BeanPostProcessor;

/**
 * Retient les batchs qui viennent d'échouer, pour le dire tout de suite à Vigie sans relire la base toutes les 30 secondes.
 * Il s'inscrit à la création du batch, avant tout lancement, et ne fait que noter un nom : le batch n'en voit rien.
 */
final class BatchFailures implements BeanPostProcessor, JobExecutionListener {

    private final Set<String> failing = ConcurrentHashMap.newKeySet();

    @Override
    public Object postProcessAfterInitialization(Object bean, String name) {
        if (bean instanceof AbstractJob job) job.registerJobExecutionListener(this);
        return bean;
    }

    @Override
    public void afterJob(JobExecution execution) {
        var name = execution.getJobInstance().getJobName();
        if (execution.getStatus() == BatchStatus.COMPLETED) failing.remove(name);
        else failing.add(name);
    }

    Set<String> names() {
        return failing;
    }
}
