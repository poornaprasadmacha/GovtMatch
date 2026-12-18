"""Generate the social sharing card. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1]
image = Image.new("RGB", (1200, 630), "#F5F8FA")
draw = ImageDraw.Draw(image)

def font(size, bold=False):
    names = (["C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
             if bold else ["C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"])
    for name in names:
        if Path(name).exists():
            return ImageFont.truetype(name, size)
    return ImageFont.load_default(size=size)

draw.rounded_rectangle((36, 36, 1164, 594), radius=32, fill="white", outline="#B7DFDF", width=3)
draw.rounded_rectangle((72, 82, 96, 548), radius=12, fill="#027F81")
draw.text((126, 88), "GovtMatch", font=font(34, True), fill="#027F81")
draw.text((126, 187), "Answer Key", font=font(68, True), fill="#102A43")
draw.text((126, 269), "Marks Calculator", font=font(68, True), fill="#102A43")
draw.text((130, 384), "Calculate CBT scores from response sheets", font=font(28), fill="#475569")
draw.rounded_rectangle((130, 475, 402, 532), radius=16, fill="#E8F5F4")
draw.text((151, 487), "Free · No login", font=font(26, True), fill="#016567")
image.save(root / "public/assets/images/answer-key-social.png", optimize=True)
