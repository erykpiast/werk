# Every task is a make target that calls a script of the root package file (#how-devex-tasks).
# `make` with no target lists the targets: each `## ` comment is the line it prints.

.DEFAULT_GOAL := help
.PHONY: help bun-version deps dev build-client test test-coverage e2e typecheck lint fix check hook smoke

BUN_WANT := $(shell cat .bun-version)

help: bun-version ## List the targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | sed -E 's/^([a-z0-9-]+):.*## /\1\t/' | expand -t 16

# Every target starts here. Bun ships breaking changes in minor releases (#how-toolver).
bun-version:
	@have=$$(bun --version 2>/dev/null); \
	if [ "$$have" != "$(BUN_WANT)" ]; then \
		echo "werk needs Bun $(BUN_WANT) (the version in .bun-version), found: $${have:-none}."; \
		echo "Install it: curl -fsSL https://bun.sh/install | bash -s bun-v$(BUN_WANT)"; \
		exit 1; \
	fi

# The locked dependencies are installed again only when a package file or the lock file changed.
PACKAGE_FILES := package.json bun.lock $(shell find core ports adapters testing -name package.json -not -path '*/node_modules/*' 2>/dev/null)

node_modules/.installed: $(PACKAGE_FILES)
	bun install --frozen-lockfile
	@touch $@

deps: bun-version node_modules/.installed

dev: deps ## Start werk with hot reload, and Vite for the client
	bun run dev

build-client: deps ## Build the client into the output folder, which is not committed
	bun run build:client

# FILES limits the fixes to some files, as in `make fix FILES="core/a.ts core/b.ts"`. Empty means every file.
FILES ?=

fix: deps ## Apply the linter's safe fixes and format the code
	bun run fix $(FILES)

lint: deps ## Lint all code with Biome
	bun run lint

typecheck: deps ## Check all code with the TypeScript compiler
	bun run typecheck

test: build-client ## Run the unit tests
	CI=true bun run test

test-coverage: build-client ## Run the unit tests, then judge each listed pure file on its own tests
	CI=true bun run test-coverage

# The browser tests run against the built client. The browsers are Playwright's own: `bunx playwright install chromium` fetches them.
e2e: build-client ## Run the browser tests against a real werk server, and keep a screenshot of each
	bun run e2e

check: deps ## Run every check, fastest first
	bun run check

# Claude Code runs this when an agent ends its turn (#how-cc-hooks). It reads the hook input on stdin.
hook: deps ## Run the fixes and the fast checks on the files that changed since the last run
	@bun run hook

smoke: deps ## Start werk once and check that it serves its map
	bun run smoke
