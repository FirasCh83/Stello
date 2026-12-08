from pathlib import Path
import os
from playwright.sync_api import sync_playwright
# Optional visual smoke for a running local stack: STELLO_VISUAL_URL defaults to Compose.
url=os.environ.get('STELLO_VISUAL_URL','http://localhost:5173')
out=Path(__file__).resolve().parents[1]/'.local'/'visual';out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    chrome=os.environ.get('CHROME_PATH');default=Path('C:/Program Files/Google/Chrome/Application/chrome.exe');browser=p.chromium.launch(headless=True,executable_path=chrome or (str(default) if default.exists() else None))
    for width in [390,1280]:
        page=browser.new_page(viewport={'width':width,'height':850});page.goto(url);page.wait_for_load_state('networkidle');assert page.get_by_role('heading',name='Turn your creativity into income.').is_visible();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');page.screenshot(path=str(out/f'home-{width}.png'));page.get_by_role('link',name='Start selling').first.click();page.get_by_label('Email',exact=True).wait_for();page.close()
    browser.close()
print('Desktop and mobile landing, overflow and registration navigation verified.')
