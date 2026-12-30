package io.github.daddyornot.vigie;

import java.lang.annotation.Annotation;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.springframework.aop.framework.autoproxy.AutoProxyUtils;
import org.springframework.aop.scope.ScopedProxyUtils;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.core.MethodIntrospector;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.annotation.AnnotationUtils;
import org.springframework.util.ReflectionUtils;

/** Les méthodes annotées de l'appli. Chacune est une partie à elle seule : une qui échoue ne prive pas des autres. */
final class AnnotatedSource {

    private static final Set<Class<? extends Annotation>> READ = Set.of(VigieMetric.class, VigieFeature.class, VigieCheck.class);

    private final ConfigurableListableBeanFactory beans;
    private List<VigieReporter> found;

    AnnotatedSource(ConfigurableListableBeanFactory beans) {
        this.beans = beans;
    }

    /** Cherchées une seule fois, au premier rapport, pour ne pas ralentir le démarrage. */
    List<VigieReporter> parts() {
        if (found == null) found = find();
        return found;
    }

    private List<VigieReporter> find() {
        var out = new ArrayList<VigieReporter>();
        for (var bean : beans.getBeanNamesForType(Object.class, true, false)) {
            if (ScopedProxyUtils.isScopedTarget(bean)) continue;
            try {
                var type = AutoProxyUtils.determineTargetClass(beans, bean);
                if (type == null) continue;
                for (var annotation : READ) {
                    if (!AnnotationUtils.isCandidateClass(type, annotation)) continue;
                    MethodIntrospector.selectMethods(
                                    type, (Method m) -> (Annotation) AnnotatedElementUtils.findMergedAnnotation(m, annotation))
                            .forEach((method, a) -> out.add(new Read(bean, method, a)));
                }
            } catch (RuntimeException | LinkageError e) {
                // Le type de ce composant ne se laisse pas lire : il n'a pas d'annotation à offrir.
            }
        }
        return out;
    }

    private final class Read implements Part {

        private final String bean;
        private final Method method;
        private final Annotation annotation;

        Read(String bean, Method method, Annotation annotation) {
            this.bean = bean;
            this.method = method;
            this.annotation = annotation;
        }

        @Override
        public String name() {
            return method.getDeclaringClass().getSimpleName() + "." + method.getName();
        }

        @Override
        public void report(VigieReport report) {
            switch (annotation) {
                case VigieMetric m -> report.metric(id(m.id()), m.value(), read(Number.class).doubleValue(), m.unit());
                case VigieFeature f -> {
                    var feature = report.feature(id(f.id()), f.value(), read(Boolean.class)).feature(id(f.id()));
                    if (!f.description().isEmpty()) feature.description(f.description());
                    if (!f.group().isEmpty()) feature.group(f.group());
                }
                case VigieCheck c -> {
                    var start = System.nanoTime();
                    var ok = passes();
                    var took = Duration.ofNanos(System.nanoTime() - start);
                    var check = report.check(id(c.id()), c.value(), ok).check(id(c.id())).duration(took);
                    if (!c.description().isEmpty()) check.description(c.description());
                }
                default -> throw new IllegalStateException();
            }
        }

        private String id(String chosen) {
            return chosen.isEmpty() ? VigieReport.toId(name()) : chosen;
        }

        private boolean passes() {
            try {
                return (Boolean) call();
            } catch (InvocationTargetException e) {
                return false;
            }
        }

        private <T> T read(Class<T> type) {
            try {
                if (type.cast(call()) instanceof Object value) return type.cast(value);
                throw new IllegalStateException(name() + " n'a rien rendu");
            } catch (InvocationTargetException e) {
                throw new IllegalStateException(name() + " a échoué", e.getCause());
            }
        }

        private Object call() throws InvocationTargetException {
            if (method.getParameterCount() > 0) throw new IllegalStateException(name() + " ne doit pas avoir de paramètre");
            var target = beans.getBean(bean);
            var callable = AopUtils.selectInvocableMethod(method, target.getClass());
            ReflectionUtils.makeAccessible(callable);
            try {
                return callable.invoke(target);
            } catch (IllegalAccessException e) {
                throw new IllegalStateException(e);
            }
        }
    }
}
