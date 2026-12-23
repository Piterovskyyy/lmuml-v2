package pl.lmuml.security;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class RegistrationLimitTest {
    @Test
    void countsDifferentEmailsAtOneAddressAndKeepsOtherAddressesIndependent() {
        var limit = new RegistrationLimit(2);
        assertThat(limit.retryAfter("one", "a@example.test")).isZero();
        assertThat(limit.retryAfter("one", "b@example.test")).isZero();
        assertThat(limit.retryAfter("one", "c@example.test")).isBetween(1L, 60L);
        assertThat(limit.retryAfter("two", "a@example.test")).isZero();
    }
}
