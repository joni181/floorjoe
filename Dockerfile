FROM rust:1.94-bookworm AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --locked --release

FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM debian:bookworm-slim
COPY --from=build /app/target/release/floorjoe-server /usr/local/bin/floorjoe-server
COPY --from=frontend /app/dist /usr/local/share/floorjoe
ENV FLOORJOE_WEB_DIR=/usr/local/share/floorjoe
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/floorjoe-server"]
