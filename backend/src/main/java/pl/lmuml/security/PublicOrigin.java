package pl.lmuml.security;

import java.net.URI;

/** The address of the application that goes into e-mails. */
public final class PublicOrigin {

    private PublicOrigin() {}

    public static URI parse(String value) {
        URI origin = URI.create(value);
        boolean localHttp = "http".equalsIgnoreCase(origin.getScheme())
                && ("127.0.0.1".equals(origin.getHost()) || "localhost".equalsIgnoreCase(origin.getHost()));
        if (origin.getHost() == null || (!"https".equalsIgnoreCase(origin.getScheme()) && !localHttp)
                || origin.getUserInfo() != null || origin.getQuery() != null || origin.getFragment() != null
                || !(origin.getPath().isEmpty() || "/".equals(origin.getPath()))) {
            throw new IllegalArgumentException("E-mails require an HTTPS public origin or local HTTP origin");
        }
        return origin;
    }
}
