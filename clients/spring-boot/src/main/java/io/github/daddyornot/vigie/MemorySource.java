package io.github.daddyornot.vigie;

import io.github.daddyornot.vigie.VigieReport.Level;
import io.github.daddyornot.vigie.VigieReport.Unit;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryPoolMXBean;
import java.lang.management.MemoryType;
import java.util.List;
import java.util.function.Supplier;

/**
 * La mémoire que Java n'a pas pu libérer. La mémoire occupée à un instant ne dit rien : elle monte puis se vide sans cesse.
 * Juste après un nettoyage, il ne reste que ce qui sert, ou ce qui fuit.
 */
final class MemorySource implements Part {

    /** Au-delà, Java passe son temps à nettoyer, puis l'appli s'arrête. */
    private static final int WARN = 85;
    private static final int BAD = 95;

    private final Supplier<List<MemoryPoolMXBean>> pools;
    private final long max;

    MemorySource() {
        this(ManagementFactory::getMemoryPoolMXBeans, Runtime.getRuntime().maxMemory());
    }

    MemorySource(Supplier<List<MemoryPoolMXBean>> pools, long max) {
        this.pools = pools;
        this.max = max;
    }

    @Override
    public String name() {
        return "mémoire";
    }

    @Override
    public void report(VigieReport report) {
        long kept = pools.get().stream()
                .filter(p -> p.getType() == MemoryType.HEAP && !isYoung(p.getName()))
                .map(MemoryPoolMXBean::getCollectionUsage)
                .mapToLong(u -> u == null ? 0 : u.getUsed())
                .sum();
        // Pas encore de grand nettoyage : Vigie n'en dit rien, plutôt que « 0 % ».
        if (kept <= 0 || max <= 0 || max == Long.MAX_VALUE) return;
        long used = Math.min(100, Math.round(100d * kept / max));
        var level = used >= BAD ? Level.BAD : used >= WARN ? Level.WARN : Level.OK;
        report.check("memory", "Mémoire de l’appli", level, used + " % utilisée" + (level == Level.OK ? "" : ", presque pleine"))
                .check("memory")
                .description("Ce qui reste occupé après le nettoyage de Java. Si cela monte chaque jour, l’appli garde trop de choses en mémoire.")
                .fact("Limite", HealthSource.size(max));
        report.metric("memory", "Mémoire de l’appli", used, Unit.PERCENT);
    }

    /** Ces zones se vident à chaque nettoyage. */
    private static boolean isYoung(String name) {
        return name.contains("Eden") || name.contains("Survivor") || name.contains("Young") || name.contains("Nursery");
    }
}
