# Regenerates the QR codes shown in README.md and FRIENDS.md.
# Usage: python docs/make-qr.py   (needs: pip install qrcode)
from pathlib import Path
from urllib.parse import quote

import qrcode
import qrcode.image.svg

APP_URL = 'https://mrrobotto512.github.io/aart/'
ACCESS_EMAIL = 'ryandroid956@gmail.com'
ACCESS_URL = (f'mailto:{ACCESS_EMAIL}?subject={quote("AART access request")}'
              f'&body={quote("Hi! Please add me to AART. My Gmail address is: ")}')

out = Path(__file__).parent / 'qr'
out.mkdir(exist_ok=True)
for name, data in [('aart-app.svg', APP_URL), ('aart-request-access.svg', ACCESS_URL)]:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=3,
                       image_factory=qrcode.image.svg.SvgPathFillImage)  # white background: readable in dark mode
    qr.add_data(data)
    qr.make(fit=True)
    qr.make_image().save(out / name)
    print(out / name, data)
