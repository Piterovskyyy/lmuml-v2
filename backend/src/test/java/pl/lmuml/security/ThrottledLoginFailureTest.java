package pl.lmuml.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.InternalAuthenticationServiceException;

import static org.assertj.core.api.Assertions.assertThat;

class ThrottledLoginFailureTest {
    @Test
    void distinguishesServiceFailuresFromBadCredentialsWithoutLeakingDetails() {
        var unavailable = new MockHttpServletResponse();
        ThrottledLogin.onFailure(null, unavailable, new InternalAuthenticationServiceException("internal"));
        assertThat(unavailable.getStatus()).isEqualTo(503);
        assertThat(unavailable.getContentAsByteArray()).isEmpty();
        var denied = new MockHttpServletResponse();
        ThrottledLogin.onFailure(null, denied, new BadCredentialsException("internal"));
        assertThat(denied.getStatus()).isEqualTo(401);
    }
}
