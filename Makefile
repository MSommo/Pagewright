# VitaWright: every way to build, run, test and poke the project. `make` (or `make help`) lists the targets.
#
# Host ports: VitaWright owns 24000-24099 (see "Ports" in README.md and ../PORTS.md).
# One local stack, built from the working tree and hot reloaded. It holds your real data.
#
# Every address below is built from variables (APP_HOST, *_PORT), so `make <target> APP_HOST=… WEB_PORT=…` moves it.
#
#   make stack            # build + start, wait until healthy; edits then reload by themselves

.DEFAULT_GOAL := help
SHELL := /bin/bash

COMPOSE  := docker compose
# (No comments after values in this block: make keeps the spaces before a `#` as part of the value.)
# APP_HOST: where this machine's published ports are reached. Not HOST: zsh already uses that name.
# MCP_HOST: `make mcp-http` binds here. Keep it on loopback: the server acts as one user without asking who is calling.
APP_HOST           ?= localhost
WEB_PORT           ?= 24000
API_PORT           ?= 24001
PG_PORT            ?= 24002
REDIS_PORT         ?= 24003
MCP_HOST           ?= 127.0.0.1
MCP_HTTP_PORT      ?= 24016
# docker-compose.yml reads these for the published host ports and the invite-link address.
export APP_HOST WEB_PORT API_PORT PG_PORT REDIS_PORT
WEB_URL = http://$(APP_HOST):$(WEB_PORT)
API_URL = http://$(APP_HOST):$(API_PORT)
# Host-side targets (test-local, mcp-*) reach the stack's database and cache through its published ports.
HOST_ENV = DATABASE_URL=postgresql+asyncpg://vitawright:vitawright@$(APP_HOST):$(PG_PORT)/vitawright REDIS_URL=redis://$(APP_HOST):$(REDIS_PORT)/0 FRONTEND_URL=$(WEB_URL)

##@ Help

.PHONY: help
help: ## Show this help
	@awk 'BEGIN{FS=":.*##"; printf "\nUsage: make \033[36m<target>\033[0m [WEB_PORT=$(WEB_PORT)] [API_PORT=$(API_PORT)]\n"} \
		/^##@/{printf "\n\033[1m%s\033[0m\n", substr($$0,5)} \
		/^[a-zA-Z0-9_-]+:.*##/{printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo

##@ Stack (hot reloaded; holds your real data)

.PHONY: stack stack-fresh up up-d start stop restart down down-volumes ps urls
stack: env check-ports ## FULL BUILD: build every image, start everything, wait until healthy
	$(COMPOSE) up -d --build --wait --remove-orphans
	@$(MAKE) --no-print-directory urls

stack-fresh: env check-ports ## Like `stack`, but rebuilds all images from scratch (no cache)
	$(COMPOSE) build --no-cache --pull
	$(COMPOSE) up -d --force-recreate --wait --remove-orphans
	@$(MAKE) --no-print-directory urls

up: env check-ports ## Build and start in the foreground (Ctrl-C stops; shows all logs)
	$(COMPOSE) up --build

up-d: env check-ports ## Build and start in the background (no waiting)
	$(COMPOSE) up -d --build

start: ## Start already-created containers
	$(COMPOSE) start

stop: ## Stop containers (keeps them and the data)
	$(COMPOSE) stop

restart: check-ports ## Restart all containers
	$(COMPOSE) restart

down: ## Stop and remove the containers (the database volume is kept)
	$(COMPOSE) down

down-volumes: ## Stop and DELETE the database, i.e. your real data (asks first, FORCE=1 skips; `make db-backup` before)
	@if [ "$(FORCE)" != "1" ]; then read -r -p "This DELETES your database. Type 'yes' to continue: " a; [ "$$a" = "yes" ] || { echo "Aborted."; exit 1; }; fi
	$(COMPOSE) down -v

ps: ## Show container status
	$(COMPOSE) ps

urls:
	@echo
	@echo "  App          $(WEB_URL)"
	@echo "  API          $(API_URL)/api/status   (docs: /docs)"
	@echo "  Agent        $(WEB_URL)/api/agent/graph   (sign in first)"
	@echo "  Postgres     $(APP_HOST):$(PG_PORT)   Redis  $(APP_HOST):$(REDIS_PORT)"
	@echo

##@ Images

.PHONY: build build-api build-web rebuild
build: ## Build all images (uses cache)
	$(COMPOSE) build

build-api: ## Build only the API image (needed after changing backend dependencies)
	$(COMPOSE) build api

build-web: ## Build only the web image
	$(COMPOSE) build web

rebuild: ## Build all images from scratch (no cache)
	$(COMPOSE) build --no-cache --pull

##@ Partial stacks

.PHONY: infra infra-down
infra: env ## Only Postgres + Redis (enough for test-local)
	$(COMPOSE) up -d --wait db redis

infra-down: ## Stop only Postgres + Redis
	$(COMPOSE) stop db redis

##@ Logs

.PHONY: logs logs-api logs-web logs-db logs-redis
logs: ## Follow api + web logs
	$(COMPOSE) logs -f --tail=100 api web

logs-api: ## Follow API logs
	$(COMPOSE) logs -f --tail=100 api

logs-web: ## Follow web (Vite) logs
	$(COMPOSE) logs -f --tail=100 web

logs-db: ## Follow Postgres logs
	$(COMPOSE) logs -f --tail=100 db

logs-redis: ## Follow Redis logs
	$(COMPOSE) logs -f --tail=100 redis

##@ Tests and checks

.PHONY: test test-local test-web typecheck web-build check
test: ## Backend tests in a container built from the working tree (own test DB + Redis db 15, never your data)
	$(COMPOSE) build api
	$(COMPOSE) run --rm -T -v "$(CURDIR)/src:/src:ro" api pytest -q

test-local: ## Backend tests on the host (needs `make infra`; own test database)
	cd backend && $(HOST_ENV) uv run pytest -q

eval-router: ## Live router accuracy check against real Gemini (uses GEMINI_API_KEY from .env; costs a few cents)
	cd backend && set -a && . ../.env && set +a && $(HOST_ENV) uv run pytest -m live -s -q tests/test_router_eval.py

eval-agent: ## Live end-to-end eval of the editing agent (13 tasks, real Gemini; prints pass rate, repairs, latency)
	cd backend && set -a && . ../.env && set +a && $(HOST_ENV) uv run pytest -m live -s -q tests/evals

eval-tailor: ## Live eval of tailoring: honest gaps, nothing invented, prompt injection ignored (real Gemini)
	cd backend && set -a && . ../.env && set +a && $(HOST_ENV) uv run pytest -m live -s -q tests/evals/test_tailor_eval.py

eval-memory: ## Live eval of memory: embedding thresholds, extraction, preferences applied, wrong memory ignored (real Gemini)
	cd backend && set -a && . ../.env && set +a && $(HOST_ENV) uv run pytest -m live -s -q tests/evals/test_memory_eval.py

check-layouts: ## Every layout must print like it shows (screen vs Print vs PDF, side by side in backend/layout-parity/; needs `make stack`; EVAL_LOGIN/EVAL_PASSWORD if sign-in is on)
	cd backend && $(HOST_ENV) EVAL_API=$(API_URL)/api uv run pytest -m stack -s -q tests/test_layout_parity.py

eval-import: ## Live round-trip eval of CV import: DOCX, HTML and PDF of a known CV, re-imported and compared (real Gemini; needs `make stack`)
	cd backend && set -a && . ../.env && set +a && $(HOST_ENV) EVAL_API=$(API_URL)/api uv run pytest -m live -s -q tests/evals/test_import_eval.py

test-web: ## Frontend unit tests (Markdown helpers), on the host
	npx vitest run

typecheck: ## TypeScript type-check
	npx tsc -b

web-build: ## Production build of the frontend into dist/
	npm run build

check: typecheck test-web test ## Type-check + frontend unit tests + backend tests

.PHONY: hooks
hooks: ## Install the git hooks in .githooks (pre-commit: type-check + frontend tests; pre-push: backend tests)
	git config core.hooksPath .githooks
	@echo "Git hooks installed."

##@ MCP server (for Claude Desktop / Claude Code)

.PHONY: eval-router eval-agent eval-tailor eval-memory eval-import
.PHONY: mcp mcp-local mcp-http
mcp: ## MCP over stdio, in Docker (what a client config runs)
	$(COMPOSE) run --rm -T mcp

mcp-local: ## MCP over stdio, on the host (your database)
	cd backend && $(HOST_ENV) uv run python -m app.mcp_server

mcp-http: ## MCP over streamable HTTP on the host: http://MCP_HOST:MCP_HTTP_PORT/mcp
	cd backend && $(HOST_ENV) uv run python -m app.mcp_server --http --host $(MCP_HOST) --port $(MCP_HTTP_PORT)

##@ Users and access (accounts are created by an administrator; the CLI is for the first one and for recovery)

.PHONY: users user-create user-invite user-passwd user-admin mcp-token
CLI        := python -m app.cli
need-login = @test -n "$(LOGIN)" || { echo "Usage: make $(1) LOGIN=<sign-in email>"; exit 1; }

users: ## List users
	$(COMPOSE) exec -T api $(CLI) list
user-create: ## New user + one-time invite link: make user-create LOGIN=a@b.org FIRST=Ada [LAST=Lovelace] [ADMIN=1]
	@test -n "$(LOGIN)" -a -n "$(FIRST)" || { echo "Usage: make user-create LOGIN=<email> FIRST=<name> [LAST=<name>] [ADMIN=1]"; exit 1; }
	$(COMPOSE) exec -T api $(CLI) create-user --login "$(LOGIN)" --first "$(FIRST)" --last "$(LAST)" $(if $(ADMIN),--admin)
user-invite: ## New one-time link (not claimed yet, or forgotten password): make user-invite LOGIN=a@b.org
	$(call need-login,user-invite)
	$(COMPOSE) exec -T api $(CLI) invite --login "$(LOGIN)"
user-passwd: ## Set a password at the terminal (prompted, not echoed): make user-passwd LOGIN=a@b.org
	$(call need-login,user-passwd)
	$(COMPOSE) exec api $(CLI) set-password --login "$(LOGIN)"
user-admin: ## Make someone an administrator (REVOKE=1 to undo): make user-admin LOGIN=a@b.org
	$(call need-login,user-admin)
	$(COMPOSE) exec -T api $(CLI) make-admin --login "$(LOGIN)" $(if $(REVOKE),--revoke)
mcp-token: ## Access token for the MCP server (it acts as this user; shown once): make mcp-token LOGIN=a@b.org [NAME="Claude Desktop"]
	$(call need-login,mcp-token)
	$(COMPOSE) exec -T api $(CLI) token --login "$(LOGIN)" --name "$(or $(NAME),MCP)"

##@ Inspect the running stack

.PHONY: status graph graph-mermaid graph-json graph-html psql redis-cli shell-api shell-web
status: ## API health: AI / PDF / database / cache
	@curl -fsS $(API_URL)/api/status && echo

graph: ## Draw the LangGraph agent as ASCII (needs a session: this one runs inside the api container)
	@$(COMPOSE) exec -T api python -c "from app.agent.graph import build_graph; print(build_graph(None).get_graph().draw_ascii())"

graph-mermaid: ## The agent graph as Mermaid source
	@$(COMPOSE) exec -T api python -c "from app.agent.graph import build_graph; print(build_graph(None).get_graph().draw_mermaid())"

graph-json: ## Removed: the HTTP endpoint needs a signed-in session (sign in to the app, then open /api/agent/graph?format=json)
	@echo "Sign in to the app in your browser, then open  $(WEB_URL)/api/agent/graph?format=json"

graph-html: ## URL of the agent graph rendered in a browser (sign in first)
	@echo "$(WEB_URL)/api/agent/graph?format=html   (sign in to the app first)"

psql: ## Postgres shell
	$(COMPOSE) exec db psql -U vitawright vitawright

redis-cli: ## Redis shell
	$(COMPOSE) exec redis redis-cli

shell-api: ## Shell inside the API container
	$(COMPOSE) exec api bash

shell-web: ## Shell inside the web container
	$(COMPOSE) exec web sh

##@ Database

.PHONY: migrate migration db-backup
migrate: ## Apply database migrations (the API also does this on startup)
	$(COMPOSE) exec -T api alembic upgrade head

migration: ## Create a migration from model changes: make migration m="what changed"
	@test -n "$(m)" || { echo 'Usage: make migration m="what changed"'; exit 1; }
	$(COMPOSE) exec -T api alembic revision --autogenerate -m "$(m)"

db-backup: ## Dump the database to backups/ (git-ignored: it contains personal data)
	@mkdir -p backups
	@f=backups/vitawright-$$(date +%Y%m%d-%H%M%S).sql; $(COMPOSE) exec -T db pg_dump -U vitawright vitawright > $$f && echo "Wrote $$f"

##@ Setup and cleanup

.PHONY: env install clean check-ports
env: ## Create .env from .env.example if it doesn't exist (never overwrites)
	@test -f .env || { cp .env.example .env && echo "Created .env: add your GEMINI_API_KEY to enable AI."; }

install: ## Install dependencies on the host (only needed for test-web, typecheck, test-local, mcp-local)
	npm install
	cd backend && uv sync

clean: ## Remove build output and caches (not containers, the database, backups or exported PDFs)
	rm -rf dist *.tsbuildinfo backend/.pytest_cache
	find backend -name __pycache__ -type d -prune -exec rm -rf {} +

# Fails early, naming the culprit, if another (non-Docker) process holds a port we need.
check-ports:
	@for p in $(WEB_PORT) $(API_PORT); do \
		who=$$(lsof -nP -iTCP:$$p -sTCP:LISTEN 2>/dev/null | awk 'NR>1 && tolower($$1) !~ /docker|com.docke|vpnkit/ {print $$1" (pid "$$2")"; exit}'); \
		if [ -n "$$who" ]; then \
			echo "✗ Port $$p is in use by $$who."; \
			echo "  Stop it, or pick another port, e.g.:  make $(MAKECMDGOALS) WEB_PORT=24040 API_PORT=24041"; \
			exit 1; \
		fi; \
	done
