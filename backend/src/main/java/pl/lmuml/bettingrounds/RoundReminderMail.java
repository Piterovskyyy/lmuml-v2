package pl.lmuml.bettingrounds;

import java.net.URI;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/** Uses the sender and public address of the password reset mail. Without a complete setup nothing is ever sent. */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
final class RoundReminderMail {

    private final ObjectProvider<JavaMailSender> sender;
    private final String to;
    private final String from;
    private final String publicUrl;

    RoundReminderMail(ObjectProvider<JavaMailSender> sender,
                      @Value("${lmuml.admin.reminder-email:}") String to,
                      @Value("${lmuml.player.password-reset.from:}") String from,
                      @Value("${lmuml.player.password-reset.public-url:}") String publicUrl) {
        this.sender = sender;
        this.to = to;
        this.from = from;
        this.publicUrl = publicUrl;
    }

    boolean enabled() {
        return StringUtils.hasText(to) && StringUtils.hasText(from) && StringUtils.hasText(publicUrl)
                && sender.getIfAvailable() != null;
    }

    void send(String seasonCode, RoundReminder.Content content) {
        var message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(to);
        message.setSubject(content.subject());
        message.setText(content.text() + "\n\nPanel: "
                + URI.create(publicUrl).resolve("/admin/?season=" + seasonCode).toASCIIString() + "\n");
        sender.getObject().send(message);
    }
}
