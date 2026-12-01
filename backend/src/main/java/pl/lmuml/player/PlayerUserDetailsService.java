package pl.lmuml.player;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

import static pl.lmuml.player.PlayerAccountInput.normalizeEmail;
import static pl.lmuml.player.PlayerAccountInput.validEmail;

@Service
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public final class PlayerUserDetailsService implements UserDetailsService {

    private final PlayerAccountStore store;

    PlayerUserDetailsService(PlayerAccountStore store) {
        this.store = store;
    }

    @Override
    public PlayerPrincipal loadUserByUsername(String email) {
        String normalizedEmail = normalizeEmail(email);
        if (!validEmail(normalizedEmail)) {
            throw unknownAccount();
        }
        return store.findCredentials(normalizedEmail)
                .map(account -> new PlayerPrincipal(account.id(), account.email(), account.displayName(),
                        account.passwordHash(), account.credentialVersion()))
                .orElseThrow(PlayerUserDetailsService::unknownAccount);
    }

    private static UsernameNotFoundException unknownAccount() {
        return new UsernameNotFoundException("Player account not found");
    }
}
