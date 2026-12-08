const Version = '2026-12-08 SubHub v3.4';
const DEFAULT_SUBAPI = 'https://subapi.zrfme.com';
const DEFAULT_SUBCONFIG = 'https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_NoAuto_CF.ini';
const HOT_POOL_MAX_V4 = 2000;
const HOT_POOL_MAX_V48 = 1000;
const HOT_POOL_MAX_V64 = 2000;
const HOT_POOL_DEFAULT_LIMIT = 0;
const RESERVED_PATHS = new Set(['admin', 'login', 'logout', 'sub', 'robots.txt', 'version', 'api', 'cidr', 'cidr4', 'cidr6', 'cidr48', 'cidr64', 'perm4', 'perm4.txt', 'perm48', 'perm48.txt', 'perm64', 'perm64.txt', 'pool4', 'pool48', 'pool64', 'outbounds', 'favicon.ico']);
const VERSION_COLLECT_WINDOW_MS = 60000;
let versionCollectAt = 0;
const OUTBOUND_POOL_KV_KEY = 'outbound_pool_v1';
const DEFAULT_SSTP_COUNTRIES = ['JP', 'KR', 'US'];
const OUTBOUNDS_MEM_TTL_MS = 5 * 60 * 1000;
let outboundsMemCache = { data: null, at: 0 };
function utf8ToBase64(str) {
 const bytes = new TextEncoder().encode(str);
 const chunks = [];
 const CHUNK = 0x8000;
 for (let i = 0; i < bytes.byteLength; i += CHUNK) {
 chunks.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
 }
 return btoa(chunks.join(''));
}
function escapeHtml(str) {
 if (str === null || str === undefined) return '';
 return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
async function getSubsList(env) {
 const kv = env.KV || env.kv;
 if (!kv) return [{ id: 'default', name: '默认主配置', path: 'sub' }];
 let list = null;
 try { list = await kv.get('subs_list.json', { type: 'json' }); } catch (e) {}
 if (!Array.isArray(list) || list.length === 0) {
 list = [{ id: 'default', name: '默认主配置', path: 'sub' }];
 try { await kv.put('subs_list.json', JSON.stringify(list)); } catch (e) {}
 }
 return list;
}
function getSubKVKeys(subId) {
 const isDefault = !subId || subId === 'default';
 return {
 configKey: isDefault ? 'config.json' : `${subId}:config.json`,
 addKey: isDefault ? 'ADD.txt' : `${subId}:ADD.txt`
 };
}
function toSafeSubId(name, fallbackPath = 'sub') {
 const cleaned = (name || '').trim().replace(/[:/?#&%\\\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
 const candidate = cleaned || (fallbackPath || '').trim().replace(/[:/?#&%\\\s]+/g, '-');
 if (!candidate || candidate.toLowerCase() === 'default') return 'cfg_' + (fallbackPath || Math.random().toString(36).slice(2, 6));
 return candidate;
}
function findSubByQuery(subsList, key) {
 if (!key) return null;
 const lower = key.toLowerCase();
 return subsList.find(s =>
 s.id === key ||
 s.id.toLowerCase() === lower ||
 s.path.toLowerCase() === lower ||
 (Array.isArray(s.aliases) && s.aliases.some(a => a === key || a.toLowerCase() === lower))
 ) || null;
}
function isIPv4(addr) {
 if (!addr || typeof addr !== 'string') return false;
 const parts = addr.split('.');
 return parts.length === 4 && parts.every(p => {
 const n = Number(p);
 return !isNaN(n) && n >= 0 && n <= 255 && String(n) === p;
 });
}
function isPublicIPv4(addr) {
 if (!isIPv4(addr)) return false;
 const [b0, b1, b2] = addr.split('.').map(Number);
 if (b0 === 0 || b0 === 10 || b0 === 127 || b0 >= 224) return false;
 if (b0 === 100 && b1 >= 64 && b1 <= 127) return false;
 if (b0 === 169 && b1 === 254) return false;
 if (b0 === 172 && b1 >= 16 && b1 <= 31) return false;
 if (b0 === 192 && (b1 === 168 || (b1 === 0 && (b2 === 0 || b2 === 2)))) return false;
 if (b0 === 198 && (b1 === 18 || b1 === 19 || (b1 === 51 && b2 === 100))) return false;
 if (b0 === 203 && b1 === 0 && b2 === 113) return false;
 return true;
}
function toIPv4Subnet24(ip) {
 const p = ip.split('.');
 return `${p[0]}.${p[1]}.${p[2]}.0/24`;
}
function formatIPv6Prefix(groups, count, mask) {
 let end = count;
 while (end > 1 && groups[end - 1] === '0') end--;
 return `${groups.slice(0, end).join(':')}::/${mask}`;
}
function parseIPv6(rawAddr) {
 if (!rawAddr || typeof rawAddr !== 'string') return null;
 const cleaned = rawAddr.replace(/^\[|\]$/g, '').trim().toLowerCase();
 if (!cleaned.includes(':')) return null;
 const parts = cleaned.split('::');
 if (parts.length > 2) return null;
 const left = parts[0] ? parts[0].split(':') : [];
 const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
 const isValidHex = seg => /^[0-9a-f]{1,4}$/.test(seg);
 if (!left.every(isValidHex) || !right.every(isValidHex)) return null;
 let fullGroups;
 if (parts.length === 2) {
 const missing = 8 - (left.length + right.length);
 if (missing < 1) return null;
 fullGroups = [...left, ...Array(missing).fill('0'), ...right];
 } else {
 if (left.length !== 8) return null;
 fullGroups = left;
 }
 const h = fullGroups.map(g => parseInt(g, 16));
 if (h.every(v => v === 0) || (h.slice(0, 7).every(v => v === 0) && h[7] === 1)) return null;
 if (h.slice(0, 5).every(v => v === 0) && h[5] === 0xffff) {
 if (!isPublicIPv4(`${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`)) return null;
 }
 if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xfe00) === 0xfc00 || (h[0] & 0xff00) === 0xff00) return null;
 if ((h[0] === 0x2001 && h[1] === 0xdb8) || (h[0] === 0x100 && h[1] === 0 && h[2] === 0 && h[3] === 0)) return null;
 const norm = fullGroups.map(g => g.replace(/^0+/, '') || '0');
 return {
 ip: cleaned,
 cidr48: formatIPv6Prefix(norm, 3, 48),
 cidr64: formatIPv6Prefix(norm, 4, 64)
 };
}
function parseItemToAddr(raw) {
 if (!raw || typeof raw !== 'string') return null;
 const trimmed = raw.trim();
 if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//') || trimmed.includes('://')) return null;
 const clean = trimmed.split('#')[0].trim();
 if (clean.startsWith('[')) {
 const close = clean.indexOf(']');
 return close !== -1 ? clean.slice(1, close).trim() : clean;
 }
 return (clean.match(/:/g) || []).length === 1 ? clean.split(':')[0].trim() : clean;
}
function extractIPsAndCIDRs(rawList = []) {
 const ip4Set = new Set(), ip6Set = new Set();
 const c4Sets = new Map(), c48Sets = new Map(), c64Sets = new Map();
 const addSet = (map, key, val) => {
 let s = map.get(key);
 if (!s) { s = new Set(); map.set(key, s); }
 s.add(val);
 };
 for (const raw of rawList) {
 const addr = parseItemToAddr(raw);
 if (!addr) continue;
 if (isPublicIPv4(addr)) {
 ip4Set.add(addr);
 addSet(c4Sets, toIPv4Subnet24(addr), addr);
 } else {
 const v6 = parseIPv6(addr);
 if (v6) {
 ip6Set.add(v6.ip);
 addSet(c48Sets, v6.cidr48, v6.ip);
 addSet(c64Sets, v6.cidr64, v6.ip);
 }
 }
 }
 const toObj = map => {
 const obj = {};
 for (const [k, s] of map) obj[k] = [...s];
 return obj;
 };
 const cidr4Map = toObj(c4Sets), cidr48Map = toObj(c48Sets), cidr64Map = toObj(c64Sets);
 return {
 ip4: [...ip4Set], ip6: [...ip6Set],
 cidr4: Object.keys(cidr4Map), cidr48: Object.keys(cidr48Map), cidr64: Object.keys(cidr64Map),
 cidr4Map, cidr48Map, cidr64Map
 };
}
const CIDR_POLICY = {
 v4: { maxCapacity: HOT_POOL_MAX_V4, defaultLimit: HOT_POOL_DEFAULT_LIMIT, maxIps: 100, strengthK: 20 },
 v6_48: { maxCapacity: HOT_POOL_MAX_V48, defaultLimit: HOT_POOL_DEFAULT_LIMIT, maxIps: 50, strengthK: 30 },
 v6_64: { maxCapacity: HOT_POOL_MAX_V64, defaultLimit: HOT_POOL_DEFAULT_LIMIT, maxIps: 50, strengthK: 3 },
 sandboxMs: 24 * 3600 * 1000,
 ttlMs: 7 * 24 * 3600 * 1000,
 halfLifeDays: 3,
 roundMs: 4 * 3600 * 1000,
 strengthK: 25,
 persistWeight: 0.6,
 breadthWeight: 0.4,
 tenureDays: 7,
 tenureBonus: 0.07
};
function tzOffsetOf(env) {
 const raw = env?.TZ_OFFSET;
 const n = raw === undefined || raw === null || raw === '' ? 8 : Number(raw);
 return Number.isFinite(n) ? Math.max(-12, Math.min(14, n)) : 8;
}
function formatStamp(ms, offsetHours = 8) {
 const t = new Date(ms + offsetHours * 3600000);
 const p = n => String(n).padStart(2, '0');
 const abs = Math.abs(offsetHours);
 return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}` +
 `T${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}` +
 `${offsetHours < 0 ? '-' : '+'}${p(Math.floor(abs))}:${p(Math.round((abs % 1) * 60))}`;
}
function formatDurationCN(ms) {
 if (!Number.isFinite(ms) || ms < 0) return '-';
 const totalMin = Math.floor(ms / 60000);
 if (totalMin < 1) return '刚刚';
 const d = Math.floor(totalMin / 1440);
 const h = Math.floor((totalMin % 1440) / 60);
 const m = totalMin % 60;
 let out = '';
 if (d) out += `${d}天`;
 if (d || h) out += `${h}时`;
 out += `${m}分`;
 return out;
}
function formatBeijingTimeTag(ms = Date.now()) {
 const bj = new Date(ms + 8 * 3600000);
 return `[${bj.getUTCMonth() + 1}月${bj.getUTCDate()}日${bj.getUTCHours()}时]`;
}
function resolveRoundMs(env) {
 const raw = env?.CIDR_ROUND_MS;
 if (raw === undefined || raw === null || raw === '') return CIDR_POLICY.roundMs;
 const n = Number(raw);
 return Number.isFinite(n) && n >= 60000 ? n : CIDR_POLICY.roundMs;
}
function normalizeCidrStamps(dict, offsetHours) {
 if (!dict || typeof dict !== 'object') return { dict: {}, changed: false };
 let needsNorm = false;
 for (const info of Object.values(dict)) {
 if (!info || typeof info !== 'object') continue;
 if ((typeof info.first_seen === 'string' && info.first_seen.endsWith('Z')) ||
 (typeof info.last_seen === 'string' && info.last_seen.endsWith('Z'))) {
 needsNorm = true;
 break;
 }
 }
 if (!needsNorm) return { dict, changed: false };
 let changed = false;
 const out = {};
 for (const [cidr, info] of Object.entries(dict)) {
 if (!info || typeof info !== 'object') { out[cidr] = info; continue; }
 const hasZ = (typeof info.first_seen === 'string' && info.first_seen.endsWith('Z')) ||
 (typeof info.last_seen === 'string' && info.last_seen.endsWith('Z'));
 if (!hasZ) { out[cidr] = info; continue; }
 const next = { ...info };
 for (const key of ['first_seen', 'last_seen']) {
 const v = next[key];
 if (typeof v === 'string' && v.endsWith('Z')) {
 const ms = Date.parse(v);
 if (Number.isFinite(ms)) { next[key] = formatStamp(ms, offsetHours); changed = true; }
 }
 }
 out[cidr] = next;
 }
 return { dict: out, changed };
}
function calcCidrDynamicScore(info, nowMs, roundMs = CIDR_POLICY.roundMs, strengthK = CIDR_POLICY.strengthK) {
 const P = CIDR_POLICY;
 const lastMs = Date.parse(info?.last_seen || info?.first_seen || '') || nowMs;
 const firstMs = Date.parse(info?.first_seen || '') || lastMs;
 const idleDays = Math.max(0, (nowMs - lastMs) / 86400000);
 const ageMs = Math.max(0, nowMs - firstMs);
 const ageDays = ageMs / 86400000;
 const elapsedRounds = Math.max(1, Math.floor(ageMs / roundMs) + 1);
 const uniqueCount = info?.unique_ips || (Array.isArray(info?.all_ips) ? info.all_ips.length : 1) || 1;
 const hits = Math.max(1, info?.hits || 1);
 const persist = (Math.min(hits, elapsedRounds) + 1) / (elapsedRounds + 2);
 const breadth = 1 - Math.exp(-uniqueCount / strengthK);
 const fresh = Math.pow(0.5, idleDays / P.halfLifeDays);
 const tenure = 1 + (Math.min(ageDays, P.tenureDays) / P.tenureDays) * P.tenureBonus;
 return 100 * (P.persistWeight * persist + P.breadthWeight * breadth) * fresh * tenure;
}
function pruneAndRankCidrEntries(dict, nowMs, maxCapacity = Infinity, roundMs = CIDR_POLICY.roundMs, strengthK = CIDR_POLICY.strengthK) {
 const kept = [];
 let prunedCount = 0;
 for (const [cidr, info] of Object.entries(dict || {})) {
 if (!info) { prunedCount++; continue; }
 const lastMs = Date.parse(info.last_seen || info.first_seen || '') || nowMs;
 const hits = Math.max(1, info.hits || 1);
 if (nowMs - lastMs > CIDR_POLICY.ttlMs) { prunedCount++; continue; }
 if (hits <= 1 && (nowMs - lastMs > CIDR_POLICY.sandboxMs)) { prunedCount++; continue; }
 const isProtected = (hits <= 1) && (nowMs - lastMs <= CIDR_POLICY.sandboxMs);
 const score = calcCidrDynamicScore(info, nowMs, roundMs, strengthK);
 kept.push({ cidr, info, score, isProtected });
 }
 if (kept.length > maxCapacity) {
 kept.sort((a, b) => {
 if (a.isProtected !== b.isProtected) return a.isProtected ? -1 : 1;
 return b.score - a.score;
 });
 prunedCount += kept.length - maxCapacity;
 kept.length = maxCapacity;
 }
 kept.sort((a, b) => b.score - a.score);
 return { entries: kept.map(x => [x.cidr, x.info]), pruned: prunedCount > 0 };
}
function mergeCidrDict(targetDict, mapObj, validator, maxIps, maxCapacity, nowIso, nowMs, freshSet = null, roundMs = CIDR_POLICY.roundMs, strengthK = CIDR_POLICY.strengthK) {
 let changed = false;
 for (const [cidr, incomingIPs] of Object.entries(mapObj || {})) {
 if (!validator(cidr.split('/')[0])) continue;
 const existing = targetDict[cidr];
 const ipSet = new Set([
 ...(Array.isArray(existing?.all_ips) ? existing.all_ips : []),
 ...(Array.isArray(existing?.sample_ips) ? existing.sample_ips : []),
 ...(incomingIPs || [])
 ]);
 const prevUnique = existing ? (existing.unique_ips || 0) : 0;
 const lastMs = existing ? (Date.parse(existing.last_seen || '') || 0) : 0;
 const isFresh = !freshSet || (incomingIPs || []).some(ip => freshSet.has(ip));
 if (!existing) {
 const allList = [...ipSet].slice(0, maxIps);
 targetDict[cidr] = {
 hits: 1,
 unique_ips: allList.length,
 sample_ips: allList.slice(0, 5),
 all_ips: allList,
 first_seen: nowIso,
 last_seen: nowIso
 };
 changed = true;
 continue;
 }
 const firstMs = Date.parse(existing.first_seen || '') || lastMs || nowMs;
 const elapsedRounds = Math.max(1, Math.floor(Math.max(0, nowMs - firstMs) / roundMs) + 1);
 const baseHits = Math.max(1, Math.min(existing.hits || 1, elapsedRounds));
 const newRound = nowMs - lastMs >= roundMs;
 const uniqueGrew = ipSet.size > prevUnique;
 const bump = isFresh && newRound;
 const needClamp = (existing.hits || 1) > elapsedRounds;
 if (!uniqueGrew && !bump && !needClamp) continue;
 const allList = [...ipSet].slice(0, maxIps);
 targetDict[cidr] = {
 hits: baseHits + (bump ? 1 : 0),
 unique_ips: allList.length,
 sample_ips: allList.slice(0, 5),
 all_ips: allList,
 first_seen: existing.first_seen || nowIso,
 last_seen: (bump || uniqueGrew) ? nowIso : (existing.last_seen || nowIso)
 };
 changed = true;
 }
 const prunedRes = pruneAndRankCidrEntries(targetDict, nowMs, maxCapacity, roundMs, strengthK);
 if (prunedRes.pruned) changed = true;
 return { dict: Object.fromEntries(prunedRes.entries), changed };
}
const FLUSH_WINDOW_MS = 500;
const FLUSH_MAX_ROUNDS = 5;
function resolveFlushDelay(raw, fallback = FLUSH_WINDOW_MS) {
 if (raw === undefined || raw === null || raw === '') return fallback;
 return Math.max(0, Number(raw) || 0);
}
function scheduleWindowFlush(win, delay, flushFn) {
 if (win.promise) return win.promise;
 let p = null;
 p = (async () => {
 for (let round = 0; round < FLUSH_MAX_ROUNDS; round++) {
 if (delay > 0) await new Promise(r => setTimeout(r, delay));
 let hasMore = false;
 try { hasMore = await flushFn(); } catch (e) {}
 if (!hasMore) break;
 }
 if (win.promise === p) win.promise = null;
 })();
 win.promise = p;
 return p;
}
async function flushGlobalCIDRs(env, cidr4Map = {}, cidr64Map = {}, cidr48Map = {}, freshSet = null) {
 const kv = env?.KV || env?.kv;
 if (!kv) return;
 const nowDate = new Date();
 const nowMs = nowDate.getTime();
 const nowIso = formatStamp(nowMs, tzOffsetOf(env));
 const roundMs = resolveRoundMs(env);
 if (Object.keys(cidr4Map || {}).length > 0) {
 let g4 = {};
 try { g4 = (await kv.get('global_cidr4.json', { type: 'json' })) || {}; } catch (e) {}
 const res4 = mergeCidrDict(g4, cidr4Map, isPublicIPv4, CIDR_POLICY.v4.maxIps, CIDR_POLICY.v4.maxCapacity, nowIso, nowMs, freshSet, roundMs, CIDR_POLICY.v4.strengthK);
 if (res4.changed) {
 try { await kv.put('global_cidr4.json', JSON.stringify(res4.dict)); } catch (e) {}
 }
 }
 if (Object.keys(cidr48Map || {}).length > 0 || Object.keys(cidr64Map || {}).length > 0) {
 let raw6 = {};
 try { raw6 = (await kv.get('global_cidr6.json', { type: 'json' })) || {}; } catch (e) {}
 let g48 = raw6.v48 || {}, g64 = raw6.v64 || {};
 if (!raw6.v48 && !raw6.v64 && Object.keys(raw6).length > 0) {
 if (Object.keys(raw6)[0].includes('/48')) g48 = raw6;
 else g64 = raw6;
 }
 const r48 = mergeCidrDict(g48, cidr48Map, ip => Boolean(parseIPv6(ip)), CIDR_POLICY.v6_48.maxIps, CIDR_POLICY.v6_48.maxCapacity, nowIso, nowMs, freshSet, roundMs, CIDR_POLICY.v6_48.strengthK);
 const r64 = mergeCidrDict(g64, cidr64Map, ip => Boolean(parseIPv6(ip)), CIDR_POLICY.v6_64.maxIps, CIDR_POLICY.v6_64.maxCapacity, nowIso, nowMs, freshSet, roundMs, CIDR_POLICY.v6_64.strengthK);
 if (r48.changed || r64.changed) {
 try {
 await kv.put('global_cidr6.json', JSON.stringify({ updated_at: nowIso, v48: r48.dict, v64: r64.dict }));
 } catch (e) {}
 }
 }
}
const hotBuffer = { c4: {}, c48: {}, c64: {}, fresh: new Set() };
const hotWindow = { promise: null };
function mergeIntoHotBuffer(dst, src, maxIps) {
 for (const [cidr, ips] of Object.entries(src || {})) {
 const set = new Set(dst[cidr] || []);
 for (const ip of ips || []) {
 if (set.size >= maxIps) break;
 set.add(ip);
 }
 dst[cidr] = [...set];
 }
}
function recordGlobalCIDRs(env, cidr4Map = {}, cidr64Map = {}, cidr48Map = {}, freshSet = null) {
 const kv = env?.KV || env?.kv;
 if (!kv) return Promise.resolve();
 const hasAny = m => Boolean(m) && typeof m === 'object' && Object.keys(m).length > 0;
 if (!hasAny(cidr4Map) && !hasAny(cidr64Map) && !hasAny(cidr48Map)) return Promise.resolve();
 mergeIntoHotBuffer(hotBuffer.c4, cidr4Map, CIDR_POLICY.v4.maxIps);
 mergeIntoHotBuffer(hotBuffer.c48, cidr48Map, CIDR_POLICY.v6_48.maxIps);
 mergeIntoHotBuffer(hotBuffer.c64, cidr64Map, CIDR_POLICY.v6_64.maxIps);
 if (freshSet) {
 for (const ip of freshSet) hotBuffer.fresh.add(ip);
 } else {
 for (const m of [cidr4Map, cidr64Map, cidr48Map]) {
 for (const ips of Object.values(m || {})) {
 for (const ip of ips || []) hotBuffer.fresh.add(ip);
 }
 }
 }
 return scheduleWindowFlush(hotWindow, resolveFlushDelay(env?.CIDR_FLUSH_MS), async () => {
 const c4 = hotBuffer.c4, c48 = hotBuffer.c48, c64 = hotBuffer.c64;
 const fresh = hotBuffer.fresh;
 hotBuffer.c4 = {};
 hotBuffer.c48 = {};
 hotBuffer.c64 = {};
 hotBuffer.fresh = new Set();
 if (!Object.keys(c4).length && !Object.keys(c48).length && !Object.keys(c64).length) return false;
 await flushGlobalCIDRs(env, c4, c64, c48, fresh);
 return true;
 });
}
async function getGlobalCIDRsSorted(env, version = '4', prefix = '', ctx = null) {
 const kv = env?.KV || env?.kv;
 const tzOffset = tzOffsetOf(env);
 const roundMs = resolveRoundMs(env);
 const nowDate = new Date();
 const nowMs = nowDate.getTime();
 const nowIso = formatStamp(nowMs, tzOffset);
 if (version === '4') {
 let data = {};
 if (kv) try { data = (await kv.get('global_cidr4.json', { type: 'json' })) || {}; } catch (e) {}
 const norm = normalizeCidrStamps(data, tzOffset);
 const res4 = pruneAndRankCidrEntries(norm.dict, nowMs, CIDR_POLICY.v4.maxCapacity, roundMs, CIDR_POLICY.v4.strengthK);
 if ((res4.pruned || norm.changed) && kv) {
 const writeTask = kv.put('global_cidr4.json', JSON.stringify(Object.fromEntries(res4.entries))).catch(() => {});
 if (ctx?.waitUntil) ctx.waitUntil(writeTask);
 }
 return { sortedEntries: res4.entries, cidrs: res4.entries.map(e => e[0]), prefix: '/24', version: 'ipv4', defaultLimit: CIDR_POLICY.v4.defaultLimit, strengthK: CIDR_POLICY.v4.strengthK };
 }
 let raw = {};
 if (kv) try { raw = (await kv.get('global_cidr6.json', { type: 'json' })) || {}; } catch (e) {}
 let d48 = raw.v48 || {}, d64 = raw.v64 || {};
 if (!raw.v48 && !raw.v64 && Object.keys(raw).length > 0) {
 if (Object.keys(raw)[0].includes('/48')) d48 = raw;
 else d64 = raw;
 }
 const n48 = normalizeCidrStamps(d48, tzOffset);
 const n64 = normalizeCidrStamps(d64, tzOffset);
 const res48 = pruneAndRankCidrEntries(n48.dict, nowMs, CIDR_POLICY.v6_48.maxCapacity, roundMs);
 const res64 = pruneAndRankCidrEntries(n64.dict, nowMs, CIDR_POLICY.v6_64.maxCapacity, roundMs);
 if ((res48.pruned || res64.pruned || n48.changed || n64.changed) && kv) {
 const writeTask = kv.put('global_cidr6.json', JSON.stringify({
 updated_at: nowIso,
 v48: Object.fromEntries(res48.entries),
 v64: Object.fromEntries(res64.entries)
 })).catch(() => {});
 if (ctx?.waitUntil) ctx.waitUntil(writeTask);
 }
 const is48 = prefix === '48' || prefix === '/48';
 const target = is48 ? res48.entries : res64.entries;
 return {
 sortedEntries: target,
 cidrs: target.map(e => e[0]),
 prefix: is48 ? '/48' : '/64',
 version: 'ipv6',
 defaultLimit: is48 ? CIDR_POLICY.v6_48.defaultLimit : CIDR_POLICY.v6_64.defaultLimit,
 sorted48: res48.entries,
 sorted64: res64.entries
 };
}
const PERM_V4_KEY = 'perm4.txt';
const PERM_V48_KEY = 'perm48.txt';
const PERM_V64_PREFIX = 'perm64-';
const PERM64_KNOWN_GROUPS = ['2400', '2606', '2803', '2405', '2a06', '2c0f'];
const PERM_POLICY = {
 maxLines: 20000,
 exportConcurrency: 6
};
function permV64Key(group) {
 return `${PERM_V64_PREFIX}${group}.txt`;
}
async function mergePermKey(kv, key, incoming) {
 try {
 const existing = (await kv.get(key)) || '';
 const set = new Set(existing ? existing.split('\n').map(s => s.trim()).filter(Boolean) : []);
 const before = set.size;
 for (const raw of incoming || []) {
 const line = String(raw || '').trim();
 if (!line || set.has(line)) continue;
 if (set.size >= PERM_POLICY.maxLines) break;
 set.add(line);
 }
 if (set.size === before) return 0;
 await kv.put(key, [...set].join('\n'));
 return set.size - before;
 } catch (e) {
 return 0;
 }
}
const permBuffer = new Map();
const permWindow = { promise: null };
function enqueuePermLines(key, lines) {
 if (!permBuffer.has(key)) permBuffer.set(key, new Set());
 const bucket = permBuffer.get(key);
 for (const line of lines || []) {
 const v = String(line || '').trim();
 if (v) bucket.add(v);
 }
}
async function flushPermBuffer(kv) {
 if (!permBuffer.size) return;
 const snapshot = [...permBuffer.entries()];
 permBuffer.clear();
 await Promise.all(snapshot.map(([key, set]) => mergePermKey(kv, key, [...set])));
}
function schedulePermFlush(env, kv) {
 return scheduleWindowFlush(permWindow, resolveFlushDelay(env?.PERM_FLUSH_MS), async () => {
 if (!permBuffer.size) return false;
 await flushPermBuffer(kv);
 return permBuffer.size > 0;
 });
}
function recordPermCIDRs(env, ext = {}) {
 const kv = env?.KV || env?.kv;
 if (!kv || !ext) return Promise.resolve();
 let queued = 0;
 const addJob = (key, lines) => {
 if (!lines || !lines.length) return;
 enqueuePermLines(key, lines);
 queued += lines.length;
 };
 addJob(PERM_V4_KEY, Object.keys(ext.cidr4Map || {}));
 addJob(PERM_V48_KEY, Object.keys(ext.cidr48Map || {}));
 for (const cidr of Object.keys(ext.cidr64Map || {})) {
 const group = String(cidr).split(':')[0].toLowerCase();
 if (!group) continue;
 addJob(permV64Key(group), [cidr]);
 }
 if (!queued) return Promise.resolve();
 return schedulePermFlush(env, kv);
}
async function readPermV64Keys(kv) {
 const keys = [];
 let cursor;
 do {
 const page = await kv.list({ prefix: PERM_V64_PREFIX, cursor });
 for (const k of page.keys || []) {
 if (k && typeof k.name === 'string' && k.name.endsWith('.txt')) keys.push(k.name);
 }
 cursor = page.list_complete ? null : page.cursor;
 } while (cursor);
 return keys.sort();
}
async function readPermV64All(kv, discover = false) {
 const keys = discover ? await readPermV64Keys(kv) : PERM64_KNOWN_GROUPS.map(permV64Key);
 if (!keys.length) return '';
 const chunks = [];
 for (let i = 0; i < keys.length; i += PERM_POLICY.exportConcurrency) {
 const batch = keys.slice(i, i + PERM_POLICY.exportConcurrency);
 chunks.push(...await Promise.all(batch.map(k => kv.get(k).catch(() => ''))));
 }
 return chunks.filter(Boolean).map(t => t.trim()).filter(Boolean).join('\n');
}
async function verifyPoolAccess(env, url, isAuthed, host, userID, adminPass) {
 if (isAuthed) return true;
 const reqToken = (url.searchParams.get('token') || url.searchParams.get('key') || '').trim();
 if (!reqToken) return false;
 if (adminPass && reqToken === adminPass) return true;
 if (env.TOKEN && reqToken === env.TOKEN) return true;
 if (reqToken === await MD5MD5(host + userID)) return true;
 const subsList = await getSubsList(env);
 return subsList.some(s => s.token && s.token === reqToken);
}
function toSummaryTop(entries, limit = 15) {
 return entries.slice(0, limit).map(([cidr, info]) => ({
 cidr,
 hits: info?.hits || info?.unique_ips || 1
 }));
}
const SOURCE_TAG_SEP = '\u0001';
const OVERRIDE_SEP = '\u0002';
function parseNoteWithOverrides(rawNote = '') {
 const str = String(rawNote || '').trim();
 const qIdx = str.indexOf('?');
 if (qIdx === -1) return { tag: str, ov: {} };
 const tag = str.slice(0, qIdx).trim();
 const ov = {};
 let matched = false;
 for (const part of str.slice(qIdx + 1).split('&')) {
  const eq = part.indexOf('=');
  if (eq === -1) continue;
  const k = part.slice(0, eq).trim().toLowerCase();
  const v = part.slice(eq + 1).trim().toLowerCase();
  const boolVal = (v === '1' || v === 'true') ? true : ((v === '0' || v === 'false') ? false : undefined);
  if (boolVal === undefined) continue;
  if (k === 'time' || k === 'ts' || k === 'timestamp') { ov.time = boolVal; matched = true; }
  else if (k === 'alias' || k === 'meta' || k === 'src') { ov.alias = boolVal; matched = true; }
  else if (k === 'iptype' || k === 'ipmeta' || k === 'type') { ov.iptype = boolVal; matched = true; }
  else if (k === 'strip' || k === 'strip_alias') { ov.strip = boolVal; matched = true; }
 }
 return matched ? { tag, ov } : { tag: str, ov: {} };
}
function encodeOverrideMeta(ov) {
 return (ov && Object.keys(ov).length) ? (OVERRIDE_SEP + JSON.stringify(ov)) : '';
}
function decodeOverrideMeta(str = '') {
 const idx = str.indexOf(OVERRIDE_SEP);
 if (idx === -1) return { clean: str, ov: {} };
 let ov = {};
 try { ov = JSON.parse(str.slice(idx + 1)) || {}; } catch (e) {}
 return { clean: str.slice(0, idx), ov };
}
function attachSourceTag(line, sourceTag, mark = false, ov = null) {
 const idx = line.indexOf('#');
 const base = idx === -1 ? line : line.slice(0, idx);
 const existingNote = idx === -1 ? '' : line.slice(idx + 1).trim();
 const ovSuffix = encodeOverrideMeta(ov);
 if (mark) {
  return `${base}#${existingNote}${SOURCE_TAG_SEP}${sourceTag || ''}${ovSuffix}`;
 }
 if (!sourceTag && !ovSuffix) return line;
 const showTag = sourceTag && ov?.alias !== false;
 const noteText = showTag ? (existingNote ? `${existingNote} [${sourceTag}]` : `[${sourceTag}]`) : existingNote;
 return `${base}#${noteText}${ovSuffix}`;
}
function getIpTypeTag(addr) {
 const clean = (addr || '').replace(/^\[|\]$/g, '').trim();
 if (clean.includes(':')) return 'ipv6';
 if (isIPv4(clean)) return 'ipv4';
 return 'domain';
}
function dedupeIpItems(items) {
 const seen = new Set();
 const out = [];
 for (const item of items) {
 const addrPort = item.split('#')[0].trim().toLowerCase();
 if (!addrPort || seen.has(addrPort)) continue;
 seen.add(addrPort);
 out.push(item);
 }
 return out;
}
async function fetchAllBestIPs(env, subId, config_JSON, request, host, options = {}) {
 const { addKey } = getSubKVKeys(subId);
 const allowRandom = options.allowRandom !== false;
 const ctx = options.ctx || null;
 const subADDContent = env.KV ? await env.KV.get(addKey) : '';
 const allBestRawList = allowRandom && config_JSON?.优选订阅生成?.本地IP库?.随机IP && !subADDContent
 ? (await generateRandomIPs(request, config_JSON.优选订阅生成.本地IP库.随机数量, config_JSON.优选订阅生成.本地IP库.指定端口))[0]
 : await parseLinesToArray(subADDContent);
 const appendSource = config_JSON?.优选订阅生成?.追加源别名 !== false;
 const bestApis = [], bestIps = [];
 for (const elItem of allBestRawList) {
 if (/^(sub|https?):\/\//i.test(elItem)) {
 bestApis.push(elItem);
 } else if (!elItem.includes('://')) {
 const idx = elItem.indexOf('#');
 const rawAddr = idx > -1 ? elItem.slice(0, idx) : elItem;
 const addr = rawAddr.includes('*') ? replaceWildcardChars(rawAddr) : rawAddr;
 if (idx > -1) {
  const { tag, ov } = parseNoteWithOverrides(elItem.slice(idx + 1));
  bestIps.push(`${addr}#${tag}${encodeOverrideMeta(ov)}`);
 } else {
  bestIps.push(addr);
 }
 }
 }
 let finalIpList = [...bestIps];
 const fresh = new Set();
 for (const el of bestIps) {
 const addr = parseItemToAddr(el);
 if (addr) fresh.add(addr);
 }
 let apiChanged = false;
 if (bestApis.length > 0) {
 try {
 const [apiIps, , , apiFresh, metaDirty] = await fetchBestIpApi(bestApis, '443', host, appendSource, env, ctx);
 if (apiIps.length > 0) finalIpList = finalIpList.concat(apiIps);
 if (apiFresh) for (const addr of apiFresh) fresh.add(addr);
 apiChanged = Boolean(metaDirty);
 } catch (e) {}
 }
 return { list: dedupeIpItems(finalIpList), fresh, apiChanged, hasLocal: bestIps.length > 0 };
}
async function getOutboundPoolData(env) {
	if (outboundsMemCache.data && Date.now() - outboundsMemCache.at < OUTBOUNDS_MEM_TTL_MS) {
		return outboundsMemCache.data;
	}
	const kv = env?.KV || env?.kv;
	if (!kv) return { version: 1, updated: 0, source: 'none', countries: DEFAULT_SSTP_COUNTRIES, pools: { sstp: [] } };
	let data = null;
	try { data = await kv.get(OUTBOUND_POOL_KV_KEY, { type: 'json' }); } catch (e) {}
	if (!data || typeof data !== 'object' || typeof data.pools !== 'object') {
		data = { version: 1, updated: 0, source: 'empty', countries: DEFAULT_SSTP_COUNTRIES, pools: { sstp: [] } };
	}
	outboundsMemCache = { data, at: Date.now() };
	return data;
}
async function collectSubnetsToPool(env, sub, request, host, userID, ctx = null, forcePerm = false) {
 const kv = env?.KV || env?.kv;
 if (!kv || !sub) return { ips: 0, cidr4: 0, cidr48: 0, cidr64: 0, skipped: true };
 const config_JSON = await readConfigJson(env, host, userID, 'SubHub-Version/3.3', false, sub.id, sub.name || '');
 const { list, fresh, apiChanged, hasLocal } = await fetchAllBestIPs(env, sub.id, config_JSON, request, host, { allowRandom: false, ctx });
 if (!list.length) return { ips: 0, cidr4: 0, cidr48: 0, cidr64: 0, skipped: true };
 if (!apiChanged && !hasLocal && !forcePerm) {
 return { ips: list.length, cidr4: 0, cidr48: 0, cidr64: 0, skipped: true };
 }
 const ext = extractIPsAndCIDRs(list);
 const tasks = [];
 if (apiChanged || hasLocal) tasks.push(recordGlobalCIDRs(env, ext.cidr4Map, ext.cidr64Map, ext.cidr48Map, fresh));
 if (apiChanged || forcePerm) tasks.push(recordPermCIDRs(env, ext));
 if (tasks.length) await Promise.all(tasks);
 return {
 ips: list.length,
 cidr4: Object.keys(ext.cidr4Map).length,
 cidr48: Object.keys(ext.cidr48Map).length,
 cidr64: Object.keys(ext.cidr64Map).length,
 skipped: false
 };
}
function computeFullNodePath(config_JSON, extraQueryStr = '') {
 const addrPlaceholder = '{{IP:PORT}}';
 const proxyTplCfg = config_JSON.反代?.路径模板?.[config_JSON.反代?.SOCKS5?.启用?.toUpperCase()];
 let pathProxyParam = '';
 if (proxyTplCfg && config_JSON.反代?.SOCKS5?.账号) {
 pathProxyParam = (config_JSON.反代.SOCKS5.全局 ? proxyTplCfg.全局 : proxyTplCfg.标准).replace(addrPlaceholder, config_JSON.反代.SOCKS5.账号);
 } else if (config_JSON.反代?.PROXYIP && config_JSON.反代.PROXYIP !== 'auto') {
 pathProxyParam = (config_JSON.反代?.路径模板?.PROXYIP || 'proxyip=' + addrPlaceholder).replace(addrPlaceholder, config_JSON.反代.PROXYIP);
 }
 let proxyQueryStr = '';
 if (pathProxyParam.includes('?')) {
 [pathProxyParam, proxyQueryStr] = pathProxyParam.split('?');
 }
 const rawPath = (config_JSON.PATH || '/').replace(pathProxyParam, '').replace('//', '/');
 const normalizedPath = rawPath === '/' ? '' : rawPath.replace(/\/+(?=\?|$)/, '').replace(/\/+$/, '');
 const [pathOnly, ...queryParts] = normalizedPath.split('?');
 const rawQuery = queryParts.join('?');
 const baseParams = [];
 const edParams = [];
 for (const part of rawQuery.split('&').filter(Boolean)) {
 if (/^ed=/i.test(part)) edParams.push(part);
 else baseParams.push(part);
 }
 if (proxyQueryStr) baseParams.push(...proxyQueryStr.split('&').filter(Boolean));
 if (extraQueryStr) baseParams.push(...extraQueryStr.split('&').filter(Boolean));
 if (config_JSON.启用0RTT && !edParams.length) edParams.push('ed=2560');
 const allParams = [...baseParams, ...edParams];
 const finalQueryStr = allParams.length ? '?' + allParams.join('&') : '';
 config_JSON.完整节点路径 = (pathOnly || '/') + (pathOnly && pathProxyParam ? '/' : '') + pathProxyParam + finalQueryStr;
}
async function readConfigJson(env, hostname, userID, UA = 'Mozilla/5.0', resetFlag = false, subId = 'default', subNameHint = '') {
 const kv = env.KV || env.kv;
 const { configKey } = getSubKVKeys(subId);
 const xmuxDefaults = { maxConnections: 4, maxConcurrency: 0, cMaxReuseTimes: 0, hMaxRequestTimes: 0, hMaxReusableSecs: 3600, hKeepAlivePeriod: 0 };
 let subName = subId === 'default' ? 'edgetunnel' : 'SubHub';
 if (subNameHint) subName = subNameHint;
 else if (subId !== 'default' && kv) {
 try {
 const list = await kv.get('subs_list.json', { type: 'json' });
 const item = list?.find(s => s.id === subId);
 if (item?.name) subName = item.name;
 } catch (e) {}
 }
 const defaultCfg = {
 TIME: new Date().toISOString(),
 HOST: hostname,
 HOSTS: [hostname],
 UUID: userID,
 PATH: '/',
 ALPN: '',
 协议类型: 'vless',
 传输协议: 'ws',
 gRPC模式: 'gun',
 gRPCUserAgent: UA,
 跳过证书验证: false,
 启用0RTT: false,
 TLS分片: null,
 随机路径: false,
 ECH: false,
 ECHConfig: { DNS: 'https://dns.alidns.com/dns-query', SNI: 'cloudflare-ech.com' },
 连接复用: { 启用: false, xmux: { ...xmuxDefaults } },
 SS: { 加密方式: 'aes-128-gcm', TLS: true },
 Fingerprint: 'chrome',
 优选订阅生成: {
 local: true,
 本地IP库: { 随机IP: true, 随机数量: 16, 指定端口: -1 },
 SUBNAME: subName,
 SUBUpdateTime: 3,
 TOKEN: await MD5MD5(hostname + userID),
 },
 订阅转换配置: {
 SUBAPI: DEFAULT_SUBAPI, SUBCONFIG: DEFAULT_SUBCONFIG,
 SUBEMOJI: false, SUBLIST: false, UDP: false, XUDP: false,
 TLS13: false, APPEND_TYPE: false, SORT: false, EXPAND: true,
 },
 反代: {
 PROXYIP: 'auto',
 SOCKS5: { 启用: null, 全局: false, 账号: '' },
 路径模板: {
 PROXYIP: 'proxyip={{IP:PORT}}',
 SOCKS5: { 全局: 'socks5://{{IP:PORT}}', 标准: 'socks5={{IP:PORT}}' },
 HTTP: { 全局: 'http://{{IP:PORT}}', 标准: 'http={{IP:PORT}}' },
 HTTPS: { 全局: 'https://{{IP:PORT}}', 标准: 'https={{IP:PORT}}' }
 }
 }
 };
 let config_JSON = defaultCfg;
 if (kv) {
 try {
 const saved = await kv.get(configKey);
 if (!saved || resetFlag) {
 await kv.put(configKey, JSON.stringify(defaultCfg, null, 2));
 } else {
 config_JSON = JSON.parse(saved);
 }
 } catch (e) {}
 }
 config_JSON.订阅转换配置 = { ...defaultCfg.订阅转换配置, ...(config_JSON.订阅转换配置 || {}) };
 config_JSON.连接复用 = { 启用: false, ...(config_JSON.连接复用 || {}), xmux: { ...xmuxDefaults, ...(config_JSON.连接复用?.xmux || {}) } };
 config_JSON.ECHConfig = { ...defaultCfg.ECHConfig, ...(config_JSON.ECHConfig || {}) };
 config_JSON.SS = { ...defaultCfg.SS, ...(config_JSON.SS || {}) };
 config_JSON.反代 = { ...defaultCfg.反代, ...(config_JSON.反代 || {}), 路径模板: { ...defaultCfg.反代.路径模板, ...(config_JSON.反代?.路径模板 || {}) } };
 config_JSON.优选订阅生成 = { ...defaultCfg.优选订阅生成, ...(config_JSON.优选订阅生成 || {}) };
 {
 const bestGenCfg = config_JSON.优选订阅生成;
 const legacyMergeFlag = bestGenCfg.追加来源与类型;
 if (bestGenCfg.追加时间戳 === undefined) bestGenCfg.追加时间戳 = true;
 if (bestGenCfg.追加源别名 === undefined) bestGenCfg.追加源别名 = legacyMergeFlag !== false;
 if (bestGenCfg.追加IP类型 === undefined) bestGenCfg.追加IP类型 = legacyMergeFlag !== false;
 if (bestGenCfg.去除原有别名 === undefined) bestGenCfg.去除原有别名 = bestGenCfg.去除源别名 === true;
 delete bestGenCfg.追加来源与类型;
 delete bestGenCfg.去除源别名;
 }
 config_JSON.HOST = config_JSON.HOST || hostname;
 if (!Array.isArray(config_JSON.HOSTS) || !config_JSON.HOSTS.length) {
 config_JSON.HOSTS = env.HOST ? (await parseLinesToArray(env.HOST)).map(h => h.toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0]) : [hostname];
 }
 config_JSON.UUID = config_JSON.UUID || userID;
 config_JSON.PATH = env.PATH ? (env.PATH.startsWith('/') ? env.PATH : '/' + env.PATH) : (config_JSON.PATH || '/');
 config_JSON.ALPN = config_JSON.ALPN || '';
 config_JSON.gRPC模式 = config_JSON.gRPC模式 || 'gun';
 config_JSON.gRPCUserAgent = config_JSON.gRPCUserAgent || UA;
 config_JSON.Fingerprint = config_JSON.Fingerprint || 'chrome';
 config_JSON.协议类型 = config_JSON.协议类型 || 'vless';
 config_JSON.传输协议 = config_JSON.传输协议 || 'ws';
 const baseHost = config_JSON.HOST || hostname;
 const baseHosts = Array.isArray(config_JSON.HOSTS) && config_JSON.HOSTS.length ? [...config_JSON.HOSTS] : [baseHost];
 const basePath = config_JSON.PATH || '/';
 const savedProfiles = (config_JSON.协议配置 && typeof config_JSON.协议配置 === 'object') ? config_JSON.协议配置 : {};
 const normHosts = (arr, fb) => (Array.isArray(arr) && arr.length ? arr : fb);
 config_JSON.协议配置 = {
  ws: {
   HOST: savedProfiles.ws?.HOST || baseHost,
   HOSTS: normHosts(savedProfiles.ws?.HOSTS, baseHosts),
   PATH: savedProfiles.ws?.PATH || basePath,
   启用0RTT: savedProfiles.ws?.启用0RTT !== undefined ? Boolean(savedProfiles.ws.启用0RTT) : Boolean(config_JSON.启用0RTT)
  },
  xhttp: {
   HOST: savedProfiles.xhttp?.HOST || baseHost,
   HOSTS: normHosts(savedProfiles.xhttp?.HOSTS, baseHosts),
   PATH: savedProfiles.xhttp?.PATH || basePath,
   连接复用: {
    启用: savedProfiles.xhttp?.连接复用?.启用 !== undefined ? Boolean(savedProfiles.xhttp.连接复用.启用) : Boolean(config_JSON.连接复用?.启用),
    xmux: { ...xmuxDefaults, ...(config_JSON.连接复用?.xmux || {}), ...(savedProfiles.xhttp?.连接复用?.xmux || {}) }
   }
  },
  grpc: {
   HOST: savedProfiles.grpc?.HOST || baseHost,
   HOSTS: normHosts(savedProfiles.grpc?.HOSTS, baseHosts),
   PATH: savedProfiles.grpc?.PATH || basePath,
   gRPC模式: savedProfiles.grpc?.gRPC模式 || config_JSON.gRPC模式 || 'gun',
   gRPCUserAgent: savedProfiles.grpc?.gRPCUserAgent || config_JSON.gRPCUserAgent || UA
  }
 };
 if (!config_JSON.优选订阅生成.TOKEN) config_JSON.优选订阅生成.TOKEN = await MD5MD5(hostname + config_JSON.UUID);
 computeFullNodePath(config_JSON);
 return config_JSON;
}
function applyProtocolProfile(config_JSON, proto) {
 const p = (proto || config_JSON?.传输协议 || 'ws').toLowerCase();
 if (!['ws', 'xhttp', 'grpc'].includes(p)) return;
 config_JSON.传输协议 = p;
 const prof = config_JSON.协议配置?.[p];
 if (!prof) return;
 if (prof.HOST) config_JSON.HOST = prof.HOST;
 if (Array.isArray(prof.HOSTS) && prof.HOSTS.length) config_JSON.HOSTS = [...prof.HOSTS];
 if (prof.PATH) config_JSON.PATH = prof.PATH;
 if (p === 'ws' && prof.启用0RTT !== undefined) config_JSON.启用0RTT = Boolean(prof.启用0RTT);
 if (p === 'xhttp' && prof.连接复用) {
  config_JSON.连接复用 = {
   启用: Boolean(prof.连接复用.启用),
   xmux: { ...(config_JSON.连接复用?.xmux || {}), ...(prof.连接复用.xmux || {}) }
  };
 }
 if (p === 'grpc') {
  if (prof.gRPC模式) config_JSON.gRPC模式 = prof.gRPC模式;
  if (prof.gRPCUserAgent) config_JSON.gRPCUserAgent = prof.gRPCUserAgent;
 }
}
function getTransportConfig(cfgObj = {}) {
 const isGrpc = cfgObj.传输协议 === 'grpc';
 const uid = cfgObj.UUID || '';
 const [hKey, pKey] = uid.length >= 32 ? [uid.slice(1, 7), '_' + uid.slice(25, 31)] : ['user_xpad', '_xpad'];
 const xExtra = { xPaddingObfsMode: true, xPaddingMethod: 'tokenish', xPaddingPlacement: 'queryInHeader', xPaddingHeader: hKey, xPaddingKey: pKey };
 if (cfgObj.连接复用?.启用 === true && cfgObj.连接复用?.xmux) xExtra.xmux = cfgObj.连接复用.xmux;
 return {
 type: isGrpc ? `grpc&mode=${cfgObj.gRPC模式 === 'multi' ? 'multi' : 'gun'}` : (cfgObj.传输协议 === 'xhttp' ? `xhttp&mode=stream-one&extra=${encodeURIComponent(JSON.stringify(xExtra))}` : 'ws'),
 pathFieldName: isGrpc ? 'serviceName' : 'path',
 hostFieldName: isGrpc ? 'authority' : 'host'
 };
}
function getTransportPathValue(cfgObj = {}, nodePathArg = '/') {
 const pathVal = cfgObj.随机路径 ? randomizePath(nodePathArg) : nodePathArg;
 return cfgObj.传输协议 === 'grpc' ? (pathVal.split('?')[0] || '/') : pathVal;
}
function randomizePath(fullNodePath = '/') {
 const dirs = ['about', 'api', 'app', 'assets', 'blog', 'data', 'docs', 'feed', 'index', 'live', 'media', 'news', 'static', 'stream', 'view'];
 const rand = dirs.sort(() => 0.5 - Math.random()).slice(0, 2).join('/');
 return fullNodePath === '/' ? `/${rand}` : `/${rand + fullNodePath.replace('/?', '?')}`;
}
async function MD5MD5(inputText) {
 const enc = new TextEncoder();
 const h1 = Array.from(new Uint8Array(await crypto.subtle.digest('MD5', enc.encode(inputText)))).map(b => b.toString(16).padStart(2, '0')).join('');
 const h2 = Array.from(new Uint8Array(await crypto.subtle.digest('MD5', enc.encode(h1.slice(7, 27))))).map(b => b.toString(16).padStart(2, '0')).join('');
 return h2.toLowerCase();
}
function base64SecretEncode(plaintext, secret) {
 const enc = new TextEncoder(), data = enc.encode(plaintext), key = enc.encode(secret);
 let binary = '';
 for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i] ^ key[i % key.length]);
 return btoa(binary);
}
async function parseLinesToArray(inputText) {
 return (inputText && typeof inputText === 'string') ? inputText.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean) : [];
}
function replaceWildcardChars(inputText) {
 return inputText.includes('*') ? inputText.replace(/\*/g, () => Math.random().toString(36).slice(2, 3)) : inputText;
}
function detectCnIsp(request) {
 const map = { '4134': 'ct', '4809': 'ct', '4811': 'ct', '4812': 'ct', '4815': 'ct', '4837': 'cu', '4814': 'cu', '9929': 'cu', '9808': 'cmcc', '56040': 'cmcc', '56041': 'cmcc', '56042': 'cmcc' };
 return map[String(request?.cf?.asn || '')] || 'cf';
}
async function generateRandomIPs(request, count = 16, targetPort = -1) {
 const cfport = [443, 2053, 2083, 2087, 2096, 8443];
 const cidrs = ['104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '162.159.0.0/16'];
 const gen = cidr => {
 const [base, pre] = cidr.split('/'), hostBits = 32 - parseInt(pre, 10);
 const ipInt = base.split('.').reduce((a, p, i) => a | (parseInt(p, 10) << (24 - i * 8)), 0);
 const randIP = (((ipInt & ((0xFFFFFFFF << hostBits) >>> 0)) >>> 0) + Math.floor(Math.random() * (2 ** hostBits))) >>> 0;
 return [(randIP >>> 24) & 255, (randIP >>> 16) & 255, (randIP >>> 8) & 255, randIP & 255].join('.');
 };
 const ips = Array.from({ length: count }, (_, i) => `${gen(cidrs[Math.floor(Math.random() * cidrs.length)])}:${targetPort === -1 ? cfport[Math.floor(Math.random() * cfport.length)] : targetPort}#官方优选${i + 1}`);
 return [ips, ips.join('\n')];
}
function fnv1a(str) {
 let h = 0x811c9dc5;
 for (let i = 0; i < str.length; i++) {
 h ^= str.charCodeAt(i);
 h = Math.imul(h, 0x01000193) >>> 0;
 }
 return h.toString(16).padStart(8, '0');
}
async function fetchBestIpApi(bestApis, defaultPort = '443', host = '', appendSource = true, env = null, ctx = null) {
 const bestIps = [], otherNodesLink = [], proxyIpPool = [];
 const fresh = new Set();
 const kv = env?.KV || env?.kv;
 const nowIso = formatStamp(Date.now(), tzOffsetOf(env));
 let meta = {};
 if (kv) { try { meta = (await kv.get('src_meta.json', { type: 'json' })) || {}; } catch (e) {} }
 let metaDirty = false;
 const tasks = bestApis.map(async api => {
 try {
 const hashIdx = api.indexOf('#');
 const rawUrl = hashIdx > -1 ? api.slice(0, hashIdx).trim() : api.trim();
 const parsedNote = hashIdx > -1 ? parseNoteWithOverrides(api.slice(hashIdx + 1)) : { tag: '', ov: {} };
 const sourceTag = appendSource ? parsedNote.tag : '';
 const sourceOv = parsedNote.ov;
 let targetUrl = rawUrl.replace(/^sub:\/\//i, 'https://');
 if (!targetUrl.startsWith('http')) targetUrl = 'https://' + targetUrl;
 const parsed = new URL(targetUrl);
 if (host && (parsed.hostname === host || parsed.host === host)) return null;
 const res = await fetch(targetUrl, { headers: { 'User-Agent': 'SubHub/3.3' }, signal: AbortSignal.timeout(3500) });
 if (!res.ok) return null;
 const lines = await parseLinesToArray(await res.text());
 const norm = lines.filter(l => l && !l.startsWith('#')).sort().join('\n');
 const h = fnv1a(norm);
 const prev = meta[rawUrl];
 const changed = !prev || prev.h !== h;
 if (changed) {
 meta[rawUrl] = { h, n: lines.length, c: nowIso };
 metaDirty = true;
 }
 return { lines, sourceTag, sourceOv, changed };
 } catch (e) { return null; }
 });
 for (const r of await Promise.allSettled(tasks)) {
 if (r.status !== 'fulfilled' || !r.value || !Array.isArray(r.value.lines)) continue;
 const { lines, sourceTag, sourceOv, changed } = r.value;
 for (const line of lines) {
 if (line.includes('://')) otherNodesLink.push(attachSourceTag(line, sourceTag, false, sourceOv));
 else if (line.includes('.') || line.includes(':')) {
 bestIps.push(attachSourceTag(line, sourceTag, true, sourceOv));
 if (changed) {
 const addr = parseItemToAddr(line);
 if (addr) fresh.add(addr);
 }
 }
 }
 }
 if (metaDirty && kv) {
 const putMeta = kv.put('src_meta.json', JSON.stringify(meta)).catch(() => {});
 if (ctx?.waitUntil) ctx.waitUntil(putMeta);
 else await putMeta;
 }
 return [bestIps, otherNodesLink, proxyIpPool, fresh, metaDirty];
}
function patchClashConfig(clash_yaml, config_JSON = {}) {
 const uuid = config_JSON?.UUID || null;
 const echEnabled = Boolean(config_JSON?.ECH);
 const HOSTS = Array.isArray(config_JSON?.HOSTS) ? [...config_JSON.HOSTS] : [];
 const ECH_SNI = config_JSON?.ECHConfig?.SNI || null;
 const ECH_DNS = config_JSON?.ECHConfig?.DNS;
 const needHandleEch = Boolean(uuid && echEnabled);
 const gRPCUserAgent = typeof config_JSON?.gRPCUserAgent === 'string' && config_JSON.gRPCUserAgent.trim() ? config_JSON.gRPCUserAgent.trim() : null;
 const needHandleGrpc = config_JSON?.传输协议 === 'grpc' && Boolean(gRPCUserAgent);
 let res = clash_yaml.replace(/mode:\s*Rule\b/g, 'mode: rule');
 if (needHandleEch && ECH_DNS) {
 res = res.replace(/(dns:\n)/, `$1 nameserver-policy:\n '${HOSTS.join("', '")}': ${ECH_DNS}\n`);
 }
 if (needHandleGrpc || needHandleEch) {
 const lines = res.split('\n'), modifiedLines = [];
 let inProxies = false, currentBlock = [];
 const flush = () => {
 if (!currentBlock.length) return;
 let block = currentBlock.join('\n');
 if (block.includes(uuid)) {
 if (needHandleGrpc && block.includes('type: grpc')) {
 block = block.replace(/(grpc-opts:\n(?:\s+.*\n)*?\s+grpc-service-name:[^\n]*)/, `$1\n headers:\n User-Agent: ${JSON.stringify(gRPCUserAgent)}`);
 }
 if (needHandleEch) {
 block = block.replace(/((?:uuid|password):\s*[^\n]+)/, `$1\n ech: true\n ech-opts:\n enable: true\n sni: ${ECH_SNI}`);
 }
 }
 modifiedLines.push(block);
 currentBlock = [];
 };
 for (const line of lines) {
 if (/^proxies:\s*$/.test(line)) { inProxies = true; modifiedLines.push(line); continue; }
 if (inProxies) {
 if (/^[a-zA-Z0-9_-]+:\s*$/.test(line)) { flush(); inProxies = false; modifiedLines.push(line); continue; }
 if (/^\s*-\s*\{?name:/.test(line)) flush();
 currentBlock.push(line);
 } else modifiedLines.push(line);
 }
 flush();
 res = modifiedLines.join('\n');
 }
 return res;
}
async function patchSingboxConfig(singbox_json, config_JSON = {}) {
 try {
 const config = JSON.parse(singbox_json);
 const uuid = config_JSON?.UUID;
 if (Array.isArray(config.outbounds)) {
 for (const ob of config.outbounds) {
 if (!uuid || ob.uuid === uuid || ob.password === uuid) {
 if (config_JSON.跳过证书验证) { ob.tls = { enabled: true, ...(ob.tls || {}), insecure: true }; }
 if (config_JSON.ECH) {
 ob.tls = { enabled: true, ...(ob.tls || {}), ech: { enabled: true, pq_signature_schemes_enabled: true, dynamic_record_sizing_disabled: false } };
 }
 if (config_JSON.gRPCUserAgent && ob.type === 'vless' && ob.transport?.type === 'grpc') {
 ob.transport.headers = { ...(ob.transport.headers || {}), 'User-Agent': config_JSON.gRPCUserAgent };
 }
 }
 }
 }
 return JSON.stringify(config, null, 2);
 } catch (e) { return singbox_json; }
}
function renderLoginHTML(error = '') {
 return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>SubHub 管理登录</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}.card{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:32px;width:100%;max-width:400px;box-shadow:0 10px 25px -5px rgba(0,0,0,.4)}h1{font-size:24px;font-weight:700;text-align:center;margin-bottom:8px;color:#38bdf8}p.desc{font-size:14px;text-align:center;color:#94a3b8;margin-bottom:24px}.input-group{margin-bottom:20px}label{display:block;font-size:13px;font-weight:600;margin-bottom:8px;color:#cbd5e1}input{width:100%;padding:12px 16px;background:#0f172a;border:1px solid #334155;border-radius:8px;color:#fff;font-size:15px;outline:none}input:focus{border-color:#38bdf8}button{width:100%;padding:12px;background:#0284c7;border:none;border-radius:8px;color:#fff;font-size:16px;font-weight:600;cursor:pointer}button:hover{background:#0369a1}.error{background:rgba(239,68,68,.15);border:1px solid #ef4444;color:#fca5a5;padding:10px;border-radius:8px;font-size:13px;margin-bottom:16px;text-align:center}</style></head><body><div class="card"><h1>SubHub 控制台</h1><p class="desc">多订阅转换与优选配置中枢</p>${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}<form method="POST" action="/login"><div class="input-group"><label for="password">管理员密码</label><input type="password" id="password" name="password" placeholder="请输入 ADMIN 密码" required autofocus /></div><button type="submit">登 录</button></form></div></body></html>`;
}
function renderAdminHTML(activeSubId, subsList, config, addIps, host) {
 const currentSub = subsList.find(s => s.id === activeSubId) || subsList[0];
 const isDefault = currentSub.id === 'default';
 const subConfig = config.订阅转换配置 || {};
 const currentAlpn = (config.ALPN || '').trim();
 const isPresetAlpn = ['', 'h2,http/1.1', 'h2', 'http/1.1', 'h3'].includes(currentAlpn);
 const currentToken = (currentSub.token ?? config.优选订阅生成?.TOKEN ?? '').trim();
 return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>SubHub 管理面板</title> <style>:root{--bg-main:#0b0f19;--bg-card:#151d2f;--bg-input:#0b1120;--border:#243049;--accent:#38bdf8;--success:#10b981;--danger:#ef4444;--text-main:#f8fafc;--text-muted:#94a3b8}*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg-main);color:var(--text-main);line-height:1.5;padding:16px;min-height:100vh}.container{max-width:960px;margin:0 auto}header{display:flex;justify-content:space-between;align-items:center;padding:16px 0 24px;border-bottom:1px solid var(--border);margin-bottom:24px;flex-wrap:wrap;gap:12px}.logo{font-size:22px;font-weight:800;color:var(--accent)}.user-bar{display:flex;align-items:center;gap:12px;font-size:14px}.logout-btn{color:var(--text-muted);text-decoration:none;padding:6px 12px;border:1px solid var(--border);border-radius:6px}.logout-btn:hover{border-color:var(--danger);color:var(--danger)}.sub-tabs-card,.form-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:20px;margin-bottom:20px}.sub-tabs-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px}.sub-tabs{display:flex;flex-wrap:wrap;gap:8px}.tab-item{padding:8px 16px;background:var(--bg-input);border:1px solid var(--border);border-radius:8px;color:var(--text-muted);font-size:14px;font-weight:600;text-decoration:none;display:flex;align-items:center;gap:6px}.tab-item.active{background:#0284c7;border-color:#38bdf8;color:#fff}.btn-create-sub{background:#1e293b;border:1px dashed #475569;color:#38bdf8;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}.link-box{background:linear-gradient(140deg,rgba(56,189,248,.09) 0%,rgba(16,185,129,.06) 55%,rgba(15,23,42,0) 100%);border:1px solid rgba(56,189,248,.24);border-radius:14px;padding:16px 18px 18px;margin-bottom:24px}.link-box-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:9px}.link-box-title{font-size:12px;font-weight:700;color:#94a3b8;letter-spacing:.06em}.link-box-tip{font-size:11px;color:#64748b}.link-main{display:flex;gap:10px;align-items:stretch}.short-url{flex:1 1 auto;min-width:0;display:flex;align-items:center;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;font-weight:600;color:#7dd3fc;background:rgba(2,6,23,.6);border:1px solid rgba(56,189,248,.26);padding:10px 13px;border-radius:9px;word-break:break-all;line-height:1.4}.btn-copy-main{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;background:#0284c7;color:#fff;border:none;border-radius:9px;padding:0 18px;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .15s,transform .12s}.btn-copy-main:hover{background:#0369a1}.btn-copy-main:active{transform:translateY(1px)}.export-grid{display:grid;grid-template-columns:84px minmax(0,1fr);gap:9px 14px;margin-top:16px;padding-top:15px;border-top:1px solid rgba(148,163,184,.14)}.export-label{display:flex;align-items:center;font-size:12px;font-weight:600;color:#94a3b8;white-space:nowrap}.export-chips{display:flex;flex-wrap:wrap;gap:7px;min-width:0}.chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border-radius:999px;background:rgba(15,23,42,.7);border:1px solid #243049;color:#cbd5e1;font-size:12.5px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap;transition:border-color .15s,color .15s,background .15s,transform .12s}.chip:hover{border-color:#38bdf8;color:#e0f2fe;background:rgba(2,132,199,.18)}.chip:active{transform:translateY(1px)}.chip .sub{color:#64748b;font-weight:500}.chip .dot{width:6px;height:6px;border-radius:50%;flex:0 0 auto;background:#38bdf8}.chip .dot.b{background:#38bdf8}.chip .dot.p{background:#c084fc}.chip .dot.g{background:#34d399}.chip.green{border-color:rgba(5,150,105,.5);background:rgba(6,78,59,.32);color:#6ee7b7}.chip.green:hover{border-color:#34d399;background:rgba(6,95,70,.5);color:#a7f3d0}.chip.green .dot{background:#34d399}.chip .num{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:16px;padding:0 5px;margin-left:2px;border-radius:5px;background:rgba(148,163,184,.16);color:#cbd5e1;font-size:10.5px;font-weight:700;font-variant-numeric:tabular-nums}.chip.ghost{background:transparent;border-style:dashed;color:#94a3b8;font-size:11.5px;padding:0 10px}.chip.ghost:hover{border-color:#38bdf8;color:#e0f2fe;background:rgba(2,132,199,.12)}.btn-mini{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:7px;background:rgba(15,23,42,.7);border:1px solid #243049;color:#94a3b8;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;transition:border-color .15s,color .15s,background .15s}.btn-mini:hover{border-color:#38bdf8;color:#e0f2fe;background:rgba(2,132,199,.14)}.btn-mini:disabled{opacity:.55;cursor:default}.btn-chip{font-size:12px;padding:5px 10px;border-radius:6px;background:var(--bg-input);border:1px solid var(--border);color:var(--text-main);cursor:pointer;text-decoration:none}.btn-chip:hover{border-color:var(--accent);color:var(--accent)}@media(max-width:560px){.export-grid{grid-template-columns:1fr;gap:7px}.export-label{margin-top:4px}.link-main{flex-direction:column}.btn-copy-main{height:40px;justify-content:center}}.section-title{font-size:16px;font-weight:700;margin-bottom:14px;color:#e2e8f0;display:flex;align-items:center;justify-content:space-between;border-left:3px solid var(--accent);padding-left:8px}.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-bottom:16px}.form-group{display:flex;flex-direction:column;gap:6px}label{font-size:13px;font-weight:600;color:#cbd5e1;display:flex;justify-content:space-between;align-items:center}label span.tip{font-weight:normal;color:var(--text-muted);font-size:12px}input,select,textarea{width:100%;padding:10px 14px;background:var(--bg-input);border:1px solid var(--border);border-radius:8px;color:#fff;font-size:14px;outline:none}input:focus,select:focus,textarea:focus{border-color:var(--accent)}textarea{font-family:monospace;min-height:140px;resize:vertical}.checkbox-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;padding:14px;background:rgba(0,0,0,.25);border-radius:10px;border:1px solid var(--border)}.checkbox-label{display:flex;align-items:flex-start;justify-content:flex-start;gap:8px;cursor:pointer;font-size:13px;color:#e2e8f0;line-height:1.45}.checkbox-label input{width:auto;margin-top:2px;flex:0 0 auto}.opt-row{display:flex;flex-wrap:wrap;gap:10px 24px;margin-bottom:14px}.footer-bar{position:sticky;bottom:16px;z-index:50;display:flex;justify-content:space-between;align-items:center;background:rgba(30,41,59,.95);backdrop-filter:blur(10px);border:1px solid #334155;padding:12px 20px;border-radius:12px;margin-top:24px}.btn-save{background:var(--success);color:#fff;border:none;padding:10px 24px;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer}.btn-danger{background:transparent;border:1px solid var(--danger);color:var(--danger);padding:8px 14px;border-radius:8px;font-size:13px;cursor:pointer}.btn-danger:hover{background:var(--danger);color:#fff}.btn-secondary{background:var(--bg-input);border:1px solid var(--border);color:#cbd5e1;padding:8px 14px;border-radius:8px;font-size:13px;cursor:pointer}.modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.8);backdrop-filter:blur(4px);z-index:99999;display:none;align-items:center;justify-content:center;padding:16px}.modal-overlay.active{display:flex!important}.modal-card{background:#16161a;border:1px solid #2a2a32;border-radius:14px;padding:22px 24px;width:100%;max-width:440px}.modal-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.modal-title{font-size:19px;font-weight:700;color:#fff}.modal-close{background:none;border:none;color:#9ca3af;font-size:22px;cursor:pointer}.modal-select{border:2px solid #8b5cf6;border-radius:8px;background:#222228;padding:11px 14px;color:#fff;width:100%;margin-bottom:14px}.modal-custom-input{display:none;margin-bottom:14px}.test-result-badge{font-size:13px;padding:8px 12px;border-radius:8px;margin-bottom:14px;display:none}.test-result-badge.loading{display:block;background:rgba(56,189,248,.15);color:#38bdf8;border:1px solid #0284c7}.test-result-badge.success{display:block;background:rgba(16,185,129,.15);color:#34d399;border:1px solid #059669}.test-result-badge.error{display:block;background:rgba(239,68,68,.15);color:#f87171;border:1px solid #dc2626}.modal-actions{display:flex;gap:10px}.btn-modal-test{flex:1;background:#2563eb;color:#fff;border:none;padding:11px;border-radius:8px;font-weight:700;cursor:pointer}.btn-modal-confirm{flex:1;background:#92400e;color:#fff;border:none;padding:11px;border-radius:8px;font-weight:700;cursor:pointer}.btn-modal-cancel{flex:1;background:#27272a;color:#d4d4d8;border:none;padding:11px;border-radius:8px;font-weight:600;cursor:pointer}#toast{position:fixed;top:20px;right:20px;z-index:999999;padding:12px 20px;border-radius:8px;font-weight:600;font-size:14px;display:none;box-shadow:0 10px 20px rgba(0,0,0,.3)}#toast.success{background:#059669;color:#fff}#toast.error{background:#dc2626;color:#fff}</style> </head><body><div class="container"><header><div class="logo">⚡ SubHub 订阅转换中枢</div><div class="user-bar"><span>已认证</span><a href="/logout" class="logout-btn">退出登录</a></div></header><div class="sub-tabs-card"><div class="sub-tabs-header"><span style="font-weight:700;font-size:14px;color:#94a3b8;">📑 配置切换与管理：</span><button type="button" class="btn-create-sub" onclick="createSub()">➕ 新建配置</button></div><div class="sub-tabs"> ${subsList.map(s => `<a href="/admin?sub=${encodeURIComponent(s.id)}" class="tab-item ${s.id === currentSub.id ? 'active' : ''}"><span>${escapeHtml(s.name)}</span><span style="opacity:.7;font-size:11px;">(/${escapeHtml(s.path)})</span></a>`).join('')} </div></div><div class="form-card" style="border-left:3px solid var(--accent);background:#131b2e;"><div class="section-title"><span>⚙️ 当前订阅基础设定</span> ${!isDefault ? `<button type="button" class="btn-danger" style="padding:4px 10px;font-size:12px;" onclick="deleteSub()">🗑️ 删除此订阅</button>` : ''} </div><div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));"><div class="form-group"><label>配置名称</label><input type="text" id="subName" value="${escapeHtml(currentSub.name)}" oninput="updateLinkDisplays()" /></div><div class="form-group"><label>访问短链路径 (Path)</label><div style="display:flex;align-items:center;gap:4px;"><span style="color:var(--text-muted);font-weight:700;">/</span> ${isDefault ? `<input type="text" id="subPath" value="sub" readonly disabled style="opacity:.75;cursor:not-allowed;" />` : `<input type="text" id="subPath" value="${escapeHtml(currentSub.path)}" oninput="updateLinkDisplays()" />`} </div></div><div class="form-group"><label><span>订阅鉴权 Token</span><span style="display:flex;gap:6px;"><button type="button" class="btn-chip" style="padding:1px 7px;font-size:11px;" onclick="genSubToken()">🎲 随机</button><button type="button" class="btn-chip" style="padding:1px 7px;font-size:11px;" onclick="defaultSubToken()">🔄 默认</button></span></label><input type="text" id="subToken" value="${escapeHtml(currentToken)}" oninput="updateLinkDisplays()" placeholder="留空则短链免密访问" /></div></div></div><div class="link-box"><div class="link-box-head"><span class="link-box-title">当前订阅链接与资产导出</span><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><span class="link-box-tip">点标签复制链接，数字为热库已沉淀网段数</span><button id="btn-refresh-cidr" type="button" class="btn-mini" onclick="loadGlobalCidrStats(true)">🔄 刷新统计</button></div></div><div class="link-main"><div class="short-url" id="shortUrlDisplay">https://${host}/${escapeHtml(currentSub.path)}${currentToken ? `?token=${escapeHtml(currentToken)}` : ''}</div><button type="button" class="btn-copy-main" onclick="copyCurrentShortUrl()">📋 复制链接</button></div><div class="export-grid"><div class="export-label">派生参数</div><div class="export-chips" style="align-items:center;"><select id="quickProtoFilter" onchange="updateLinkDisplays()" style="width:auto;padding:3px 10px;height:28px;font-size:12px;border-radius:999px;"><option value="">协议：面板默认</option><option value="ws">ws</option><option value="xhttp">xhttp</option><option value="grpc">grpc</option></select><select id="quickStackFilter" onchange="updateLinkDisplays()" style="width:auto;padding:3px 10px;height:28px;font-size:12px;border-radius:999px;"><option value="">地址：全部</option><option value="v4">仅 IPv4 (v4)</option><option value="v6">仅 IPv6 (v6)</option><option value="domain">仅域名 (domain)</option></select></div><div class="export-label">客户端订阅</div><div class="export-chips"><a id="btn-export-clash" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'clash')">Clash<span class="sub">Meta / Mihomo</span></a><a id="btn-export-singbox" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'singbox')">Sing-box</a><a id="btn-export-surge" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'surge')">Surge</a><a id="btn-export-b64" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'b64')">通用 Base64</a><a id="btn-export-raw" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'raw')">纯节点 (Raw)</a></div><div class="export-label">IP 与网段</div><div class="export-chips"><a id="btn-export-ip4" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'yxip-v4')">纯 IPv4</a><a id="btn-export-ip6" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'yxip-v6')">纯 IPv6</a><a id="btn-export-cidr4" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'cidr4')">/24 网段</a><a id="btn-export-cidr48" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'cidr48')">/48 聚合</a><a id="btn-export-cidr64" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'cidr64')">/64 细分</a></div><div class="export-label">永续池</div><div class="export-chips"><a id="btn-export-perm4" class="chip green" href="javascript:void(0)" onclick="copyClientUrl(event,'perm4')" title="不过期、不统计的长期子网池（/24）"><span class="dot g"></span>永续 /24</a><a id="btn-export-perm48" class="chip green" href="javascript:void(0)" onclick="copyClientUrl(event,'perm48')" title="不过期、不统计的长期子网池（/48）"><span class="dot g"></span>永续 /48</a><a id="btn-export-perm64" class="chip green" href="javascript:void(0)" onclick="copyClientUrl(event,'perm64')" title="不过期、不统计的长期子网池（/64，按第一段分区）"><span class="dot g"></span>永续 /64</a></div><div class="export-label">全局热库</div><div class="export-chips"><a id="btn-export-global4" class="chip" href="javascript:void(0)" onclick="copyGlobalCidrUrl(event,'4')" title="7 天 TTL + 热度衰减的动态优选池（/24）"><span class="dot b"></span>全局 /24<span class="num" id="count-c4">–</span></a><a id="btn-export-global48" class="chip" href="javascript:void(0)" onclick="copyGlobalCidrUrl(event,'48')" title="7 天 TTL + 热度衰减的动态优选池（/48）"><span class="dot p"></span>全局 /48<span class="num" id="count-c48">–</span></a><a id="btn-export-global64" class="chip" href="javascript:void(0)" onclick="copyGlobalCidrUrl(event,'64')" title="7 天 TTL + 热度衰减的动态优选池（/64）"><span class="dot g"></span>全局 /64<span class="num" id="count-c64">–</span></a></div><div class="export-label">热库 JSON</div><div class="export-chips"><a id="btn-export-json4" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="IPv4 /24 热库完整 JSON（含命中次数与时间戳）">/24 JSON</a><a id="btn-export-json48" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="IPv6 /48 热库完整 JSON（含命中次数与时间戳）">/48 JSON</a><a id="btn-export-json64" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="IPv6 /64 热库完整 JSON（含命中次数与时间戳）">/64 JSON</a></div><div class="export-label">出站节点池</div><div class="export-chips"><a id="btn-export-outbounds" class="chip green" href="javascript:void(0)" onclick="copyOutboundPoolUrl(event)" title="复制 SSTP 出站节点池 JSON API 地址（供 Proxy Worker 拉取）"><span class="dot g"></span>SSTP 池<span class="num" id="count-sstp">–</span></a><a id="btn-export-outbounds-json" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="查看 SSTP 出站节点池 JSON">SSTP JSON</a><button type="button" id="btn-sync-sstp" class="btn-chip" onclick="triggerGithubAction('subhub')" title="调用 GitHub Actions 探测 SSTP 并更新 CIDR/热库写入 KV">🚀 触发 GitHub 更新</button></div></div></div><form id="configForm"><div class="form-card"><div class="section-title">🌐 基础节点参数</div><div class="form-grid"><div class="form-group"><label>UUID / 密码 <button type="button" class="btn-chip" style="padding:2px 8px;font-size:11px;" onclick="genUUID()">🎲 随机</button></label><input type="text" id="UUID" value="${escapeHtml(config.UUID || '')}" required /></div><div class="form-group"><label>主 Host 域名</label><input type="text" id="HOST" value="${escapeHtml(config.HOST || host)}" /></div><div class="form-group"><label>代理协议类型</label><select id="协议类型" onchange="handleProxyProtocolChange(this.value)" style="border:1.5px solid #38bdf8;"><option value="vless" ${config.协议类型 === 'vless' ? 'selected' : ''}>VLESS (推荐，性能最优)</option><option value="trojan" ${config.协议类型 === 'trojan' ? 'selected' : ''}>Trojan (主流兼容)</option><option value="ss" ${config.协议类型 === 'ss' ? 'selected' : ''}>Shadowsocks (SS+v2ray-plugin)</option></select></div><div class="form-group"><label>传输层协议</label><select id="传输协议" onchange="handleProtocolChange(this.value)" style="border:1.5px solid #8b5cf6;"><option value="ws" ${config.传输协议 === 'ws' ? 'selected' : ''}>WebSocket (适合大多数场景)</option><option value="grpc" ${config.传输协议 === 'grpc' ? 'selected' : ''}>gRPC</option><option value="xhttp" ${config.传输协议 === 'xhttp' ? 'selected' : ''}>XHTTP (长连接不断流)</option></select></div><div id="ssParamsBox" style="grid-column:1/-1;display:${config.协议类型 === 'ss' ? 'grid' : 'none'};grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;background:#202026;padding:14px;border-radius:10px;border:1px solid #2e2e38;"><div class="form-group"><label>SS 加密方式</label><select id="SS_加密方式"><option value="aes-128-gcm" ${(config.SS?.加密方式 || 'aes-128-gcm') === 'aes-128-gcm' ? 'selected' : ''}>aes-128-gcm</option><option value="aes-256-gcm" ${config.SS?.加密方式 === 'aes-256-gcm' ? 'selected' : ''}>aes-256-gcm</option><option value="chacha20-ietf-poly1305" ${config.SS?.加密方式 === 'chacha20-ietf-poly1305' ? 'selected' : ''}>chacha20-ietf-poly1305</option><option value="none" ${config.SS?.加密方式 === 'none' ? 'selected' : ''}>none</option></select></div><div class="form-group"><label class="checkbox-label" style="margin-top:28px;"><input type="checkbox" id="SS_TLS" ${config.SS?.TLS ? 'checked' : ''} /> 启用 SS TLS</label></div></div><div id="grpcParamsBox" style="grid-column:1/-1;display:${config.传输协议 === 'grpc' ? 'grid' : 'none'};grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;background:#202026;padding:14px;border-radius:10px;border:1px solid #2e2e38;"><div class="form-group"><label>gRPC 模式</label><select id="gRPC模式"><option value="gun" ${config.gRPC模式 === 'gun' ? 'selected' : ''}>gun 普通模式</option><option value="multi" ${config.gRPC模式 === 'multi' ? 'selected' : ''}>multi 多路复用模式</option></select></div><div class="form-group"><label><span>gRPC UA</span><button type="button" class="btn-chip" onclick="fillCurrentUA()">获取当前UA</button></label><input type="text" id="gRPCUserAgent" value="${escapeHtml(config.gRPCUserAgent || '')}" /></div></div><div id="xhttpParamsBox" style="grid-column:1/-1;display:${config.传输协议 === 'xhttp' ? 'block' : 'none'};background:#202026;padding:14px 18px;border-radius:10px;border:1px solid #2e2e38;"><div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;"><div><div style="font-size:14px;font-weight:700;">连接复用 (XMUX)</div><div style="font-size:12px;color:#94a3b8;">XHTTP 下支持 HTTP/2 与 HTTP/3 多路复用</div></div><div style="display:flex;align-items:center;gap:16px;"><label class="checkbox-label"><input type="checkbox" id="xmuxEnabled" ${config.连接复用?.启用 ? 'checked' : ''} /> 启用</label><button type="button" class="btn-chip" style="color:#c084fc;border-color:#8b5cf6;" onclick="openXmuxModal()">⚙️ 参数配置</button></div></div></div><div class="form-group"><label>基础路径 (PATH)</label><input type="text" id="PATH" value="${escapeHtml(config.PATH || '/')}" /></div><div class="form-group"><label>ALPN 协商</label><select id="alpnSelect" onchange="handleAlpnSelectChange(this.value)"><option value="" ${currentAlpn === '' ? 'selected' : ''}>客户端自动协商 (默认)</option><option value="h2,http/1.1" ${currentAlpn === 'h2,http/1.1' ? 'selected' : ''}>h2,http/1.1</option><option value="h2" ${currentAlpn === 'h2' ? 'selected' : ''}>h2</option><option value="http/1.1" ${currentAlpn === 'http/1.1' ? 'selected' : ''}>http/1.1</option><option value="h3" ${currentAlpn === 'h3' ? 'selected' : ''}>h3</option><option value="custom" ${!isPresetAlpn ? 'selected' : ''}>🔧 自定义 ALPN...</option></select><input type="text" id="ALPN" value="${escapeHtml(config.ALPN || '')}" style="${isPresetAlpn ? 'display:none;' : ''}margin-top:6px;" oninput="syncAlpnSelect(this.value)" /></div><div class="form-group"><label>uTLS 指纹</label><select id="Fingerprint"> ${['chrome', 'firefox', 'safari', 'edge', 'randomized'].map(fp => `<option value="${fp}" ${config.Fingerprint === fp ? 'selected' : ''}>${fp}</option>`).join('')} </select></div></div><div class="form-group"><label>混淆 SNI 域名池 (HOSTS) <span class="tip">每行一个或逗号隔开</span></label><textarea id="HOSTS" style="min-height:70px;">${escapeHtml((config.HOSTS || []).join('\n'))}</textarea></div></div><div class="form-card"><div class="section-title">🛡️ 高级混淆与安全选项</div><div class="form-grid"><div class="form-group"><label class="checkbox-label" id="zeroRttLabel" style="${config.传输协议 !== 'ws' ? 'opacity:.4;' : ''}"><input type="checkbox" id="启用0RTT" ${config.启用0RTT ? 'checked' : ''} ${config.传输协议 !== 'ws' ? 'disabled' : ''} /> 启用 0-RTT (ed=2560) </label></div><div class="form-group"><label class="checkbox-label"><input type="checkbox" id="跳过证书验证" ${config.跳过证书验证 ? 'checked' : ''} /> 跳过证书验证 (SCV)</label></div><div class="form-group"><label>TLS 分片 (Fragment)</label><select id="TLS分片"><option value="" ${!config.TLS分片 ? 'selected' : ''}>关闭分片</option><option value="Happ" ${config.TLS分片 === 'Happ' ? 'selected' : ''}>Happ (3,1,tlshello)</option><option value="Shadowrocket" ${config.TLS分片 === 'Shadowrocket' ? 'selected' : ''}>Shadowrocket (1,40-60,30-50,tlshello)</option></select></div><div class="form-group"><label class="checkbox-label"><input type="checkbox" id="ECH" ${config.ECH ? 'checked' : ''} onchange="toggleECH(this.checked)" /> 启用 ECH</label></div></div><div id="echConfigBox" style="display:${config.ECH ? 'grid' : 'none'};grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-top:10px;padding:12px;background:rgba(0,0,0,.2);border-radius:8px;"><div class="form-group"><label>ECH DoH</label><input type="text" id="ECH_DNS" value="${escapeHtml(config.ECHConfig?.DNS || 'https://dns.alidns.com/dns-query')}" /></div><div class="form-group"><label>ECH SNI</label><input type="text" id="ECH_SNI" value="${escapeHtml(config.ECHConfig?.SNI || 'cloudflare-ech.com')}" /></div></div><div class="form-grid" style="margin-top:16px;"><div class="form-group"><label>ProxyIP 反代出站 <span class="tip">auto 或 IP:PORT</span></label><input type="text" id="PROXYIP" value="${escapeHtml(config.反代?.PROXYIP || 'auto')}" /></div></div></div><div class="form-card"><div class="section-title">📍 本地优选 IP 库 (ADD.txt)</div><div class="opt-row"><label class="checkbox-label" title="在节点名最前端追加北京时间短时间戳 [x月x日x时]；单行可用 #标签?time=0 或 ?time=1 覆盖"><input type="checkbox" id="APPEND_TIME_TAG" ${config.优选订阅生成?.追加时间戳 !== false ? 'checked' : ''} /><span>追加时间戳到节点名</span></label><label class="checkbox-label" title="你自定义的别名：ADD 链接末尾的 #标签，或手写 ip:port#别名，都以 [别名] 前置到节点名；单行可用 ?alias=0/1 覆盖"><input type="checkbox" id="APPEND_SRC_ALIAS" ${config.优选订阅生成?.追加源别名 !== false ? 'checked' : ''} /><span>追加别名到节点名</span></label><label class="checkbox-label" title="在节点名后面追加 IP 类型标签（如 [ipv4] / [ipv6]）"><input type="checkbox" id="APPEND_IP_TYPE" ${config.优选订阅生成?.追加IP类型 !== false ? 'checked' : ''} /><span>追加 IP 类型到节点名</span></label><label class="checkbox-label" title="只去掉「远端列表」拉回来的 IP 行自带的别名；你手写在 ADD 里的 #名字 会保留"><input type="checkbox" id="STRIP_SOURCE_ALIAS" ${config.优选订阅生成?.去除原有别名 ? 'checked' : ''} /><span>去除原有别名</span></label></div><div class="form-group"><textarea id="addIps" placeholder="1.1.1.1:443#CF-HK&#10;https://raw.githubusercontent.com/.../ips.txt#ipscan&#10;支持单行覆盖：#标签?time=0&alias=1&iptype=0&strip=1">${escapeHtml(addIps)}</textarea></div></div><div class="form-card"><div class="section-title">🔄 订阅转换后端设置</div><div class="form-grid"><div class="form-group"><label><span>Subconverter 后端 API</span><button type="button" class="btn-chip" onclick="openSubapiModal()">⚙️ 测速与弹窗</button></label><select id="quickSubapiSelect" style="margin-bottom:8px;border:1.5px solid #8b5cf6;" onchange="handleQuickSubapiChange(this.value)"><option value="https://subapi.zrfme.com">🎬 周润发后端</option><option value="https://subapi.cmliussss.net">🔄 CM负载均衡后端</option><option value="https://subapi.fxxk.dedyn.io">🛟 CM应急备用后端</option><option value="https://api.v1.mk">⚡ 肥羊增强型后端</option><option value="https://url.v1.mk">🛡️ 肥羊备用后端</option><option value="custom">🔧 自定义</option></select><input type="text" id="SUBAPI" value="${escapeHtml(subConfig.SUBAPI || DEFAULT_SUBAPI)}" oninput="syncQuickSubapi()" /></div><div class="form-group"><label><span>远程规则配置 (SUBCONFIG)</span><button type="button" class="btn-chip" onclick="openSubconfigModal()">📜 预设</button></label><select id="quickSubconfigSelect" style="margin-bottom:8px;border:1.5px solid #0284c7;" onchange="handleQuickSubconfigChange(this.value)"><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_NoAuto_CF.ini">ACL4SSR 极简无自动测速版</option><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_MultiMode_CF.ini">ACL4SSR 极简多模式版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Full.ini">ACL4SSR 完整全分组版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Mini_Adblock.ini">ACL4SSR 极简去广告版</option><option value="custom">🔧 自定义</option></select><input type="text" id="SUBCONFIG" value="${escapeHtml(subConfig.SUBCONFIG || DEFAULT_SUBCONFIG)}" oninput="syncQuickSubconfig()" /></div></div><div class="checkbox-grid"> ${[ ['SUBEMOJI', '国旗 Emoji', subConfig.SUBEMOJI], ['UDP', '启用 UDP', subConfig.UDP], ['XUDP', '启用 XUDP', subConfig.XUDP], ['TLS13', '强制 TLS 1.3', subConfig.TLS13], ['APPEND_TYPE', '插入协议类型', subConfig.APPEND_TYPE], ['SORT', '节点排序', subConfig.SORT], ['EXPAND', '展开规则全文', subConfig.EXPAND !== false], ['SUBLIST', '仅输出纯节点', subConfig.SUBLIST] ].map(([id, text, checked]) => `<label class="checkbox-label"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''} /> ${text}</label>`).join('')} </div></div><div class="footer-bar"><button type="button" class="btn-save" onclick="saveAll()">💾 保存更改</button> ${!isDefault ? `<button type="button" class="btn-danger" onclick="deleteSub()">🗑️ 删除此配置</button>` : ''} </div></form></div><div class="modal-overlay" id="subapiModal" onclick="if(event.target===this)closeModal('subapiModal')"><div class="modal-card"><div class="modal-header"><div class="modal-title">⚙ 订阅转换后端</div><button type="button" class="modal-close" onclick="closeModal('subapiModal')">✖</button></div><select id="modalSubapiSelect" class="modal-select" onchange="toggleCustomBox('modalSubapiSelect','customSubapiBox','modalCustomSubapi')"><option value="https://subapi.zrfme.com">🎬 周润发后端</option><option value="https://subapi.cmliussss.net">🔄 CM负载均衡后端</option><option value="https://subapi.fxxk.dedyn.io">🛟 CM应急备用后端</option><option value="https://api.v1.mk">⚡ 肥羊增强型后端</option><option value="https://url.v1.mk">🛡️ 肥羊备用后端</option><option value="custom">🔧 自定义</option></select><div id="customSubapiBox" class="modal-custom-input"><input type="text" id="modalCustomSubapi" placeholder="https://your-subapi.com" /></div><div id="subapiTestResult" class="test-result-badge"></div><div class="modal-actions"><button type="button" class="btn-modal-test" onclick="testCurrentSubapi()">可用性验证</button><button type="button" class="btn-modal-confirm" onclick="applySubapiModal()">确定</button><button type="button" class="btn-modal-cancel" onclick="closeModal('subapiModal')">取消</button></div></div></div><div class="modal-overlay" id="subconfigModal" onclick="if(event.target===this)closeModal('subconfigModal')"><div class="modal-card"><div class="modal-header"><div class="modal-title">📜 远程规则集</div><button type="button" class="modal-close" onclick="closeModal('subconfigModal')">✖</button></div><select id="modalSubconfigSelect" class="modal-select" onchange="toggleCustomBox('modalSubconfigSelect','customSubconfigBox','modalCustomSubconfig')"><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_NoAuto_CF.ini">ACL4SSR 极简无自动测速版</option><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_MultiMode_CF.ini">ACL4SSR 极简多模式版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Full.ini">ACL4SSR 完整全分组版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Mini_Adblock.ini">ACL4SSR 极简去广告版</option><option value="custom">🔧 自定义</option></select><div id="customSubconfigBox" class="modal-custom-input"><input type="text" id="modalCustomSubconfig" placeholder="https://.../config.ini" /></div><div class="modal-actions"><button type="button" class="btn-modal-confirm" onclick="applySubconfigModal()">应用</button><button type="button" class="btn-modal-cancel" onclick="closeModal('subconfigModal')">取消</button></div></div></div><div class="modal-overlay" id="xmuxModal" onclick="if(event.target===this)closeModal('xmuxModal')"><div class="modal-card" style="max-width:560px;max-height:90vh;overflow-y:auto;"><div class="modal-header"><div class="modal-title">🔗 XMUX 连接复用设置</div><button type="button" class="modal-close" onclick="closeModal('xmuxModal')">✖</button></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px;"> ${[ ['maxConnections', '最大连接数', config.连接复用?.xmux?.maxConnections ?? 4], ['maxConcurrency', '最大并发数', config.连接复用?.xmux?.maxConcurrency ?? 0], ['cMaxReuseTimes', '最大复用次数', config.连接复用?.xmux?.cMaxReuseTimes ?? 0], ['hMaxRequestTimes', '最大请求数', config.连接复用?.xmux?.hMaxRequestTimes ?? 0], ['hMaxReusableSecs', '最长可复用秒数', config.连接复用?.xmux?.hMaxReusableSecs ?? 3600], ['hKeepAlivePeriod', '保活心跳间隔(秒)', config.连接复用?.xmux?.hKeepAlivePeriod ?? 0] ].map(([k, label, val]) => `<div class="form-group"><label>${label} <span class="tip">${k}</span></label><input type="text" id="xmux_${k}" value="${escapeHtml(val)}" /></div>`).join('')} </div><div class="modal-actions"><button type="button" class="btn-secondary" onclick="resetXmuxDefaults()">还原默认</button><button type="button" class="btn-modal-cancel" onclick="closeModal('xmuxModal')">取消</button><button type="button" class="btn-modal-confirm" onclick="closeModal('xmuxModal');showToast('已暂存 XMUX 参数')">确定</button></div></div></div><div id="toast"></div> <script>const currentSubId = ${JSON.stringify(currentSub.id)};
const currentPath = ${JSON.stringify(currentSub.path)};
const currentName = ${JSON.stringify(currentSub.name)};
const currentToken = ${JSON.stringify(currentToken)};
const defaultTokenValue = ${JSON.stringify(config.优选订阅生成?.TOKEN || '')};
let protoProfiles = ${JSON.stringify(config.协议配置 || {})};
let activeProto = ${JSON.stringify(config.传输协议 || 'ws')};
const $ = id => document.getElementById(id);
function showToast(msg, type = 'success') {
const t = $('toast');
t.innerText = msg; t.className = type; t.style.display = 'block';
setTimeout(() => { t.style.display = 'none'; }, 2500);
}
function copyText(text, label = '内容') {
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(text).then(() => showToast('✅ 已复制 ' + label)).catch(() => prompt('请手动复制：', text));
} else prompt('请手动复制：', text);
}
function getBuildUrls() {
const path = ($('subPath')?.value || currentPath).trim().replace(/^[/]+/, '') || 'sub';
const tok = ($('subToken')?.value ?? currentToken).trim();
const pFilter = ($('quickProtoFilter')?.value || '').trim();
const sFilter = ($('quickStackFilter')?.value || '').trim();
const base = window.location.origin + '/' + path;
const tokQ = tok ? 'token=' + encodeURIComponent(tok) : '';
const protoQ = pFilter ? 'proto=' + encodeURIComponent(pFilter) : '';
const stackQ = sFilter ? 'stack=' + encodeURIComponent(sFilter) : '';
const build = (extra, withDerive = true) => {
 const parts = withDerive ? [tokQ, protoQ, stackQ, extra] : [tokQ, extra];
 const qs = parts.filter(Boolean).join('&');
 return base + (qs ? '?' + qs : '');
};
const gTok = tok ? '?token=' + encodeURIComponent(tok) : '';
const gTokAmp = tok ? '&token=' + encodeURIComponent(tok) : '';
return {
raw: build(''), clash: build('target=clash'), singbox: build('target=singbox'),
surge: build('target=surge'), b64: build('b64'),
ip4: build('type=yxip-v4', false), ip6: build('type=yxip-v6', false),
cidr4: build('type=cidr4', false), cidr48: build('type=cidr48', false), cidr64: build('type=cidr64', false),
globalCidr4: window.location.origin + '/cidr4' + gTok,
globalCidr48: window.location.origin + '/cidr48' + gTok,
globalCidr64: window.location.origin + '/cidr64' + gTok,
perm4: window.location.origin + '/perm4.txt' + gTok,
perm48: window.location.origin + '/perm48.txt' + gTok,
perm64: window.location.origin + '/perm64.txt' + gTok,
json4: window.location.origin + '/cidr4?output=json&limit=all' + gTokAmp,
json48: window.location.origin + '/cidr48?output=json&limit=all' + gTokAmp,
json64: window.location.origin + '/cidr64?output=json&limit=all' + gTokAmp,
outbounds: window.location.origin + '/outbounds' + gTok,
shortUrl: build('')
};
}
function updateLinkDisplays() {
const u = getBuildUrls();
if ($('shortUrlDisplay')) $('shortUrlDisplay').innerText = u.shortUrl;
const map = { clash: u.clash, singbox: u.singbox, surge: u.surge, b64: u.b64, raw: u.raw, ip4: u.ip4, ip6: u.ip6, cidr4: u.cidr4, cidr48: u.cidr48, cidr64: u.cidr64, perm4: u.perm4, perm48: u.perm48, perm64: u.perm64, global4: u.globalCidr4, global48: u.globalCidr48, global64: u.globalCidr64, json4: u.json4, json48: u.json48, json64: u.json64, outbounds: u.outbounds, 'outbounds-json': u.outbounds };
for (const [k, v] of Object.entries(map)) { const el = $('btn-export-' + k); if (el) el.href = v; }
}
function copyCurrentShortUrl() { copyText(getBuildUrls().shortUrl, '专属订阅链接'); }
function copyClientUrl(e, type) {
if (e) e.preventDefault();
const u = getBuildUrls();
const key = type === 'yxip-v4' ? 'ip4' : (type === 'yxip-v6' ? 'ip6' : type);
copyText(u[key] || u.shortUrl, type + ' 链接');
}
function copyGlobalCidrUrl(e, ver) {
if (e) e.preventDefault();
const u = getBuildUrls();
copyText(ver === '48' ? u.globalCidr48 : (ver === '64' ? u.globalCidr64 : u.globalCidr4), '全局 /' + (ver === '4' ? '24' : ver) + ' 链接');
}
function copyOutboundPoolUrl(e) {
if (e) e.preventDefault();
copyText(getBuildUrls().outbounds, 'SSTP 出站节点池 API');
}
async function triggerGithubAction(target = 'subhub') {
const btn = $('btn-sync-sstp');
if (btn) { btn.disabled = true; btn.innerText = '⏳ 触发中...'; }
try {
const res = await fetch('/api/actions/trigger?target=' + encodeURIComponent(target), { method: 'POST' });
const data = await res.json().catch(() => ({}));
if (!res.ok || data.success === false) throw new Error(data.msg || ('HTTP ' + res.status));
showToast('✅ 已触发 GitHub Actions (' + (data.workflow || 'workflow') + ')，约半分钟后可点刷新统计');
} catch (e) {
showToast('触发失败：' + e.message, 'error');
} finally {
if (btn) { btn.disabled = false; btn.innerText = '🚀 触发 GitHub 更新'; }
}
}
async function loadOutboundStats() {
const tok = ($('subToken')?.value || '').trim();
const tokQ = tok ? 'token=' + encodeURIComponent(tok) + '&' : '';
try {
const res = await fetch('/outbounds?' + tokQ + 'summary=1&_t=' + Date.now());
if (!res.ok) return;
const data = await res.json();
const el = $('count-sstp');
if (el) el.innerText = data?.counts?.sstp ?? 0;
} catch (e) {}
}
function genSubToken() {
$('subToken').value = Array.from(crypto.getRandomValues(new Uint8Array(12))).map(b => b.toString(16).padStart(2, '0')).join('');
updateLinkDisplays();
}
function defaultSubToken() { $('subToken').value = defaultTokenValue; updateLinkDisplays(); }
function genUUID() { $('UUID').value = crypto.randomUUID(); showToast('已生成新 UUID'); }
function toggleECH(checked) { $('echConfigBox').style.display = checked ? 'grid' : 'none'; }
function fillCurrentUA() { $('gRPCUserAgent').value = navigator.userAgent; showToast('已填入当前浏览器 UA'); }
function handleProxyProtocolChange(proto) {
if ($('ssParamsBox')) $('ssParamsBox').style.display = proto === 'ss' ? 'grid' : 'none';
}
function stashCurrentProtoForm(proto) {
if (!proto || !['ws', 'xhttp', 'grpc'].includes(proto)) return;
const h = $('HOST')?.value.trim() || '';
const hs = ($('HOSTS')?.value || '').split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
const p = $('PATH')?.value.trim() || '/';
const prev = protoProfiles[proto] || {};
const next = { ...prev, HOST: h, HOSTS: hs.length ? hs : (h ? [h] : []), PATH: p };
if (proto === 'ws') next.启用0RTT = Boolean($('启用0RTT')?.checked);
if (proto === 'xhttp') {
 next.连接复用 = {
  启用: Boolean($('xmuxEnabled')?.checked),
  xmux: {
   maxConnections: parseXmuxVal($('xmux_maxConnections')?.value),
   maxConcurrency: parseXmuxVal($('xmux_maxConcurrency')?.value),
   cMaxReuseTimes: parseXmuxVal($('xmux_cMaxReuseTimes')?.value),
   hMaxRequestTimes: parseXmuxVal($('xmux_hMaxRequestTimes')?.value),
   hMaxReusableSecs: parseXmuxVal($('xmux_hMaxReusableSecs')?.value),
   hKeepAlivePeriod: parseInt($('xmux_hKeepAlivePeriod')?.value, 10) || 0
  }
 };
}
if (proto === 'grpc') {
 next.gRPC模式 = $('gRPC模式')?.value || 'gun';
 next.gRPCUserAgent = $('gRPCUserAgent')?.value.trim() || '';
}
protoProfiles[proto] = next;
}
function loadProtoForm(proto) {
const prof = protoProfiles[proto];
if (!prof) return;
if ($('HOST') && prof.HOST) $('HOST').value = prof.HOST;
if ($('HOSTS') && Array.isArray(prof.HOSTS)) $('HOSTS').value = prof.HOSTS.join('\n');
if ($('PATH') && prof.PATH) $('PATH').value = prof.PATH;
if (proto === 'ws' && $('启用0RTT') && prof.启用0RTT !== undefined) $('启用0RTT').checked = Boolean(prof.启用0RTT);
if (proto === 'xhttp' && prof.连接复用) {
 if ($('xmuxEnabled')) $('xmuxEnabled').checked = Boolean(prof.连接复用.启用);
 if (prof.连接复用.xmux) {
  for (const [k, v] of Object.entries(prof.连接复用.xmux)) {
   if ($('xmux_' + k)) $('xmux_' + k).value = String(v);
  }
 }
}
if (proto === 'grpc') {
 if ($('gRPC模式') && prof.gRPC模式) $('gRPC模式').value = prof.gRPC模式;
 if ($('gRPCUserAgent') && prof.gRPCUserAgent !== undefined) $('gRPCUserAgent').value = prof.gRPCUserAgent;
}
}
function handleProtocolChange(proto, isInit = false) {
if (!isInit && activeProto && activeProto !== proto) {
 stashCurrentProtoForm(activeProto);
 loadProtoForm(proto);
}
activeProto = proto;
if ($('grpcParamsBox')) $('grpcParamsBox').style.display = proto === 'grpc' ? 'grid' : 'none';
if ($('xhttpParamsBox')) $('xhttpParamsBox').style.display = proto === 'xhttp' ? 'block' : 'none';
const z = $('启用0RTT'), zl = $('zeroRttLabel');
if (z) z.disabled = proto !== 'ws';
if (zl) zl.style.opacity = proto === 'ws' ? '1' : '0.4';
}
function handleAlpnSelectChange(val) {
const inp = $('ALPN');
if (val === 'custom') { inp.style.display = 'block'; inp.focus(); }
else { inp.style.display = 'none'; inp.value = val; }
}
function syncAlpnSelect(val) {
const t = (val || '').trim();
$('alpnSelect').value = ['', 'h2,http/1.1', 'h2', 'http/1.1', 'h3'].includes(t) ? t : 'custom';
}
function syncSelect(inputId, selectId) {
const val = $(inputId)?.value.trim() || '', sel = $(selectId);
if (!sel) return;
const matched = Array.from(sel.options).some((o, i) => o.value === val ? (sel.selectedIndex = i, true) : false);
if (!matched) sel.value = 'custom';
}
const syncQuickSubapi = () => syncSelect('SUBAPI', 'quickSubapiSelect');
const syncQuickSubconfig = () => syncSelect('SUBCONFIG', 'quickSubconfigSelect');
const handleQuickSubapiChange = v => v === 'custom' ? $('SUBAPI').focus() : ($('SUBAPI').value = v);
const handleQuickSubconfigChange = v => v === 'custom' ? $('SUBCONFIG').focus() : ($('SUBCONFIG').value = v);
function closeModal(id) { $(id)?.classList.remove('active'); }
function toggleCustomBox(selId, boxId, inpId) {
const v = $(selId).value;
$(boxId).style.display = v === 'custom' ? 'block' : 'none';
if (v === 'custom') $(inpId).focus();
}
function openSubapiModal() {
const cur = $('SUBAPI').value.trim();
syncSelect('SUBAPI', 'modalSubapiSelect');
$('customSubapiBox').style.display = $('modalSubapiSelect').value === 'custom' ? 'block' : 'none';
$('modalCustomSubapi').value = cur;
$('subapiTestResult').style.display = 'none';
$('subapiModal').classList.add('active');
}
async function testCurrentSubapi() {
const url = $('modalSubapiSelect').value === 'custom' ? $('modalCustomSubapi').value.trim() : $('modalSubapiSelect').value;
const badge = $('subapiTestResult');
if (!url) { badge.className = 'test-result-badge error'; badge.innerText = '请输入后端地址'; return; }
badge.className = 'test-result-badge loading'; badge.innerText = '⏳ 测速中...';
try {
const data = await (await fetch('/api/test-subapi?url=' + encodeURIComponent(url))).json();
badge.className = 'test-result-badge ' + (data.success ? 'success' : 'error');
badge.innerText = data.success ? ('✅ 可用 (' + data.latency + 'ms)') : ('❌ 不可用：' + (data.msg || '超时'));
} catch (e) { badge.className = 'test-result-badge error'; badge.innerText = '❌ 探测失败'; }
}
function applySubapiModal() {
const url = $('modalSubapiSelect').value === 'custom' ? $('modalCustomSubapi').value.trim() : $('modalSubapiSelect').value;
if (url) { $('SUBAPI').value = url; syncQuickSubapi(); showToast('已更新订阅转换后端'); }
closeModal('subapiModal');
}
function openSubconfigModal() {
const cur = $('SUBCONFIG').value.trim();
syncSelect('SUBCONFIG', 'modalSubconfigSelect');
$('customSubconfigBox').style.display = $('modalSubconfigSelect').value === 'custom' ? 'block' : 'none';
$('modalCustomSubconfig').value = cur;
$('subconfigModal').classList.add('active');
}
function applySubconfigModal() {
const url = $('modalSubconfigSelect').value === 'custom' ? $('modalCustomSubconfig').value.trim() : $('modalSubconfigSelect').value;
if (url) { $('SUBCONFIG').value = url; syncQuickSubconfig(); showToast('已更新规则集'); }
closeModal('subconfigModal');
}
function openXmuxModal() { $('xmuxModal').classList.add('active'); }
function resetXmuxDefaults() {
const d = { maxConnections: 4, maxConcurrency: 0, cMaxReuseTimes: 0, hMaxRequestTimes: 0, hMaxReusableSecs: 3600, hKeepAlivePeriod: 0 };
for (const [k, v] of Object.entries(d)) $('xmux_' + k).value = String(v);
showToast('已还原默认 XMUX 参数');
}
const parseXmuxVal = v => { const s = String(v).trim(); return (!s ? 0 : (!isNaN(s) && !s.includes('-') && !s.includes('.')) ? parseInt(s, 10) : s); };
async function createSub() {
const name = prompt('请输入新配置名称（如：自建美西）：');
if (!name || !name.trim()) return;
const path = prompt('请输入访问短链路径（如：us）：');
if (!path || !path.trim()) return;
try {
const data = await (await fetch('/api/subs?action=create&name=' + encodeURIComponent(name.trim()) + '&path=' + encodeURIComponent(path.trim()), { method: 'POST' })).json();
if (data.success) window.location.href = '/admin?sub=' + encodeURIComponent(data.id);
else alert('创建失败：' + (data.msg || '未知错误'));
} catch (e) { alert('请求失败：' + e.message); }
}
async function deleteSub() {
if (!confirm('确定删除配置 [' + currentName + '] 吗？')) return;
try {
const data = await (await fetch('/api/subs?action=delete&id=' + encodeURIComponent(currentSubId), { method: 'POST' })).json();
if (data.success) window.location.href = '/admin?sub=default';
else alert('删除失败：' + (data.msg || '未知错误'));
} catch (e) { alert('请求失败：' + e.message); }
}
async function saveAll() {
const btn = document.querySelector('.btn-save');
if (btn) { btn.disabled = true; btn.innerText = '💾 保存中...'; }
try {
const hostsArray = $('HOSTS').value.split(/[\\r\\n,]+/).map(s => s.trim()).filter(Boolean);
const subNameVal = $('subName').value.trim() || currentName;
const subPathVal = $('subPath').value.trim().replace(/^[/]+/, '').toLowerCase() || currentPath;
const subTokenVal = $('subToken').value.trim();
stashCurrentProtoForm($('传输协议').value);
const patchConfig = {
UUID: $('UUID').value.trim(),
协议配置: protoProfiles,
HOST: $('HOST').value.trim(),
HOSTS: hostsArray.length ? hostsArray : [$('HOST').value.trim()],
PATH: $('PATH').value.trim() || '/',
ALPN: $('ALPN').value.trim(),
协议类型: $('协议类型').value,
传输协议: $('传输协议').value,
SS: { 加密方式: $('SS_加密方式').value, TLS: $('SS_TLS').checked },
gRPC模式: $('gRPC模式').value,
gRPCUserAgent: $('gRPCUserAgent').value.trim(),
连接复用: {
启用: $('xmuxEnabled').checked,
xmux: {
maxConnections: parseXmuxVal($('xmux_maxConnections').value),
maxConcurrency: parseXmuxVal($('xmux_maxConcurrency').value),
cMaxReuseTimes: parseXmuxVal($('xmux_cMaxReuseTimes').value),
hMaxRequestTimes: parseXmuxVal($('xmux_hMaxRequestTimes').value),
hMaxReusableSecs: parseXmuxVal($('xmux_hMaxReusableSecs').value),
hKeepAlivePeriod: parseInt($('xmux_hKeepAlivePeriod').value, 10) || 0
}
},
Fingerprint: $('Fingerprint').value,
启用0RTT: $('启用0RTT').checked,
跳过证书验证: $('跳过证书验证').checked,
TLS分片: $('TLS分片').value || null,
ECH: $('ECH').checked,
ECHConfig: { DNS: $('ECH_DNS').value.trim(), SNI: $('ECH_SNI').value.trim() },
优选订阅生成: { SUBNAME: subNameVal, TOKEN: subTokenVal, 追加时间戳: $('APPEND_TIME_TAG').checked, 追加源别名: $('APPEND_SRC_ALIAS').checked, 追加IP类型: $('APPEND_IP_TYPE').checked, 去除原有别名: $('STRIP_SOURCE_ALIAS').checked },
反代: { PROXYIP: $('PROXYIP').value.trim() || 'auto' },
订阅转换配置: {
SUBAPI: $('SUBAPI').value.trim(), SUBCONFIG: $('SUBCONFIG').value.trim(),
SUBEMOJI: $('SUBEMOJI').checked, UDP: $('UDP').checked, XUDP: $('XUDP').checked,
TLS13: $('TLS13').checked, APPEND_TYPE: $('APPEND_TYPE').checked,
SORT: $('SORT').checked, EXPAND: $('EXPAND').checked, SUBLIST: $('SUBLIST').checked
}
};
const encId = encodeURIComponent(currentSubId);
const [r1, r2] = await Promise.all([
fetch('/api/config?sub=' + encId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patchConfig) }),
fetch('/api/add?sub=' + encId, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: $('addIps').value })
]);
if (!r1.ok) throw new Error('保存主配置失败');
if (!r2.ok) throw new Error('保存优选 IP 失败');
const r3 = await fetch('/api/subs?action=update&id=' + encId, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ name: subNameVal, path: subPathVal, token: subTokenVal })
});
const d3 = await r3.json().catch(() => ({}));
if (!r3.ok || d3.success === false) throw new Error(d3.msg || '保存短链或迁移配置失败');
const nextId = d3.id || currentSubId;
showToast(d3.migrated ? '🎉 配置已保存并完成 KV 键名迁移！' : '🎉 配置已成功保存！');
setTimeout(() => { window.location.href = '/admin?sub=' + encodeURIComponent(nextId); }, 600);
} catch (e) {
showToast('保存失败：' + e.message, 'error');
} finally {
if (btn) { btn.disabled = false; btn.innerText = '💾 保存更改'; }
}
}
async function loadGlobalCidrStats(isUserClick = false) {
const btn = $('btn-refresh-cidr');
if (btn) { btn.disabled = true; btn.innerText = '🔄 刷新中...'; }
const setCount = (id, n) => { const el = $(id); if (el) el.innerText = n; };
const tok = ($('subToken')?.value || '').trim();
const tokQ = tok ? 'token=' + encodeURIComponent(tok) + '&' : '';
try {
const res = await fetch('/cidr?' + tokQ + 'mode=all&summary=1&output=json&_t=' + Date.now());
if (!res.ok) throw new Error('HTTP ' + res.status);
const data = await res.json();
setCount('count-c4', data.v4?.total_cidrs || 0);
setCount('count-c48', data.v6_48?.total_cidrs || 0);
setCount('count-c64', data.v6_64?.total_cidrs || 0);
if (isUserClick) showToast('✅ 资产统计已刷新');
} catch (e) {
setCount('count-c4', '–');
setCount('count-c48', '–');
setCount('count-c64', '–');
if (isUserClick) showToast('统计获取失败', 'error');
} finally {
if (btn) { btn.disabled = false; btn.innerText = '🔄 刷新统计'; }
}
}
syncQuickSubapi();
syncQuickSubconfig();
syncAlpnSelect($('ALPN')?.value);
handleProtocolChange($('传输协议')?.value, true);
handleProxyProtocolChange($('协议类型')?.value);
updateLinkDisplays();
loadGlobalCidrStats();
loadOutboundStats();
document.addEventListener('keydown', e => { if (e.key === 'Escape') ['subapiModal', 'subconfigModal', 'xmuxModal'].forEach(closeModal); });</script> </body></html>`;
}
export default {
 async fetch(request, env, ctx) {
 env.KV = env.KV || env.kv;
 let reqUrlStr = request.url.replace(/%5[Cc]/g, '').replace(/\\/g, '');
 const hashIdx = reqUrlStr.indexOf('#');
 const mainPart = hashIdx === -1 ? reqUrlStr : reqUrlStr.slice(0, hashIdx);
 if (!mainPart.includes('?') && /%3f/i.test(mainPart)) {
 reqUrlStr = mainPart.replace(/%3f/i, '?') + (hashIdx === -1 ? '' : reqUrlStr.slice(hashIdx));
 }
 const url = new URL(reqUrlStr);
 if (url.protocol === 'http:') return Response.redirect(url.href.replace(`http://${url.hostname}`, `https://${url.hostname}`), 301);
 const UA = request.headers.get('User-Agent') || 'null';
 const adminPass = env.ADMIN || env.admin || env.PASSWORD || env.password || env.pswd || env.TOKEN || env.KEY || env.UUID || env.uuid;
 const secretKey = env.KEY || 'SubHub-Secret-Key-2026';
 const userIDMD5 = await MD5MD5((adminPass || 'admin') + secretKey);
 const envUUID = env.UUID || env.uuid;
 const userID = (envUUID && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(envUUID))
 ? envUUID.toLowerCase()
 : [userIDMD5.slice(0, 8), userIDMD5.slice(8, 12), '4' + userIDMD5.slice(13, 16), '8' + userIDMD5.slice(17, 20), userIDMD5.slice(20)].join('-');
 const hosts = env.HOST ? (await parseLinesToArray(env.HOST)).map(h => h.toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0]) : [url.hostname];
 const host = hosts[0];
 const reqPath = url.pathname.slice(1).toLowerCase();
 const cookies = request.headers.get('Cookie') || '';
 const authCookie = cookies.split(';').map(c => c.trim()).find(c => c.startsWith('auth='))?.split('=')[1];
 const expectedAuth = await MD5MD5(UA + secretKey + (adminPass || 'admin'));
 const isAuthed = authCookie === expectedAuth;
 if (reqPath === 'version') {
 const payload = { Version, Status: 'Active', Mode: 'SubHub' };
 const collectDisabled = env.VERSION_COLLECT === '0' || url.searchParams.get('collect') === '0';
 const forceCollect = url.searchParams.get('sync') === '1';
 const collectWindowMs = env.VERSION_COLLECT_MS === undefined ? VERSION_COLLECT_WINDOW_MS : Math.max(0, Number(env.VERSION_COLLECT_MS) || 0);
 if (!collectDisabled && (forceCollect || Date.now() - versionCollectAt >= collectWindowMs)) {
 versionCollectAt = Date.now();
 const subsList = await getSubsList(env);
 const vsub = findSubByQuery(subsList, url.searchParams.get('sub') || '') || subsList[0];
 const job = collectSubnetsToPool(env, vsub, request, host, userID, ctx, forceCollect).catch(() => null);
 if (forceCollect) {
 const collected = await job;
 if (collected) payload.Collected = collected;
 } else if (ctx?.waitUntil) {
 ctx.waitUntil(job);
 }
 }

 return new Response(JSON.stringify(payload, null, 2), { headers: { 'Content-Type': 'application/json' } });
 }
 if (reqPath === 'robots.txt') return new Response('User-agent: *\nDisallow: /', { headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
 if (reqPath === 'login') {
 if (isAuthed) return Response.redirect(`${url.origin}/admin`, 302);
 if (request.method === 'POST') {
 const ct = request.headers.get('content-type') || '';
 let password = '';
 if (ct.includes('application/x-www-form-urlencoded')) password = new URLSearchParams(await request.text()).get('password') || '';
 else if (ct.includes('application/json')) password = (await request.json().catch(() => ({}))).password || '';
 if (password && password === (typeof adminPass === 'string' ? adminPass.replace(/[\r\n]/g, '') : adminPass)) {
 return new Response('Redirecting...', { status: 302, headers: { Location: `${url.origin}/admin`, 'Set-Cookie': `auth=${expectedAuth}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax` } });
 }
 return new Response(renderLoginHTML('密码错误，请重新输入'), { status: 401, headers: { 'Content-Type': 'text/html;charset=utf-8' } });
 }
 return new Response(renderLoginHTML(), { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
 }
 if (reqPath === 'logout') return new Response('Redirecting...', { status: 302, headers: { Location: `${url.origin}/login`, 'Set-Cookie': 'auth=; Path=/; Max-Age=0; HttpOnly' } });
 if (reqPath === 'admin') {
 if (!adminPass) return new Response('<h3>请先在环境变量中配置 ADMIN 管理员密码！</h3>', { status: 500, headers: { 'Content-Type': 'text/html;charset=utf-8' } });
 if (!isAuthed) return Response.redirect(`${url.origin}/login`, 302);
 const subsList = await getSubsList(env);
 const reqSubParam = url.searchParams.get('sub') || 'default';
 const matchedAdminSub = findSubByQuery(subsList, reqSubParam) || subsList[0];
 const activeSub = matchedAdminSub.id;
 const { addKey } = getSubKVKeys(activeSub);
 const [config, addIps] = await Promise.all([
 readConfigJson(env, host, userID, UA, false, activeSub, matchedAdminSub.name),
 env.KV ? env.KV.get(addKey).then(v => v || '') : Promise.resolve('')
 ]);
 return new Response(renderAdminHTML(activeSub, subsList, config, addIps, host), { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
 }
 if (reqPath.startsWith('api/') || reqPath.startsWith('admin/')) {
 if (!isAuthed && (!url.searchParams.get('key') || url.searchParams.get('key') !== adminPass)) {
 return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
 }
 if (reqPath === 'api/actions/trigger' || reqPath === 'api/outbounds/sync' || reqPath === 'admin/outbounds/sync') {
 const ghToken = (env.GH_TOKEN || env.GITHUB_TOKEN || '').trim();
 const ghRepo = (env.GH_REPO || '').trim();
 const ghWorkflow = (env.GH_WORKFLOW || 'release.yml').trim();
 const ghRef = (env.GH_REF || 'main').trim();
 if (!ghToken || !ghRepo) {
  return new Response(JSON.stringify({ success: false, msg: '请先在环境变量中配置 GH_TOKEN 与 GH_REPO（可选 GH_WORKFLOW / GH_REF）' }), { status: 400, headers: { 'Content-Type': 'application/json;charset=utf-8' } });
 }
 const target = (url.searchParams.get('target') || 'subhub').trim();
 const apiUrl = `https://api.github.com/repos/${ghRepo}/actions/workflows/${encodeURIComponent(ghWorkflow)}/dispatches`;
 const headers = {
  'Authorization': `Bearer ${ghToken}`,
  'Accept': 'application/vnd.github+json',
  'User-Agent': 'SubHub/3.4',
  'Content-Type': 'application/json'
 };
 let res = await fetch(apiUrl, { method: 'POST', headers, body: JSON.stringify({ ref: ghRef, inputs: { target } }) });
 if (res.status === 422) {
  res = await fetch(apiUrl, { method: 'POST', headers, body: JSON.stringify({ ref: ghRef }) });
 }
 if (!res.ok) {
  const errText = await res.text().catch(() => '');
  return new Response(JSON.stringify({ success: false, msg: `GitHub API ${res.status}: ${errText.slice(0, 180)}` }), { status: res.status, headers: { 'Content-Type': 'application/json;charset=utf-8' } });
 }
 return new Response(JSON.stringify({ success: true, repo: ghRepo, workflow: ghWorkflow, ref: ghRef, target }), { headers: { 'Content-Type': 'application/json;charset=utf-8' } });
 }
 if (reqPath === 'api/test-subapi') {
 let testUrl = (url.searchParams.get('url') || '').trim();
 if (!testUrl) return new Response(JSON.stringify({ success: false, msg: '缺少 URL' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 if (!testUrl.startsWith('http')) testUrl = 'https://' + testUrl;
 const t0 = performance.now();
 try {
 const res = await fetch(testUrl.replace(/\/+$/, '') + '/version', { headers: { 'User-Agent': 'SubHub-Checker/3.3' }, signal: AbortSignal.timeout(4000) });
 const latency = Math.round(performance.now() - t0);
 return new Response(JSON.stringify(res.ok ? { success: true, latency, version: (await res.text()).trim() } : { success: false, latency, msg: `HTTP ${res.status}` }), { headers: { 'Content-Type': 'application/json' } });
 } catch (err) {
 return new Response(JSON.stringify({ success: false, latency: Math.round(performance.now() - t0), msg: err.name === 'TimeoutError' ? '连接超时(>4s)' : err.message }), { headers: { 'Content-Type': 'application/json' } });
 }
 }
 const subsList = await getSubsList(env);
 if (reqPath === 'api/subs' || reqPath === 'admin/subs') {
 const action = url.searchParams.get('action') || (request.method === 'POST' ? 'create' : 'list');
 if (action === 'list') return new Response(JSON.stringify(subsList, null, 2), { headers: { 'Content-Type': 'application/json;charset=utf-8' } });
 const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
 if (action === 'create') {
 const name = (url.searchParams.get('name') || body.name || '').trim();
 const path = (url.searchParams.get('path') || body.path || '').trim().replace(/^[/]+/, '').toLowerCase();
 if (!name || !path) return new Response(JSON.stringify({ success: false, msg: '缺少名称或短链' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 if (RESERVED_PATHS.has(path)) return new Response(JSON.stringify({ success: false, msg: '系统保留路径' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 if (subsList.some(s => s.path.toLowerCase() === path)) return new Response(JSON.stringify({ success: false, msg: '短链已被占用' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 const newId = toSafeSubId(name, path);
 if (subsList.some(s => s.id.toLowerCase() === newId.toLowerCase())) {
 return new Response(JSON.stringify({ success: false, msg: '已存在同名配置，请换一个名称' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 }
 const baseConfig = await readConfigJson(env, host, userID, UA, false, 'default');
 baseConfig.UUID = crypto.randomUUID();
 baseConfig.优选订阅生成.SUBNAME = name;
 baseConfig.优选订阅生成.TOKEN = await MD5MD5(host + baseConfig.UUID);
 if (env.KV) {
 subsList.push({ id: newId, name, path, token: baseConfig.优选订阅生成.TOKEN, aliases: [] });
 await Promise.all([
 env.KV.put(`${newId}:config.json`, JSON.stringify(baseConfig, null, 2)),
 env.KV.put(`${newId}:ADD.txt`, ''),
 env.KV.put('subs_list.json', JSON.stringify(subsList))
 ]);
 }
 return new Response(JSON.stringify({ success: true, id: newId, name, path }), { headers: { 'Content-Type': 'application/json' } });
 }
 if (action === 'update') {
 const id = url.searchParams.get('id') || body.id;
 const target = subsList.find(s => s.id === id);
 if (!target) return new Response(JSON.stringify({ success: false, msg: '未找到配置' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
 const name = (url.searchParams.get('name') || body.name || '').trim();
 const path = (url.searchParams.get('path') || body.path || '').trim().replace(/^[/]+/, '').toLowerCase();
 const token = (url.searchParams.get('token') ?? body.token ?? '').trim();
 if (id === 'default') target.path = 'sub';
 else if (path) {
 if (RESERVED_PATHS.has(path)) return new Response(JSON.stringify({ success: false, msg: '系统保留路径' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 if (subsList.some(s => s.id !== id && s.path.toLowerCase() === path)) return new Response(JSON.stringify({ success: false, msg: '短链已被占用' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 target.path = path;
 }
 if (name) target.name = name;
 target.token = token;
 let migrated = false;
 if (id !== 'default') {
 const newId = toSafeSubId(target.name, target.path);
 if (newId !== id) {
 if (subsList.some(s => s.id !== id && s.id.toLowerCase() === newId.toLowerCase())) {
 return new Response(JSON.stringify({ success: false, msg: '已存在同名配置 ID，请更换配置名称' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 }
 if (env.KV) {
 const oldKeys = getSubKVKeys(id);
 const newKeys = getSubKVKeys(newId);
 const [oldCfg, oldAdd] = await Promise.all([
 env.KV.get(oldKeys.configKey),
 env.KV.get(oldKeys.addKey)
 ]);
 await Promise.all([
 oldCfg !== null ? env.KV.put(newKeys.configKey, oldCfg) : Promise.resolve(),
 oldAdd !== null ? env.KV.put(newKeys.addKey, oldAdd) : Promise.resolve()
 ]);
 target.aliases = [...new Set([...(Array.isArray(target.aliases) ? target.aliases : []), id])].filter(a => a !== newId);
 target.id = newId;
 await env.KV.put('subs_list.json', JSON.stringify(subsList));
 await Promise.all([
 env.KV.delete(oldKeys.configKey),
 env.KV.delete(oldKeys.addKey)
 ]);
 migrated = true;
 } else {
 target.id = newId;
 }
 }
 }
 if (!migrated && env.KV) await env.KV.put('subs_list.json', JSON.stringify(subsList));
 return new Response(JSON.stringify({ success: true, id: target.id, name: target.name, path: target.path, token: target.token, migrated }), { headers: { 'Content-Type': 'application/json' } });
 }
 if (action === 'delete') {
 const id = url.searchParams.get('id');
 if (!id || id === 'default') return new Response(JSON.stringify({ success: false, msg: '默认配置不能删除' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
 if (env.KV) {
 await Promise.all([
 env.KV.put('subs_list.json', JSON.stringify(subsList.filter(s => s.id !== id))),
 env.KV.delete(`${id}:config.json`),
 env.KV.delete(`${id}:ADD.txt`)
 ]);
 }
 return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
 }
 }
 const targetSubId = url.searchParams.get('sub') || 'default';
 const { configKey, addKey } = getSubKVKeys(targetSubId);
 const targetSubName = (findSubByQuery(subsList, targetSubId) || {}).name || '';
 if (reqPath === 'api/config' || reqPath === 'admin/config.json') {
 if (request.method === 'POST') {
 const patch = await request.json();
 const old = await readConfigJson(env, host, userID, UA, false, targetSubId, targetSubName);
 const merged = {
 ...old, ...patch,
 协议配置: { ...(old.协议配置 || {}), ...(patch.协议配置 || {}) },
 SS: { ...(old.SS || {}), ...(patch.SS || {}) },
 ECHConfig: { ...old.ECHConfig, ...(patch.ECHConfig || {}) },
 优选订阅生成: { ...old.优选订阅生成, ...(patch.优选订阅生成 || {}) },
 反代: { ...old.反代, ...(patch.反代 || {}) },
 订阅转换配置: { ...old.订阅转换配置, ...(patch.订阅转换配置 || {}) }
 };
 if (env.KV) await env.KV.put(configKey, JSON.stringify(merged, null, 2));
 return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
 }
 return new Response(JSON.stringify(await readConfigJson(env, host, userID, UA, false, targetSubId, targetSubName), null, 2), { headers: { 'Content-Type': 'application/json;charset=utf-8' } });
 }
 if (reqPath === 'api/add' || reqPath === 'admin/add.txt') {
 if (request.method === 'POST') {
 const text = await request.text();
 if (env.KV) {
 await env.KV.put(addKey, text);
 const extracted = extractIPsAndCIDRs(await parseLinesToArray(text));
 const task = recordGlobalCIDRs(env, extracted.cidr4Map, extracted.cidr64Map, extracted.cidr48Map);
 const permTask = recordPermCIDRs(env, extracted);
 if (ctx?.waitUntil) { ctx.waitUntil(task); ctx.waitUntil(permTask); }
 }
 return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
 }
 return new Response(env.KV ? (await env.KV.get(addKey)) || '' : '', { headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
 }
 }
 if (['cidr', 'cidr4', 'cidr6', 'cidr48', 'cidr64', 'api/cidr'].includes(reqPath)) {
 if (!(await verifyPoolAccess(env, url, isAuthed, host, userID, adminPass))) {
 return new Response('401 Unauthorized', { status: 401, headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
 }
 const prefixParam = (url.searchParams.get('prefix') || url.searchParams.get('mask') || '').toLowerCase().replace('/', '');
 const reqType = (url.searchParams.get('type') || url.searchParams.get('format') || '').toLowerCase();
 const isJson = (url.searchParams.get('output') || url.searchParams.get('form') || '').toLowerCase() === 'json' || url.searchParams.has('json');
 const isSummary = url.searchParams.get('summary') === '1';
 if (isJson && (url.searchParams.get('mode') === 'all' || prefixParam === 'all')) {
 const [r4, r6] = await Promise.all([getGlobalCIDRsSorted(env, '4', '', ctx), getGlobalCIDRsSorted(env, '6', '', ctx)]);
 if (isSummary) {
 return new Response(JSON.stringify({
 v4: { total_cidrs: r4.sortedEntries.length, prefix: '/24', top: toSummaryTop(r4.sortedEntries, 15) },
 v6_48: { total_cidrs: r6.sorted48.length, prefix: '/48', top: toSummaryTop(r6.sorted48, 15) },
 v6_64: { total_cidrs: r6.sorted64.length, prefix: '/64', top: toSummaryTop(r6.sorted64, 15) }
 }), { headers: { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 return new Response(JSON.stringify({
 v4: { total_cidrs: r4.sortedEntries.length, prefix: '/24', cidrs: Object.fromEntries(r4.sortedEntries) },
 v6_48: { total_cidrs: r6.sorted48.length, prefix: '/48', cidrs: Object.fromEntries(r6.sorted48) },
 v6_64: { total_cidrs: r6.sorted64.length, prefix: '/64', cidrs: Object.fromEntries(r6.sorted64) }
 }), { headers: { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 const isV6 = ['cidr48', 'cidr64', 'cidr6'].includes(reqPath) || prefixParam === '48' || prefixParam === '64' || reqType.includes('6') || reqType.includes('48');
 const v6Prefix = (reqPath === 'cidr48' || prefixParam === '48' || reqType.includes('48')) ? '48' : '64';
 const res = await getGlobalCIDRsSorted(env, isV6 ? '6' : '4', v6Prefix, ctx);
 const selNow = Date.now();
 const sortKey = (url.searchParams.get('sort') || '').toLowerCase();
 let ordered = res.sortedEntries;
 if (sortKey && sortKey !== 'default') {
 const roundMs = resolveRoundMs(env);
 const scoreOf = info => calcCidrDynamicScore(info, selNow, roundMs, res.strengthK);
 const rank = {
 score: (a, b) => scoreOf(b[1]) - scoreOf(a[1]),
 hits: (a, b) => (b[1]?.hits || 0) - (a[1]?.hits || 0),
 unique: (a, b) => (b[1]?.unique_ips || 0) - (a[1]?.unique_ips || 0),
 recent: (a, b) => (Date.parse(b[1]?.last_seen || '') || 0) - (Date.parse(a[1]?.last_seen || '') || 0),
 cidr: (a, b) => a[0].localeCompare(b[0])
 }[sortKey];
 if (rank) ordered = [...res.sortedEntries].sort(rank);
 }
 const limitRaw = (url.searchParams.get('limit') || url.searchParams.get('top') || '').toLowerCase();
 const parsedLimit = parseInt(limitRaw, 10);
 const limitNum = (limitRaw !== 'all' && parsedLimit > 0) ? parsedLimit : (res.defaultLimit > 0 ? res.defaultLimit : ordered.length);
 const slicedEntries = ordered.slice(0, limitNum);
 if (isJson) {
 const enrich = info => {
 const lastMs = Date.parse(info?.last_seen || '') || selNow;
 const firstMs = Date.parse(info?.first_seen || '') || lastMs;
 return {
 ...info,
 score: Math.round(calcCidrDynamicScore(info, selNow, resolveRoundMs(env), res.strengthK) * 100) / 100,
 duration: formatDurationCN(selNow - firstMs),
 idle: formatDurationCN(selNow - lastMs)
 };
 };
 return new Response(JSON.stringify({
 total_pool: res.sortedEntries.length,
 returned: slicedEntries.length,
 version: res.version,
 prefix: res.prefix,
 sort: sortKey || 'default',
 cidrs: Object.fromEntries(slicedEntries.map(([cidr, info]) => [cidr, enrich(info)]))
 }, null, 2), { headers: { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 return new Response(slicedEntries.map(e => e[0]).join('\n'), { headers: { 'Content-Type': 'text/plain;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 if (reqPath === 'outbounds') {
 if (!(await verifyPoolAccess(env, url, isAuthed, host, userID, adminPass))) {
 return new Response('401 Unauthorized', { status: 401, headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
 }
 const poolData = await getOutboundPoolData(env);
 const reqType = (url.searchParams.get('type') || url.searchParams.get('protocol') || '').trim().toLowerCase();
 const ccParam = (url.searchParams.get('cc') || url.searchParams.get('country') || '').trim().toUpperCase();
 const ccSet = ccParam ? new Set(ccParam.split(/[,\s]+/).filter(Boolean)) : null;
 const limitRaw = (url.searchParams.get('limit') || url.searchParams.get('top') || '').toLowerCase();
 const parsedLimit = parseInt(limitRaw, 10);
 const hasLimit = limitRaw !== 'all' && parsedLimit > 0;
 const isSummary = url.searchParams.get('summary') === '1';
 const fmt = (url.searchParams.get('format') || '').trim().toLowerCase();
 const rawPools = poolData.pools || {};
 const filteredPools = {};
 const counts = {};
 for (const [proto, list] of Object.entries(rawPools)) {
 if (reqType && reqType !== 'all' && proto !== reqType) continue;
 let arr = Array.isArray(list) ? list : [];
 if (ccSet) arr = arr.filter(item => ccSet.has(String(item.cc || '').toUpperCase()));
 if (hasLimit) arr = arr.slice(0, parsedLimit);
 filteredPools[proto] = arr;
 counts[proto] = arr.length;
 }
 if (fmt === 'uri' || fmt === 'txt') {
 const lines = [];
 for (const [proto, arr] of Object.entries(filteredPools)) {
 for (const n of arr) {
 const auth = n.user && n.pass ? `${encodeURIComponent(n.user)}:${encodeURIComponent(n.pass)}@` : '';
 const tag = [n.cc, n.rtt ? `${n.rtt}ms` : ''].filter(Boolean).join('-');
 lines.push(`${proto}://${auth}${n.host}:${n.port || 443}${tag ? '#' + tag : ''}`);
 }
 }
 return new Response(lines.join('\n'), {
 headers: {
 'Content-Type': 'text/plain;charset=utf-8',
 'Cache-Control': 'public, max-age=300'
 }
 });
 }
 if (isSummary) {
 const byCountry = {};
 for (const n of (filteredPools.sstp || [])) {
 const cc = n.cc || 'UNK';
 byCountry[cc] = (byCountry[cc] || 0) + 1;
 }
 return new Response(JSON.stringify({
 version: poolData.version || 1,
 updated: poolData.updated || 0,
 source: poolData.source || 'empty',
 countries: poolData.countries || DEFAULT_SSTP_COUNTRIES,
 counts,
 byCountry
 }, null, 2), {
 headers: {
 'Content-Type': 'application/json;charset=utf-8',
 'Cache-Control': 'public, max-age=60'
 }
 });
 }
 return new Response(JSON.stringify({
 version: poolData.version || 1,
 updated: poolData.updated || 0,
 source: poolData.source || 'empty',
 countries: poolData.countries || DEFAULT_SSTP_COUNTRIES,
 counts,
 pools: filteredPools
 }, null, 2), {
 headers: {
 'Content-Type': 'application/json;charset=utf-8',
 'Cache-Control': 'public, max-age=300'
 }
 });
 }
 if (['perm4', 'perm4.txt', 'pool4', 'perm48', 'perm48.txt', 'pool48', 'perm64', 'perm64.txt', 'pool64'].includes(reqPath)) {
 if (!(await verifyPoolAccess(env, url, isAuthed, host, userID, adminPass))) {
 return new Response('401 Unauthorized', { status: 401, headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
 }
 const permKV = env.KV || env.kv;
 const isPerm64 = reqPath.startsWith('perm64') || reqPath.startsWith('pool64');
 const isPerm48 = reqPath.startsWith('perm48') || reqPath.startsWith('pool48');
 let permBody = '';
 if (permKV) {
 if (isPerm64) {
 const group = (url.searchParams.get('g') || url.searchParams.get('group') || '').trim().toLowerCase().replace(/[^0-9a-f]/g, '');
 permBody = group ? ((await permKV.get(permV64Key(group))) || '') : await readPermV64All(permKV, url.searchParams.get('discover') === '1' || url.searchParams.get('all') === '1');
 } else {
 permBody = (await permKV.get(isPerm48 ? PERM_V48_KEY : PERM_V4_KEY)) || '';
 }
 }
 const permLimitRaw = (url.searchParams.get('limit') || url.searchParams.get('top') || '').toLowerCase();
 const permLimit = permLimitRaw === 'all' ? 0 : parseInt(permLimitRaw, 10);
 if (permLimit > 0) permBody = permBody.split('\n').map(s => s.trim()).filter(Boolean).slice(0, permLimit).join('\n');
 return new Response(permBody, {
 headers: {
 'Content-Type': 'text/plain;charset=utf-8',
 'Cache-Control': 'public, max-age=300',
 'X-Pool-Mode': 'permanent',
 'X-Pool-Prefix': isPerm64 ? '/64' : (isPerm48 ? '/48' : '/24')
 }
 });
 }
 const subsList = await getSubsList(env);
 const targetSubParam = url.searchParams.get('sub') || url.searchParams.get('name');
 const matchedSub = reqPath === 'sub'
 ? (targetSubParam ? (findSubByQuery(subsList, targetSubParam) || subsList[0]) : subsList[0])
 : subsList.find(s => s.path.toLowerCase() === reqPath);
 if (matchedSub) {
 const subId = matchedSub.id;
 const { addKey } = getSubKVKeys(subId);
 const config_JSON = await readConfigJson(env, host, userID, UA, false, subId, matchedSub.name);
 const q = k => url.searchParams.get(k);
 const protoParam = (q('proto') || q('type') || '').toLowerCase();
 if (['ws', 'grpc', 'xhttp'].includes(protoParam)) applyProtocolProfile(config_JSON, protoParam);
 else applyProtocolProfile(config_JSON, config_JSON.传输协议);
 const stackRaw = (q('stack') || q('addr') || '').toLowerCase();
 const stackFilter = ['v4', 'ipv4', '4'].includes(stackRaw) || url.searchParams.has('v4') ? 'v4'
  : ['v6', 'ipv6', '6'].includes(stackRaw) || url.searchParams.has('v6') ? 'v6'
  : ['domain', 'dom'].includes(stackRaw) || url.searchParams.has('domain') || url.searchParams.has('dom') ? 'domain' : '';
 if (q('uuid')) config_JSON.UUID = q('uuid').trim();
 if (q('host') && q('host') !== 'example.com') config_JSON.HOST = q('host').trim();
 if (q('sni')) config_JSON.HOSTS = q('sni').split(',').map(s => s.trim()).filter(Boolean);
 if (q('path')) config_JSON.PATH = q('path').startsWith('/') ? q('path') : '/' + q('path');
 if (q('alpn')) config_JSON.ALPN = q('alpn');
 if (q('fp')) config_JSON.Fingerprint = q('fp');
 if (url.searchParams.has('ech')) config_JSON.ECH = ['1', 'true'].includes(q('ech'));
 if (q('proxyip')) config_JSON.反代.PROXYIP = q('proxyip');
 if (q('subname') || q('name')) config_JSON.优选订阅生成.SUBNAME = q('subname') || q('name');
 if (url.searchParams.has('scv')) config_JSON.跳过证书验证 = ['1', 'true'].includes(q('scv'));
 if (url.searchParams.has('0rtt') || url.searchParams.has('ed')) config_JSON.启用0RTT = ['1', 'true'].includes(q('0rtt') || q('ed'));
 if (url.searchParams.has('xmux')) config_JSON.连接复用.启用 = ['1', 'true'].includes(q('xmux'));
 if (url.searchParams.has('time') || url.searchParams.has('timestamp')) config_JSON.优选订阅生成.追加时间戳 = ['1', 'true'].includes(q('time') || q('timestamp'));
 if (url.searchParams.has('meta') || url.searchParams.has('append_meta')) config_JSON.优选订阅生成.追加源别名 = ['1', 'true'].includes(q('meta') || q('append_meta'));
 if (url.searchParams.has('ipmeta') || url.searchParams.has('append_ip')) config_JSON.优选订阅生成.追加IP类型 = ['1', 'true'].includes(q('ipmeta') || q('append_ip'));
 if (url.searchParams.has('strip') || url.searchParams.has('strip_alias')) config_JSON.优选订阅生成.去除原有别名 = ['1', 'true'].includes(q('strip') || q('strip_alias'));
 const customPathKeys = ['gsstp', 'sstpall', 'aisstp', 'sstp', 'nofallback', 'gs5', 'ais5', 's5', 'ghttp', 'aihttp', 'http'];
 const extraPathPairs = [];
 for (const ck of customPathKeys) {
 if (url.searchParams.has(ck)) {
 const cv = url.searchParams.get(ck);
 extraPathPairs.push(cv ? `${ck}=${cv}` : ck);
 }
 }
 const pqRaw = (q('pq') || q('pathq') || '').trim().replace(/^[?&]+/, '');
 if (pqRaw) extraPathPairs.push(pqRaw);
 const extraPathQuery = extraPathPairs.join('&');
 computeFullNodePath(config_JSON, extraPathQuery);
 const subUuidVal = config_JSON.UUID || userID;
 const subTokenVal = (matchedSub.token ?? config_JSON.优选订阅生成?.TOKEN ?? '').trim();
 const reqTokenVal = (q('token') || '').trim();
 const day = Math.floor(Date.now() / 86400000);
 const seed = base64SecretEncode(subTokenVal || 'default_token', subUuidVal);
 const [tokToday, tokYesterday] = await Promise.all([MD5MD5(seed + day), MD5MD5(seed + (day - 1))]);
 const isSubConvReq = reqTokenVal === tokToday || reqTokenVal === tokYesterday;
 const isAdminDirect = isAuthed || (adminPass && (q('key') === adminPass || reqTokenVal === adminPass));
 const isClientReq = (subTokenVal ? reqTokenVal === subTokenVal : reqPath === matchedSub.path.toLowerCase()) || isAdminDirect;
 if (isClientReq || isSubConvReq) {
 const queryType = (q('type') || q('format') || '').toLowerCase();
 const isIpQuery = ['yxip-v4', 'ip4', 'ipv4', 'v4', 'yxip-v6', 'ip6', 'ipv6', 'v6', 'cidr4', 'ips-v4', '24', 'cidr24', 'cidr6', 'ips-v6', 'cidr48', '48', 'ips-v6-48', 'cidr64', '64', 'ips-v6-64'].includes(queryType)
 || ['yxip-v4', 'yxip-v6', 'ips-v4', 'ips-v6', 'cidr4', 'cidr6', 'cidr48', 'cidr64'].some(k => url.searchParams.has(k));
 if (isIpQuery) {
 const { list: allIpList, fresh: freshIpSet, apiChanged, hasLocal } = await fetchAllBestIPs(env, subId, config_JSON, request, host, { ctx });
 const ext = extractIPsAndCIDRs(allIpList);
 if (apiChanged || hasLocal) {
 const task = recordGlobalCIDRs(env, ext.cidr4Map, ext.cidr64Map, ext.cidr48Map, freshIpSet);
 if (ctx?.waitUntil) ctx.waitUntil(task);
 }
 if (apiChanged) {
 const permTask = recordPermCIDRs(env, ext);
 if (ctx?.waitUntil) ctx.waitUntil(permTask);
 }
 let cat = 'yxip-v4';
 if (queryType.includes('48') || url.searchParams.has('cidr48')) cat = 'cidr48';
 else if (queryType.includes('64') || queryType === 'cidr6' || queryType === 'ips-v6' || url.searchParams.has('cidr64') || url.searchParams.has('ips-v6')) cat = 'cidr64';
 else if (queryType.includes('cidr') || queryType.includes('ips') || queryType === '24' || url.searchParams.has('cidr4') || url.searchParams.has('ips-v4')) cat = 'cidr4';
 else if (queryType.includes('6') || url.searchParams.has('yxip-v6')) cat = 'yxip-v6';
 const limitRaw = (q('limit') || q('top') || '').toLowerCase();
 const parsedLimit = parseInt(limitRaw, 10);
 const hasLimit = limitRaw !== 'all' && parsedLimit > 0;
 if ((q('output') || '').toLowerCase() === 'json' || url.searchParams.has('json')) {
 if (cat.startsWith('yxip')) {
 const fullList = ext[cat === 'yxip-v4' ? 'ip4' : 'ip6'];
 const sliced = hasLimit ? fullList.slice(0, parsedLimit) : fullList;
 return new Response(JSON.stringify({ sub_id: subId, type: cat, total: fullList.length, count: sliced.length, items: sliced }, null, 2), { headers: { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 const sortedMapEntries = Object.entries(ext[cat + 'Map']).sort((a, b) => b[1].length - a[1].length);
 const slicedEntries = hasLimit ? sortedMapEntries.slice(0, parsedLimit) : sortedMapEntries;
 return new Response(JSON.stringify({ sub_id: subId, type: cat, total: sortedMapEntries.length, count: slicedEntries.length, items: Object.fromEntries(slicedEntries) }, null, 2), { headers: { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 let out = cat.startsWith('yxip') ? ext[cat === 'yxip-v4' ? 'ip4' : 'ip6'] : Object.entries(ext[cat + 'Map']).sort((a, b) => b[1].length - a[1].length).map(e => e[0]);
 if (hasLimit) out = out.slice(0, parsedLimit);
 return new Response(out.join('\n'), { headers: { 'Content-Type': 'text/plain;charset=utf-8', 'Cache-Control': 'no-store' } });
 }
 const ua = UA.toLowerCase();
 const responseHeaders = { 'content-type': 'text/plain; charset=utf-8', 'Profile-Update-Interval': String(config_JSON.优选订阅生成.SUBUpdateTime || 3), 'Profile-web-page-url': `${url.origin}/admin`, 'Cache-Control': 'no-store' };
 const isSubConv = url.searchParams.has('b64') || url.searchParams.has('base64') || request.headers.get('subconverter-request') || ua.includes('subconverter');
 const subTargetType = isSubConv ? 'mixed'
 : url.searchParams.has('target') ? q('target')
 : (url.searchParams.has('clash') || /clash|meta|mihomo/.test(ua)) ? 'clash'
 : (url.searchParams.has('sb') || url.searchParams.has('singbox') || /sing-?box/.test(ua)) ? 'singbox'
 : (url.searchParams.has('surge') || ua.includes('surge')) ? 'surge&ver=4'
 : (url.searchParams.has('quanx') || ua.includes('quantumult')) ? 'quanx'
 : (url.searchParams.has('loon') || ua.includes('loon')) ? 'loon' : 'mixed';
 const deriveSuffix = (['ws', 'grpc', 'xhttp'].includes(protoParam) || stackFilter) ? ` [${[protoParam || config_JSON.传输协议, stackFilter].filter(Boolean).join('-')}]` : '';
 if (!ua.includes('mozilla')) responseHeaders['Content-Disposition'] = `attachment; filename*=utf-8''${encodeURIComponent((config_JSON.优选订阅生成.SUBNAME || 'SubHub') + deriveSuffix)}`;
 const protoType = ((url.searchParams.has('surge') || ua.includes('surge')) && config_JSON.协议类型 !== 'ss') ? 'trojan' : config_JSON.协议类型;
 let subContent = '';
 if (subTargetType === 'mixed') {
 const tlsFragParam = config_JSON.TLS分片 === 'Shadowrocket' ? `&fragment=${encodeURIComponent('1,40-60,30-50,tlshello')}` : config_JSON.TLS分片 === 'Happ' ? `&fragment=${encodeURIComponent('3,1,tlshello')}` : '';
 let allBestIps = [], otherNodesLink = '', proxyIpPool = [];
 if (config_JSON.优选订阅生成.local) {
 const subADD = env.KV ? await env.KV.get(addKey) : '';
 const ipItemsList = config_JSON.优选订阅生成.本地IP库.随机IP && !subADD
 ? (await generateRandomIPs(request, config_JSON.优选订阅生成.本地IP库.随机数量, config_JSON.优选订阅生成.本地IP库.指定端口))[0]
 : await parseLinesToArray(subADD);
 const appendSource = config_JSON.优选订阅生成?.追加源别名 !== false;
 const bestApis = [], bestIps = [], otherNodes = [];
 const freshIpSet = new Set();
 for (const el of ipItemsList) {
 if (/^(sub|https?):\/\//i.test(el)) bestApis.push(el);
 else if (el.includes('://')) {
 const i = el.indexOf('#');
 if (i > -1) {
  const { tag, ov } = parseNoteWithOverrides(el.slice(i + 1));
  otherNodes.push(`${el.slice(0, i)}#${tag}${encodeOverrideMeta(ov)}`);
 } else otherNodes.push(el);
 } else {
 const i = el.indexOf('#'), rawAddr = i > -1 ? el.slice(0, i) : el;
 const addr = rawAddr.includes('*') ? replaceWildcardChars(rawAddr) : rawAddr;
 if (i > -1) {
  const { tag, ov } = parseNoteWithOverrides(el.slice(i + 1));
  bestIps.push(`${addr}#${tag}${encodeOverrideMeta(ov)}`);
 } else bestIps.push(addr);
 }
 }
 for (const el of bestIps) { const a = parseItemToAddr(el); if (a) freshIpSet.add(a); }
 let apiChanged = false;
 if (bestApis.length) {
 const [ips, links, proxies, apiFresh, metaDirty] = await fetchBestIpApi(bestApis, '443', host, appendSource, env, ctx);
 allBestIps = allBestIps.concat(ips);
 if (apiFresh) for (const addr of apiFresh) freshIpSet.add(addr);
 apiChanged = Boolean(metaDirty);
 proxyIpPool = proxyIpPool.concat(proxies || []);
 if (links.length) otherNodes.push(...links);
 }
 allBestIps = dedupeIpItems(bestIps.concat(allBestIps));
 const globalTimeTag = config_JSON.优选订阅生成?.追加时间戳 !== false;
 if (otherNodes.length) {
 const bjTag = formatBeijingTimeTag();
 otherNodesLink = otherNodes.map(link => {
 const hIdx = link.indexOf('#');
 if (hIdx === -1) return globalTimeTag ? `${link}#${encodeURIComponent(bjTag)}` : link;
 const base = link.slice(0, hIdx);
 const { clean: cleanRemark, ov } = decodeOverrideMeta(link.slice(hIdx + 1));
 const useTime = ov.time !== undefined ? ov.time : globalTimeTag;
 let rawRemark = cleanRemark;
 try { rawRemark = decodeURIComponent(rawRemark); } catch (e) {}
 const finalRemark = (useTime ? bjTag : '') + rawRemark;
 return finalRemark ? `${base}#${encodeURIComponent(finalRemark)}` : base;
 }).join('\n') + '\n';
}
 if (apiChanged || bestIps.length > 0) {
 const ext = extractIPsAndCIDRs(allBestIps);
 const task = recordGlobalCIDRs(env, ext.cidr4Map, ext.cidr64Map, ext.cidr48Map, freshIpSet);
 if (ctx?.waitUntil) ctx.waitUntil(task);
 if (apiChanged) {
 const permTask = recordPermCIDRs(env, ext);
 if (ctx?.waitUntil) ctx.waitUntil(permTask);
 }
 }
 }
 const appendTimeTag = config_JSON.优选订阅生成?.追加时间戳 !== false;
 const appendIpType = config_JSON.优选订阅生成?.追加IP类型 !== false;
 const appendSourceTag = config_JSON.优选订阅生成?.追加源别名 !== false;
 const stripAlias = config_JSON.优选订阅生成?.去除原有别名 === true;
 const bjTag = formatBeijingTimeTag();
 const { type: transportProto, pathFieldName, hostFieldName } = getTransportConfig(config_JSON);
 const isLoonOrSurge = /loon|surge/.test(ua) || url.searchParams.has('loon') || url.searchParams.has('surge');
 const echParam = config_JSON.ECH ? `&ech=${encodeURIComponent((config_JSON.ECHConfig.SNI ? config_JSON.ECHConfig.SNI + '+' : '') + config_JSON.ECHConfig.DNS)}` : '';
 const alpnParam = config_JSON.ALPN.trim() ? `&alpn=${encodeURIComponent(config_JSON.ALPN.trim())}` : '';
 subContent = otherNodesLink + allBestIps.map((item, idx) => {
 const m = item.trim().match(/^(\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+)(?::(\d+))?(?:#(.*))?$/);
 if (!m) return null;
 const [, nodeHost, nodePort = '443', rawNoteWithOv] = m;
 const displayHost = nodeHost.replace(/^\[|\]$/g, '');
 const hostIsV4 = isIPv4(displayHost);
 const hostIsV6 = displayHost.includes(':');
 if (stackFilter === 'v4' && !hostIsV4) return null;
 if (stackFilter === 'v6' && !hostIsV6) return null;
 if (stackFilter === 'domain' && (hostIsV4 || hostIsV6)) return null;
 const { clean: rawNote, ov } = decodeOverrideMeta(String(rawNoteWithOv || ''));
 const useTime = ov.time !== undefined ? ov.time : appendTimeTag;
 const useAlias = ov.alias !== undefined ? ov.alias : appendSourceTag;
 const useIpType = ov.iptype !== undefined ? ov.iptype : appendIpType;
 const useStrip = ov.strip !== undefined ? ov.strip : stripAlias;
 const noteParts = rawNote.split(SOURCE_TAG_SEP);
 const isRemoteRow = noteParts.length > 1;
 const origAlias = isRemoteRow ? (noteParts[0] || '').trim() : '';
 const sourceAlias = ((isRemoteRow ? noteParts[1] : noteParts[0]) || '').trim();
 const notePrefix = (useTime ? bjTag : '') + (useAlias && sourceAlias ? `[${sourceAlias}]` : '') + (useIpType ? `[${getIpTypeTag(nodeHost)}]` : '');
 const baseNote = (useStrip && isRemoteRow) ? displayHost : (origAlias || displayHost);
 const nodeNote = notePrefix + baseNote;
 let p = config_JSON.完整节点路径;
 if (isLoonOrSurge) p = p.replace(/,/g, '%2C');
 const dummyHost = `node-${idx}.example.com`;
 if (protoType === 'ss') {
 return `ss://${btoa(config_JSON.SS.加密方式 + ':00000000-0000-4000-8000-000000000000')}@${nodeHost}:${nodePort}?plugin=v2${encodeURIComponent(`ray-plugin;mode=websocket;host=${dummyHost};path=${p}`)}#${encodeURIComponent(nodeNote)}`;
 }
 return `${protoType}://00000000-0000-4000-8000-000000000000@${nodeHost}:${nodePort}?security=tls&type=${transportProto + echParam}&${hostFieldName}=${dummyHost}&fp=${config_JSON.Fingerprint}&sni=${dummyHost}&${pathFieldName}=${encodeURIComponent(getTransportPathValue(config_JSON, p)) + tlsFragParam}&encryption=none${alpnParam}#${encodeURIComponent(nodeNote)}`;
 }).filter(Boolean).join('\n');
 } else {
 const sc = config_JSON.订阅转换配置;
 const subApiBase = (sc.SUBAPI || DEFAULT_SUBAPI).replace(/\/+$/, '');
 const extraConvQuery = extraPathPairs.map(p => { const eq = p.indexOf('='); return eq === -1 ? encodeURIComponent(p) : `${encodeURIComponent(p.slice(0, eq))}=${encodeURIComponent(p.slice(eq + 1))}`; }).join('&');
 const deriveParams = [
  ['ws', 'grpc', 'xhttp'].includes(protoParam) ? `proto=${encodeURIComponent(protoParam)}` : '',
  stackFilter ? `stack=${encodeURIComponent(stackFilter)}` : ''
 ].filter(Boolean).join('&');
 const convUrl = `${subApiBase}/sub?target=${subTargetType}&url=${encodeURIComponent(`${url.origin}/sub?target=mixed&sub=${encodeURIComponent(subId)}&token=${tokToday}&cnIspCode=${detectCnIsp(request)}${deriveParams ? '&' + deriveParams : ''}${extraConvQuery ? '&' + extraConvQuery : ''}`)}&config=${encodeURIComponent(sc.SUBCONFIG)}&emoji=${sc.SUBEMOJI}&list=${sc.SUBLIST}&scv=${config_JSON.跳过证书验证}&xudp=${sc.XUDP}&udp=${sc.UDP}&tls13=${sc.TLS13}&append_type=${sc.APPEND_TYPE}&sort=${sc.SORT}&expand=${sc.EXPAND}`;
 try {
 const res = await fetch(convUrl, { headers: { 'User-Agent': 'SubHub-Client/3.3' } });
 if (!res.ok) return new Response('订阅转换后端异常：' + res.statusText, { status: res.status });
 subContent = await res.text();
 } catch (e) { return new Response('订阅转换后端连接失败：' + e.message, { status: 502 }); }
 }
 if (!ua.includes('subconverter') && isClientReq) {
 const shuffled = [...config_JSON.HOSTS].sort(() => Math.random() - 0.5);
 if (!shuffled.length) shuffled.push(host);
 const cache = new Map();
 const getHost = i => cache.has(i) ? cache.get(i) : (cache.set(i, replaceWildcardChars(shuffled[i % shuffled.length])), cache.get(i));
 const fakeSS = btoa(config_JSON.SS.加密方式 + ':00000000-0000-4000-8000-000000000000');
 const realSS = btoa(config_JSON.SS.加密方式 + ':' + subUuidVal);
 subContent = subContent
 .replace(/00000000-0000-4000-8000-000000000000/g, subUuidVal)
 .replaceAll(fakeSS, realSS)
 .replace(/node-(\d+)\.example\.com/g, (_, idx) => getHost(parseInt(idx, 10)))
 .replace(/example\.com/g, () => getHost(0));
 }
 if (subTargetType === 'mixed' && (!ua.includes('mozilla') || url.searchParams.has('b64') || url.searchParams.has('base64'))) {
 subContent = utf8ToBase64(subContent);
 }
 if (subTargetType === 'singbox') {
 subContent = await patchSingboxConfig(subContent, config_JSON);
 responseHeaders['content-type'] = 'application/json; charset=utf-8';
 } else if (subTargetType === 'clash') {
 subContent = patchClashConfig(subContent, config_JSON);
 responseHeaders['content-type'] = 'application/x-yaml; charset=utf-8';
 }
 return new Response(subContent, { headers: responseHeaders });
 }
 }
 let redirectURL = env.URL || env.url;
 if (redirectURL) return Response.redirect(redirectURL.replace(/^http:\/\//i, 'https://'), 302);
 return new Response('<html><head><title>403 Forbidden</title></head><body><center><h1>403 Forbidden</h1></center><hr><center>nginx</center></body></html>', { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
 }
};
