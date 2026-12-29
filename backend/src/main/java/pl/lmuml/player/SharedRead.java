package pl.lmuml.player;

import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.TransactionTimedOutException;

/**
 * Runs one read for everyone who asked for the same thing before it started, and only one read at a time.
 * Nothing is kept afterwards: a later request waits for the next read. So nobody gets older data than from
 * a read of their own, and there is nothing to invalidate.
 */
final class SharedRead<K, V> {

    /** The browser gives up after 12 seconds. */
    static final Duration LONGEST_WAIT = Duration.ofSeconds(10);

    private final ConcurrentMap<K, CompletableFuture<V>> waiting = new ConcurrentHashMap<>();
    private final ReentrantLock turn = new ReentrantLock(true);
    private final Duration longestWait;

    SharedRead() {
        this(LONGEST_WAIT);
    }

    SharedRead(Duration longestWait) {
        this.longestWait = longestWait;
    }

    /** The result is shared between requests, so it must hold nothing personal and must not be changed. */
    V get(K key, Supplier<V> read) {
        var mine = new CompletableFuture<V>();
        var shared = waiting.putIfAbsent(key, mine);
        return shared == null ? readForEveryone(key, mine, read) : waitFor(shared);
    }

    private V readForEveryone(K key, CompletableFuture<V> shared, Supplier<V> read) {
        boolean reading = false;
        try {
            try {
                reading = waitForTurn();
            } finally {
                // Whoever asks from now on belongs to the next read.
                waiting.remove(key, shared);
            }
            if (!reading) throw waitedTooLong();
            V result = readInTime(read);
            shared.complete(result);
            return result;
        } catch (RuntimeException | Error failure) {
            shared.completeExceptionally(failure);
            throw failure;
        } finally {
            if (reading) turn.unlock();
        }
    }

    private static <V> V readInTime(Supplier<V> read) {
        try {
            return read.get();
        } catch (TransactionTimedOutException late) {
            throw waitedTooLong();
        }
    }

    private boolean waitForTurn() {
        try {
            return turn.tryLock(longestWait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private V waitFor(CompletableFuture<V> shared) {
        try {
            return shared.get(longestWait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (ExecutionException failure) {
            // The same exception as for a separate read, so the controllers answer as before.
            if (failure.getCause() instanceof RuntimeException cause) throw cause;
            throw new IllegalStateException(failure.getCause());
        } catch (TimeoutException late) {
            throw waitedTooLong();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw waitedTooLong();
        }
    }

    private static QueryTimeoutException waitedTooLong() {
        return new QueryTimeoutException("A shared read did not finish in time.");
    }
}
