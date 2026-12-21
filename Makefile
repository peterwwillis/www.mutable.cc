OUTPUT ?= _site
EDIT_PORT ?= 8001
VENV ?= .venv
PYTHON ?= $(VENV)/bin/python
PIP ?= $(VENV)/bin/pip

.PHONY: help deps build check serve edit cv-pull push clean

help:
	@echo "Targets:"
	@echo "  build     Build the site into $(OUTPUT)"
	@echo "  check     Build, then check tag balance and local links"
	@echo "  serve     Build, then serve the site on http://127.0.0.1:8000"
	@echo "  edit      Restart the local browser editor for blog posts on http://127.0.0.1:$(EDIT_PORT)"
	@echo "  cv-pull   Refresh content/cv/cv.html from the CV repository"
	@echo "  push      Push the branch, but only when all changes are committed"
	@echo "  deps      Create $(VENV) and install Python dependencies"
	@echo "  clean     Remove $(OUTPUT) and $(VENV)"

$(VENV)/.deps: requirements.txt
	python3 -m venv $(VENV)
	$(PIP) install --quiet --upgrade pip
	$(PIP) install --quiet -r requirements.txt
	@touch $@

deps: $(VENV)/.deps

build: deps
	$(PYTHON) build.py --output $(OUTPUT)

check: deps
	$(PYTHON) build.py --check --output $(OUTPUT)

serve: build
	@echo "Serving on http://127.0.0.1:8000  (Ctrl+C to stop)"
	$(PYTHON) -m http.server 8000 --bind 127.0.0.1 --directory $(OUTPUT)

edit: deps
	@pid=$$(ss -ltnp "sport = :$(EDIT_PORT)" 2>/dev/null | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -n 1); \
	if [ -n "$$pid" ]; then \
		echo "Stopping editor on port $(EDIT_PORT) (pid $$pid)"; \
		kill "$$pid"; \
		n=0; \
		while [ $$n -lt 20 ] && ss -ltn "sport = :$(EDIT_PORT)" | grep -q ':$(EDIT_PORT)'; do \
			sleep 0.1; n=$$((n + 1)); \
		done; \
	fi
	$(PYTHON) editor.py --port $(EDIT_PORT)

cv-pull: deps
	$(PYTHON) build.py --pull-cv

push:
	@dirty=$$(git status --porcelain); \
	if [ -n "$$dirty" ]; then \
		echo "error: commit or remove these files before pushing:" >&2; \
		echo "$$dirty" >&2; \
		exit 1; \
	fi
	git push

clean:
	rm -rf $(OUTPUT) $(OUTPUT)-editor $(VENV)
