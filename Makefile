API_PORT ?= 8080

.PHONY: dev build

# UI with hot reload on http://localhost:5173, proxying /api to the Go server on API_PORT.
# Go embeds http/ui/dist, so it is built once first if missing.
dev:
	cd http/ui && pnpm install
	test -d http/ui/dist || (cd http/ui && pnpm run build)
	trap 'kill 0' EXIT; go run . -port $(API_PORT) & cd http/ui && API_PORT=$(API_PORT) pnpm dev

# Production binary in build/, with the UI embedded.
build:
	./build.sh
