"""Browser test for Party on distinct phones.
Run against dist served on 127.0.0.1:8282, PeerServer on :9000 and STUN on
127.0.0.1:3478. The STUN service lets isolated test hosts use loopback ICE.
No game or network APIs are faked. Run with Python Playwright after building.
"""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright

URL = os.environ.get('ROOM_URL', 'http://127.0.0.1:8282/?menu&peer=local')
REPORT = Path(__file__).resolve().parents[1] / "report" / "img"
REPORT.mkdir(parents=True, exist_ok=True)


def run(b, n):
    pages = []
    errors = []

    def new_page(index, url=URL):
        ctx = b.new_context(viewport={"width": [390, 375, 430, 393, 320, 412][index],
                                      "height": 844}, is_mobile=True, has_touch=True)
        p = ctx.new_page()
        p.set_default_timeout(26000)
        p.on("pageerror", lambda err: errors.append(str(err)))
        p.goto(url)
        p.evaluate("window.__ctd.setSpeed('instant')")
        pages.append(p)
        return p

    host = new_page(0)
    host.click("[data-t=rules]")
    host.click("[data-p=practice]")
    for i in range(5):
        assert f"{i+1} of 5" in host.inner_text(".practice .p-over").lower()
        host.locator(".practice [data-p=practice]").first.click()
    assert not host.evaluate("localStorage.getItem('ctd-party-v1')")
    assert "won together" in host.inner_text(".practice h2").lower()
    host.click(".practice .gold")
    host.click("[data-t=phones]")
    host.fill("#nickname", "Host")
    host.click("[data-p=host]")
    code = host.inner_text('.room-number')
    assert len(code) == 6
    qr = REPORT / "phone-qr.png"
    host.locator('.qr').screenshot(path=str(qr))
    link = URL + "#join=" + code
    for i in range(1, n):
        p = new_page(i, link if i == 1 else URL)
        if i == 1:
            assert p.input_value('#room-code') == code
        else:
            p.click("[data-t=phones]")
            p.fill("#room-code", code.lower())
        p.fill('#nickname', '<b>Guest</b>' if i == 1 else 'Guest'+str(i))
        p.click('[data-p=join]')
        p.wait_for_selector('.room-number')
        assert p.inner_text('.room-number') == code
        if i == 1:
            p.click("summary")
            p.click('[data-id=witch]')
            host.wait_for_selector('.room-list small:text("Scarlet Witch")')
            assert host.locator('.room-list b b').count() == 0
    host.wait_for_function("n=>document.querySelectorAll('.room-list>div').length===n", arg=n)
    host.screenshot(path=str(REPORT / f"phone-{n}-lobby.jpg"), full_page=True)
    host.click('[data-p=begin]')
    guest = pages[1]
    guest.wait_for_selector('[data-p=call]')
    assert guest.locator('[data-p=move]').count() == 0
    # A suggestion is distinct from a target selection and neither rolls dice.
    current = int(host.get_attribute('.p-engine.selected', 'data-zone'))
    other = (current + 1) % 3
    guest.click(f'[data-zone="{other}"]')
    host.wait_for_selector(f'[data-zone="{other}"] .marks')
    assert int(host.get_attribute('.p-engine.selected', 'data-zone')) == current
    host.click(f'[data-zone="{other}"]')
    guest.wait_for_selector(f'.selected[data-zone="{other}"]')
    assert guest.locator('.marks .portrait').count() == 1
    host.click(f'[data-zone="{current}"]')
    guest.wait_for_selector(f'.selected[data-zone="{current}"]')
    guest.click('[data-call=help]')
    host.wait_for_selector('.chants')
    host.click('[data-move=power]')
    guest.wait_for_selector('.marks', state='detached')
    assert host.locator('.recap').inner_text() == guest.locator('.recap').inner_text()
    host.click('[data-move=assist]')
    guest.wait_for_selector('[data-move=power]')
    assert host.locator('[data-p=move]').count() == 0
    print('PASS', n, 'phones, join link, code, hero change, suggestion, turn transfer')
    guest.reload()
    guest.evaluate("window.__ctd.setSpeed('instant')")
    guest.wait_for_selector('[data-move=power]')
    assert '<b>Guest</b>' in guest.inner_text('.active-player strong')
    if n == 2:
        host.reload()
        host.evaluate("window.__ctd.setSpeed('instant')")
        host.wait_for_selector('[data-p=call]', timeout=45000)
        guest.wait_for_selector('[data-move=power]')
    print('PASS reload with seat and game restored')
    seen = set()
    revision = "JSON.parse(sessionStorage.getItem('ctd-phones-1')).saved.table.steps.length"
    for move in range(140):
        host.wait_for_selector('.battlefield')
        phase = host.get_attribute('.battlefield','class').split()[2]
        rev = host.evaluate(revision)
        if phase not in seen:
            host.screenshot(path=str(REPORT / f'phone-{n}-{phase}.jpg'),full_page=True)
            seen.add(phase)
        if phase == 'end':
            break
        if phase == 'vote':
            for i, p in enumerate(pages):
                p.wait_for_selector(".arena-vote")
                if i == 0:
                    p.click('[data-move=salvo]')
                    p.wait_for_selector('[data-move=salvo][aria-pressed=true]')
                    assert p.locator('.voters .voted').count() == 1
                    assert 'health' in p.inner_text('[data-move=salvo]')
                    assert 'health' in p.inner_text('[data-move=rewind]')
                else:
                    p.click('[data-move=rewind]' if p.is_enabled('[data-move=rewind]') else '[data-move=salvo]')
        else:
            data = host.evaluate("JSON.parse(sessionStorage.getItem('ctd-phones-1')).saved.table")
            moves = sum(step['move'] not in ['salvo','rewind'] for step in data['steps'])
            i = (moves // 2) % n
            p = pages[i]
            p.wait_for_selector('.commands .best')
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
            p.click('.commands .best')
        host.wait_for_function(revision + ' > ' + str(rev))
    assert seen == {'engines','vote','final','end'}, seen
    result = host.inner_text('.p-results h1')
    for p in pages:
        assert p.inner_text('.p-results h1') == result
        assert p.inner_text('.p-results ul') == host.inner_text('.p-results ul')
        assert p.locator('.p-results li').count() == n
    host.click('[data-p=begin]')
    guest.wait_for_selector('.battlefield.engines')
    assert host.evaluate(revision) == 0
    assert not errors, errors
    print('PASS', n, 'phones, individual votes, finale, shared results, rematch', result)
    for p in pages:
        p.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROME_PATH"),
                                     args=["--allow-loopback-in-peer-connection"])
        for size in sys.argv[1:] or [2, 6]:
            run(browser, int(size))
        browser.close()
