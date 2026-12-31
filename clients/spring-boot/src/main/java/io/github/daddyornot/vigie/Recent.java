package io.github.daddyornot.vigie;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;

/** Le dernier quart d'heure de compteurs qui ne font que monter : assez long pour qu'un cas isolé ne pèse pas, assez court pour prévenir vite. */
final class Recent<T> {

    static final Duration WINDOW = Duration.ofMinutes(15);

    private final Deque<Reading<T>> readings = new ArrayDeque<>();

    private record Reading<T>(Instant at, T value) {}

    /**
     * Retient ce relevé et rend celui d'où compter.
     *
     * @param zero avant le premier relevé : ce qui s'est passé depuis le démarrage compte aussi, pendant toute la fenêtre
     */
    T add(Instant at, T value, T zero) {
        if (readings.isEmpty()) readings.add(new Reading<>(at, zero));
        while (readings.size() > 1 && second().at.isBefore(at.minus(WINDOW))) readings.removeFirst();
        var before = readings.getFirst().value;
        readings.addLast(new Reading<>(at, value));
        return before;
    }

    private Reading<T> second() {
        var all = readings.iterator();
        all.next();
        return all.next();
    }
}
