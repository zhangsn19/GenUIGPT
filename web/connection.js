(() => {
  const field = name => document.getElementById(name);
  const provider = field('provider');
  const endpoint = field('endpoint');
  const protocol = field('protocol');
  const model = field('model');
  const key = field('api-key');
  const audioEndpoint = field('audio-endpoint');
  const audioKey = field('audio-key');
  const openAI = 'https://api.openai.com/v1';
  const presets = {
    demo: {label:'免费示例',tip:'无需 Key，点击示例即可体验画布局部更新。'},
    openrouter: {label:'OpenRouter 免费',base:'https://openrouter.ai/api/v1',format:'chat/completions',model:'openrouter/free',tip:'使用 OpenRouter 免费模型池，需注册并创建免费的 API Key。额度和附件能力由服务决定。'},
    openai: {label:'OpenAI',base:openAI,format:'responses',model:'gpt-4.1-mini',tip:'填写 API 可用的模型 ID。API 和桌面客户端的模型列表可能不同。'},
    ollama: {label:'Ollama 本地',base:'http://localhost:11434/v1',format:'chat/completions',model:'qwen3:4b',tip:'先运行 Ollama 并下载对应模型。浏览器跨域访问需要将应用来源加入 OLLAMA_ORIGINS（桌面版为 genui://canvas）。'},
    custom: {label:'自定义 API',base:'',format:'chat/completions',model:'',tip:'填写兼容接口的完整地址或 Base URL。无鉴权的服务可将 Key 留空。'}
  };

  function urlFor(raw, route) {
    let url;
    try { url = new URL(raw); } catch { throw new Error('请输入完整的 API 地址。'); }
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
      throw new Error('API 地址须用 HTTPS，本机地址可用 HTTP。');
    }
    if (url.username || url.password || url.hash) throw new Error('API 地址不能含内嵌凭证或片段。');
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/(responses|chat\/completions|audio\/transcriptions)$/, '') + '/' + route;
    return url;
  }

  function generation() {
    if (provider.value === 'demo') return null;
    if (!model.value.trim()) throw new Error('请填写 API 模型 ID。');
    if (['openai','openrouter'].includes(provider.value) && !key.value.trim()) throw new Error('请填写该服务的 API Key。');
    return {url:urlFor(endpoint.value.trim(),protocol.value),format:protocol.value,model:model.value.trim(),key:key.value.trim()};
  }

  function audio() {
    const generationBase = endpoint.value.trim();
    const url = urlFor(audioEndpoint.value.trim() || (provider.value === 'openai' ? generationBase : openAI), 'audio/transcriptions');
    let shared = false;
    if (generationBase && provider.value !== 'demo') {
      try { shared = urlFor(generationBase,'audio/transcriptions').href === url.href; }
      catch { /* A separate audio service can work while generation is unconfigured. */ }
    }
    const token = audioKey.value.trim() || (shared ? key.value.trim() : '');
    if (url.origin === 'https://api.openai.com' && !token) {
      field('connection').open = true;
      field('audio-settings').open = true;
      throw new Error('请在「语音转写连接」填写 OpenAI API Key，或选择其他转写服务。');
    }
    return {url, key:token, model:field('audio-model').value.trim() || 'gpt-4o-mini-transcribe'};
  }

  function updatePreset() {
    const preset = presets[provider.value];
    field('provider-fields').hidden = provider.value === 'demo';
    field('provider-tip').textContent = preset.tip;
    field('mode').textContent = preset.label;
    endpoint.value = preset.base || '';
    protocol.value = preset.format || 'responses';
    model.value = preset.model || '';
    key.value = '';
    field('connection').dispatchEvent(new Event('connectionchange'));
  }
  provider.addEventListener('change', updatePreset);
  endpoint.addEventListener('change', () => { key.value = ''; });
  audioEndpoint.addEventListener('change', () => { audioKey.value = ''; });
  updatePreset();
  window.canvasConnection = {generation,audio,isDemo:() => provider.value === 'demo'};
})();
