OUTPUT ?= _site
VENV ?= .venv
PYTHON ?= $(VENV)/bin/python
PIP ?= $(VENV)/bin/pip

.PHONY: help deps build check serve cv-pull clean

help:
	@echo "Targets:"
	@echo "  build     Build the site into $(OUTPUT)"
	@echo "  check     Build, then check tag balance and local links"
	@echo "  serve     Build, then serve the site on http://127.0.0.1:8000"
	@echo "  cv-pull   Refresh content/cv/cv.html from the CV repository"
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

cv-pull: deps
	$(PYTHON) build.py --pull-cv

clean:
	rm -rf $(OUTPUT) $(VENV)
