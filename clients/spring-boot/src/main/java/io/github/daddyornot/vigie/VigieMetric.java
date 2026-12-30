package io.github.daddyornot.vigie;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Un nombre à suivre dans le temps, sur une méthode sans paramètre d'un composant Spring ou d'un repository.
 *
 * <pre>{@code
 * @VigieMetric("Commandes en attente")
 * long countByStatusPending();
 * }</pre>
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface VigieMetric {

    /** Nom affiché. */
    String value();

    /** Par défaut « Classe.methode ». À fixer avant de renommer la méthode : l'historique est rangé sous ce nom. */
    String id() default "";

    VigieReport.Unit unit() default VigieReport.Unit.COUNT;
}
