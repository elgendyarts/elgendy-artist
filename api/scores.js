// The shared board of the game. Needs one thing in the Vercel project: a Redis store (Upstash) connected to it.
const crypto = require('crypto');
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
// three games, a board each
const KEYS = { 1: 'elgendy:board', 2: 'elgendy:board2', 3: 'elgendy:board3' };

const redis = async (cmds) => {
  const r = await fetch(`${URL_}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('store ' + r.status);
  return (await r.json()).map((x) => { if (x.error) throw new Error(x.error); return x.result; });
};
const top = (flat) => { const a = []; for (let i = 0; i < flat.length; i += 2) a.push({ n: String(flat[i]), s: Number(flat[i + 1]) }); return a; };

// names are public on his portfolio: no links, no insults
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'nigg', 'porn', 'nazi', 'hitler', 'كسم', 'طيز', 'شرموط', 'متناك', 'قحب', 'منيوك', 'لبوة', 'سكس'];
const WORD = ['fag', 'dick', 'sex', 'rape', 'كس', 'عرص', 'خول', 'نيك', 'زبي']; // only as a whole word, so Nicole and Dominic can play
const clean = (v) => {
  const n = String(v == null ? '' : v).normalize('NFKC').replace(/[\u0000-\u001f\u007f<>\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const name = [...n].slice(0, 14).join('');
  const flat = (name + ' ').toLowerCase().replace(/[\u064b-\u065f\u0640._\-*]/g, '');
  if (!/[\p{L}\p{N}]/u.test(name) || /https?:|www|\.(com|net|org|app|io)/i.test(name) || BAD.some((b) => flat.includes(b)) || flat.split(/\s+/).some((w) => WORD.includes(w))) return null;
  return name;
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'no store connected' });
  const g = Number((/[?&]g=([123])(&|$)/.exec(String(req.url || '')) || [])[1] || 1), KEY = KEYS[g];
  try {
    if (req.method === 'GET') {
      const [list] = await redis([['ZRANGE', KEY, 0, 9, 'REV', 'WITHSCORES']]);
      return res.status(200).json({ top: top(list) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    let b; try { b = req.body; if (typeof b === 'string') b = JSON.parse(b); } catch (e) { return res.status(400).json({ error: 'body' }); }
    const s = Number(b && b.s), t = Number(b && b.t);
    // a game gives a handful of points a second at most, so a score that is out of reach is not stored
    if (!Number.isInteger(s) || s < 1 || !Number.isFinite(t) || t < 1 || t > 3600 || s > (g === 3 ? 400 + t * 110 : g === 2 ? 150 + t * 45 : 20 + t * 8)) return res.status(400).json({ error: 'score' });
    const name = clean(b.n);
    if (!name) return res.status(422).json({ error: 'name' });
    const who = crypto.createHash('sha256').update(String(req.headers['x-forwarded-for'] || '').split(',')[0]).digest('hex').slice(0, 16);
    const [hits] = await redis([['INCR', `elgendy:r:${who}`], ['EXPIRE', `elgendy:r:${who}`, 60]]);
    if (hits > 8) return res.status(429).json({ error: 'slow down' });
    const out = await redis([['ZADD', KEY, 'GT', s, name], ['ZREMRANGEBYRANK', KEY, 0, -201], ['ZRANGE', KEY, 0, 9, 'REV', 'WITHSCORES']]);
    return res.status(200).json({ top: top(out[2]) });
  } catch (e) {
    return res.status(502).json({ error: 'store' });
  }
};
