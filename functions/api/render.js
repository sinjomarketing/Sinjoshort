export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const { password, script, voice } = await request.json();
    if (env.ACCESS_PASSWORD && password !== env.ACCESS_PASSWORD) {
      return Response.json({ error: '비밀번호가 올바르지 않습니다.' }, { status: 401 });
    }

    const payload = { ...script, voice };
    const ghRes = await fetch(
      `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/render-shorts.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
          'Accept': 'application/vnd.github+json',
          'User-Agent': 'SinjoShorts'
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: { script_json: JSON.stringify(payload) }
        })
      }
    );

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      throw new Error(`GitHub 실행 실패: ${ghRes.status} ${errText}`);
    }

    return Response.json({
      success: true,
      actionsUrl: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions`
    });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
