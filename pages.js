// Static hosting adapter. Exports preserve pair IDs and randomized side assignments.
(() => {
  const key = 'qspa-study-pages-v1';
  let state, manifest, storageError, captchaToken = '', widget, sending = false;
  try {
    state = JSON.parse(localStorage.getItem(key) || 'null');
    if (state && (!Array.isArray(state.ballots) || typeof state.id !== 'string')) {
      throw Error('投票记录格式异常，请先导出或联系研究者。');
    }
    state ||= {id: crypto.randomUUID(), ballots: [], session: null};
  } catch (e) {
    storageError = e;
  }
  const panel = document.createElement('div');
  panel.className = 'pages-export';
  panel.innerHTML = '<button id="export-votes" type="button">下载投票文件</button>';
  panel.querySelector('button').title = '下载此浏览器保存的投票，包含本浏览器的历史轮次';
  document.querySelector('main').append(panel);
  document.querySelector('#consent .consent-copy p:last-child').textContent =
    '匿名结果将通过 Web3Forms 发送给研究者，用于学术研究。不填写姓名或邮箱；提交服务和验证码服务可能记录网络信息。可随时退出。';
  document.querySelector('#complete .lead').textContent =
    '点击下方按钮提交本轮结果。';
  const send = document.createElement('button');
  send.id = 'send-results'; send.className = 'primary'; send.textContent = '提交本轮结果';
  document.querySelector('#complete').insertBefore(send, document.querySelector('#again'));
  const compatible = document.createElement('button');
  compatible.id = 'compatible-submit'; compatible.hidden = true;
  compatible.textContent = '换一种方式提交'; compatible.style.marginLeft = '12px';
  document.querySelector('#complete').insertBefore(compatible, document.querySelector('#again'));
  document.querySelector('#again').style.marginLeft = '12px';
  const captcha = document.createElement('div');
  captcha.id = 'submission-captcha'; captcha.style.margin = '18px 0';
  document.querySelector('#complete').insertBefore(captcha, send);
  const honey = document.createElement('input');
  honey.type = 'checkbox'; honey.name = 'botcheck'; honey.tabIndex = -1;
  honey.autocomplete = 'off'; honey.style.display = 'none';
  document.querySelector('#complete').append(honey);
  function render() {
    if (storageError) document.querySelector('#error').textContent = '无法读取浏览器存储，请允许本网站保存数据后重试。';
    document.querySelector('#export-votes').disabled = !!storageError || !state.ballots.length;
    send.disabled = !!storageError || !!state.session?.submitted || sending;
    send.textContent = state?.session?.submitted ? '已提交' : sending ? '正在提交…' : '提交本轮结果';
  }
  function save(next) {
    // Write before advancing the screen; quota/privacy failures must not lose a vote silently.
    localStorage.setItem(key, JSON.stringify(next));
    state = next;
    render();
  }
  function choose(items) { return items[crypto.getRandomValues(new Uint32Array(1))[0] % items.length]; }
  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  async function data() {
    if (!manifest) {
      const response = await fetch('pairs.json');
      if (!response.ok) throw Error('视频列表加载失败，请刷新重试。');
      manifest = await response.json();
      if (!manifest.pairs.length) throw Error('暂无可用视频对。');
    }
    return manifest;
  }
  async function loadCaptcha() {
    const dataset = await data();
    if (!dataset.delivery.access_key || state.session?.submitted) return;
    function mount() {
      if (widget !== undefined) return;
      widget = window.hcaptcha.render(captcha, {
        sitekey: dataset.delivery.hcaptcha_sitekey,
        callback: token => { captchaToken = token; },
        'expired-callback': () => { captchaToken = ''; },
        'error-callback': () => { captchaToken = ''; }
      });
    }
    if (window.hcaptcha) return mount();
    if (document.querySelector('#captcha-script')) return;
    window.studyCaptchaLoaded = mount;
    const script = document.createElement('script');
    script.id = 'captcha-script'; script.async = true;
    script.src = 'https://js.hcaptcha.com/1/api.js?onload=studyCaptchaLoaded&render=explicit&recaptchacompat=off';
    script.onerror = () => { document.querySelector('#error').textContent = '验证码加载失败，请重试或下载投票文件。'; };
    document.head.append(script);
  }
  window.studyCompleted = () => loadCaptcha().catch(e => { document.querySelector('#error').textContent = e.message; });
  window.studyApi = async (path, body) => {
    if (storageError) throw storageError;
    const dataset = await data();
    if (path === '/api/session') {
      captcha.hidden = false;
      captchaToken = '';
      if (window.hcaptcha && widget !== undefined) window.hcaptcha.reset(widget);
      document.querySelector('#complete .lead').textContent = '点击下方按钮提交本轮结果。';
      compatible.hidden = true;
      const plan = dataset.routes?.length ? shuffle(choose(dataset.routes))
        : shuffle(dataset.pairs.map(p => p.id)).slice(0, dataset.session_size || 20);
      save({...state, session: {id: crypto.randomUUID(), version: dataset.version, plan, seen: [], current: null}});
      return {ok: true};
    }
    const session = state.session;
    if (!session || session.version !== dataset.version) throw Error('请刷新页面并开始新一轮投票；已有投票仍可导出。');
    if (path === '/api/next') {
      const total = session.plan.length;
      if (session.seen.length >= total) return {complete: true, done: session.seen.length, total};
      if (!session.current) {
        const pair = dataset.pairs.find(p => p.id === session.plan[session.seen.length]);
        save({...state, session: {...session, current: {
          assignment: crypto.randomUUID(), pair: pair.id,
          flipped: crypto.getRandomValues(new Uint8Array(1))[0] % 2
        }}});
      }
      const current = state.session.current;
      const pair = dataset.pairs.find(p => p.id === current.pair);
      const [a, b] = current.flipped ? [pair.b, pair.a] : [pair.a, pair.b];
      return {assignment: current.assignment, prompt: pair.prompt,
        a: `media/${a}.mp4`, b: `media/${b}.mp4`, duration: pair.duration,
        done: state.session.seen.length, total};
    }
    if (path === '/api/vote') {
      const current = session.current;
      if (!current || body.assignment !== current.assignment) throw Error('请重新加载当前视频对。');
      const criteria = dataset.criteria || ['aesthetics', 'temporal', 'alignment', 'overall'];
      if (!body.votes || Object.keys(body.votes).length !== criteria.length ||
          criteria.some(c => !['A', 'B', 'tie', 'skip'].includes(body.votes[c]))) throw Error('请选择你的偏好。');
      const ballot = {id: crypto.randomUUID(), participant: state.id,
        session: session.id, version: dataset.version, pair: current.pair,
        flipped: current.flipped, vote: body.votes, submitted: Date.now() / 1000};
      save({...state, ballots: [...state.ballots, ballot], session: {
        ...session, seen: [...session.seen, current.pair], current: null
      }});
      return {ok: true};
    }
    throw Error('Unknown study request');
  };
  document.querySelector('#export-votes').onclick = () => {
    const blob = new Blob([JSON.stringify({format: 'qspa-pages-v1', ballots: state.ballots}, null, 2)],
      {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `video-votes-${state.id}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  send.onclick = async () => {
    try {
      const dataset = await data();
      const session = state.session;
      const ballots = state.ballots.filter(b => b.session === session?.id);
      if (!session || session.seen.length !== session.plan.length || ballots.length !== session.plan.length) {
        throw Error('请先完成本轮全部投票。');
      }
      if (sending || session.submitted) return;
      if (!dataset.delivery.access_key) throw Error('在线收票尚未开通，请先下载投票文件。');
      if (!captchaToken) { await loadCaptcha(); throw Error('请先完成提交按钮上方的验证码。'); }
      if (honey.checked) throw Error('提交未通过验证。');
      const endpoint = new URL(dataset.delivery.endpoint);
      if (endpoint.href !== 'https://api.web3forms.com/submit') throw Error('收票地址配置异常。');
      const fields = {
        access_key: dataset.delivery.access_key,
        subject: `视频美学评估 | ${dataset.version} | ${session.id}`,
        from_name: 'Video Aesthetics Study',
        study_version: dataset.version, session_id: session.id,
        number_of_votes: String(ballots.length),
        results_json: JSON.stringify({format: 'qspa-pages-v1', ballots}),
        'h-captcha-response': captchaToken, botcheck: false
      };
      sending = true; render();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      try {
        const body = new FormData();
        for (const [name, value] of Object.entries(fields)) {
          if (name !== 'botcheck') body.append(name, value);
        }
        const response = await fetch(endpoint.href, {method: 'POST',
          body, signal: controller.signal});
        const result = await response.json();
        if (!response.ok || result.success !== true) throw Error('提交服务未接收结果，请重试或下载投票文件。');
        save({...state, session: {...state.session, submitted: true}});
        document.querySelector('#complete .lead').textContent = '本轮结果已提交。感谢参与。';
        document.querySelector('#error').textContent = '';
        captcha.hidden = true;
      } finally {
        clearTimeout(timeout); sending = false;
        if (!state.session.submitted && window.hcaptcha && widget !== undefined) {
          captchaToken = ''; window.hcaptcha.reset(widget);
        }
        render();
      }
    } catch (e) {
      if (e instanceof TypeError || e.name === 'AbortError') compatible.hidden = false;
      document.querySelector('#error').textContent = e.name === 'AbortError'
        ? '提交超时，投票已保留。请重试或换一种方式提交。'
        : e instanceof TypeError ? '网络连接失败，投票已保留。请重试或换一种方式提交。' : e.message;
    }
  };
  compatible.onclick = async () => {
    try {
      const dataset = await data(), session = state.session;
      const ballots = state.ballots.filter(b => b.session === session?.id);
      if (!session || ballots.length !== session.plan.length || session.seen.length !== session.plan.length) throw Error('请先完成本轮投票。');
      if (!captchaToken) throw Error('请重新完成验证码。');
      if (honey.checked) throw Error('提交未通过验证。');
      const form = document.createElement('form');
      form.method = 'POST'; form.action = 'https://api.web3forms.com/submit';
      const fields = {access_key: dataset.delivery.access_key,
        subject: `视频美学评估 | ${dataset.version} | ${session.id}`, from_name: 'Video Aesthetics Study',
        study_version: dataset.version, session_id: session.id, number_of_votes: String(ballots.length),
        results_json: JSON.stringify({format:'qspa-pages-v1', ballots}),
        'h-captcha-response': captchaToken,
        redirect: `${location.origin}${location.pathname}?receipt=${encodeURIComponent(session.id)}`};
      for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement('input'); input.type = 'hidden';
        input.name = name; input.value = value; form.append(input);
      }
      document.body.append(form); form.submit();
    } catch (e) { document.querySelector('#error').textContent = e.message; }
  };
  const receipt = new URLSearchParams(location.search).get('receipt');
  if (!storageError && receipt && receipt === state.session?.id && state.session.plan?.length &&
      state.session.seen.length === state.session.plan.length) {
    try {
      save({...state, session: {...state.session, submitted: true}});
      history.replaceState(null, '', location.pathname);
    } catch (e) { document.querySelector('#error').textContent = e.message; }
  }
  if (!storageError && state.session?.plan?.length &&
      state.session.seen.length === state.session.plan.length) {
      document.querySelector('#consent').hidden = true;
      document.querySelector('#complete').hidden = false;
      if (state.session.submitted) document.querySelector('#complete .lead').textContent = '本轮结果已提交。感谢参与。';
      document.querySelector('#progress').textContent = '投票完成';
      window.studyCompleted();
  }
  render();
})();
