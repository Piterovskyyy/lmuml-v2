package pl.lmuml.football.apifootball;

import java.net.URI;

final class ApiFootballMedia {
    private ApiFootballMedia() {}

    static String imageUrl(String raw) {
        if (raw == null) return null;
        var value = raw.strip();
        if (value.isEmpty() || value.length() > 500) return null;
        try {
            var uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) && "media.api-sports.io".equalsIgnoreCase(uri.getHost())
                    && uri.getUserInfo() == null && uri.getPort() == -1 ? value : null;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }
}
