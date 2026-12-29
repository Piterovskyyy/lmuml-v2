FROM eclipse-temurin:25.0.5.1_2-jdk-noble@sha256:4b8048a40721206a8880e8cd3a6a699fb3d94be4afb5c8ff587bbd8b303149a1 AS build

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl unzip \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY pom.xml mvnw ./
COPY .mvn/ .mvn/
COPY src/main/ src/main/

RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    sh ./mvnw --batch-mode --no-transfer-progress -Dmaven.test.skip=true package

FROM eclipse-temurin:25.0.5.1_2-jre-noble@sha256:e1f573688f5faf6da5726c0edc3a52bfd8b160f512532ba3aa5a37a79d5c9ffb

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 lmuml \
    && useradd --uid 10001 --gid lmuml --no-create-home --shell /usr/sbin/nologin lmuml

WORKDIR /app
COPY --from=build /build/target/lmuml-backend.jar ./
USER 10001:10001
ENV SERVER_ADDRESS=0.0.0.0
EXPOSE 8080

ENTRYPOINT ["/__cacert_entrypoint.sh", "java", "-jar", "/app/lmuml-backend.jar"]
