# Only the server, the game, and Node to referee duels: no shell, no tools, no root. Built from the project's root folder.
# Compiled on the builder's own chip, for Cloudflare's: Go crashes when it is emulated.
FROM --platform=$BUILDPLATFORM golang:1-alpine AS build
ARG TARGETARCH
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/*.go server/referee.js ./
RUN CGO_ENABLED=0 GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /server .

FROM gcr.io/distroless/nodejs22-debian12:nonroot
COPY --from=build /server /server
COPY index.html style.css /game/
COPY js /game/js
USER 65532:65532
EXPOSE 8090
ENTRYPOINT ["/server", "-root", "/game", "-addr", ":8090", "-ip-header", "X-Player-IP", "-node", "/nodejs/bin/node", "-duels", "2"]
