FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
ARG SERVICE
COPY pom.xml .
COPY services services
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp -pl services/${SERVICE} -am package && cp services/${SERVICE}/target/*.jar /app.jar

FROM eclipse-temurin:21-jre
COPY --from=build /app.jar /app.jar
USER 10001
ENTRYPOINT ["java", "-jar", "/app.jar"]
