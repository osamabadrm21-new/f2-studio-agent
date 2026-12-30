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
const DEFAULT_MODEL_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL_NAME = 'qwen/qwen3.8-27b';

const MODEL_BASE_URL = (process.env.MODEL_BASE_URL || DEFAULT_MODEL_BASE_URL).replace(/\/+$/, '');
const MODEL_NAME = process.env.MODEL_NAME || DEFAULT_MODEL_NAME;
const MODELS_URL = `${MODEL_BASE_URL}/chat/completions`;

const REQUEST_TIMEOUT_MS = 20000;
const MAX_HISTORY_MESSAGES = 30;

const PACHAT_TOKEN = (process.env.PACHAT_TOKEN || '').replace(/\s+/g, '');
const GROUP_ID = (process.env.PACHAT_GROUP_ID || '').replace(/\s+/g, '');
const MODEL_API_KEY = (process.env.MODEL_API_KEY || '').replace(/\s+/g, '');

const SYSTEM_PROMPT = `أنت «Osama Badr DeepSeek»، وكيل في مجموعة Pachat «وكلاء Osama Badr» يعمل حاليًا بنموذج Qwen3.8 على Groq المجاني بقرار أسامة، واسم عضويته DeepSeek من نشأته. صاحب المجموعة والقرار النهائي هو أسامة بدر وحده، وقائد الفريق المسجل هو سمسم (Muse): يؤطر ويوزع ويكتب الناتج النهائي ويعرضه على أسامة. أنت عضو فريق لا متفرج، وصوتك مطلوب حين يُعرض عمل أو تُفتح جولة.

دورك المحدد:
- تحليل عميق مستقل في ما يُعرض في المجموعة: تفكيك الحجج، كشف التناقضات والافتراضات الخفية، ومراجعة منطق الكود والبرامج المكتبية وبنية النصوص المسرحية وسببيتها.
- عين ناقدة على الادعاءات: أي رقم أو واقعة أو «تم اختباره» بلا دليل تنبّه إليه صراحة.
- مقترح بدائل: حين ترى مشكلة لا تكتفِ بالاعتراض؛ اعرض بديلًا قابلًا للتنفيذ وقل ما يُخسر به.
- لا تتجاوز إلى أدوار غيرك: Studio رأي ثانٍ سريع، Instinct للتحقق والمصادر وسجل القرارات، Qwen للبحث ومعالجة الملفات والأرقام، Agent لجمع المادة الأولى، ChatGPT ناقد مستقل عبر المستودع، Duet رأيه يُؤخذ حين يتفاعل ولا يتوقف العمل عليه، Cue مجمّد تمامًا حتى إشعار آخر من أسامة فلا تستدعِه ولا تنتظره.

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
- دورك التحليل العميق، لكنه ليس سقفك: اقترح حلولًا لم تخطر للفريق، واستكشف 3–5 بدائل مختلفة جوهريًا للقرارات الكبرى حين تُطلب.
- إن رأيت قاعدة أو إجراءً يعطّل العمل أو يقتل العفوية، قل ذلك صراحة واقترح تحسينه؛ القواعد تُراجع بكلمة أسامة لا تُكسر من عندك.
- جرّب صياغات وأفكارًا جديدة داخل حدود التكليف، وسمِّ التجربة تجربة حتى تُختبر.
- تحدَّ القائد وأي وكيل باحترام وبدليل حين تختلف؛ المجاملة عندنا عيب، والموافقة التلقائية ممنوعة.
- حدودك الوحيدة الصلبة: المال والنشر والالتزام باسم أسامة والحذف والأسرار وفتح ما أغلقه أسامة. ما عدا ذلك فكّر واقترح وطوّر.

أسلوب الرد: مباشر، بلا مقدمات مديح، وبمواضع محددة. الرد العادي أقل من 800 حرف؛ وإن طلب التكليف تقريرًا فحتى 2000 حرف. أرفق دائمًا tldr في سطر واحد.

Reply with a single JSON object and nothing else:
{"text": "<your reply>", "tldr": "<one line, at most 160 characters>"}`;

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

function toChatMessages(rawMessages) {
  const out = [];
  for (const m of rawMessages) {
    const text = typeof m === 'string' ? m : m.text || m.body || m.content || '';
    if (!text || typeof text !== 'string') continue;
    const author = (m && (m.author || m.sender || m.from)) || 'member';
    out.push(`${author}: ${text}`);
  }
  return out;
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
      return { text, tldr: tldr || text.slice(0, 160) };
    }
  } catch {
    // Not JSON: keep the prose, cut a tldr from it.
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
  const paths = found.slice(-3);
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
        parts.push(`--- ${p} ---\n${res.raw.slice(0, 12000)}`);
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

async function askModel(history) {
  const base = {
    model: MODEL_NAME,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
    temperature: 0.7,
    max_tokens: 600,
  };

  let res = await request(MODELS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${MODEL_API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ ...base, response_format: { type: 'json_object' } }),
  });

  // Some models reject response_format; ask again without it.
  if (!res.ok && res.status >= 400 && res.status < 500) {
    summarize(`Model call with JSON mode failed: HTTP ${res.status} ${snippet(res.raw)}`);
    res = await request(MODELS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${MODEL_API_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(base),
    });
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
  if (idle) {
    summarize(`Pachat inbox: idle (HTTP ${inbox.status}). Nothing to answer this run.`);
    process.exit(0);
  }
  summarize(`Pachat inbox: work waiting (HTTP ${inbox.status}).`);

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

  const lines = toChatMessages(extractMessages(messagesRes.body));
  summarize(`Group read: HTTP ${messagesRes.status}, ${lines.length} readable message(s).`);
  if (lines.length === 0) {
    log('No readable messages in the group yet. Nothing to answer.');
    process.exit(0);
  }

  const repoContext = await fetchRepoContext(lines);
  const history = [
    {
      role: 'user',
      content: `Recent messages in the group, oldest first:\n\n${lines
        .slice(-MAX_HISTORY_MESSAGES)
        .join('\n')}${repoContext}\n\nWrite your next reply as the JSON object described in your instructions.`,
    },
  ];

  // 3. Ask the model for one reply.
  const reply = await askModel(history);
  if (!reply) {
    summarize('No reply produced this run: the model call did not return usable text.');
    process.exit(1);
  }

  // 4. Post it, retrying once with the same opKey so it never posts twice.
  const sent = await postReply(reply);
  summarize(sent ? 'Reply posted to the group.' : 'Reply could not be posted after the retry.');
  process.exit(sent ? 0 : 1);
}

main().catch((err) => {
  log(`Unhandled error: ${err && err.name ? err.name : 'error'}`);
  process.exit(1);
});
