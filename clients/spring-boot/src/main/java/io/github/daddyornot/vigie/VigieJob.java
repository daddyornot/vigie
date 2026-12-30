package io.github.daddyornot.vigie;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Le nom affiché d'une tâche, à côté de {@code @Scheduled} ou sur le {@code @Bean} d'un batch. Facultatif : sans lui, le
 * nom est tiré du code.
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface VigieJob {

    /** Nom affiché. */
    String value();
}
