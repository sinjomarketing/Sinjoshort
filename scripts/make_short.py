import os, json, subprocess, urllib.parse, requests

os.makedirs("temp", exist_ok=True)
os.makedirs("output", exist_ok=True)

data = json.loads(os.environ["SCRIPT_JSON"])
scenes = data["scenes"]
voice = data.get("voice", "ko-KR-SunHiNeural") # 여성: SunHiNeural / 남성: InJoonNeural
font_path = "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf"

clip_files = []

for i, s in enumerate(scenes):
    narration = s["narration"].strip()
    subtitle = s["subtitle"].strip()
    img_prompt = s["image_prompt"].strip()

    mp3_path = f"temp/scene_{i}.mp3"
    img_path = f"temp/scene_{i}.jpg"
    txt_path = f"temp/scene_{i}.txt"
    mp4_path = f"temp/scene_{i}.mp4"

    # 1) Edge TTS 음성 생성 (+15% 속도로 쇼츠 템포 최적화)
    subprocess.run([
        "edge-tts", "--voice", voice, "--rate=+15%",
        "--text", narration, "--write-media", mp3_path
    ], check=True)

    # 2) 무료 AI 세로 이미지 생성 (Pollinations.ai)
    encoded = urllib.parse.quote(f"{img_prompt}, vertical 9:16, photorealistic, high quality, bright lighting")
    img_url = f"https://image.pollinations.ai/prompt/{encoded}?width=1080&height=1920&nologo=true&seed={i+10}"
    r = requests.get(img_url, timeout=60)
    with open(img_path, "wb") as f:
        f.write(r.content)

    # 3) 자막 텍스트 파일 저장 (줄바꿈 처리)
    with open(txt_path, "w", encoding="utf-8") as f:
        f.write(subtitle)

    # 4) FFmpeg로 이미지(줌인 효과) + 중앙 굵은 한글 자막 + 음성 합성
    vf = (
        "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,"
        "zoompan=z='min(zoom+0.0008,1.12)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30,"
        f"drawtext=fontfile={font_path}:textfile={txt_path}:fontcolor=yellow:fontsize=68:"
        "borderw=6:bordercolor=black:box=1:boxcolor=black@0.45:boxborderw=18:"
        "x=(w-text_w)/2:y=(h-text_h)/2+260"
    )
    subprocess.run([
        "ffmpeg", "-y", "-loop", "1", "-i", img_path, "-i", mp3_path,
        "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-shortest", mp4_path
    ], check=True)

    clip_files.append(mp4_path)

# 5) 모든 장면 이어붙이기
with open("temp/concat.txt", "w") as f:
    for c in clip_files:
        f.write(f"file '{os.path.abspath(c)}'\n")

subprocess.run([
    "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", "temp/concat.txt",
    "-c", "copy", "output/short.mp4"
], check=True)
print("쇼츠 MP4 생성 완료!")
