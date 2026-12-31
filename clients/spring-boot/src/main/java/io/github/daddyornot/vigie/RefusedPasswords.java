package io.github.daddyornot.vigie;

import java.util.concurrent.atomic.AtomicLong;
import org.springframework.context.ApplicationListener;
import org.springframework.security.authentication.event.AuthenticationFailureBadCredentialsEvent;

/** Compte les mots de passe refusés par Spring Security. Un nombre : ni le nom essayé, ni l'adresse. */
final class RefusedPasswords implements ApplicationListener<AuthenticationFailureBadCredentialsEvent> {

    private final AtomicLong count = new AtomicLong();

    @Override
    public void onApplicationEvent(AuthenticationFailureBadCredentialsEvent event) {
        // Un jeton périmé porte le même nom, et il arrive à tout visiteur resté longtemps.
        if (!event.getException().getClass().getSimpleName().contains("Token")) count.incrementAndGet();
    }

    @Override
    public boolean supportsAsyncExecution() {
        return false;
    }

    long count() {
        return count.get();
    }
}
