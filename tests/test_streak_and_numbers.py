"""Streak across clock changes, and numbers typed with a decimal comma.

Runs docs/store.js (tests/store_harness.mjs) and parseNumber from docs/quiz.js
under node (skipped if node is missing).

Run:  python -m pytest tests/test_streak_and_numbers.py
"""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")


def streak(days, now, tz):
    env = dict(os.environ, STREAK_TZ=tz)
    out = subprocess.run(["node", "tests/store_harness.mjs"],
                         input=json.dumps({"daily": days, "now": now}),
                         capture_output=True, text=True, encoding="utf-8",
                         check=True, cwd=ROOT, env=env)
    return json.loads(out.stdout)


@pytest.mark.parametrize("tz", ["America/New_York", "Europe/London", "Australia/Sydney"])
def test_streak_survives_clock_changes(tz):
    # Spring forward (23 hour day) and fall back (25 hour day), both hemispheres.
    for days, now in [
        (["2026-03-07", "2026-03-08", "2026-03-09"], "2026-03-09T12:00:00"),
        (["2026-03-28", "2026-03-29", "2026-03-30"], "2026-03-30T12:00:00"),
        (["2026-04-04", "2026-04-05", "2026-04-06"], "2026-04-06T12:00:00"),
        (["2026-10-03", "2026-10-04", "2026-10-05"], "2026-10-05T12:00:00"),
        (["2026-10-24", "2026-10-25", "2026-10-26"], "2026-10-26T12:00:00"),
        (["2026-10-31", "2026-11-01", "2026-11-02"], "2026-11-02T12:00:00"),
    ]:
        assert streak(days, now, tz) == {"current": 3, "best": 3, "days": 3}, (tz, days)
    # Just after midnight on the day after the change, yesterday still counts.
    assert streak(["2026-03-08", "2026-03-09"], "2026-03-09T00:30:00", tz)["current"] == 2


def test_streak_still_breaks_on_a_missed_day():
    r = streak(["2026-03-06", "2026-03-08", "2026-03-09"], "2026-03-09T12:00:00", "America/New_York")
    assert r == {"current": 2, "best": 2, "days": 3}
    assert streak(["2026-03-06"], "2026-03-09T12:00:00", "America/New_York")["current"] == 0


NUMBERS = r"""
const fs = require("fs"), vm = require("vm");
const box = { window: { Slime: { ui: {}, data: {}, store: {} } } };
vm.createContext(box);
vm.runInContext(fs.readFileSync("docs/quiz.js", "utf8"), box);
const p = box.window.Slime.quiz.parseNumber;
const cases = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(cases.map(c => { const v = p(c); return Number.isNaN(v) ? null : v; })));
"""


def parse(values):
    out = subprocess.run(["node", "-e", NUMBERS], input=json.dumps(values),
                         capture_output=True, text=True, encoding="utf-8",
                         check=True, cwd=ROOT)
    return json.loads(out.stdout)


def test_decimal_comma_and_thousands_comma():
    got = parse(["0,25", "-0,5", "1,5", "12,75 m", "0,250", "1,5 x 10^3",
                 "1,500", "12,000 J", "1,000,000", "1,500.5", "0.25", "3/4", "abc"])
    assert got == [0.25, -0.5, 1.5, 12.75, 0.25, 1500, 1500, 12000, 1000000,
                   1500.5, 0.25, 0.75, None]
