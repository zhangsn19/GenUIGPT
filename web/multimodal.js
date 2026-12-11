(() => {
  const {element, input, surface, openPrompt} = window.canvasDemo;
  const fileInput = document.querySelector('#files');
  const attachmentList = document.querySelector('#attachments');
  const recordButton = document.querySelector('#record');
  const targetLabel = document.querySelector('#edit-target');
  const status = document.querySelector('#request-status');
  const attachments = [];
  let selection = null;
  let recording = null;
  const maxTotal = 12 * 1024 * 1024;
  const supported = /\.(pdf|txt|md|csv|json|png|jpe?g|webp)$/i;
  const textFile = /\.(txt|md|csv|json)$/i;

  function renderFiles() {
    attachmentList.replaceChildren();
    for (const file of attachments) {
      const chip = element('button','quiet file-chip',file.name + ' ×');
      chip.type = 'button';
      chip.setAttribute('aria-label','移除 ' + file.name);
      chip.addEventListener('click', () => consume([file]));
      attachmentList.append(chip);
    }
  }

  function consume(files) {
    for (const file of files) {
      const index = attachments.indexOf(file);
      if (index >= 0) attachments.splice(index, 1);
    }
    renderFiles();
  }

  document.querySelector('#attach').addEventListener('click', () => fileInput.click());
  function addFiles(files) {
    let problem = '';
    for (const file of files) {
      if (!supported.test(file.name)) {
        problem = '支持 PDF、图片、TXT、Markdown、CSV 和 JSON。';
        continue;
      }
      const total = attachments.reduce((sum, item) => sum + item.size, file.size);
      if (total > maxTotal || attachments.length >= 4 || (textFile.test(file.name) && file.size > 128 * 1024)) {
        problem = '最多 4 个附件、合计 12 MB。单个文本文件最多 128 KB。';
        continue;
      }
      attachments.push(file);
    }
    renderFiles();
    if (attachments.length) openPrompt();
    if (problem) status.textContent = problem;
  }
  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  });
  const overlay = document.querySelector('#drop-overlay');
  const isFileDrag = event => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  let dragDepth = 0;
  document.addEventListener('dragenter', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth += 1;
    overlay.hidden = false;
  });
  document.addEventListener('dragover', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('dragleave', event => {
    if (!isFileDrag(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay.hidden = true;
  });
  document.addEventListener('drop', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth = 0;
    overlay.hidden = true;
    addFiles(event.dataTransfer.files);
  });

  function syncSelection() {
    const selected = [...surface.querySelectorAll('.live-card')].find(card => card.dataset.cardId === selection);
    if (!selected) selection = null;
    for (const card of surface.querySelectorAll('.live-card')) {
      card.classList.toggle('selected-card', card === selected);
      card.querySelector('.edit-card').setAttribute('aria-pressed', String(card === selected));
    }
    targetLabel.hidden = !selected;
    targetLabel.replaceChildren();
    if (!selected) return;
    targetLabel.append(element('span','', '编辑「' + selected.querySelector('h3').textContent + '」'));
    const clear = element('button','quiet','取消选中');
    clear.type = 'button';
    clear.addEventListener('click', () => select(null));
    targetLabel.append(clear);
  }

  function select(id) {
    selection = id;
    syncSelection();
    if (id) { openPrompt(false); recordButton.focus(); }
  }

  async function encode(file) {
    if (textFile.test(file.name)) {
      return {type:'input_text',text:'附件 ' + JSON.stringify(file.name) + '\n' + await file.text()};
    }
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('无法读取附件 ' + file.name));
      reader.readAsDataURL(file);
    });
    if (/\.pdf$/i.test(file.name)) {
      return {type:'input_file',filename:file.name,file_data:'data:application/pdf;base64,' + data};
    }
    const format = /\.png$/i.test(file.name) ? 'png' : /\.webp$/i.test(file.name) ? 'webp' : 'jpeg';
    return {type:'input_image',image_url:'data:image/' + format + ';base64,' + data,detail:'auto'};
  }

  function release(session) {
    clearTimeout(session.timer);
    session.stream?.getTracks().forEach(track => track.stop());
    if (recording !== session) return;
    recording = null;
    recordButton.disabled = false;
    recordButton.setAttribute('aria-label','开始录音');
    recordButton.setAttribute('aria-pressed','false');
  }

  async function transcribe(session) {
    clearTimeout(session.timer);
    session.stream.getTracks().forEach(track => track.stop());
    if (recording !== session) return;
    recordButton.setAttribute('aria-label','正在转写');
    recordButton.disabled = true;
    status.textContent = '正在转写录音…';
    session.timer = setTimeout(() => session.controller.abort(), 45000);
    try {
      if (!session.chunks.length) throw new Error('没有录到声音，请再试一次。');
      const type = session.recorder.mimeType || session.chunks[0].type || 'audio/webm';
      const ext = type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm';
      const body = new FormData();
      body.append('file',new Blob(session.chunks,{type}), 'voice.' + ext);
      body.append('model',session.config.model);
      const response = await fetch(session.config.url,{
        method:'POST',headers:session.config.key ? {Authorization:'Bearer ' + session.config.key} : {},body,signal:session.controller.signal,redirect:'error'
      });
      if (!response.ok) throw new Error('语音转写失败（HTTP ' + response.status + '）。请检查 Key 和 API 额度。');
      const result = await response.json();
      if (recording !== session) return;
      const transcript = result.text?.trim();
      if (!transcript) throw new Error('没有识别到内容，请再说一次。');
      input.value = [input.value.trim(), transcript].filter(Boolean).join(' ');
      openPrompt();
      status.textContent = '已转写，可编辑后发送。';
    } catch (error) {
      if (recording === session) status.textContent = error.name === 'AbortError' ? '语音转写超时，请重试。' : error.message;
    } finally {
      release(session);
    }
  }

  async function toggleRecording() {
    if (recording?.recorder?.state === 'recording') {
      recording.recorder.stop();
      return;
    }
    if (recording) return;
    let config;
    try { config = window.canvasConnection.audio(); }
    catch (error) { status.textContent = error.message; return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status.textContent = '当前页面无法访问麦克风，请在 HTTPS 或 localhost 打开。';
      return;
    }
    const session = {config,chunks:[],controller:new AbortController()};
    recording = session;
    recordButton.disabled = true;
    status.textContent = '正在等待麦克风权限…';
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({audio:true});
      if (recording !== session) return release(session);
      session.recorder = new MediaRecorder(session.stream);
      session.recorder.addEventListener('dataavailable', event => {
        if (event.data.size) session.chunks.push(event.data);
      });
      session.recorder.addEventListener('stop', () => transcribe(session),{once:true});
      session.recorder.addEventListener('error', () => {
        if (recording === session) status.textContent = '录音中断，请重试。';
        release(session);
      },{once:true});
      session.recorder.start();
      session.timer = setTimeout(() => {
        if (session.recorder.state === 'recording') session.recorder.stop();
      }, 90000);
      recordButton.disabled = false;
      recordButton.setAttribute('aria-label','停止录音');
      recordButton.setAttribute('aria-pressed','true');
      status.textContent = selection ? '正在录制卡片编辑指令…' : '正在录音…';
    } catch {
      if (recording === session) status.textContent = '无法启动麦克风，请检查浏览器的麦克风权限。';
      release(session);
    }
  }

  recordButton.addEventListener('click', toggleRecording);
  window.canvasInputs = {
    files:() => [...attachments], consume, encode, selection:() => selection, select, syncSelection,
    recording:() => recording !== null,
    reset() {
      if (recording) {
        recording.controller.abort();
        release(recording);
      }
      consume([...attachments]);
      select(null);
    }
  };
})();
