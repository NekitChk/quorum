FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go .
RUN CGO_ENABLED=0 go build -trimpath -o /worker .
FROM alpine:3.22
COPY --from=build /worker /usr/local/bin/worker
USER 65534:65534
ENTRYPOINT ["/usr/local/bin/worker"]
