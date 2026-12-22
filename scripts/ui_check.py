"""Browser checks on the built single file (dist/index.html) in real Chrome.

python3 scripts/ui_check.py  -> writes report/ui-report.json and screenshots to report/img/
"""
import json
import os
import random
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
URL = (ROOT / 'dist' / 'index.html').as_uri() + '?menu'
IMG = ROOT / 'report' / 'img'
IMG.mkdir(parents=True, exist_ok=True)
REPORT = {'errors': [], 'checks': [], 'games': []}
SKIP_ACTS = {'hero-card', 'log', 'order-info', 'title', 'newsetup', 'again', 'menu'}


def check(name, ok, detail=''):
    REPORT['checks'].append({'name': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else ''))


def new_page(browser, w, h, mobile=False, name=''):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mobile else 1,
                              is_mobile=mobile, has_touch=mobile)
    page = ctx.new_page()
    page.on('pageerror', lambda e: REPORT['errors'].append(f'[{name}] pageerror: {e}'))
    page.on('console', lambda m: REPORT['errors'].append(f'[{name}] console.{m.type}: {m.text}') if m.type in ('error',) else None)
    page.goto(URL)
    page.wait_for_selector('.title-card')
    return ctx, page


def state(page):
    return page.evaluate('window.__ctd.state')


def idle(page, timeout=15):
    t0 = time.time()
    while time.time() - t0 < timeout:
        busy = page.evaluate('window.__ctd.busy')
        overlays = page.evaluate("document.querySelectorAll('.overlay.show').length")
        if not busy and not overlays:
            return True
        time.sleep(0.03)
    return False


def shot(page, name):
    page.screenshot(path=str(IMG / f'{name}.png'))


def pick_weighted(rng, items):
    total = sum(w for _, w in items)
    r = rng.random() * total
    for it, w in items:
        r -= w
        if r <= 0:
            return it
    return items[-1][0]


def drive(page, rng, max_steps=2500, label='', shots=None):
    """Plays any human seats by tapping real buttons and board spaces at random (legal UI only)."""
    shots = shots or {}
    stuck = 0
    last_count = -1
    steps = 0
    seen_phases = set()
    for steps in range(max_steps):
        if not idle(page):
            REPORT['errors'].append(f'[{label}] did not go idle at step {steps}')
            break
        s = state(page)
        if s is None:
            break
        bad = page.evaluate('window.__ctd.invariants()')
        if bad:
            REPORT['errors'].append(f'[{label}] invariants: {bad}')
            break
        seen_phases.add(s['phase'])
        if s['phase'] == 'gameOver':
            break
        key = f"{s['phase']}"
        if key in shots and not shots[key].get('done'):
            shot(page, shots[key]['name'])
            shots[key]['done'] = True
        if s['actionCount'] == last_count:
            stuck += 1
        else:
            stuck = 0
            last_count = s['actionCount']
        if stuck > 120:
            REPORT['errors'].append(f"[{label}] stuck in phase {s['phase']} pending={page.evaluate('window.__ctd.pending')}")
            break
        # privacy cover
        cover = page.query_selector('#cover:not([hidden]) [data-c]')
        if cover:
            if 'cover' in shots and not shots['cover'].get('done'):
                shot(page, shots['cover']['name'])
                shots['cover']['done'] = True
            cover.click()
            continue
        if page.query_selector('#modal:not([hidden])'):
            page.click('[data-m="close"]')
            continue
        # board selections first when the UI is asking for a place
        pend = page.evaluate('window.__ctd.pending')
        selectable = page.query_selector_all('.space.selectable')
        wants_board = pend and pend['kind'] in ('move', 'engines') or (pend and pend['kind'] == 'plot' and pend.get('card') is not None) \
            or (pend and pend['kind'] == 'order' and pend.get('step') in ('from', 'to', 'teleport'))
        if selectable and wants_board and rng.random() < 0.8:
            rng.choice(selectable).click()
            continue
        btns = page.query_selector_all('#panel [data-a]')
        items = []
        for b in btns:
            a = b.get_attribute('data-a')
            if a in SKIP_ACTS:
                continue
            if b.get_attribute('disabled') is not None:
                continue
            cls = b.get_attribute('class') or ''
            if 'off' in cls.split():
                # tapping a disabled action shows the reason; occasionally exercise it
                items.append((b, 0.05))
                continue
            if a == 'order' and 'afford' not in cls:
                items.append((b, 0.05))
                continue
            act = b.get_attribute('data-act') or ''
            w = 1.0
            if a == 'do':
                w = 0.6 if '"endTurn"' in act else 3.0
                if '"doomPass"' in act:
                    w = 0.8
            elif a in ('mode', 'choose', 'ostep', 'plot-card', 'eng-ok'):
                w = 3.0
            elif a == 'order':
                w = 2.0
            elif a in ('cancel', 'undo', 'plot-remove', 'eng-clear'):
                w = 0.25
            elif a == 'pass':
                w = 0.7
            elif a == 'plot-done':
                w = 1.5 if pend and pend.get('picks') else 0.6
            items.append((b, w))
        if not items:
            if selectable:
                rng.choice(selectable).click()
            else:
                time.sleep(0.05)
            continue
        target = pick_weighted(rng, items)
        try:
            target.click(timeout=3000)
        except Exception as e:  # element re-rendered between query and click
            REPORT.setdefault('click_retries', 0)
            REPORT['click_retries'] += 1
    return steps, seen_phases


def main():
    rng = random.Random(42)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROME_PATH') or ('/usr/bin/google-chrome' if Path('/usr/bin/google-chrome').exists() else None), args=['--no-sandbox', '--disable-gpu'])

        # 1. Title screen at three sizes
        for (w, h, mob, nm) in [(1366, 820, False, 'desktop'), (1180, 820, False, 'ipad'), (390, 844, True, 'iphone')]:
            ctx, page = new_page(browser, w, h, mob, nm)
            shot(page, f'01-title-{nm}')
            ctx.close()

        # 1b. No sideways page scroll at phone width and beside a chat (about 700px)
        for (w, h) in [(400, 800), (700, 900)]:
            ctx, page = new_page(browser, w, h, w < 500, f'width-{w}')
            fits = []
            fits.append(page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            page.click('[data-t="new"]')
            page.wait_for_selector('.setup')
            fits.append(page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            page.click('[data-s="start"]')
            page.click('.story-card [data-m="close"]')  # why everyone's fighting
            page.evaluate("window.__ctd.setSpeed('instant')")
            idle(page)
            fits.append(page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
            shot(page, f'15-width-{w}-engines')
            check(f'no sideways scroll at {w}px (title, setup, game)', all(fits), str(fits))
            ctx.close()

        # 2. Watch-the-AI demo to the end (instant), invariants every 100 ms
        ctx, page = new_page(browser, 1180, 820, False, 'demo')
        page.click('[data-t="new"]')
        page.click('[data-s="demo"]')
        page.evaluate("window.__ctd.setSpeed('instant')")
        t0 = time.time()
        bad = []
        mid_shot = False
        while time.time() - t0 < 180:
            s = state(page)
            inv = page.evaluate('window.__ctd.invariants()')
            if inv:
                bad = inv
                break
            if s and s['doom']['unbound'] and not mid_shot:
                page.evaluate("window.__ctd.setSpeed('normal')")
                time.sleep(1.2)
                shot(page, '05-demo-unbound-ipad')
                page.evaluate("window.__ctd.setSpeed('instant')")
                mid_shot = True
            if s and not REPORT.get('ult_shot') and any(h['level'] == 3 for h in s['heroes']):
                REPORT['ult_shot'] = True
                page.evaluate("window.__ctd.setSpeed('normal')")
                idle(page)
                shot(page, '16-ultimate-form-board-ipad')
                hid = next(h['id'] for h in s['heroes'] if h['level'] == 3)
                page.click(f'.mini[data-hero="{hid}"]')
                time.sleep(0.3)
                shot(page, '17-hero-card-levels-ipad')
                page.click('[data-m="close"]')
                page.evaluate("window.__ctd.setSpeed('instant')")
            if s and s['phase'] == 'gameOver':
                break
            time.sleep(0.1)
        s = state(page)
        check('heroes level up during a game', s and any(h['level'] >= 2 for h in s['heroes']), str([(h['id'], h['level'], h['xp']) for h in s['heroes']]) if s else '')
        idle(page)
        shot(page, '09-gameover-ipad')
        check('AI demo game finishes', s and s['phase'] == 'gameOver', f"winner={s and s['winner']} round={s and s['round']} {time.time()-t0:.1f}s")
        check('AI demo keeps invariants', not bad, str(bad))
        check('results panel shows', page.query_selector('.stats') is not None)
        ctx.close()

        # 3. Normal-speed demo: catch dice tray and a banner in a screenshot
        ctx, page = new_page(browser, 1180, 820, False, 'demo-normal')
        page.click('[data-t="new"]')
        page.click('[data-s="demo"]')
        got_dice = got_banner = False
        t0 = time.time()
        while time.time() - t0 < 60 and not (got_dice and got_banner):
            if not got_dice and page.query_selector('#dice.show .tray-result:not(:empty)'):
                shot(page, '06-dice-tray-ipad')
                got_dice = True
            if not got_banner and page.query_selector('#banner.show .banner-inner.doom'):
                shot(page, '07-doom-banner-ipad')
                got_banner = True
            time.sleep(0.04)
        check('dice tray appears during play', got_dice)
        check('event banners appear during play', got_banner)
        ctx.close()

        # 4. All-human game on a tablet, driven through the real UI
        ctx, page = new_page(browser, 1180, 820, False, 'ipad-human')
        page.click('[data-t="new"]')
        page.wait_for_selector('.setup')
        shot(page, '02-setup-ipad')
        page.click('[data-s="start"]')
        page.click('.story-card [data-m="close"]')  # why everyone's fighting
        page.evaluate("window.__ctd.setSpeed('instant')")
        idle(page)
        shot(page, '03-engines-ipad')
        shots = {'cover': {'name': '04-privacy-cover-ipad'}, 'plot': {'name': '04b-plot-ipad'}, 'heroTurn': {'name': '08-hero-turn-ipad'}, 'doomTurn': {'name': '08b-doom-turn-ipad'}}
        steps, phases = drive(page, rng, 70, 'ipad-human', shots)
        s = state(page)
        check('tablet: human-driven game progresses through every phase', {'setupEngines', 'plot', 'chooseHero', 'heroTurn', 'doomTurn'} <= phases, f'{sorted(phases)} after {steps} steps, round {s["round"]}')
        check('save test happens mid-game', s['phase'] != 'gameOver', s['phase'])
        # save/resume
        before = state(page)
        page.reload()
        page.wait_for_selector('.title-card')
        cont = page.query_selector('[data-t="continue"]')
        check('save: Continue offered after reload', cont is not None)
        if cont:
            cont.click()
            idle(page)
            after = state(page)
            same = after and before and after['round'] == before['round'] and after['clock'] == before['clock'] and after['actionCount'] == before['actionCount']
            check('save: resumed state matches exactly', same, f"round {after and after['round']} clock {after and after['clock']} actions {after and after['actionCount']}")
        steps2, phases2 = drive(page, rng, 4000, 'ipad-human-2')
        s = state(page) or {'phase': 'none', 'winner': None, 'round': 0, 'actionCount': 0}
        check('tablet: human-driven game reaches the end', s['phase'] == 'gameOver', f"winner={s['winner']} round={s['round']} actions={s['actionCount']}")
        REPORT['games'].append({'label': 'ipad-human', 'winner': s['winner'], 'round': s['round'], 'actions': s['actionCount']})
        ctx.close()

        # 5. Phone portrait with touch: human heroes vs AI Doom, and human Doom vs AI heroes
        for label, doom_ai, hero_ai in [('iphone-heroes-vs-ai-doom', True, False), ('iphone-doom-vs-ai-heroes', False, True)]:
            ctx, page = new_page(browser, 390, 844, True, label)
            page.click('[data-t="new"]')
            page.wait_for_selector('.setup')
            if label.startswith('iphone-heroes'):
                shot(page, '02b-setup-iphone')
            if doom_ai:
                page.click('[data-s="doom"][data-v="ai"]')
            if hero_ai:
                n = len(page.query_selector_all('[data-s="seat"]'))
                for i in range(n):  # the setup screen re-renders after each tap, so re-query
                    page.query_selector_all('[data-s="seat"]')[i].click()
            page.click('[data-s="start"]')
            page.click('.story-card [data-m="close"]')  # why everyone's fighting
            page.evaluate("window.__ctd.setSpeed('instant')")
            idle(page)
            shots = {'heroTurn': {'name': f'10-{label}-hero'}, 'doomTurn': {'name': f'11-{label}-doom'}, 'plot': {'name': f'12-{label}-plot'}, 'setupEngines': {'name': f'13-{label}-engines'}}
            steps, phases = drive(page, rng, 5000, label, shots)
            s = state(page)
            check(f'{label}: game reaches the end', s['phase'] == 'gameOver', f"winner={s['winner']} round={s['round']} steps={steps}")
            REPORT['games'].append({'label': label, 'winner': s['winner'], 'round': s['round'], 'actions': s['actionCount']})
            shot(page, f'14-{label}-end')
            ctx.close()

        # 6. Five all-human games at random on a laptop screen (the bug hunt)
        for g in range(5):
            ctx, page = new_page(browser, 1366, 820, False, f'fuzz-{g}')
            page.click('[data-t="new"]')
            page.wait_for_selector('.setup')
            if g % 2:
                page.click('[data-hero="widow"]')
            if g == 3:
                page.click('[data-hero="cap"]')
                page.click('[data-hero="witch"]')
            page.click('[data-s="start"]')
            page.click('.story-card [data-m="close"]')  # why everyone's fighting
            page.evaluate("window.__ctd.setSpeed('instant')")
            steps, phases = drive(page, random.Random(1000 + g), 6000, f'fuzz-{g}')
            s = state(page)
            check(f'fuzz game {g}: ends cleanly', s['phase'] == 'gameOver', f"heroes={[h['id'] for h in s['heroes']]} winner={s['winner']} round={s['round']} steps={steps}")
            REPORT['games'].append({'label': f'fuzz-{g}', 'winner': s['winner'], 'round': s['round'], 'actions': s['actionCount']})
            ctx.close()

        browser.close()
    REPORT['ok'] = all(c['ok'] for c in REPORT['checks']) and not REPORT['errors']
    (ROOT / 'report' / 'ui-report.json').write_text(json.dumps(REPORT, indent=2))
    print('\nERRORS:', len(REPORT['errors']))
    for e in REPORT['errors'][:20]:
        print('  ', e)
    print('ALL OK' if REPORT['ok'] else 'NOT OK')
    return 0 if REPORT['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
