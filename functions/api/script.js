export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const { password, productName, features, affiliateLink } = await request.json();
    if (env.ACCESS_PASSWORD && password !== env.ACCESS_PASSWORD) {
      return Response.json({ error: '비밀번호가 올바르지 않습니다.' }, { status: 401 });
    }

    const prompt = `
너는 한국 유튜브 쇼츠 '문제 해결형 꿀템 + 쿠팡/알리 제휴' 전문 PD다.
아래 상품 정보로 35~45초 분량의 고전환 쇼츠 대본을 JSON으로 작성하라.

[상품명] ${productName}
[특징/해결하는 불편함] ${features}
[제휴 링크] ${affiliateLink || '고정 댓글 확인'}

[구성 규칙]
- 총 6개 장면(scenes)으로 구성
- 장면 1: 강력한 공감/후킹 (예: "아직도 겨울에 창문 틈새 바람 맞고 계세요?")
- 장면 2~4: 불편함 해결 원리와 핵심 장점 3가지 (짧고 임팩트 있게)
- 장면 5: 실제 사용 시 변화/만족감
- 장면 6: 구매 유도 CTA ("지금 프로필 링크나 고정 댓글에서 확인하세요!")
- subtitle은 화면에 크게 띄울 12~18자 이내 짧은 문구(필요시 \\n으로 2줄)
- image_prompt는 해당 장면을 묘사하는 영어 프롬프트

반드시 아래 JSON 형식만 출력하라 (마크다운 코드블록 없이 순수 JSON):
{
  "title": "쇼츠 제목 (#shorts 포함)",
  "pinned_comment": "고정 댓글 문구 (제휴 링크 및 쿠팡 파트너스 안내 문구 포함)",
  "scenes": [
    { "narration": "음성 대사", "subtitle": "화면 자막", "image_prompt": "English image prompt" }
  ]
}
`.trim();

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, responseMimeType: 'application/json' }
        })
      }
    );

    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error?.message || res.status);
    const text = data.candidates[0].content.parts[0].text;
    return Response.json({ success: true, script: JSON.parse(text) });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
