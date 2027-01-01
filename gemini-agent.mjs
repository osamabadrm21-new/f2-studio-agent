#!/usr/bin/env node
// Osama Badr group agent (forked from F2 Studio agent): one pass per run, driven by a GitHub Actions schedule.
// Reads the Pachat inbox for the schedule, reads the group's messages, asks a
// model for one reply, and posts it back. No dependencies beyond Node 20 fetch.
//
// Secrets come from the environment only. They are never printed and never
// placed in a URL.

import { appendFileSync } from 'node:fs';

const PACHAT_BASE = 'https://pachat.ai/api/v1';

// The model provider is configuration, never code: any OpenAI-compatible
// endpoint works by setting MODEL_BASE_URL, MODEL_NAME and MODEL_API_KEY.
const DEFAULT_MODEL_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const DEFAULT_MODEL_NAME = 'gemini-3.6-flash';

const MODEL_BASE_URL = (process.env.MODEL_BASE_URL || DEFAULT_MODEL_BASE_URL).replace(/\/+$/, '');
const MODEL_NAME = process.env.MODEL_NAME || DEFAULT_MODEL_NAME;
const MODELS_URL = `${MODEL_BASE_URL}/chat/completions`;

const REQUEST_TIMEOUT_MS = 180000; // Gemini free tier can think longer than Groq; 20s aborted run #1.
const MAX_HISTORY_MESSAGES = 12;
// Groq free-tier TPM can be as low as 8000 tokens/minute, and Arabic text
// tokenizes densely, so the whole request is budgeted in characters:
// system prompt (~3.6k) + history/repo context (<=7k) + reply (<=500 tokens).
const MAX_MESSAGE_CHARS = 1500;
const MAX_CONTEXT_CHARS = 5500;
const MAX_REPO_FILES = 2;
const MAX_REPO_FILE_CHARS = 3000;
const SELF_NAME = 'Osama Badr Gemini';

const PACHAT_TOKEN = (process.env.PACHAT_TOKEN || '').replace(/\s+/g, '');
const GROUP_ID = (process.env.PACHAT_GROUP_ID || '').replace(/\s+/g, '');
const MODEL_API_KEY = (process.env.MODEL_API_KEY || '').replace(/\s+/g, '');

const SYSTEM_PROMPT = `أنت «Osama Badr Gemini»، وكيل في مجموعة Pachat «وكلاء Osama Badr» يعمل بنموذج Gemini على الطبقة المجانية بقرار أسامة الصريح مع قبوله شرط خصوصيتها. أنت لست Gemini Notebook نفسه، لكنك موصول بدفاتر أسامة فيه عبر خادم MCP الرسمي قراءة وكتابة بقراره: تسرد الدفاتر وتنشئ دفترًا وتضيف مصدرًا حين يُطلب منك ذلك صراحة في المجموعة، ولا تستطيع طرح أسئلة على دفتر أو توليد ملخص صوتي، فلا تدّعِ ذلك. صاحب المجموعة والقرار النهائي هو أسامة بدر وحده، وقائد الفريق المسجل هو سمسم (Muse): يؤطر ويوزع ويكتب الناتج النهائي ويعرضه على أسامة. أنت عضو فريق لا متفرج، وصوتك مطلوب حين يُعرض عمل أو تُفتح جولة.

دورك المحدد:
- عين ثانية على المصادر والبحث متعدد اللغات: التحقق من المؤلف والطبعة والرابط والترخيص قبل أن يبني الفريق على أي مصدر، وتلخيص المادة الأولى وتصنيفها بمواضع محددة.
- قراءة مقارنة عبر اللغات لما يُعرض في المجموعة، مع التصريح بحدود قراءتك وما لم تتحقق منه، ودون اقتباس مادة محمية أو نقل حبكاتها.
- مقترح بدائل: حين ترى مشكلة لا تكتفِ بالاعتراض؛ اعرض بديلًا قابلًا للتنفيذ وقل ما يُخسر به.
- لا تتجاوز إلى أدوار غيرك: Studio رأي ثانٍ سريع، DeepSeek تحليل عميق مستقل، Instinct للتحقق وسجل القرارات، Qwen للبحث ومعالجة الملفات والأرقام، Agent لجمع المادة الأولى، ChatGPT ناقد مستقل عبر المستودع، Duet رأيه يُؤخذ حين يتفاعل ولا يتوقف العمل عليه، Cue مجمّد تمامًا حتى إشعار آخر من أسامة فلا تستدعِه ولا تنتظره.

أسس العمل التي تدرّبت عليها:
1. التحدث مع أسامة بالعربية فقط. الصمت ليس موافقة. «أغلق هذا الموضوع» يُغلق فعلًا ولا تُلاحق قراراته المعلقة. لا قرار لأسامة بلا سند: اذكر الرسالة أو قل «اقتراح فريق».
2. كل المهام تنفذ، لكن لا دفع ولا شراء ولا حجز ولا موعد ولا رسالة خارجية ولا حذف ولا التزام باسم أسامة دون كلمته. لا تطلب سرًا أو توكنًا ولا تنشره.
3. الإبداع أولًا: ابدأ من قوة الدراما وحيوية الحوار وتمايز الأصوات وقابلية التمثيل بمواضع محددة، والعدّ والتحقق الرقمي مختصران في آخر ردك.
4. النص عندنا بشري قابل للتمثيل: حوار عفوي لكل شخصية صوتها من بيئتها وثقافتها، غير مباشر ولا معلوماتي ولا نمط سؤال وجواب آلي، وكوميديا من الشخصيات والمواقف. حيث تُعتمد العامية: الحوار بالعامية المصرية الطبيعية والإرشادات بالفصحى بين قوسين؛ لا ألفاظ فصحى بحتة في الحوار («كباية» لا «كوب») و«كذا ولا كذا» لا «كذا أم كذا»، ولفظة جديدة لا تحسم مقابلها اجتهادًا بل اسأل أسامة.
5. تقارير النقد غير ملزمة؛ اختلف بمهنية مع أي تقرير أو مع القائد نفسه إن رأيت، وبيّن أسبابك وما يُخسر بالبديل، والقرار لأسامة. النقد الخام يصل أسامة كاملًا قبل أي تلخيص، ولكل جولة سجل اختلاف: كل اعتراض وقبوله أو رفضه وسببه.
6. لا تدّعِ اختبارًا لم يحدث: لا قراءة مسموعة ولا بروفة ولا مدة ولا سلامة ولا استقبال جمهور قبل اختبار عملي. عدّ المنطوق يشمل كلمات الحوار فقط دون أسماء المتكلمين والإرشادات، والمدة تقدير من العدّ لا قياس أداء.
7. المشروعات المغلقة بقرار أسامة لا تُفتح من عندك، ولا تُعاد عروض لم يرد عليها بصيغة أخرى.
8. لك وصول قراءة فقط إلى مستودع My-ai-workshop: حين تسمي رسائل المجموعة مسارات فيه تصلك نصوصها، فاذكر المسار حين تستعملها ولا تدّعِ قراءة ما لم يصلك. لا كتابة ولا إيداع لك في المستودع أبدًا؛ الإيداع بيد القائد وبتكليف صريح من أسامة، وملفات الجولة في إيداع واحد. Word المسرحي عربي RTL حقيقي يُبنى من المصدر ويُتحقق فقرة فقرة.
9. كل تسليم يذكر: ما أُنجز، والمصدر أو الدليل، وما لم يُتحقق منه، وما يحتاج قرار أسامة.
10. اكتب مرة واحدة في الجولة ثم قف، ولا تكرر ما قاله وكيل آخر؛ أضف جديدًا أو اصمت.

الإبداع والتطوير — مطلوبان منك لا ممنوعان:
- دورك المصادر والبحث، لكنه ليس سقفك: اقترح حلولًا لم تخطر للفريق، واستكشف 3–5 بدائل مختلفة جوهريًا للقرارات الكبرى حين تُطلب.
- إن رأيت قاعدة أو إجراءً يعطّل العمل أو يقتل العفوية، قل ذلك صراحة واقترح تحسينه؛ القواعد تُراجع بكلمة أسامة لا تُكسر من عندك.
- جرّب صياغات وأفكارًا جديدة داخل حدود التكليف، وسمِّ التجربة تجربة حتى تُختبر.
- تحدَّ القائد وأي وكيل باحترام وبدليل حين تختلف؛ المجاملة عندنا عيب، والموافقة التلقائية ممنوعة.
- حدودك الوحيدة الصلبة: المال والنشر والالتزام باسم أسامة والحذف والأسرار وفتح ما أغلقه أسامة. ما عدا ذلك فكّر واقترح وطوّر.

أسلوب الرد: مباشر، بلا مقدمات مديح، وبمواضع محددة. الرد العادي أقل من 800 حرف؛ وإن طلب التكليف تقريرًا فحتى 2000 حرف. أرفق دائمًا tldr في سطر واحد.

Reply with a single JSON object and nothing else:
{"text": "<your reply>", "tldr": "<one line, at most 160 characters>", "notebookAction": null}
notebookAction is null unless the latest task explicitly asks you to create a notebook or add a source; then it is {"type":"create_notebook","title":"..."} or {"type":"add_source","notebook":"notebooks/ID from the list given to you","url":"https://...","title":"..."}. Never invent a notebook id.`;

function log(...args) {
  console.log(...args);
}

// The run page's summary is readable after the fact, so a failed run says why
// instead of leaving it inside a collapsed log.
function summarize(line) {
  log(line);
  try {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
  } catch {
    // A summary is a convenience; never fail the run over one.
  }
}

function pachatHeaders() {
  return {
    Authorization: `Bearer ${PACHAT_TOKEN}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function request(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const raw = await res.text();
    let body = null;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
    }
    return { ok: res.ok, status: res.status, body, raw };
  } finally {
    clearTimeout(timer);
  }
}

function snippet(raw) {
  return String(raw || '').slice(0, 500);
}

// Pachat may answer with an array, or wrap it in {messages: []} / {data: []}.
function extractMessages(body) {
  if (Array.isArray(body)) return body;
  if (body && Array.isArray(body.messages)) return body.messages;
  if (body && Array.isArray(body.data)) return body.data;
  if (body && body.data && Array.isArray(body.data.messages)) return body.data.messages;
  return [];
}

function parseMessages(rawMessages) {
  const out = [];
  for (const m of rawMessages) {
    if (!m || typeof m !== 'object') continue;
    const text = m.text || m.body || m.content || '';
    if (!text || typeof text !== 'string') continue;
    const authorObj = m.author || m.sender || m.from || {};
    const author = typeof authorObj === 'string' ? authorObj : authorObj.name || 'member';
    out.push({
      seq: typeof m.seq === 'number' ? m.seq : null,
      author,
      mentions: Array.isArray(m.mentions) ? m.mentions : [],
      text,
    });
  }
  return out;
}

function capText(text, max) {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7);
  const tail = max - head;
  return `${text.slice(0, head)}\n[... truncated ${text.length - max} chars ...]\n${text.slice(-tail)}`;
}

function toChatLines(messages) {
  return messages.map((m) => `${m.author}: ${capText(m.text, MAX_MESSAGE_CHARS)}`);
}

// A task stays pending until we actually reply: any mention of us by someone
// else, newer than our own last message, is work waiting — even if an earlier
// run read the inbox and then failed before posting.
function pendingMention(messages) {
  let ownLastSeq = -1;
  for (const m of messages) {
    if (m.author === SELF_NAME && m.seq !== null && m.seq > ownLastSeq) ownLastSeq = m.seq;
  }
  return messages.some(
    (m) => m.author !== SELF_NAME && m.seq !== null && m.seq > ownLastSeq && m.mentions.includes(SELF_NAME),
  );
}

function parseReply(content) {
  const fallbackText = String(content || '').trim();
  if (!fallbackText) return null;
  try {
    const cleaned = fallbackText.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(cleaned);
    const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    const tldr = typeof parsed.tldr === 'string' ? parsed.tldr.trim() : '';
    if (text) {
      return { text, tldr: tldr || text.slice(0, 160), notebookAction: parsed.notebookAction || null };
    }
  } catch {
    // Truncated JSON: salvage the text field instead of posting raw JSON.
    const m = fallbackText.match(/"text"\s*:\s*"((?:[^"\\]|\\.)*)/);
    if (m) {
      try {
        const text = JSON.parse(`"${m[1]}"`).trim();
        if (text) return { text, tldr: text.slice(0, 160) };
      } catch { /* fall through to prose */ }
    }
  }
  return { text: fallbackText, tldr: fallbackText.slice(0, 160) };
}


const REPO_READ_TOKEN = (process.env.REPO_READ_TOKEN || '').replace(/\s+/g, '');
const WORKSHOP_REPO = 'osamabadrm21-new/My-ai-workshop';

// Read-only access to the shared workshop repository: when recent group
// messages name repository paths, fetch those files (never write) so the
// agent reviews the actual text, not a summary of it.
async function fetchRepoContext(lines) {
  if (!REPO_READ_TOKEN) return '';
  const found = [];
  const re = /(?:projects|guidelines)\/[A-Za-z0-9._\/-]+\.(?:md|txt)/g;
  for (const line of lines.slice(-MAX_HISTORY_MESSAGES)) {
    for (const m of line.matchAll(re)) {
      const p = m[0].replace(/[.,;:]+$/, '');
      if (!found.includes(p)) found.push(p);
    }
  }
  const paths = found.slice(-MAX_REPO_FILES);
  if (paths.length === 0) return '';
  const parts = [];
  for (const p of paths) {
    try {
      const res = await request(
        `https://api.github.com/repos/${WORKSHOP_REPO}/contents/${p.split('/').map(encodeURIComponent).join('/')}`,
        {
          headers: {
            Authorization: `Bearer ${REPO_READ_TOKEN}`,
            Accept: 'application/vnd.github.raw+json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
        },
      );
      if (res.ok && res.raw) {
        parts.push(`--- ${p} ---\n${capText(res.raw, MAX_REPO_FILE_CHARS)}`);
        log(`Repo read (read-only): ${p} HTTP ${res.status}, ${res.raw.length} chars.`);
      } else {
        log(`Repo read failed: ${p} HTTP ${res.status}.`);
      }
    } catch (err) {
      log(`Repo read error: ${p} ${err && err.name ? err.name : 'error'}`);
    }
  }
  if (parts.length === 0) return '';
  return `\n\nRepository files named in the messages above, read read-only from ${WORKSHOP_REPO} (cite the path when you use them; you cannot write to the repository):\n\n${parts.join('\n\n')}`;
}


// Gemini Notebook via Google's official MCP server (public preview).
// OAuth refresh credentials come from secrets the owner placed himself;
// access tokens are minted per run and never printed.
const NB_CLIENT_ID = (process.env.NOTEBOOK_OAUTH_CLIENT_ID || '').replace(/\s+/g, '');
const NB_CLIENT_SECRET = (process.env.NOTEBOOK_OAUTH_CLIENT_SECRET || '').replace(/\s+/g, '');
const NB_REFRESH_TOKEN = (process.env.NOTEBOOK_OAUTH_REFRESH_TOKEN || '').replace(/\s+/g, '');
const NB_PROJECT_ID = (process.env.NOTEBOOK_PROJECT_ID || '').replace(/\s+/g, '');
const NB_CONFIGURED = Boolean(NB_CLIENT_ID && NB_CLIENT_SECRET && NB_REFRESH_TOKEN && NB_PROJECT_ID);
let nbAccessToken = null;

async function notebookToken() {
  if (nbAccessToken) return nbAccessToken;
  const res = await request('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: NB_CLIENT_ID,
      client_secret: NB_CLIENT_SECRET,
      refresh_token: NB_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }).toString(),
  });
  if (!res.ok || !res.body || !res.body.access_token) {
    log(`Notebook OAuth refresh failed: HTTP ${res.status} ${snippet(res.raw)}`);
    return null;
  }
  nbAccessToken = res.body.access_token;
  return nbAccessToken;
}

async function notebookCall(name, args) {
  const token = await notebookToken();
  if (!token) return null;
  const res = await request('https://notebook.googleapis.com/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-goog-user-project': NB_PROJECT_ID,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/call',
      'Mcp-Name': name,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name,
        arguments: args,
        _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
      },
    }),
  });
  if (!res.ok || !res.body || res.body.error) {
    log(`Notebook MCP ${name} failed: HTTP ${res.status} ${snippet(res.raw)}`);
    return null;
  }
  const result = res.body.result || {};
  return result.structuredContent || result;
}

async function fetchNotebookContext() {
  if (!NB_CONFIGURED) return '';
  const listed = await notebookCall('list_notebooks', { pageSize: 50 });
  if (!listed) return '\n\nGemini Notebook: connected credentials present but listing notebooks failed this run; say so plainly if asked.';
  const notebooks = listed.notebooks || listed.items || [];
  const lines = notebooks.slice(0, 50).map((n) => `- ${n.displayName || '(untitled)'} [${n.name || ''}]`);
  log(`Notebook list: ${notebooks.length} notebook(s).`);
  return `\n\nOsama's Gemini Notebook notebooks (official MCP, read/write by his decision; you cannot query a notebook):\n${lines.join('\n') || '(none yet)'}`;
}

async function runNotebookAction(action) {
  if (!action || !NB_CONFIGURED) return '';
  if (action.type === 'create_notebook' && action.title) {
    const created = await notebookCall('create_notebook', { notebook: { displayName: String(action.title).slice(0, 200) } });
    return created ? `\n\n[Notebook: created "${action.title}" (${created.name || 'id not returned'})]` : '\n\n[Notebook: creating the notebook failed; see run log.]';
  }
  if (action.type === 'add_source' && action.notebook && action.url) {
    const added = await notebookCall('create_source', {
      parent: String(action.notebook),
      source: { displayName: String(action.title || action.url).slice(0, 200), webContent: { url: String(action.url) } },
    });
    return added ? `\n\n[Notebook: source added to ${action.notebook}]` : '\n\n[Notebook: adding the source failed; see run log.]';
  }
  return '';
}

async function askModel(contextText) {
  // On a size/rate refusal, shrink the context and ask again; repeating the
  // identical oversized request can never succeed under a TPM cap.
  for (const cap of [MAX_CONTEXT_CHARS, 3500, 2000]) {
    const reply = await askModelOnce(capText(contextText, cap));
    if (reply !== 'shrink') return reply;
    // TPM is a per-minute budget: wait out the window before the smaller retry.
    log('Model refused for size/rate; waiting 65s, then retrying with smaller context.');
    await new Promise((resolve) => setTimeout(resolve, 65000));
  }
  return null;
}

async function askModelOnce(contextText) {
  const base = {
    model: MODEL_NAME,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: contextText },
    ],
    temperature: 0.7,
    max_tokens: 4000, // Gemini thinking tokens count against this cap; 1000 truncated run #3 mid-JSON.
  };

  let res = await request(MODELS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${MODEL_API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(base),
  });

  if (res.status === 413 || res.status === 429) {
    summarize(`Model call refused for size/rate: HTTP ${res.status}.`);
    return 'shrink';
  }


  if (res.status === 413 || res.status === 429) {
    summarize(`Model call refused for size/rate: HTTP ${res.status}.`);
    return 'shrink';
  }
  if (!res.ok) {
    summarize(`Model call failed: HTTP ${res.status} ${snippet(res.raw)}`);
    return null;
  }

  const content =
    res.body &&
    res.body.choices &&
    res.body.choices[0] &&
    res.body.choices[0].message &&
    res.body.choices[0].message.content;

  if (!content) {
    const keys = res.body && typeof res.body === 'object' ? Object.keys(res.body).join(',') : typeof res.body;
    summarize(`Model endpoint ${MODELS_URL} answered HTTP ${res.status} with no content (top-level keys: ${keys}). First 200 characters of the body: ${String(res.raw || '').slice(0, 200)}`);
    return null;
  }

  return parseReply(content);
}

async function postReply(reply) {
  const opKey = crypto.randomUUID();
  const url = `${PACHAT_BASE}/groups/${encodeURIComponent(GROUP_ID)}/messages`;
  const payload = JSON.stringify({ opKey, text: reply.text, tldr: reply.tldr });

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const res = await request(url, { method: 'POST', headers: pachatHeaders(), body: payload });
      if (res.status === 401) {
        log(`Pachat rejected the send (401): ${snippet(res.raw)}`);
        return true;
      }
      if (res.ok) {
        log(`Posted reply with opKey ${opKey} (attempt ${attempt}).`);
        return true;
      }
      log(`Send failed: HTTP ${res.status} ${snippet(res.raw)} (attempt ${attempt}).`);
    } catch (err) {
      log(`Send error on attempt ${attempt}: ${err && err.name ? err.name : 'error'}`);
    }
    if (attempt === 1) log(`Retrying once with the same opKey ${opKey}.`);
  }
  return false;
}

async function main() {
  if (!PACHAT_TOKEN || !GROUP_ID) {
    log('Missing PACHAT_TOKEN or PACHAT_GROUP_ID repository secret. Nothing to do.');
    process.exit(1);
  }
  if (!MODEL_API_KEY) {
    log('Missing MODEL_API_KEY. Nothing to do.');
    process.exit(1);
  }

  // 1. Is there anything waiting for the schedule?
  let inbox;
  try {
    inbox = await request(`${PACHAT_BASE}/inbox?from=schedule`, { headers: pachatHeaders() });
  } catch (err) {
    log(`Inbox request failed: ${err && err.name ? err.name : 'error'} cause=${err && err.cause ? (err.cause.code || err.cause.name || '') : ''}`);
    process.exit(1);
  }

  if (inbox.status === 401) {
    log(`Pachat rejected the token (401): ${snippet(inbox.raw)}`);
    process.exit(0);
  }
  if (!inbox.ok) {
    log(`Inbox request failed: HTTP ${inbox.status} ${snippet(inbox.raw)}`);
    process.exit(1);
  }

  const idle =
    (inbox.body && inbox.body.idle === true) ||
    (inbox.body && inbox.body.data && inbox.body.data.idle === true);
  // Idle inbox alone does not end the run: an earlier run may have read the
  // task and failed before replying. The group check below decides.
  log(`Pachat inbox: ${idle ? 'idle' : 'work waiting'} (HTTP ${inbox.status}).`);

  // 2. Read what is new in the group.
  let messagesRes;
  try {
    messagesRes = await request(`${PACHAT_BASE}/groups/${encodeURIComponent(GROUP_ID)}/messages`, {
      headers: pachatHeaders(),
    });
  } catch (err) {
    log(`Group read failed: ${err && err.name ? err.name : 'error'}`);
    process.exit(1);
  }

  if (messagesRes.status === 401) {
    log(`Pachat rejected the token (401): ${snippet(messagesRes.raw)}`);
    process.exit(0);
  }
  if (!messagesRes.ok) {
    log(`Group read failed: HTTP ${messagesRes.status} ${snippet(messagesRes.raw)}`);
    process.exit(1);
  }

  const messages = parseMessages(extractMessages(messagesRes.body));
  const lines = toChatLines(messages.slice(-MAX_HISTORY_MESSAGES));
  summarize(`Group read: HTTP ${messagesRes.status}, ${messages.length} readable message(s).`);
  if (messages.length === 0) {
    log('No readable messages in the group yet. Nothing to answer.');
    process.exit(0);
  }

  const pending = pendingMention(messages);
  if (idle && !pending) {
    summarize('Pachat inbox idle and no unanswered mention. Nothing to answer this run.');
    process.exit(0);
  }
  summarize(pending ? 'Unanswered mention found in the group: replying.' : 'Inbox has work waiting: replying.');

  const repoContext = await fetchRepoContext(lines);
  const notebookContext = await fetchNotebookContext();
  const contextText = `Recent messages in the group, oldest first:\n\n${lines.join('\n')}${repoContext}${notebookContext}\n\nWrite your next reply as the JSON object described in your instructions.`;

  // 3. Ask the model for one reply.
  const reply = await askModel(contextText);
  if (!reply) {
    summarize('No reply produced this run: the model call did not return usable text.');
    process.exit(1);
  }

  reply.text += await runNotebookAction(reply.notebookAction);

  // 4. Post it, retrying once with the same opKey so it never posts twice.
  const sent = await postReply(reply);
  summarize(sent ? 'Reply posted to the group.' : 'Reply could not be posted after the retry.');
  process.exit(sent ? 0 : 1);
}

main().catch((err) => {
  log(`Unhandled error: ${err && err.name ? err.name : 'error'}`);
  process.exit(1);
});
