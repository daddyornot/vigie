package io.github.daddyornot.vigie;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.util.ClassUtils;

/** Rassemble les parties du rapport. Une partie en échec manque, est signalée à Vigie, et ne gêne pas les autres. */
final class ReportWriter {

    private static final Logger LOG = LoggerFactory.getLogger(ReportWriter.class);

    private final String version;
    private final Instant startedAt;
    private final Supplier<List<VigieReporter>> parts;
    private final Set<String> hidden;
    private List<String> lastMissing = List.of();

    /** @param parts de la moins à la plus prioritaire */
    ReportWriter(String version, Instant startedAt, Supplier<List<VigieReporter>> parts, Set<String> hidden) {
        this.version = version;
        this.startedAt = startedAt;
        this.parts = parts;
        this.hidden = hidden;
    }

    String write() {
        var report = new VigieReport();
        var missing = new ArrayList<String>();
        for (var part : parts.get()) {
            var name = nameOf(part);
            try {
                var own = new VigieReport();
                part.report(own);
                report.merge(own);
            } catch (Exception | LinkageError e) {
                missing.add(name);
                if (!lastMissing.contains(name)) LOG.warn("Vigie : la partie {} du rapport n'a pas pu être lue", name, e);
            }
        }
        lastMissing = missing;
        report.hide(hidden);
        return Json.write(report.write(version, startedAt, missing));
    }

    private static String nameOf(VigieReporter part) {
        if (part instanceof Part own) return own.name();
        var name = ClassUtils.getUserClass(part).getSimpleName().replaceFirst("\\$\\$Lambda.*", "");
        return name.isEmpty() ? "appli" : name;
    }
}
