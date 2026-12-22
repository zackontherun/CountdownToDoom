"""Play whole Party games on one shared screen by pressing the real buttons.

Build first and serve dist on 127.0.0.1:8282, then:
    python3 scripts/party_check.py [quick]
Every step also checks that nothing is cut off, off screen or too small to tap.
"""
import os
import random
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = os.environ.get("PARTY_URL", "http://127.0.0.1:8282/?menu")
REPORT = Path(__file__).resolve().parents[1] / "report" / "img"
REPORT.mkdir(parents=True, exist_ok=True)
GPU = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
HEROES = ["cap", "iron", "thor", "hulk", "widow", "witch"]
NAMES = ["Zach", "Marcus", "Wei Ling", "Priya", "Aunty Magdalene", "<b>Ben</b>"]

# Everything a player could press must be on screen, big enough, and show all of its text.
LAYOUT = """() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page is wider than the screen');
  const ui = document.querySelector('.battle');
  if (!ui) return out;
  const seen = (el) => { const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && el.getClientRects().length; };
  for (const b of ui.querySelectorAll('.b-top button, .b-command button, .b-targets button, .b-crew button, .b-over button')) {
    if (!seen(b) || b.closest('.b-end')) continue;
    const r = b.getBoundingClientRect();
    const name = (b.dataset.p || '') + ' ' + b.innerText.replace(/\\s+/g, ' ').slice(0, 30);
    const scrolls = b.closest('.b-sheet');
    if (!scrolls && (r.bottom > innerHeight + 1 || r.top < -1 || r.left < -1 || r.right > innerWidth + 1)) out.push('off screen: ' + name + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round));
    // Six faces across a 320-pixel phone can't all be 34 wide. 24 is the accessibility minimum.
    if (!b.disabled && Math.min(r.width, r.height) < (b.dataset.p === 'card' ? 24 : 34)) out.push('too small to tap: ' + name + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    if (b.matches('.b-move, .b-jump, .b-option, .b-plan') && b.scrollHeight > b.clientHeight + 2) out.push('text cut off: ' + name + ' ' + b.scrollHeight + '>' + b.clientHeight);
  }
  const deck = ui.querySelector('.b-command');
  if (deck && seen(deck) && deck.scrollHeight > deck.clientHeight + 2) out.push('moves overflow ' + deck.scrollHeight + '>' + deck.clientHeight);
  return out;
}"""
STATE = """() => { const s = __ctd.party.state; return s && { phase: s.phase, stage: s.stage, turn: s.turn, ap: s.ap, roll: !!s.roll,
  event: s.event && s.event.id, together: !!s.together, winner: s.winner, busy: __ctd.party.busy, ring: !!__ctd.party.arena.ringing,
  boss: s.boss, clock: s.clock, limit: s.limit, levels: s.players.map((p) => p.level), log: s.log.length } }"""


def play(browser, n, size, seed, speed="instant", level="casual", shots=False):
    rng = random.Random(seed)
    w, h = size
    ctx = browser.new_context(viewport={"width": w, "height": h}, is_mobile=w < 900, has_touch=True, reduced_motion="no-preference")
    page = ctx.new_page()
    page.set_default_timeout(15000)
    errors, layout = [], set()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "warning" and "scene was cut short" in m.text and errors.append(m.text))
    page.goto(URL)
    page.evaluate("s => __ctd.setSpeed(s)", speed)
    page.click("[data-t=party]")
    page.wait_for_selector(".r-card")
    picked = HEROES[:]
    rng.shuffle(picked)
    picked = picked[:n]
    for hero in HEROES:
        on = page.get_attribute(f".r-pick[data-id={hero}]", "aria-pressed") == "true"
        if on != (hero in picked):
            page.click(f".r-pick[data-id={hero}]")
    for i, hero in enumerate([x for x in HEROES if x in picked]):
        page.fill(f"input[data-seat={hero}]", NAMES[i])
    page.click(f"[data-level={level}]")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "team page too wide"
    page.click("[data-p=start]")
    page.wait_for_selector(".battle")
    counts = {}
    shot = set()
    for _ in range(900):
        page.wait_for_function("() => { const p = __ctd.party; return p.state && !p.busy }")
        s = page.evaluate(STATE)
        for problem in page.evaluate(LAYOUT):
            layout.add(problem)
        key = "end" if s["phase"] == "end" else "ring" if s["together"] else "event" if s["event"] else "roll" if s["roll"] else f"{s['phase']}{s['stage']}"
        if shots and key not in shot:
            shot.add(key)
            page.wait_for_timeout(500)
            page.screenshot(path=str(REPORT / f"party-{n}p-{w}x{h}-{key}.jpg"), type="jpeg", quality=80)
        if s["phase"] == "end":
            break

        def press(selector):
            found = page.locator(selector + ":visible:not([disabled])")
            c = found.count()
            if not c:
                return False
            what = found.nth(rng.randrange(c))
            counts[what.get_attribute("data-p")] = counts.get(what.get_attribute("data-p"), 0) + 1
            what.click()
            return True

        if s["together"]:
            if not s["ring"]:
                assert press("[data-p=ready]"), "nobody can start the ring"
                page.wait_for_function("() => __ctd.party.arena.ringing")
            before = page.evaluate("() => __ctd.party.state.together.rolls.length")
            # tap somewhere near the moment it closes
            aim = 1 + rng.choice([0, 0, 0.03, 0.08, 0.3])
            page.evaluate(
                """(aim) => new Promise((done) => { const a = __ctd.party.arena; const go = () => {
                  if (!a.ringing) return done();
                  if (a.size(performance.now()) <= aim) { document.querySelector('.b-together').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); return done(); }
                  requestAnimationFrame(go); }; go(); })""",
                aim,
            )
            page.wait_for_function(
                "(b) => { const s = __ctd.party.state; return !__ctd.party.busy && (!s.together || s.together.rolls.length !== b) }", arg=before
            )
            counts["ring"] = counts.get("ring", 0) + 1
        elif s["event"]:
            assert press(".b-sheet [data-p=vote]"), f"no way to answer {s['event']}"
        elif s["roll"]:
            if not (rng.random() < 0.6 and press("[data-p=jump]")):
                assert press("[data-p=land]"), "can't land the roll"
        else:
            if rng.random() < 0.15:
                press(".b-targets [data-p=aim]")
            if rng.random() < 0.5 and press("[data-p=free]"):
                continue
            ready = s["stage"] == 3 and page.locator("[data-p=push]:not([disabled])").count()
            if ready and (s["boss"] <= 5 + 3 * n or s["limit"] - s["clock"] <= 3) and press("[data-p=push]"):
                continue
            order = ["ultimate", "power", "combo", "attack", "attack", "block"]
            if rng.random() < 0.25:
                rng.shuffle(order)
            for move in order:
                if press(f".b-moves [data-p={move}]"):
                    if move == "combo":
                        page.wait_for_selector("[data-p=pair]")
                        for problem in page.evaluate(LAYOUT):
                            layout.add(problem)
                        press("[data-p=pair]")
                    break
            else:
                assert press("[data-p=push]"), "no move is possible"
        assert not errors, errors
    assert s["phase"] == "end", "the game never ended"
    page.wait_for_selector(".b-end h1")
    assert page.locator(".e-awards li").count() == n
    assert page.locator(".e-awards b b").count() == 0, "a name was treated as HTML"
    again = page.locator("[data-p=again]")
    box = again.bounding_box()
    assert box and box["y"] + box["height"] <= h + 1, "rematch is off screen"
    page.click("[data-p=credits]")
    page.wait_for_selector(".post-scene")
    page.click(".post-scene [data-m=close]")
    again.click()
    page.wait_for_function("() => { const p = __ctd.party; return p.state && p.state.phase === 'engines' && p.state.turn === 0 && !p.busy }")
    assert not errors, errors
    ctx.close()
    print(f"PASS {n} players {w}x{h} {level}: {s['winner']} after {s['turn'] + 1} turns, forms {s['levels']}, {counts}", flush=True)
    return layout


def main():
    quick = "quick" in sys.argv
    sizes = [(390, 664), (360, 640), (375, 553), (440, 790), (820, 1180), (1280, 800), (844, 390), (320, 568)]
    problems = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=GPU)
        jobs = [(n, sizes[(n + k) % len(sizes)], 100 * k + n) for k in range(1 if quick else 3) for n in range(2, 7)]
        for n, size, seed in jobs:
            for x in play(browser, n, size, seed, level=["casual", "standard", "legendary"][seed % 3], shots=seed < 100):
                problems.setdefault(x, f"{n}p {size}")
        browser.close()
    for x, where in sorted(problems.items()):
        print("LAYOUT", where, x)
    if problems:
        sys.exit(1)
    print("PASS every button on screen, tappable and readable")


if __name__ == "__main__":
    main()
