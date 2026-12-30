package io.github.daddyornot.vigie;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** Une fonction activable, sur une méthode sans paramètre qui rend {@code true} si elle est active. */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface VigieFeature {

    /** Nom affiché. */
    String value();

    /** Par défaut « Classe.methode ». À fixer avant de renommer la méthode, pour garder la même ligne dans Vigie. */
    String id() default "";

    /** Ce que la fonction change pour les visiteurs. Un texte fixe. */
    String description() default "";

    /** Famille où la ranger, par exemple « Paiements ». */
    String group() default "";
}
