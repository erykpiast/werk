# Every task is a make target that calls the package.json script — see #pipe-check-make
# and #how-devex-tasks. The rubric names the target; this file names the tool.
# `make` with no target lists the targets: each `## ` comment is the line it prints.

.DEFAULT_GOAL := help
.PHONY: help bun-version dev serve fix check test test-coverage typecheck lint e2e test-live

BUN_WANT := $(shell cat .bun-version)

help: bun-version ## List the targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | sed -E 's/:.*## /\t/' | expand -t 16

# Every target starts here. Bun ships breaking changes in minor releases (#how-toolver).
bun-version:
	@have=$$(bun --version 2>/dev/null); \
	if [ "$$have" != "$(BUN_WANT)" ]; then \
		echo "werk needs Bun $(BUN_WANT) (.bun-version), found: $${have:-none}."; \
		echo "Install it: curl -fsSL https://bun.sh/install | bash -s bun-v$(BUN_WANT)"; \
		exit 1; \
	fi

# #how-checks: every check installs the locked dependencies first, with no change to the lock,
# and installs again only when the package file or the lock file changed.
INSTALLED := node_modules/.werk-installed

$(INSTALLED): package.json bun.lock
	bun install --frozen-lockfile
	@touch $@

dev: bun-version ## Start werk with hot reload
	bun run dev

serve: bun-version ## Start werk without hot reload
	bun run serve

# FILES limits the fixes to some files, as in `make fix FILES="src/a.ts src/b.ts"`. Empty means every file.
FILES ?=

fix: bun-version $(INSTALLED) ## Apply the linter's safe fixes
	bun run lint:fix $(FILES)

check: lint typecheck test-coverage e2e ## Run every check, fastest first

# WERK_CHANGED_SINCE=<commit> runs only the unit tests that the changes since that commit
# affect (#pipe-affected-tests): the package script passes it to the test runner, and the
# pipeline sets it. Without it, every test runs. The browser tests always all run: a spec
# drives a real server and imports none of its code, so no tool can pick them.
test: bun-version $(INSTALLED) ## Unit tests
	CI=true bun run test

test-coverage: bun-version $(INSTALLED) ## Unit tests with the coverage gate
	CI=true bun run test:coverage

typecheck: bun-version $(INSTALLED) ## Type check
	bun run typecheck

lint: bun-version $(INSTALLED) ## Lint
	bun run lint

e2e: bun-version $(INSTALLED) ## Browser tests against a real server
	CI=true bun run e2e

# Runs the real claude, so it is no part of `check` (#how-test-no-external).
test-live: bun-version $(INSTALLED) ## Permission check against the real claude; costs money
	bun run test:live
