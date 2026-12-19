# Project instructions (www.mutable.cc)

- **Commit work when it lands.** When a change is finished and checked,
  make a git commit on the current branch. One logical change per commit.
  The message says what changed and why. Do not leave finished work in the
  working tree.
  - Check first: `make check` must pass.
  - Commit only. Do not push, tag, or open a pull request unless asked.

- **Run every target you change before you say it works.** If you touch the
  Makefile, `build.py`, or a workflow, run each affected target from the
  repo root: `make build`, `make check`, `make serve`, `make cv-pull`.
  A successful build does not prove that another target runs. Never report
  "done" for a target you did not run.

- **Never leave a server or watcher listening.** `make serve` and other
  long-running commands must be stopped before the turn ends, and you must
  prove it. A "killed" task notice does not prove the child process is gone;
  stopping `make` can leave `http.server` holding the port.
  - Find it: `ss -ltnp | grep ':8000'`
  - Stop it: `kill <pid>` using the PID from `ss`.
  - Prove it: `ss -ltn | grep -q ':8000' || echo free`
  - Do not use `pkill -f "http.server 8000"` in the same command that starts
    the server: the pattern matches your own shell and kills it.
  - **Exception: after website edits, start `make serve` and give the user the
    preview link (http://127.0.0.1:8000/...). Leave that server running so the
    user can look at the result.** Stop it only when the user says to, or when
    you start a new one.

- **Do not delete `.pi/tasks/`.** The harness writes background task state
  there; a missing directory breaks new background tasks.
