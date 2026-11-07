PINNED := $(shell cat .bun-version 2>/dev/null)
INSTALLED := $(shell bun --version 2>/dev/null)

.DEFAULT_GOAL := help
.PHONY: help bun-version dev lint typecheck test test-coverage e2e check fix build

help: bun-version ## Print every target with a one-line description
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | sed -E 's/^([a-z0-9-]+):.*## (.*)$$/\1\t\2/' | awk -F'\t' '{ printf "  %-15s %s\n", $$1, $$2 }'

bun-version:
	@if [ "$(INSTALLED)" != "$(PINNED)" ]; then \
		echo "Bun version mismatch."; \
		echo "  installed: $(if $(INSTALLED),$(INSTALLED),none)"; \
		echo "  pinned:    $(PINNED) (file .bun-version)"; \
		echo "Install the pinned version: curl -fsSL https://bun.sh/install | bash -s \"bun-v$(PINNED)\""; \
		exit 1; \
	fi

dev: bun-version ## Start werk in development
	@bun run dev

lint: bun-version ## Lint and check formatting with Biome
	@bun run lint

typecheck: bun-version ## Type check server, client and tests in strict mode
	@bun run typecheck

test: bun-version ## Run the unit tests
	@bun run test

test-coverage: bun-version ## Run the per-file coverage gate on the pure files
	@bun run test:coverage

e2e: bun-version ## Run the browser tests
	@bun run e2e

check: bun-version ## Run every check in a fixed order
	@$(MAKE) --no-print-directory lint && $(MAKE) --no-print-directory typecheck && $(MAKE) --no-print-directory test && $(MAKE) --no-print-directory test-coverage && $(MAKE) --no-print-directory e2e

fix: bun-version ## Apply the safe lint and format fixes
	@bun run fix

build: bun-version ## Build the client
	@bun run build
