// Static hosting adapter. Exports preserve pair IDs and randomized side assignments.
(() => {
  const key = 'qspa-study-pages-v1';
  let state, manifest, storageError;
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
  panel.innerHTML = '<p>投票仅保存在此浏览器。完成后请下载投票文件并发给研究者，网页不会自动上传。</p><p id="saved-count" role="status"></p><button id="export-votes" type="button">下载投票文件</button>';
  document.querySelector('main').append(panel);
  document.querySelector('#consent .consent-copy p:last-child').textContent =
    '投票匿名保存在此浏览器，用于学术研究；可随时退出。完成后请下载投票文件并发给研究者。';
  document.querySelector('#complete .lead').textContent =
    '投票已保存在此浏览器。请下载投票文件并发给研究者。';
  function render() {
    document.querySelector('#saved-count').textContent = storageError
      ? '无法读取浏览器存储，请允许本网站保存数据后重试。'
      : `此浏览器已保存 ${state.ballots.length} 票`;
    document.querySelector('#export-votes').disabled = !!storageError || !state.ballots.length;
  }
  function save(next) {
    // Write before advancing the screen; quota/privacy failures must not lose a vote silently.
    localStorage.setItem(key, JSON.stringify(next));
    state = next;
    render();
  }
  function choose(items) { return items[crypto.getRandomValues(new Uint32Array(1))[0] % items.length]; }
  async function data() {
    if (!manifest) {
      const response = await fetch('pairs.json');
      if (!response.ok) throw Error('视频列表加载失败，请刷新重试。');
      manifest = await response.json();
      if (!manifest.pairs.length) throw Error('暂无可用视频对。');
    }
    return manifest;
  }
  window.studyApi = async (path, body) => {
    if (storageError) throw storageError;
    const dataset = await data();
    if (path === '/api/session') {
      save({...state, session: {id: crypto.randomUUID(), version: dataset.version, seen: [], current: null}});
      return {ok: true};
    }
    const session = state.session;
    if (!session || session.version !== dataset.version) throw Error('请刷新页面并开始新一轮投票；已有投票仍可导出。');
    if (path === '/api/next') {
      const total = Math.min(20, dataset.pairs.length);
      if (session.seen.length >= total) return {complete: true, done: session.seen.length, total};
      if (!session.current) {
        const pair = choose(dataset.pairs.filter(p => !session.seen.includes(p.id)));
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
      const criteria = ['aesthetics', 'temporal', 'alignment', 'overall'];
      if (!body.votes || Object.keys(body.votes).length !== criteria.length ||
          criteria.some(c => !['A', 'B', 'tie', 'skip'].includes(body.votes[c]))) throw Error('请完成四项投票。');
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
  render();
})();
