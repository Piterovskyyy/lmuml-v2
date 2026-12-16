package pl.lmuml.security;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class LoginAttemptWindowTest {

    private final AtomicLong now = new AtomicLong();
    private final LoginAttemptWindow attempts = new LoginAttemptWindow(now::get);

    @Test
    void retriesDoNotExtendTheRollingWindowAndSecondsRoundUp() {
        attempts.reserve("player", "first");
        now.set(Duration.ofSeconds(10).toNanos());
        for (int i = 0; i < 4; i++) attempts.reserve("player", "second");
        assertThat(retryAfter("player", "third")).isEqualTo(50);

        now.set(Duration.ofMinutes(1).toNanos() - 1);
        assertThat(retryAfter("player", "third")).isOne();
        now.incrementAndGet();
        attempts.reserve("player", "third");
        assertThat(retryAfter("player", "third")).isEqualTo(10);
    }

    @Test
    void appliesTheLongerWaitAcrossTheLoginAndTheSharedNetwork() {
        for (int i = 0; i < 5; i++) attempts.reserve("player", "first");
        now.set(Duration.ofSeconds(20).toNanos());
        for (int i = 0; i < 30; i++) attempts.reserve("other-" + i, "shared");
        assertThat(retryAfter("player", "shared")).isEqualTo(60);
        assertThat(retryAfter("another", "shared")).isEqualTo(60);
        assertThat(retryAfter("player", "first")).isEqualTo(40);
        attempts.reserve("another", "first");
    }

    @Test
    void boundedWindowPreservesExistingLimitsAndRecoversAfterExpiration() {
        for (int i = 0; i < 4096; i++) attempts.reserve("player-" + i, "address-" + i);
        now.set(Duration.ofSeconds(45).toNanos());
        assertThat(retryAfter("new-player", "new-address")).isEqualTo(15);
        now.set(Duration.ofMinutes(1).toNanos());
        attempts.reserve("new-player", "new-address");
    }

    @Test
    void concurrentRequestsCountUntilReleasedAndLateCompletionDoesNotReleaseANewerSlot() {
        var first = attempts.reserve("player", "shared");
        for (int i = 0; i < 4; i++) attempts.reserve("player", "shared");
        assertThat(retryAfter("player", "shared")).isEqualTo(60);
        attempts.release(first);
        var late = attempts.reserve("player", "shared");
        now.set(Duration.ofMinutes(1).toNanos());
        for (int i = 0; i < 5; i++) attempts.reserve("player", "shared");
        attempts.release(late);
        assertThat(retryAfter("player", "shared")).isEqualTo(60);
    }

    private long retryAfter(String login, String address) {
        return assertThrows(LoginThrottledException.class, () -> attempts.reserve(login, address))
                .retryAfterSeconds();
    }
}
