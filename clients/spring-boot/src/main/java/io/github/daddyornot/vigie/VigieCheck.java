package io.github.daddyornot.vigie;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Un contrôle, sur une méthode sans paramètre qui rend {@code true} si tout va bien. Une exception vaut non.
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface VigieCheck {

    /** Nom affiché. */
    String value();

    /** Par défaut « Classe.methode ». À fixer avant de renommer la méthode, pour garder la même ligne dans Vigie. */
    String id() default "";

    /** Ce que le contrôle vérifie. Un texte fixe. */
    String description() default "";
}
