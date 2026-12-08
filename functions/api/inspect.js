async function callGeminiJson(apiKey, prompt, temperature = 0.3) {
  const models = [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite'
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
    const { password, url } = await request.json();
    if (env.ACCESS_PASSWORD && password !== env.ACCESS_PASSWORD) {
      return Response.json({ error: '비밀번호가 올바르지 않습니다.' }, { status: 401 });
    }

    if (!url || !/^https?:\/\//i.test(url.trim())) {
      return Response.json({ error: '올바른 http/https 상품 링크를 입력해 주세요.' }, { status: 400 });
    }

    const targetUrl = url.trim();
    let pageSnippet = '';

    try {
      const pageRes = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        redirect: 'follow'
      });

      const html = await pageRes.text();
      const finalUrl = pageRes.url || targetUrl;

      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([\s\S]*?)["']/i)
        || html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+property=["']og:title["']/i);
      const ogDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i)
        || html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i)
        || html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["']/i);

      const cleanText = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 2500);

      pageSnippet = [
        `요청 URL: ${targetUrl}`,
        `최종 URL: ${finalUrl}`,
        `HTTP 상태: ${pageRes.status}`,
        `HTML title: ${titleMatch ? titleMatch[1].trim() : ''}`,
        `og:title: ${ogTitleMatch ? ogTitleMatch[1].trim() : ''}`,
        `meta description: ${ogDescMatch ? ogDescMatch[1].trim() : ''}`,
        `본문 일부: ${cleanText}`
      ].join('\n');
    } catch (fetchErr) {
      pageSnippet = `요청 URL: ${targetUrl}\n직접 페이지 본문 조회 실패(${fetchErr.message}). URL 및 주소 구조 기반으로 추정 분석하세요.`;
    }

    const prompt = `
너는 한국 커머스/쇼츠 상품 분석가다.
아래 웹페이지 정보를 바탕으로 쇼츠 기획 입력용 [상품명]과 [해결하는 불편함 / 핵심 장점]을 추출하라.
페이지에 명확한 상품명이 보이지 않거나 차단된 경우에도 억지로 지어낸 허위 스펙 대신 URL/메타/문맥에서 파악되는 범위 내에서 간결하고 실용적으로 작성하라.

${pageSnippet}

반드시 아래 JSON 형식만 출력하라 (마크다운 코드블록 없이 순수 JSON):
{
  "productName": "간결하고 명확한 상품명",
  "features": "해결하는 불편함, 핵심 장점, 특징을 쉼표로 구분한 요약 문장"
}
`.trim();

    const parsed = await callGeminiJson(env.GEMINI_API_KEY, prompt, 0.3);

    return Response.json({
      success: true,
      productName: parsed.productName || '',
      features: parsed.features || ''
    });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
