package pl.lmuml.player;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.servlet.Filter;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
@SpringBootTest(properties = {
        "lmuml.player.enabled=true",
        "lmuml.player.password-reset.enabled=true",
        "lmuml.player.password-reset.public-url=https://example.test"
})
class PlayerAccountsIT {

    private static final String PLAYER = "/api/v1/player";
    private static final String REGISTER = PLAYER + "/register";
    private static final String PASSWORD_RESET = PLAYER + "/password-reset";
    private static final String PLAYER_ROUNDS = PLAYER + "/betting-rounds/";
    private static final String RANKING = PLAYER + "/seasons/ranking-2026/ranking";
    private static final String ADMIN_RANKING = "/api/admin/seasons/ranking-2026/ranking";
    private static final String ADMIN_PASSWORD = "test-only-ranking-admin-password";
    private static final String PUBLISHED_ROUND = "50000000-0000-0000-0000-000000000001";
    private static final String DRAFT_ROUND = "50000000-0000-0000-0000-000000000002";
    private static final UUID FIRST_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000001");
    private static final UUID SECOND_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000002");
    private static final UUID DRAFT_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000004");
    private static final UUID UNCONFIRMED_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000005");
    private static final UUID UNKNOWN_KICKOFF_MATCH = UUID.fromString("30000000-0000-0000-0000-000000000006");
    private static final UUID FIRST_HOME = UUID.fromString("20000000-0000-0000-0000-000000000001");
    private static final UUID FIRST_AWAY = UUID.fromString("20000000-0000-0000-0000-000000000002");
    private static final UUID SECOND_HOME = UUID.fromString("20000000-0000-0000-0000-000000000003");
    private static final UUID SECOND_AWAY = UUID.fromString("20000000-0000-0000-0000-000000000004");
    private static final UUID ABSENT_REVISION = new UUID(0, 0);
    private static final String RESET_LINK = "https://example.test/#konto?reset=";
    private static final String PASSWORD = "test 8xy";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(
            DockerImageName.parse("postgres:18.7-trixie@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("lmuml_test").withUsername("test_admin")
            .withPassword("test-only-admin-password").withInitScript("db/test-app-role.sql");

    @Autowired
    private WebApplicationContext context;

    @MockitoBean
    private PlayerPasswordResetMail resetMail;

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry properties) {
        var owner = connection("lmuml_migrator_test", "test-only-migrator-password");
        Flyway.configure().dataSource(owner).defaultSchema("lmuml").schemas("lmuml").createSchemas(false)
                .locations("classpath:db/migration")
                .placeholders(Map.of("runtime", "lmuml_app_test", "importer", "lmuml_importer_test"))
                .load().migrate();
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", () -> "lmuml_app_test");
        properties.add("lmuml.registration.address-limit", () -> "60");
        properties.add("spring.datasource.password", () -> "test-only-app-password");
        var adminHash = Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode(ADMIN_PASSWORD);
        properties.add("lmuml.admin.password-hash", () -> adminHash);
    }

    @Test
    void registersWithRuntimePrivilegesAndLoadsTheSamePlayerForNormalizedEmail() throws Exception {
        var source = connection("lmuml_app_test", "test-only-app-password");
        var players = context.getBean(PlayerUserDetailsService.class);
        var mvc = MockMvcBuilders.standaloneSetup(context.getBean(PlayerRegistrationController.class)).build();

        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(JSON.writeValueAsString(Map.of(
                                "email", "missing-ack@example.test", "displayName", "Testowy", "password", PASSWORD))))
                .andExpect(status().isBadRequest());
        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(JSON.writeValueAsString(Map.of("email", "invalid-ack@example.test",
                                "displayName", "Testowy", "password", PASSWORD, "privacyNoticeRead", "true"))))
                .andExpect(status().isBadRequest());

        var created = mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("  Ala@Example.Test  ", "  Ala Testowa  ", PASSWORD)))
                .andExpect(status().isCreated()).andExpect(content().string("")).andReturn();
        assertThat(created.getRequest().getSession(false)).isNull();

        var player = players.loadUserByUsername("aLA@example.test");
        assertThat(player.id()).isNotNull().isEqualTo(players.loadUserByUsername("ala@example.test").id());
        assertThat(player.email()).isEqualTo("ala@example.test");
        assertThat(player.displayName()).isEqualTo("Ala Testowa");
        assertThat(player.getAuthorities()).extracting(Object::toString).containsExactly("ROLE_PLAYER");
        var hash = player.getPassword();
        assertThat(hash).matches("[0-9a-f]{96}");
        assertThat(Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8().matches(PASSWORD, hash)).isTrue();
        assertThat(player.toString()).doesNotContain(hash, PASSWORD);
        player.eraseCredentials();
        assertThat(player.getPassword()).isNull();

        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("other-name@example.test", "aLA   Testowa", PASSWORD)))
                .andExpect(status().isConflict());
        var duplicate = mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("ALA@EXAMPLE.TEST", "Inna nazwa", PASSWORD)))
                .andExpect(status().isConflict()).andReturn();
        assertThat(duplicate.getResponse().getContentAsString()).doesNotContain(hash, PASSWORD, "ala@example.test");
        assertThat(players.loadUserByUsername("ala@example.test").displayName()).isEqualTo("Ala Testowa");

        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("beta@example.test", "Beta", PASSWORD)))
                .andExpect(status().isCreated());
        assertThat(players.loadUserByUsername("beta@example.test").getPassword()).isNotEqualTo(hash);

        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("invalid@example.test", "A", PASSWORD)))
                .andExpect(status().isBadRequest());
        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("invalid@example.test", "Nazwa", "short-7")))
                .andExpect(status().isBadRequest());
        mvc.perform(post(REGISTER).contentType(MediaType.APPLICATION_JSON)
                        .content(registration("invalid@example.test", "Nazwa", 1234567890123L)))
                .andExpect(status().isBadRequest());
        assertThatThrownBy(() -> players.loadUserByUsername("invalid@example.test"))
                .isInstanceOf(UsernameNotFoundException.class);

        var runtime = new JdbcTemplate(source);
        assertThatThrownBy(() -> runtime.update("UPDATE lmuml.players SET display_name = 'Other'"))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> runtime.update("DELETE FROM lmuml.players"))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void restoresDeviceLoginsAndRevokesThemIndividuallyOrTogether() throws Exception {
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        String email = "devices@example.test";
        var shared = new MockHttpSession(context.getServletContext());
        var own = new MockHttpSession(context.getServletContext());
        String csrf = session(mvc, shared).path("csrfToken").asString();
        mvc.perform(post(REGISTER).session(shared).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(registration(email,
                                "Kibic urządzenia", PASSWORD)))
                .andExpect(status().isCreated());
        var ordinary = mvc.perform(login(shared, csrf, email, PASSWORD)).andExpect(status().isNoContent())
                .andReturn().getResponse().getCookie("LMUML_PLAYER");
        assertThat(ordinary).isNotNull();
        assertThat(ordinary.getMaxAge()).isEqualTo(-1);
        var remembered = mvc.perform(login(own, session(mvc, own).path("csrfToken").asString(), email, PASSWORD)
                        .param("rememberMe", "true").secure(true))
                .andExpect(status().isNoContent()).andReturn().getResponse().getCookie("LMUML_PLAYER");
        assertThat(remembered).isNotNull();
        assertThat(remembered.isHttpOnly()).isTrue();
        assertThat(remembered.getSecure()).isTrue();
        assertThat(remembered.getAttribute("SameSite")).isEqualTo("Lax");
        assertThat(remembered.getMaxAge()).isEqualTo(30 * 24 * 3600);
        assertThat(remembered.getValue()).isNotEqualTo(ordinary.getValue());

        var restored = new MockHttpSession(context.getServletContext());
        var result = mvc.perform(get(PLAYER + "/session").session(restored).cookie(remembered))
                .andExpect(status().isOk()).andReturn();
        var current = JSON.readTree(result.getResponse().getContentAsByteArray());
        assertThat(current.path("player").path("email").asString()).isEqualTo(email);
        mvc.perform(post(PLAYER + "/logout-all").session(restored)).andExpect(status().isForbidden());
        mvc.perform(post(PLAYER + "/logout").session(shared)
                        .header("X-CSRF-TOKEN", session(mvc, shared).path("csrfToken").asString()))
                .andExpect(status().isNoContent());
        assertThat(session(mvc, own).path("authenticated").asBoolean()).isTrue();
        var replay = mvc.perform(get(PLAYER + "/session").cookie(ordinary)).andExpect(status().isOk()).andReturn();
        assertThat(JSON.readTree(replay.getResponse().getContentAsByteArray())
                .path("authenticated").asBoolean()).isFalse();
        var other = new MockHttpSession(context.getServletContext());
        mvc.perform(login(other, session(mvc, other).path("csrfToken").asString(), email, PASSWORD))
                .andExpect(status().isNoContent());
        mvc.perform(post(PLAYER + "/logout-all").session(restored)
                        .header("X-CSRF-TOKEN", current.path("csrfToken").asString()))
                .andExpect(status().isNoContent());
        for (var browser : List.of(own, restored, other)) {
            assertThat(session(mvc, browser).path("authenticated").asBoolean()).isFalse();
        }
        var expired = mvc.perform(get(PLAYER + "/session").cookie(remembered)).andReturn();
        assertThat(JSON.readTree(expired.getResponse().getContentAsByteArray())
                .path("authenticated").asBoolean()).isFalse();
    }

    @Test
    void expiresActiveAndRememberedLoginsUsingTheDatabaseClock() throws Exception {
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        var db = new JdbcTemplate(connection("lmuml_migrator_test", "test-only-migrator-password"));
        String email = "expiry@example.test";
        var ordinary = new MockHttpSession(context.getServletContext());
        var remembered = new MockHttpSession(context.getServletContext());
        createPlayerSession(mvc, ordinary, email);
        mvc.perform(login(remembered, session(mvc, remembered).path("csrfToken").asString(), email, PASSWORD)
                .param("rememberMe", "true")).andExpect(status().isNoContent());
        String setDeadline = """
                UPDATE lmuml.player_device_sessions SET expires_at = CURRENT_TIMESTAMP + make_interval(secs => ?)
                WHERE player_id = (SELECT id FROM lmuml.players WHERE email = ?)
                """;
        String readDeadline = """
                SELECT expires_at FROM lmuml.player_device_sessions
                WHERE player_id = (SELECT id FROM lmuml.players WHERE email = ?) AND remembered = ?
                """;
        assertThat(db.update(setDeadline, 120, email)).isEqualTo(2);
        var deadline = db.queryForObject(readDeadline, OffsetDateTime.class, email, true);
        for (var browser : List.of(remembered, ordinary)) {
            assertThat(session(mvc, browser).path("authenticated").asBoolean()).isTrue();
        }
        assertThat(db.queryForObject(readDeadline, OffsetDateTime.class, email, true)).isEqualTo(deadline);
        assertThat(db.queryForObject(readDeadline, OffsetDateTime.class, email, false)).isAfter(deadline);
        assertThat(db.update(setDeadline, -1, email)).isEqualTo(2);
        for (var browser : List.of(remembered, ordinary)) {
            assertThat(session(mvc, browser).path("authenticated").asBoolean()).isFalse();
        }
    }

    @Test
    void requiresCurrentPasswordAndRevokesBothSessionsAfterChangingCredentials() throws Exception {
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        String email = "password-change@example.test";
        String newPassword = "new pass";
        var firstBrowser = new MockHttpSession(context.getServletContext());
        var secondBrowser = new MockHttpSession(context.getServletContext());
        String firstAnonymousToken = session(mvc, firstBrowser).path("csrfToken").asString();
        String secondAnonymousToken = session(mvc, secondBrowser).path("csrfToken").asString();

        mvc.perform(passwordChange(firstBrowser, PASSWORD, newPassword)
                        .header("X-CSRF-TOKEN", firstAnonymousToken))
                .andExpect(status().isUnauthorized());
        mvc.perform(post(REGISTER).session(firstBrowser).header("X-CSRF-TOKEN", firstAnonymousToken)
                        .contentType(MediaType.APPLICATION_JSON).content(registration(email,
                                "Kibic hasło", PASSWORD)))
                .andExpect(status().isCreated());
        mvc.perform(login(firstBrowser, firstAnonymousToken, email, PASSWORD)).andExpect(status().isNoContent());
        mvc.perform(login(secondBrowser, secondAnonymousToken, email, PASSWORD)).andExpect(status().isNoContent());
        var firstSession = session(mvc, firstBrowser);
        assertThat(firstSession.path("authenticated").asBoolean()).isTrue();
        assertThat(session(mvc, secondBrowser).path("authenticated").asBoolean()).isTrue();
        String firstToken = firstSession.path("csrfToken").asString();

        mvc.perform(passwordChange(firstBrowser, PASSWORD, newPassword)).andExpect(status().isForbidden());
        mvc.perform(passwordChange(firstBrowser, "incorrect", newPassword).header("X-CSRF-TOKEN", firstToken))
                .andExpect(status().isUnprocessableContent());
        mvc.perform(passwordChange(firstBrowser, PASSWORD, "short-7").header("X-CSRF-TOKEN", firstToken))
                .andExpect(status().isBadRequest());
        mvc.perform(passwordChange(firstBrowser, PASSWORD, 12345678).header("X-CSRF-TOKEN", firstToken))
                .andExpect(status().isBadRequest());

        mvc.perform(passwordChange(firstBrowser, PASSWORD, newPassword).header("X-CSRF-TOKEN", firstToken))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
        var firstSignedOut = session(mvc, firstBrowser);
        var secondSignedOut = session(mvc, secondBrowser);
        assertThat(firstSignedOut.path("authenticated").asBoolean()).isFalse();
        assertThat(secondSignedOut.path("authenticated").asBoolean()).isFalse();
        assertThat(secondSignedOut.path("player").isNull()).isTrue();
        String newToken = firstSignedOut.path("csrfToken").asString();
        mvc.perform(login(firstBrowser, newToken, email, PASSWORD)).andExpect(status().isUnauthorized());
        mvc.perform(login(firstBrowser, newToken, email, newPassword)).andExpect(status().isNoContent());
        assertThat(session(mvc, firstBrowser).path("player").path("id").asString())
                .isEqualTo(firstSession.path("player").path("id").asString());
    }

    @Test
    void resetsPasswordUsingAnExpiringOneUseLinkWithoutSigningInAutomatically() throws Exception {
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        String email = "password-reset@example.test";
        String newPassword = "reset pass";
        var signedInBrowser = new MockHttpSession(context.getServletContext());
        var recoveryBrowser = new MockHttpSession(context.getServletContext());
        String signInCsrf = session(mvc, signedInBrowser).path("csrfToken").asString();
        String recoveryCsrf = session(mvc, recoveryBrowser).path("csrfToken").asString();
        mvc.perform(post(REGISTER).session(signedInBrowser).header("X-CSRF-TOKEN", signInCsrf)
                        .contentType(MediaType.APPLICATION_JSON).content(registration(email,
                                "Kibic reset", PASSWORD)))
                .andExpect(status().isCreated());
        mvc.perform(login(signedInBrowser, signInCsrf, email, PASSWORD)).andExpect(status().isNoContent());

        var resetEmail = Map.of("email", email);
        mvc.perform(reset(recoveryBrowser, "/request", resetEmail)).andExpect(status().isForbidden());
        mvc.perform(reset(recoveryBrowser, "/request", Map.of("email", "unknown@example.test"))
                        .header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
        mvc.perform(reset(recoveryBrowser, "/request", resetEmail).header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isNoContent()).andExpect(content().string(""));

        var link = ArgumentCaptor.forClass(String.class);
        verify(resetMail, timeout(5_000)).send(eq(email), link.capture());
        String expiredToken = resetToken(link.getValue());
        var migrator = new JdbcTemplate(connection("lmuml_migrator_test", "test-only-migrator-password"));
        assertThat(migrator.queryForObject("""
                SELECT octet_length(password_reset_token_digest) FROM lmuml.players WHERE email = ?
                """, Integer.class, email)).isEqualTo(32);
        migrator.update("""
                UPDATE lmuml.players SET password_reset_requested_at = now() - INTERVAL '31 minutes' WHERE email = ?
                """, email);
        mvc.perform(reset(recoveryBrowser, "/confirm", Map.of("token", expiredToken, "newPassword", newPassword))
                        .header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isBadRequest());

        mvc.perform(reset(recoveryBrowser, "/request", resetEmail).header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isNoContent());
        verify(resetMail, timeout(5_000).times(2)).send(eq(email), link.capture());
        String token = resetToken(link.getValue());
        assertThat(token).isNotEqualTo(expiredToken);

        var confirm = Map.of("token", token, "newPassword", newPassword);
        mvc.perform(reset(recoveryBrowser, "/confirm", confirm)).andExpect(status().isForbidden());
        mvc.perform(reset(recoveryBrowser, "/confirm", Map.of("token", token, "newPassword", "short-7"))
                        .header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isBadRequest());
        mvc.perform(reset(recoveryBrowser, "/confirm", confirm).header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
        mvc.perform(reset(recoveryBrowser, "/confirm", confirm).header("X-CSRF-TOKEN", recoveryCsrf))
                .andExpect(status().isBadRequest());

        assertThat(session(mvc, signedInBrowser).path("authenticated").asBoolean()).isFalse();
        var recoverySession = session(mvc, recoveryBrowser);
        assertThat(recoverySession.path("authenticated").asBoolean()).isFalse();
        String loginCsrf = recoverySession.path("csrfToken").asString();
        mvc.perform(login(recoveryBrowser, loginCsrf, email, PASSWORD)).andExpect(status().isUnauthorized());
        mvc.perform(login(recoveryBrowser, loginCsrf, email, newPassword)).andExpect(status().isNoContent());
    }

    @Test
    void savesAndOverwritesOwnPredictionsUntilEachMatchStarts() throws Exception {
        var ownerSource = connection("lmuml_migrator_test", "test-only-migrator-password");
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/match-schedule.sql"),
                new ClassPathResource("db/fixtures/player-predictions.sql")).execute(ownerSource);
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        var firstBrowser = new MockHttpSession(context.getServletContext());
        var otherBrowser = new MockHttpSession(context.getServletContext());
        var firstScore = new Score(FIRST_MATCH, 0, 0);
        var secondScore = new Score(SECOND_MATCH, 2, 1);
        var draftScore = new Score(DRAFT_MATCH, 1, 1);

        mvc.perform(get(predictionPath(PUBLISHED_ROUND)).session(firstBrowser)).andExpect(status().isUnauthorized());
        String anonymousCsrf = session(mvc, firstBrowser).path("csrfToken").asString();
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND, firstScore).header("X-CSRF-TOKEN", anonymousCsrf))
                .andExpect(status().isUnauthorized());
        String withdrawalPath = predictionPath(PUBLISHED_ROUND) + "/" + SECOND_MATCH;
        mvc.perform(delete(withdrawalPath).session(firstBrowser).header("X-CSRF-TOKEN", anonymousCsrf))
                .andExpect(status().isUnauthorized());
        mvc.perform(batchWithdrawal(firstBrowser, PUBLISHED_ROUND, Map.of(), SECOND_MATCH)
                        .header("X-CSRF-TOKEN", anonymousCsrf))
                .andExpect(status().isUnauthorized());
        String firstCsrf = createPlayerSession(mvc, firstBrowser, "predictions-first@example.test");
        String otherCsrf = createPlayerSession(mvc, otherBrowser, "predictions-other@example.test");

        String firstPlayer = session(mvc, firstBrowser).at("/player/id").asString();
        mvc.perform(get(predictionPath(PUBLISHED_ROUND)).session(firstBrowser)
                        .header("X-Expected-Player", firstPlayer))
                .andExpect(status().isOk());
        mvc.perform(get(predictionPath(PUBLISHED_ROUND)).session(otherBrowser)
                        .header("X-Expected-Player", firstPlayer))
                .andExpect(status().isConflict());

        mvc.perform(get(predictionPath(DRAFT_ROUND)).session(firstBrowser)).andExpect(status().isNotFound());
        mvc.perform(get(predictionPath(UUID.randomUUID().toString())).session(firstBrowser)).andExpect(status().isNotFound());
        mvc.perform(writePredictions(firstBrowser, DRAFT_ROUND, draftScore).header("X-CSRF-TOKEN", firstCsrf))
                .andExpect(status().isNotFound());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND, firstScore)).andExpect(status().isForbidden());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND, firstScore, firstScore).header("X-CSRF-TOKEN", firstCsrf))
                .andExpect(status().isBadRequest());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND, firstScore, new Score(SECOND_MATCH, 100, 1))
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isBadRequest());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND,
                        Map.of("matchId", FIRST_MATCH, "homeGoals", "2", "awayGoals", 1))
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isBadRequest());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND,
                        Map.of("matchId", FIRST_MATCH, "homeGoals", 2.5, "awayGoals", 1))
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isBadRequest());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND, Map.of("matchId", FIRST_MATCH, "homeGoals", 2))
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isBadRequest());
        mvc.perform(writePredictions(firstBrowser, PUBLISHED_ROUND, Map.of(
                        "matchId", FIRST_MATCH, "homeGoals", 2, "awayGoals", 1))
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isBadRequest());
        var before = readPredictions(mvc, firstBrowser);
        assertVersionedEntries(before.path("predictions"));
        assertThat(OffsetDateTime.parse(before.path("serverNow").asString())).isNotNull();

        var initial = savePredictions(mvc, firstBrowser, firstCsrf, firstScore, secondScore);
        assertVersionedEntries(initial.path("saved"), firstScore, secondScore);
        assertEntries(initial.path("rejected"));
        rejectsStaleChangesFromAnotherTab(mvc, firstBrowser, firstCsrf, firstScore, secondScore);

        var updatedFirst = new Score(FIRST_MATCH, 2, 2);
        var edited = savePredictions(mvc, firstBrowser, firstCsrf, updatedFirst, draftScore,
                new Score(UNCONFIRMED_MATCH, 2, 1), new Score(UNKNOWN_KICKOFF_MATCH, 2, 1));
        assertVersionedEntries(edited.path("saved"), updatedFirst);
        assertEntries(edited.path("rejected"), rejection(DRAFT_MATCH, "NOT_IN_ROUND"),
                rejection(UNCONFIRMED_MATCH, "LOCKED"), rejection(UNKNOWN_KICKOFF_MATCH, "LOCKED"));
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(null), secondScore.withPoints(null));

        var calendar = new JdbcTemplate(ownerSource);
        calendar.update("UPDATE lmuml.matches SET kickoff_at = clock_timestamp() WHERE id = ?", FIRST_MATCH);
        assertThat(readPredictions(mvc, firstBrowser).path("outcomeCounts")).hasSize(1);
        // Same reschedule, but only the first match had reached its public deadline.
        calendar.update("UPDATE lmuml.matches SET provider_status = 'PST' WHERE id IN (?, ?)", FIRST_MATCH, SECOND_MATCH);
        calendar.update("""
                UPDATE lmuml.matches SET kickoff_at = now() + interval '2 days', provider_status = 'NS'
                WHERE id IN (?, ?)
                """, FIRST_MATCH, SECOND_MATCH);
        var matches = readRanking(mvc, get("/api/v1/seasons/demo-2026/betting-rounds")).at("/rounds/0/matches");
        assertThat(matches).anySatisfy(match -> {
            assertThat(match.path("id").asString()).isEqualTo(FIRST_MATCH.toString());
            assertThat(match.path("predictionsLocked").asBoolean()).isTrue();
        });
        assertEntries(savePredictions(mvc, otherBrowser, otherCsrf, firstScore).path("rejected"),
                rejection(FIRST_MATCH, "LOCKED"));
        var updatedSecond = new Score(SECOND_MATCH, 3, 0);
        var afterKickoff = savePredictions(mvc, firstBrowser, firstCsrf, new Score(FIRST_MATCH, 9, 9), updatedSecond);
        assertVersionedEntries(afterKickoff.path("saved"), updatedSecond);
        assertEntries(afterKickoff.path("rejected"), rejection(FIRST_MATCH, "LOCKED"));
        assertThat(OffsetDateTime.parse(afterKickoff.path("serverNow").asString())).isNotNull();

        assertVersionedEntries(readPredictions(mvc, otherBrowser).path("predictions"));
        var otherScore = new Score(SECOND_MATCH, 5, 1);
        assertVersionedEntries(savePredictions(mvc, otherBrowser, otherCsrf, otherScore).path("saved"), otherScore);
        assertVersionedEntries(readPredictions(mvc, otherBrowser).path("predictions"), otherScore.withPoints(null));
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(null), updatedSecond.withPoints(null));
        String history = predictionPath(PUBLISHED_ROUND) + "/history";
        mvc.perform(get(history).header("X-Expected-Player", firstPlayer)).andExpect(status().isUnauthorized());
        mvc.perform(get(history).session(otherBrowser).header("X-Expected-Player", firstPlayer))
                .andExpect(status().isConflict());
        String otherPlayer = session(mvc, otherBrowser).at("/player/id").asString();
        var ownChanges = readRanking(mvc, get(history).session(otherBrowser).header("X-Expected-Player", otherPlayer));
        assertThat(ownChanges).hasSize(1);
        assertThat(ownChanges.at("/0/action").asString()).isEqualTo("SAVED");
        assertThat(ownChanges.at("/0/homeGoals").asInt()).isEqualTo(5);
        assertThat(OffsetDateTime.parse(ownChanges.at("/0/recordedAt").asString())).isNotNull();
        var changes = readRanking(mvc, get(history).session(firstBrowser).header("X-Expected-Player", firstPlayer));
        assertThat(changes).extracting(change -> change.path("action").asString())
                .containsExactly("CHANGED", "CHANGED", "SAVED", "WITHDRAWN", "CHANGED", "CHANGED", "SAVED", "SAVED");

        var current = revisions(readPredictions(mvc, firstBrowser).path("predictions"));
        mvc.perform(batchWithdrawal(firstBrowser, PUBLISHED_ROUND, current, SECOND_MATCH))
                .andExpect(status().isForbidden());
        mvc.perform(batchWithdrawal(firstBrowser, PUBLISHED_ROUND, current, SECOND_MATCH, SECOND_MATCH)
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isBadRequest());
        mvc.perform(batchWithdrawal(firstBrowser, DRAFT_ROUND, Map.of(), DRAFT_MATCH)
                        .header("X-CSRF-TOKEN", firstCsrf)).andExpect(status().isNotFound());
        var batchResponse = mvc.perform(batchWithdrawal(firstBrowser, PUBLISHED_ROUND, current,
                        FIRST_MATCH, SECOND_MATCH, DRAFT_MATCH).header("X-CSRF-TOKEN", firstCsrf))
                .andExpect(status().isOk()).andReturn().getResponse();
        var batch = JSON.readTree(batchResponse.getContentAsByteArray());
        assertThat(batch.path("results")).isEqualTo(JSON.valueToTree(List.of(
                Map.of("matchId", FIRST_MATCH, "status", "LOCKED"),
                Map.of("matchId", SECOND_MATCH, "status", "WITHDRAWN"),
                Map.of("matchId", DRAFT_MATCH, "status", "NOT_IN_ROUND"))));
        assertThat(OffsetDateTime.parse(batch.path("serverNow").asString())).isNotNull();
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"), updatedFirst.withPoints(null));
        assertVersionedEntries(readPredictions(mvc, otherBrowser).path("predictions"), otherScore.withPoints(null));
        assertVersionedEntries(savePredictions(mvc, firstBrowser, firstCsrf, updatedSecond).path("saved"), updatedSecond);

        mvc.perform(delete(withdrawalPath).session(firstBrowser)).andExpect(status().isForbidden());
        mvc.perform(delete(predictionPath(DRAFT_ROUND) + "/" + DRAFT_MATCH)
                        .session(firstBrowser).header("X-CSRF-TOKEN", firstCsrf)
                        .param("expectedRevision", ABSENT_REVISION.toString()))
                .andExpect(status().isNotFound());
        assertWithdrawal(mvc, firstBrowser, firstCsrf, FIRST_MATCH, "LOCKED");
        assertWithdrawal(mvc, firstBrowser, firstCsrf, UNCONFIRMED_MATCH, "LOCKED");
        assertWithdrawal(mvc, firstBrowser, firstCsrf, UNKNOWN_KICKOFF_MATCH, "LOCKED");
        assertWithdrawal(mvc, firstBrowser, firstCsrf, DRAFT_MATCH, "NOT_IN_ROUND");
        assertWithdrawal(mvc, firstBrowser, firstCsrf, SECOND_MATCH, "WITHDRAWN");
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"), updatedFirst.withPoints(null));
        assertVersionedEntries(readPredictions(mvc, otherBrowser).path("predictions"), otherScore.withPoints(null));
        assertWithdrawal(mvc, firstBrowser, firstCsrf, SECOND_MATCH, "WITHDRAWN");
        assertVersionedEntries(savePredictions(mvc, firstBrowser, firstCsrf, updatedSecond).path("saved"), updatedSecond);

        var results = new JdbcTemplate(ownerSource);
        results.update("""
                UPDATE lmuml.matches SET kickoff_at = now(), provider_status = 'FT', fulltime_home = 2, fulltime_away = 2 WHERE id = ?
                """, FIRST_MATCH);
        results.update("""
                UPDATE lmuml.matches
                SET provider_status = '2H', fulltime_home = 2, fulltime_away = 1, home_goals = 3, away_goals = 0
                WHERE id = ?
                """, SECOND_MATCH);
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(10), updatedSecond.withPoints(null));

        results.update("UPDATE lmuml.matches SET kickoff_at = statement_timestamp() - INTERVAL '1 hour' WHERE id = ?",
                SECOND_MATCH);
        var liveSecond = updatedSecond.withPoints(null, 10);
        liveSecond.set("nextGoal",
                JSON.valueToTree(Map.of("homeGoals", 3, "awayGoals", 0, "homePoints", 9, "awayPoints", 9)));
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(10), liveSecond);

        results.update("UPDATE lmuml.matches SET provider_status = 'AET' WHERE id = ?", SECOND_MATCH);
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(10), updatedSecond.withPoints(8));
        assertVersionedEntries(readPredictions(mvc, otherBrowser).path("predictions"), otherScore.withPoints(7));

        results.update("""
                UPDATE lmuml.matches SET provider_status = 'PEN', fulltime_home = 0, fulltime_away = 0 WHERE id = ?
                """, SECOND_MATCH);
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(10), updatedSecond.withPoints(2));

        results.update("UPDATE lmuml.matches SET provider_status = 'AWD' WHERE id = ?", FIRST_MATCH);
        results.update("UPDATE lmuml.matches SET fulltime_away = NULL WHERE id = ?", SECOND_MATCH);
        assertVersionedEntries(readPredictions(mvc, firstBrowser).path("predictions"),
                updatedFirst.withPoints(null), updatedSecond.withPoints(null));
        assertAccountClosure(mvc, firstBrowser, firstCsrf, firstPlayer, results);
    }

    private void assertAccountClosure(MockMvc mvc, MockHttpSession browser, String csrf, String playerId,
            JdbcTemplate database) throws Exception {
        String path = PLAYER + "/account/close";
        String body = JSON.writeValueAsString(Map.of("currentPassword", PASSWORD, "expectedPlayerId", playerId));
        mvc.perform(post(path).session(browser).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mvc.perform(post(path).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(body.replace(PASSWORD, "wrong")))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(post(path).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(body.replace(playerId, UUID.randomUUID().toString())))
                .andExpect(status().isConflict());
        mvc.perform(post(path).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNoContent());
        assertThat(session(mvc, browser).path("authenticated").asBoolean()).isFalse();
        var id = UUID.fromString(playerId);
        assertThat(database.queryForObject("""
                SELECT display_name FROM lmuml.players WHERE id = ? AND email IS NULL AND password_hash IS NULL
                    AND password_reset_token_digest IS NULL AND closed_at IS NOT NULL
                """, String.class, id)).startsWith("Usunięty gracz · ");
        assertThat(database.queryForObject("SELECT count(*) FROM lmuml.player_predictions WHERE player_id = ?",
                Integer.class, id)).isEqualTo(2);
        assertThat(database.queryForObject("SELECT count(*) FROM lmuml.player_device_sessions WHERE player_id = ?",
                Integer.class, id)).isZero();
        assertThat(database.queryForObject("SELECT count(*) FROM lmuml.prediction_changes WHERE player_id = ?",
                Integer.class, id)).isZero();
    }

    private void rejectsStaleChangesFromAnotherTab(MockMvc mvc, MockHttpSession firstTab, String csrf,
            Score firstScore, Score secondScore) throws Exception {
        var staleTab = new MockHttpSession(context.getServletContext());
        var loginCsrf = session(mvc, staleTab).path("csrfToken").asString();
        mvc.perform(login(staleTab, loginCsrf, "predictions-first@example.test", PASSWORD))
                .andExpect(status().isNoContent());
        String staleCsrf = session(mvc, staleTab).path("csrfToken").asString();
        var original = revisions(readPredictions(mvc, staleTab).path("predictions"));
        var updatedSecond = new Score(SECOND_MATCH, 3, 0);
        var updated = savePredictions(mvc, firstTab, csrf, updatedSecond);
        assertVersionedEntries(updated.path("saved"), updatedSecond);
        assertThat(revisions(updated.path("saved")).get(SECOND_MATCH)).isNotEqualTo(original.get(SECOND_MATCH));

        assertWithdrawal(mvc, staleTab, staleCsrf, SECOND_MATCH, original.get(SECOND_MATCH), "PREDICTION_CHANGED");
        var staleSave = readRanking(mvc, writePredictions(staleTab, PUBLISHED_ROUND,
                secondScore.submission(original.get(SECOND_MATCH))).header("X-CSRF-TOKEN", staleCsrf));
        assertVersionedEntries(staleSave.path("saved"));
        assertEntries(staleSave.path("rejected"), rejection(SECOND_MATCH, "PREDICTION_CHANGED"));
        assertVersionedEntries(readPredictions(mvc, staleTab).path("predictions"),
                firstScore.withPoints(null), updatedSecond.withPoints(null));

        var unversioned = secondScore.submission(null);
        unversioned.remove("expectedRevision");
        mvc.perform(writePredictions(staleTab, PUBLISHED_ROUND, unversioned).header("X-CSRF-TOKEN", staleCsrf))
                .andExpect(status().isBadRequest());
        mvc.perform(delete(predictionPath(PUBLISHED_ROUND) + "/" + SECOND_MATCH)
                        .session(staleTab).header("X-CSRF-TOKEN", staleCsrf))
                .andExpect(status().isBadRequest());

        // Even when the score is restored, the earlier confirmation refers to a different write.
        assertVersionedEntries(savePredictions(mvc, firstTab, csrf, secondScore).path("saved"), secondScore);
        var batch = readRanking(mvc, batchWithdrawal(staleTab, PUBLISHED_ROUND, original, FIRST_MATCH, SECOND_MATCH)
                .header("X-CSRF-TOKEN", staleCsrf));
        assertThat(batch.path("results")).isEqualTo(JSON.valueToTree(List.of(
                Map.of("matchId", FIRST_MATCH, "status", "WITHDRAWN"),
                Map.of("matchId", SECOND_MATCH, "status", "PREDICTION_CHANGED"))));
        assertVersionedEntries(readPredictions(mvc, staleTab).path("predictions"), secondScore.withPoints(null));
        assertVersionedEntries(savePredictions(mvc, firstTab, csrf, firstScore).path("saved"), firstScore);
    }

    @Test
    void requiresAReenteredPredictionWhenTheSameMatchChangesParticipants() throws Exception {
        var database = new JdbcTemplate(connection("lmuml_migrator_test", "test-only-migrator-password"));
        var competition = UUID.randomUUID();
        var season = UUID.randomUUID();
        var round = UUID.randomUUID();
        var match = UUID.randomUUID();
        var home = UUID.randomUUID();
        var away = UUID.randomUUID();
        database.update("INSERT INTO lmuml.competitions (id, code, name, api_football_id) VALUES (?, ?, ?, 988701)",
                competition, "corrected-cup", "Puchar testowy");
        database.update("INSERT INTO lmuml.seasons (id, competition_id, code, name, start_year) VALUES (?, ?, ?, ?, 2026)",
                season, competition, "corrected-2026", "Sezon korekt");
        database.update("INSERT INTO lmuml.teams (id, name, api_football_id) VALUES (?, ?, 988702), (?, ?, 988703)",
                home, "Testowy Wschód", away, "Testowy Zachód");
        database.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, api_round, provider_status,
                    home_team_id, away_team_id, kickoff_at)
                VALUES (?, ?, 988704, 'League Stage - 1', 'NS', ?, ?, statement_timestamp() + INTERVAL '1 day')
                """, match, season, home, away);
        database.update("INSERT INTO lmuml.betting_rounds (id, season_id, number, published_at) VALUES (?, ?, 1, now())",
                round, season);
        database.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                VALUES (?, 'league:1', 'League Stage - 1', ?)
                """, season, round);
        database.update("INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key) VALUES (?, ?, 'league:1')",
                match, season);

        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        var first = new MockHttpSession(context.getServletContext());
        var second = new MockHttpSession(context.getServletContext());
        String firstCsrf = createPlayerSession(mvc, first, "correction-first@example.test");
        String secondCsrf = createPlayerSession(mvc, second, "correction-second@example.test");
        var score = new Score(match, 2, 1);
        var oldPick = withParticipants(score, home, away);
        oldPick.putNull("expectedRevision");
        assertVersionedEntries(readRanking(mvc, writePredictions(first, round.toString(), oldPick)
                .header("X-CSRF-TOKEN", firstCsrf)).path("saved"), score);
        assertVersionedEntries(readRanking(mvc, writePredictions(second, round.toString(), oldPick)
                .header("X-CSRF-TOKEN", secondCsrf)).path("saved"), score);

        database.update("UPDATE lmuml.matches SET home_team_id = ?, away_team_id = ? WHERE id = ?", away, home, match);
        var staleSubmission = readRanking(mvc, writePredictions(first, round.toString(), oldPick)
                .header("X-CSRF-TOKEN", firstCsrf));
        assertVersionedEntries(staleSubmission.path("saved"));
        assertEntries(staleSubmission.path("rejected"), rejection(match, "PARTICIPANTS_CHANGED"));
        var resubmitted = withParticipants(score, away, home);
        resubmitted.put("expectedRevision", revisions(readPredictions(mvc, second, round.toString())
                .path("predictions")).get(match).toString());
        assertVersionedEntries(readRanking(mvc, writePredictions(second, round.toString(), resubmitted)
                .header("X-CSRF-TOKEN", secondCsrf)).path("saved"), score);

        database.update("""
                UPDATE lmuml.matches SET kickoff_at = statement_timestamp() - INTERVAL '1 hour',
                    provider_status = 'FT', fulltime_home = 2, fulltime_away = 1
                WHERE id = ?
                """, match);
        String ownPath = predictionPath(round.toString());
        var oldType = withParticipants(new ScoredPrediction(match, 2, 1, null), home, away);
        oldType.put("requiresConfirmation", true);
        var personal = readRanking(mvc, get(ownPath).session(first));
        assertVersionedEntries(personal.path("predictions"), oldType);
        assertEntries(personal.path("outcomeCounts"), new OutcomeCounts(match, 1, 0, 0));
        assertVersionedEntries(readRanking(mvc, get(ownPath).session(second)).path("predictions"),
                withParticipants(new ScoredPrediction(match, 2, 1, 10), away, home));

        String publicSeason = "/api/v1/seasons/corrected-2026";
        var standings = readRanking(mvc, get(PLAYER + "/seasons/corrected-2026/ranking").session(second));
        assertThat(standings.path("entries").size()).isEqualTo(1);
        assertThat(standings.path("entries").get(0).path("isCurrentPlayer").asBoolean()).isTrue();
        var statistics = readRanking(mvc, get(publicSeason + "/prediction-statistics"));
        assertThat(statistics.path("settledPredictions").asInt()).isEqualTo(1);
        var recap = readRanking(mvc, get(publicSeason + "/round-recap").session(first)).path("recap");
        assertThat(recap.path("winners").size()).isEqualTo(1);
        assertThat(recap.path("personal").isNull()).isTrue();
        var shared = readRanking(mvc, get(PLAYER_ROUNDS + round + "/players-predictions"));
        assertThat(shared.path("players").size()).isEqualTo(1);
    }

    @Test
    void ranksSettledPredictionsBySeasonAndPublishedRound() throws Exception {
        String email = "ada.ranking@example.test";
        String firstRound = "a5000000-0000-0000-0000-000000000001";
        String secondRound = "a5000000-0000-0000-0000-000000000002";
        String draftRound = "a5000000-0000-0000-0000-000000000003";
        String otherSeasonRound = "a5000000-0000-0000-0000-000000000004";
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        var browser = new MockHttpSession(context.getServletContext());
        mvc.perform(get(RANKING).session(browser)).andExpect(status().isNotFound());
        String csrf = session(mvc, browser).path("csrfToken").asString();
        mvc.perform(post(REGISTER).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(registration(email, "Ada", PASSWORD)))
                .andExpect(status().isCreated());
        mvc.perform(login(browser, csrf, email, PASSWORD)).andExpect(status().isNoContent());

        var ownerSource = connection("lmuml_migrator_test", "test-only-migrator-password");
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/player-ranking.sql")).execute(ownerSource);
        var database = new JdbcTemplate(ownerSource);
        assertPredictionStatistics(mvc, browser, database, firstRound, secondRound);
        assertRoundRecap(mvc, browser, database, secondRound);

        assertThat(readRanking(mvc, get(RANKING).session(browser)).path("fixturesCapturedAt").isNull()).isTrue();
        database.update("""
                INSERT INTO lmuml.api_football_snapshots (endpoint, league_id, season, captured_at, payload)
                SELECT 'fixtures', c.api_football_id, s.start_year, '2026-11-25T19:00:00Z'::timestamptz,
                    '{"get":"fixtures","errors":[]}'::jsonb
                FROM lmuml.seasons s JOIN lmuml.competitions c ON c.id = s.competition_id
                WHERE s.code = 'ranking-2026'
                """);
        database.update("""
                INSERT INTO lmuml.season_fixture_refresh_times (season_id, captured_at, revision)
                SELECT id, '2026-11-25T18:59:00Z', 7 FROM lmuml.seasons WHERE code = 'ranking-2026'
                """);
        var season = readRanking(mvc, get(RANKING).session(browser));
        var publicRanking = readRanking(mvc, get(RANKING));
        assertThat(season.path("fixturesRevision").asLong()).isEqualTo(7);
        assertThat(publicRanking.path("fixturesRevision")).isEqualTo(season.path("fixturesRevision"));
        assertThat(publicRanking.path("entries")).hasSameSizeAs(season.path("entries"));
        var playerIds = database.query("SELECT display_name, id FROM lmuml.players", rows -> {
            var ids = new java.util.HashMap<String, String>();
            while (rows.next()) ids.put(rows.getString("display_name"), rows.getString("id"));
            return ids;
        });
        for (String table : List.of("entries", "projectedEntries")) {
            assertThat(publicRanking.path(table)).isNotEmpty()
                    .allSatisfy(entry -> assertThat(entry.has("playerId")).isFalse());
            assertThat(season.path(table)).isNotEmpty().allSatisfy(entry -> assertThat(entry.path("playerId").asString())
                    .isEqualTo(playerIds.get(entry.path("displayName").asString())));
        }
        assertThat(publicRanking.path("entries")).allSatisfy(entry -> {
            assertThat(entry.path("isCurrentPlayer").asBoolean()).isFalse();
            assertThat(entry.path("displayName").asString()).isNotEqualTo("Feliks");
        });
        var expectedLive = JSON.<JsonNode>valueToTree(List.of(
                Map.of("displayName", "Feliks", "points", 4, "predictions", 1, "isCurrentPlayer", false)));
        assertThat(publicRanking.path("liveEntries")).isEqualTo(expectedLive);
        assertThat(season.path("liveEntries")).isEqualTo(expectedLive);
        assertThat(readRanking(mvc, get(RANKING).param("roundId", secondRound)).path("liveEntries"))
                .isEqualTo(JSON.createArrayNode());
        var projected = publicRanking.path("projectedEntries");
        assertThat(projected).hasSize(8);
        var liveOnly = projected.get(5);
        assertThat(liveOnly.path("displayName").asString()).isEqualTo("Feliks");
        assertThat(liveOnly.path("position").asInt()).isEqualTo(6);
        assertThat(liveOnly.path("officialPosition").isNull()).isTrue();
        assertThat(liveOnly.path("points").asInt()).isEqualTo(4);
        assertThat(readRanking(mvc, get(RANKING).param("roundId", secondRound)).path("projectedEntries"))
                .isEqualTo(JSON.createArrayNode());
        assertThat(season.path("seasonName").asString()).isEqualTo("Ranking 2026");
        assertThat(season.path("fixturesCapturedAt").asString()).isEqualTo("2026-11-25T19:00:00Z");
        assertThat(season.path("roundId").isNull()).isTrue();
        assertThat(season.path("latestScoredRound")).isEqualTo(JSON.<JsonNode>valueToTree(
                Map.of("id", secondRound, "number", 2, "name", "Runda 2")));
        assertThat(season.path("rounds")).isEqualTo(JSON.<JsonNode>valueToTree(List.of(
                Map.of("id", secondRound, "number", 2, "name", "Runda 2"),
                Map.of("id", firstRound, "number", 1, "name", "Runda 1"))));
        assertRanking(season,
                new RankingEntry(1, "Ada", 18, 1, 2, 2, true, 8L),
                new RankingEntry(1, "Borys", 18, 1, 2, 2, false, 8L),
                new RankingEntry(3, "Cezary", 18, 0, 2, 2, false, 9L),
                new RankingEntry(4, "Hubert", 10, 1, 1, 1, false, 0L),
                new RankingEntry(5, "Gabriela", 6, 1, 2, 2, false, -4L),
                new RankingEntry(6, "Daria", 0, 0, 0, 1, false, 0L),
                new RankingEntry(7, "Ewa", -2, 0, 0, 1, false, 0L));
        assertThat(readRanking(mvc, get(RANKING).session(browser).param("sort", "POINTS"))).isEqualTo(season);

        var exact = readRanking(mvc, get(RANKING).session(browser).param("sort", "EXACT_SCORES"));
        assertRanking(exact,
                new RankingEntry(1, "Ada", 18, 1, 2, 2, true, 8L),
                new RankingEntry(1, "Borys", 18, 1, 2, 2, false, 8L),
                new RankingEntry(3, "Hubert", 10, 1, 1, 1, false, 0L),
                new RankingEntry(4, "Gabriela", 6, 1, 2, 2, false, -4L),
                new RankingEntry(5, "Cezary", 18, 0, 2, 2, false, 9L),
                new RankingEntry(6, "Daria", 0, 0, 0, 1, false, 0L),
                new RankingEntry(7, "Ewa", -2, 0, 0, 1, false, 0L));

        var outcomes = readRanking(mvc, get(RANKING).session(browser).param("sort", "OUTCOMES"));
        assertRanking(outcomes,
                new RankingEntry(1, "Ada", 18, 1, 2, 2, true, 8L),
                new RankingEntry(1, "Borys", 18, 1, 2, 2, false, 8L),
                new RankingEntry(1, "Cezary", 18, 0, 2, 2, false, 9L),
                new RankingEntry(4, "Gabriela", 6, 1, 2, 2, false, -4L),
                new RankingEntry(5, "Hubert", 10, 1, 1, 1, false, 0L),
                new RankingEntry(6, "Daria", 0, 0, 0, 1, false, 0L),
                new RankingEntry(7, "Ewa", -2, 0, 0, 1, false, 0L));

        var round = readRanking(mvc, get(RANKING).session(browser)
                .param("roundId", secondRound).param("sort", "OUTCOMES"));
        assertThat(round.path("roundId").asString()).isEqualTo(secondRound);
        assertThat(round.path("latestScoredRound").isNull()).isTrue();
        assertRanking(round,
                new RankingEntry(1, "Cezary", 9, 0, 1, 1, false, null),
                new RankingEntry(2, "Ada", 8, 0, 1, 1, true, null),
                new RankingEntry(2, "Borys", 8, 0, 1, 1, false, null),
                new RankingEntry(4, "Gabriela", -4, 0, 1, 1, false, null));
        mvc.perform(get(RANKING).session(browser).param("roundId", draftRound)).andExpect(status().isNotFound());
        mvc.perform(get(RANKING).session(browser).param("roundId", otherSeasonRound)).andExpect(status().isNotFound());
        mvc.perform(get(RANKING).session(browser).param("roundId", "invalid")).andExpect(status().isBadRequest());
        mvc.perform(get(RANKING).session(browser).param("sort", "invalid")).andExpect(status().isBadRequest());
        mvc.perform(get(PLAYER + "/seasons/missing-season/ranking").session(browser)).andExpect(status().isNotFound());

        assertCumulativeRanking(mvc, browser, season, firstRound, secondRound, draftRound, otherSeasonRound);
        assertProjectedRanking(database, mvc, browser, season.path("entries"));

        database.update("""
                UPDATE lmuml.matches SET fulltime_home = 0, fulltime_away = 0 WHERE api_football_id = 49301
                """);
        assertRanking(readRanking(mvc, get(RANKING).session(browser)),
                new RankingEntry(1, "Cezary", 12, 0, 1, 2, false, 9L),
                new RankingEntry(2, "Ada", 10, 0, 1, 2, true, 8L),
                new RankingEntry(2, "Borys", 10, 0, 1, 2, false, 8L),
                new RankingEntry(4, "Hubert", 2, 0, 0, 1, false, 0L),
                new RankingEntry(5, "Ewa", 0, 0, 1, 1, false, 0L),
                new RankingEntry(6, "Gabriela", -2, 0, 1, 2, false, -4L),
                new RankingEntry(7, "Daria", -3, 0, 0, 1, false, 0L));
        assertRankingDeltaRound(database, mvc, browser, firstRound, secondRound, draftRound);
        assertRankingRefreshKickoffs(database, mvc, browser, firstRound, secondRound);
    }

    private static void assertProjectedRanking(JdbcTemplate database, MockMvc mvc, MockHttpSession browser,
            JsonNode officialEntries) throws Exception {
        database.update("""
                INSERT INTO lmuml.player_predictions (player_id, match_id, home_team_id, away_team_id,
                    home_goals, away_goals)
                SELECT p.id, m.id, m.home_team_id, m.away_team_id, score.goals, score.goals
                FROM (VALUES ('ada.ranking@example.test', 1), ('hubert.ranking@example.test', 2)) score(email, goals)
                JOIN lmuml.players p ON p.email = score.email
                CROSS JOIN lmuml.matches m
                WHERE m.api_football_id = 49304
                """);
        try {
            var ranking = readRanking(mvc, get(RANKING).session(browser));
            assertThat(ranking.path("entries")).isEqualTo(officialEntries);
            assertThat(withoutPlayerId(ranking.path("projectedEntries").get(0))).isEqualTo(JSON.<JsonNode>valueToTree(Map.of(
                    "position", 1, "officialPosition", 1, "displayName", "Ada", "points", 26, "livePoints", 8,
                    "livePredictions", 1, "exactScores", 1, "correctOutcomes", 3, "isCurrentPlayer", true)));

            String liveMatch = database.queryForObject(
                    "SELECT id::text FROM lmuml.matches WHERE api_football_id = 49304", String.class);
            var stillFirst = Map.of("position", 1, "points", 20);
            var nextGoals = JSON.<JsonNode>valueToTree(List.of(Map.of("matchId", liveMatch, "homeGoals", 2,
                    "awayGoals", 2, "home", stillFirst, "away", stillFirst)));
            assertThat(ranking.path("nextGoals")).isEqualTo(nextGoals);
            // Hubert leads by exact scores until the next goal takes away one of them.
            assertThat(readRanking(mvc, get(RANKING).session(browser).param("sort", "EXACT_SCORES")).path("nextGoals"))
                    .isEqualTo(nextGoals);
            assertThat(readRanking(mvc, get(RANKING)).path("nextGoals")).isEqualTo(JSON.createArrayNode());

            assertThatThrownBy(() -> database.update(
                    "UPDATE lmuml.players SET display_name = 'Ada' WHERE email = 'hubert.ranking@example.test'"))
                    .isInstanceOf(org.springframework.dao.DuplicateKeyException.class);
            var byExact = readRanking(mvc, get(RANKING).session(browser).param("sort", "EXACT_SCORES"))
                    .path("projectedEntries");
            assertThat(withoutPlayerId(byExact.get(0))).isEqualTo(JSON.<JsonNode>valueToTree(Map.of(
                    "position", 1, "officialPosition", 3, "displayName", "Hubert", "points", 20, "livePoints", 10,
                    "livePredictions", 1, "exactScores", 2, "correctOutcomes", 2, "isCurrentPlayer", false)));
            assertThat(byExact.get(1).path("displayName").asString()).isEqualTo("Ada");
            assertThat(byExact.get(1).path("isCurrentPlayer").asBoolean()).isTrue();
        } finally {
            database.update("""
                    DELETE FROM lmuml.player_predictions
                    WHERE match_id = (SELECT id FROM lmuml.matches WHERE api_football_id = 49304)
                      AND player_id IN (SELECT id FROM lmuml.players
                                        WHERE email IN ('ada.ranking@example.test', 'hubert.ranking@example.test'))
                    """);
        }
    }

    private static void assertCumulativeRanking(MockMvc mvc, MockHttpSession player, JsonNode season,
            String firstRound, String secondRound, String draftRound, String otherSeasonRound) throws Exception {
        var throughFirst = readRanking(mvc, get(RANKING).session(player).param("throughRoundId", firstRound));
        assertThat(throughFirst.path("roundId").isNull()).isTrue();
        assertThat(throughFirst.path("throughRoundId").asString()).isEqualTo(firstRound);
        assertThat(throughFirst.path("latestScoredRound").path("id").asString()).isEqualTo(firstRound);
        assertThat(throughFirst.path("entries")).anySatisfy(entry -> {
            assertThat(entry.path("displayName").asString()).isEqualTo("Ada");
            assertThat(entry.path("points").asLong()).isEqualTo(10);
            assertThat(entry.path("settledPredictions").asInt()).isEqualTo(1);
            assertThat(entry.path("latestRoundPoints").asLong()).isEqualTo(10);
            assertThat(entry.path("isCurrentPlayer").asBoolean()).isTrue();
        });
        var throughSecond = readRanking(mvc, get(RANKING).session(player).param("throughRoundId", secondRound));
        assertThat(throughSecond.path("entries")).isEqualTo(season.path("entries"));
        assertThat(throughSecond.path("latestScoredRound")).isEqualTo(season.path("latestScoredRound"));

        for (String unavailableRound : List.of(draftRound, otherSeasonRound, UUID.randomUUID().toString())) {
            mvc.perform(get(RANKING).session(player).param("throughRoundId", unavailableRound))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(get(RANKING).session(player).param("roundId", firstRound).param("throughRoundId", secondRound))
                .andExpect(status().isBadRequest());
        mvc.perform(get(RANKING).session(player).param("throughRoundId", "invalid"))
                .andExpect(status().isBadRequest());

        var admin = new MockHttpSession();
        mvc.perform(get(ADMIN_RANKING)).andExpect(status().isUnauthorized());
        mvc.perform(get(ADMIN_RANKING).session(player)).andExpect(status().isUnauthorized());
        var adminSession = readRanking(mvc, get("/api/admin/session").session(admin));
        String csrf = adminSession.path("csrfToken").asString();
        mvc.perform(post("/api/admin/login").session(admin).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .header("X-CSRF-TOKEN", csrf).param("username", "admin").param("password", ADMIN_PASSWORD))
                .andExpect(status().isNoContent());
        mvc.perform(get(RANKING).session(admin)).andExpect(status().isOk());

        var adminRanking = readRanking(mvc, get(ADMIN_RANKING).session(admin).param("throughRoundId", firstRound));
        assertThat(adminRanking.path("throughRoundId")).isEqualTo(throughFirst.path("throughRoundId"));
        assertThat(adminRanking.path("entries")).hasSameSizeAs(throughFirst.path("entries"));
        assertThat(adminRanking.path("entries")).allSatisfy(entry ->
                assertThat(entry.path("isCurrentPlayer").asBoolean()).isFalse());
        assertThat(adminRanking.path("entries")).anySatisfy(entry -> {
            assertThat(entry.path("displayName").asString()).isEqualTo("Ada");
            assertThat(entry.path("points").asLong()).isEqualTo(10);
        });
    }

    private static void assertRoundRecap(MockMvc mvc, MockHttpSession browser, JdbcTemplate database,
            String secondRound) throws Exception {
        String path = "/api/v1/seasons/ranking-2026/round-recap";
        mvc.perform(get("/api/v1/seasons/missing-season/round-recap")).andExpect(status().isNotFound());

        var response = mvc.perform(get(path)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(response.getHeaders("Vary")).contains("Cookie");
        var publicRecap = JSON.readTree(response.getContentAsByteArray()).path("recap");
        assertThat(publicRecap.path("round")).isEqualTo(JSON.<JsonNode>valueToTree(
                Map.of("id", secondRound, "number", 2, "name", "Runda 2")));
        assertThat(publicRecap.path("winners")).isEqualTo(JSON.<JsonNode>valueToTree(
                List.of(Map.of("displayName", "Cezary", "points", 9))));
        assertThat(publicRecap.path("biggestClimbers")).isEqualTo(JSON.<JsonNode>valueToTree(
                List.of(Map.of("displayName", "Cezary", "placesGained", 2))));
        assertThat(publicRecap.path("personal").isNull()).isTrue();

        var personalRecap = readRanking(mvc, get(path).session(browser)).path("recap");
        assertThat(personalRecap.path("personal")).isEqualTo(JSON.<JsonNode>valueToTree(Map.of(
                "points", 8, "position", 2, "previousPosition", 1,
                "bestMatch", Map.of("matchId", "a3000000-0000-0000-0000-000000000002",
                        "homeTeamName", "Gospodarze", "awayTeamName", "Goście", "points", 8))));

        try {
            for (String code : List.of("PST", "SUSP", "INT", "ABD", "FT")) {
                database.update("UPDATE lmuml.matches SET provider_status = ?, fulltime_home = NULL WHERE api_football_id = 49302", code);
                assertThat(readRanking(mvc, get(path)).path("recap").isNull()).as(code).isTrue();
            }
            for (String code : List.of("CANC", "AWD", "WO")) {
                database.update("UPDATE lmuml.matches SET provider_status = ? WHERE api_football_id = 49302", code);
                var skipped = readRanking(mvc, get(path).session(browser)).path("recap");
                assertThat(skipped.at("/round/id").asString()).as(code).isEqualTo(secondRound);
                assertThat(skipped.path("winners")).isEmpty();
                assertThat(skipped.path("personal").isNull()).isTrue();
                assertThat(readRanking(mvc, get(RANKING)).at("/latestScoredRound/number").asInt()).isEqualTo(1);
            }
        } finally {
            database.update("UPDATE lmuml.matches SET provider_status = 'AET', fulltime_home = 2 WHERE api_football_id = 49302");
        }

        database.update("""
                INSERT INTO lmuml.betting_round_groups (season_id, group_key, tournament_round, betting_round_id)
                SELECT season_id, 'final', 'Final', id FROM lmuml.betting_rounds WHERE id = ?::uuid
                """, secondRound);
        try {
            assertThat(readRanking(mvc, get(path)).path("recap").isNull()).isTrue();
        } finally {
            database.update("DELETE FROM lmuml.betting_round_groups WHERE betting_round_id = ?::uuid AND group_key = 'final'",
                    secondRound);
        }
    }

    private static Map<String, Object> analysisForHomeWins(int home, int draws, int away,
            int oneOff, int twoOff, int goals, int correctHome, int correctAway) {
        return Map.of("choices", List.of(
                        Map.of("outcome", "HOME", "homeWins", home, "draws", 0, "awayWins", 0),
                        Map.of("outcome", "DRAW", "homeWins", draws, "draws", 0, "awayWins", 0),
                        Map.of("outcome", "AWAY", "homeWins", away, "draws", 0, "awayWins", 0)),
                "oneGoalOff", oneOff, "twoGoalsOff", twoOff, "predictedGoals", goals,
                "actualGoals", 3 * (home + draws + away),
                "correctHomeGoals", correctHome, "correctAwayGoals", correctAway);
    }

    private static void assertPredictionStatistics(MockMvc mvc, MockHttpSession browser, JdbcTemplate database,
            String firstRound, String secondRound) throws Exception {
        String publicPath = "/api/v1/seasons/ranking-2026/prediction-statistics";
        String personalPath = PLAYER + "/seasons/ranking-2026/statistics";
        mvc.perform(get(personalPath)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/seasons/MALFORMED/prediction-statistics")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/seasons/missing-season/prediction-statistics")).andExpect(status().isNotFound());
        mvc.perform(get(PLAYER + "/seasons/missing-season/statistics").session(browser))
                .andExpect(status().isNotFound());

        // Only the top five display names and standings are public, without IDs or predictions.
        var aggregateResponse = mvc.perform(get(publicPath)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(JSON.readTree(aggregateResponse.getContentAsByteArray())).isEqualTo(JSON.<JsonNode>valueToTree(Map.of(
                "seasonName", "Ranking 2026", "playersWithSettledPredictions", 7,
                "analysis", analysisForHomeWins(9, 1, 1, 2, 2, 53, 5, 5),
                "settledPredictions", 11, "exactScores", 4, "correctOutcomes", 9,
                "sharedCutoff", false, "leaders", List.of(
                        Map.of("position", 1, "displayName", "Ada", "points", 18),
                        Map.of("position", 1, "displayName", "Borys", "points", 18),
                        Map.of("position", 3, "displayName", "Cezary", "points", 18),
                        Map.of("position", 4, "displayName", "Hubert", "points", 10),
                        Map.of("position", 5, "displayName", "Gabriela", "points", 6)),
                "rounds", List.of(
                        Map.of("number", 1, "name", "Runda 1", "settledPredictions", 7, "exactScores", 4,
                                "correctOutcomes", 5, "points", 47),
                        Map.of("number", 2, "name", "Runda 2", "settledPredictions", 4, "exactScores", 0,
                                "correctOutcomes", 4, "points", 21)))));

        var personalResponse = mvc.perform(get(personalPath).session(browser)).andExpect(status().isOk())
                .andReturn().getResponse();
        assertThat(personalResponse.getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(JSON.readTree(personalResponse.getContentAsByteArray())).isEqualTo(JSON.<JsonNode>valueToTree(Map.of(
                "seasonName", "Ranking 2026",
                "analysis", analysisForHomeWins(2, 0, 0, 0, 1, 4, 1, 1),
                "history", Map.of(
                        "standings", List.of(
                                Map.of("round", 1, "position", 1, "players", 7, "points", 10),
                                Map.of("round", 2, "position", 1, "players", 7, "points", 18)),
                        "picks", List.of(
                                Map.of("matchId", "a3000000-0000-0000-0000-000000000001", "round", 1,
                                        "home", 2, "away", 1, "points", 10, "correctOutcome", true,
                                        "resultHome", 2, "resultAway", 1, "exactScore", true, "consensus", "WITH_MAJORITY"),
                                Map.of("matchId", "a3000000-0000-0000-0000-000000000002", "round", 2,
                                        "home", 1, "away", 0, "points", 8, "correctOutcome", true,
                                        "resultHome", 2, "resultAway", 1, "exactScore", false, "consensus", "WITH_MAJORITY"))),
                "totals", Map.of("points", 18, "settledPredictions", 2, "exactScores", 1, "correctOutcomes", 2),
                "rounds", List.of(
                        Map.of("id", firstRound, "number", 1, "name", "Runda 1", "points", 10,
                                "settledPredictions", 1, "exactScores", 1, "correctOutcomes", 1),
                        Map.of("id", secondRound, "number", 2, "name", "Runda 2", "points", 8,
                                "settledPredictions", 1, "exactScores", 0, "correctOutcomes", 1)))));

        var emptyResponse = mvc.perform(get(PLAYER + "/seasons/ranking-2027/statistics").session(browser))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(JSON.readTree(emptyResponse.getContentAsByteArray())).isEqualTo(JSON.<JsonNode>valueToTree(Map.of(
                "seasonName", "Ranking 2027",
                "analysis", analysisForHomeWins(0, 0, 0, 0, 0, 0, 0, 0),
                "history", Map.of("standings", List.of(), "picks", List.of()),
                "totals", Map.of("points", 0, "settledPredictions", 0, "exactScores", 0, "correctOutcomes", 0),
                "rounds", List.of())));

        // A provider-reported final score can precede kickoff or arrive without a kickoff.
        var matchId = database.queryForObject("SELECT id FROM lmuml.matches WHERE api_football_id = 49302", UUID.class);
        var kickoff = database.queryForObject("SELECT kickoff_at FROM lmuml.matches WHERE api_football_id = 49302",
                OffsetDateTime.class);
        try {
            for (var unreachedKickoff : new OffsetDateTime[] {kickoff.plusDays(2), null}) {
                database.update("UPDATE lmuml.matches SET kickoff_at = ? WHERE id = ?", unreachedKickoff, matchId);

                var privateStats = readRanking(mvc, get(personalPath).session(browser));
                assertThat(privateStats.path("history").path("picks")).hasSize(1);
                assertThat(privateStats.path("history").path("standings")).hasSize(1);
                var personal = privateStats.path("totals");
                assertThat(personal.path("settledPredictions").asInt()).isEqualTo(1);
                assertThat(personal.path("points").asInt()).isEqualTo(10);
                var aggregate = readRanking(mvc, get(publicPath));
                assertThat(aggregate.path("settledPredictions").asInt()).isEqualTo(7);
                assertThat(aggregate.path("rounds")).hasSize(1);
                assertThat(aggregate.path("leaders").get(0)).isEqualTo(JSON.<JsonNode>valueToTree(
                        Map.of("position", 1, "displayName", "Ada", "points", 10)));

                var ranking = readRanking(mvc, get(RANKING));
                assertThat(ranking.path("latestScoredRound").path("id").asString()).isEqualTo(firstRound);
                assertThat(ranking.path("entries")).anySatisfy(entry -> {
                    assertThat(entry.path("displayName").asString()).isEqualTo("Ada");
                    assertThat(entry.path("points").asInt()).isEqualTo(10);
                    assertThat(entry.path("settledPredictions").asInt()).isEqualTo(1);
                });
                assertEntries(readRanking(mvc, get(RANKING).param("roundId", secondRound)).path("entries"));
                assertVersionedEntries(readPredictions(mvc, browser, secondRound).path("predictions"),
                        withParticipants(new ScoredPrediction(matchId, 1, 0, null),
                                UUID.fromString("a2000000-0000-0000-0000-000000000001"),
                                UUID.fromString("a2000000-0000-0000-0000-000000000002")));
                assertThat(readRanking(mvc, get("/api/v1/seasons/ranking-2026/round-recap")).path("recap").isNull())
                        .isTrue();
            }
        } finally {
            database.update("UPDATE lmuml.matches SET kickoff_at = ? WHERE id = ?", kickoff, matchId);
        }
    }

    private static void assertRankingDeltaRound(JdbcTemplate database, MockMvc mvc, MockHttpSession browser,
            String firstRound, String secondRound, String draftRound) throws Exception {
        database.update("UPDATE lmuml.matches SET fulltime_home = 0, fulltime_away = 0 WHERE api_football_id = 49302");
        var corrected = readRanking(mvc, get(RANKING).session(browser));
        assertThat(corrected.path("latestScoredRound").path("id").asString()).isEqualTo(secondRound);
        assertThat(corrected.path("entries")).anySatisfy(entry -> {
            assertThat(entry.path("displayName").asString()).isEqualTo("Ada");
            assertThat(entry.path("latestRoundPoints").asLong()).isEqualTo(4);
        });

        // A higher published round with no completed result cannot move the comparison forward.
        database.update("UPDATE lmuml.matches SET provider_status = 'NS' WHERE api_football_id = 49305");
        database.update("UPDATE lmuml.betting_rounds SET published_at = CURRENT_TIMESTAMP WHERE id = ?::uuid", draftRound);
        assertThat(readRanking(mvc, get(RANKING).session(browser)).path("latestScoredRound").path("id").asString())
                .isEqualTo(secondRound);

        // The comparison round is shared by all players even if no one predicted it.
        database.update("DELETE FROM lmuml.player_predictions WHERE match_id = (SELECT id FROM lmuml.matches WHERE api_football_id = 49302)");
        var withoutPredictions = readRanking(mvc, get(RANKING).session(browser));
        assertThat(withoutPredictions.path("latestScoredRound").path("id").asString()).isEqualTo(secondRound);
        assertThat(withoutPredictions.path("entries")).allSatisfy(entry ->
                assertThat(entry.path("latestRoundPoints").asLong()).isZero());

        database.update("UPDATE lmuml.matches SET fulltime_away = NULL WHERE api_football_id = 49302");
        assertThat(readRanking(mvc, get(RANKING).session(browser)).path("latestScoredRound").path("id").asString())
                .isEqualTo(firstRound);
        database.update("UPDATE lmuml.matches SET provider_status = 'NS' WHERE api_football_id = 49301");
        var unscored = readRanking(mvc, get(RANKING).session(browser));
        assertThat(unscored.path("latestScoredRound").isNull()).isTrue();
        assertThat(unscored.path("entries")).isEqualTo(JSON.createArrayNode());

        database.update("UPDATE lmuml.matches SET provider_status = 'PEN' WHERE api_football_id = 49301");
        database.update("UPDATE lmuml.betting_rounds SET published_at = NULL WHERE id = ?::uuid", draftRound);
    }

    private static void assertRankingRefreshKickoffs(JdbcTemplate database, MockMvc mvc, MockHttpSession browser,
            String firstRound, String secondRound) throws Exception {
        var now = database.queryForObject("SELECT date_trunc('minute', CURRENT_TIMESTAMP)", OffsetDateTime.class);
        var recent = now.minusHours(2);
        var future = now.plusHours(2);
        database.update("UPDATE lmuml.matches SET kickoff_at = ? WHERE api_football_id IN (49301, 49303)", recent);
        database.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'NS' WHERE api_football_id = 49302",
                future);
        database.update("UPDATE lmuml.matches SET kickoff_at = ?, provider_status = 'PST' WHERE api_football_id = 49304",
                now.plusHours(3));
        database.update("UPDATE lmuml.matches SET kickoff_at = ? WHERE api_football_id IN (49305, 49306)",
                now.plusHours(4));
        database.update("""
                DELETE FROM lmuml.player_predictions
                WHERE match_id = (SELECT id FROM lmuml.matches WHERE api_football_id = 49302)
                """);

        String recentIso = recent.toInstant().toString();
        String futureIso = future.toInstant().toString();
        assertThat(readRanking(mvc, get(RANKING).session(browser)).path("refreshKickoffs"))
                .isEqualTo(JSON.<JsonNode>valueToTree(List.of(recentIso, futureIso)));
        assertThat(readRanking(mvc, get(RANKING).session(browser).param("roundId", firstRound)).path("refreshKickoffs"))
                .isEqualTo(JSON.<JsonNode>valueToTree(List.of(recentIso)));
        assertThat(readRanking(mvc, get(RANKING).session(browser).param("roundId", secondRound)).path("refreshKickoffs"))
                .isEqualTo(JSON.<JsonNode>valueToTree(List.of(futureIso)));
        assertThat(readRanking(mvc, get(RANKING).session(browser).param("throughRoundId", firstRound))
                .path("refreshKickoffs")).isEqualTo(JSON.<JsonNode>valueToTree(List.of(recentIso)));

        database.update("UPDATE lmuml.matches SET kickoff_at = ? WHERE api_football_id IN (49301, 49302, 49303)",
                now.minusDays(2));
        assertThat(readRanking(mvc, get(RANKING).session(browser)).path("refreshKickoffs"))
                .isEqualTo(JSON.createArrayNode());
    }

    private static JsonNode readRanking(MockMvc mvc, MockHttpServletRequestBuilder request) throws Exception {
        var response = mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse();
        return JSON.readTree(response.getContentAsByteArray());
    }

    @Test
    void revealsOtherPlayersPredictionsAndOutcomeCountsOnlyForStartedMatchesInPublishedRound() throws Exception {
        String roundId = "b5000000-0000-0000-0000-000000000001";
        String draftRoundId = "b5000000-0000-0000-0000-000000000002";
        String emptyRoundId = "b5000000-0000-0000-0000-000000000003";
        String path = PLAYER_ROUNDS + roundId + "/players-predictions";
        var mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        var browser = new MockHttpSession(context.getServletContext());
        mvc.perform(get(path).session(browser)).andExpect(status().isNotFound());
        createPlayerSession(mvc, browser, "community-viewer@example.test", "Kibic");

        var ownerSource = connection("lmuml_migrator_test", "test-only-migrator-password");
        new ResourceDatabasePopulator(new ClassPathResource("db/fixtures/players-predictions.sql")).execute(ownerSource);
        var database = new JdbcTemplate(ownerSource);
        var viewerId = database.queryForObject("SELECT id FROM lmuml.players WHERE email = ?", UUID.class,
                "community-viewer@example.test");
        var past = database.queryForObject("SELECT statement_timestamp() - INTERVAL '1 day'", OffsetDateTime.class);
        var future = past.plusDays(2);
        var revealedStatuses = List.of("NS", "1H", "HT", "2H", "ET", "BT", "P", "LIVE", "SUSP", "INT",
                "FT", "AET", "PEN", "ABD", "AWD", "WO");
        var expectedPredictions = new ArrayList<ScoredPrediction>();
        var expectedOutcomes = new ArrayList<OutcomeCounts>();
        for (int index = 0; index < revealedStatuses.size(); index++) {
            String providerStatus = revealedStatuses.get(index);
            var matchId = communityMatch(index + 1);
            insertCommunityMatch(database, matchId, index + 1, providerStatus, past, "league:1", 1);
            insertCommunityPrediction(database, viewerId, matchId, 2, 1);
            Integer points = List.of("FT", "AET", "PEN").contains(providerStatus) ? 10 : null;
            Integer livePoints = switch (providerStatus) {
                case "1H" -> 4;
                case "ET", "BT", "P" -> 10;
                default -> null;
            };
            expectedPredictions.add(new ScoredPrediction(matchId, 2, 1, points, livePoints));
            expectedOutcomes.add(new OutcomeCounts(matchId, 1, 0, 0));
        }
        database.update("UPDATE lmuml.matches SET home_goals = 1, away_goals = 1 WHERE id = ?", communityMatch(2));
        // The provider's final/penalty totals must not replace the result after regulation time.
        database.update("""
                UPDATE lmuml.matches
                SET home_goals = 4, away_goals = 4, extratime_home = 4, extratime_away = 4,
                    penalty_home = 5, penalty_away = 3
                WHERE provider_status IN ('AET', 'PEN')
                  AND season_id = 'b1000000-0000-0000-0000-000000000001'
                """);
        int index = 17;
        for (String providerStatus : List.of("TBD", "PST", "CANC", "UNRECOGNIZED")) {
            var matchId = communityMatch(index);
            insertCommunityMatch(database, matchId, index++, providerStatus, past, "league:1", 1);
            insertCommunityPrediction(database, viewerId, matchId, 97, 98);
        }
        insertCommunityMatch(database, communityMatch(21), 21, "NS", null, "league:1", 1);
        insertCommunityMatch(database, communityMatch(22), 22, "NS", future, "league:1", 1);
        insertCommunityMatch(database, communityMatch(23), 23, "FT", future, "league:1", 1);
        insertCommunityMatch(database, communityMatch(24), 24, "FT", past, "league:1", null);
        insertCommunityMatch(database, communityMatch(25), 25, "FT", past, "league:4", 1);
        insertCommunityMatch(database, communityMatch(26), 26, "FT", past, "league:1", 1);
        for (int match = 21; match <= 25; match++) {
            insertCommunityPrediction(database, viewerId, communityMatch(match), 97, 98);
        }
        expectedPredictions.add(new ScoredPrediction(communityMatch(24), 97, 98, null));
        expectedOutcomes.add(new OutcomeCounts(communityMatch(24), 0, 0, 1));
        var negativePlayer = UUID.fromString("b6000000-0000-0000-0000-000000000001");
        var zeroPlayer = UUID.fromString("b6000000-0000-0000-0000-000000000002");
        var hiddenPlayer = UUID.fromString("b6000000-0000-0000-0000-000000000003");
        insertCommunityPrediction(database, negativePlayer, communityMatch(11), 20, 20);
        insertCommunityPrediction(database, zeroPlayer, communityMatch(11), 10, 3);
        insertCommunityPrediction(database, hiddenPlayer, communityMatch(22), 96, 95);

        var guestResponse = mvc.perform(get(path)).andExpect(status().isOk()).andReturn().getResponse();
        var guestBody = JSON.readTree(guestResponse.getContentAsByteArray());
        assertThat(guestBody.path("players")).extracting(player -> player.path("displayName").asString())
                .containsExactlyInAnyOrder("Kibic", "Minus", "Zero");
        assertThat(guestBody.path("players")).allSatisfy(player ->
                assertThat(player.path("isCurrentPlayer").asBoolean()).isFalse());
        assertThat(guestResponse.getContentAsString()).doesNotContain(viewerId.toString(), hiddenPlayer.toString(),
                "@example.test", communityMatch(22).toString(), "nextGoal");
        var ownPredictions = readPredictions(mvc, browser, roundId).path("predictions");
        assertThat(ownPredictions).filteredOn(prediction -> !prediction.path("nextGoal").isMissingNode())
                .singleElement().satisfies(prediction -> {
                    assertThat(prediction.path("matchId").asString()).isEqualTo(communityMatch(2).toString());
                    assertThat(prediction.path("points").isNull()).isTrue();
                    assertThat(prediction.path("provisionalPoints").asInt()).isEqualTo(4);
                    assertThat(prediction.path("nextGoal")).isEqualTo(JSON.valueToTree(
                            Map.of("homeGoals", 1, "awayGoals", 1, "homePoints", 10, "awayPoints", 3)));
                });

        var response = mvc.perform(get(path).session(browser)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
        var body = JSON.readTree(response.getContentAsByteArray());
        assertThat(body.path("roundId").asString()).isEqualTo(roundId);
        assertThat(OffsetDateTime.parse(body.path("serverNow").asString())).isBetween(past, future);
        assertEntries(body.path("players"),
                new CommunityPlayer(viewerId, "Kibic", true, expectedPredictions),
                new CommunityPlayer(negativePlayer, "Minus", false,
                        List.of(new ScoredPrediction(communityMatch(11), 20, 20, -32))),
                new CommunityPlayer(zeroPlayer, "Zero", false,
                        List.of(new ScoredPrediction(communityMatch(11), 10, 3, 0))),
                new CommunityPlayer(hiddenPlayer, "Ukryty", false, List.of()));
        // Assert identifiers/fields rather than goal substrings, which can also occur in UUIDs or serverNow.
        assertThat(response.getContentAsString()).doesNotContain("@example.test", "password", "hash",
                communityMatch(17).toString(), communityMatch(21).toString(), communityMatch(22).toString(),
                communityMatch(23).toString(), communityMatch(25).toString());

        mvc.perform(get(PLAYER_ROUNDS + draftRoundId + "/players-predictions").session(browser))
                .andExpect(status().isNotFound());
        mvc.perform(get(PLAYER_ROUNDS + UUID.randomUUID() + "/players-predictions").session(browser))
                .andExpect(status().isNotFound());
        mvc.perform(get(PLAYER_ROUNDS + "invalid/players-predictions").session(browser))
                .andExpect(status().isBadRequest());
        var emptyResponse = mvc.perform(get(PLAYER_ROUNDS + emptyRoundId + "/players-predictions").session(browser))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(JSON.readTree(emptyResponse.getContentAsByteArray()).path("players")).isEqualTo(JSON.createArrayNode());

        insertCommunityPrediction(database, hiddenPlayer, communityMatch(11), 0, 1);
        expectedOutcomes.set(10, new OutcomeCounts(communityMatch(11), 2, 1, 1));
        assertEntries(readPredictions(mvc, browser, roundId).path("outcomeCounts"), expectedOutcomes.toArray());
        assertEntries(readPredictions(mvc, browser, emptyRoundId).path("outcomeCounts"));
        mvc.perform(get(predictionPath(draftRoundId)).session(browser)).andExpect(status().isNotFound());

        // A provider postponement hides previously revealed scores; a new confirmed kickoff reveals them again.
        database.update("UPDATE lmuml.matches SET provider_status = 'PST' WHERE id = ?", communityMatch(11));
        var postponed = JSON.readTree(mvc.perform(get(path).session(browser)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());
        assertThat(postponed.path("players")).allSatisfy(player ->
                assertThat(player.path("predictions")).noneSatisfy(prediction ->
                        assertThat(prediction.path("matchId").asString()).isEqualTo(communityMatch(11).toString())));
        expectedOutcomes.removeIf(outcome -> outcome.matchId().equals(communityMatch(11)));
        assertEntries(readPredictions(mvc, browser, roundId).path("outcomeCounts"), expectedOutcomes.toArray());
        database.update("UPDATE lmuml.matches SET kickoff_at = statement_timestamp(), provider_status = 'NS' WHERE id = ?",
                communityMatch(22));
        var started = JSON.readTree(mvc.perform(get(path).session(browser)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());
        assertThat(started.path("players")).anySatisfy(player -> {
            assertThat(player.path("id").asString()).isEqualTo(hiddenPlayer.toString());
            assertEntries(player.path("predictions"), new ScoredPrediction(communityMatch(22), 96, 95, null));
        });
        expectedOutcomes.add(new OutcomeCounts(communityMatch(22), 1, 0, 1));
        assertEntries(readPredictions(mvc, browser, roundId).path("outcomeCounts"), expectedOutcomes.toArray());
    }

    private static UUID communityMatch(int number) {
        return UUID.fromString("b3000000-0000-0000-0000-" + "%012d".formatted(number));
    }

    private static void insertCommunityMatch(JdbcTemplate database, UUID id, int providerOffset, String status,
            OffsetDateTime kickoff, String group, Integer fulltimeAway) {
        database.update("""
                INSERT INTO lmuml.matches (id, season_id, api_football_id, provider_status, kickoff_at,
                    home_team_id, away_team_id, fulltime_home, fulltime_away)
                VALUES (?, 'b1000000-0000-0000-0000-000000000001', ?, ?, ?,
                    'b2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000002', 2, ?)
                """, id, 59300 + providerOffset, status, kickoff, fulltimeAway);
        database.update("""
                INSERT INTO lmuml.betting_round_matches (match_id, season_id, group_key)
                VALUES (?, 'b1000000-0000-0000-0000-000000000001', ?)
                """, id, group);
    }

    private static void insertCommunityPrediction(JdbcTemplate database, UUID player, UUID match, int home, int away) {
        database.update("""
                INSERT INTO lmuml.player_predictions (player_id, match_id, home_team_id, away_team_id, home_goals, away_goals)
                SELECT ?, id, home_team_id, away_team_id, ?, ? FROM lmuml.matches WHERE id = ?
                """, player, home, away, match);
    }

    private record CommunityPlayer(UUID id, String displayName, boolean isCurrentPlayer,
            List<ScoredPrediction> predictions) {}

    private static void assertRanking(JsonNode ranking, RankingEntry... entries) {
        var expected = JSON.readTree(JSON.writeValueAsBytes(List.of(entries)));
        assertThat(ranking.path("entries").valueStream().map(PlayerAccountsIT::withoutPlayerId).toList())
                .isEqualTo(expected.valueStream().toList());
    }

    private static JsonNode withoutPlayerId(JsonNode entry) {
        return ((ObjectNode) entry.deepCopy()).without("playerId");
    }

    private record RankingEntry(int position, String displayName, int points, int exactScores, int correctOutcomes,
            int settledPredictions, boolean isCurrentPlayer, Long latestRoundPoints) {}

    private String createPlayerSession(MockMvc mvc, MockHttpSession browser, String email) throws Exception {
        return createPlayerSession(mvc, browser, email, email.split("@")[0]);
    }

    private String createPlayerSession(MockMvc mvc, MockHttpSession browser, String email, String name) throws Exception {
        String csrf = session(mvc, browser).path("csrfToken").asString();
        mvc.perform(post(REGISTER).session(browser).header("X-CSRF-TOKEN", csrf)
                        .contentType(MediaType.APPLICATION_JSON).content(registration(email, name, PASSWORD)))
                .andExpect(status().isCreated());
        mvc.perform(login(browser, csrf, email, PASSWORD)).andExpect(status().isNoContent());
        return session(mvc, browser).path("csrfToken").asString();
    }

    private static JsonNode readPredictions(MockMvc mvc, MockHttpSession browser) throws Exception {
        return readPredictions(mvc, browser, PUBLISHED_ROUND);
    }

    private static JsonNode readPredictions(MockMvc mvc, MockHttpSession browser, String roundId) throws Exception {
        var response = mvc.perform(get(predictionPath(roundId)).session(browser)).andExpect(status().isOk())
                .andReturn().getResponse();
        return JSON.readTree(response.getContentAsByteArray());
    }

    private static JsonNode savePredictions(MockMvc mvc, MockHttpSession browser, String csrf, Score... scores)
            throws Exception {
        var revisions = revisions(readPredictions(mvc, browser).path("predictions"));
        var submissions = Arrays.stream(scores).map(score -> score.submission(revisions.get(score.matchId())))
                .toArray(Object[]::new);
        var response = mvc.perform(writePredictions(browser, PUBLISHED_ROUND, submissions)
                        .header("X-CSRF-TOKEN", csrf)).andExpect(status().isOk()).andReturn().getResponse();
        return JSON.readTree(response.getContentAsByteArray());
    }

    private static void assertWithdrawal(MockMvc mvc, MockHttpSession browser, String csrf, UUID match, String expected)
            throws Exception {
        var current = revisions(readPredictions(mvc, browser).path("predictions"));
        assertWithdrawal(mvc, browser, csrf, match, current.getOrDefault(match, ABSENT_REVISION), expected);
    }

    private static void assertWithdrawal(MockMvc mvc, MockHttpSession browser, String csrf, UUID match,
            UUID expectedRevision, String expected) throws Exception {
        var response = mvc.perform(delete(predictionPath(PUBLISHED_ROUND) + "/" + match)
                        .session(browser).header("X-CSRF-TOKEN", csrf).param("expectedRevision", expectedRevision.toString()))
                .andExpect(status().isOk()).andReturn().getResponse();
        var withdrawal = JSON.readTree(response.getContentAsByteArray());
        assertThat(withdrawal.path("status").asString()).isEqualTo(expected);
        assertThat(OffsetDateTime.parse(withdrawal.path("serverNow").asString())).isNotNull();
    }

    private static MockHttpServletRequestBuilder writePredictions(MockHttpSession browser, String round, Object... entries) {
        var submissions = Arrays.stream(entries).map(entry -> entry instanceof Score score
                ? score.submission(null) : entry).toList();
        return post(predictionPath(round)).session(browser).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsString(Map.of("predictions", submissions)));
    }

    private static MockHttpServletRequestBuilder batchWithdrawal(MockHttpSession browser, String round,
            Map<UUID, UUID> revisions, UUID... matchIds) {
        var withdrawals = Arrays.stream(matchIds).map(id -> Map.of("matchId", id,
                "expectedRevision", revisions.getOrDefault(id, ABSENT_REVISION))).toList();
        return post(predictionPath(round) + "/withdrawals").session(browser).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsString(Map.of("withdrawals", withdrawals)));
    }

    private static String predictionPath(String round) {
        return PLAYER_ROUNDS + round + "/predictions";
    }

    private static Map<String, Object> rejection(UUID matchId, String reason) {
        return Map.of("matchId", matchId, "reason", reason);
    }

    private static void assertEntries(JsonNode actual, Object... expected) {
        assertThat(actual.isArray()).isTrue();
        var actualEntries = new ArrayList<JsonNode>();
        actual.forEach(actualEntries::add);
        var expectedEntries = Arrays.stream(expected).map(value -> JSON.<JsonNode>valueToTree(value)).toList();
        assertThat(actualEntries).containsExactlyInAnyOrderElementsOf(expectedEntries);
    }

    private static Map<UUID, UUID> revisions(JsonNode entries) {
        var revisions = new HashMap<UUID, UUID>();
        entries.forEach(entry -> revisions.put(UUID.fromString(entry.path("matchId").asString()),
                UUID.fromString(entry.path("revision").asString())));
        return revisions;
    }

    private static void assertVersionedEntries(JsonNode actual, Object... expected) {
        revisions(actual);
        var scores = JSON.createArrayNode();
        actual.forEach(entry -> {
            ObjectNode score = ((ObjectNode) entry).deepCopy();
            score.remove("revision");
            scores.add(score);
        });
        assertEntries(scores, expected);
    }

    private record Score(UUID matchId, int homeGoals, int awayGoals) {
        JsonNode withPoints(Integer points) {
            return withPoints(points, null);
        }

        ObjectNode withPoints(Integer points, Integer provisionalPoints) {
            return forFixture(new ScoredPrediction(matchId, homeGoals, awayGoals, points, provisionalPoints));
        }

        ObjectNode submission(UUID expectedRevision) {
            var value = forFixture(this);
            if (expectedRevision == null) value.putNull("expectedRevision");
            else value.put("expectedRevision", expectedRevision.toString());
            return value;
        }

        private ObjectNode forFixture(Object value) {
            return SECOND_MATCH.equals(matchId) ? withParticipants(value, SECOND_HOME, SECOND_AWAY)
                    : withParticipants(value, FIRST_HOME, FIRST_AWAY);
        }
    }

    private static ObjectNode withParticipants(Object value, UUID homeTeamId, UUID awayTeamId) {
        ObjectNode entry = JSON.valueToTree(value);
        entry.put("homeTeamId", homeTeamId.toString());
        entry.put("awayTeamId", awayTeamId.toString());
        return entry;
    }

    private record ScoredPrediction(UUID matchId, int homeGoals, int awayGoals, Integer points,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
            Integer provisionalPoints) {
        ScoredPrediction(UUID matchId, int homeGoals, int awayGoals, Integer points) {
            this(matchId, homeGoals, awayGoals, points, null);
        }
    }
    private record OutcomeCounts(UUID matchId, int home, int draw, int away) {}

    private static MockHttpServletRequestBuilder reset(MockHttpSession browser, String path, Map<String, String> body) {
        return post(PASSWORD_RESET + path).session(browser).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsString(body));
    }

    private static String resetToken(String link) {
        assertThat(link).startsWith(RESET_LINK);
        String token = link.substring(RESET_LINK.length());
        assertThat(token).matches("[A-Za-z0-9_-]{43}");
        return token;
    }

    private static JsonNode session(MockMvc mvc, MockHttpSession browser) throws Exception {
        var response = mvc.perform(get(PLAYER + "/session").session(browser)).andExpect(status().isOk())
                .andReturn().getResponse();
        return JSON.readTree(response.getContentAsByteArray());
    }

    private static MockHttpServletRequestBuilder login(MockHttpSession browser, String token,
            String email, String password) {
        return post(PLAYER + "/login").session(browser).header("X-CSRF-TOKEN", token)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("username", email).param("password", password);
    }

    private static MockHttpServletRequestBuilder passwordChange(MockHttpSession browser,
            String currentPassword, Object newPassword) {
        return post(PLAYER + "/password").session(browser).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsString(Map.of("currentPassword", currentPassword, "newPassword", newPassword)));
    }

    private static String registration(String email, String displayName, Object password) {
        return JSON.writeValueAsString(Map.of("email", email, "displayName", displayName, "password", password,
                "privacyNoticeRead", true));
    }

    private static DriverManagerDataSource connection(String username, String password) {
        return new DriverManagerDataSource(POSTGRES.getJdbcUrl(), username, password);
    }
}
