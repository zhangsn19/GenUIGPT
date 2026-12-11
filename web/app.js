const templates = {
  travel: {
    tag:'周末旅行', title:'杭州周末计划', subtitle:'两天一夜 · 西湖与老城区', metricLabel:'人均预算', metric:'¥ 1,200',
    first:['周六','西湖慢游','上午沿苏堤步行','下午逛中国丝绸博物馆','傍晚去湖滨看日落'],
    second:['周日','老城漫步','上午逛小河直街','下午去京杭大运河博物院','傍晚返程']
  },
  fitness: {
    tag:'运动安排', title:'新手健身计划', subtitle:'每周两练 · 全身力量', metricLabel:'每次训练', metric:'30 分钟',
    first:['训练 A','下肢与核心','自重深蹲 · 2 组 × 10 次','臀桥 · 2 组 × 12 次','平板支撑 · 2 组 × 20 秒'],
    second:['训练 B','上肢与核心','斜板俯卧撑 · 2 组 × 8 次','弹力带划船 · 2 组 × 10 次','死虫式 · 2 组 × 8 次']
  }
};
const examples = {
  create:'帮我做一份杭州周末旅行计划',
  budget:'把预算改成 800 元',
  rain:'周日下午换成室内活动',
  fitness:'换个话题，做一份新手健身计划',
  duration:'每次训练改成 20 分钟'
};
const surface = document.querySelector('#surface');
const statusLine = document.querySelector('#request-status');
const input = document.querySelector('#prompt');
const version = document.querySelector('#version');
const suggestions = document.querySelector('#examples');
const empty = surface.firstElementChild;
let topic = null;
let revision = 0;
let generation = 0;

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function message(value, user = false) {
  if (!user) statusLine.textContent = value;
}

const promptForm = document.querySelector('#prompt-form');
const promptToggle = document.querySelector('#toggle-prompt');
function openPrompt(focus = true) {
  promptForm.hidden = false;
  promptToggle.hidden = true;
  promptToggle.setAttribute('aria-expanded','true');
  if (focus) input.focus();
}
promptToggle.addEventListener('click', () => openPrompt());
document.querySelector('#empty-prompt').addEventListener('click', () => openPrompt());
input.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  promptForm.hidden = true;
  promptToggle.hidden = false;
  promptToggle.setAttribute('aria-expanded','false');
  promptToggle.focus();
});

function showExamples() {
  suggestions.replaceChildren();
  const keys = topic === 'travel' ? ['budget', 'rain', 'fitness']
    : topic === 'fitness' ? ['duration', 'create'] : [];
  for (const key of keys) {
    const button = element('button', '', examples[key]);
    button.type = 'button';
    button.addEventListener('click', () => submit(examples[key]));
    suggestions.append(button);
  }
}

function createCard(id, [label, title, ...items]) {
  const card = element('article', 'card');
  card.id = id;
  card.tabIndex = -1;
  const list = element('ul', '');
  for (const item of items) list.append(element('li', '', item));
  card.append(element('span','tag',label), element('h3','',title), list);
  return card;
}

function render(nextTopic) {
  const data = templates[nextTopic];
  const canvas = element('div', '');
  const hero = element('div', 'hero');
  const heading = element('div', '');
  heading.append(element('span', 'tag', data.tag), element('h2','',data.title), element('p','',data.subtitle));
  const metric = element('div', 'metric');
  metric.id = 'metric';
  metric.tabIndex = -1;
  metric.append(element('span', 'tag', data.metricLabel), element('strong', '', data.metric));
  hero.append(heading, metric);
  const grid = element('div', 'grid');
  grid.append(createCard('first', data.first), createCard('second', data.second));
  canvas.append(hero, grid);
  for (const field of canvas.querySelectorAll('strong, h2, h3, p, li')) {
    field.contentEditable = 'plaintext-only';
    field.setAttribute('aria-label','编辑示例内容');
  }
  surface.replaceChildren(canvas);
  topic = nextTopic;
  generation += 1;
}

function interpret(query) {
  if (/健身|力量训练|锻炼/.test(query) && topic !== 'fitness') return {topic:'fitness'};
  if (/杭州|西湖/.test(query) && topic !== 'travel') return {topic:'travel'};
  const number = query.match(/[0-9][0-9,，]*/)?.[0].replaceAll(/[,，]/g, '');
  if (topic === 'travel' && /预算|花费/.test(query) && number) {
    return { id:'metric', selector:'strong', value:'¥ ' + Number(number).toLocaleString('en-US'), label:'人均预算' };
  }
  if (topic === 'travel' && /室内|下雨|雨天/.test(query)) {
    const saturday = /周六|星期六/.test(query);
    const morning = /上午|早上/.test(query);
    const id = saturday ? 'first' : 'second';
    const label = (saturday ? '周六' : '周日') + (morning ? '上午' : '下午');
    return {id, selector:morning ? 'li:first-child' : 'li:nth-child(2)', value:label + ' · 参观浙江省博物馆（之江馆）', label};
  }
  if (topic === 'fitness' && /分钟|时长/.test(query) && number) {
    return {id:'metric', selector:'strong', value:Number(number) + ' 分钟', label:'每次训练时长'};
  }
  return null;
}

function submitExample(raw) {
  const query = raw.trim();
  if (!query) return;
  input.value = '';
  message(query, true);
  const action = interpret(query);
  if (!action) {
    message('这条指令超出了当前原型支持的范围。可以试试输入框上方的示例。');
    return;
  }
  if (action.topic) {
    const replacing = topic !== null;
    render(action.topic);
    revision += 1;
    version.textContent = 'v' + revision + (replacing ? ' · 已替换画布' : ' · 已创建画布');
    message((replacing ? '画布已切换为' : '已创建') + '「' + templates[topic].title + '」。');
    showExamples();
    return;
  }
  const target = document.getElementById(action.id);
  const field = target.querySelector(action.selector);
  if (field.textContent === action.value) {
    message(action.label + '已经是这个设置。');
    return;
  }
  surface.querySelector('.flag')?.remove();
  surface.querySelector('.updated')?.classList.remove('updated');
  field.textContent = action.value;
  target.classList.add('updated');
  target.append(element('span','flag','已更新'));
  revision += 1;
  version.textContent = 'v' + revision + ' · 已更新 1 处';
  message('已更新' + action.label + '。', false, target);
}

document.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  submit(input.value);
});
document.querySelector('#start').addEventListener('click', () => submit(examples.create));
function resetDemo() {
  topic = null;
  revision = 0;
  generation += 1;
  version.textContent = '';
  surface.replaceChildren(empty);
  input.value = '';
  showExamples();
}
window.canvasDemo = {submitExample, resetDemo, message, element, surface, version, input, suggestions, openPrompt};
showExamples();
