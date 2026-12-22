"""Play the built game via its controls. Run after npm run build with Python Playwright."""
import io
import os
import wave
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
IMAGES = ROOT / "report" / "img"
IMAGES.mkdir(parents=True, exist_ok=True)
URL = (ROOT / "dist" / "index.html").as_uri() + "?menu"
PARTY = "JSON.parse(localStorage.getItem('ctd-party-v1'))"


def check_music(page):
    # A single, native player must survive every screen transition.
    assert page.locator("iframe").count() == 0
    assert page.locator("audio").count() == 1
    assert page.evaluate("document.querySelector('#score').loop")
    if (ROOT / "dist" / "theme.mp3").exists():
        assert page.get_attribute("#score", "src") == "./theme.mp3"
        page.click("[data-t=rules]")
        page.wait_for_function("document.querySelector('#score').currentTime > 0")
        page.click(".modal-x")
    else:
        assert page.get_attribute("#score", "src") is None
    audio = io.BytesIO()
    with wave.open(audio, "wb") as w:
        w.setparams((1, 2, 8000, 0, "NONE", "NONE"))
        w.writeframes(bytes(16000))
    page.click("[data-t=settings]")
    with page.expect_file_chooser() as event:
        page.click("[data-track]")
    event.value.set_files({"name": "test.wav", "mimeType": "audio/wav", "buffer": audio.getvalue()})
    page.wait_for_function("document.querySelector('#score').currentTime > 0")
    page.click(".modal-x")
    page.click("[data-t=party]")
    assert not page.evaluate("document.querySelector('#score').paused")
    page.click(".p-head [data-music]")
    page.click("[data-p=home]")
    assert page.evaluate("document.querySelector('#score').paused")
    page.click("#screen-title [data-music]")
    page.wait_for_function("!document.querySelector('#score').paused")
    print("PASS native soundtrack, local file, continuous playback, mute and resume")


def play(browser, n, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height},
                              is_mobile=width < 700, has_touch=width < 700)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(6000)
    page.goto(URL)
    page.evaluate("document.fonts.ready")

    def shot(label):
        page.screenshot(path=str(IMAGES / f"party-{width}-{label}.jpg"), full_page=True, quality=85)

    def check_fit():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, height)
        assert page.evaluate("""[...document.querySelectorAll('#screen-party button')].every(
            b => b.scrollWidth <= b.clientWidth + 2)"""), page.evaluate("""[...document.querySelectorAll(
            '#screen-party button')].filter(b=>b.scrollWidth>b.clientWidth+2).map(b=>b.innerText)""")

    def speed(value="instant"):
        page.evaluate("v=>window.__ctd.setSpeed(v)", value)

    if n == 4:
        check_music(page)
    page.click("[data-t=party]")
    page.click(f'[data-size="{n}"]')
    assert page.locator(".roster-pick[aria-pressed=true]").count() == n
    page.fill("[data-seat=cap]", "Alex & <b>Sam")
    for i in range(6):
        seat = page.locator(".roster-pick").nth(i)
        if (seat.get_attribute("aria-pressed") == "true") != (i < n):
            seat.click()
    if n == 2:
        page.click(".roster-pick[data-id=iron]")
        assert not page.is_enabled("[data-p=start]")
        page.click(".roster-pick[data-id=iron]")
    check_fit()
    page.click("[data-p=start]")
    assert page.inner_text(".active-player strong") == "Alex & <b>Sam"
    assert not page.locator(".active-player strong b").count()
    check_fit()
    assert page.locator(".commands").bounding_box()["y"] < height
    assert page.locator('.pathway .now').count() == 1
    assert page.get_attribute('.commands .best', 'data-move') == 'power'
    page.click("[data-p=target][data-zone='1']")
    place=page.inner_text(".p-engine.selected strong").replace("\n", " ")
    assert place in page.inner_text('.commands .best').replace("\n"," ")
    speed("fast" if n == 4 else "instant")
    page.click("[data-move=power]")
    if n == 4:
        page.wait_for_selector("#banner.show .cut.power")
        page.wait_for_selector("#dice.show .tray")
    page.wait_for_selector("#screen-party:not([inert])")
    assert not page.is_enabled("[data-move=power]")
    s = page.evaluate(PARTY)
    assert s["ap"] == 1
    assert page.inner_text(".recap") == s["recap"]
    page.click("[data-p=help]")
    page.click(".quick-rules [data-p=practice]")
    for index in range(5):
        if index == 3:
            page.click('.trial-vote [data-choice=rewind]')
        else:
            page.click('.practice [data-p=practice]')
        assert page.evaluate(PARTY) == s
        assert page.evaluate("""const el=document.querySelector('.modal-card');
            el.scrollWidth <= el.clientWidth+1 && el.scrollHeight <= el.clientHeight+1""")
    page.click('.practice [data-m=close]')
    assert page.inner_text(".recap") == s["recap"]
    page.click("[data-p=menu]")
    page.click("#modal [data-p=home]")
    page.reload()
    page.click("[data-t=party-continue]")
    assert page.evaluate(PARTY) == s
    assert page.get_attribute(".p-engine.selected", "data-zone") == str(s["target"])
    speed()
    page.click("[data-move=assist]")
    assert page.evaluate(PARTY)["clock"] == 1
    seen = set()
    for i in range(100):
        s = page.evaluate(PARTY)
        if not s:
            break
        phase = s["phase"]
        if phase not in seen:
            shot(phase)
            seen.add(phase)
        check_fit()
        if phase == "vote":
            if n == 4:
                page.reload()
                page.click("[data-t=party-continue]")
                speed()
                assert page.evaluate(PARTY) == s
            move = "rewind" if n % 2 == 0 and s["clock"] else "salvo"
        else:
            seat = s["players"][s["turn"] % n]
            block = s["plan"] in ("rush", "surge") and s["ap"] == 1 and seat["link"]
            move = "power" if seat["ready"] else "assist" if block else "strike"
        page.click(f"[data-move={move}]")
    assert {"engines", "vote", "final"} <= seen, seen
    assert page.locator(".p-results li").count() == n
    check_fit()
    shot("end")
    outcome = page.inner_text(".p-results h1")
    page.click("[data-p=credits]")
    assert page.is_visible(".post-question")
    page.click(".post-scene [data-m=close]")
    page.click("[data-p=again]")
    assert page.evaluate(PARTY)["clock"] == 0
    assert page.inner_text(".active-player strong") == "Alex & <b>Sam"
    page.click("[data-p=menu]")
    page.click("#modal [data-p=home]")
    page.click("[data-t=party]")
    page.click("[data-p=start]")
    page.click("[data-p=resume]")
    assert page.evaluate(PARTY)["turn"] == 0
    assert not errors, errors
    ctx.close()
    print(f"PASS {n} players, {width}x{height}, save, reload, vote, {outcome}, rematch")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROME_PATH"))
        for group in [(4, 390, 844), (2, 320, 667), (6, 1366, 768), (3, 768, 1024), (5, 430, 932)]:
            play(browser, *group)
        browser.close()
