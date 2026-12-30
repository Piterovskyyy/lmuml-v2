package pl.lmuml.player;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.TransactionTimedOutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Timeout(30)
class SharedReadTest {

    private SharedRead<String, Integer> reads = new SharedRead<>();
    private final AtomicInteger points = new AtomicInteger(1);
    private final AtomicInteger readCount = new AtomicInteger();
    private final CountDownLatch running = new CountDownLatch(1);
    private final CountDownLatch release = new CountDownLatch(1);

    @Test
    void everyoneWaitingSharesOneReadThatStartsAfterTheyAsked() throws Exception {
        var early = readSlowly("season");
        // A goal during the running read. Its result is already old for everyone who asks now.
        points.set(2);
        var late = Stream.generate(() -> start(() -> reads.get("season", this::readPoints))).limit(20).toList();
        waitUntilBlocked(late);
        release.countDown();

        assertThat(early.result()).isEqualTo(1);
        for (var reader : late) assertThat(reader.result()).isEqualTo(2);
        assertThat(readCount).hasValue(2);

        // Nothing is kept, so a later change needs no invalidation.
        points.set(3);
        assertThat(reads.get("season", this::readPoints)).isEqualTo(3);
    }

    @Test
    void aFailureReachesEveryoneWaitingAndIsNotRemembered() throws Exception {
        var early = readSlowly("season");
        var late = Stream.generate(() -> start(() -> reads.get("season", () -> {
            readCount.incrementAndGet();
            throw new DataAccessResourceFailureException("No connection");
        }))).limit(3).toList();
        waitUntilBlocked(late);
        release.countDown();

        assertThat(early.result()).isEqualTo(1);
        for (var reader : late) {
            assertThatThrownBy(reader::result).isInstanceOf(ExecutionException.class)
                    .hasCauseInstanceOf(DataAccessResourceFailureException.class);
        }
        assertThat(readCount).hasValue(2);
        assertThat(reads.get("season", this::readPoints)).isEqualTo(1);
    }

    @Test
    void differentQuestionsTakeTurnsAndKeepTheirOwnAnswers() throws Exception {
        var early = readSlowly("season");
        var others = List.of(start(() -> reads.get("round 1", () -> 11)), start(() -> reads.get("round 2", () -> 12)));
        waitUntilBlocked(others);
        release.countDown();

        assertThat(early.result()).isEqualTo(1);
        assertThat(others.get(0).result()).isEqualTo(11);
        assertThat(others.get(1).result()).isEqualTo(12);
    }

    @Test
    void nobodyWaitsForeverForAReadThatHangs() throws Exception {
        reads = new SharedRead<>(Duration.ofMillis(300));
        var hanging = readSlowly("season");
        var late = Stream.generate(() -> start(() -> reads.get("season", this::readPoints))).limit(5).toList();
        for (var reader : late) {
            assertThatThrownBy(reader::result).isInstanceOf(ExecutionException.class)
                    .hasCauseInstanceOf(QueryTimeoutException.class);
        }
        assertThat(readCount).hasValue(1);

        release.countDown();
        assertThat(hanging.result()).isEqualTo(1);
        assertThat(reads.get("season", this::readPoints)).isEqualTo(1);
    }

    @Test
    void aReadPastItsTransactionTimeCountsAsTooLong() {
        assertThatThrownBy(() -> reads.get("season", () -> {
            throw new TransactionTimedOutException("Transaction timed out");
        })).isInstanceOf(QueryTimeoutException.class);
        assertThat(reads.get("season", this::readPoints)).isEqualTo(1);
    }

    /** Returns once the read has started. It ends after {@link #release}. */
    private Reader readSlowly(String key) throws InterruptedException {
        var reader = start(() -> reads.get(key, () -> {
            int result = readPoints();
            running.countDown();
            try {
                release.await();
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            return result;
        }));
        running.await();
        return reader;
    }

    private int readPoints() {
        readCount.incrementAndGet();
        return points.get();
    }

    private static Reader start(Callable<Integer> question) {
        var answer = new FutureTask<>(question);
        return new Reader(Thread.ofPlatform().daemon().start(answer), answer);
    }

    private static void waitUntilBlocked(List<Reader> readers) throws InterruptedException {
        while (!readers.stream().allMatch(reader -> reader.thread().getState() == Thread.State.TIMED_WAITING)) {
            Thread.sleep(5);
        }
    }

    private record Reader(Thread thread, FutureTask<Integer> answer) {
        int result() throws Exception {
            return answer.get(10, TimeUnit.SECONDS);
        }
    }
}
