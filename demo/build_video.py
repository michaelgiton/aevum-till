#!/usr/bin/env python3
"""Build the Aevum Till demo video: title cards + app screenshot + narration."""
import subprocess
import os

D = os.path.dirname(os.path.abspath(__file__))
BG = "0x0b0d12"
GREEN = "0x34d399"
WHITE = "0xf2f4f8"
GREY = "0x9aa3b2"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def run(cmd):
    print("+", " ".join(cmd[:6]), "...")
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-3000:])
        raise SystemExit(f"failed: {cmd[0]}")


def esc(t):
    return (t.replace("\\", "\\\\").replace("%", "%%")
             .replace(":", "\\:").replace("'", "\\'"))


def card(out, lines):
    """lines: list of (text, font, size, color, y)"""
    draws = []
    for text, font, size, color, y in lines:
        draws.append(
            f"drawtext=fontfile={font}:text='{esc(text)}':fontsize={size}"
            f":fontcolor={color}:x=(w-text_w)/2:y={y}"
        )
    vf = ",".join(draws)
    run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi",
         "-i", f"color=c={BG}:s=1920x1080", "-vf", vf,
         "-frames:v", "1", os.path.join(D, out)])


def duration(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", path], capture_output=True, text=True)
    return float(r.stdout.strip())


# ---- title cards ----
card("card1.png", [
    ("Aevum Till", BOLD, 150, GREEN, 380),
    ("Take stablecoin payments anywhere", REG, 52, WHITE, 580),
    ("Aevum Builder Challenge, QDay Aevum testnet", REG, 36, GREY, 680),
])

card("card2.png", [
    ("The problem", BOLD, 72, GREEN, 180),
    ("Getting paid on chain means copied addresses", REG, 48, WHITE, 310),
    ("and a middleman holding the money.", REG, 48, WHITE, 390),
    ("The fix", BOLD, 72, GREEN, 560),
    ("One contract, PayHub, settles payer to merchant", REG, 48, WHITE, 690),
    ("in the same transaction.", REG, 48, WHITE, 770),
])

card("card3.png", [
    ("Merchant links", BOLD, 72, GREEN, 150),
    ("1. Create, a link with an amount and a memo", REG, 46, WHITE, 300),
    ("2. Share, as a link or a QR code", REG, 46, WHITE, 420),
    ("3. Pay, from any wallet, approve exactly the amount", REG, 46, WHITE, 540),
    ("4. Settle, tUSD8 lands with the merchant instantly", REG, 46, WHITE, 660),
    ("The contract never holds merchant funds.", REG, 38, GREY, 800),
])

card("card5.png", [
    ("Deployed and proven", BOLD, 72, GREEN, 160),
    ("PayHub on QDay Aevum testnet, chain ID 44005", REG, 46, WHITE, 300),
    ("0xB1FDa2756c5A3B61DC9768b696cb631EC3e0632d", MONO, 40, GREEN, 400),
    ("tUSD8 0x456569838f1d43009A91ebA4263147Afd7233483", MONO, 34, GREY, 480),
    ("13 smoke transactions, 7 receipt events, hub ends at zero", REG, 44, WHITE, 600),
    ("No owner. No fees. No upgrade path.", REG, 40, GREY, 700),
])

card("card6.png", [
    ("Try it live", BOLD, 84, GREEN, 220),
    ("michaelgiton.github.io/aevum-till", MONO, 48, WHITE, 380),
    ("github.com/michaelgiton/aevum-till", MONO, 48, WHITE, 480),
    ("explorer-test.qday.info", MONO, 40, GREY, 580),
    ("Built by Lloyd, NovaTrail Technologies", REG, 42, GREY, 700),
    ("Aevum Builder Challenge", REG, 42, GREY, 780),
])

# ---- screenshot card: real app screenshot on dark canvas with heading ----
run(["ffmpeg", "-y", "-loglevel", "error",
     "-f", "lavfi", "-i", f"color=c={BG}:s=1920x1080",
     "-i", os.path.join(D, "shot-demo.png"),
     "-filter_complex",
     "[1:v]scale=1600:900[shot];"
     "[0:v][shot]overlay=(W-w)/2:150,"
     f"drawtext=fontfile={BOLD}:text='Live on QDay Aevum testnet':fontsize=54"
     f":fontcolor={GREEN}:x=(w-text_w)/2:y=55",
     "-frames:v", "1", os.path.join(D, "card4.png")])

# ---- segments ----
segments = []
plan = [
    ("card1.png", "vo1.wav", False),
    ("card2.png", "vo2.wav", False),
    ("card3.png", "vo3.wav", False),
    ("card4.png", "vo4.wav", True),
    ("card5.png", "vo5.wav", False),
    ("card6.png", "vo6.wav", False),
]
for i, (img, wav, zoom) in enumerate(plan, 1):
    dur = duration(os.path.join(D, wav)) + 0.8
    out = os.path.join(D, f"seg{i}.mp4")
    if zoom:
        frames = int(dur * 30)
        vf = (f"zoompan=z='min(zoom+0.0006,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
              f":d={frames}:s=1920x1080:fps=30")
    else:
        vf = "fps=30"
    run(["ffmpeg", "-y", "-loglevel", "error",
         "-loop", "1", "-i", os.path.join(D, img),
         "-i", os.path.join(D, wav),
         "-vf", vf,
         "-af", f"adelay=400:all=1,apad=whole_dur={dur}",
         "-t", f"{dur}", "-c:v", "libx264", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-ar", "48000", "-ac", "1", "-shortest", out])
    segments.append(out)

# ---- concat ----
listfile = os.path.join(D, "concat.txt")
with open(listfile, "w") as f:
    for s in segments:
        f.write(f"file '{s}'\n")
run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0",
     "-i", listfile, "-c", "copy", os.path.join(D, "aevum-demo.mp4")])

total = duration(os.path.join(D, "aevum-demo.mp4"))
print(f"DONE aevum-demo.mp4 duration {total:.1f}s")
