package pl.lmuml.player;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.MailSendException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PlayerPasswordResetServiceTest {

    private static final String EMAIL = "player@example.test";
    private final PlayerAccountStore store = mock(PlayerAccountStore.class);
    private final PlayerPasswordResetMail mail = mock(PlayerPasswordResetMail.class);
    private final PlayerPasswordResetService service = new PlayerPasswordResetService(
            mock(PlayerAccounts.class), store, mail, "https://example.test");

    @AfterEach
    void stopWorker() {
        service.close();
    }

    @Test
    void retriesTheSameOneUseLinkWithoutIssuingAnotherToken() {
        when(store.storePasswordReset(eq(EMAIL), any(byte[].class))).thenReturn(true);
        when(store.hasActivePasswordReset(any(byte[].class))).thenReturn(true);
        doThrow(new MailSendException("SMTP unavailable")).doNothing().when(mail).send(eq(EMAIL), anyString());

        assertThat(service.request("  Player@Example.Test  ")).isTrue();

        var urls = ArgumentCaptor.forClass(String.class);
        verify(mail, timeout(5000).times(2)).send(eq(EMAIL), urls.capture());
        assertThat(urls.getAllValues()).containsOnly(urls.getValue());
        assertThat(urls.getValue()).startsWith("https://example.test/#konto?reset=");
        var digest = ArgumentCaptor.forClass(byte[].class);
        verify(store).storePasswordReset(eq(EMAIL), digest.capture());
        verify(store).hasActivePasswordReset(digest.getValue());
    }

    @Test
    void skipsTheRetryWhenTheLinkIsNoLongerActive() {
        when(store.storePasswordReset(eq(EMAIL), any(byte[].class))).thenReturn(true);
        when(store.hasActivePasswordReset(any(byte[].class))).thenReturn(false);
        doThrow(new MailSendException("SMTP unavailable")).when(mail).send(eq(EMAIL), anyString());

        assertThat(service.request(EMAIL)).isTrue();

        verify(store, timeout(5000)).hasActivePasswordReset(any(byte[].class));
        verify(mail, after(100).times(1)).send(eq(EMAIL), anyString());
    }
}
