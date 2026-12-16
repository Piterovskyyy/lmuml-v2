package pl.lmuml.football;

import java.net.URI;

/** The same optional field can come from the provider or an older stored catalog. */
public final class CatalogLogo {
    private CatalogLogo() {}

    public static String normalize(String raw) {
        if (raw == null || raw.isBlank()) return null;
        var value = raw.strip();
        try {
            var uri = URI.create(value);
            boolean web = "https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme());
            return web && uri.getHost() != null && uri.getUserInfo() == null && uri.getPort() <= 65535
                    ? value : null;
        } catch (IllegalArgumentException malformed) {
            return null;
        }
    }
}
