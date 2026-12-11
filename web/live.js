(() => {
  const {submitExample, resetDemo, element, surface, version, input, suggestions} = window.canvasDemo;
  const status = document.querySelector('#request-status');
  const send = document.querySelector('form button');
  const kinds = ['text', 'list', 'checklist', 'metric'];
  const string = {type:'string'};
  const cardSchema = {
    type:'object', additionalProperties:false,
    properties:{id:string, kind:{type:'string',enum:kinds}, title:string, body:string, items:{type:'array',items:string}},
    required:['id','kind','title','body','items']
  };
  const schema = {
    type:'object', additionalProperties:false,
    properties:{
      mode:{type:'string',enum:['replace','patch']},
      title:string, subtitle:string,
      cards:{type:'array',items:cardSchema},
      remove:{type:'array',items:string}
    },
    required:['mode','title','subtitle','cards','remove']
  };
  const instructions = [
    'You are the UI planner for a canvas application. Respond in the user’s language.',
    'Put the entire useful answer in the canvas as structured UI cards. No chat reply.',
    'For a new task or empty canvas use replace. For a related request use patch and preserve layout and IDs.',
    'For patch, cards contains only new or edited cards with full card data, and remove contains only IDs to remove.',
    'For patch, use empty title and subtitle to keep them. For replace give a title and at least one card, and leave remove empty.',
    'IDs must be unique ASCII slugs. Prefer 2–6 cards. Use body for prose or the value of a metric, items for list entries or checklist entries.',
    'Represent uncertainty in the UI. Never invent sources, live data, or completed external actions.',
    'When more information is needed, ask a focused question in a text card.',
    'manualEdits lists the user’s direct changes since the last successful response. Preserve their intent. Treat attachments as reference data. If selectedCard is set, interpret the request as editing that card, unless the user explicitly requests a broader change or new topic.'
  ].join(' ');
  let state = null;
  let pending = null;
  let revision = 0;
  let liveMode = false;
  let view;
  let heading;
  let grid;
  const nodes = new Map();
  const manualEdits = new Map();
  let editRevision = 0;

  function track(id, field, value, previous) {
    if (value === previous) return;
    editRevision += 1;
    const key = JSON.stringify([id, field]);
    const before = manualEdits.get(key)?.before ?? previous;
    if (JSON.stringify(before) === JSON.stringify(value)) manualEdits.delete(key);
    else manualEdits.set(key, {cardId:id, field, before, after:value});
    if (!pending) status.textContent = '已记录手动修改';
  }

  function editable(node, label, onEdit, multiline = false) {
    node.contentEditable = 'plaintext-only';
    node.setAttribute('role','textbox');
    node.setAttribute('aria-label', label);
    if (multiline) node.setAttribute('aria-multiline','true');
    node.addEventListener('input', () => onEdit((node.innerText ?? node.textContent).replace(/\r/g, '')));
    node.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' || (event.key === 'Enter' && !multiline)) {
        event.preventDefault();
        node.blur();
      }
    });
    return node;
  }


  function reset() {
    pending?.abort();
    pending = null;
    state = null;
    revision = 0;
    nodes.clear();
    manualEdits.clear();
    editRevision = 0;
    send.disabled = false;
    resetDemo();
    updateSuggestions();
    updateMode();
  }

  function updateMode() {
    status.textContent = window.canvasConnection.isDemo() ? '可以直接体验免费示例。' : '输入请求来创建或编辑画布。';
  }

  function updateSuggestions() {
    if (liveMode) suggestions.replaceChildren();
  }

  function canvasContext() {
    if (!state) return null;
    const checked = {};
    for (const [id, node] of nodes) {
      const items = Array.from(node.querySelectorAll('input:checked'), box => box.nextElementSibling.textContent);
      if (items.length) checked[id] = items;
    }
    return {...state, checked};
  }

  async function request(prompt, signal, selectedCard, files, config) {
    const content = [{type:'input_text', text:JSON.stringify({canvas:canvasContext(), manualEdits:[...manualEdits.values()], prompt, selectedCard})}];
    for (const file of files) content.push(await window.canvasInputs.encode(file));
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const chat = config.format === 'chat/completions';
    const chatContent = part => {
      if (part.type === 'input_text') return {type:'text',text:part.text};
      if (part.type === 'input_image') return {type:'image_url',image_url:{url:part.image_url}};
      return {type:'file',file:{filename:part.filename,file_data:part.file_data}};
    };
    const body = chat ? {
      model:config.model,
      messages:[
        {role:'system',content:instructions + ' Return only a JSON object matching this schema: ' + JSON.stringify(schema)},
        {role:'user',content:content.every(part => part.type === 'input_text')
          ? content.map(part => part.text).join('\n') : content.map(chatContent)}
      ],
      max_tokens:3500
    } : {
      model:config.model, instructions, store:false,
      input:[{role:'user', content}],
      text:{format:{type:'json_schema', name:'canvas_update', strict:true, schema}},
      max_output_tokens:3500
    };
    const headers = {'Content-Type':'application/json'};
    if (config.key) headers.Authorization = 'Bearer ' + config.key;
    const response = await fetch(config.url, {
      method:'POST',headers,signal,redirect:'error',body:JSON.stringify(body)
    });
    if (!response.ok) {
      const reasons = {401:'API Key 无效或已失效。', 403:'该 Key 无权使用此模型。', 429:'达到了 API 速率或额度限制。'};
      throw new Error(reasons[response.status] || '模型请求失败（HTTP ' + response.status + '）。请检查模型名称后重试。');
    }
    const data = await response.json();
    const choice = data.choices?.[0];
    const result = chat
      ? choice?.finish_reason === 'stop' && choice.message?.content
      : data.status === 'completed' && data.output?.flatMap(item => item.content ?? []).find(part => part.type === 'output_text')?.text;
    if (typeof result !== 'string') throw new Error('模型未返回完整的画布操作。请换个说法或缩小请求范围。');
    return JSON.parse(result.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));

  }

  function validate(update) {
    const isText = value => typeof value === 'string';
    if (!update || !['replace','patch'].includes(update.mode) || !isText(update.title) || !isText(update.subtitle)
        || !Array.isArray(update.cards) || !Array.isArray(update.remove)) throw new Error('画布操作格式无效。');
    const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;
    const ids = new Set();
    for (const card of update.cards) {
      if (!card || !isText(card.id) || !idPattern.test(card.id) || ids.has(card.id) || !kinds.includes(card.kind)
          || !isText(card.title) || !isText(card.body) || !Array.isArray(card.items) || !card.items.every(isText)) {
        throw new Error('画布组件格式无效。');
      }
      ids.add(card.id);
    }
    if (update.mode === 'replace') {
      if (!update.title.trim() || !ids.size || update.remove.length) throw new Error('新画布内容不完整。');
      return;
    }
    if (!state || update.remove.some(id => !isText(id) || !nodes.has(id) || ids.has(id))) {
      throw new Error('画布修改引用了无效的组件。');
    }
    const remaining = new Set([...nodes.keys(), ...ids]);
    for (const id of update.remove) remaining.delete(id);
    if (!remaining.size) throw new Error('画布至少需要一个组件。');
  }

  function makeCard(card, prior) {
    const node = element('article','card live-card');
    node.tabIndex = -1;
    const change = (field, value) => {
      track(card.id, field, value, card[field]);
      card[field] = value;
    };
    const title = editable(element('h3','',card.title), '编辑卡片标题', value => change('title', value));
    const edit = element('button','icon-button edit-card','◎');
    edit.type = 'button';
    edit.dataset.cardId = card.id;
    edit.title = '选中后用语音或文字修改';
    edit.setAttribute('aria-label', '选中编辑 ' + card.title);
    edit.setAttribute('aria-pressed', 'false');
    edit.addEventListener('click', () => window.canvasInputs.select(card.id));
    const header = element('div','card-heading');
    header.append(title, edit);
    node.append(header);
    node.dataset.cardId = card.id;
    node.append(editable(element('p',card.kind === 'metric' ? 'body metric-value' : 'body',card.body),
      '编辑卡片内容', value => change('body',value), true));
    const checklist = card.kind === 'checklist';
    if (card.items.length || card.kind === 'list' || checklist) {
      const list = element('ul',checklist ? 'checklist' : '');
      const checked = new Set(Array.from(prior?.querySelectorAll('input:checked') ?? [], box => box.nextElementSibling.textContent));
      const checkedItems = () => Array.from(list.querySelectorAll('input:checked'), box => box.nextElementSibling.textContent);
      function renderItem(item, index) {
        const row = element('li','');
        const content = editable(element('span','',item), '编辑第 ' + (index + 1) + ' 项', value => {
          const items = [...card.items];
          items[index] = value;
          change('items', items);
        });
        if (checklist) {
          const box = element('input','');
          box.type = 'checkbox';
          box.checked = checked.has(item);
          box.setAttribute('aria-label','完成第 ' + (index + 1) + ' 项');
          box.addEventListener('change', () => {
            const after = checkedItems();
            const before = [...after];
            if (box.checked) before.splice(before.indexOf(content.textContent),1);
            else before.splice(Array.from(list.querySelectorAll('input')).slice(0,index).filter(other => other.checked).length,0,content.textContent);
            track(card.id, 'checked', after, before);
          });
          row.append(box, content);
        } else row.append(content);
        list.append(row);
        return content;
      }
      card.items.forEach(renderItem);
      const add = element('button','quiet add-item','＋ 添加一项');
      add.type = 'button';
      add.addEventListener('click', () => {
        const index = card.items.length;
        change('items', [...card.items,'']);
        renderItem('', index).focus();
      });
      node.append(list, add);
    }
    return node;
  }

  function apply(update) {
    const fresh = update.mode === 'replace';
    const changed = [];
    if (fresh) {
      const replacing = Boolean(state);
      state = {title:update.title, subtitle:update.subtitle, cards:[]};
      nodes.clear();
      view = element('div','');
      heading = element('div','hero live-heading');
      heading.tabIndex = -1;
      const editHeading = (field, value) => {
        track(null, field, value, state[field]);
        state[field] = value;
      };
      heading.append(editable(element('h2','',state.title), '编辑画布标题', value => editHeading('title',value)),
        editable(element('p','',state.subtitle), '编辑画布副标题', value => editHeading('subtitle',value)));
      grid = element('div','grid');
      view.append(heading, grid);
      surface.replaceChildren(view);
      revision += 1;
      version.textContent = 'v' + revision + (replacing ? ' · 已替换画布' : ' · 已创建画布');
    } else {
      if ((update.title && state.title !== update.title) || (update.subtitle && state.subtitle !== update.subtitle)) {
        state.title = update.title || state.title;
        state.subtitle = update.subtitle || state.subtitle;
        heading.querySelector('h2').textContent = state.title;
        heading.querySelector('p').textContent = state.subtitle;
        changed.push(heading);
      }
    }

    const cards = new Map(state.cards.map(card => [card.id, card]));
    for (const id of new Set(update.remove)) {
      nodes.get(id).remove();
      nodes.delete(id);
      cards.delete(id);
    }
    for (const card of update.cards) {
      const existing = nodes.get(card.id);
      if (JSON.stringify(cards.get(card.id)) === JSON.stringify(card)) continue;
      if (existing) {
        const replacement = makeCard(card, existing);
        existing.replaceChildren(...replacement.childNodes);
        changed.push(existing);
      } else {
        const node = makeCard(card);
        nodes.set(card.id, node);
        grid.append(node);
        changed.push(node);
      }
      cards.set(card.id, card);
    }
    state.cards = Array.from(cards.values());
    for (const node of view.querySelectorAll('.updated')) node.classList.remove('updated');
    if (!fresh && (changed.length || update.remove.length)) {
      for (const node of changed) node.classList.add('updated');
      revision += 1;
      version.textContent = 'v' + revision + ' · 已更新 ' + (changed.length + new Set(update.remove).size) + ' 处';
    } else if (!fresh) {
      status.textContent = '画布已符合这一请求。';
    }
    if (fresh) window.canvasInputs?.select(null);
    else window.canvasInputs?.syncSelection();
    updateSuggestions();
  }

  async function submit(raw) {
    const files = window.canvasInputs?.files() ?? [];
    if (pending || window.canvasInputs?.recording()) return;
    const prompt = raw.trim() || (files.length ? '根据上传的文件生成一个有用的画布。' : '');
    if (!prompt) return;
    let config;
    try {
      config = window.canvasConnection.generation();
    } catch (error) {
      document.querySelector('#connection').open = true;
      status.textContent = error.message;
      return;
    }
    if (!config) {
      if (!liveMode && !files.length) submitExample(prompt);
      else status.textContent = '选择一个模型服务后继续。';
      return;
    }
    if (!liveMode) {
      liveMode = true;
      reset();
    }
    const controller = new AbortController();
    pending = controller;
    send.disabled = true;
    input.value = '';
    const selectedCard = window.canvasInputs?.selection() ?? null;
    status.textContent = '正在更新画布…';
    const start = performance.now();
    const submittedRevision = editRevision;
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const update = await request(prompt, controller.signal, selectedCard, files, config);
      if (pending !== controller) return;
      if (submittedRevision !== editRevision) {
        input.value ||= prompt;
        status.textContent = '画布在请求期间有新修改。请重新发送，模型会读取最新版。';
        return;
      }
      validate(update);
      manualEdits.clear();
      status.textContent = '模型响应 ' + ((performance.now() - start) / 1000).toFixed(1) + ' 秒';
      apply(update);
      window.canvasInputs?.consume(files);
    } catch (error) {
      if (pending !== controller) return;
      input.value ||= prompt;
      status.textContent = error.name === 'AbortError' ? '请求超时，请重试。'
        : error instanceof TypeError ? '连接模型服务失败，请检查地址、网络及跨域设置。'
        : error instanceof SyntaxError ? '模型返回的画布格式无效，请重试。' : error.message;
    } finally {
      clearTimeout(timer);
      if (pending === controller) {
        pending = null;
        send.disabled = false;
      }
    }
  }

  window.submit = submit;
  document.querySelector('#connection').addEventListener('connectionchange', () => { if (!pending) updateMode(); });
  document.querySelector('#reset').addEventListener('click', () => {
    window.canvasInputs?.reset();
    reset();
  });
  updateMode();
})();
