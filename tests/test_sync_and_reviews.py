"""Progress on the account, and the review rules.

tests/sync_harness.mjs plays two devices, slow lines, failed requests and
reloads against docs/store.js and docs/account.js. tests/review_harness.mjs
moves the clock over docs/store.js. Skipped if node is missing.

Run:  python -m pytest tests/test_sync_and_reviews.py
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")


def play(harness, scenario):
    out = subprocess.run(["node", f"tests/{harness}_harness.mjs"], input=scenario,
                         capture_output=True, text=True, encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-800:]
    return json.loads(out.stdout)


LOAD = "Your progress could not be loaded yet. Trying again."
SAVE = "Not saved to your account yet. Trying again."


def test_drawing_a_page_never_changes_the_account():
    # [answers on the account, answers shown, finished lessons]
    for page, got in play("sync", "draw_on_new_device").items():
        assert got == [60, 60, 1], page
    for page, got in play("sync", "draw_on_older_copy").items():
        assert got == [60, 60], page
    assert play("sync", "open_tab_draws_after_phone") == 28


def test_opened_topics_still_travel_with_the_account():
    assert play("sync", "visits_travel") is True


def test_a_failed_first_read_is_not_an_empty_account():
    r = play("sync", "failed_first_read")
    assert [r[k]["gained"] for k in ("map", "answer", "signout")] == [0, 1, 0]
    assert all(x["told"] == LOAD and x["after"] == "" for x in r.values())
    assert r["signout"]["flushed"] is False


def test_work_before_a_slow_read_is_added_to_the_account():
    r = play("sync", "slow_first_read")
    assert r == {"account": 22, "phone": 22, "lessons": [True, True], "early": False}
    r = play("sync", "read_that_never_comes")
    assert r == {"told": LOAD, "phone": 20, "account": 20}


def test_early_work_survives_a_reload_and_is_added_once():
    assert play("sync", "reload_before_the_read_worked") == {"account": 23, "device": 23}


def test_a_failed_save_is_told_and_sent_again():
    r = play("sync", "failed_write_is_sent_again")
    assert r == {"during": [30, SAVE], "back": [33, ""], "after500": [34, ""]}
    assert play("sync", "retry_does_not_erase_newer_work") == 39


def test_a_failed_save_is_added_to_an_account_that_is_newer():
    # [answers on the account, note about saving, what Sign out was told]
    for how, got in play("sync", "lost_answer_then_other_device").items():
        assert got == [31, "", True if how == "signout" else None], how
    for how, got in play("sync", "failed_save_then_other_device").items():
        assert got == [53, "", True if how == "signout" else None], how
    assert play("sync", "slow_older_save_arrives_late") == 16
    assert play("sync", "first_save_of_two") == [5, ""]


def test_a_copy_stamped_by_a_visit_does_not_count_as_newer():
    # The copy on this device was written by the site before 24 December.
    r = play("sync", "copy_stamped_by_a_visit")
    assert r["empty"] == [60, 60] and r["older"] == [60, 60]
    # Real work that the account does not have is added to it.
    assert r["real work"] == [61, 61]


def test_a_second_tab_that_only_looks_keeps_the_work_of_the_first():
    r = play("sync", "second_tab_only_looks")
    assert r == {"map/all": [11, 11, False, "all"], "topic/m-5-2": [11, 11, True, ""],
                 "mistakes": [11, 11, False, ""]}


def test_friends_get_new_numbers_only_with_a_save():
    assert play("sync", "share_goes_with_a_save") == [0, 1]


def test_declining_and_blocking_with_the_old_and_the_new_database():
    r = play("sync", "decline_and_block")
    # Before the SQL file: no list of blocked people, and Decline deletes as it always did.
    assert r["before"] == [None, "done", ["accepted"]]
    # After it the request stays, declined. A block ends the friendship and can be lifted.
    assert r["after"] == [[], "done", ["declined", "accepted"], "done", 1, 1,
                          "This person is no longer on your list.", "done", 0]


def test_the_chart_counts_finished_topics_like_home():
    # One wrong answer in every chemistry topic is 0%, all of them done is 100%.
    assert play("sync", "chart_counts_finished_topics") == [0, True, 1, 0, True]


def test_a_lanyard_that_was_not_saved_says_so():
    assert play("sync", "lanyard_without_a_line") == "Your lanyard is not saved yet. Stay on this page and try again."


def test_google_name_fills_an_empty_lanyard():
    # Saved name, the same name read back, a name already chosen, and a cleared card.
    assert play("sync", "google_name_fills_an_empty_lanyard") == ["Mia Chen", "Mia Chen", "SirBlob", "", None]


def test_two_devices_that_both_answered_keep_every_answer():
    # 30 answers, 8 more on the phone and one on the laptop that stayed open:
    # on the account, on the laptop, on the phone when it is looked at again, the day's count
    assert play("sync", "both_saved") == [39, 39, 39, 39]
    # Six on a phone without a line, one on the laptop, and what else each did.
    assert play("sync", "offline_then_reloaded") == [37, True, 4, 3, ["Laptop", "Phone"], False]
    assert play("sync", "sign_out_with_a_late_save") == [True, 15, False]


def test_two_tabs_that_both_answer_keep_every_answer():
    # [answers the second tab heard of, in the browser, on the account, still to be sent]
    assert play("sync", "two_tabs_answer") == {
        "guest": [6, 10, 0, True], "guest, no word": [0, 10, 0, True],
        "account": [6, 0, 10, False], "account, no word": [0, 0, 10, False]}
    assert play("sync", "old_tab_writes_over") == {"browser": 6, "account": 6}


def test_a_reset_an_import_and_a_pour_hold_on_every_device():
    # [account right after it, at the end, first device, second device, old lessons]
    # Afterwards the phone answers three (none when it was only opened), the laptop one.
    r = play("sync", "a_wish_on_one_of_two")
    assert len(r) == 9
    for how, got in r.items():
        left = 0 if how.startswith("reset") else 1
        end = left + (1 if "week" in how else 4)
        assert got == [left, end, end, end, 0], how


def test_a_clock_that_is_a_day_off_loses_nothing():
    # [all answers, after a reset on the laptop and two on the phone, after a reset there and three here]
    assert play("sync", "wrong_clocks") == {"1": [14, 2, 3], "-1": [14, 2, 3]}


def test_the_rules_of_joining():
    assert play("sync", "join_rules") == {"order": 0, "again": 0, "three": 0, "lower": 0, "twice": 0, "lost": 0}
    assert play("sync", "join_entries") == {
        "right": [True, True, True], "x": {"visited": 5, "confidence": 2, "confidenceAt": 20},
        "y": {"lessonDone": 7, "kept": 4}, "settings": {"lastMap": "math", "dailyDone": "2026-12-24"},
        "ratings": {"l": 2, "m": 1}, "note": ["mine", "misread"], "resolved": True, "tests": ["a2", "a1"], "last": "y"}
    assert play("sync", "last_choice_with_a_slow_clock") == [5, 3, "second", 5]
    # Right, right, wrong on two devices: the plan starts again, on both.
    assert play("sync", "same_question_on_both") == [0, 1, True, True, True]


def test_joining_past_the_limit_counts_nothing_twice():
    r = play("sync", "join_past_the_limit")
    assert r["kept"] == 3000 and r["days"] == [4000, 4000, 4000]
    assert len(set(r["recent"])) == 1 and r["fast"]


def test_stored_session_opens_the_account_at_once():
    r = play("sync", "stored_session_opens_the_account_at_once")
    assert r["same"] == {"shown": ["account", 16], "gained": 1, "draws": 1, "guest": r["same"]["guest"]}
    assert r["older"]["shown"] == ["account", 12] and r["older"]["gained"] == 1


def test_no_user_and_still_none_leaves_the_page_alone():
    assert play("sync", "no_user_and_still_none") == {"guest": 1, "signedOut": 1, "ledger": "browser"}


def test_sign_out_takes_the_copy_along_only_when_saved():
    # [everything saved, copy still in the browser], with a second tab open
    r = play("sync", "copy_after_sign_out")
    assert r == {"saved": [True, False], "failed": [False, True], "ended": [True, True]}


def test_sign_out_keeps_what_another_tab_has_not_sent():
    # [copy still in the browser, answers on the account, answers after signing in again]
    r = play("sync", "sign_out_beside_unsent_work")
    assert r.pop("answers meanwhile") == [True, 8, 8]
    assert len(r) == 4
    for how, got in r.items():
        assert got == [False, 8, 8], how


def test_half_a_character_never_stops_the_saving():
    assert play("sync", "half_a_letter") == {
        "cut": 239, "account": 5, "sent": ["ok \U0001d465 ", " ab"], "note": ""}


def test_an_account_stamped_by_a_visit_does_not_beat_unsent_work():
    # [answers on the account, answers on the phone, rating given on the laptop]
    r = play("sync", "account_stamped_by_a_visit")
    assert r == {"phone looked later": [25, 25, 0], "phone did not": [25, 25, 0],
                 "laptop opened first": [25, 25, 0], "laptop rated": [20, 20, 4]}


def test_a_confirmed_choice_wins_over_a_clock_that_is_ahead():
    r = play("sync", "chosen_beside_a_fast_clock")
    assert r["import"] == [1, 1, "", ""] and r["reset"] == [0, 0, "", ""]
    assert r["pour"] == [3, 3, "poured", ""]
    # Sent a day later, only the clocks can tell what came first: nothing is lost.
    assert r["import, then a day offline"][:2] == [8, 8]


def test_a_choice_survives_a_reload_before_it_was_sent():
    r = play("sync", "chosen_then_reloaded")
    # Answers on the account, on the page, the note in the copy, the note on the
    # account, and the answers after two more on the other device.
    assert r["import"] == [1, 1, False, False, 3] and r["reset"] == [0, 0, False, False, 2]
    assert r["pour"] == [3, 3, False, False, 5]
    assert r["reset, one answer before the read"] == [1, 1, False, False, 3]
    assert r["reset, a day later"][:2] == [7, 7]
    assert r["reset, answer lost"] == [0, 0, False, False, 2]


def test_a_device_whose_clock_is_behind_still_saves():
    assert play("sync", "slow_clock") == 9


def test_a_long_history_gets_the_time_it_needs():
    assert play("sync", "long_history_on_a_slow_line") == [3000, ""]


def test_pour_says_whether_it_was_saved():
    r = play("sync", "pour")
    assert r["refused"] == ["Poured here, but not saved to your account yet. Trying again.", 12]
    assert r["later"] == 3 and "nothing was changed" in r["blind"]


def test_a_visit_alone_is_no_work():
    assert play("sync", "only_visited") == {"visited": [False, True], "confident": True}


def test_friend_requests():
    r = play("sync", "friends")
    assert r["sent"] is False and r["mutual"] is True and r["rows"] == 1
    assert r["list"] == ["accepted"]
    assert r["takenBack"] == "This request was taken back."
    assert r["grit0"] == [0.5, 1, True] and r["grit60"] == [0.5, 0, True]


def test_full_storage_is_reported_once():
    assert play("sync", "full_storage") == [1, 0]


def test_todays_five():
    r = play("review", "todays_five")
    assert r == {"empty": [0, False], "first": True, "joins": True, "similarGone": True,
                 "after": True, "finished": [0, True], "most": True, "nextDay": True}


def test_right_again_on_the_same_day_does_not_move_the_plan():
    r = play("review", "same_day_and_due_days")
    assert r == {"fourTimes": 1, "dueDays": [1, 3, 8, 22], "afterWrong": 1}


def test_due_is_a_calendar_day():
    r = play("review", "clock_change_and_flight")
    # [offered by Practice, day it stands under on Progress]
    assert r == {"2027-11-01": [0, 1], "2027-11-02": [1, 0], "tokyo": [4, 4]}


def test_no_stage_falls_when_old_answers_are_dropped():
    r = play("review", "stages_past_the_limit")
    assert r == {"kept": 3000, "fell": 0, "first": "retained", "reopened": "retained"}
