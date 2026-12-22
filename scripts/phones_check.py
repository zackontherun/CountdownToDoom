"""Play whole Party games across separate phones by pressing the real buttons on each one.

Build first, serve dist on 127.0.0.1:8282, and run a PeerServer on :9000, a STUN server on :3478 and
an MQTT broker on :9300 (nothing about the network or the game is faked). Then:
    python3 scripts/phones_check.py [2 3 4 5 6] [relay] [slow]

Every phone must hold the same position after every move. Along the way phones are refreshed, closed
and replaced, votes must stay secret, and combos must be agreed to.
"""
import json
import os
import random
import struct
import sys
import time
from pathlib import Path

from playwright.sync_api import TimeoutError as Late
from playwright.sync_api import sync_playwright

from party_check import LAYOUT

BASE = os.environ.get("ROOM_URL", "http://127.0.0.1:8282/?menu")
REPORT = Path(__file__).resolve().parents[1] / "report" / "img"
REPORT.mkdir(parents=True, exist_ok=True)
SIZES = [(390, 664), (375, 553), (440, 790), (820, 1180), (320, 568), (1280, 800)]
NAMES = ["Zach", "<b>Ben</b>", "Wei Ling", "Priya", "Aunty Magdalene", "Marcus"]
# The picture has its own checks. Six live 3D views would only slow this one down.
FLAT = """HTMLCanvasElement.prototype.getContext = ((g) => function (k, ...a) {
  return /webgl/.test(k) ? null : g.call(this, k, ...a) })(HTMLCanvasElement.prototype.getContext);"""
# The free browser build has no MP3 decoder, so give it a second of silence it can play instead.
WAV = b"RIFF" + struct.pack("<I", 36 + 8000) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 8000, 8000, 1, 8) + b"data" + struct.pack("<I", 8000) + b"\x80" * 8000
STATE = "() => { const p = window.__ctd?.party; return p?.state && !p.busy ? JSON.stringify(p.state) : '' }"


class Room:
    def __init__(self, browser, n, peer, seed, level, slow=None):
        self.browser, self.n, self.rng, self.level = browser, n, random.Random(seed), level
        self.slow = slow  # this phone watches every scene at full length while the others race ahead
        self.url = f"{BASE}&peer={peer}"
        self.pages, self.errors, self.count = [], [], {}
        self.seen = set()
        self.layout = {}

    def phone(self, i, url=None):
        w, h = SIZES[i % len(SIZES)]
        ctx = self.browser.new_context(viewport={"width": w, "height": h}, is_mobile=w < 900, has_touch=True)
        ctx.route("**/theme.mp3*", lambda r: r.fulfill(body=WAV, content_type="audio/wav"))
        page = ctx.new_page()
        page.set_default_timeout(30000)
        page.on("pageerror", lambda e: self.errors.append(f"phone {i}: {e}"))
        page.on("console", lambda m: m.type == "warning" and "scene was cut short" in m.text and self.errors.append(m.text))
        page.add_init_script(FLAT)
        page.goto(url or self.url)
        page.wait_for_function("window.__ctd")
        page.evaluate("(v) => __ctd.setSpeed(v)", "normal" if i == self.slow else "instant")
        return page

    def reload(self, i):
        page = self.pages[i]
        page.reload()
        page.wait_for_function("window.__ctd")
        page.evaluate("(v) => __ctd.setSpeed(v)", "normal" if i == self.slow else "instant")

    # ------------------------------------------------------------ the lobby
    def gather(self):
        host = self.phone(0)
        self.pages.append(host)
        host.click("[data-t=phones]")
        host.fill("#nickname", NAMES[0])
        host.click("[data-p=host]")
        host.wait_for_selector(".room-number")
        self.code = host.inner_text(".room-number")
        assert len(self.code) == 6
        assert host.locator(".qr svg").count() == 1, "the host has no QR code"
        assert host.locator("[data-p=begin]").is_disabled(), "can start alone"
        link = host.evaluate("() => { const u = new URL(location.href); return u.origin + u.pathname + u.search }") + "#join=" + self.code
        for i in range(1, self.n):
            by_link = i % 2 == 1
            page = self.phone(i, link if by_link else None)
            self.pages.append(page)
            if by_link:
                assert page.input_value("#room-code") == self.code, "the link lost the code"
            else:
                page.click("[data-t=phones]")
                page.fill("#room-code", self.code.lower())
            page.fill("#nickname", NAMES[i])
            page.click("[data-p=join]")
            page.wait_for_selector(".room-number")
            assert page.locator("[data-p=begin]").count() == 0, "a guest can start the game"
        host.wait_for_function("n => document.querySelectorAll('.room-list > div').length === n", arg=self.n)
        assert host.locator(".room-list b b").count() == 0, "a name was treated as HTML"
        guest = self.pages[1]
        if self.n < 6:
            guest.click(".room-pick summary")
            guest.click(".room-pick button:not([disabled]) >> nth=-1")
            host.wait_for_selector('.room-list small:has-text("Scarlet Witch")')
        host.click(f"[data-level={self.level}]")
        guest.wait_for_selector(f'main p:has-text("{self.level.title()} game")')
        for i, page in enumerate(self.pages):
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"lobby too wide on phone {i}"
        host.screenshot(path=str(REPORT / f"room-{self.n}-lobby.jpg"), type="jpeg", quality=80)
        host.click("[data-p=begin]")
        for page in self.pages:
            page.wait_for_selector(".battle")
        self.agree()
        # Only the host's phone plays the soundtrack.
        playing = [p.evaluate("() => { const a = document.querySelector('audio'); return !!a && !a.paused }") for p in self.pages]
        assert playing == [True] + [False] * (self.n - 1), f"who's playing music: {playing}"
        print(f"  {self.n} phones in room {self.code}, music on the host's only", flush=True)

    # ------------------------------------------------------------ one position everywhere
    def agree(self, among=None):
        pages = [p for i, p in enumerate(self.pages) if p and i != self.slow and (among is None or i in among)]
        laggard = self.pages[self.slow] if self.slow is not None else None
        end = time.time() + 60
        while time.time() < end:
            got = [p.evaluate(STATE) for p in pages]
            if got[0] and all(g == got[0] for g in got):
                s = json.loads(got[0])
                # Leave the slow phone behind until it has something to do. Then it has to have caught up.
                needed = s["event"] or s["together"] or s["phase"] == "end" or s["turn"] % self.n == self.slow
                if not (laggard and needed) or laggard.evaluate(STATE) == got[0]:
                    self.state = s
                    return s
            time.sleep(0.04)
        brief = [g and {k: json.loads(g)[k] for k in ("turn", "ap", "phase", "stage")} for g in got]
        raise AssertionError(f"the phones never agreed: {brief}")

    def moved(self, before):
        """Wait until the game has gone on from this position."""
        old = json.dumps(before)
        end = time.time() + 45
        while time.time() < end:
            now = self.agree()
            if json.dumps(now) != old:
                return now
            time.sleep(0.04)
        raise AssertionError(f"nothing happened after {self.last}")

    def press(self, i, selector, note=None):
        page = self.pages[i]
        found = page.locator(selector + ":visible:not([disabled])")
        c = found.count()
        if not c:
            return False
        what = found.nth(self.rng.randrange(c))
        key = note or what.get_attribute("data-p")
        self.count[key] = self.count.get(key, 0) + 1
        self.last = f"phone {i} {selector}"
        try:
            what.click(timeout=4000)
        except Late:
            pass  # the host's clock or a friend got there first
        return True

    # ------------------------------------------------------------ a game
    def step(self):
        s = self.state
        n = self.n
        lead = s["turn"] % n
        here = [i for i, p in enumerate(self.pages) if p]
        table = self.pages[0].evaluate("() => { const r = __ctd.party.room; return { ask: r.table.ask, online: r.table.seats.map((x) => x.online) } }")
        if s["together"]:
            who = s["together"]["order"][len(s["together"]["rolls"])] if "order" in s["together"] else None
            by = self.pages[0].evaluate("() => { const t = __ctd.party.state.together; return document.querySelector('.g-line .now')?.dataset.join }")
            by = int(by if by is not None else who)
            page = self.pages[by]
            if not page:
                return self.moved(s)  # the host fills in
            page.wait_for_function("() => __ctd.party.arena.ringing || __ctd.party.state.together === null")
            aim = 1 + self.rng.choice([0, 0.02, 0.1, 0.3])
            page.evaluate(
                """(aim) => new Promise((done) => { const a = __ctd.party.arena; const go = () => {
                  if (!a.ringing) return done();
                  if (a.size(performance.now()) <= aim) { document.querySelector('.b-together').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); return done(); }
                  requestAnimationFrame(go); }; go(); })""",
                aim,
            )
            self.last = f"ring on phone {by}"
            self.count["ring"] = self.count.get("ring", 0) + 1
            return self.moved(s)
        if s["event"]:
            return self.vote(s, lead, here)
        if s["roll"]:
            helpers = [i for i in here if i != self.slow and self.pages[i].locator("[data-p=jump]:visible:not([disabled])").count()]
            self.rng.shuffle(helpers)
            if len(helpers) > 1 and self.rng.random() < 0.3:
                # two friends tap in the same instant
                a, b = helpers[:2]
                was = len(s["roll"]["jumps"])
                self.press(a, "[data-p=jump]")
                self.press(b, "[data-p=jump]")
                end = time.time() + 30
                while time.time() < end:
                    s = self.agree()
                    if not s["roll"] or len(s["roll"]["jumps"]) >= was + 2:
                        return
                raise AssertionError("two jump-ins at once didn't both count")
            if helpers and self.rng.random() < 0.6 and self.press(helpers[0], "[data-p=jump]"):
                return self.moved(s)
            boss = lead if table["online"][lead] else 0
            if not self.press(boss, "[data-p=land]"):
                pass  # the active player may still be able to jump in themselves; the host's clock will land it
            return self.moved(s)
        boss = lead if table["online"][lead] else 0
        page = self.pages[boss]
        for i in here:
            if i == self.slow and i != boss:
                continue  # still watching an earlier turn
            shown = self.pages[i].locator(".b-moves:visible").count()
            assert shown == (1 if i == boss else 0), f"phone {i} {'has' if shown else 'lacks'} the moves on seat {lead}'s turn"
        others = [i for i in here if i not in (lead, self.slow)]  # a phone mid-scene can't tap yet
        # (not while the host's phone is playing for someone who's gone: that doesn't wait)
        if others and table["online"][lead] and self.rng.random() < 0.2:
            self.point(s, boss, self.rng.choice(others))
        if self.rng.random() < 0.6:
            for i in others:
                if self.press(i, "[data-p=free]"):
                    return self.moved(s)
        if s["stage"] == 3 and page.locator("[data-p=push]:not([disabled])").count() and (
            s["boss"] <= 5 + 3 * n or s["limit"] - s["clock"] <= 3
        ):
            self.press(boss, "[data-p=push]")
            return self.moved(s)
        order = ["ultimate", "power", "combo", "attack", "attack", "block"]
        if self.rng.random() < 0.3:
            self.rng.shuffle(order)
        for move in order:
            if move == "combo":
                if page.locator(".b-moves [data-p=combo]:not([disabled])").count() and self.combo(s, boss):
                    return
            elif self.press(boss, f".b-moves [data-p={move}]"):
                return self.moved(s)
        assert self.press(boss, "[data-p=push]"), "no move is possible"
        return self.moved(s)

    def point(self, s, boss, i):
        """Pointing at a target shows on the active phone and changes nothing."""
        target = self.pages[i].locator(".b-targets [data-p=aim]:visible:not([disabled])")
        if not target.count():
            return
        before = json.dumps(s)
        t = target.nth(self.rng.randrange(target.count()))
        at = t.get_attribute("data-at")
        t.click()
        self.pages[boss].wait_for_function("(at) => __ctd.party.room.table.seats.some((x) => String(x.mark) === at)", arg=at)
        self.count["point"] = self.count.get("point", 0) + 1
        shout = self.pages[i].locator("[data-p=call]:visible")
        if shout.count():
            shout.nth(self.rng.randrange(shout.count())).click()
            self.pages[boss].wait_for_selector(".b-mate q")
            self.count["shout"] = self.count.get("shout", 0) + 1
        assert json.dumps(self.agree()) == before, "pointing or shouting changed the game"

    def combo(self, s, boss):
        page = self.pages[boss]
        page.click(".b-moves [data-p=combo]")
        page.wait_for_selector("[data-p=pair]")
        pick = page.locator("[data-p=pair]:not([disabled])")
        b = pick.nth(self.rng.randrange(pick.count()))
        w = int(b.get_attribute("data-with"))
        b.click()
        self.last = f"combo {boss}+{w}"
        partner = self.pages[w]
        if not partner:
            self.moved(s)
            return True
        # The partner is asked on their own phone, and everyone else waits.
        partner.wait_for_selector("[data-p=answer]")
        if s["turn"] % self.n == boss:
            page.wait_for_selector("[data-p=cancel-ask]")
        roll = self.rng.random()
        if roll < 0.15:
            page.click("[data-p=cancel-ask]")
            partner.wait_for_selector("[data-p=answer]", state="detached")
            page.wait_for_selector(".b-moves")
            self.count["cancel"] = self.count.get("cancel", 0) + 1
            return False
        if roll < 0.3:
            partner.click('[data-p=answer][data-yes=""]')
            page.wait_for_selector(".b-moves")
            self.count["no thanks"] = self.count.get("no thanks", 0) + 1
            return False
        partner.click('[data-p=answer][data-yes="1"]')
        self.count["combo"] = self.count.get("combo", 0) + 1
        self.moved(s)
        return True

    def vote(self, s, lead, here):
        kind = s["event"]["id"]
        order = here[:]
        self.rng.shuffle(order)
        first = True
        for i in order:
            page = self.pages[i]
            try:
                page.wait_for_function("() => !__ctd.party.room.pending", timeout=15000)
            except Late:
                pass
            now = page.evaluate(STATE)
            if now and json.loads(now)["event"] is None:
                break
            buttons = page.locator(".b-sheet [data-p=vote]:visible:not([disabled])")
            c = buttons.count()
            if not c:
                continue
            k = self.rng.randrange(c)
            if c > 1 and buttons.nth(0).get_attribute("class") and "brave" in buttons.nth(0).get_attribute("class"):
                k = 0 if self.rng.random() < 0.35 else 1  # not everyone steps up
            try:
                buttons.nth(k).click(timeout=4000)
            except Late:
                break  # the votes were counted without this one
            self.last = f"phone {i} votes on {kind}"
            self.count["vote"] = self.count.get("vote", 0) + 1
            if first and len(here) > 1:
                # The others are told that this phone has voted, never what for.
                first = False
                for j in here:
                    if j in (0, i):
                        continue
                    end = time.time() + 6
                    while time.time() < end:
                        q = self.pages[j].evaluate("(i) => { const r = __ctd.party.room; return { event: !!__ctd.party.state?.event, seat: r.table.seats[i] } }", i)
                        if not q["event"] or q["seat"].get("voted"):
                            break
                        time.sleep(0.03)
                    assert "vote" not in q["seat"], "a secret vote reached another phone"
        # Phones without a say (or a closed one) mustn't hold the others up.
        return self.moved(s)

    def play(self, disturb):
        """`disturb` maps a step number to something that goes wrong then."""
        for k in range(700):
            s = self.agree()
            for i, page in enumerate(self.pages):
                if page:
                    for x in page.evaluate(LAYOUT):
                        self.layout.setdefault(x, f"phone {i} of {self.n} {SIZES[i % len(SIZES)]}")
            key = "end" if s["phase"] == "end" else "ring" if s["together"] else "event" if s["event"] else "roll" if s["roll"] else f"{s['phase']}{s['stage']}"
            if key not in self.seen and self.n in (3, 6):
                self.seen.add(key)
                for i in (0, 1):
                    if self.pages[i]:
                        self.pages[i].screenshot(path=str(REPORT / f"room-{self.n}-{key}-{i}.jpg"), type="jpeg", quality=80)
            if s["phase"] == "end":
                break
            if k in disturb:
                disturb[k](self)
                self.agree()
            self.step()
            assert not self.errors, self.errors
        s = self.state
        assert s["phase"] == "end", "the game never ended"
        live = [p for p in self.pages if p]
        for p in live:
            p.wait_for_selector(".b-end h1")
        heads = {p.inner_text(".b-end h1") for p in live}
        awards = {p.inner_text(".e-awards") for p in live}
        assert len(heads) == 1 and len(awards) == 1, "phones show different results"
        assert live[0].locator(".e-awards li").count() == self.n
        return s

    def rematch(self):
        host = self.pages[0]
        old = self.state["seed"]
        if None in self.pages:
            # Someone's gone home. Change the team and go again without them.
            gone = self.pages.index(None)
            assert host.locator("[data-p=begin]").is_disabled()
            host.click("[data-p=lobby]")
            host.click(f"[data-p=drop][data-index='{gone}']")
        host.click("[data-p=begin]:not([disabled])")
        for p in self.pages:
            if p:
                p.wait_for_function("(old) => { const p = __ctd.party; return p.state && p.state.seed !== old && p.state.phase === 'engines' && !p.busy }", arg=old)
        self.agree()

    def close(self):
        for p in self.pages:
            if p:
                p.context.close()


# ---------------------------------------------------------------- things that go wrong
def refresh_guest(room):
    seat = room.pages[1].evaluate("__ctd.party.room.me")
    room.reload(1)
    room.pages[1].wait_for_selector(".battle")
    room.pages[1].wait_for_function("() => __ctd.party.room?.status === 'live'")
    assert room.pages[1].evaluate("__ctd.party.room.me") == seat, "came back in the wrong seat"
    print("  a guest refreshed and got their seat back", flush=True)


def refresh_host(room):
    steps = "() => __ctd.party.room.table.steps"
    before = room.pages[0].evaluate(steps)
    room.reload(0)
    room.pages[0].wait_for_selector(".battle")
    for p in room.pages:
        if p:
            p.wait_for_function("() => __ctd.party.room?.status === 'live'", timeout=60000)
    end = time.time() + 60
    while time.time() < end:
        if room.pages[0].evaluate("() => __ctd.party.room.table.seats.every((s) => s.online)") or None in room.pages:
            break
        time.sleep(0.1)
    room.agree()
    after = room.pages[0].evaluate(steps)
    assert after[: len(before)] == before, "the game lost its place while the host was away"
    print("  the host refreshed and the room carried on", flush=True)


def lose_a_phone(room):
    """The last phone is gone for good. The host's phone plays for them until someone takes over."""
    i = room.n - 1
    room.pages[i].context.close()
    room.pages[i] = None
    room.pages[0].wait_for_function("(i) => !__ctd.party.room.table.seats[i].online", arg=i, timeout=45000)
    print("  a phone died", flush=True)


def take_over(room):
    i = room.n - 1
    link = room.pages[1].evaluate("() => { const u = new URL(location.href); return u.origin + u.pathname + u.search }") + "#join=" + room.code
    page = room.phone(i, link)
    page.fill("#nickname", "Late Larry")
    page.click("[data-p=join]")
    page.wait_for_selector("[data-p=takeover]")
    page.click("[data-p=takeover]")
    page.wait_for_selector(".battle")
    assert page.evaluate("__ctd.party.room.me") == i
    room.pages[i] = page
    room.pages[0].wait_for_function("(i) => __ctd.party.room.table.seats[i].online", arg=i)
    print("  a new phone took over their hero", flush=True)


def turned_away(room):
    """Nobody has dropped out, so there's no seat for a latecomer."""
    link = room.pages[1].evaluate("() => { const u = new URL(location.href); return u.origin + u.pathname + u.search }") + "#join=" + room.code
    page = room.phone(5, link)
    page.fill("#nickname", "Too Late")
    page.click("[data-p=join]")
    page.wait_for_selector('main:has-text("already started")')
    page.context.close()
    print("  a latecomer was told to wait for the next game", flush=True)


def main():
    peer = "relay" if "relay" in sys.argv else "local"
    slow = 2 if "slow" in sys.argv else None
    counts = [int(x) for x in sys.argv[1:] if x.isdigit()] or [2, 3, 4, 5, 6]
    trouble = {
        2: {6: refresh_guest, 14: refresh_host},
        3: {5: turned_away, 9: refresh_guest, 18: refresh_host},
        4: {6: lose_a_phone, 22: take_over, 34: refresh_guest},
        5: {8: refresh_host, 16: lose_a_phone},
        6: {7: refresh_guest, 15: lose_a_phone, 30: take_over},
    }
    problems = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--allow-loopback-in-peer-connection", "--autoplay-policy=no-user-gesture-required"])
        for n in counts:
            t0 = time.time()
            room = Room(browser, n, peer, n * 7 + 3, ["casual", "standard", "legendary"][n % 3], slow)
            room.gather()
            s = room.play({} if slow else trouble[n])
            print(f"PASS {n} phones over {peer}{', one always behind' if slow else ''}: {s['winner']} after {s['turn'] + 1} turns, {room.count}, {time.time() - t0:.0f}s", flush=True)
            room.rematch()
            assert not room.errors, room.errors
            problems.update(room.layout)
            room.close()
        browser.close()
    for x, where in sorted(problems.items()):
        print("LAYOUT", where, x)
    if problems:
        sys.exit(1)
    print("PASS every phone's buttons on screen, tappable and readable")


if __name__ == "__main__":
    main()
