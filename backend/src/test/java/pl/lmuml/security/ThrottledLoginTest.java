package pl.lmuml.security;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ThrottledLoginTest {

    @Test
    void releasesSuccessfulLoginsAndServiceFailures() {
        var request = UsernamePasswordAuthenticationToken.unauthenticated("player", "");
        var serviceFailure = new ThrottledLogin(authentication -> {
            throw new AuthenticationServiceException("Service unavailable");
        });
        var successful = new ThrottledLogin(authentication -> authentication);
        for (int i = 0; i < 10; i++) {
            assertThrows(AuthenticationServiceException.class, () -> serviceFailure.authenticate(request));
            assertThat(successful.authenticate(request)).isSameAs(request);
        }
    }

    @Test
    void reservesSlotsBeforeStartingConcurrentPasswordChecks() throws Exception {
        var started = new CountDownLatch(5);
        var finish = new CountDownLatch(1);
        var login = new ThrottledLogin(authentication -> {
            started.countDown();
            try {
                if (!finish.await(5, TimeUnit.SECONDS)) throw new AssertionError("Password check timed out");
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new AssertionError(interrupted);
            }
            return authentication;
        });
        var request = UsernamePasswordAuthenticationToken.unauthenticated("player", "");
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var checks = IntStream.range(0, 5)
                    .mapToObj(index -> executor.submit(() -> login.authenticate(request))).toList();
            try {
                assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
                assertThrows(LoginThrottledException.class, () -> login.authenticate(request));
            } finally {
                finish.countDown();
            }
            for (var check : checks) assertThat(check.get()).isSameAs(request);
            assertThat(login.authenticate(request)).isSameAs(request);
        }
    }
}
