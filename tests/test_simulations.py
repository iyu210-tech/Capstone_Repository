"""What the lesson simulations tell a student fits what they draw.

docs/demos.js and docs/sims.js run in node on a stand-in page
(tests/demo_harness.mjs) that writes down every canvas call.
"""

import json
import math
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "content" / "lessons"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

LIGHT = {"--accent": "#2c7a25", "--on-accent": "#ffffff", "--accent-soft": "#e6f4e4", "--surface": "#ffffff"}
DARK = {"--accent": "#6cc551", "--on-accent": "#000000", "--accent-soft": "#142214", "--surface": "#000000"}
ORDER = "1s 2s 2p 3s 3p 4s 3d 4p 5s 4d 5p 6s 4f 5d 6p 7s 5f 6d 7p".split()


def run(demo, steps=(), **job):
    job.update(demo=demo, steps=list(steps))
    r = subprocess.run(["node", str(ROOT / "tests" / "demo_harness.mjs")], input=json.dumps(job),
                       capture_output=True, text=True, encoding="utf-8", timeout=60, env=os.environ)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def words(shot):
    return [(c["args"][0], c["args"][1], c["args"][2], c["fill"]) for c in shot["calls"] if c["op"] == "fillText"]


def paths(shot, colour):
    """Points of each stroked path in one colour."""
    out, cur = [], []
    for c in shot["calls"]:
        if c["op"] == "beginPath":
            cur = []
        elif c["op"] in ("moveTo", "lineTo"):
            cur.append(c["args"])
        elif c["op"] == "stroke" and c["stroke"] == colour:
            out.append(cur)
    return out


# ---------------------------------------------------------------- reaction rate

def test_log_scale_says_what_can_be_compared():
    log, plain = run("boltzmann", [{"button": "Log scale"}])
    assert "you cannot compare areas" in log["say"] and "you cannot compare areas" not in plain["say"]
    assert "every gridline is 10" not in log["say"]


def test_log_curve_leaves_the_graph_instead_of_running_along_the_axis():
    shot = run("boltzmann", [{"button": "Speed axis"}], theme=LIGHT)[1]
    curve = max(paths(shot, LIGHT["--accent"]), key=len)
    assert len(curve) == 601
    assert max(y for _, y in curve[-20:]) > shot["h"]           # well below the axis, so clipped
    assert len({round(y, 3) for _, y in curve[-20:]}) == 20     # and never level


def test_plain_scale_text_fits_the_shaded_area():
    shots = run("boltzmann", [{"button": "Log scale"}, {"slider": "Temperature", "value": 600},
                              {"slider": "Activation energy", "value": 10}])
    assert "too small to see" in shots[1]["say"]
    assert "too small to see" not in shots[3]["say"] and "can react" in shots[3]["say"]


def test_very_large_and_small_factors_are_readable():
    shots = run("boltzmann", [{"slider": "Activation energy", "value": 80}, {"slider": "Temperature", "value": 600},
                              {"slider": "Temperature", "value": 250}])
    assert "6.61 × 10<sup>6</sup></b> times the fraction" in shots[2]["say"]
    assert "0.00×" not in shots[3]["say"] and "10<sup>-3</sup></b> times" in shots[3]["say"]


def test_boltzmann_opens_on_kinetic_energy():
    shots = run("boltzmann", [{"button": "Speed axis"}, {"button": "Speed axis"}], width=900)
    labels = [[w[0] for w in words(s)] for s in shots]
    assert "kinetic energy / kJ mol⁻¹" in labels[0] and "Ea = 50 kJ/mol" in labels[0]
    assert "molecular speed / m s⁻¹" in labels[1] and "KE = Ea at 1890 m/s" in labels[1]
    assert "kinetic energy / kJ mol⁻¹" in labels[2]
    # by the formula in maxwell_boltzmann.py, on both axes
    x = 50000 / (1.380649e-23 * 6.02214076e23 * 300)
    share = math.erfc(math.sqrt(x)) + 2 * math.sqrt(x / math.pi) * math.exp(-x)
    power = math.floor(math.log10(share))
    for shot in shots:
        assert f"<b>{share / 10 ** power:.2f} × 10<sup>{power}</sup></b> of molecules have at least Ea" in shot["say"]


# --------------------------------------------------------------------- Maclaurin

def test_ln_shows_its_interval_of_convergence():
    theme = {"--plot-fill": "#fedcba"}
    shots = run("taylor", [{"slider": "Terms", "value": 10}, {"button": "ln(1+x)"}, {"slider": "Terms", "value": 5}], theme=theme)
    band = [[c["args"] for c in s["calls"] if c["op"] == "fillRect" and c["fill"] == "#fedcba"] for s in shots]
    assert not band[1] and len(band[2]) == 1
    # x runs from -2 to 3 there, so the band from -1 to 1 is two fifths of the graph
    assert band[2][0][2] == pytest.approx((900 - 62 - 18) * 2 / 5)
    assert "<b>x = 1.0</b>" in shots[2]["say"] and "−1 &lt; x ≤ 1" in shots[2]["say"]
    ends = [float(re.search(r"to <b>x = ([\d.]+)", s["say"]).group(1)) for s in shots[2:]]
    assert max(ends) <= 1.0


def test_each_function_can_be_chosen():
    names = ["cos(x)", "e^x", "ln(1+x)", "sin(x)"]
    shots = run("taylor", [{"button": n} for n in names])
    assert "sin(x)" in shots[0]["say"]
    for name, shot in zip(names, shots[1:]):
        assert name in shot["alt"] and "escapes to infinity" not in shot["say"]
    assert "x<sup>0" not in shots[1]["say"]


# --------------------------------------------------------------------- orbitals

def test_ions_lose_4s_first():
    shots = run("orbitals", [{"button": b} for b in ("Fe", "Cu ★", "Cr ★", "Sc", "Zn")])
    fe, cu, cr, sc, zn = (s["text"] for s in shots[1:])
    assert "Fe²⁺ <code>[Ar] 3d⁶</code>, Fe³⁺ <code>[Ar] 3d⁵</code>" in fe
    assert "Cu⁺ <code>[Ar] 3d¹⁰</code>, Cu²⁺ <code>[Ar] 3d⁹</code>" in cu
    assert "Cr³⁺ <code>[Ar] 3d³</code>" in cr and "Zn²⁺ <code>[Ar] 3d¹⁰</code>" in zn
    assert "Sc³⁺" in sc
    for text in (fe, cu, cr, sc, zn):
        assert "low-repulsion" not in text and "does not exception" not in text and "lower electron" not in text


# ------------------------------------------------------------------- fill order

def test_every_box_of_the_chart_can_be_chosen():
    shots = run("orbitals", [{"box": k} for k in ORDER])
    for i, key in enumerate(ORDER):
        assert f"Step {i + 1}: filling <b>{key}</b>" in shots[i + 1]["text"]


def test_next_ends_at_the_last_box():
    shot = run("orbitals", [{"button": "Next"}] * 25)[-1]
    assert "Step 19: filling <b>7p</b> (Nh–Og, up to 6 e⁻)" in shot["text"]


@pytest.mark.parametrize("width", [244, 284, 299, 314, 349, 350, 700])
def test_chart_fits_its_width(width):
    shots = run("orbitals", [{"box": "4f"}], width=width)
    for hit in shots[0]["hits"]:
        assert hit["x"] >= 0 and hit["x"] + hit["w"] <= width, hit
    assert "filling <b>4f</b>" in shots[1]["text"]


@pytest.mark.parametrize("width", [244, 700])
def test_arrow_heads_are_drawn_after_the_boxes_and_point_down_left(width):
    shot = run("orbitals", width=width, theme=LIGHT)[0]
    calls = shot["calls"]
    last_text = max(i for i, c in enumerate(calls) if c["op"] == "fillText" and c["args"][0] == "Nh–Og")
    tail = calls[last_text + 1:]
    heads = []
    for i, c in enumerate(tail):
        if c["op"] == "moveTo" and tail[i + 1]["op"] == tail[i + 2]["op"] == "lineTo" and tail[i + 4]["op"] == "fill":
            heads.append((c["args"], tail[i + 1]["args"], tail[i + 2]["args"]))
    assert len(heads) >= 11                                      # 19 boxes on 8 diagonals
    for tip, b, c in heads[:11]:
        assert tip[0] < (b[0] + c[0]) / 2 and tip[1] > (b[1] + c[1]) / 2
        # no part of a head lies inside a box
        for hit in shot["hits"]:
            assert not (hit["x"] + 0.5 < tip[0] < hit["x"] + hit["w"] - 0.5 and
                        hit["y"] + 0.5 < tip[1] < hit["y"] + hit["h"] - 0.5)


def lum(colour):
    v = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    v = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def contrast(a, b):
    a, b = sorted((lum(a), lum(b)))
    return (b + 0.05) / (a + 0.05)


@pytest.mark.parametrize("theme", [LIGHT, DARK])
def test_letters_on_green_can_be_read(theme):
    shot = run("orbitals", [{"box": "2p"}], theme=theme)[1]
    got = {t: f for t, _, _, f in words(shot)}
    assert got["2p"] == got["B–Ne"] == got["4"] == theme["--on-accent"]
    assert got["3"] in (theme["--accent"], "")                   # the number in the chosen box
    assert contrast(theme["--accent"], theme["--on-accent"]) >= 4.5
    circles = [c for c in shot["calls"] if c["op"] == "fill"]
    assert all(c["alpha"] == 1 for c in circles if c["fill"] == theme["--accent"] and c["alpha"] not in (0.28, 0.45, 0.95))
    mass = run("shm", theme=theme)[0]
    assert {f for t, _, _, f in words(mass) if t == "0.50 kg"} == {theme["--on-accent"]}


def test_configurations_and_orbital_names_have_small_numbers():
    text = run("orbitals")[0]["text"]
    assert "[Ar] 4s² 3d⁶" in text and "4s2" not in text
    assert "pᵧ" not in text and not re.search(r"[a-z]_[a-z]", text)
    assert "Electrons do not fill shell by shell" in text and "red arrow" not in text


def test_every_orbital_drawing_has_a_name():
    names = run("orbitals")[0]["names"][1:]  # the first canvas is the frame's own, this demo takes its place
    assert len(names) == 6 and all(names) and len(set(names)) == 6
    assert "empty box" in names[4]


# ------------------------------------------------------------------- derivative

def test_slider_and_text_name_the_same_point():
    shot = run("secant", [{"button": "f(x) = sin x"}])[1]
    x = shot["sliders"]["Point P at x ="]
    assert f"f′({x:.2f})" in shot["say"]


def test_zero_has_no_minus_sign():
    shot = run("secant", [{"button": "f(x) = x³"}, {"slider": "Point P at x =", "value": -0.0000001}])[-1]
    assert "f′(0.00)" in shot["say"] and "−0.00" not in shot["say"]


def key_box(shot, first):
    """Top-left corner of the text in the key, and its last line."""
    lines = [w for w in words(shot) if w[0] in first]
    return min(w[1] for w in lines) - 37, min(w[2] for w in lines) - 13, max(w[1] + len(w[0]) * 5.5 for w in lines) + 9, max(w[2] for w in lines) + 13


@pytest.mark.parametrize("width", [244, 314])
@pytest.mark.parametrize("name", ["x²", "x³", "sin x", "eˣ"])
def test_phone_key_leaves_the_graph_free(width, name):
    shot = run("secant", [{"button": "f(x) = " + name}], width=width, theme={"--ink": "#123456"})[1]
    x0, y0, x1, y1 = key_box(shot, ["f(x) = " + name, "secant PQ", "tangent at P"])
    curve = max(paths(shot, "#123456"), key=len)
    assert not [p for p in curve if x0 < p[0] < x1 and y0 < p[1] < y1]


# ----------------------------------------------------------------------- spring

def test_mass_moves_up_when_its_curve_goes_up():
    shots = run("shm", [{"slider": "Amplitude x₀", "value": 0.1}, {"tick": 50}, {"tick": 52, "times": 6}])
    top = [c["args"] for c in shots[1]["calls"] if c["op"] == "fillRect"][-1]
    low = [c["args"] for c in shots[3]["calls"] if c["op"] == "fillRect"][-1]
    # start: x = +x0; about half a period (0.314 s) later: x = -x0
    assert top[1] < low[1]
    assert 0 < top[1] and low[1] + low[3] < shots[3]["h"]


@pytest.mark.parametrize("width", [244, 314])
def test_phone_key_stands_above_the_three_curves(width):
    shot = run("shm", width=width, theme={"--accent": "#111111", "--plot-2": "#222222", "--plot-ref": "#333333"})[0]
    _, _, _, y1 = key_box(shot, ["x / x₀", "v / vₘₐₓ", "a / aₘₐₓ"])
    for colour in ("#111111", "#222222", "#333333"):
        assert min(p[1] for p in max(paths(shot, colour), key=len)) > y1
    assert "equilibrium" not in [w[0] for w in words(shot)]


# ------------------------------------------------------------------------ decay

def test_restart_after_the_end_runs_again():
    end, again, later = run("decay", [{"slider": "Half-life T½", "value": 1}, {"tick": 60, "times": 100},
                                      {"button": "Restart"}, {"tick": 60, "times": 5}])[2:]
    assert "Play" in end["buttons"]
    assert "Pause" in again["buttons"] and "t = <b>0.3 s" in later["say"]


def test_restart_keeps_a_paused_run_paused():
    shot = run("decay", [{"tick": 60, "times": 5}, {"button": "Pause"}, {"button": "Restart"}, {"tick": 60}])[-1]
    assert "Play" in shot["buttons"] and "t = <b>0.0 s" in shot["say"]


# ----------------------------------------------------------------- lesson texts

def test_lessons_have_no_typed_underscores_or_dead_ends():
    for path in LESSONS.glob("*.json"):
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"[a-z]_[a-z]\b", re.sub(r'"(node|topic|id)": "[^"]*"', "", text)), path.name
        assert "range plot" not in text and "extension topic" not in text, path.name


def test_hl_only_parts_are_named_in_the_sl_and_hl_lessons():
    for name in ("p-e-3", "p-c-1", "m-5-1", "c-r2-2"):
        assert "HL only: " in (LESSONS / f"{name}.json").read_text(encoding="utf-8"), name


def test_rate_example_follows_from_the_printed_r():
    text = (LESSONS / "c-r2-2.json").read_text(encoding="utf-8")
    cold, hot = (math.exp(-50000 / (8.31 * t)) for t in (300, 310))
    assert f"{cold * 1e9:.2f} × 10⁻⁹" in text and f"{hot * 1e9:.2f} × 10⁻⁹" in text
    assert f"{hot * 1e9:.2f} / {cold * 1e9:.2f} = {round(hot * 1e9, 2) / round(cold * 1e9, 2):.2f}" in text
