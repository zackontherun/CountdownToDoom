"""Draw the preview pictures that chat apps show next to a link (1200 x 630).

python3 scripts/make_cards.py   Needs Playwright with Chromium, and Pillow.
Uses the supplied portraits unchanged, on top of the game's own live clock effect.
"""
import base64, io, pathlib, subprocess
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'cards'
OUT.mkdir(exist_ok=True)
data = lambda p, kind: f'data:{kind};base64,' + base64.b64encode((ROOT / p).read_bytes()).decode()
effect = subprocess.run(
    ['npx', 'esbuild', 'src/ui/rift.ts', '--bundle', '--format=iife', '--global-name=M'],
    cwd=ROOT, capture_output=True, text=True, check=True).stdout
fonts = ''.join(
    f"@font-face{{font-family:{name};font-weight:{weight};src:url('{data('node_modules/@fontsource/' + file, 'font/woff2')}')}}"
    for name, weight, file in [
        ('Anton', 400, 'anton/files/anton-latin-400-normal.woff2'),
        ('Barlow', 700, 'barlow-condensed/files/barlow-condensed-latin-700-normal.woff2')])
# name, eye line, sideways position of the face, colour, the clock's light
HEROES = {
    'cap': ('Captain America', .163, .57, '#3d7bff', (.35, .6, 1)),
    'iron': ('Iron Man', .26, .47, '#ff5a3c', (1, .45, .22)),
    'thor': ('Thor', .235, .55, '#4fd1ff', (.3, .8, 1)),
    'hulk': ('Hulk', .381, .5, '#5ccf5c', (.3, 1, .35)),
    'widow': ('Black Widow', .229, .56, '#ffb02e', (1, .3, .18)),
    'witch': ('Scarlet Witch', .317, .5, '#e04ad0', (1, .2, .42)),
}
STYLE = fonts + '''
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;position:relative;background:#02060a;color:#fff;font:700 34px/1.1 Barlow}
canvas,.shade{position:absolute;inset:0;width:1200px;height:630px}
h1{font:400 150px/1 Anton;text-transform:uppercase;letter-spacing:-.005em}
.tag{position:absolute;right:26px;bottom:20px;font-size:24px;color:#dfeaee;opacity:.85;text-shadow:0 1px 6px #000}
'''
def portrait(key, width, height, eyes_at, face_at, zoom=1.0):
    _, eye, fx, *_ = HEROES[key]
    w = width * zoom
    h = w / .4616
    x = min(0, max(width - w, face_at * width - fx * w))
    y = min(0, max(height - h, eyes_at * height - eye * h))
    return f"background:url('{data(f'portraits/{key}.webp', 'image/webp')}') {x:.0f}px {y:.0f}px/{w:.0f}px {h:.0f}px no-repeat"

def hero_page(key):
    name, _, _, colour, _ = HEROES[key]
    size = 168 if len(name) < 6 else 132 if len(name) < 9 else 92
    return f'''<style>{STYLE}
      .p{{position:absolute;right:0;top:0;width:690px;height:630px;{portrait(key, 690, 630, .42, .5)};
        -webkit-mask-image:linear-gradient(90deg,transparent,#000 42%);mask-image:linear-gradient(90deg,transparent,#000 42%)}}
      .shade{{background:linear-gradient(90deg,#02060ad9 0,#02060a00 62%),linear-gradient(0deg,#02060ae6 0,#02060a00 62%)}}
      .t{{position:absolute;left:52px;bottom:48px}}
      h1{{font-size:{size}px;text-shadow:0 0 60px {colour},0 4px 0 #02060a}}
      h2{{font:400 76px/1.1 Anton;text-transform:uppercase;color:#ffd47c;text-shadow:0 3px 14px #000}}
      </style><div class="p"></div><div class="shade"></div>
      <div class="t"><h1>{name},</h1><h2>we need you</h2></div><div class="tag">Fan-made game</div>'''

def home_page(title, sub):
    order = ['cap', 'hulk', 'iron', 'thor', 'witch', 'widow']
    strips = ''.join(
        f'<i style="left:{i * 200}px;{portrait(k, 197, 630, .3, .5, 1.72)}"></i>' for i, k in enumerate(order))
    return f'''<style>{STYLE}
      i{{position:absolute;top:0;width:197px;height:630px}}
      .shade{{background:linear-gradient(0deg,#02060a 8%,#02060ad9 34%,#02060a00 62%)}}
      .t{{position:absolute;left:0;right:0;bottom:38px;text-align:center}}
      h1{{font-size:142px;text-shadow:0 0 60px #1fe39a,0 4px 0 #02060a}}
      h2{{font:700 50px/1.2 Barlow;color:#ffd47c}}
      canvas{{display:none}}
      </style>{strips}<div class="shade"></div><div class="t"><h1>{title}</h1><h2>{sub}</h2></div>
      <div class="tag" style="font-size:22px;bottom:12px;opacity:.6">Fan-made game</div>'''

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    page = browser.new_page(viewport={'width': 1200, 'height': 630})
    def save(name, body, light=None):
        page.set_content(f'<body><script>{effect}</script>{body}</body>')
        if light:
            page.evaluate('''(light) => {
              const r = new M.Rift(); document.body.prepend(r.canvas); r.scale = 1;
              Object.assign(r.look, {x: 330, y: 205, r: 178, open: 1, lid: .78, fury: 0, crack: .18, lookX: .9, lookY: .15, energy: light, metal: M.GOLD});
              const draw = () => { r.draw(21400, true); requestAnimationFrame(draw); }; draw();
            }''', light)
        page.evaluate('document.fonts.ready')
        page.wait_for_timeout(500)
        shot = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
        # WhatsApp skips pictures over about 300 KB
        for q in (88, 84, 80, 74, 68):
            shot.save(OUT / f'{name}.jpg', quality=q, optimize=True, progressive=True)
            if (OUT / f'{name}.jpg').stat().st_size < 280_000:
                break
        print(name, (OUT / f'{name}.jpg').stat().st_size // 1024, 'KB')
    for key, (_, _, _, _, light) in HEROES.items():
        save(key, hero_page(key), light)
    save('home', home_page('Doom’s here', 'You’ve got 60 seconds.'))
    save('fight', home_page('Beat this', '60 seconds to midnight. One thumb.'))
    browser.close()
