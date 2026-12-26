"""Practice sets, the question bank, mistakes, search, friends and the lanyard.

Runs the views of docs/ on a mini page (tests/practice_harness.mjs) under node
(skipped if node is missing).

Run:  python -m pytest tests/test_practice.py
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")


def run(scenario, data=None):
    out = subprocess.run(["node", "tests/practice_harness.mjs", scenario],
                         input=json.dumps(data), capture_output=True, text=True,
                         encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-1500:]
    return json.loads(out.stdout)


def test_a_pasted_test_finds_its_own_subject():
    # text -> the first letter of the topic codes it should lead with
    texts = {
        "momentum": ("A", "Momentum test. A trolley of mass 2.5 kg moves at 3.2 m/s and hits a trolley of mass "
                     "1.2 kg. After the collision it moves at 2.4 m/s. A ball of 1.8 kg bounces off a wall. Find the impulse."),
        "projectile": ("A", "A stone is thrown from a cliff at 4.5 m/s. It lands 2.1 s later. Find how far it "
                       "travels and the height of the cliff. (4 marks)"),
        "half-life": ("E", "A sample has a half-life of 5.3 years. The starting activity is 4.8 kBq. What is the "
                      "activity after 12.0 years? What is the decay constant?"),
        "orbit": ("D", "Explain why a satellite in a circular orbit has a constant speed but is accelerating. "
                  "State the direction of the gravitational force."),
        "rates": ("R", "Quiz on rates of reaction. 1.5 g of calcium carbonate is added to 25.0 cm3 of 2.0 mol dm-3 "
                  "hydrochloric acid. Explain how a higher temperature changes the rate, using activation energy."),
        "titration": ("R", "Titration: 25.0 cm3 of sodium hydroxide needs 22.4 cm3 of 0.100 mol dm-3 hydrochloric "
                      "acid. Find the concentration of the alkali. Suggest an indicator."),
        "cells": ("R", "Chemistry test: electrolysis and electrochemical cells"),
        "boiling": ("S", "Explain why the boiling point of water is higher than that of hydrogen sulfide."),
        "vsepr": ("S", "Draw the Lewis structure of CO2 and predict the bond angle using VSEPR"),
        "words": ("R", "Chemistry test on Friday: redox, stoichiometry and VSEPR"),
        "normal": ("4", "Find the probability that a randomly chosen student is taller than 1.8 m, given heights are "
                   "normally distributed with mean 1.7 m and standard deviation 0.1 m."),
        "derivative": ("5", "Find the derivative of f(x) = 3x^2 - 4x + 1. Find the equation of the tangent at x = 2."),
    }
    got = run("topics", {k: v[1] for k, v in texts.items()})
    for name, (letter, _) in texts.items():
        assert got[name]["found"] and got[name]["found"][0][0] == letter, (name, got[name])
        assert all(c[0].isdigit() == letter.isdigit() for c in got[name]["found"]), (name, got[name])
    assert "S2.2" in got["vsepr"]["found"] and "4.9" in got["normal"]["found"]
    assert {"R3.2", "R2.1", "S2.2"} <= set(got["words"]["found"])
    # The word stands in a maths title and is a physics title of its own.
    got = run("topics", {"proof": "Prove by mathematical induction that the sum of the first n odd numbers is n squared.",
                         "half": "Test: first principles"})
    assert got["proof"]["found"][0] == "1.15" and got["half"]["found"] == ["5.12"]


def test_a_short_line_with_the_subject_names_its_topics():
    # line -> (a topic that must be found, the first letter of every topic found)
    lines = {"Chemistry test: moles": ("S1.4", "SR"), "Physics quiz: induction": ("D.4", "ABCDE"),
             "Physics test: nuclear physics": ("E.3", "ABCDE"), "Physics test: resonance": ("C.4", "ABCDE"),
             "Maths test: limits": ("5.1", "12345"), "Maths test: probability": ("4.5", "12345"),
             "Maths test: derivatives": ("5.12", "12345"), "Physics test: energy": ("A.3", "ABCDE"),
             "Physics test: forces": ("A.2", "ABCDE"), "Physics test: gases": ("B.3", "ABCDE"),
             "Chemistry test: energy": ("R1.2", "SR"), "Chemistry test: equilibrium": ("R2.3", "SR"),
             "Chemistry test: metals": ("S3.1", "SR"), "Maths test: induction": ("1.15", "12345")}
    got = run("topics", {k: k for k in lines})
    for line, (code, letters) in lines.items():
        found = got[line]["found"]
        assert code in found and all(c[0] in letters for c in found), (line, found)
    # The subject alone, or with a word of no topic, still names nothing.
    got = run("topics", {k: k for k in ("Chemistry test on Monday", "Physics test: history")})
    assert [x["found"] for x in got.values()] == [[], []]


def test_codes_and_titles_name_a_topic_and_measurements_do_not():
    got = run("topics", {
        "math": "AA HL paper 1, topic 5.12", "physics": "Physics HL quiz, A.2", "chemistry": "Chemistry HL quiz, R2.2",
        "list": "Unit test on Friday. Topics: 1.2, 2.2, 3.3, 4.5 and 5.6", "bare": "5.12",
        "range": "Physics test, section A.1 to A.3", "dash": "Topic 5.2-5.4", "metres": "Test: a rope of 1.2 to 1.5 m",
        "titles": "Physics test. Topics: Kinematics; Work, energy and power; Gas laws; Radioactive decay",
        "salt": "Test: 2.5 g of salt is dissolved. Find the concentration",
        "trip": "Please bring your lunch and a warm coat to the school trip on Friday morning",
        "history": "History essay: causes of the First World War and the treaty of Versailles",
        "worried": "I have a test next week and I am very worried about it",
    })
    assert got["math"]["found"] == ["5.12"] and got["bare"]["found"] == ["5.12"]
    assert got["physics"]["found"] == ["A.2"] and got["chemistry"]["found"] == ["R2.2"]
    assert sorted(got["range"]["found"]) == ["A.1", "A.2", "A.3"]
    assert sorted(got["dash"]["found"]) == ["5.2", "5.3", "5.4"] and got["metres"]["found"] == []
    assert sorted(got["list"]["found"]) == ["1.2", "2.2", "3.3", "4.5", "5.6"]
    assert {"A.1", "A.3", "B.3", "E.3"} <= set(got["titles"]["found"])
    assert "2.5" not in got["salt"]["found"]
    for name in ("trip", "history", "worried"):
        assert got[name]["found"] == [], name


def test_practice_from_a_school_test_asks_about_every_topic():
    r = run("schoolTest")
    assert sorted(r["fiveRight"]["asked"]) == sorted(r["fiveWrong"]["asked"]) == ["1.2", "2.2", "3.3", "4.5", "5.6"]
    assert len(set(r["sixRight"]["asked"])) == 6
    assert "Arithmetic patterns" in r["fiveRight"]["note"]
    # The five misses are listed below the result at once, and the focus is on the result.
    assert r["fiveWrong"]["listed"] == 5 and r["fiveWrong"]["focus"] == "H2"
    assert "No mistakes yet" not in r["fiveWrong"]["page"] and "in the list below" in r["fiveWrong"]["page"]
    # Again on the next days: other questions, several levels, an open mistake first.
    days = [set(d) for d in r["again"]["days"]]
    assert not (days[0] & days[1] or days[1] & days[2] or days[0] & days[2])
    assert r["again"]["levels"] > 1 and r["again"]["first"] == r["again"]["wrong"]


def test_daily_practice_reaches_every_topic_and_says_when_it_is_done():
    r = run("daily")
    assert r["withNew"] == r["topics"] == 18
    assert "You're all caught up" in r["done"] and r["more"]


def test_a_finished_daily_set_is_remembered():
    r = run("caughtUp")
    fresh, done = ["Today's set", True, False], ["You're all caught up", False, True]
    assert r["oneAnswer"] == fresh          # one answer in a lesson is no finished set
    assert r["finished"] == r["reload"] == r["device"] == done and r["more"]
    assert r["nextDay"] == fresh and r["due"] == [True] + fresh


def test_summary_does_not_count_a_second_try_as_unaided():
    assert run("tally") == ["1 correct with hints or after another try", "1 to revisit"]


def test_sets_ask_every_kind_of_question_before_a_second_of_one():
    r = run("mixedKinds")
    assert r["daily"] == [3, 4] and r["test"] == r["school"] == [5, 5]


def test_daily_practice_counts_all_due_reviews():
    r = run("dueCount")
    assert f"{r['n']} of 60 reviews due" in r["intro"]
    assert f"{60 - r['n']} more reviews are due" in r["end"]


def test_green_button_works_on_the_page_it_links_to():
    r = run("backButton")
    for page in ("home", "questions", "mistakes"):
        assert r[page]["prevented"] and r[page]["routed"] == 1 and r[page]["start"], page
    assert not r["practice"]["prevented"]
    assert r["mistakes"]["all"] == ["Back to the notebook"]


def test_question_bank_names_topics_keeps_the_count_and_shows_the_question_first():
    r = run("builder")
    assert r["named"] == r["underMath"] == r["stillNamed"] == ["Simple harmonic motion ×"]
    assert r["removed"] == [] and r["count"] == "20"
    assert r["bar"] == "Question 1 of 20"
    assert r["focus"] == {"preventScroll": True} and "session-head" in r["scrolled"]
    assert r["guard"] == [1, 0]
    assert "18 skipped" not in r["end"] and "19 skipped" in r["end"]


def test_result_names_skipped_questions():
    r = run("results")
    assert "4 skipped" in r["oneRight"] and "Nice work" not in r["oneRight"]
    assert "skipped" not in r["allRight"] and "Nice work" in r["allRight"]
    assert "Session skipped" in r["allSkipped"]


def test_a_running_test_survives_a_reload_for_its_own_account():
    r = run("resume")
    assert r["other"] == ""
    assert "question 4 of 5" in r["offer"] and "Question 4 of 5" in r["head"]
    assert not r["again"] and r["end"].startswith("5 correct unaided")
    assert r["typed"] == "Momentum test on Monday" and r["left"] == []


def test_a_reload_brings_back_sets_ticks_choices_and_a_half_typed_answer():
    r = run("reload")
    for name in ("daily", "five"):
        d = r[name]
        assert d["offer"].startswith("You left a set at question 2 of ") and d["head"].startswith("Question 2 of ")
        assert d["other"] == d["nextDay"] == d["after"] == ""
        assert d["asked"] == 1 and d["n"] == d["again"]
    assert r["homeListeners"] == 0
    assert len(r["ticks"][0]) == 2 and r["ticks"][1] == "6"
    assert r["ticksOther"] == [] and len(r["ticksNewLink"]) == 1 and r["ticksEnd"] == []
    assert len(r["ticksBack"]) == 1
    first, kept, count, level, reset, after_reset = r["prompt"]
    assert kept == first - 1 and [count, level] == ["11", "Demanding"] and reset == after_reset == first
    # Typed, another account, after the check, after typing again under a checked answer.
    assert r["half"] == ["3.1", "", "", ""]
    assert r["leftBefore"] and r["left"] == []


def test_mistake_notebook_keeps_up_with_answers_and_notes():
    r = run("notebook")
    assert "Missed 1 time" in r["before"] and "Resolved" in r["after"] and "Missed" not in r["after"]
    assert len(set(r["similar"])) == 3 and r["entries"] == 2
    assert [r["noteAtOnce"], r["noteLater"], r["noteOnLeaving"]] == ["", "sign error", "sign error, again"]
    assert r["oldest"][0] == r["oldest"][1]


def test_search_filters_come_back_from_the_address():
    r = run("search")
    assert r["before"] == r["after"] and not r["before"][1].startswith("0 ")
    assert set(r["params"]) == {"q", "subject", "theme", "difficulty", "ref"}
    assert "pick a filter" in r["unknown"][0] and r["unknown"][1] == 0
    assert r["hardest"][0].startswith("18 ") and "go up to Demanding" in r["hardest"][1]
    assert r["mark"] == ["Not tried", "✓ Correct"]
    assert not r["spec"] and r["specWithExtension"]


def test_progress_names_a_far_review_and_home_moves_the_streak():
    r = run("progress")
    assert r["none"] and "Next review in 8 days." in r["later"]
    assert r["streak"] == [1, 2]
    assert r["listeners"] == [1, 0]


def test_next_review_is_a_calendar_day():
    assert set(run("relTime").values()) == {"tomorrow"}


def test_friends_page():
    r = run("friends")
    assert r["frame"]
    assert r["headings"] == ["Requests", "Waiting on them", "Connected"]
    assert r["found"] == 1 and "Request sent" in r["added"] and r["said"].startswith("Request sent")
    assert "first 12 names" in r["twelve"]
    assert r["removable"] == 2 and r["left"] == 2
    assert r["calls"] == ["accept bo", "add al", "end zed"]
    # No Block button while the database does not know about it. Then: a declined request
    # still reads as sent, and a block asks first, is listed and can be lifted.
    assert r["noBlock"] and r["lines"][0].endswith("AcceptDeclineBlock") and "A slimeRequest sent" in r["lines"]
    heads, said, asked = r["blocked"]
    assert heads[-1] == "Blocked" and said == "A slime is blocked."
    assert asked == "Block A slime? You will not see each other any more, and A slime cannot ask again."
    assert r["blockCalls"] == ["decline eve", "block cy", "unblock cy"] and "Blocked" not in r["after"]
    assert "count the topics that are done" not in r["page"]
    assert "Perseverance is your" not in r["page"]
    assert "Filled shape: you." in r["page"]
    # A friend without a lanyard still has a page, both numbers and a way to remove them.
    assert "Math: You 0%, A slime 62%" in r["page"] and "Chemistry: You 0%, A slime 100%" in r["page"]
    assert "A slime, Math 62%" in r["chart"] and r["pageCall"] == "end zed"


def test_lanyard_waits_for_the_saved_one_and_answers_under_each_button():
    r = run("lanyard")
    assert r["locked"] and r["open"] and r["historyShut"]
    assert r["painted"] == 32
    assert r["session"] == ["May 2027", ""]
    assert r["formSays"] == "No connection." and r["dissolveSays"].startswith("Type SLIME")
    assert r["passwordSays"][1] == "Passwords need at least 6 characters."
    assert "can find this name" in r["page"] and "Friends see your goal" in r["page"]


def test_the_last_sprite_rule_works_in_postgres():
    # Postgres allows at most 255 repeats; the last file to set the rule decides.
    files = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))
    setters = [f for f in files if "profiles_sprite_check" in f.read_text(encoding="utf-8")]
    text = setters[-1].read_text(encoding="utf-8")
    rules = re.findall(r"check \(sprite = .*|char_length\(sprite\) in \(1024, 4096, 16384\)", text)
    assert rules and "{1024}" not in text and "16384" in text


def test_the_friend_search_reads_letters_without_an_accent_as_plain_ones():
    files = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))
    last = [t for t in (f.read_text(encoding="utf-8") for f in files) if "function public.search_profiles(q text)" in t][-1]
    # translate() drops a letter that has no partner, so both lists are the same length.
    old, new = re.search(r"'(\u0142[^']*)', '([a-z]+)'", last).groups()
    assert dict(zip(old, new)).items() >= dict(zip("łøđðı", "loddi")).items() and len(old) == len(new)
    assert "friend_blocks" in last
    assert all("'%s', '%s'" % pair in last for pair in [("ß", "ss"), ("æ", "ae"), ("œ", "oe"), ("þ", "th")])


def test_home_waits_for_the_account_and_then_shows_the_bars():
    r = run("waiting")
    assert "Loading your progress" in r["before"] and not r["bars"]
    assert "Loading your progress" not in r["after"] and r["streaks"] == 0 and r["next"] and not r["week"]
    assert "Saved only in this browser" in r["after"]
    assert "home-daily-wrap" in r["order"][-1], r["order"]
    # A question that left the bank is not promised: Practice cannot offer it.
    assert sum(r["upcoming"]) == 1 and r["due"] == 0


def test_adding_somebody_who_already_asked_connects_at_once():
    r = run("addBack")
    assert r["said"] == "Connected." and "Compare" in r["row"] and "Request sent" not in r["row"]


def test_a_lesson_shows_its_first_questions_and_opens_the_rest():
    r = run("lessonList")
    n = r["all"]
    assert n > 50 and r["first"] == 8 and f"of {n} attempted" in r["count"]
    assert r["order"] == ["part-practice", "part-summary", "panel finish"]
    assert r["button"] == f"Show more ({n - 8} left)"
    # what was begun stays as it was, and the keyboard goes on at the first new question
    assert r["after"] == [16, f"Show more ({n - 16} left)", True, "12"] and r["focus"]
    assert r["back"] == 16 and r["fresh"] == 8
    assert r["open"]
    assert r["halfTyped"] == [True, "3"]
