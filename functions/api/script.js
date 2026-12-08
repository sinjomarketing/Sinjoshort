async function callGeminiJson(apiKey, prompt, temperature = 0.55) {
  const models = [
    'gemini-3.5-flash-lite',
    'gemini-2.0-flash'
  ];

  let lastError = '';
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature,
              responseMimeType: 'application/json'
            }
          })
        }
      );

      const data = await res.json();
      if (res.ok && !data.error) {
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        return JSON.parse(rawText);
      }

      const msg = data?.error?.message || `HTTP ${res.status}`;
      lastError = `${model}: ${msg}`;
      const isTemporary = res.status === 429 || res.status === 503 || /high demand|overloaded/i.test(msg);
      const isModelUnavailable = /no longer available|not found|not available/i.test(msg);

      if (isModelUnavailable) {
        break;
      }
      if (isTemporary && attempt === 0) {
        await new Promise(r => setTimeout(r, 800));
        continue;
      }
      if (!isTemporary) {
        throw new Error(msg);
      }
      break;
    }
  }

  throw new Error(lastError || '모든 모델 호출에 실패했습니다.');
}

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const {
      password,
      productName,
      features,
      affiliateLink,
      stylePreset = 'problem_solving',
      lengthPreset = 'standard',
      itemNo = '01'
    } = await request.json();

    if (env.ACCESS_PASSWORD && password !== env.ACCESS_PASSWORD) {
      return Response.json({ error: '비밀번호가 올바르지 않습니다.' }, { status: 401 });
    }

    if (!productName || !features) {
      return Response.json({ error: '상품명과 핵심 장점을 입력해 주세요.' }, { status: 400 });
    }

    const sceneCountMap = {
      short: 4,
      standard: 6,
      detailed: 8
    };
    const sceneCount = sceneCountMap[lengthPreset] || 6;

    const styleGuideMap = {
      problem_solving: '첫 3초 안에 시청자가 겪는 일상 불편함을 콕 짚고, 제품으로 빠르게 해결되는 과정을 보여주는 3초 후킹·문제해결형 톤',
      honest_review: '자취생·실사용자가 직접 써보고 느낀 장단점과 실용성을 담백하고 현실적으로 전하는 솔직 리뷰형 톤',
      value_comparison: '가성비, 시간/노력 절약, 계절·상황별 활용도를 강조해 왜 지금 이 아이템이 유리한지 짚어주는 가성비 추천형 톤'
    };
    const styleGuide = styleGuideMap[stylePreset] || styleGuideMap.problem_solving;

    const cleanNo = String(itemNo || '01').trim();
    const safeLink = (affiliateLink || '').trim();
    const disclosureLine = '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';

    const prompt = `
너는 한국 유튜브 쇼츠('1분 꿀템 연구소') 기획자이자 카피라이터다.
아래 입력 정보를 바탕으로 쇼츠 대본을 JSON으로 작성하라.

- 상품 번호: ${cleanNo}번
- 상품명: ${productName}
- 해결하는 불편함 / 핵심 장점: ${features}
- 제휴 링크: ${safeLink || '프로필 링크 안내'}
- 스타일 가이드: ${styleGuide}
- 장면 수: 정확히 ${sceneCount}개 장면

작성 규칙:
1. "100% 완치", "무조건 효과", "기적", "최고 보장", 의료/효능 과장 등 오해를 부를 수 있는 과도한 단정 표현은 피하고 자연스럽고 현실적인 표현으로 작성하라.
2. 각 장면(scene)은 3~5초 분량의 짧은 나레이션(narration)과 화면에 띄울 핵심 자막(caption, 12자 내외 권장), 시각 연출 가이드(visual)를 포함하라.
3. 고정 댓글(pinned_comment)에는 "${cleanNo}번 ${productName}" 안내와 함께 시청자가 프로필 링크에서 번호로 찾아보도록 자연스럽게 유도하고, 마지막에 반드시 다음 문구를 포함하라:
"${disclosureLine}"
4. 리틀리/인포크링크 등록용 문구(bio_entry)는 "${cleanNo}번 ${productName}" 형태로 간결하게 작성하라.
5. 과장 표현을 순화하거나 주의한 포인트를 compliance_note에 1~2문장으로 요약하라.

반드시 아래 JSON 스키마만 출력하라 (마크다운 코드블록 금지):
{
  "title": "클릭을 유도하는 짧은 쇼츠 제목",
  "pinned_comment": "고정 댓글 전체 문구",
  "bio_entry": "${cleanNo}번 ${productName}",
  "compliance_note": "과장 표현 순화 및 주의 포인트 요약",
  "scenes": [
    {
      "no": 1,
      "narration": "성우가 읽을 자연스러운 구어체 대본",
      "caption": "화면 강조 자막",
      "visual": "화면 구성 설명"
    }
  ]
}
`.trim();

    const script = await callGeminiJson(env.GEMINI_API_KEY, prompt, 0.55);

    if (!String(script.pinned_comment || '').includes(disclosureLine)) {
      script.pinned_comment = `${(script.pinned_comment || '').trim()}\n\n${disclosureLine}`.trim();
    }
    if (!script.bio_entry) {
      script.bio_entry = `${cleanNo}번 ${productName}`;
    }

    return Response.json({
      success: true,
      script
    });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
