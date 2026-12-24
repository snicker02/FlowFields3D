#!/usr/bin/env python3
"""Pictures for the gallery of looks: python3 tools/thumbs.py [--all] [file ...]

Opens Flow Fields 3D in headless Chrome and saves thumbs/<look>.jpg (240 x 150). Makes only the missing ones; --all redoes them.
Needs: pip install playwright pillow, and Google Chrome (set CHROME to its path). Run it after adding a look.
"""
import base64, functools, http.server, io, os, sys, threading, time
from playwright.sync_api import sync_playwright
from PIL import Image
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); out = os.path.join(root, 'thumbs'); os.makedirs(out, exist_ok=True)
only = [a for a in sys.argv[1:] if a != '--all']
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{srv.server_port}/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    g = b.new_page(viewport={'width': 320, 'height': 240}); g.set_default_timeout(300000)   # a small view keeps the live drawing quick
    g.route('**/*', lambda r: r.continue_() if r.request.url.startswith((url, 'blob:', 'data:')) else r.abort())
    g.goto(url); g.wait_for_function('window.__kit && window.ff3dKit.pic'); g.wait_for_timeout(500)
    for id, file in g.evaluate('async () => { const m = await import("/src/ui/onpicture.js?v=2.1.0"); return ff3dKit.pic.app.looks().flatMap((x) => x[1]).map((x) => [x.key, m.fileOf(x.key)]); }'):
        to = f'{out}/{file}.jpg'
        if (only and file not in only) or (os.path.exists(to) and not only and '--all' not in sys.argv): continue
        t = time.time(); s = g.evaluate('async (k) => { const a = ff3dKit.pic.app; return (await a.draw(a.preset(k), 480, 300)).toDataURL("image/png").split(",")[1]; }', id)
        Image.open(io.BytesIO(base64.b64decode(s))).convert('RGB').resize((240, 150), Image.LANCZOS).save(to, quality=82, optimize=True, progressive=True); print(file, f'{time.time() - t:.1f}s', flush=True)
    b.close()
