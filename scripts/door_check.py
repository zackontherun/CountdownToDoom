"""Check what a friend gets when they open a link. Run after npm run build, with Python Playwright.

Serves dist itself on a spare port. Plays the one-minute fight through real pointer events.
"""
import functools, http.server, json, os, re, socketserver, threading, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
IMAGES = ROOT / 'report' / 'img'
IMAGES.mkdir(parents=True, exist_ok=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = daemon_threads = True


server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{server.server_address[1]}/'

# Stand in for the phone's share sheet, and keep what it was given.
SHARE = "navigator.share = async (d) => { window.__shared = d }; window.open = (u) => { window.__opened = u; return null };"
NO_GL = "HTMLCanvasElement.prototype.getContext = ((g) => function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a) })(HTMLCanvasElement.prototype.getContext);"
THUMB = '''() => {
  const d = window.__ctd.door, el = document.querySelector('#door');
  const gap = (a, b) => ((((b - a + .5) % 1) + 1) % 1) - .5;
  const tap = () => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  const go = () => {
    const r = d.run;
    if (r && d.mode === 'fight') {
      if (r.state === 'last') { if (r.ring <= 1.04) tap(); }
      else if (r.state !== 'done') { const eta = gap(r.hand, r.light) * r.dir; if (eta <= .014 && eta > -.03) tap(); }
    }
    if (d.mode !== 'panel') requestAnimationFrame(go);
  };
  go();
}'''


def check_cards():
    home = (ROOT / 'dist' / 'index.html').read_text()
    for name in ['', 'fight', 'cap', 'iron', 'thor', 'hulk', 'widow', 'witch']:
        text = (ROOT / 'dist' / name / 'index.html').read_text()
        tag = lambda p: re.search(rf'<meta property="og:{p}" content="([^"]+)"', text)[1]
        assert tag('title') and tag('description')
        image = re.sub(r'\?.*', '', tag('image').split('CountdownToDoom/')[1])
        size = (ROOT / 'dist' / image).stat().st_size
        assert 40_000 < size < 300_000, (image, size)
        assert 'fan-made' in tag('description').lower() or name == 'fight'
    # The first screen must not wait for the game to download.
    assert home.index('id="hello"') < home.index('<script type="module"') and home.index('id="hello"') < 70_000
    print(f'PASS 8 preview cards; page is {len(home.encode()) // 1024} KB')


def run(browser, width, height, script='', reduced=False):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, is_mobile=width < 700,
                              has_touch=width < 1100, reduced_motion='reduce' if reduced else 'no-preference')
    errors = []

    def new(path, extra=''):
        page = ctx.new_page()
        page.set_default_timeout(90000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(SHARE + script + extra)
        page.goto(BASE + path)
        page.wait_for_function('window.__ctd')
        return page

    mode = lambda p: p.evaluate('window.__ctd.door.mode')

    def hurry(p, until):
        for _ in range(200):
            if mode(p) == until:
                return
            p.evaluate("document.querySelector('#door').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
            p.wait_for_timeout(70)
        raise AssertionError(f'never reached {until}')

    def fight(p):
        p.evaluate(THUMB)
        p.wait_for_function("window.__ctd.door.mode === 'panel'", timeout=150000)
        p.wait_for_timeout(1100)
        r = p.evaluate('(({score,hits,final}) => ({score,hits,final}))(window.__ctd.door.run)')
        assert r['hits'] > 8 and r['score'] > 0, r
        assert p.inner_text('.v-score') == f"{r['score']:,}"
        # the reply is always on screen, never below the fold
        box = p.locator('.v-send').bounding_box()
        assert 0 <= box['y'] and box['y'] + box['height'] <= height, box
        assert p.evaluate("(e => e.scrollWidth <= e.clientWidth)(document.querySelector('.door-panel'))")
        return r['score']

    # 1. A named call-up. The folder page redirects and keeps what's after the #.
    p = new('thor/#Marcus/Zach.9120.iron/Ben.300.hulk/@Friday%2C%208%20pm')
    assert '?as=thor#Marcus' in p.url
    assert p.evaluate('!!window.ctdOpening')
    hurry(p, 'fight')
    assert p.inner_text('.door-poster strong').lower() == 'thor'
    assert p.inner_text('.door-poster small').lower().startswith('marcus')
    score = fight(p)
    p.screenshot(path=str(IMAGES / f'door-{width}-result.jpg'), quality=85)
    names = p.locator('.v-board li span').all_inner_texts()
    assert set(names) == {'Marcus', 'Zach', 'Ben'}, names
    assert 'Friday' not in p.inner_text('.v-text')
    p.click('.v-rsvp [data-v=in]')
    assert 'I’m in for Friday, 8 pm' in p.inner_text('.v-text')
    p.click('[data-d=reply]')
    p.wait_for_function('window.__shared')
    sent = p.evaluate('window.__shared')
    assert sent['text'] == p.inner_text('.v-text') and f'{score:,} as Thor' in sent['text']
    assert sent['url'].startswith(BASE + 'iron/#Zach/Marcus.')
    p.context.clear_cookies()

    # 2. Zach opens the reply and Doom knows all about it. Then he goes again.
    p.evaluate('localStorage.clear()')
    p.close()
    zach = '''if (!localStorage.getItem('ctd-me-v1')) localStorage.setItem('ctd-me-v1', JSON.stringify({ name: 'Zach', best: 9120, hero: 'iron', plays: 3 }));'''
    p = new(sent['url'].replace(BASE, ''), zach)
    p.wait_for_function("document.querySelector('.door-line').textContent.length > 8")
    line = p.text_content('.door-line')
    assert 'Marcus' in line or 'Zach' in line, line
    hurry(p, 'fight')
    fight(p)
    assert p.locator('.v-name').count() == 0
    p.click('[data-d=again]')
    p.wait_for_function("window.__ctd.door.mode === 'fight' && window.__ctd.door.run.hits === 0")
    p.click('.door-exit')
    p.wait_for_selector('.movie-title')
    assert p.locator('#door').is_hidden() and '#' not in p.url

    # 3. From the menu: call someone up.
    p.click('[data-t=callup]')
    p.fill('[data-f=to]', '<b>Mei</b> & Co')
    # a random hero is suggested first, and tapping the chosen one again clears it
    p.click('[data-d=give][data-id=cap]')
    p.click('[data-d=give][data-id=hulk]')
    assert p.locator('.faces [aria-checked=true]').count() == 1
    p.fill('[data-f=when]', 'Christmas night')
    text = p.inner_text('.chat p')
    assert 'you’re Hulk' in text and 'Team fight: Christmas night' in text, text
    assert p.locator('.chat b b').count() == 0
    p.wait_for_function("document.querySelector('.chat img').naturalWidth === 1200")
    p.click('[data-d=wa]')
    url = urllib.parse.unquote(p.evaluate('window.__opened'))
    assert url.startswith('https://wa.me/?text=') and '/hulk/#' in url
    p.click('[data-d=send]')
    p.wait_for_function('window.__shared')
    link = p.evaluate('window.__shared.url')
    q = new(link.replace(BASE, ''))
    q.wait_for_function("document.querySelector('.door-line').textContent.length > 8")
    assert q.locator('.door-line b').count() == 0
    q.close()
    p.close()

    # 4. Someone who comes back without a call-up goes straight to the menu. A room link always does.
    p = new('')
    assert p.locator('#door').is_hidden() and p.locator('.movie-title').is_visible()
    p.close()
    assert not errors, errors
    ctx.close()

    # 5. A stranger with the plain link gets the opening and picks a hero.
    ctx2 = browser.new_context(viewport={'width': width, 'height': height}, is_mobile=width < 700, has_touch=width < 1100)
    p = ctx2.new_page()
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(SHARE + script)
    p.goto(BASE)
    p.wait_for_function('window.__ctd')
    hurry(p, 'pick')
    p.wait_for_timeout(900)
    p.screenshot(path=str(IMAGES / f'door-{width}-pick.jpg'), quality=85)
    p.click('[data-d=be][data-id=widow]')
    hurry(p, 'fight')
    fight(p)
    assert p.inner_text('.v-send').strip() == 'Challenge a friend'
    p.click('.v-go [data-d=menu]')
    p.wait_for_selector('.movie-title')
    p.goto(BASE + '#join=ABC234')
    p.reload()
    p.wait_for_function('window.__ctd')
    assert p.locator('#door').is_hidden()
    assert not errors, errors
    ctx2.close()
    print(f'PASS {width}x{height} call-up, fight, reply, rematch, composer, plain link'
          + (' · no WebGL' if script else '') + (' · reduced motion' if reduced else ''))


if __name__ == '__main__':
    check_cards()
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(executable_path=os.getenv('CHROME_PATH'), args=[
            '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        run(chrome, 390, 844)
        run(chrome, 360, 640, script=NO_GL)
        run(chrome, 1280, 720, reduced=True)
        chrome.close()
