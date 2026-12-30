package pl.lmuml.bettingrounds;

import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import pl.lmuml.security.PublicOrigin;

/** Uses the sender and public address of the password reset mail. Without a complete setup nothing is ever sent. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class RoundReminderMail {

    private static final Logger LOG = LoggerFactory.getLogger(RoundReminderMail.class);

    private final ObjectProvider<JavaMailSender> sender;
    private final String to;
    private final String from;
    private final String publicUrl;
    private final String problem;

    RoundReminderMail(ObjectProvider<JavaMailSender> sender,
                      @Value("${lmuml.admin.reminder-email:}") String to,
                      @Value("${lmuml.player.password-reset.from:}") String from,
                      @Value("${lmuml.player.password-reset.public-url:}") String publicUrl) {
        this.sender = sender;
        this.to = to;
        this.from = from;
        this.publicUrl = publicUrl;
        this.problem = StringUtils.hasText(to) ? findProblem() : null;
        // Reminders are optional, so a wrong setting must not stop the application.
        if (problem != null) LOG.warn("Round reminders are off. {}", problem);
    }

    boolean enabled() {
        return StringUtils.hasText(to) && problem == null;
    }

    /** The setting to correct on the server, without its value. Null when reminders work or nobody asked for them. */
    String problem() {
        return problem;
    }

    private String findProblem() {
        if (!isAddress(to)) return "LMUML_ADMIN_REMINDER_EMAIL musi być jednym adresem e-mail.";
        if (!isAddress(from)) return "LMUML_PLAYER_PASSWORD_RESET_FROM musi być adresem e-mail nadawcy.";
        try {
            PublicOrigin.parse(publicUrl);
        } catch (IllegalArgumentException invalid) {
            return "LMUML_PLAYER_PASSWORD_RESET_PUBLIC_URL musi być adresem aplikacji, np. https://example.com.";
        }
        return sender.getIfAvailable() == null ? "Brakuje ustawień serwera poczty (spring.mail)." : null;
    }

    private static boolean isAddress(String value) {
        try {
            new InternetAddress(value, true);
            return true;
        } catch (AddressException invalid) {
            return false;
        }
    }

    void send(String seasonCode, RoundReminder.Content content) {
        var message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(to);
        message.setSubject(content.subject());
        message.setText(content.text() + "\n\nPanel: "
                + PublicOrigin.parse(publicUrl).resolve("/admin/?season=" + seasonCode).toASCIIString() + "\n");
        sender.getObject().send(message);
    }
}
