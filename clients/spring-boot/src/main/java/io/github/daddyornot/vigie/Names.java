package io.github.daddyornot.vigie;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Tire du nom d'une tâche ce qui la désigne, sans les mots de plomberie : « scheduleOrderCleanupJob » donne « order cleanup ». */
final class Names {

    private static final Set<String> PLUMBING = Set.of(
            "schedule", "lancer", "lance", "planifier", "planifie", "scheduled", "scheduler", "launch", "launcher", "trigger", "start", "run", "runner", "execute", "process",
            "handle", "do", "job", "jobs", "task", "tasks", "batch", "cron", "service", "component");

    private Names() {}

    static List<String> words(String name) {
        return Arrays.stream(name.split("(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|[^\\p{L}\\p{N}]+"))
                .map(w -> w.toLowerCase(Locale.ROOT))
                .filter(w -> !w.isEmpty() && !PLUMBING.contains(w))
                .toList();
    }

    /** Les mots de la méthode, ou ceux de sa classe si la méthode s'appelle seulement « run ». */
    static List<String> words(String type, String method) {
        var words = words(method);
        return words.isEmpty() ? words(type) : words;
    }

    static String label(List<String> words, String fallback) {
        if (words.isEmpty()) return fallback;
        var text = String.join(" ", words);
        return text.substring(0, 1).toUpperCase(Locale.ROOT) + text.substring(1);
    }
}
