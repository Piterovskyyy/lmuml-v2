package pl.lmuml.security;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.SequencedSet;
import java.util.function.LongSupplier;

final class LoginAttemptWindow {

    private static final long WINDOW_NANOS = Duration.ofMinutes(1).toNanos();
    private static final int LOGIN_LIMIT = 5;
    private final int addressLimit;
    private static final int CAPACITY = 4096;

    private final LongSupplier ticker;
    private final SequencedSet<Attempt> active = new LinkedHashSet<>();
    private final Map<String, Deque<Attempt>> byLogin = new HashMap<>();
    private final Map<String, Deque<Attempt>> byAddress = new HashMap<>();

    LoginAttemptWindow(LongSupplier ticker) {
        this(ticker, 30);
    }

    LoginAttemptWindow(LongSupplier ticker, int addressLimit) {
        if (addressLimit < 1 || addressLimit > CAPACITY) throw new IllegalArgumentException("Invalid address limit");
        this.addressLimit = addressLimit;
        this.ticker = ticker;
    }

    // Reserve both slots together, before password verification runs outside this lock.
    synchronized Attempt reserve(String login, String address) {
        long now = ticker.getAsLong();
        while (!active.isEmpty() && now - active.getFirst().started >= WINDOW_NANOS) {
            release(active.getFirst());
        }

        long wait = Math.max(remaining(byLogin.get(login), LOGIN_LIMIT, now),
                remaining(byAddress.get(address), addressLimit, now));
        if (active.size() >= CAPACITY) {
            wait = Math.max(wait, active.getFirst().remaining(now));
        }
        if (wait > 0) {
            throw new LoginThrottledException(Math.ceilDiv(wait, 1_000_000_000L));
        }

        var attempt = new Attempt(login, address, now);
        active.add(attempt);
        byLogin.computeIfAbsent(login, ignored -> new ArrayDeque<>()).addLast(attempt);
        byAddress.computeIfAbsent(address, ignored -> new ArrayDeque<>()).addLast(attempt);
        return attempt;
    }

    synchronized void release(Attempt attempt) {
        if (!active.remove(attempt)) return;
        remove(byLogin, attempt.login, attempt);
        remove(byAddress, attempt.address, attempt);
    }

    private static void remove(Map<String, Deque<Attempt>> index, String key, Attempt attempt) {
        var attempts = index.get(key);
        attempts.remove(attempt);
        if (attempts.isEmpty()) index.remove(key);
    }

    private static long remaining(Deque<Attempt> attempts, int limit, long now) {
        return attempts != null && attempts.size() >= limit ? attempts.getFirst().remaining(now) : 0;
    }

    // Identity distinguishes concurrent attempts even when they start on the same clock tick.
    static final class Attempt {
        private final String login;
        private final String address;
        private final long started;

        private Attempt(String login, String address, long started) {
            this.login = login;
            this.address = address;
            this.started = started;
        }

        private long remaining(long now) {
            return WINDOW_NANOS - (now - started);
        }
    }
}
