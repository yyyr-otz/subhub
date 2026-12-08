let _cfConnect = null;
async function getSocketConnect() {
    var e;
    return _cfConnect || (e = await import("cloudflare:sockets"),
        _cfConnect = e.connect), _cfConnect
}
const Version = "2026-12-02 SubHub v3.3",
    DEFAULT_SUBAPI = "https://subapi.zrfme.com",
    DEFAULT_SUBCONFIG =
    "https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_NoAuto_CF.ini",
    HOT_POOL_MAX_V4 = 2e3,
    HOT_POOL_MAX_V48 = 1e3,
    HOT_POOL_MAX_V64 = 2e3,
    HOT_POOL_DEFAULT_LIMIT = 0,
    RESERVED_PATHS = new Set(["admin", "login", "logout", "sub", "robots.txt",
        "version", "api", "cidr", "cidr4", "cidr6", "cidr48", "cidr64",
        "perm4", "perm4.txt", "perm48", "perm48.txt", "perm64",
        "perm64.txt", "pool4", "pool48", "pool64", "outbounds",
        "favicon.ico"
    ]),
    VERSION_COLLECT_WINDOW_MS = 6e4;
let versionCollectAt = 0;
const OUTBOUND_POOL_KV_KEY = "outbound_pool_v1",
    DEFAULT_VPNGATE_URL =
    "https://raw.githubusercontent.com/svg8bit/vpngate-pool/refs/heads/main/servers.csv",
    FALLBACK_VPNGATE_URL = "https://www.vpngate.net/api/iphone/",
    SSTP_SYNC_WINDOW_MS = 18e5,
    DEFAULT_SSTP_COUNTRIES = ["JP", "KR", "US"],
    SSTP_PROBE_LIMIT_DEFAULT = 20,
    SSTP_PROBE_CONCURRENCY = 5,
    SSTP_PROBE_TIMEOUT_MS = 3e3,
    OUTBOUNDS_MEM_TTL_MS = 3e5;
let sstpSyncAt = 0,
    outboundsMemCache = {
        data: null,
        at: 0
    };

function utf8ToBase64(e) {
    var t = (new TextEncoder).encode(e),
        a = [];
    for (let e = 0; e < t.byteLength; e += 32768) a.push(String.fromCharCode(...
        t.subarray(e, e + 32768)));
    return btoa(a.join(""))
}

function escapeHtml(e) {
    return null == e ? "" : String(e).replace(/&/g, "&amp;").replace(/</g,
        "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g,
        "&#39;")
}
async function getSubsList(e) {
    e = e.KV || e.kv;
    if (!e) return [{
        id: "default",
        name: "默认主配置",
        path: "sub"
    }];
    let t = null;
    try {
        t = await e.get("subs_list.json", {
            type: "json"
        })
    } catch (e) {}
    if (!Array.isArray(t) || 0 === t.length) {
        t = [{
            id: "default",
            name: "默认主配置",
            path: "sub"
        }];
        try {
            await e.put("subs_list.json", JSON.stringify(t))
        } catch (e) {}
    }
    return t
}

function getSubKVKeys(e) {
    var t = !e || "default" === e;
    return {
        configKey: t ? "config.json" : e + ":config.json",
        addKey: t ? "ADD.txt" : e + ":ADD.txt"
    }
}

function toSafeSubId(e, t = "sub") {
    e = (e || "").trim().replace(/[:/?#&%\\\s]+/g, "-").replace(/^-+|-+$/g, "")
        .slice(0, 40) || (t || "").trim().replace(/[:/?#&%\\\s]+/g, "-");
    return e && "default" !== e.toLowerCase() ? e : "cfg_" + (t || Math.random()
        .toString(36).slice(2, 6))
}

function findSubByQuery(e, t) {
    if (!t) return null;
    const a = t.toLowerCase();
    return e.find(e => e.id === t || e.id.toLowerCase() === a || e.path
        .toLowerCase() === a || Array.isArray(e.aliases) && e.aliases.some(
            e => e === t || e.toLowerCase() === a)) || null
}

function isIPv4(e) {
    return !(!e || "string" != typeof e) && 4 === (e = e.split(".")).length && e
        .every(e => {
            var t = Number(e);
            return !isNaN(t) && 0 <= t && t <= 255 && String(t) === e
        })
}

function isPublicIPv4(e) {
    var t, a;
    return !(!isIPv4(e) || ([e, t, a] = e.split(".").map(Number), 0 === e) ||
        10 === e || 127 === e || 224 <= e || 100 === e && 64 <= t && t <=
        127 || 169 === e && 254 === t || 172 === e && 16 <= t && t <= 31 ||
        192 === e && (168 === t || 0 === t && (0 === a || 2 === a)) ||
        198 === e && (18 === t || 19 === t || 51 === t && 100 === a) ||
        203 === e && 0 === t && 113 === a)
}

function toIPv4Subnet24(e) {
    e = e.split(".");
    return `${e[0]}.${e[1]}.${e[2]}.0/24`
}

function formatIPv6Prefix(e, t, a) {
    let r = t;
    for (; 1 < r && "0" === e[r - 1];) r--;
    return e.slice(0, r).join(":") + "::/" + a
}

function parseIPv6(e) {
    if (!e || "string" != typeof e) return null;
    e = e.replace(/^\[|\]$/g, "").trim().toLowerCase();
    if (!e.includes(":")) return null;
    var t = e.split("::");
    if (2 < t.length) return null;
    var a = t[0] ? t[0].split(":") : [],
        r = 2 === t.length && t[1] ? t[1].split(":") : [],
        n = e => /^[0-9a-f]{1,4}$/.test(e);
    if (!a.every(n) || !r.every(n)) return null;
    let s;
    if (2 === t.length) {
        n = 8 - (a.length + r.length);
        if (n < 1) return null;
        s = [...a, ...Array(n).fill("0"), ...r]
    } else {
        if (8 !== a.length) return null;
        s = a
    }
    t = s.map(e => parseInt(e, 16));
    return t.every(e => 0 === e) || t.slice(0, 7).every(e => 0 === e) && 1 ===
        t[7] || t.slice(0, 5).every(e => 0 === e) && 65535 === t[5] && !
        isPublicIPv4(`${t[6]>>8&255}.${255&t[6]}.${t[7]>>8&255}.` + (255 & t[
            7])) || 65152 == (65472 & t[0]) || 64512 == (65024 & t[0]) ||
        65280 == (65280 & t[0]) || 8193 === t[0] && 3512 === t[1] || 256 === t[
            0] && 0 === t[1] && 0 === t[2] && 0 === t[3] ? null : {
            ip: e,
            cidr48: formatIPv6Prefix(n = s.map(e => e.replace(/^0+/, "") ||
                "0"), 3, 48),
            cidr64: formatIPv6Prefix(n, 4, 64)
        }
}

function parseItemToAddr(e) {
    var t;
    return !e || "string" != typeof e || !(e = e.trim()) || e.startsWith("#") ||
        e.startsWith("//") || e.includes("://") ? null : (e = e.split("#")[0]
            .trim()).startsWith("[") ? -1 !== (t = e.indexOf("]")) ? e.slice(1,
            t).trim() : e : 1 === (e.match(/:/g) || []).length ? e.split(":")[0]
        .trim() : e
}

function extractIPsAndCIDRs(e = []) {
    var t = new Set,
        a = new Set,
        r = new Map,
        n = new Map,
        s = new Map,
        i = (e, t, a) => {
            let r = e.get(t);
            r || (r = new Set, e.set(t, r)), r.add(a)
        };
    for (const p of e) {
        var o = parseItemToAddr(p);
        o && (isPublicIPv4(o) ? (t.add(o), i(r, toIPv4Subnet24(o), o)) : (o =
            parseIPv6(o)) && (a.add(o.ip), i(n, o.cidr48, o.ip), i(s, o
            .cidr64, o.ip)))
    }
    var e = e => {
            var t, a, r = {};
            for ([t, a] of e) r[t] = [...a];
            return r
        },
        l = e(r),
        c = e(n),
        e = e(s);
    return {
        ip4: [...t],
        ip6: [...a],
        cidr4: Object.keys(l),
        cidr48: Object.keys(c),
        cidr64: Object.keys(e),
        cidr4Map: l,
        cidr48Map: c,
        cidr64Map: e
    }
}
const CIDR_POLICY = {
    v4: {
        maxCapacity: HOT_POOL_MAX_V4,
        defaultLimit: HOT_POOL_DEFAULT_LIMIT,
        maxIps: 100,
        strengthK: 20
    },
    v6_48: {
        maxCapacity: HOT_POOL_MAX_V48,
        defaultLimit: HOT_POOL_DEFAULT_LIMIT,
        maxIps: 50,
        strengthK: 30
    },
    v6_64: {
        maxCapacity: HOT_POOL_MAX_V64,
        defaultLimit: HOT_POOL_DEFAULT_LIMIT,
        maxIps: 50,
        strengthK: 3
    },
    sandboxMs: 864e5,
    ttlMs: 6048e5,
    halfLifeDays: 3,
    roundMs: 144e5,
    strengthK: 25,
    persistWeight: .6,
    breadthWeight: .4,
    tenureDays: 7,
    tenureBonus: .07
};

function tzOffsetOf(e) {
    e = e?.TZ_OFFSET, e = null == e || "" === e ? 8 : Number(e);
    return Number.isFinite(e) ? Math.max(-12, Math.min(14, e)) : 8
}

function formatStamp(e, t = 8) {
    var e = new Date(e + 36e5 * t),
        a = e => String(e).padStart(2, "0"),
        r = Math.abs(t);
    return `${e.getUTCFullYear()}-${a(e.getUTCMonth()+1)}-` + a(e
    .getUTCDate()) + `T${a(e.getUTCHours())}:${a(e.getUTCMinutes())}:` + a(e
            .getUTCSeconds()) + (t < 0 ? "-" : "+") + a(Math.floor(r)) + ":" +
        a(Math.round(r % 1 * 60))
}

function formatDurationCN(e) {
    if (!Number.isFinite(e) || e < 0) return "-";
    e = Math.floor(e / 6e4);
    if (e < 1) return "刚刚";
    var t = Math.floor(e / 1440),
        a = Math.floor(e % 1440 / 60);
    let r = "";
    return t && (r += t + "天"), (t || a) && (r += a + "时"), r += e % 60 + "分"
}

function formatBeijingTimeTag(e = Date.now()) {
    e = new Date(e + 288e5);
    return `[${e.getUTCMonth()+1}月${e.getUTCDate()}日${e.getUTCHours()}时]`
}

function resolveRoundMs(e) {
    var e = e?.CIDR_ROUND_MS;
    return null != e && "" !== e && (e = Number(e), Number.isFinite(e)) &&
        6e4 <= e ? e : CIDR_POLICY.roundMs
}

function normalizeCidrStamps(e, t) {
    if (!e || "object" != typeof e) return {
        dict: {},
        changed: !1
    };
    let a = !1;
    for (const c of Object.values(e))
        if (c && "object" == typeof c && ("string" == typeof c.first_seen && c
                .first_seen.endsWith("Z") || "string" == typeof c.last_seen && c
                .last_seen.endsWith("Z"))) {
            a = !0;
            break
        } if (!a) return {
        dict: e,
        changed: !1
    };
    let r = !1;
    var n, s, i = {};
    for ([n, s] of Object.entries(e))
        if (s && "object" == typeof s)
            if ("string" == typeof s.first_seen && s.first_seen.endsWith("Z") ||
                "string" == typeof s.last_seen && s.last_seen.endsWith("Z")) {
                var o = {
                    ...s
                };
                for (const p of ["first_seen", "last_seen"]) {
                    var l = o[p];
                    "string" == typeof l && l.endsWith("Z") && (l = Date.parse(
                        l), Number.isFinite(l)) && (o[p] = formatStamp(l,
                        t), r = !0)
                }
                i[n] = o
            } else i[n] = s;
    else i[n] = s;
    return {
        dict: i,
        changed: r
    }
}

function calcCidrDynamicScore(e, t, a = CIDR_POLICY.roundMs, r = CIDR_POLICY
    .strengthK) {
    var n = CIDR_POLICY,
        s = Date.parse(e?.last_seen || e?.first_seen || "") || t,
        i = Date.parse(e?.first_seen || "") || s,
        s = Math.max(0, (t - s) / 864e5),
        t = Math.max(0, t - i),
        i = t / 864e5,
        t = Math.max(1, Math.floor(t / a) + 1),
        a = e?.unique_ips || (Array.isArray(e?.all_ips) ? e.all_ips.length :
        1) || 1,
        e = Math.max(1, e?.hits || 1),
        e = (Math.min(e, t) + 1) / (t + 2),
        t = 1 - Math.exp(-a / r),
        a = Math.pow(.5, s / n.halfLifeDays),
        r = 1 + Math.min(i, n.tenureDays) / n.tenureDays * n.tenureBonus;
    return 100 * (n.persistWeight * e + n.breadthWeight * t) * a * r
}

function pruneAndRankCidrEntries(e, t, a = 1 / 0, r = CIDR_POLICY.roundMs, n =
    CIDR_POLICY.strengthK) {
    var s, i, o, l, c = [];
    let p = 0;
    for ([s, i] of Object.entries(e || {})) i ? (l = Date.parse(i.last_seen || i
            .first_seen || "") || t, o = Math.max(1, i.hits || 1), t - l >
        CIDR_POLICY.ttlMs || o <= 1 && t - l > CIDR_POLICY.sandboxMs ? p++ :
        (o = o <= 1 && t - l <= CIDR_POLICY.sandboxMs, l =
            calcCidrDynamicScore(i, t, r, n), c.push({
                cidr: s,
                info: i,
                score: l,
                isProtected: o
            }))) : p++;
    return a < c.length && (c.sort((e, t) => e.isProtected !== t.isProtected ? e
            .isProtected ? -1 : 1 : t.score - e.score), p += c.length - a, c
        .length = a), c.sort((e, t) => t.score - e.score), {
        entries: c.map(e => [e.cidr, e.info]),
        pruned: 0 < p
    }
}

function mergeCidrDict(e, t, a, r, n, s, i, o = null, l = CIDR_POLICY.roundMs,
    c = CIDR_POLICY.strengthK) {
    let p = !1;
    for (var [d, u] of Object.entries(t || {})) {
        var h, f, m, g, b, y;
        a(d.split("/")[0]) && (h = e[d], f = new Set([...Array.isArray(h
                ?.all_ips) ? h.all_ips : [], ...Array.isArray(h
                ?.sample_ips) ? h.sample_ips : [], ...u || []]), g = h && h
            .unique_ips || 0, y = h && Date.parse(h.last_seen || "") || 0,
            u = !o || (u || []).some(e => o.has(e)), h ? (b = Date.parse(h
                    .first_seen || "") || y || i, b = Math.max(1, Math
                    .floor(Math.max(0, i - b) / l) + 1), m = Math.max(1,
                    Math.min(h.hits || 1, b)), g = f.size > g, u = u && l <=
                i - y, y = (h.hits || 1) > b, (g || u || y) && (b = [...f]
                    .slice(0, r), e[d] = {
                        hits: m + (u ? 1 : 0),
                        unique_ips: b.length,
                        sample_ips: b.slice(0, 5),
                        all_ips: b,
                        first_seen: h.first_seen || s,
                        last_seen: !u && !g && h.last_seen || s
                    }, p = !0)) : (y = [...f].slice(0, r), e[d] = {
                hits: 1,
                unique_ips: y.length,
                sample_ips: y.slice(0, 5),
                all_ips: y,
                first_seen: s,
                last_seen: s
            }, p = !0))
    }
    t = pruneAndRankCidrEntries(e, i, n, l, c);
    return t.pruned && (p = !0), {
        dict: Object.fromEntries(t.entries),
        changed: p
    }
}
const FLUSH_WINDOW_MS = 500,
    FLUSH_MAX_ROUNDS = 5;

function resolveFlushDelay(e, t = FLUSH_WINDOW_MS) {
    return null == e || "" === e ? t : Math.max(0, Number(e) || 0)
}

function scheduleWindowFlush(e, t, a) {
    if (e.promise) return e.promise;
    let r = null;
    return r = (async () => {
        for (let e = 0; e < FLUSH_MAX_ROUNDS; e++) {
            0 < t && await new Promise(e => setTimeout(e, t));
            let e = !1;
            try {
                e = await a()
            } catch (e) {}
            if (!e) break
        }
        e.promise === r && (e.promise = null)
    })(), e.promise = r
}
async function flushGlobalCIDRs(r, n = {}, s = {}, i = {}, o = null) {
    var l = r?.KV || r?.kv;
    if (l) {
        var c = (new Date).getTime(),
            p = formatStamp(c, tzOffsetOf(r)),
            r = resolveRoundMs(r);
        if (0 < Object.keys(n || {}).length) {
            let e = {};
            try {
                e = await l.get("global_cidr4.json", {
                    type: "json"
                }) || {}
            } catch (e) {}
            n = mergeCidrDict(e, n, isPublicIPv4, CIDR_POLICY.v4.maxIps,
                CIDR_POLICY.v4.maxCapacity, p, c, o, r, CIDR_POLICY.v4
                .strengthK);
            if (n.changed) try {
                await l.put("global_cidr4.json", JSON.stringify(n.dict))
            } catch (e) {}
        }
        if (0 < Object.keys(i || {}).length || 0 < Object.keys(s || {})
            .length) {
            let e = {};
            try {
                e = await l.get("global_cidr6.json", {
                    type: "json"
                }) || {}
            } catch (e) {}
            let t = e.v48 || {},
                a = e.v64 || {};
            !e.v48 && !e.v64 && 0 < Object.keys(e).length && (Object.keys(
                e)[0].includes("/48") ? t = e : a = e);
            n = mergeCidrDict(t, i, e => Boolean(parseIPv6(e)), CIDR_POLICY
                .v6_48.maxIps, CIDR_POLICY.v6_48.maxCapacity, p, c, o,
                r, CIDR_POLICY.v6_48.strengthK), i = mergeCidrDict(a, s,
                e => Boolean(parseIPv6(e)), CIDR_POLICY.v6_64.maxIps,
                CIDR_POLICY.v6_64.maxCapacity, p, c, o, r, CIDR_POLICY
                .v6_64.strengthK);
            if (n.changed || i.changed) try {
                await l.put("global_cidr6.json", JSON.stringify({
                    updated_at: p,
                    v48: n.dict,
                    v64: i.dict
                }))
            } catch (e) {}
        }
    }
}
const hotBuffer = {
        c4: {},
        c48: {},
        c64: {},
        fresh: new Set
    },
    hotWindow = {
        promise: null
    };

function mergeIntoHotBuffer(e, t, a) {
    for (var [r, n] of Object.entries(t || {})) {
        var s = new Set(e[r] || []);
        for (const i of n || []) {
            if (s.size >= a) break;
            s.add(i)
        }
        e[r] = [...s]
    }
}

function recordGlobalCIDRs(n, e = {}, t = {}, a = {}, r = null) {
    if (!(n?.KV || n?.kv)) return Promise.resolve();
    var s = e => Boolean(e) && "object" == typeof e && 0 < Object.keys(e)
    .length;
    if (!s(e) && !s(t) && !s(a)) return Promise.resolve();
    if (mergeIntoHotBuffer(hotBuffer.c4, e, CIDR_POLICY.v4.maxIps),
        mergeIntoHotBuffer(hotBuffer.c48, a, CIDR_POLICY.v6_48.maxIps),
        mergeIntoHotBuffer(hotBuffer.c64, t, CIDR_POLICY.v6_64.maxIps), r)
        for (const i of r) hotBuffer.fresh.add(i);
    else
        for (const o of [e, t, a])
            for (const l of Object.values(o || {}))
                for (const c of l || []) hotBuffer.fresh.add(c);
    return scheduleWindowFlush(hotWindow, resolveFlushDelay(n?.CIDR_FLUSH_MS),
        async () => {
            var e = hotBuffer.c4,
                t = hotBuffer.c48,
                a = hotBuffer.c64,
                r = hotBuffer.fresh;
            return hotBuffer.c4 = {}, hotBuffer.c48 = {}, hotBuffer
                .c64 = {}, hotBuffer.fresh = new Set, !!(Object.keys(e)
                    .length || Object.keys(t).length || Object.keys(a)
                    .length) && (await flushGlobalCIDRs(n, e, a, t, r),
                    !0)
        })
}
async function getGlobalCIDRsSorted(t, a = "4", e = "", r = null) {
    var n = t?.KV || t?.kv,
        s = tzOffsetOf(t),
        t = resolveRoundMs(t),
        i = (new Date).getTime(),
        o = formatStamp(i, s);
    if ("4" === a) {
        let e = {};
        if (n) try {
            e = await n.get("global_cidr4.json", {
                type: "json"
            }) || {}
        } catch (e) {}
        var a = normalizeCidrStamps(e, s),
            l = pruneAndRankCidrEntries(a.dict, i, CIDR_POLICY.v4
                .maxCapacity, t, CIDR_POLICY.v4.strengthK);
        return (l.pruned || a.changed) && n && (a = n.put(
                "global_cidr4.json", JSON.stringify(Object.fromEntries(l
                    .entries))).catch(() => {}), r?.waitUntil) && r
            .waitUntil(a), {
                sortedEntries: l.entries,
                cidrs: l.entries.map(e => e[0]),
                prefix: "/24",
                version: "ipv4",
                defaultLimit: CIDR_POLICY.v4.defaultLimit,
                strengthK: CIDR_POLICY.v4.strengthK
            }
    }
    let c = {};
    if (n) try {
        c = await n.get("global_cidr6.json", {
            type: "json"
        }) || {}
    } catch (e) {}
    let p = c.v48 || {},
        d = c.v64 || {};
    !c.v48 && !c.v64 && 0 < Object.keys(c).length && (Object.keys(c)[0]
        .includes("/48") ? p = c : d = c);
    a = normalizeCidrStamps(p, s), l = normalizeCidrStamps(d, s), s =
        pruneAndRankCidrEntries(a.dict, i, CIDR_POLICY.v6_48.maxCapacity,
        t), i = pruneAndRankCidrEntries(l.dict, i, CIDR_POLICY.v6_64
            .maxCapacity, t), (s.pruned || i.pruned || a.changed || l
            .changed) && n && (t = n.put("global_cidr6.json", JSON
            .stringify({
                updated_at: o,
                v48: Object.fromEntries(s.entries),
                v64: Object.fromEntries(i.entries)
            })).catch(() => {}), r?.waitUntil) && r.waitUntil(t), a =
        "48" === e || "/48" === e, l = (a ? s : i).entries;
    return {
        sortedEntries: l,
        cidrs: l.map(e => e[0]),
        prefix: a ? "/48" : "/64",
        version: "ipv6",
        defaultLimit: (a ? CIDR_POLICY.v6_48 : CIDR_POLICY.v6_64)
            .defaultLimit,
        sorted48: s.entries,
        sorted64: i.entries
    }
}
const PERM_V4_KEY = "perm4.txt",
    PERM_V48_KEY = "perm48.txt",
    PERM_V64_PREFIX = "perm64-",
    PERM64_KNOWN_GROUPS = ["2400", "2606", "2803", "2405", "2a06", "2c0f"],
    PERM_POLICY = {
        maxLines: 2e4,
        exportConcurrency: 6
    };

function permV64Key(e) {
    return "" + PERM_V64_PREFIX + e + ".txt"
}
async function mergePermKey(e, t, a) {
    try {
        var r = await e.get(t) || "",
            n = new Set(r ? r.split("\n").map(e => e.trim()).filter(
                Boolean) : []),
            s = n.size;
        for (const o of a || []) {
            var i = String(o || "").trim();
            if (i && !n.has(i)) {
                if (n.size >= PERM_POLICY.maxLines) break;
                n.add(i)
            }
        }
        return n.size === s ? 0 : (await e.put(t, [...n].join("\n")), n
            .size - s)
    } catch (e) {
        return 0
    }
}
const permBuffer = new Map,
    permWindow = {
        promise: null
    };

function enqueuePermLines(e, t) {
    permBuffer.has(e) || permBuffer.set(e, new Set);
    var a = permBuffer.get(e);
    for (const n of t || []) {
        var r = String(n || "").trim();
        r && a.add(r)
    }
}
async function flushPermBuffer(a) {
    var e;
    permBuffer.size && (e = [...permBuffer.entries()], permBuffer.clear(),
        await Promise.all(e.map(([e, t]) => mergePermKey(a, e, [...t])))
        )
}

function schedulePermFlush(e, t) {
    return scheduleWindowFlush(permWindow, resolveFlushDelay(e?.PERM_FLUSH_MS),
        async () => !!permBuffer.size && (await flushPermBuffer(t), 0 <
            permBuffer.size))
}

function recordPermCIDRs(e, t = {}) {
    var a = e?.KV || e?.kv;
    if (!a || !t) return Promise.resolve();
    let r = 0;
    var n = (e, t) => {
        t && t.length && (enqueuePermLines(e, t), r += t.length)
    };
    n(PERM_V4_KEY, Object.keys(t.cidr4Map || {})), n(PERM_V48_KEY, Object.keys(t
        .cidr48Map || {}));
    for (const i of Object.keys(t.cidr64Map || {})) {
        var s = String(i).split(":")[0].toLowerCase();
        s && n(permV64Key(s), [i])
    }
    return r ? schedulePermFlush(e, a) : Promise.resolve()
}
async function readPermV64Keys(e) {
    var t = [];
    let a;
    do {
        var r = await e.list({
            prefix: PERM_V64_PREFIX,
            cursor: a
        });
        for (const n of r.keys || []) n && "string" == typeof n.name && n
            .name.endsWith(".txt") && t.push(n.name);
        a = r.list_complete ? null : r.cursor
    } while (a);
    return t.sort()
}
async function readPermV64All(t, e = !1) {
    var a = e ? await readPermV64Keys(t) : PERM64_KNOWN_GROUPS.map(
        permV64Key);
    if (!a.length) return "";
    var r = [];
    for (let e = 0; e < a.length; e += PERM_POLICY.exportConcurrency) {
        var n = a.slice(e, e + PERM_POLICY.exportConcurrency);
        r.push(...await Promise.all(n.map(e => t.get(e).catch(() => ""))))
    }
    return r.filter(Boolean).map(e => e.trim()).filter(Boolean).join("\n")
}
async function verifyPoolAccess(e, t, a, r, n, s) {
    if (a) return !0;
    const i = (t.searchParams.get("token") || t.searchParams.get("key") ||
        "").trim();
    return !!i && (!(!s || i !== s) || !(!e.TOKEN || i !== e.TOKEN) || i ===
        await MD5MD5(r + n) || (await getSubsList(e)).some(e => e
            .token && e.token === i))
}

function toSummaryTop(e, t = 15) {
    return e.slice(0, t).map(([e, t]) => ({
        cidr: e,
        hits: t?.hits || t?.unique_ips || 1
    }))
}
const SOURCE_TAG_SEP = "",
    OVERRIDE_SEP = "";

function parseNoteWithOverrides(e = "") {
    var e = String(e || "").trim(),
        t = e.indexOf("?");
    if (-1 === t) return {
        tag: e,
        ov: {}
    };
    var a = e.slice(0, t).trim(),
        r = {};
    let n = !1;
    for (const o of e.slice(t + 1).split("&")) {
        var s, i = o.indexOf("="); - 1 !== i && (s = o.slice(0, i).trim()
            .toLowerCase(), void 0 !== (i = "1" === (i = o.slice(i + 1)
                    .trim().toLowerCase()) || "true" === i || "0" !== i &&
                "false" !== i && void 0)) && ("time" === s || "ts" === s ||
            "timestamp" === s ? (r.time = i, n = !0) : "alias" === s ||
            "meta" === s || "src" === s ? (r.alias = i, n = !0) :
            "iptype" === s || "ipmeta" === s || "type" === s ? (r.iptype =
                i, n = !0) : "strip" !== s && "strip_alias" !== s || (r
                .strip = i, n = !0))
    }
    return n ? {
        tag: a,
        ov: r
    } : {
        tag: e,
        ov: {}
    }
}

function encodeOverrideMeta(e) {
    return e && Object.keys(e).length ? OVERRIDE_SEP + JSON.stringify(e) : ""
}

function decodeOverrideMeta(e = "") {
    var t = e.indexOf(OVERRIDE_SEP);
    if (-1 === t) return {
        clean: e,
        ov: {}
    };
    let a = {};
    try {
        a = JSON.parse(e.slice(t + 1)) || {}
    } catch (e) {}
    return {
        clean: e.slice(0, t),
        ov: a
    }
}

function attachSourceTag(e, t, a = !1, r = null) {
    var n = e.indexOf("#"),
        s = -1 === n ? e : e.slice(0, n),
        n = -1 === n ? "" : e.slice(n + 1).trim(),
        i = encodeOverrideMeta(r);
    return a ? s + "#" + n + SOURCE_TAG_SEP + (t || "") + i : t || i ? s + "#" +
        (t && !1 !== r?.alias ? n ? n + ` [${t}]` : `[${t}]` : n) + i : e
}

function getIpTypeTag(e) {
    e = (e || "").replace(/^\[|\]$/g, "").trim();
    return e.includes(":") ? "ipv6" : isIPv4(e) ? "ipv4" : "domain"
}

function dedupeIpItems(e) {
    var t = new Set,
        a = [];
    for (const n of e) {
        var r = n.split("#")[0].trim().toLowerCase();
        r && !t.has(r) && (t.add(r), a.push(n))
    }
    return a
}
async function fetchAllBestIPs(e, t, a, r, n, s = {}) {
    var i, o, l, t = getSubKVKeys(t)["addKey"],
        c = !1 !== s.allowRandom,
        s = s.ctx || null,
        t = e.KV ? await e.KV.get(t) : "",
        c = c && a?.优选订阅生成?.本地IP库?.随机IP && !t ? (await generateRandomIPs(r,
            a.优选订阅生成.本地IP库.随机数量, a.优选订阅生成.本地IP库.指定端口))[0] :
        await parseLinesToArray(t),
        r = !1 !== a?.优选订阅生成?.追加源别名,
        p = [],
        d = [];
    for (const v of c) /^(sub|https?):\/\//i.test(v) ? p.push(v) : v
        .includes("://") || (i = (i = -1 < (o = v.indexOf("#")) ? v.slice(0,
                o) : v).includes("*") ? replaceWildcardChars(i) : i, -1 <
            o ? ({
                tag: o,
                ov: l
            } = parseNoteWithOverrides(v.slice(o + 1)), d.push(i + "#" +
                o + encodeOverrideMeta(l))) : d.push(i));
    let u = [...d];
    var h = new Set;
    for (const S of d) {
        var f = parseItemToAddr(S);
        f && h.add(f)
    }
    let m = !1;
    if (0 < p.length) try {
        var [g, , , b, y] = await fetchBestIpApi(p, "443", n, r, e, s);
        if (0 < g.length && (u = u.concat(g)), b)
            for (const T of b) h.add(T);
        m = Boolean(y)
    } catch (e) {}
    return {
        list: dedupeIpItems(u),
        fresh: h,
        apiChanged: m,
        hasLocal: 0 < d.length
    }
}

function toUint8Array(e) {
    return e instanceof Uint8Array ? e : e instanceof ArrayBuffer ?
        new Uint8Array(e) : ArrayBuffer.isView(e) ? new Uint8Array(e.buffer, e
            .byteOffset, e.byteLength) : new Uint8Array(e || 0)
}
const TLS_VERSION_10 = 769,
    TLS_VERSION_12 = 771,
    TLS_VERSION_13 = 772,
    CONTENT_TYPE_CHANGE_CIPHER_SPEC = 20,
    CONTENT_TYPE_ALERT = 21,
    CONTENT_TYPE_HANDSHAKE = 22,
    CONTENT_TYPE_APPLICATION_DATA = 23,
    HANDSHAKE_TYPE_CLIENT_HELLO = 1,
    HANDSHAKE_TYPE_SERVER_HELLO = 2,
    HANDSHAKE_TYPE_NEW_SESSION_TICKET = 4,
    HANDSHAKE_TYPE_ENCRYPTED_EXTENSIONS = 8,
    HANDSHAKE_TYPE_CERTIFICATE = 11,
    HANDSHAKE_TYPE_SERVER_KEY_EXCHANGE = 12,
    HANDSHAKE_TYPE_CERTIFICATE_REQUEST = 13,
    HANDSHAKE_TYPE_SERVER_HELLO_DONE = 14,
    HANDSHAKE_TYPE_CERTIFICATE_VERIFY = 15,
    HANDSHAKE_TYPE_CLIENT_KEY_EXCHANGE = 16,
    HANDSHAKE_TYPE_FINISHED = 20,
    HANDSHAKE_TYPE_KEY_UPDATE = 24,
    EXT_SERVER_NAME = 0,
    EXT_SUPPORTED_GROUPS = 10,
    EXT_EC_POINT_FORMATS = 11,
    EXT_SIGNATURE_ALGORITHMS = 13,
    EXT_APPLICATION_LAYER_PROTOCOL_NEGOTIATION = 16,
    EXT_SUPPORTED_VERSIONS = 43,
    EXT_PSK_KEY_EXCHANGE_MODES = 45,
    EXT_KEY_SHARE = 51,
    ALERT_CLOSE_NOTIFY = 0,
    ALERT_LEVEL_WARNING = 1,
    ALERT_UNRECOGNIZED_NAME = 112,
    shouldIgnoreTlsAlert = e => e?. [0] === ALERT_LEVEL_WARNING && e?. [1] ===
    ALERT_UNRECOGNIZED_NAME,
    textEncoder = new TextEncoder,
    textDecoder = new TextDecoder,
    EMPTY_BYTES = new Uint8Array(0),
    CIPHER_SUITES_BY_ID = new Map([
        [4865, {
            id: 4865,
            keyLen: 16,
            ivLen: 12,
            hash: "SHA-256",
            tls13: !0
        }],
        [4866, {
            id: 4866,
            keyLen: 32,
            ivLen: 12,
            hash: "SHA-384",
            tls13: !0
        }],
        [4867, {
            id: 4867,
            keyLen: 32,
            ivLen: 12,
            hash: "SHA-256",
            tls13: !0,
            chacha: !0
        }],
        [49199, {
            id: 49199,
            keyLen: 16,
            ivLen: 4,
            hash: "SHA-256",
            kex: "ECDHE"
        }],
        [49200, {
            id: 49200,
            keyLen: 32,
            ivLen: 4,
            hash: "SHA-384",
            kex: "ECDHE"
        }],
        [52392, {
            id: 52392,
            keyLen: 32,
            ivLen: 12,
            hash: "SHA-256",
            kex: "ECDHE",
            chacha: !0
        }],
        [49195, {
            id: 49195,
            keyLen: 16,
            ivLen: 4,
            hash: "SHA-256",
            kex: "ECDHE"
        }],
        [49196, {
            id: 49196,
            keyLen: 32,
            ivLen: 4,
            hash: "SHA-384",
            kex: "ECDHE"
        }],
        [52393, {
            id: 52393,
            keyLen: 32,
            ivLen: 12,
            hash: "SHA-256",
            kex: "ECDHE",
            chacha: !0
        }]
    ]),
    GROUPS_BY_ID = new Map([
        [29, "X25519"],
        [23, "P-256"]
    ]),
    SUPPORTED_SIGNATURE_ALGORITHMS = [2052, 2053, 2054, 1025, 1281, 1537, 1027,
        1283, 1539
    ],
    tlsBytes = (...e) => {
        const t = e => e.flatMap(e => e instanceof Uint8Array ? [...e] : Array
            .isArray(e) ? t(e) : "number" == typeof e ? [e] : []);
        return new Uint8Array(t(e))
    },
    uint16be = e => [e >> 8 & 255, 255 & e],
    readUint16 = (e, t) => e[t] << 8 | e[t + 1],
    readUint24 = (e, t) => e[t] << 16 | e[t + 1] << 8 | e[t + 2],
    concatBytes = (...e) => {
        var e = e.filter(e => e && 0 < e.length),
            t = e.reduce((e, t) => e + t.length, 0),
            a = new Uint8Array(t);
        let r = 0;
        for (const n of e) a.set(n, r), r += n.length;
        return a
    },
    randomBytes = e => crypto.getRandomValues(new Uint8Array(e)),
    constantTimeEqual = (t, a) => {
        if (!t || !a || t.length !== a.length) return !1;
        let r = 0;
        for (let e = 0; e < t.length; e++) r |= t[e] ^ a[e];
        return 0 === r
    },
    hashByteLength = e => "SHA-512" === e ? 64 : "SHA-384" === e ? 48 : 32;
async function hmac(e, t, a) {
    t = await crypto.subtle.importKey("raw", t, {
        name: "HMAC",
        hash: e
    }, !1, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", t, a))
}
async function digestBytes(e, t) {
    return new Uint8Array(await crypto.subtle.digest(e, t))
}
async function tls12Prf(e, t, a, r, n = "SHA-256") {
    var s = concatBytes(textEncoder.encode(t), a);
    let i = new Uint8Array(0),
        o = s;
    for (; i.length < r;) {
        o = await hmac(n, e, o);
        var l = await hmac(n, e, concatBytes(o, s));
        i = concatBytes(i, l)
    }
    return i.slice(0, r)
}
async function hkdfExtract(e, t, a) {
    return hmac(e, t = t && t.length ? t : new Uint8Array(hashByteLength(
        e)), a)
}
async function hkdfExpandLabel(e, t, a, r, n) {
    a = textEncoder.encode("tls13 " + a);
    return async function(t, a, r, e) {
        var n = hashByteLength(t),
            s = Math.ceil(e / n);
        let i = new Uint8Array(0),
            o = new Uint8Array(0);
        for (let e = 1; e <= s; e++) o = await hmac(t, a,
            concatBytes(o, r, [e])), i = concatBytes(i, o);
        return i.slice(0, e)
    }(e, t, tlsBytes(uint16be(n), a.length, a, r.length, r), n)
}
async function generateKeyShare(e = "P-256") {
    var e = await crypto.subtle.generateKey("X25519" === e ? {
            name: "X25519"
        } : {
            name: "ECDH",
            namedCurve: e
        }, !0, ["deriveBits"]),
        t = await crypto.subtle.exportKey("raw", e.publicKey);
    return {
        keyPair: e,
        publicKeyRaw: new Uint8Array(t)
    }
}
async function deriveSharedSecret(e, t, a = "P-256") {
    var r = "X25519" === a ? {
            name: "X25519"
        } : {
            name: "ECDH",
            namedCurve: a
        },
        t = await crypto.subtle.importKey("raw", t, r, !1, []);
    return new Uint8Array(await crypto.subtle.deriveBits({
        name: r.name,
        public: t
    }, e, "P-384" === a ? 384 : "P-521" === a ? 528 : 256))
}
async function importAesGcmKey(e, t) {
    return crypto.subtle.importKey("raw", e, {
        name: "AES-GCM"
    }, !1, t)
}
async function aesGcmEncryptWithKey(e, t, a, r) {
    return new Uint8Array(await crypto.subtle.encrypt({
        name: "AES-GCM",
        iv: t,
        additionalData: r,
        tagLength: 128
    }, e, a))
}
async function aesGcmDecryptWithKey(e, t, a, r) {
    return new Uint8Array(await crypto.subtle.decrypt({
        name: "AES-GCM",
        iv: t,
        additionalData: r,
        tagLength: 128
    }, e, a))
}

function rotateLeft32(e, t) {
    return (e << t | e >>> 32 - t) >>> 0
}

function chachaQuarterRound(e, t, a, r, n) {
    e[t] = e[t] + e[a] >>> 0, e[n] = rotateLeft32(e[n] ^ e[t], 16), e[r] = e[
        r] + e[n] >>> 0, e[a] = rotateLeft32(e[a] ^ e[r], 12), e[t] = e[t] + e[
            a] >>> 0, e[n] = rotateLeft32(e[n] ^ e[t], 8), e[r] = e[r] + e[
        n] >>> 0, e[a] = rotateLeft32(e[a] ^ e[r], 7)
}

function chacha20Block(e, t, a) {
    var r = new Uint32Array(16),
        n = (r[0] = 1634760805, r[1] = 857760878, r[2] = 2036477234, r[3] =
            1797285236, new DataView(e.buffer, e.byteOffset, e.byteLength));
    for (let e = 0; e < 8; e++) r[4 + e] = n.getUint32(4 * e, !0);
    r[12] = t;
    var e = new DataView(a.buffer, a.byteOffset, a.byteLength),
        s = (r[13] = e.getUint32(0, !0), r[14] = e.getUint32(4, !0), r[15] = e
            .getUint32(8, !0), new Uint32Array(r));
    for (let e = 0; e < 10; e++) chachaQuarterRound(s, 0, 4, 8, 12),
        chachaQuarterRound(s, 1, 5, 9, 13), chachaQuarterRound(s, 2, 6, 10, 14),
        chachaQuarterRound(s, 3, 7, 11, 15), chachaQuarterRound(s, 0, 5, 10,
        15), chachaQuarterRound(s, 1, 6, 11, 12), chachaQuarterRound(s, 2, 7, 8,
            13), chachaQuarterRound(s, 3, 4, 9, 14);
    for (let e = 0; e < 16; e++) s[e] = s[e] + r[e] >>> 0;
    return new Uint8Array(s.buffer.slice(0))
}

function chacha20Xor(e, a, r) {
    var n = new Uint8Array(r.length);
    let s = 1;
    for (let t = 0; t < r.length; t += 64) {
        var i = chacha20Block(e, s++, a),
            o = Math.min(64, r.length - t);
        for (let e = 0; e < o; e++) n[t + e] = r[t + e] ^ i[e]
    }
    return n
}

function poly1305Mac(e, a) {
    var t = function(e) {
            e = new Uint8Array(e);
            return e[3] &= 15, e[7] &= 15, e[11] &= 15, e[15] &= 15, e[4] &=
                252, e[8] &= 252, e[12] &= 252, e
        }(e.slice(0, 16)),
        e = e.slice(16, 32),
        r = [0n, 0n, 0n, 0n, 0n],
        n = [0x3ffffff n & BigInt(t[0] | t[1] << 8 | t[2] << 16 | t[3] << 24),
            0x3ffffff n & BigInt(t[3] >> 2 | t[4] << 6 | t[5] << 14 | t[6] <<
                22), 0x3ffffff n & BigInt(t[6] >> 4 | t[7] << 4 | t[8] << 12 |
                t[9] << 20), 0x3ffffff n & BigInt(t[9] >> 6 | t[10] << 2 | t[
                11] << 10 | t[12] << 18), 0x3ffffff n & BigInt(t[13] | t[14] <<
                8 | t[15] << 16)
        ];
    for (let e = 0; e < a.length; e += 16) {
        var s = a.slice(e, e + 16),
            i = new Uint8Array(17),
            o = (i.set(s), i[s.length] = 1, r[0] += BigInt(i[0] | i[1] << 8 | i[
                    2] << 16 | (3 & i[3]) << 24), r[1] += BigInt(i[3] >> 2 | i[
                    4] << 6 | i[5] << 14 | (15 & i[6]) << 22), r[2] += BigInt(i[
                    6] >> 4 | i[7] << 4 | i[8] << 12 | (63 & i[9]) << 20), r[
                3] += BigInt(i[9] >> 6 | i[10] << 2 | i[11] << 10 | i[12] <<
                18), r[4] += BigInt(i[13] | i[14] << 8 | i[15] << 16 | i[16] <<
                    24), [0n, 0n, 0n, 0n, 0n]);
        for (let t = 0; t < 5; t++)
            for (let e = 0; e < 5; e++) {
                var l = t + e;
                l < 5 ? o[l] += r[t] * n[e] : o[l - 5] += r[t] * n[e] * 5n
            }
        let t = 0n;
        for (let e = 0; e < 5; e++) o[e] += t, r[e] = 0x3ffffff n & o[e], t = o[
            e] >> 26n;
        r[0] += 5n * t, t = r[0] >> 26n, r[0] &= 0x3ffffff n, r[1] += t
    }
    var c = (r[0] | r[1] << 26n | r[2] << 52n | r[3] << 78n | r[4] << 104n) + e
        .reduce((e, t, a) => e + (BigInt(t) << BigInt(8 * a)), 0n) & (1n <<
            128n) - 1n,
        p = new Uint8Array(16);
    for (let e = 0; e < 16; e++) p[e] = Number(c >> BigInt(8 * e) & 0xff n);
    return p
}

function chacha20Poly1305Encrypt(e, t, a, r) {
    var n = chacha20Block(e, 0, t).slice(0, 32),
        e = chacha20Xor(e, t, a),
        t = (16 - r.length % 16) % 16,
        a = (16 - e.length % 16) % 16,
        s = new Uint8Array(r.length + t + e.length + a + 16),
        t = (s.set(r, 0), s.set(e, r.length + t), new DataView(s.buffer, r
            .length + t + e.length + a)),
        a = (t.setBigUint64(0, BigInt(r.length), !0), t.setBigUint64(8, BigInt(e
            .length), !0), poly1305Mac(n, s));
    return concatBytes(e, a)
}

function chacha20Poly1305Decrypt(e, t, a, r) {
    if (a.length < 16) throw new Error("Ciphertext too short");
    var n = a.slice(-16),
        a = a.slice(0, -16),
        s = chacha20Block(e, 0, t).slice(0, 32),
        i = (16 - r.length % 16) % 16,
        o = (16 - a.length % 16) % 16,
        l = new Uint8Array(r.length + i + a.length + o + 16),
        i = (l.set(r, 0), l.set(a, r.length + i), new DataView(l.buffer, r
            .length + i + a.length + o)),
        c = (i.setBigUint64(0, BigInt(r.length), !0), i.setBigUint64(8, BigInt(a
            .length), !0), poly1305Mac(s, l));
    let p = 0;
    for (let e = 0; e < 16; e++) p |= n[e] ^ c[e];
    if (0 !== p) throw new Error("ChaCha20-Poly1305 authentication failed");
    return chacha20Xor(e, t, a)
}
const TLS_MAX_PLAINTEXT_FRAGMENT = 16384;

function buildTlsRecord(e, t, a = TLS_VERSION_12) {
    var t = toUint8Array(t),
        r = new Uint8Array(5 + t.byteLength);
    return r[0] = e, r[1] = a >> 8 & 255, r[2] = 255 & a, r[3] = t.byteLength >>
        8 & 255, r[4] = 255 & t.byteLength, r.set(t, 5), r
}

function buildHandshakeMessage(e, t) {
    return tlsBytes(e, [(e = t.length) >> 16 & 255, e >> 8 & 255, 255 & e], t)
}
class TlsRecordParser {
    constructor() {
        this.buffer = new Uint8Array(0)
    }
    feed(e) {
        e = toUint8Array(e);
        this.buffer = this.buffer.length ? concatBytes(this.buffer, e) : e
    }
    next() {
        var e, t, a, r;
        return this.buffer.length < 5 || (e = this.buffer[0], t =
            readUint16(this.buffer, 1), a = readUint16(this.buffer, 3),
            this.buffer.length < 5 + a) ? null : (r = this.buffer
            .subarray(5, 5 + a), this.buffer = this.buffer.subarray(5 +
                a), {
                type: e,
                version: t,
                length: a,
                fragment: r
            })
    }
}
class TlsHandshakeParser {
    constructor() {
        this.buffer = new Uint8Array(0)
    }
    feed(e) {
        e = toUint8Array(e);
        this.buffer = this.buffer.length ? concatBytes(this.buffer, e) : e
    }
    next() {
        var e, t, a, r;
        return this.buffer.length < 4 || (e = this.buffer[0], t =
                readUint24(this.buffer, 1), this.buffer.length < 4 + t) ?
            null : (a = this.buffer.subarray(4, 4 + t), r = this.buffer
                .subarray(0, 4 + t), this.buffer = this.buffer.subarray(4 +
                    t), {
                    type: e,
                    length: t,
                    body: a,
                    raw: r
                })
    }
}

function parseServerHello(e) {
    let t = 0;
    var a = readUint16(e, t),
        r = (t += 2, e.slice(t, t + 32)),
        n = (t += 32, e[t++]),
        s = e.slice(t, t + n),
        n = (t += n, readUint16(e, t)),
        i = (t += 2, e[t++]);
    let o = a,
        l = null,
        c = null;
    if (t < e.length)
        for (var p = readUint16(e, t), d = (t += 2) + p; t + 4 <= d;) {
            var u, h, f = readUint16(e, t),
                m = (t += 2, readUint16(e, t)),
                g = (t += 2, e.slice(t, t + m));
            t += m, f === EXT_SUPPORTED_VERSIONS && 2 <= m ? o = readUint16(g,
                    0) : f === EXT_KEY_SHARE && 4 <= m ? (u = readUint16(g, 0),
                    h = readUint16(g, 2), l = {
                        group: u,
                        key: g.slice(4, 4 + h)
                    }) : f === EXT_APPLICATION_LAYER_PROTOCOL_NEGOTIATION &&
                3 <= m && (c = textDecoder.decode(g.slice(3, 3 + g[2])))
        }
    p = new Uint8Array([207, 33, 173, 116, 229, 154, 97, 17, 190, 29, 140, 2,
        30, 101, 184, 145, 194, 162, 17, 22, 122, 187, 140, 94, 7, 158,
        9, 226, 200, 168, 51, 156
    ]);
    return {
        version: a,
        serverRandom: r,
        sessionId: s,
        cipherSuite: n,
        compression: i,
        selectedVersion: o,
        keyShare: l,
        alpn: c,
        isHRR: constantTimeEqual(r, p),
        isTls13: o === TLS_VERSION_13
    }
}

function parseServerKeyExchange(e) {
    var t = 1,
        a = readUint16(e, 1),
        t = (t += 2, e[+t]);
    return {
        namedCurve: a,
        serverPublicKey: e.slice(4, 4 + t)
    }
}

function extractLeafCertificate(e, t = 0) {
    let a = 0;
    return t && (t = e[a++], a += t), !(a + 3 > e.length) && (t = readUint24(e,
        a), a += 3, t) && !(a + 3 > e.length) && (t = readUint24(e, a), a +=
        3, t) ? e.slice(a, a + t) : null
}

function parseEncryptedExtensions(e) {
    var t = {
        alpn: null
    };
    let a = 2;
    for (var r = 2 + readUint16(e, 0); a + 4 <= r;) {
        var n = readUint16(e, a),
            s = (a += 2, readUint16(e, a));
        a += 2, n === EXT_APPLICATION_LAYER_PROTOCOL_NEGOTIATION && 3 <= s &&
            0 < (n = e[a + 2]) && a + 3 + n <= a + s && (t.alpn = textDecoder
                .decode(e.slice(a + 3, a + 3 + n))), a += s
    }
    return t
}

function buildClientHello(e, t, a, {
    tls13: r = !0,
    tls12: n = !0,
    alpn: s = null,
    chacha: i = !0
} = {}) {
    var o = [],
        i = (r && o.push(4865, 4866, ...i ? [4867] : []), n && o.push(49199,
            49200, 49195, 49196, ...i ? [52392, 52393] : []), tlsBytes(...o
            .flatMap(uint16be))),
        o = [tlsBytes(255, 1, 0, 1, 0)],
        t = (t && (t = textEncoder.encode(t), t = tlsBytes(0, uint16be(t
            .length), t), o.push(tlsBytes(uint16be(EXT_SERVER_NAME),
            uint16be(t.length + 2), uint16be(t.length), t))), o.push(
            tlsBytes(uint16be(EXT_EC_POINT_FORMATS), 0, 2, 1, 0)), o.push(
            tlsBytes(uint16be(EXT_SUPPORTED_GROUPS), 0, 6, 0, 4, 0, 29, 0,
                23)), tlsBytes(...SUPPORTED_SIGNATURE_ALGORITHMS.flatMap(
            uint16be))),
        t = (o.push(tlsBytes(uint16be(EXT_SIGNATURE_ALGORITHMS), uint16be(t
                .length + 2), uint16be(t.length), t)), Array.isArray(s) ? s
            .filter(Boolean) : s ? [s] : []);
    if (t.length && (s = concatBytes(...t.map(e => {
            e = textEncoder.encode(e);
            return tlsBytes(e.length, e)
        })), o.push(tlsBytes(uint16be(
            EXT_APPLICATION_LAYER_PROTOCOL_NEGOTIATION), uint16be(s
            .length + 2), uint16be(s.length), s))), r && a) {
        let e;
        if (o.push(n ? tlsBytes(uint16be(EXT_SUPPORTED_VERSIONS), 0, 5, 4, 3, 4,
                3, 3) : tlsBytes(uint16be(EXT_SUPPORTED_VERSIONS), 0, 3, 2,
                3, 4)), o.push(tlsBytes(uint16be(EXT_PSK_KEY_EXCHANGE_MODES), 0,
                2, 1, 1)), a?.x25519 && a?.p256) e = concatBytes(tlsBytes(0, 29,
            uint16be(a.x25519.length), a.x25519), tlsBytes(0, 23,
            uint16be(a.p256.length), a.p256));
        else if (a?.x25519) e = tlsBytes(0, 29, uint16be(a.x25519.length), a
            .x25519);
        else if (a?.p256) e = tlsBytes(0, 23, uint16be(a.p256.length), a.p256);
        else {
            if (!(a instanceof Uint8Array)) throw new Error(
            "Invalid keyShares");
            e = tlsBytes(0, 23, uint16be(a.length), a)
        }
        o.push(tlsBytes(uint16be(EXT_KEY_SHARE), uint16be(e.length + 2),
            uint16be(e.length), e))
    }
    t = concatBytes(...o);
    return buildHandshakeMessage(HANDSHAKE_TYPE_CLIENT_HELLO, tlsBytes(uint16be(
            TLS_VERSION_12), e, 0, uint16be(i.length), i, 1, 0,
        uint16be(t.length), t))
}
const uint64be = e => {
        var t = new Uint8Array(8);
        return new DataView(t.buffer).setBigUint64(0, e, !1), t
    },
    xorSequenceIntoIv = (e, t) => {
        var a = e.slice(),
            r = uint64be(t);
        for (let e = 0; e < 8; e++) a[a.length - 8 + e] ^= r[e];
        return a
    },
    deriveTrafficKeys = (e, t, a, r) => Promise.all([hkdfExpandLabel(e, t,
        "key", EMPTY_BYTES, a), hkdfExpandLabel(e, t, "iv", EMPTY_BYTES,
        r)]);
class TlsClient {
    constructor(e, t = {}) {
        if (this.socket = e, this.serverName = t.serverName || "", this
            .supportTls13 = !1 !== t.tls13, this.supportTls12 = !1 !== t
            .tls12, !this.supportTls13 && !this.supportTls12)
        throw new Error("At least one TLS version must be enabled");
        this.alpnProtocols = Array.isArray(t.alpn) ? t.alpn : t.alpn ? [t
                .alpn
            ] : null, this.allowChacha = !1 !== t.allowChacha, this
            .timeout = t.timeout ?? 3e4, this.clientRandom = randomBytes(
            32), this.serverRandom = null, this.handshakeChunks = [], this
            .handshakeComplete = !1, this.negotiatedAlpn = null, this
            .cipherSuite = null, this.cipherConfig = null, this.isTls13 = !
            1, this.masterSecret = null, this.handshakeSecret = null, this
            .clientWriteKey = null, this.serverWriteKey = null, this
            .clientWriteIv = null, this.serverWriteIv = null, this
            .clientHandshakeKey = null, this.serverHandshakeKey = null, this
            .clientHandshakeIv = null, this.serverHandshakeIv = null, this
            .clientAppKey = null, this.serverAppKey = null, this
            .clientAppIv = null, this.serverAppIv = null, this
            .clientWriteCryptoKey = null, this.serverWriteCryptoKey = null,
            this.clientHandshakeCryptoKey = null, this
            .serverHandshakeCryptoKey = null, this.clientAppCryptoKey =
            null, this.serverAppCryptoKey = null, this.clientSeqNum = 0n,
            this.serverSeqNum = 0n, this.recordParser = new TlsRecordParser,
            this.handshakeParser = new TlsHandshakeParser, this.keyPairs =
            new Map, this.ecdhKeyPair = null, this.sawCert = !1
    }
    recordHandshake(e) {
        this.handshakeChunks.push(e)
    }
    transcript() {
        return 1 === this.handshakeChunks.length ? this.handshakeChunks[0] :
            concatBytes(...this.handshakeChunks)
    }
    getCipherConfig(e) {
        return CIPHER_SUITES_BY_ID.get(e) || null
    }
    async readChunk(e) {
        return this.timeout ? Promise.race([e.read(), new Promise((e, t) =>
            setTimeout(() => t(new Error("TLS read timeout")),
                this.timeout))]) : e.read()
    }
    async readRecordsUntil(e, t, a) {
        for (;;) {
            for (var r; r = this.recordParser.next();)
                if (await t(r)) return;
            var {
                value: n,
                done: s
            } = await this.readChunk(e);
            if (s) throw new Error(a);
            this.recordParser.feed(n)
        }
    }
    async readHandshakeUntil(e, a, t) {
        for (var r; r = this.handshakeParser.next();)
            if (await a(r)) return;
        return this.readRecordsUntil(e, async e => {
            if (e.type === CONTENT_TYPE_ALERT) {
                if (shouldIgnoreTlsAlert(e.fragment)) return;
                throw new Error("TLS Alert: " + e.fragment[1])
            }
            if (e.type === CONTENT_TYPE_HANDSHAKE) {
                this.handshakeParser.feed(e.fragment);
                for (var t; t = this.handshakeParser.next();)
                    if (await a(t)) return 1
            }
        }, t)
    }
    async acceptCertificate(e) {
        if (!e?.length) throw new Error("Empty certificate");
        this.sawCert = !0
    }
    async handshake() {
        var [e, t] = await Promise.all([generateKeyShare("P-256"),
            generateKeyShare("X25519")
        ]), a = (this.keyPairs = new Map([
                [23, e],
                [29, t]
            ]), this.ecdhKeyPair = e.keyPair, this.socket.readable
            .getReader()), r = this.socket.writable.getWriter();
        try {
            var n, s = buildClientHello(this.clientRandom, this
                .serverName, {
                    x25519: t.publicKeyRaw,
                    p256: e.publicKeyRaw
                }, {
                    tls13: this.supportTls13,
                    tls12: this.supportTls12,
                    alpn: this.alpnProtocols,
                    chacha: this.allowChacha
                }),
                i = (this.recordHandshake(s), await r.write(buildTlsRecord(
                        CONTENT_TYPE_HANDSHAKE, s, TLS_VERSION_10)),
                    await this.receiveServerHello(a));
            if (i.isHRR) throw new Error(
                "HelloRetryRequest is not supported by TLSClientMini"
                );
            i.keyShare?.group && this.keyPairs.has(i.keyShare.group) && (n =
                    this.keyPairs.get(i.keyShare.group), this.ecdhKeyPair =
                    n.keyPair), i.isTls13 ? await this.handshakeTls13(a, r,
                    i) : await this.handshakeTls12(a, r), this
                .handshakeComplete = !0
        } finally {
            a.releaseLock(), r.releaseLock()
        }
    }
    async receiveServerHello(e) {
        for (;;) {
            var t, {
                value: a,
                done: r
            } = await this.readChunk(e);
            if (r) throw new Error(
                "Connection closed waiting for ServerHello");
            for (this.recordParser.feed(a); t = this.recordParser.next();) {
                if (t.type === CONTENT_TYPE_ALERT) {
                    if (shouldIgnoreTlsAlert(t.fragment)) continue;
                    throw new Error(
                        `TLS Alert: level=${t.fragment[0]}, desc=` + t
                        .fragment[1])
                }
                if (t.type === CONTENT_TYPE_HANDSHAKE)
                    for (this.handshakeParser.feed(t.fragment); n = this
                        .handshakeParser.next();)
                        if (n.type === HANDSHAKE_TYPE_SERVER_HELLO) {
                            this.recordHandshake(n.raw);
                            var n = parseServerHello(n.body);
                            if (this.serverRandom = n.serverRandom, this
                                .cipherSuite = n.cipherSuite, this
                                .cipherConfig = this.getCipherConfig(n
                                    .cipherSuite), this.isTls13 = n.isTls13,
                                this.negotiatedAlpn = n.alpn || null, this
                                .cipherConfig) return n;
                            throw new Error("Unsupported cipher suite: 0x" +
                                n.cipherSuite.toString(16))
                        }
            }
        }
    }
    async handshakeTls12(e, t) {
        let a = null,
            r = !1;
        if (await this.readHandshakeUntil(e, async e => {
                switch (e.type) {
                    case HANDSHAKE_TYPE_CERTIFICATE:
                        this.recordHandshake(e.raw);
                        var t = extractLeafCertificate(e.body, 1);
                        if (!t) throw new Error(
                            "Missing TLS 1.2 certificate");
                        await this.acceptCertificate(t);
                        break;
                    case HANDSHAKE_TYPE_SERVER_KEY_EXCHANGE:
                        this.recordHandshake(e.raw), a =
                            parseServerKeyExchange(e.body);
                        break;
                    case HANDSHAKE_TYPE_SERVER_HELLO_DONE:
                        return this.recordHandshake(e.raw), 1;
                    case HANDSHAKE_TYPE_CERTIFICATE_REQUEST:
                        this.recordHandshake(e.raw), r = !0;
                        break;
                    default:
                        this.recordHandshake(e.raw)
                }
            }, "Connection closed during TLS 1.2 handshake"), !this.sawCert)
            throw new Error("Missing TLS 1.2 leaf certificate");
        var n = a;
        if (!n) throw new Error("Missing TLS 1.2 ServerKeyExchange");
        var s = GROUPS_BY_ID.get(n.namedCurve);
        if (!s) throw new Error("Unsupported named curve: 0x" + n.namedCurve
            .toString(16));
        var i = this.keyPairs.get(n.namedCurve);
        if (!i) throw new Error("Missing key pair for curve: 0x" + n
            .namedCurve.toString(16));
        n = await deriveSharedSecret(i.keyPair.privateKey, n
            .serverPublicKey, s), s = buildHandshakeMessage(
            HANDSHAKE_TYPE_CLIENT_KEY_EXCHANGE, tlsBytes(i.publicKeyRaw
                .length, i.publicKeyRaw));
        r && (i = buildHandshakeMessage(HANDSHAKE_TYPE_CERTIFICATE,
                    tlsBytes(0, 0, 0)), this.recordHandshake(i), await t
                .write(buildTlsRecord(CONTENT_TYPE_HANDSHAKE, i))), this
            .recordHandshake(s);
        const o = this.cipherConfig.hash;
        this.masterSecret = await tls12Prf(n, "master secret", concatBytes(
            this.clientRandom, this.serverRandom), 48, o);
        var i = this.cipherConfig.keyLen,
            n = this.cipherConfig.ivLen,
            l = await tls12Prf(this.masterSecret, "key expansion",
                concatBytes(this.serverRandom, this.clientRandom), 2 * i +
                2 * n, o),
            l = (this.clientWriteKey = l.slice(0, i), this.serverWriteKey =
                l.slice(i, 2 * i), this.clientWriteIv = l.slice(2 * i, 2 *
                    i + n), this.serverWriteIv = l.slice(2 * i + n, 2 * i +
                    2 * n), this.cipherConfig.chacha || ([this
                    .clientWriteCryptoKey, this.serverWriteCryptoKey
                ] = await Promise.all([importAesGcmKey(this
                        .clientWriteKey, ["encrypt"]),
                    importAesGcmKey(this.serverWriteKey, [
                        "decrypt"])
                ])), await t.write(buildTlsRecord(CONTENT_TYPE_HANDSHAKE,
                    s)), await t.write(buildTlsRecord(
                    CONTENT_TYPE_CHANGE_CIPHER_SPEC, tlsBytes(1))),
                await tls12Prf(this.masterSecret, "client finished",
                    await digestBytes(o, this.transcript()), 12, o)),
            i = buildHandshakeMessage(HANDSHAKE_TYPE_FINISHED, l);
        this.recordHandshake(i), await t.write(buildTlsRecord(
            CONTENT_TYPE_HANDSHAKE, await this.encryptTls12(i,
                CONTENT_TYPE_HANDSHAKE)));
        let c = !1;
        await this.readRecordsUntil(e, async e => {
            if (e.type === CONTENT_TYPE_ALERT) {
                if (shouldIgnoreTlsAlert(e.fragment)) return;
                throw new Error("TLS Alert: " + e.fragment[1])
            }
            if (e.type === CONTENT_TYPE_CHANGE_CIPHER_SPEC)
                c = !0;
            else if (e.type === CONTENT_TYPE_HANDSHAKE && c) {
                e = await this.decryptTls12(e.fragment,
                    CONTENT_TYPE_HANDSHAKE);
                if (e[0] === HANDSHAKE_TYPE_FINISHED) {
                    var t = readUint24(e, 1),
                        e = e.slice(4, 4 + t),
                        t = await tls12Prf(this.masterSecret,
                            "server finished",
                            await digestBytes(o, this
                                .transcript()), 12, o);
                    if (constantTimeEqual(e, t)) return 1;
                    throw new Error(
                        "TLS 1.2 server Finished verify failed"
                        )
                }
            }
        }, "Connection closed waiting for TLS 1.2 Finished")
    }
    async handshakeTls13(e, t, a) {
        var r = GROUPS_BY_ID.get(a.keyShare?.group);
        if (!r || !a.keyShare?.key?.length) throw new Error(
            "Missing TLS 1.3 key_share");
        const n = this.cipherConfig.hash,
            s = hashByteLength(n),
            i = this.cipherConfig.keyLen,
            o = this.cipherConfig.ivLen,
            l = await deriveSharedSecret(this.ecdhKeyPair.privateKey, a
                .keyShare.key, r),
            c = await hkdfExtract(n, null, new Uint8Array(s)),
            p = await hkdfExpandLabel(n, c, "derived", await digestBytes(n,
                EMPTY_BYTES), s);
        this.handshakeSecret = await hkdfExtract(n, p, l);
        a = await digestBytes(n, this.transcript()), r =
            await hkdfExpandLabel(n, this.handshakeSecret, "c hs traffic",
                a, s), a = await hkdfExpandLabel(n, this.handshakeSecret,
                "s hs traffic", a, s);
        [this.clientHandshakeKey, this.clientHandshakeIv] =
        await deriveTrafficKeys(n, r, i, o), [this.serverHandshakeKey, this
                .serverHandshakeIv
            ] = await deriveTrafficKeys(n, a, i, o), this.cipherConfig
            .chacha || ([this.clientHandshakeCryptoKey, this
                .serverHandshakeCryptoKey
            ] = await Promise.all([importAesGcmKey(this
                    .clientHandshakeKey, ["encrypt"]),
                importAesGcmKey(this.serverHandshakeKey, [
                    "decrypt"])
            ]));
        const d = await hkdfExpandLabel(n, a, "finished", EMPTY_BYTES, s);
        let u = !1,
            h = !1;
        const f = async e => {
            switch (e.type) {
                case HANDSHAKE_TYPE_ENCRYPTED_EXTENSIONS:
                    var t = parseEncryptedExtensions(e.body);
                    t.alpn && (this.negotiatedAlpn = t.alpn), this
                        .recordHandshake(e.raw);
                    break;
                case HANDSHAKE_TYPE_CERTIFICATE:
                    t = extractLeafCertificate(e.body);
                    if (!t) throw new Error(
                        "Missing TLS 1.3 certificate");
                    await this.acceptCertificate(t), this
                        .recordHandshake(e.raw);
                    break;
                case HANDSHAKE_TYPE_CERTIFICATE_REQUEST:
                    this.recordHandshake(e.raw), h = !0;
                    break;
                case HANDSHAKE_TYPE_CERTIFICATE_VERIFY:
                    this.recordHandshake(e.raw);
                    break;
                case HANDSHAKE_TYPE_FINISHED:
                    t = await hmac(n, d, await digestBytes(n, this
                        .transcript()));
                    if (!constantTimeEqual(t, e.body))
                    throw new Error(
                            "TLS 1.3 server Finished verify failed"
                            );
                    this.recordHandshake(e.raw), u = !0;
                    break;
                default:
                    this.recordHandshake(e.raw)
            }
        };
        await this.readRecordsUntil(e, async e => {
            if (e.type !== CONTENT_TYPE_CHANGE_CIPHER_SPEC && e
                .type !== CONTENT_TYPE_HANDSHAKE) {
                if (e.type === CONTENT_TYPE_ALERT) {
                    if (shouldIgnoreTlsAlert(e.fragment))
                return;
                    throw new Error("TLS Alert: " + e.fragment[
                        1])
                }
                if (e.type === CONTENT_TYPE_APPLICATION_DATA) {
                    var t, e = await this.decryptTls13Handshake(
                            e.fragment),
                        a = e[e.length - 1],
                        e = e.slice(0, -1);
                    if (a === CONTENT_TYPE_HANDSHAKE) {
                        this.handshakeParser.feed(e);
                        for (; t = this.handshakeParser.next();)
                            if (await f(t), u) return 1
                    }
                }
            }
        }, "Connection closed during TLS 1.3 handshake");
        var a = await digestBytes(n, this.transcript()),
            e = await hkdfExpandLabel(n, this.handshakeSecret, "derived",
                await digestBytes(n, EMPTY_BYTES), s),
            e = await hkdfExtract(n, e, new Uint8Array(s)),
            m = await hkdfExpandLabel(n, e, "c ap traffic", a, s),
            e = await hkdfExpandLabel(n, e, "s ap traffic", a, s);
        [this.clientAppKey, this.clientAppIv] = await deriveTrafficKeys(n,
                m, i, o), [this.serverAppKey, this.serverAppIv] =
            await deriveTrafficKeys(n, e, i, o), this.cipherConfig.chacha ||
            ([this.clientAppCryptoKey, this.serverAppCryptoKey] =
                await Promise.all([importAesGcmKey(this.clientAppKey, [
                    "encrypt"
                ]), importAesGcmKey(this.serverAppKey, ["decrypt"])]));
        let g = EMPTY_BYTES;
        h && (g = buildHandshakeMessage(HANDSHAKE_TYPE_CERTIFICATE,
            tlsBytes(0, 0, 0, 0)), this.recordHandshake(g));
        a = await hkdfExpandLabel(n, r, "finished", EMPTY_BYTES, s), m =
            await hmac(n, a, await digestBytes(n, this.transcript())), e =
            buildHandshakeMessage(HANDSHAKE_TYPE_FINISHED, m);
        this.recordHandshake(e), await t.write(buildTlsRecord(
            CONTENT_TYPE_APPLICATION_DATA, await this
            .encryptTls13Handshake(concatBytes(g, e, [
                CONTENT_TYPE_HANDSHAKE
            ])))), this.clientSeqNum = 0n, this.serverSeqNum = 0n
    }
    async encryptTls12(e, t) {
        var a = this.clientSeqNum++,
            r = uint64be(a),
            r = concatBytes(r, [t], uint16be(TLS_VERSION_12), uint16be(e
                .length));
        return this.cipherConfig.chacha ? (t = xorSequenceIntoIv(this
            .clientWriteIv, a), chacha20Poly1305Encrypt(this
            .clientWriteKey, t, e, r)) : (a = randomBytes(8), this
            .clientWriteCryptoKey || (this.clientWriteCryptoKey =
                await importAesGcmKey(this.clientWriteKey, ["encrypt"])
                ), concatBytes(a, await aesGcmEncryptWithKey(this
                .clientWriteCryptoKey, concatBytes(this
                    .clientWriteIv, a), e, r)))
    }
    async decryptTls12(e, t) {
        var a = this.serverSeqNum++,
            r = uint64be(a);
        return this.cipherConfig.chacha ? (a = xorSequenceIntoIv(this
            .serverWriteIv, a), chacha20Poly1305Decrypt(this
            .serverWriteKey, a, e, concatBytes(r, [t], uint16be(
                TLS_VERSION_12), uint16be(e.length - 16)))) : (a = e
            .subarray(0, 8), e = e.subarray(8), this
            .serverWriteCryptoKey || (this.serverWriteCryptoKey =
                await importAesGcmKey(this.serverWriteKey, ["decrypt"])
                ), aesGcmDecryptWithKey(this.serverWriteCryptoKey,
                concatBytes(this.serverWriteIv, a), e, concatBytes(r, [
                    t], uint16be(TLS_VERSION_12), uint16be(e
                    .length - 16))))
    }
    async encryptTls13Handshake(e) {
        var t = xorSequenceIntoIv(this.clientHandshakeIv, this
                .clientSeqNum++),
            a = tlsBytes(CONTENT_TYPE_APPLICATION_DATA, 3, 3, uint16be(e
                .length + 16));
        return this.cipherConfig.chacha ? chacha20Poly1305Encrypt(this
            .clientHandshakeKey, t, e, a) : (this
            .clientHandshakeCryptoKey || (this
                .clientHandshakeCryptoKey = await importAesGcmKey(this
                    .clientHandshakeKey, ["encrypt"])),
            aesGcmEncryptWithKey(this.clientHandshakeCryptoKey, t, e, a)
            )
    }
    async decryptTls13Handshake(e) {
        var t = xorSequenceIntoIv(this.serverHandshakeIv, this
                .serverSeqNum++),
            a = tlsBytes(CONTENT_TYPE_APPLICATION_DATA, 3, 3, uint16be(e
                .length)),
            r = this.cipherConfig.chacha ? await chacha20Poly1305Decrypt(
                this.serverHandshakeKey, t, e, a) :
            await aesGcmDecryptWithKey(this.serverHandshakeCryptoKey || (
                this.serverHandshakeCryptoKey = await importAesGcmKey(
                    this.serverHandshakeKey, ["decrypt"])), t, e, a);
        let n = r.length - 1;
        for (; 0 <= n && !r[n];) n--;
        return n < 0 ? EMPTY_BYTES : r.slice(0, n + 1)
    }
    async encryptTls13(e) {
        var e = concatBytes(e, [CONTENT_TYPE_APPLICATION_DATA]),
            t = xorSequenceIntoIv(this.clientAppIv, this.clientSeqNum++),
            a = tlsBytes(CONTENT_TYPE_APPLICATION_DATA, 3, 3, uint16be(e
                .length + 16));
        return this.cipherConfig.chacha ? chacha20Poly1305Encrypt(this
            .clientAppKey, t, e, a) : (this.clientAppCryptoKey || (this
            .clientAppCryptoKey = await importAesGcmKey(this
                .clientAppKey, ["encrypt"])), aesGcmEncryptWithKey(
            this.clientAppCryptoKey, t, e, a))
    }
    async decryptTls13(e) {
        var t = xorSequenceIntoIv(this.serverAppIv, this.serverSeqNum++),
            a = tlsBytes(CONTENT_TYPE_APPLICATION_DATA, 3, 3, uint16be(e
                .length)),
            r = this.cipherConfig.chacha ? await chacha20Poly1305Decrypt(
                this.serverAppKey, t, e, a) : await aesGcmDecryptWithKey(
                this.serverAppCryptoKey || (this.serverAppCryptoKey =
                    await importAesGcmKey(this.serverAppKey, ["decrypt"])),
                t, e, a);
        let n = r.length - 1;
        for (; 0 <= n && !r[n];) n--;
        return n < 0 ? {
            data: EMPTY_BYTES,
            type: 0
        } : {
            data: r.slice(0, n),
            type: r[n]
        }
    }
    async write(e) {
        if (!this.handshakeComplete) throw new Error(
            "Handshake not complete");
        var t = toUint8Array(e);
        if (t.byteLength) {
            e = this.socket.writable.getWriter();
            try {
                var a = [];
                for (let e = 0; e < t.byteLength; e +=
                    TLS_MAX_PLAINTEXT_FRAGMENT) {
                    var r = t.subarray(e, Math.min(e +
                            TLS_MAX_PLAINTEXT_FRAGMENT, t.byteLength)),
                        n = this.isTls13 ? await this.encryptTls13(r) :
                        await this.encryptTls12(r,
                            CONTENT_TYPE_APPLICATION_DATA);
                    a.push(buildTlsRecord(CONTENT_TYPE_APPLICATION_DATA, n))
                }
                await e.write(1 === a.length ? a[0] : concatBytes(...a))
            } finally {
                e.releaseLock()
            }
        }
    }
    async read() {
        for (;;) {
            for (; t = this.recordParser.next();) {
                if (t.type === CONTENT_TYPE_ALERT) {
                    if (t.fragment[1] === ALERT_CLOSE_NOTIFY) return null;
                    throw new Error("TLS Alert: " + t.fragment[1])
                }
                if (t.type === CONTENT_TYPE_APPLICATION_DATA) {
                    if (!this.isTls13) return this.decryptTls12(t.fragment,
                        CONTENT_TYPE_APPLICATION_DATA);
                    var e, {
                        data: t,
                        type: a
                    } = await this.decryptTls13(t.fragment);
                    if (a === CONTENT_TYPE_APPLICATION_DATA) return t;
                    if (a === CONTENT_TYPE_ALERT) {
                        if (t[1] === ALERT_CLOSE_NOTIFY) return null;
                        throw new Error("TLS Alert: " + t[1])
                    }
                    if (a === CONTENT_TYPE_HANDSHAKE)
                        for (this.handshakeParser.feed(t); e = this
                            .handshakeParser.next();)
                            if (e.type !==
                                HANDSHAKE_TYPE_NEW_SESSION_TICKET && e
                                .type === HANDSHAKE_TYPE_KEY_UPDATE)
                            throw new Error(
                                    "TLS 1.3 KeyUpdate is not supported by TLSClientMini"
                                    )
                }
            }
            var r = this.socket.readable.getReader();
            try {
                var {
                    value: n,
                    done: s
                } = await this.readChunk(r);
                if (s) return null;
                this.recordParser.feed(n)
            } finally {
                r.releaseLock()
            }
        }
    }
    close() {
        this.socket.close()
    }
}

function parseVpngateCsvLine(t) {
    var a = [];
    let r = "",
        n = !1;
    for (let e = 0; e < t.length; e++) {
        var s = t[e];
        '"' === s ? n && '"' === t[e + 1] ? (r += '"', e++) : n = !n : "," !==
            s || n ? r += s : (a.push(r), r = "")
    }
    return a.push(r), a
}

function resolveSstpCountries(e) {
    var e = (e?.SSTP_COUNTRIES || "").trim();
    return e && (e = [...new Set(e.split(/[,\s]+/).map(e => e.trim()
        .toUpperCase()).filter(e => /^[A-Z]{2}$/.test(e)))]).length ? e : [
        ...DEFAULT_SSTP_COUNTRIES
    ]
}

function parseVpngateCandidates(e, t = DEFAULT_SSTP_COUNTRIES, a = 40) {
    if (!e || "string" != typeof e) return [];
    var r = new Set(t.map(e => String(e).toUpperCase())),
        n = new Set,
        s = [];
    for (const g of e.split(/\r?\n/)) {
        var i = g.trim();
        if (i && !i.startsWith("*") && !i.startsWith("#")) {
            i = parseVpngateCsvLine(i);
            if (!(i.length < 8)) {
                var o = (i[0] || "").trim(),
                    l = (i[1] || "").trim(),
                    c = (i[6] || "").trim().toUpperCase();
                if (l && isPublicIPv4(l) && !o.toLowerCase().startsWith(
                        "public") && !l.startsWith("219.100.37.") && r.has(c)) {
                    var p = parseInt(i[7], 10);
                    if (!(Number.isFinite(p) && a < p || n.has(l))) {
                        n.add(l);
                        var d = Number(i[2]) || 0,
                            u = Number(i[3]),
                            u = Number.isFinite(u) && 0 <= u ? u : 999,
                            h = Number(i[4]) || 0;
                        let e = 443;
                        if (i[14]) try {
                            var f, m = atob(i[14].trim()).match(
                                /^\s*remote\s+\S+\s+(\d+)/m);
                            m && 1 <= (f = parseInt(m[1], 10)) && f <=
                                65535 && (e = f)
                        } catch (e) {}
                        s.push({
                            hostName: o,
                            ip: l,
                            port: e,
                            cc: c,
                            score: d,
                            ping: u,
                            speed: h,
                            sessions: Number.isFinite(p) ? p : 0
                        })
                    }
                }
            }
        }
    }
    return s
}

function selectBalancedSstpCandidates(e, t = DEFAULT_SSTP_COUNTRIES, a =
    SSTP_PROBE_LIMIT_DEFAULT) {
    var r = Math.max(1, Math.min(36, Number(a) || SSTP_PROBE_LIMIT_DEFAULT)),
        n = new Map;
    for (const p of t) n.set(p, []);
    for (const d of e) {
        var s = n.get(d.cc);
        s && s.push(d)
    }
    for (const u of n.values()) u.sort((e, t) => (443 === e.port ? 0 : 1) - (
        443 === t.port ? 0 : 1) || t.score - e.score || e.ping - t.ping);
    for (var i = [], o = new Map(t.map(e => [e, 0])); i.length < r;) {
        let e = !1;
        for (const h of t) {
            if (r <= i.length) break;
            var l = n.get(h),
                c = o.get(h) || 0;
            l && c < l.length && (i.push(l[c]), o.set(h, c + 1), e = !0)
        }
        if (!e) break
    }
    return i
}
async function probeSstpCandidate(s, i = SSTP_PROBE_TIMEOUT_MS) {
    const o = Date.now();
    let l = null,
        c = null,
        p = "init";
    let t = null;
    var e = (async () => {
        p = "tcp";
        var e = await getSocketConnect(),
            t = s.port || 443,
            e = (await (l = e({
                hostname: s.ip,
                port: t
            }, {
                allowHalfOpen: !1
            })).opened, p = "tls", isIPv4(s.ip) ? "" : s.ip),
            e = (await (c = new TlsClient(l, {
                    serverName: e,
                    insecure: !0,
                    timeout: i
                })).handshake(), p = "write", 443 === t ? s.ip :
                s.ip + ":" + t),
            e = textEncoder.encode(`SSTP_DUPLEX_POST /sra_{BA195980-CD49-458b-9E23-C84EE0ADCD75}/ HTTP/1.1\r
Host: ${e}\r
Content-Length: 18446744073709551615\r
SSTPCORRELATIONID: {${crypto.randomUUID()}}\r
\r
`),
            a = new Uint8Array([16, 1, 0, 14, 0, 1, 0, 1, 0, 1,
                0, 6, 0, 1
            ]);
        await c.write(concatBytes(e, a)), p = "http_read";
        let r = "";
        for (; r.length < 4096;) {
            var n = await c.read();
            if (!n) break;
            if (n.byteLength) {
                var n = (r += textDecoder.decode(n, {
                    stream: !0
                })).indexOf("\n");
                if (-1 !== n) return n = r.slice(0, n).replace(
                        /\r$/, ""),
                    /^HTTP\/1\.[01]\s+200(?:\s|$)/i.test(
                    n) ? {
                        ok: !0,
                        node: {
                            host: s.ip,
                            port: t,
                            user: "vpn",
                            pass: "vpn",
                            cc: s.cc,
                            ping: s.ping,
                            rtt: Math.max(1, Date.now() -
                                o),
                            speed: s.speed,
                            score: s.score,
                            sessions: s.sessions
                        }
                    } : {
                        ok: !1,
                        err: n || "non-200"
                    }
            }
        }
        return {
            ok: !1,
            err: "empty_http_resp"
        }
    })().catch(e => ({
        ok: !1,
        err: e?.message || String(e)
    }));
    try {
        return await Promise.race([e, new Promise(e => {
            t = setTimeout(() => e({
                ok: !1,
                err: "timeout@" + p
            }), i)
        })])
    } catch (e) {
        return {
            ok: !1,
            err: e?.message || String(e)
        }
    } finally {
        t && clearTimeout(t);
        try {
            Promise.resolve(c ? c.close() : l?.close?.()).catch(() => {})
        } catch (e) {}
    }
}
async function syncSstpPool(e, t = !1) {
    var a = e?.KV || e?.kv;
    if (!a) return {
        skipped: !0,
        reason: "no_kv"
    };
    if ("0" === e.SSTP_SYNC) return {
        skipped: !0,
        reason: "disabled"
    };
    var r = (e.VPNGATE_URL || DEFAULT_VPNGATE_URL).trim(),
        n = "0" !== e.VPNGATE_FALLBACK && r !== FALLBACK_VPNGATE_URL;
    let s = "",
        i = "vpngate-pool";
    try {
        var o = await fetch(r, {
            headers: {
                "User-Agent": "SubHub-SSTP/3.3"
            },
            signal: AbortSignal.timeout(8e3)
        });
        o.ok && (s = await o.text())
    } catch (e) {}
    if (!s && n) try {
        var l = await fetch(FALLBACK_VPNGATE_URL, {
            headers: {
                "User-Agent": "SubHub-SSTP/3.3"
            },
            signal: AbortSignal.timeout(8e3)
        });
        l.ok && (s = await l.text(), i = "vpngate-iphone")
    } catch (e) {}
    if (!s) return {
        skipped: !0,
        reason: "fetch_failed"
    };
    r = resolveSstpCountries(e), o = Math.max(1, Number(e
        .SSTP_MAX_SESSIONS) || 40), n = Math.max(1, Math.min(36, Number(
        e.SSTP_PROBE_LIMIT) || SSTP_PROBE_LIMIT_DEFAULT));
    const c = Math.max(1e3, Math.min(8e3, Number(e.SSTP_PROBE_TIMEOUT_MS) ||
        SSTP_PROBE_TIMEOUT_MS));
    var l = parseVpngateCandidates(s, r, o),
        p = selectBalancedSstpCandidates(l, r, n);
    if (!p.length) return {
        skipped: !0,
        reason: "no_candidates",
        parsed: l.length
    };
    var d = [],
        u = [];
    for (let e = 0; e < p.length; e += SSTP_PROBE_CONCURRENCY) {
        var h = p.slice(e, e + SSTP_PROBE_CONCURRENCY),
            f = await Promise.all(h.map(e => probeSstpCandidate(e, c)));
        for (let e = 0; e < f.length; e++) {
            var m = f[e];
            m && m.ok && m.node ? d.push(m.node) : u.length < 4 && u.push(
                `${h[e].ip}:${h[e].port||443} ` + (m?.err || "fail"))
        }
    }
    if (d.sort((e, t) => t.score - e.score || e.rtt - t.rtt), 0 === d
        .length) return {
        skipped: !t,
        probed: p.length,
        alive: 0,
        preserved: !0,
        errors: u
    };
    let g = null;
    try {
        g = await a.get(OUTBOUND_POOL_KV_KEY, {
            type: "json"
        })
    } catch (e) {}
    var e = g && "object" == typeof g.pools && g.pools ? g.pools : {},
        o = {
            version: 1,
            updated: Date.now(),
            source: i,
            countries: r,
            pools: {
                ...e,
                sstp: d
            }
        },
        b = (await a.put(OUTBOUND_POOL_KV_KEY, JSON.stringify(o)),
            outboundsMemCache = {
                data: o,
                at: Date.now()
            }, {});
    for (const y of d) b[y.cc] = (b[y.cc] || 0) + 1;
    return {
        skipped: !1,
        source: i,
        parsed: l.length,
        probed: p.length,
        alive: d.length,
        byCountry: b,
        updated: o.updated
    }
}
async function getOutboundPoolData(e) {
    if (outboundsMemCache.data && Date.now() - outboundsMemCache.at <
        OUTBOUNDS_MEM_TTL_MS) return outboundsMemCache.data;
    e = e?.KV || e?.kv;
    if (!e) return {
        version: 1,
        updated: 0,
        source: "none",
        countries: DEFAULT_SSTP_COUNTRIES,
        pools: {
            sstp: []
        }
    };
    let t = null;
    try {
        t = await e.get(OUTBOUND_POOL_KV_KEY, {
            type: "json"
        })
    } catch (e) {}
    return t && "object" == typeof t && "object" == typeof t.pools || (t = {
        version: 1,
        updated: 0,
        source: "empty",
        countries: DEFAULT_SSTP_COUNTRIES,
        pools: {
            sstp: []
        }
    }), outboundsMemCache = {
        data: t,
        at: Date.now()
    }, t
}
async function collectSubnetsToPool(e, t, a, r, n, s = null, i = !1) {
    var o;
    return (e?.KV || e?.kv) && t && (n = await readConfigJson(e, r, n,
        "SubHub-Version/3.3", !1, t.id, t.name || ""), {
        list: t,
        fresh: n,
        apiChanged: a,
        hasLocal: r
    } = await fetchAllBestIPs(e, t.id, n, a, r, {
        allowRandom: !1,
        ctx: s
    }), t.length) ? a || r || i ? (s = extractIPsAndCIDRs(t), o = [], (
        a || r) && o.push(recordGlobalCIDRs(e, s.cidr4Map, s
        .cidr64Map, s.cidr48Map, n)), (a || i) && o.push(
        recordPermCIDRs(e, s)), o.length && await Promise.all(o), {
        ips: t.length,
        cidr4: Object.keys(s.cidr4Map).length,
        cidr48: Object.keys(s.cidr48Map).length,
        cidr64: Object.keys(s.cidr64Map).length,
        skipped: !1
    }) : {
        ips: t.length,
        cidr4: 0,
        cidr48: 0,
        cidr64: 0,
        skipped: !0
    } : {
        ips: 0,
        cidr4: 0,
        cidr48: 0,
        cidr64: 0,
        skipped: !0
    }
}

function computeFullNodePath(e, t = "") {
    var a = "{{IP:PORT}}",
        r = e.反代?.路径模板?. [e.反代?.SOCKS5?.启用?.toUpperCase()];
    let n = "",
        s = (r && e.反代?.SOCKS5?.账号 ? n = (e.反代.SOCKS5.全局 ? r.全局 : r.标准).replace(
                a, e.反代.SOCKS5.账号) : e.反代?.PROXYIP && "auto" !== e.反代.PROXYIP &&
            (n = (e.反代?.路径模板?.PROXYIP || "proxyip=" + a).replace(a, e.反代
                .PROXYIP)), "");
    n.includes("?") && ([n, s] = n.split("?"));
    var r = (e.PATH || "/").replace(n, "").replace("//", "/"),
        [a, ...r] = ("/" === r ? "" : r.replace(/\/+(?=\?|$)/, "").replace(
            /\/+$/, "")).split("?"),
        i = [],
        o = [];
    for (const l of r.join("?").split("&").filter(Boolean))(/^ed=/i.test(l) ?
        o : i).push(l);
    s && i.push(...s.split("&").filter(Boolean)), t && i.push(...t.split("&")
        .filter(Boolean)), e.启用0RTT && !o.length && o.push("ed=2560");
    r = [...i, ...o], t = r.length ? "?" + r.join("&") : "";
    e.完整节点路径 = (a || "/") + (a && n ? "/" : "") + n + t
}
async function readConfigJson(e, t, a, r = "Mozilla/5.0", n = !1, s = "default",
    i = "") {
    var o = e.KV || e.kv,
        l = getSubKVKeys(s)["configKey"],
        c = {
            maxConnections: 4,
            maxConcurrency: 0,
            cMaxReuseTimes: 0,
            hMaxRequestTimes: 0,
            hMaxReusableSecs: 3600,
            hKeepAlivePeriod: 0
        };
    let p = "default" === s ? "edgetunnel" : "SubHub";
    if (i) p = i;
    else if ("default" !== s && o) try {
        var d = (await o.get("subs_list.json", {
            type: "json"
        }))?.find(e => e.id === s);
        d?.name && (p = d.name)
    } catch (e) {}
    i = {
        TIME: (new Date).toISOString(),
        HOST: t,
        HOSTS: [t],
        UUID: a,
        PATH: "/",
        ALPN: "",
        "协议类型": "vless",
        "传输协议": "ws",
        "gRPC模式": "gun",
        gRPCUserAgent: r,
        "跳过证书验证": !1,
        "启用0RTT": !1,
        "TLS分片": null,
        "随机路径": !1,
        ECH: !1,
        ECHConfig: {
            DNS: "https://dns.alidns.com/dns-query",
            SNI: "cloudflare-ech.com"
        },
        "连接复用": {
            "启用": !1,
            xmux: {
                ...c
            }
        },
        SS: {
            "加密方式": "aes-128-gcm",
            TLS: !0
        },
        Fingerprint: "chrome",
        "优选订阅生成": {
            local: !0,
            "本地IP库": {
                "随机IP": !0,
                "随机数量": 16,
                "指定端口": -1
            },
            SUBNAME: p,
            SUBUpdateTime: 3,
            TOKEN: await MD5MD5(t + a)
        },
        "订阅转换配置": {
            SUBAPI: DEFAULT_SUBAPI,
            SUBCONFIG: DEFAULT_SUBCONFIG,
            SUBEMOJI: !1,
            SUBLIST: !1,
            UDP: !1,
            XUDP: !1,
            TLS13: !1,
            APPEND_TYPE: !1,
            SORT: !1,
            EXPAND: !0
        },
        "反代": {
            PROXYIP: "auto",
            SOCKS5: {
                "启用": null,
                "全局": !1,
                "账号": ""
            },
            "路径模板": {
                PROXYIP: "proxyip={{IP:PORT}}",
                SOCKS5: {
                    "全局": "socks5://{{IP:PORT}}",
                    "标准": "socks5={{IP:PORT}}"
                },
                HTTP: {
                    "全局": "http://{{IP:PORT}}",
                    "标准": "http={{IP:PORT}}"
                },
                HTTPS: {
                    "全局": "https://{{IP:PORT}}",
                    "标准": "https={{IP:PORT}}"
                }
            }
        }
    };
    let u = i;
    if (o) try {
        var h = await o.get(l);
        !h || n ? await o.put(l, JSON.stringify(i, null, 2)) : u = JSON
            .parse(h)
    } catch (e) {}
    u.订阅转换配置 = {
        ...i.订阅转换配置,
        ...u.订阅转换配置 || {}
    }, u.连接复用 = {
        "启用": !1,
        ...u.连接复用 || {},
        xmux: {
            ...c,
            ...u.连接复用?.xmux || {}
        }
    }, u.ECHConfig = {
        ...i.ECHConfig,
        ...u.ECHConfig || {}
    }, u.SS = {
        ...i.SS,
        ...u.SS || {}
    }, u.反代 = {
        ...i.反代,
        ...u.反代 || {},
        "路径模板": {
            ...i.反代.路径模板,
            ...u.反代?.路径模板 || {}
        }
    }, u.优选订阅生成 = {
        ...i.优选订阅生成,
        ...u.优选订阅生成 || {}
    };
    d = u.优选订阅生成, n = d.追加来源与类型;
    return void 0 === d.追加时间戳 && (d.追加时间戳 = !0), void 0 === d.追加源别名 && (d
            .追加源别名 = !1 !== n), void 0 === d.追加IP类型 && (d.追加IP类型 = !1 !==
        n), void 0 === d.去除原有别名 && (d.去除原有别名 = !0 === d.去除源别名), delete d
        .追加来源与类型, delete d.去除源别名, u.HOST = u.HOST || t, Array.isArray(u
            .HOSTS) && u.HOSTS.length || (u.HOSTS = e.HOST ? (
                await parseLinesToArray(e.HOST)).map(e => e.toLowerCase()
                .replace(/^https?:\/\//, "").split("/")[0].split(":")[0]) :
            [t]), u.UUID = u.UUID || a, u.PATH = e.PATH ? e.PATH.startsWith(
            "/") ? e.PATH : "/" + e.PATH : u.PATH || "/", u.ALPN = u.ALPN ||
        "", u.gRPC模式 = u.gRPC模式 || "gun", u.gRPCUserAgent = u
        .gRPCUserAgent || r, u.Fingerprint = u.Fingerprint || "chrome", u
        .协议类型 = u.协议类型 || "vless", u.传输协议 = u.传输协议 || "ws", u.优选订阅生成
        .TOKEN || (u.优选订阅生成.TOKEN = await MD5MD5(t + u.UUID)),
        computeFullNodePath(u), u
}

function getTransportConfig(e = {}) {
    var t = "grpc" === e.传输协议,
        a = e.UUID || "",
        [a, r] = 32 <= a.length ? [a.slice(1, 7), "_" + a.slice(25, 31)] : [
            "user_xpad", "_xpad"
        ],
        a = {
            xPaddingObfsMode: !0,
            xPaddingMethod: "tokenish",
            xPaddingPlacement: "queryInHeader",
            xPaddingHeader: a,
            xPaddingKey: r
        };
    return !0 === e.连接复用?.启用 && e.连接复用?.xmux && (a.xmux = e.连接复用.xmux), {
        type: t ? "grpc&mode=" + ("multi" === e.gRPC模式 ? "multi" : "gun") :
            "xhttp" === e.传输协议 ? "xhttp&mode=stream-one&extra=" +
            encodeURIComponent(JSON.stringify(a)) : "ws",
        pathFieldName: t ? "serviceName" : "path",
        hostFieldName: t ? "authority" : "host"
    }
}

function getTransportPathValue(e = {}, t = "/") {
    t = e.随机路径 ? randomizePath(t) : t;
    return "grpc" === e.传输协议 ? t.split("?")[0] || "/" : t
}

function randomizePath(e = "/") {
    var t = ["about", "api", "app", "assets", "blog", "data", "docs", "feed",
        "index", "live", "media", "news", "static", "stream", "view"
    ].sort(() => .5 - Math.random()).slice(0, 2).join("/");
    return "/" === e ? "/" + t : "/" + (t + e.replace("/?", "?"))
}
async function MD5MD5(e) {
    var t = new TextEncoder,
        e = Array.from(new Uint8Array(await crypto.subtle.digest("MD5", t
            .encode(e)))).map(e => e.toString(16).padStart(2, "0")).join(
        "");
    return Array.from(new Uint8Array(await crypto.subtle.digest("MD5", t
        .encode(e.slice(7, 27))))).map(e => e.toString(16).padStart(2,
        "0")).join("").toLowerCase()
}

function base64SecretEncode(e, t) {
    var a = new TextEncoder,
        r = a.encode(e),
        n = a.encode(t);
    let s = "";
    for (let e = 0; e < r.length; e++) s += String.fromCharCode(r[e] ^ n[e % n
        .length]);
    return btoa(s)
}
async function parseLinesToArray(e) {
    return e && "string" == typeof e ? e.split(/[\r\n]+/).map(e => e.trim())
        .filter(Boolean) : []
}

function replaceWildcardChars(e) {
    return e.includes("*") ? e.replace(/\*/g, () => Math.random().toString(36)
        .slice(2, 3)) : e
}

function detectCnIsp(e) {
    return {
        4134: "ct",
        4809: "ct",
        4811: "ct",
        4812: "ct",
        4815: "ct",
        4837: "cu",
        4814: "cu",
        9929: "cu",
        9808: "cmcc",
        56040: "cmcc",
        56041: "cmcc",
        56042: "cmcc"
    } [String(e?.cf?.asn || "")] || "cf"
}
async function generateRandomIPs(e, t = 16, a = -1) {
    const r = [443, 2053, 2083, 2087, 2096, 8443],
        n = ["104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13",
            "162.159.0.0/16"
        ];
    t = Array.from({
            length: t
        }, (e, t) =>
        `${(e=>{var[e,t]=e.split("/"),t=32-parseInt(t,10),e=((e.split(".").reduce((e,t,a)=>e|parseInt(t,10)<<24-8*a,0)&4294967295<<t>>>0)>>>0)+Math.floor(Math.random()*2**t)>>>0;return[e>>>24&255,e>>>16&255,e>>>8&255,255&e].join(".")})(n[Math.floor(Math.random()*n.length)])}:${-1===a?r[Math.floor(Math.random()*r.length)]:a}#官方优选` +
        (t + 1));
    return [t, t.join("\n")]
}

function fnv1a(t) {
    let a = 2166136261;
    for (let e = 0; e < t.length; e++) a ^= t.charCodeAt(e), a = Math.imul(a,
        16777619) >>> 0;
    return a.toString(16).padStart(8, "0")
}
async function fetchBestIpApi(e, t = 0, h = "", f = !0, a = null, r = null) {
    var n = [],
        s = [],
        i = new Set,
        o = a?.KV || a?.kv;
    const m = formatStamp(Date.now(), tzOffsetOf(a));
    let g = {};
    if (o) try {
        g = await o.get("src_meta.json", {
            type: "json"
        }) || {}
    } catch (e) {}
    let b = !1;
    a = e.map(async t => {
        try {
            var a = t.indexOf("#"),
                r = (-1 < a ? t.slice(0, a) : t).trim(),
                n = -1 < a ? parseNoteWithOverrides(t.slice(a +
                    1)) : {
                    tag: "",
                    ov: {}
                },
                s = f ? n.tag : "",
                i = n.ov;
            let e = r.replace(/^sub:\/\//i, "https://");
            e.startsWith("http") || (e = "https://" + e);
            var o, l, c, p, d, u = new URL(e);
            return !h || u.hostname !== h && u.host !== h ? (o =
                await fetch(e, {
                    headers: {
                        "User-Agent": "SubHub/3.3"
                    },
                    signal: AbortSignal.timeout(3500)
                })).ok ? (c = fnv1a((l =
                await parseLinesToArray(await o
                    .text())).filter(e => e && !e
                .startsWith("#")).sort().join("\n")), (
                d = !(p = g[r]) || p.h !== c) && (g[
            r] = {
                h: c,
                n: l.length,
                c: m
            }, b = !0), {
                lines: l,
                sourceTag: s,
                sourceOv: i,
                changed: d
            }) : null : null
        } catch (e) {
            return null
        }
    });
    for (const y of await Promise.allSettled(a))
        if ("fulfilled" === y.status && y.value && Array.isArray(y.value
                .lines)) {
            var l, {
                lines: c,
                sourceTag: p,
                sourceOv: d,
                changed: u
            } = y.value;
            for (const v of c) v.includes("://") ? s.push(attachSourceTag(v,
                p, !1, d)) : (v.includes(".") || v.includes(":")) && (n
                .push(attachSourceTag(v, p, !0, d)), u) && (l =
                parseItemToAddr(v)) && i.add(l)
        } return b && o && (e = o.put("src_meta.json", JSON.stringify(g))
        .catch(() => {}), r?.waitUntil ? r.waitUntil(e) : await e), [n,
        s, [], i, b
    ]
}

function patchClashConfig(e, t = {}) {
    const a = t?.UUID || null;
    var r = Boolean(t?.ECH),
        n = Array.isArray(t?.HOSTS) ? [...t.HOSTS] : [];
    const s = t?.ECHConfig?.SNI || null;
    var i = t?.ECHConfig?.DNS;
    const o = Boolean(a && r),
        l = "string" == typeof t?.gRPCUserAgent && t.gRPCUserAgent.trim() ? t
        .gRPCUserAgent.trim() : null,
        c = "grpc" === t?.传输协议 && Boolean(l);
    let p = e.replace(/mode:\s*Rule\b/g, "mode: rule");
    if (o && i && (p = p.replace(/(dns:\n)/, `$1 nameserver-policy:
 '${n.join("', '")}': ${i}
`)), c || o) {
        const u = p.split("\n"),
            h = [];
        let e = !1,
            t = [];
        var d = () => {
            if (t.length) {
                let e = t.join("\n");
                e.includes(a) && (c && e.includes("type: grpc") && (e = e
                    .replace(
                        /(grpc-opts:\n(?:\s+.*\n)*?\s+grpc-service-name:[^\n]*)/, `$1
 headers:
 User-Agent: ` + JSON.stringify(l))), o) && (e = e.replace(
                    /((?:uuid|password):\s*[^\n]+)/, `$1
 ech: true
 ech-opts:
 enable: true
 sni: ` + s)), h.push(e), t = []
            }
        };
        for (const f of u)(/^proxies:\s*$/.test(f) ? (e = !0, h) : e ?
            /^[a-zA-Z0-9_-]+:\s*$/.test(f) ? (d(), e = !1, h) : (
                /^\s*-\s*\{?name:/.test(f) && d(), t) : h).push(f);
        d(), p = h.join("\n")
    }
    return p
}
async function patchSingboxConfig(t, e = {}) {
    try {
        var a = JSON.parse(t),
            r = e?.UUID;
        if (Array.isArray(a.outbounds))
            for (const n of a.outbounds) r && n.uuid !== r && n.password !==
                r || (e.跳过证书验证 && (n.tls = {
                        enabled: !0,
                        ...n.tls || {},
                        insecure: !0
                    }), e.ECH && (n.tls = {
                        enabled: !0,
                        ...n.tls || {},
                        ech: {
                            enabled: !0,
                            pq_signature_schemes_enabled: !0,
                            dynamic_record_sizing_disabled: !1
                        }
                    }), e.gRPCUserAgent && "vless" === n.type && "grpc" ===
                    n.transport?.type && (n.transport.headers = {
                        ...n.transport.headers || {},
                        "User-Agent": e.gRPCUserAgent
                    }));
        return JSON.stringify(a, null, 2)
    } catch (e) {
        return t
    }
}

function renderLoginHTML(e = "") {
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>SubHub 管理登录</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}.card{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:32px;width:100%;max-width:400px;box-shadow:0 10px 25px -5px rgba(0,0,0,.4)}h1{font-size:24px;font-weight:700;text-align:center;margin-bottom:8px;color:#38bdf8}p.desc{font-size:14px;text-align:center;color:#94a3b8;margin-bottom:24px}.input-group{margin-bottom:20px}label{display:block;font-size:13px;font-weight:600;margin-bottom:8px;color:#cbd5e1}input{width:100%;padding:12px 16px;background:#0f172a;border:1px solid #334155;border-radius:8px;color:#fff;font-size:15px;outline:none}input:focus{border-color:#38bdf8}button{width:100%;padding:12px;background:#0284c7;border:none;border-radius:8px;color:#fff;font-size:16px;font-weight:600;cursor:pointer}button:hover{background:#0369a1}.error{background:rgba(239,68,68,.15);border:1px solid #ef4444;color:#fca5a5;padding:10px;border-radius:8px;font-size:13px;margin-bottom:16px;text-align:center}</style></head><body><div class="card"><h1>SubHub 控制台</h1><p class="desc">多订阅转换与优选配置中枢</p>${e?`<div class="error">${escapeHtml(e)}</div>`:""}<form method="POST" action="/login"><div class="input-group"><label for="password">管理员密码</label><input type="password" id="password" name="password" placeholder="请输入 ADMIN 密码" required autofocus /></div><button type="submit">登 录</button></form></div></body></html>`
}

function renderAdminHTML(t, e, a, r, n) {
    const s = e.find(e => e.id === t) || e[0];
    var i = "default" === s.id,
        o = a.订阅转换配置 || {},
        l = (a.ALPN || "").trim(),
        c = ["", "h2,http/1.1", "h2", "http/1.1", "h3"].includes(l),
        p = (s.token ?? a.优选订阅生成?.TOKEN ?? "").trim();
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>SubHub 管理面板</title> <style>:root{--bg-main:#0b0f19;--bg-card:#151d2f;--bg-input:#0b1120;--border:#243049;--accent:#38bdf8;--success:#10b981;--danger:#ef4444;--text-main:#f8fafc;--text-muted:#94a3b8}*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg-main);color:var(--text-main);line-height:1.5;padding:16px;min-height:100vh}.container{max-width:960px;margin:0 auto}header{display:flex;justify-content:space-between;align-items:center;padding:16px 0 24px;border-bottom:1px solid var(--border);margin-bottom:24px;flex-wrap:wrap;gap:12px}.logo{font-size:22px;font-weight:800;color:var(--accent)}.user-bar{display:flex;align-items:center;gap:12px;font-size:14px}.logout-btn{color:var(--text-muted);text-decoration:none;padding:6px 12px;border:1px solid var(--border);border-radius:6px}.logout-btn:hover{border-color:var(--danger);color:var(--danger)}.sub-tabs-card,.form-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:20px;margin-bottom:20px}.sub-tabs-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px}.sub-tabs{display:flex;flex-wrap:wrap;gap:8px}.tab-item{padding:8px 16px;background:var(--bg-input);border:1px solid var(--border);border-radius:8px;color:var(--text-muted);font-size:14px;font-weight:600;text-decoration:none;display:flex;align-items:center;gap:6px}.tab-item.active{background:#0284c7;border-color:#38bdf8;color:#fff}.btn-create-sub{background:#1e293b;border:1px dashed #475569;color:#38bdf8;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}.link-box{background:linear-gradient(140deg,rgba(56,189,248,.09) 0%,rgba(16,185,129,.06) 55%,rgba(15,23,42,0) 100%);border:1px solid rgba(56,189,248,.24);border-radius:14px;padding:16px 18px 18px;margin-bottom:24px}.link-box-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:9px}.link-box-title{font-size:12px;font-weight:700;color:#94a3b8;letter-spacing:.06em}.link-box-tip{font-size:11px;color:#64748b}.link-main{display:flex;gap:10px;align-items:stretch}.short-url{flex:1 1 auto;min-width:0;display:flex;align-items:center;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;font-weight:600;color:#7dd3fc;background:rgba(2,6,23,.6);border:1px solid rgba(56,189,248,.26);padding:10px 13px;border-radius:9px;word-break:break-all;line-height:1.4}.btn-copy-main{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;background:#0284c7;color:#fff;border:none;border-radius:9px;padding:0 18px;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .15s,transform .12s}.btn-copy-main:hover{background:#0369a1}.btn-copy-main:active{transform:translateY(1px)}.export-grid{display:grid;grid-template-columns:84px minmax(0,1fr);gap:9px 14px;margin-top:16px;padding-top:15px;border-top:1px solid rgba(148,163,184,.14)}.export-label{display:flex;align-items:center;font-size:12px;font-weight:600;color:#94a3b8;white-space:nowrap}.export-chips{display:flex;flex-wrap:wrap;gap:7px;min-width:0}.chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border-radius:999px;background:rgba(15,23,42,.7);border:1px solid #243049;color:#cbd5e1;font-size:12.5px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap;transition:border-color .15s,color .15s,background .15s,transform .12s}.chip:hover{border-color:#38bdf8;color:#e0f2fe;background:rgba(2,132,199,.18)}.chip:active{transform:translateY(1px)}.chip .sub{color:#64748b;font-weight:500}.chip .dot{width:6px;height:6px;border-radius:50%;flex:0 0 auto;background:#38bdf8}.chip .dot.b{background:#38bdf8}.chip .dot.p{background:#c084fc}.chip .dot.g{background:#34d399}.chip.green{border-color:rgba(5,150,105,.5);background:rgba(6,78,59,.32);color:#6ee7b7}.chip.green:hover{border-color:#34d399;background:rgba(6,95,70,.5);color:#a7f3d0}.chip.green .dot{background:#34d399}.chip .num{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:16px;padding:0 5px;margin-left:2px;border-radius:5px;background:rgba(148,163,184,.16);color:#cbd5e1;font-size:10.5px;font-weight:700;font-variant-numeric:tabular-nums}.chip.ghost{background:transparent;border-style:dashed;color:#94a3b8;font-size:11.5px;padding:0 10px}.chip.ghost:hover{border-color:#38bdf8;color:#e0f2fe;background:rgba(2,132,199,.12)}.btn-mini{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:7px;background:rgba(15,23,42,.7);border:1px solid #243049;color:#94a3b8;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;transition:border-color .15s,color .15s,background .15s}.btn-mini:hover{border-color:#38bdf8;color:#e0f2fe;background:rgba(2,132,199,.14)}.btn-mini:disabled{opacity:.55;cursor:default}.btn-chip{font-size:12px;padding:5px 10px;border-radius:6px;background:var(--bg-input);border:1px solid var(--border);color:var(--text-main);cursor:pointer;text-decoration:none}.btn-chip:hover{border-color:var(--accent);color:var(--accent)}@media(max-width:560px){.export-grid{grid-template-columns:1fr;gap:7px}.export-label{margin-top:4px}.link-main{flex-direction:column}.btn-copy-main{height:40px;justify-content:center}}.section-title{font-size:16px;font-weight:700;margin-bottom:14px;color:#e2e8f0;display:flex;align-items:center;justify-content:space-between;border-left:3px solid var(--accent);padding-left:8px}.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-bottom:16px}.form-group{display:flex;flex-direction:column;gap:6px}label{font-size:13px;font-weight:600;color:#cbd5e1;display:flex;justify-content:space-between;align-items:center}label span.tip{font-weight:normal;color:var(--text-muted);font-size:12px}input,select,textarea{width:100%;padding:10px 14px;background:var(--bg-input);border:1px solid var(--border);border-radius:8px;color:#fff;font-size:14px;outline:none}input:focus,select:focus,textarea:focus{border-color:var(--accent)}textarea{font-family:monospace;min-height:140px;resize:vertical}.checkbox-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;padding:14px;background:rgba(0,0,0,.25);border-radius:10px;border:1px solid var(--border)}.checkbox-label{display:flex;align-items:flex-start;justify-content:flex-start;gap:8px;cursor:pointer;font-size:13px;color:#e2e8f0;line-height:1.45}.checkbox-label input{width:auto;margin-top:2px;flex:0 0 auto}.opt-row{display:flex;flex-wrap:wrap;gap:10px 24px;margin-bottom:14px}.footer-bar{position:sticky;bottom:16px;z-index:50;display:flex;justify-content:space-between;align-items:center;background:rgba(30,41,59,.95);backdrop-filter:blur(10px);border:1px solid #334155;padding:12px 20px;border-radius:12px;margin-top:24px}.btn-save{background:var(--success);color:#fff;border:none;padding:10px 24px;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer}.btn-danger{background:transparent;border:1px solid var(--danger);color:var(--danger);padding:8px 14px;border-radius:8px;font-size:13px;cursor:pointer}.btn-danger:hover{background:var(--danger);color:#fff}.btn-secondary{background:var(--bg-input);border:1px solid var(--border);color:#cbd5e1;padding:8px 14px;border-radius:8px;font-size:13px;cursor:pointer}.modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.8);backdrop-filter:blur(4px);z-index:99999;display:none;align-items:center;justify-content:center;padding:16px}.modal-overlay.active{display:flex!important}.modal-card{background:#16161a;border:1px solid #2a2a32;border-radius:14px;padding:22px 24px;width:100%;max-width:440px}.modal-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.modal-title{font-size:19px;font-weight:700;color:#fff}.modal-close{background:none;border:none;color:#9ca3af;font-size:22px;cursor:pointer}.modal-select{border:2px solid #8b5cf6;border-radius:8px;background:#222228;padding:11px 14px;color:#fff;width:100%;margin-bottom:14px}.modal-custom-input{display:none;margin-bottom:14px}.test-result-badge{font-size:13px;padding:8px 12px;border-radius:8px;margin-bottom:14px;display:none}.test-result-badge.loading{display:block;background:rgba(56,189,248,.15);color:#38bdf8;border:1px solid #0284c7}.test-result-badge.success{display:block;background:rgba(16,185,129,.15);color:#34d399;border:1px solid #059669}.test-result-badge.error{display:block;background:rgba(239,68,68,.15);color:#f87171;border:1px solid #dc2626}.modal-actions{display:flex;gap:10px}.btn-modal-test{flex:1;background:#2563eb;color:#fff;border:none;padding:11px;border-radius:8px;font-weight:700;cursor:pointer}.btn-modal-confirm{flex:1;background:#92400e;color:#fff;border:none;padding:11px;border-radius:8px;font-weight:700;cursor:pointer}.btn-modal-cancel{flex:1;background:#27272a;color:#d4d4d8;border:none;padding:11px;border-radius:8px;font-weight:600;cursor:pointer}#toast{position:fixed;top:20px;right:20px;z-index:999999;padding:12px 20px;border-radius:8px;font-weight:600;font-size:14px;display:none;box-shadow:0 10px 20px rgba(0,0,0,.3)}#toast.success{background:#059669;color:#fff}#toast.error{background:#dc2626;color:#fff}</style> </head><body><div class="container"><header><div class="logo">⚡ SubHub 订阅转换中枢</div><div class="user-bar"><span>已认证</span><a href="/logout" class="logout-btn">退出登录</a></div></header><div class="sub-tabs-card"><div class="sub-tabs-header"><span style="font-weight:700;font-size:14px;color:#94a3b8;">📑 配置切换与管理：</span><button type="button" class="btn-create-sub" onclick="createSub()">➕ 新建配置</button></div><div class="sub-tabs"> ${e.map(e=>`<a href="/admin?sub=${encodeURIComponent(e.id)}" class="tab-item ${e.id===s.id?"active":""}"><span>${escapeHtml(e.name)}</span><span style="opacity:.7;font-size:11px;">(/${escapeHtml(e.path)})</span></a>`).join("")} </div></div><div class="form-card" style="border-left:3px solid var(--accent);background:#131b2e;"><div class="section-title"><span>⚙️ 当前订阅基础设定</span> ${i?"":'<button type="button" class="btn-danger" style="padding:4px 10px;font-size:12px;" onclick="deleteSub()">🗑️ 删除此订阅</button>'} </div><div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));"><div class="form-group"><label>配置名称</label><input type="text" id="subName" value="${escapeHtml(s.name)}" oninput="updateLinkDisplays()" /></div><div class="form-group"><label>访问短链路径 (Path)</label><div style="display:flex;align-items:center;gap:4px;"><span style="color:var(--text-muted);font-weight:700;">/</span> ${i?'<input type="text" id="subPath" value="sub" readonly disabled style="opacity:.75;cursor:not-allowed;" />':`<input type="text" id="subPath" value="${escapeHtml(s.path)}" oninput="updateLinkDisplays()" />`} </div></div><div class="form-group"><label><span>订阅鉴权 Token</span><span style="display:flex;gap:6px;"><button type="button" class="btn-chip" style="padding:1px 7px;font-size:11px;" onclick="genSubToken()">🎲 随机</button><button type="button" class="btn-chip" style="padding:1px 7px;font-size:11px;" onclick="defaultSubToken()">🔄 默认</button></span></label><input type="text" id="subToken" value="${escapeHtml(p)}" oninput="updateLinkDisplays()" placeholder="留空则短链免密访问" /></div></div></div><div class="link-box"><div class="link-box-head"><span class="link-box-title">当前订阅链接与资产导出</span><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><span class="link-box-tip">点标签复制链接，数字为热库已沉淀网段数</span><button id="btn-refresh-cidr" type="button" class="btn-mini" onclick="loadGlobalCidrStats(true)">🔄 刷新统计</button></div></div><div class="link-main"><div class="short-url" id="shortUrlDisplay">https://${n}/${escapeHtml(s.path)}${p?"?token="+escapeHtml(p):""}</div><button type="button" class="btn-copy-main" onclick="copyCurrentShortUrl()">📋 复制链接</button></div><div class="export-grid"><div class="export-label">客户端订阅</div><div class="export-chips"><a id="btn-export-clash" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'clash')">Clash<span class="sub">Meta / Mihomo</span></a><a id="btn-export-singbox" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'singbox')">Sing-box</a><a id="btn-export-surge" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'surge')">Surge</a><a id="btn-export-b64" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'b64')">通用 Base64</a><a id="btn-export-raw" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'raw')">纯节点 (Raw)</a></div><div class="export-label">IP 与网段</div><div class="export-chips"><a id="btn-export-ip4" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'yxip-v4')">纯 IPv4</a><a id="btn-export-ip6" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'yxip-v6')">纯 IPv6</a><a id="btn-export-cidr4" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'cidr4')">/24 网段</a><a id="btn-export-cidr48" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'cidr48')">/48 聚合</a><a id="btn-export-cidr64" class="chip" href="javascript:void(0)" onclick="copyClientUrl(event,'cidr64')">/64 细分</a></div><div class="export-label">永续池</div><div class="export-chips"><a id="btn-export-perm4" class="chip green" href="javascript:void(0)" onclick="copyClientUrl(event,'perm4')" title="不过期、不统计的长期子网池（/24）"><span class="dot g"></span>永续 /24</a><a id="btn-export-perm48" class="chip green" href="javascript:void(0)" onclick="copyClientUrl(event,'perm48')" title="不过期、不统计的长期子网池（/48）"><span class="dot g"></span>永续 /48</a><a id="btn-export-perm64" class="chip green" href="javascript:void(0)" onclick="copyClientUrl(event,'perm64')" title="不过期、不统计的长期子网池（/64，按第一段分区）"><span class="dot g"></span>永续 /64</a></div><div class="export-label">全局热库</div><div class="export-chips"><a id="btn-export-global4" class="chip" href="javascript:void(0)" onclick="copyGlobalCidrUrl(event,'4')" title="7 天 TTL + 热度衰减的动态优选池（/24）"><span class="dot b"></span>全局 /24<span class="num" id="count-c4">–</span></a><a id="btn-export-global48" class="chip" href="javascript:void(0)" onclick="copyGlobalCidrUrl(event,'48')" title="7 天 TTL + 热度衰减的动态优选池（/48）"><span class="dot p"></span>全局 /48<span class="num" id="count-c48">–</span></a><a id="btn-export-global64" class="chip" href="javascript:void(0)" onclick="copyGlobalCidrUrl(event,'64')" title="7 天 TTL + 热度衰减的动态优选池（/64）"><span class="dot g"></span>全局 /64<span class="num" id="count-c64">–</span></a></div><div class="export-label">热库 JSON</div><div class="export-chips"><a id="btn-export-json4" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="IPv4 /24 热库完整 JSON（含命中次数与时间戳）">/24 JSON</a><a id="btn-export-json48" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="IPv6 /48 热库完整 JSON（含命中次数与时间戳）">/48 JSON</a><a id="btn-export-json64" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="IPv6 /64 热库完整 JSON（含命中次数与时间戳）">/64 JSON</a></div><div class="export-label">出站节点池</div><div class="export-chips"><a id="btn-export-outbounds" class="chip green" href="javascript:void(0)" onclick="copyOutboundPoolUrl(event)" title="复制 SSTP 出站节点池 JSON API 地址（供 Proxy Worker 拉取）"><span class="dot g"></span>SSTP 池<span class="num" id="count-sstp">–</span></a><a id="btn-export-outbounds-json" class="chip ghost" href="javascript:void(0)" target="_blank" rel="noopener" title="查看 SSTP 出站节点池 JSON">SSTP JSON</a><button type="button" id="btn-sync-sstp" class="btn-chip" onclick="syncSstpNow()" title="立即从 VPNGate 抽取 JP/KR/US 并探测存活">🔄 同步 SSTP</button></div></div></div><form id="configForm"><div class="form-card"><div class="section-title">🌐 基础节点参数</div><div class="form-grid"><div class="form-group"><label>UUID / 密码 <button type="button" class="btn-chip" style="padding:2px 8px;font-size:11px;" onclick="genUUID()">🎲 随机</button></label><input type="text" id="UUID" value="${escapeHtml(a.UUID||"")}" required /></div><div class="form-group"><label>主 Host 域名</label><input type="text" id="HOST" value="${escapeHtml(a.HOST||n)}" /></div><div class="form-group"><label>代理协议类型</label><select id="协议类型" onchange="handleProxyProtocolChange(this.value)" style="border:1.5px solid #38bdf8;"><option value="vless" ${"vless"===a.协议类型?"selected":""}>VLESS (推荐，性能最优)</option><option value="trojan" ${"trojan"===a.协议类型?"selected":""}>Trojan (主流兼容)</option><option value="ss" ${"ss"===a.协议类型?"selected":""}>Shadowsocks (SS+v2ray-plugin)</option></select></div><div class="form-group"><label>传输层协议</label><select id="传输协议" onchange="handleProtocolChange(this.value)" style="border:1.5px solid #8b5cf6;"><option value="ws" ${"ws"===a.传输协议?"selected":""}>WebSocket (适合大多数场景)</option><option value="grpc" ${"grpc"===a.传输协议?"selected":""}>gRPC</option><option value="xhttp" ${"xhttp"===a.传输协议?"selected":""}>XHTTP (长连接不断流)</option></select></div><div id="ssParamsBox" style="grid-column:1/-1;display:${"ss"===a.协议类型?"grid":"none"};grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;background:#202026;padding:14px;border-radius:10px;border:1px solid #2e2e38;"><div class="form-group"><label>SS 加密方式</label><select id="SS_加密方式"><option value="aes-128-gcm" ${"aes-128-gcm"===(a.SS?.加密方式||"aes-128-gcm")?"selected":""}>aes-128-gcm</option><option value="aes-256-gcm" ${"aes-256-gcm"===a.SS?.加密方式?"selected":""}>aes-256-gcm</option><option value="chacha20-ietf-poly1305" ${"chacha20-ietf-poly1305"===a.SS?.加密方式?"selected":""}>chacha20-ietf-poly1305</option><option value="none" ${"none"===a.SS?.加密方式?"selected":""}>none</option></select></div><div class="form-group"><label class="checkbox-label" style="margin-top:28px;"><input type="checkbox" id="SS_TLS" ${a.SS?.TLS?"checked":""} /> 启用 SS TLS</label></div></div><div id="grpcParamsBox" style="grid-column:1/-1;display:${"grpc"===a.传输协议?"grid":"none"};grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;background:#202026;padding:14px;border-radius:10px;border:1px solid #2e2e38;"><div class="form-group"><label>gRPC 模式</label><select id="gRPC模式"><option value="gun" ${"gun"===a.gRPC模式?"selected":""}>gun 普通模式</option><option value="multi" ${"multi"===a.gRPC模式?"selected":""}>multi 多路复用模式</option></select></div><div class="form-group"><label><span>gRPC UA</span><button type="button" class="btn-chip" onclick="fillCurrentUA()">获取当前UA</button></label><input type="text" id="gRPCUserAgent" value="${escapeHtml(a.gRPCUserAgent||"")}" /></div></div><div id="xhttpParamsBox" style="grid-column:1/-1;display:${"xhttp"===a.传输协议?"block":"none"};background:#202026;padding:14px 18px;border-radius:10px;border:1px solid #2e2e38;"><div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;"><div><div style="font-size:14px;font-weight:700;">连接复用 (XMUX)</div><div style="font-size:12px;color:#94a3b8;">XHTTP 下支持 HTTP/2 与 HTTP/3 多路复用</div></div><div style="display:flex;align-items:center;gap:16px;"><label class="checkbox-label"><input type="checkbox" id="xmuxEnabled" ${a.连接复用?.启用?"checked":""} /> 启用</label><button type="button" class="btn-chip" style="color:#c084fc;border-color:#8b5cf6;" onclick="openXmuxModal()">⚙️ 参数配置</button></div></div></div><div class="form-group"><label>基础路径 (PATH)</label><input type="text" id="PATH" value="${escapeHtml(a.PATH||"/")}" /></div><div class="form-group"><label>ALPN 协商</label><select id="alpnSelect" onchange="handleAlpnSelectChange(this.value)"><option value="" ${""===l?"selected":""}>客户端自动协商 (默认)</option><option value="h2,http/1.1" ${"h2,http/1.1"===l?"selected":""}>h2,http/1.1</option><option value="h2" ${"h2"===l?"selected":""}>h2</option><option value="http/1.1" ${"http/1.1"===l?"selected":""}>http/1.1</option><option value="h3" ${"h3"===l?"selected":""}>h3</option><option value="custom" ${c?"":"selected"}>🔧 自定义 ALPN...</option></select><input type="text" id="ALPN" value="${escapeHtml(a.ALPN||"")}" style="${c?"display:none;":""}margin-top:6px;" oninput="syncAlpnSelect(this.value)" /></div><div class="form-group"><label>uTLS 指纹</label><select id="Fingerprint"> ${["chrome","firefox","safari","edge","randomized"].map(e=>`<option value="${e}" ${a.Fingerprint===e?"selected":""}>${e}</option>`).join("")} </select></div></div><div class="form-group"><label>混淆 SNI 域名池 (HOSTS) <span class="tip">每行一个或逗号隔开</span></label><textarea id="HOSTS" style="min-height:70px;">${escapeHtml((a.HOSTS||[]).join("\n"))}</textarea></div></div><div class="form-card"><div class="section-title">🛡️ 高级混淆与安全选项</div><div class="form-grid"><div class="form-group"><label class="checkbox-label" id="zeroRttLabel" style="${"ws"!==a.传输协议?"opacity:.4;":""}"><input type="checkbox" id="启用0RTT" ${a.启用0RTT?"checked":""} ${"ws"!==a.传输协议?"disabled":""} /> 启用 0-RTT (ed=2560) </label></div><div class="form-group"><label class="checkbox-label"><input type="checkbox" id="跳过证书验证" ${a.跳过证书验证?"checked":""} /> 跳过证书验证 (SCV)</label></div><div class="form-group"><label>TLS 分片 (Fragment)</label><select id="TLS分片"><option value="" ${a.TLS分片?"":"selected"}>关闭分片</option><option value="Happ" ${"Happ"===a.TLS分片?"selected":""}>Happ (3,1,tlshello)</option><option value="Shadowrocket" ${"Shadowrocket"===a.TLS分片?"selected":""}>Shadowrocket (1,40-60,30-50,tlshello)</option></select></div><div class="form-group"><label class="checkbox-label"><input type="checkbox" id="ECH" ${a.ECH?"checked":""} onchange="toggleECH(this.checked)" /> 启用 ECH</label></div></div><div id="echConfigBox" style="display:${a.ECH?"grid":"none"};grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-top:10px;padding:12px;background:rgba(0,0,0,.2);border-radius:8px;"><div class="form-group"><label>ECH DoH</label><input type="text" id="ECH_DNS" value="${escapeHtml(a.ECHConfig?.DNS||"https://dns.alidns.com/dns-query")}" /></div><div class="form-group"><label>ECH SNI</label><input type="text" id="ECH_SNI" value="${escapeHtml(a.ECHConfig?.SNI||"cloudflare-ech.com")}" /></div></div><div class="form-grid" style="margin-top:16px;"><div class="form-group"><label>ProxyIP 反代出站 <span class="tip">auto 或 IP:PORT</span></label><input type="text" id="PROXYIP" value="${escapeHtml(a.反代?.PROXYIP||"auto")}" /></div></div></div><div class="form-card"><div class="section-title">📍 本地优选 IP 库 (ADD.txt)</div><div class="opt-row"><label class="checkbox-label" title="在节点名最前端追加北京时间短时间戳 [x月x日x时]；单行可用 #标签?time=0 或 ?time=1 覆盖"><input type="checkbox" id="APPEND_TIME_TAG" ${!1!==a.优选订阅生成?.追加时间戳?"checked":""} /><span>追加时间戳到节点名</span></label><label class="checkbox-label" title="你自定义的别名：ADD 链接末尾的 #标签，或手写 ip:port#别名，都以 [别名] 前置到节点名；单行可用 ?alias=0/1 覆盖"><input type="checkbox" id="APPEND_SRC_ALIAS" ${!1!==a.优选订阅生成?.追加源别名?"checked":""} /><span>追加别名到节点名</span></label><label class="checkbox-label" title="在节点名后面追加 IP 类型标签（如 [ipv4] / [ipv6]）"><input type="checkbox" id="APPEND_IP_TYPE" ${!1!==a.优选订阅生成?.追加IP类型?"checked":""} /><span>追加 IP 类型到节点名</span></label><label class="checkbox-label" title="只去掉「远端列表」拉回来的 IP 行自带的别名；你手写在 ADD 里的 #名字 会保留"><input type="checkbox" id="STRIP_SOURCE_ALIAS" ${a.优选订阅生成?.去除原有别名?"checked":""} /><span>去除原有别名</span></label></div><div class="form-group"><textarea id="addIps" placeholder="1.1.1.1:443#CF-HK&#10;https://raw.githubusercontent.com/.../ips.txt#ipscan&#10;支持单行覆盖：#标签?time=0&alias=1&iptype=0&strip=1">${escapeHtml(r)}</textarea></div></div><div class="form-card"><div class="section-title">🔄 订阅转换后端设置</div><div class="form-grid"><div class="form-group"><label><span>Subconverter 后端 API</span><button type="button" class="btn-chip" onclick="openSubapiModal()">⚙️ 测速与弹窗</button></label><select id="quickSubapiSelect" style="margin-bottom:8px;border:1.5px solid #8b5cf6;" onchange="handleQuickSubapiChange(this.value)"><option value="https://subapi.zrfme.com">🎬 周润发后端</option><option value="https://subapi.cmliussss.net">🔄 CM负载均衡后端</option><option value="https://subapi.fxxk.dedyn.io">🛟 CM应急备用后端</option><option value="https://api.v1.mk">⚡ 肥羊增强型后端</option><option value="https://url.v1.mk">🛡️ 肥羊备用后端</option><option value="custom">🔧 自定义</option></select><input type="text" id="SUBAPI" value="${escapeHtml(o.SUBAPI||DEFAULT_SUBAPI)}" oninput="syncQuickSubapi()" /></div><div class="form-group"><label><span>远程规则配置 (SUBCONFIG)</span><button type="button" class="btn-chip" onclick="openSubconfigModal()">📜 预设</button></label><select id="quickSubconfigSelect" style="margin-bottom:8px;border:1.5px solid #0284c7;" onchange="handleQuickSubconfigChange(this.value)"><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_NoAuto_CF.ini">ACL4SSR 极简无自动测速版</option><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_MultiMode_CF.ini">ACL4SSR 极简多模式版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Full.ini">ACL4SSR 完整全分组版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Mini_Adblock.ini">ACL4SSR 极简去广告版</option><option value="custom">🔧 自定义</option></select><input type="text" id="SUBCONFIG" value="${escapeHtml(o.SUBCONFIG||DEFAULT_SUBCONFIG)}" oninput="syncQuickSubconfig()" /></div></div><div class="checkbox-grid"> ${[["SUBEMOJI","国旗 Emoji",o.SUBEMOJI],["UDP","启用 UDP",o.UDP],["XUDP","启用 XUDP",o.XUDP],["TLS13","强制 TLS 1.3",o.TLS13],["APPEND_TYPE","插入协议类型",o.APPEND_TYPE],["SORT","节点排序",o.SORT],["EXPAND","展开规则全文",!1!==o.EXPAND],["SUBLIST","仅输出纯节点",o.SUBLIST]].map(([e,t,a])=>`<label class="checkbox-label"><input type="checkbox" id="${e}" ${a?"checked":""} /> ${t}</label>`).join("")} </div></div><div class="footer-bar"><button type="button" class="btn-save" onclick="saveAll()">💾 保存更改</button> ${i?"":'<button type="button" class="btn-danger" onclick="deleteSub()">🗑️ 删除此配置</button>'} </div></form></div><div class="modal-overlay" id="subapiModal" onclick="if(event.target===this)closeModal('subapiModal')"><div class="modal-card"><div class="modal-header"><div class="modal-title">⚙ 订阅转换后端</div><button type="button" class="modal-close" onclick="closeModal('subapiModal')">✖</button></div><select id="modalSubapiSelect" class="modal-select" onchange="toggleCustomBox('modalSubapiSelect','customSubapiBox','modalCustomSubapi')"><option value="https://subapi.zrfme.com">🎬 周润发后端</option><option value="https://subapi.cmliussss.net">🔄 CM负载均衡后端</option><option value="https://subapi.fxxk.dedyn.io">🛟 CM应急备用后端</option><option value="https://api.v1.mk">⚡ 肥羊增强型后端</option><option value="https://url.v1.mk">🛡️ 肥羊备用后端</option><option value="custom">🔧 自定义</option></select><div id="customSubapiBox" class="modal-custom-input"><input type="text" id="modalCustomSubapi" placeholder="https://your-subapi.com" /></div><div id="subapiTestResult" class="test-result-badge"></div><div class="modal-actions"><button type="button" class="btn-modal-test" onclick="testCurrentSubapi()">可用性验证</button><button type="button" class="btn-modal-confirm" onclick="applySubapiModal()">确定</button><button type="button" class="btn-modal-cancel" onclick="closeModal('subapiModal')">取消</button></div></div></div><div class="modal-overlay" id="subconfigModal" onclick="if(event.target===this)closeModal('subconfigModal')"><div class="modal-card"><div class="modal-header"><div class="modal-title">📜 远程规则集</div><button type="button" class="modal-close" onclick="closeModal('subconfigModal')">✖</button></div><select id="modalSubconfigSelect" class="modal-select" onchange="toggleCustomBox('modalSubconfigSelect','customSubconfigBox','modalCustomSubconfig')"><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_NoAuto_CF.ini">ACL4SSR 极简无自动测速版</option><option value="https://raw.githubusercontent.com/cmliu/ACL4SSR/refs/heads/main/Clash/config/ACL4SSR_Online_Mini_MultiMode_CF.ini">ACL4SSR 极简多模式版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Full.ini">ACL4SSR 完整全分组版</option><option value="https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Mini_Adblock.ini">ACL4SSR 极简去广告版</option><option value="custom">🔧 自定义</option></select><div id="customSubconfigBox" class="modal-custom-input"><input type="text" id="modalCustomSubconfig" placeholder="https://.../config.ini" /></div><div class="modal-actions"><button type="button" class="btn-modal-confirm" onclick="applySubconfigModal()">应用</button><button type="button" class="btn-modal-cancel" onclick="closeModal('subconfigModal')">取消</button></div></div></div><div class="modal-overlay" id="xmuxModal" onclick="if(event.target===this)closeModal('xmuxModal')"><div class="modal-card" style="max-width:560px;max-height:90vh;overflow-y:auto;"><div class="modal-header"><div class="modal-title">🔗 XMUX 连接复用设置</div><button type="button" class="modal-close" onclick="closeModal('xmuxModal')">✖</button></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px;"> ${[["maxConnections","最大连接数",a.连接复用?.xmux?.maxConnections??4],["maxConcurrency","最大并发数",a.连接复用?.xmux?.maxConcurrency??0],["cMaxReuseTimes","最大复用次数",a.连接复用?.xmux?.cMaxReuseTimes??0],["hMaxRequestTimes","最大请求数",a.连接复用?.xmux?.hMaxRequestTimes??0],["hMaxReusableSecs","最长可复用秒数",a.连接复用?.xmux?.hMaxReusableSecs??3600],["hKeepAlivePeriod","保活心跳间隔(秒)",a.连接复用?.xmux?.hKeepAlivePeriod??0]].map(([e,t,a])=>`<div class="form-group"><label>${t} <span class="tip">${e}</span></label><input type="text" id="xmux_${e}" value="${escapeHtml(a)}" /></div>`).join("")} </div><div class="modal-actions"><button type="button" class="btn-secondary" onclick="resetXmuxDefaults()">还原默认</button><button type="button" class="btn-modal-cancel" onclick="closeModal('xmuxModal')">取消</button><button type="button" class="btn-modal-confirm" onclick="closeModal('xmuxModal');showToast('已暂存 XMUX 参数')">确定</button></div></div></div><div id="toast"></div> <script>const currentSubId = ${JSON.stringify(s.id)};
const currentPath = ${JSON.stringify(s.path)};
const currentName = ${JSON.stringify(s.name)};
const currentToken = ${JSON.stringify(p)};
const defaultTokenValue = ${JSON.stringify(a.优选订阅生成?.TOKEN||"")};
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
const base = window.location.origin + '/' + path;
const tokQ = tok ? 'token=' + encodeURIComponent(tok) : '';
const build = extra => base + ([tokQ, extra].filter(Boolean).length ? '?' + [tokQ, extra].filter(Boolean).join('&') : '');
const gTok = tok ? '?token=' + encodeURIComponent(tok) : '';
const gTokAmp = tok ? '&token=' + encodeURIComponent(tok) : '';
return {
raw: build(''), clash: build('target=clash'), singbox: build('target=singbox'),
surge: build('target=surge'), b64: build('b64'),
ip4: build('type=yxip-v4'), ip6: build('type=yxip-v6'),
cidr4: build('type=cidr4'), cidr48: build('type=cidr48'), cidr64: build('type=cidr64'),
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
async function syncSstpNow() {
const btn = $('btn-sync-sstp');
if (btn) { btn.disabled = true; btn.innerText = '⏳ 探测中...'; }
try {
const ctrl = new AbortController(); const tid = setTimeout(() => ctrl.abort(), 22000);
const res = await fetch('/api/outbounds/sync', { method: 'POST', signal: ctrl.signal }).finally(() => clearTimeout(tid));
const data = await res.json();
if (!res.ok || data.success === false) throw new Error(data.msg || data.reason || '同步失败');
const s = data.result || {};
if (s.alive > 0) showToast('✅ SSTP 同步完成：存活 ' + s.alive + '/' + s.probed + ' 个');
else showToast('⚠️ 本轮探测存活 0/' + (s.probed || 0) + (s.errors?.length ? ' (' + s.errors[0] + ')' : '') + '，已保留历史节点', 'error');
await loadOutboundStats();
} catch (e) {
showToast('SSTP 同步失败：' + e.message, 'error');
} finally {
if (btn) { btn.disabled = false; btn.innerText = '🔄 同步 SSTP'; }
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
function handleProtocolChange(proto) {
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
const patchConfig = {
UUID: $('UUID').value.trim(),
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
handleProtocolChange($('传输协议')?.value);
handleProxyProtocolChange($('协议类型')?.value);
updateLinkDisplays();
loadGlobalCidrStats();
loadOutboundStats();
document.addEventListener('keydown', e => { if (e.key === 'Escape') ['subapiModal', 'subconfigModal', 'xmuxModal'].forEach(closeModal); });</script> </body></html>`
}
export default {
    async fetch(n, s, i) {
        s.KV = s.KV || s.kv;
        let e = n.url.replace(/%5[Cc]/g, "").replace(/\\/g, "");
        var t = e.indexOf("#"),
            o = -1 === t ? e : e.slice(0, t);
        !o.includes("?") && /%3f/i.test(o) && (e = o.replace(/%3f/i, "?") +
            (-1 === t ? "" : e.slice(t)));
        const l = new URL(e);
        if ("http:" === l.protocol) return Response.redirect(l.href.replace(
                "http://" + l.hostname, "https://" + l.hostname),
            301);
        var o = n.headers.get("User-Agent") || "null",
            t = s.ADMIN || s.admin || s.PASSWORD || s.password || s.pswd ||
            s.TOKEN || s.KEY || s.UUID || s.uuid,
            c = s.KEY || "SubHub-Secret-Key-2026",
            p = await MD5MD5((t || "admin") + c),
            a = s.UUID || s.uuid,
            a = a &&
            /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/
            .test(a) ? a.toLowerCase() : [p.slice(0, 8), p.slice(8, 12),
                "4" + p.slice(13, 16), "8" + p.slice(17, 20), p.slice(20)
            ].join("-"),
            p = (s.HOST ? (await parseLinesToArray(s.HOST)).map(e => e
                .toLowerCase().replace(/^https?:\/\//, "").split("/")[0]
                .split(":")[0]) : [l.hostname])[0];
        const r = l.pathname.slice(1).toLowerCase();
        var d = (n.headers.get("Cookie") || "").split(";").map(e => e
            .trim()).find(e => e.startsWith("auth="))?.split("=")[1],
            c = await MD5MD5(o + c + (t || "admin")),
            d = d === c;
        if ("version" === r) {
            var u = {
                    Version: Version,
                    Status: "Active",
                    Mode: "SubHub"
                },
                h = "0" === s.VERSION_COLLECT || "0" === l.searchParams.get(
                    "collect"),
                f = "1" === l.searchParams.get("sync"),
                m = void 0 === s.VERSION_COLLECT_MS ?
                VERSION_COLLECT_WINDOW_MS : Math.max(0, Number(s
                    .VERSION_COLLECT_MS) || 0);
            if (!h && (f || Date.now() - versionCollectAt >= m)) {
                versionCollectAt = Date.now();
                const y = await getSubsList(s);
                var h = findSubByQuery(y, l.searchParams.get("sub") ||
                    "") || y[0],
                    m = collectSubnetsToPool(s, h, n, p, a, i, f).catch(
                    () => null);
                f ? (h = await m) && (u.Collected = h) : i?.waitUntil && i
                    .waitUntil(m)
            }
            var h = "0" === s.SSTP_SYNC || "0" === l.searchParams.get(
                    "sstp"),
                m = f || "1" === l.searchParams.get("sstp_sync"),
                f = void 0 === s.SSTP_SYNC_MS ? SSTP_SYNC_WINDOW_MS : Math
                .max(0, Number(s.SSTP_SYNC_MS) || 0);
            return !h && (m || Date.now() - sstpSyncAt >= f) && (
                sstpSyncAt = Date.now(), h = syncSstpPool(s, m).catch(
                () => null), m ? (f = await h) && (u.SstpPool = f) : i
                ?.waitUntil && i.waitUntil(h)), new Response(JSON
                .stringify(u, null, 2), {
                    headers: {
                        "Content-Type": "application/json"
                    }
                })
        }
        if ("robots.txt" === r) return new Response(
            "User-agent: *\nDisallow: /", {
                headers: {
                    "Content-Type": "text/plain;charset=utf-8"
                }
            });
        if ("login" === r) {
            if (d) return Response.redirect(l.origin + "/admin", 302);
            if ("POST" !== n.method) return new Response(
        renderLoginHTML(), {
                headers: {
                    "Content-Type": "text/html;charset=utf-8"
                }
            }); {
                m = n.headers.get("content-type") || "";
                let e = "";
                return m.includes("application/x-www-form-urlencoded") ? e =
                    new URLSearchParams(await n.text()).get("password") ||
                    "" : m.includes("application/json") && (e = (await n
                        .json().catch(() => ({}))).password || ""), e &&
                    e === ("string" == typeof t ? t.replace(/[\r\n]/g, "") :
                        t) ? new Response("Redirecting...", {
                        status: 302,
                        headers: {
                            Location: l.origin + "/admin",
                            "Set-Cookie": `auth=${c}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax`
                        }
                    }) : new Response(renderLoginHTML("密码错误，请重新输入"), {
                        status: 401,
                        headers: {
                            "Content-Type": "text/html;charset=utf-8"
                        }
                    })
            }
        }
        if ("logout" === r) return new Response("Redirecting...", {
            status: 302,
            headers: {
                Location: l.origin + "/login",
                "Set-Cookie": "auth=; Path=/; Max-Age=0; HttpOnly"
            }
        });
        if ("admin" === r) {
            if (!t) return new Response(
            "<h3>请先在环境变量中配置 ADMIN 管理员密码！</h3>", {
                status: 500,
                headers: {
                    "Content-Type": "text/html;charset=utf-8"
                }
            });
            if (!d) return Response.redirect(l.origin + "/login", 302);
            const y = await getSubsList(s);
            var f = findSubByQuery(y, l.searchParams.get("sub") ||
                    "default") || y[0],
                h = f.id,
                u = getSubKVKeys(h)["addKey"],
                [m, c] = await Promise.all([readConfigJson(s, p, a, o, !1,
                    h, f.name), s.KV ? s.KV.get(u).then(e => e ||
                    "") : Promise.resolve("")]);
            return new Response(renderAdminHTML(h, y, m, c, p), {
                headers: {
                    "Content-Type": "text/html;charset=utf-8"
                }
            })
        }
        if (r.startsWith("api/") || r.startsWith("admin/")) {
            if (!(d || l.searchParams.get("key") && l.searchParams.get(
                    "key") === t)) return new Response(JSON.stringify({
                error: "Unauthorized"
            }), {
                status: 401,
                headers: {
                    "Content-Type": "application/json"
                }
            });
            if ("api/outbounds/sync" === r || "admin/outbounds/sync" === r)
                return f = await syncSstpPool(s, !0), new Response(JSON
                    .stringify({
                        success: !f.skipped || 0 < f.alive,
                        result: f
                    }, null, 2), {
                        headers: {
                            "Content-Type": "application/json;charset=utf-8"
                        }
                    });
            if ("api/test-subapi" === r) {
                let e = (l.searchParams.get("url") || "").trim();
                if (!e) return new Response(JSON.stringify({
                    success: !1,
                    msg: "缺少 URL"
                }), {
                    status: 400,
                    headers: {
                        "Content-Type": "application/json"
                    }
                });
                e.startsWith("http") || (e = "https://" + e);
                u = performance.now();
                try {
                    var g = await fetch(e.replace(/\/+$/, "") +
                        "/version", {
                            headers: {
                                "User-Agent": "SubHub-Checker/3.3"
                            },
                            signal: AbortSignal.timeout(4e3)
                        }),
                        b = Math.round(performance.now() - u);
                    return new Response(JSON.stringify(g.ok ? {
                        success: !0,
                        latency: b,
                        version: (await g.text()).trim()
                    } : {
                        success: !1,
                        latency: b,
                        msg: "HTTP " + g.status
                    }), {
                        headers: {
                            "Content-Type": "application/json"
                        }
                    })
                } catch (e) {
                    return new Response(JSON.stringify({
                        success: !1,
                        latency: Math.round(performance.now() -
                            u),
                        msg: "TimeoutError" === e.name ?
                            "连接超时(>4s)" : e.message
                    }), {
                        headers: {
                            "Content-Type": "application/json"
                        }
                    })
                }
            }
            const y = await getSubsList(s);
            if ("api/subs" === r || "admin/subs" === r) {
                h = l.searchParams.get("action") || ("POST" === n.method ?
                    "create" : "list");
                if ("list" === h) return new Response(JSON.stringify(y,
                    null, 2), {
                    headers: {
                        "Content-Type": "application/json;charset=utf-8"
                    }
                });
                m = "POST" === n.method ? await n.json().catch(() => ({})) :
                {};
                if ("create" === h) {
                    c = (l.searchParams.get("name") || m.name || "").trim();
                    const P = (l.searchParams.get("path") || m.path || "")
                        .trim().replace(/^[/]+/, "").toLowerCase();
                    if (!c || !P) return new Response(JSON.stringify({
                        success: !1,
                        msg: "缺少名称或短链"
                    }), {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json"
                        }
                    });
                    if (RESERVED_PATHS.has(P)) return new Response(JSON
                        .stringify({
                            success: !1,
                            msg: "系统保留路径"
                        }), {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json"
                            }
                        });
                    if (y.some(e => e.path.toLowerCase() === P))
                    return new Response(JSON.stringify({
                            success: !1,
                            msg: "短链已被占用"
                        }), {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json"
                            }
                        });
                    const w = toSafeSubId(c, P);
                    return y.some(e => e.id.toLowerCase() === w
                    .toLowerCase()) ? new Response(JSON.stringify({
                        success: !1,
                        msg: "已存在同名配置，请换一个名称"
                    }), {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json"
                        }
                    }) : ((f = await readConfigJson(s, p, a, o, !1,
                            "default")).UUID = crypto.randomUUID(), f
                        .优选订阅生成.SUBNAME = c, f.优选订阅生成.TOKEN =
                        await MD5MD5(p + f.UUID), s.KV && (y.push({
                            id: w,
                            name: c,
                            path: P,
                            token: f.优选订阅生成.TOKEN,
                            aliases: []
                        }), await Promise.all([s.KV.put(w +
                            ":config.json", JSON.stringify(
                                f, null, 2)), s.KV.put(w +
                            ":ADD.txt", ""), s.KV.put(
                            "subs_list.json", JSON
                            .stringify(y))])), new Response(JSON
                            .stringify({
                                success: !0,
                                id: w,
                                name: c,
                                path: P
                            }), {
                                headers: {
                                    "Content-Type": "application/json"
                                }
                            }))
                }
                if ("update" === h) {
                    const _ = l.searchParams.get("id") || m.id;
                    b = y.find(e => e.id === _);
                    if (!b) return new Response(JSON.stringify({
                        success: !1,
                        msg: "未找到配置"
                    }), {
                        status: 404,
                        headers: {
                            "Content-Type": "application/json"
                        }
                    });
                    g = (l.searchParams.get("name") || m.name || "").trim();
                    const E = (l.searchParams.get("path") || m.path || "")
                        .trim().replace(/^[/]+/, "").toLowerCase();
                    u = (l.searchParams.get("token") ?? m.token ?? "")
                    .trim();
                    if ("default" === _) b.path = "sub";
                    else if (E) {
                        if (RESERVED_PATHS.has(E)) return new Response(JSON
                            .stringify({
                                success: !1,
                                msg: "系统保留路径"
                            }), {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json"
                                }
                            });
                        if (y.some(e => e.id !== _ && e.path
                            .toLowerCase() === E)) return new Response(JSON
                            .stringify({
                                success: !1,
                                msg: "短链已被占用"
                            }), {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json"
                                }
                            });
                        b.path = E
                    }
                    g && (b.name = g), b.token = u;
                    let e = !1;
                    if ("default" !== _) {
                        const A = toSafeSubId(b.name, b.path);
                        if (A !== _) {
                            if (y.some(e => e.id !== _ && e.id
                                .toLowerCase() === A.toLowerCase()))
                            return new Response(JSON.stringify({
                                    success: !1,
                                    msg: "已存在同名配置 ID，请更换配置名称"
                                }), {
                                    status: 400,
                                    headers: {
                                        "Content-Type": "application/json"
                                    }
                                });
                            s.KV ? (f = getSubKVKeys(_), c = getSubKVKeys(
                                A), [m, g] = await Promise.all([s.KV
                                    .get(f.configKey), s.KV.get(f
                                        .addKey)
                                ]), await Promise.all([null !== m ? s.KV
                                    .put(c.configKey, m) : Promise
                                    .resolve(), null !== g ? s.KV
                                    .put(c.addKey, g) : Promise
                                    .resolve()
                                ]), b.aliases = [...new Set([...Array
                                    .isArray(b.aliases) ? b
                                    .aliases : [], _
                                ])].filter(e => e !== A), b.id = A,
                                await s.KV.put("subs_list.json", JSON
                                    .stringify(y)), await Promise.all([s
                                    .KV.delete(f.configKey), s.KV
                                    .delete(f.addKey)
                                ]), e = !0) : b.id = A
                        }
                    }
                    return !e && s.KV && await s.KV.put("subs_list.json",
                        JSON.stringify(y)), new Response(JSON
                .stringify({
                        success: !0,
                        id: b.id,
                        name: b.name,
                        path: b.path,
                        token: b.token,
                        migrated: e
                    }), {
                        headers: {
                            "Content-Type": "application/json"
                        }
                    })
                }
                if ("delete" === h) {
                    const I = l.searchParams.get("id");
                    return I && "default" !== I ? (s.KV && await Promise
                        .all([s.KV.put("subs_list.json", JSON.stringify(
                                y.filter(e => e.id !== I))), s.KV
                            .delete(I + ":config.json"), s.KV
                            .delete(I + ":ADD.txt")
                        ]), new Response(JSON.stringify({
                            success: !0
                        }), {
                            headers: {
                                "Content-Type": "application/json"
                            }
                        })) : new Response(JSON.stringify({
                        success: !1,
                        msg: "默认配置不能删除"
                    }), {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json"
                        }
                    })
                }
            }
            var u = l.searchParams.get("sub") || "default",
                {
                    configKey: m,
                    addKey: c
                } = getSubKVKeys(u),
                g = (findSubByQuery(y, u) || {}).name || "";
            if ("api/config" === r || "admin/config.json" === r)
            return "POST" === n.method ? (f = await n.json(), h = {
                    ...b = await readConfigJson(s, p, a, o, !1, u,
                        g),
                    ...f,
                    SS: {
                        ...b.SS || {},
                        ...f.SS || {}
                    },
                    ECHConfig: {
                        ...b.ECHConfig,
                        ...f.ECHConfig || {}
                    },
                    "优选订阅生成": {
                        ...b.优选订阅生成,
                        ...f.优选订阅生成 || {}
                    },
                    "反代": {
                        ...b.反代,
                        ...f.反代 || {}
                    },
                    "订阅转换配置": {
                        ...b.订阅转换配置,
                        ...f.订阅转换配置 || {}
                    }
                }, s.KV && await s.KV.put(m, JSON.stringify(h, null,
                    2)), new Response(JSON.stringify({
                    success: !0
                }), {
                    headers: {
                        "Content-Type": "application/json"
                    }
                })) : new Response(JSON.stringify(await readConfigJson(
                    s, p, a, o, !1, u, g), null, 2), {
                    headers: {
                        "Content-Type": "application/json;charset=utf-8"
                    }
                });
            if ("api/add" === r || "admin/add.txt" === r) return "POST" ===
                n.method ? (b = await n.text(), s.KV && (await s.KV.put(
                            c, b), f = extractIPsAndCIDRs(
                            await parseLinesToArray(b)), m =
                        recordGlobalCIDRs(s, f.cidr4Map, f.cidr64Map, f
                            .cidr48Map), h = recordPermCIDRs(s, f), i
                        ?.waitUntil) && (i.waitUntil(m), i.waitUntil(
                    h)), new Response(JSON.stringify({
                        success: !0
                    }), {
                        headers: {
                            "Content-Type": "application/json"
                        }
                    })) : new Response(s.KV && await s.KV.get(c) ||
                "", {
                    headers: {
                        "Content-Type": "text/plain;charset=utf-8"
                    }
                })
        }
        if (["cidr", "cidr4", "cidr6", "cidr48", "cidr64", "api/cidr"]
            .includes(r)) {
            if (!await verifyPoolAccess(s, l, d, p, a, t))
            return new Response("401 Unauthorized", {
                    status: 401,
                    headers: {
                        "Content-Type": "text/plain;charset=utf-8"
                    }
                });
            u = (l.searchParams.get("prefix") || l.searchParams.get(
                "mask") || "").toLowerCase().replace("/", ""), g = (l
                .searchParams.get("type") || l.searchParams.get(
                    "format") || "").toLowerCase(), b = "json" === (l
                .searchParams.get("output") || l.searchParams.get(
                    "form") || "").toLowerCase() || l.searchParams.has(
                "json"), f = "1" === l.searchParams.get("summary");
            if (b && ("all" === l.searchParams.get("mode") || "all" === u))
                return [m, h] = await Promise.all([getGlobalCIDRsSorted(s,
                    "4", "", i), getGlobalCIDRsSorted(s, "6",
                    "", i)]), f ? new Response(JSON.stringify({
                    v4: {
                        total_cidrs: m.sortedEntries.length,
                        prefix: "/24",
                        top: toSummaryTop(m.sortedEntries, 15)
                    },
                    v6_48: {
                        total_cidrs: h.sorted48.length,
                        prefix: "/48",
                        top: toSummaryTop(h.sorted48, 15)
                    },
                    v6_64: {
                        total_cidrs: h.sorted64.length,
                        prefix: "/64",
                        top: toSummaryTop(h.sorted64, 15)
                    }
                }), {
                    headers: {
                        "Content-Type": "application/json;charset=utf-8",
                        "Cache-Control": "no-store"
                    }
                }) : new Response(JSON.stringify({
                    v4: {
                        total_cidrs: m.sortedEntries.length,
                        prefix: "/24",
                        cidrs: Object.fromEntries(m
                            .sortedEntries)
                    },
                    v6_48: {
                        total_cidrs: h.sorted48.length,
                        prefix: "/48",
                        cidrs: Object.fromEntries(h.sorted48)
                    },
                    v6_64: {
                        total_cidrs: h.sorted64.length,
                        prefix: "/64",
                        cidrs: Object.fromEntries(h.sorted64)
                    }
                }), {
                    headers: {
                        "Content-Type": "application/json;charset=utf-8",
                        "Cache-Control": "no-store"
                    }
                });
            c = ["cidr48", "cidr64", "cidr6"].includes(r) || "48" === u ||
                "64" === u || g.includes("6") || g.includes("48"), f =
                "cidr48" === r || "48" === u || g.includes("48") ? "48" :
                "64";
            const k = await getGlobalCIDRsSorted(s, c ? "6" : "4", f, i),
                O = Date.now();
            m = (l.searchParams.get("sort") || "").toLowerCase();
            let e = k.sortedEntries;
            if (m && "default" !== m) {
                const se = resolveRoundMs(s),
                    ie = e => calcCidrDynamicScore(e, O, se, k.strengthK);
                h = {
                    score: (e, t) => ie(t[1]) - ie(e[1]),
                    hits: (e, t) => (t[1]?.hits || 0) - (e[1]?.hits ||
                        0),
                    unique: (e, t) => (t[1]?.unique_ips || 0) - (e[1]
                        ?.unique_ips || 0),
                    recent: (e, t) => (Date.parse(t[1]?.last_seen ||
                        "") || 0) - (Date.parse(e[1]?.last_seen ||
                        "") || 0),
                    cidr: (e, t) => e[0].localeCompare(t[0])
                } [m];
                h && (e = [...k.sortedEntries].sort(h))
            }
            u = (l.searchParams.get("limit") || l.searchParams.get("top") ||
                    "").toLowerCase(), g = parseInt(u, 10), c = "all" !==
                u && 0 < g ? g : 0 < k.defaultLimit ? k.defaultLimit : e
                .length, f = e.slice(0, c);
            if (b) return new Response(JSON.stringify({
                total_pool: k.sortedEntries.length,
                returned: f.length,
                version: k.version,
                prefix: k.prefix,
                sort: m || "default",
                cidrs: Object.fromEntries(f.map(([e,
                t]) => {
                    return [e, (e = t, t = Date
                        .parse(e
                            ?.last_seen ||
                            "") || O,
                        a = Date.parse(e
                            ?.first_seen ||
                            "") || t, {
                            ...e,
                            score: Math
                                .round(
                                    100 *
                                    calcCidrDynamicScore(
                                        e,
                                        O,
                                        resolveRoundMs(
                                            s
                                            ),
                                        k
                                        .strengthK
                                        )
                                    ) /
                                100,
                            duration: formatDurationCN(
                                O -
                                a),
                            idle: formatDurationCN(
                                O -
                                t)
                        })];
                    var a
                }))
            }, null, 2), {
                headers: {
                    "Content-Type": "application/json;charset=utf-8",
                    "Cache-Control": "no-store"
                }
            });
            return new Response(f.map(e => e[0]).join("\n"), {
                headers: {
                    "Content-Type": "text/plain;charset=utf-8",
                    "Cache-Control": "no-store"
                }
            })
        }
        if ("outbounds" === r) {
            if (!await verifyPoolAccess(s, l, d, p, a, t))
            return new Response("401 Unauthorized", {
                    status: 401,
                    headers: {
                        "Content-Type": "text/plain;charset=utf-8"
                    }
                });
            var h = await getOutboundPoolData(s),
                D = (l.searchParams.get("type") || l.searchParams.get(
                    "protocol") || "").trim().toLowerCase(),
                u = (l.searchParams.get("cc") || l.searchParams.get(
                    "country") || "").trim().toUpperCase();
            const oe = u ? new Set(u.split(/[,\s]+/).filter(Boolean)) :
            null;
            var H, M, g = (l.searchParams.get("limit") || l.searchParams
                    .get("top") || "").toLowerCase(),
                K = parseInt(g, 10),
                B = "all" !== g && 0 < K,
                c = "1" === l.searchParams.get("summary"),
                b = (l.searchParams.get("format") || "").trim()
                .toLowerCase(),
                m = h.pools || {},
                $ = {},
                j = {};
            for ([H, M] of Object.entries(m))
                if (!D || "all" === D || H === D) {
                    let e = Array.isArray(M) ? M : [];
                    oe && (e = e.filter(e => oe.has(String(e.cc || "")
                        .toUpperCase()))), B && (e = e.slice(0, K)), $[
                        H] = e, j[H] = e.length
                } if ("uri" === b || "txt" === b) {
                var Y, V, F = [];
                for ([Y, V] of Object.entries($))
                    for (const R of V) {
                        var G = R.user && R.pass ?
                            `${encodeURIComponent(R.user)}:${encodeURIComponent(R.pass)}@` :
                            "",
                            W = [R.cc, R.rtt ? R.rtt + "ms" : ""].filter(
                                Boolean).join("-");
                        F.push(`${Y}://${G}${R.host}:` + (R.port || 443) + (
                            W ? "#" + W : ""))
                    }
                return new Response(F.join("\n"), {
                    headers: {
                        "Content-Type": "text/plain;charset=utf-8",
                        "Cache-Control": "public, max-age=300"
                    }
                })
            }
            if (c) {
                var X = {};
                for (const le of $.sstp || []) {
                    var z = le.cc || "UNK";
                    X[z] = (X[z] || 0) + 1
                }
                return new Response(JSON.stringify({
                    version: h.version || 1,
                    updated: h.updated || 0,
                    source: h.source || "empty",
                    countries: h.countries ||
                        DEFAULT_SSTP_COUNTRIES,
                    counts: j,
                    byCountry: X
                }, null, 2), {
                    headers: {
                        "Content-Type": "application/json;charset=utf-8",
                        "Cache-Control": "public, max-age=60"
                    }
                })
            }
            return new Response(JSON.stringify({
                version: h.version || 1,
                updated: h.updated || 0,
                source: h.source || "empty",
                countries: h.countries ||
                    DEFAULT_SSTP_COUNTRIES,
                counts: j,
                pools: $
            }, null, 2), {
                headers: {
                    "Content-Type": "application/json;charset=utf-8",
                    "Cache-Control": "public, max-age=300"
                }
            })
        }
        if (["perm4", "perm4.txt", "pool4", "perm48", "perm48.txt",
                "pool48", "perm64", "perm64.txt", "pool64"
            ].includes(r)) {
            if (!await verifyPoolAccess(s, l, d, p, a, t))
            return new Response("401 Unauthorized", {
                    status: 401,
                    headers: {
                        "Content-Type": "text/plain;charset=utf-8"
                    }
                });
            f = s.KV || s.kv, u = r.startsWith("perm64") || r.startsWith(
                "pool64"), g = r.startsWith("perm48") || r.startsWith(
                "pool48");
            let e = "";
            f && (e = u ? (m = (l.searchParams.get("g") || l.searchParams
                    .get("group") || "").trim().toLowerCase()
                .replace(/[^0-9a-f]/g, "")) ? await f.get(
                permV64Key(m)) || "" : await readPermV64All(f,
                "1" === l.searchParams.get("discover") || "1" === l
                .searchParams.get("all")) : await f.get(g ?
                PERM_V48_KEY : PERM_V4_KEY) || "");
            b = (l.searchParams.get("limit") || l.searchParams.get("top") ||
                "").toLowerCase(), c = "all" === b ? 0 : parseInt(b, 10);
            return 0 < c && (e = e.split("\n").map(e => e.trim()).filter(
                Boolean).slice(0, c).join("\n")), new Response(e, {
                headers: {
                    "Content-Type": "text/plain;charset=utf-8",
                    "Cache-Control": "public, max-age=300",
                    "X-Pool-Mode": "permanent",
                    "X-Pool-Prefix": u ? "/64" : g ? "/48" : "/24"
                }
            })
        }
        const y = await getSubsList(s);
        h = l.searchParams.get("sub") || l.searchParams.get("name"), m =
            "sub" === r ? h && findSubByQuery(y, h) || y[0] : y.find(e => e
                .path.toLowerCase() === r);
        if (m) {
            f = m.id, b = getSubKVKeys(f)["addKey"];
            const N = await readConfigJson(s, p, a, o, !1, f, m.name);
            var J, c = e => l.searchParams.get(e),
                u = (c("uuid") && (N.UUID = c("uuid").trim()), c("host") &&
                    "example.com" !== c("host") && (N.HOST = c("host")
                    .trim()), c("sni") && (N.HOSTS = c("sni").split(",")
                        .map(e => e.trim()).filter(Boolean)), c("path") && (
                        N.PATH = c("path").startsWith("/") ? c("path") :
                        "/" + c("path")), (c("type") || c("proto") || "")
                    .toLowerCase()),
                g = (["ws", "grpc", "xhttp"].includes(u) && (N.传输协议 = u), c(
                        "alpn") && (N.ALPN = c("alpn")), c("fp") && (N
                        .Fingerprint = c("fp")), l.searchParams.has(
                    "ech") && (N.ECH = ["1", "true"].includes(c("ech"))), c(
                        "proxyip") && (N.反代.PROXYIP = c("proxyip")), (c(
                        "subname") || c("name")) && (N.优选订阅生成.SUBNAME = c(
                        "subname") || c("name")), l.searchParams.has(
                    "scv") && (N.跳过证书验证 = ["1", "true"].includes(c("scv"))),
                    (l.searchParams.has("0rtt") || l.searchParams.has(
                    "ed")) && (N.启用0RTT = ["1", "true"].includes(c(
                        "0rtt") || c("ed"))), l.searchParams.has("xmux") &&
                    (N.连接复用.启用 = ["1", "true"].includes(c("xmux"))), (l
                        .searchParams.has("time") || l.searchParams.has(
                            "timestamp")) && (N.优选订阅生成.追加时间戳 = ["1", "true"]
                        .includes(c("time") || c("timestamp"))), (l
                        .searchParams.has("meta") || l.searchParams.has(
                            "append_meta")) && (N.优选订阅生成.追加源别名 = ["1",
                        "true"
                    ].includes(c("meta") || c("append_meta"))), (l
                        .searchParams.has("ipmeta") || l.searchParams.has(
                            "append_ip")) && (N.优选订阅生成.追加IP类型 = ["1",
                        "true"].includes(c("ipmeta") || c("append_ip"))), (l
                        .searchParams.has("strip") || l.searchParams.has(
                            "strip_alias")) && (N.优选订阅生成.去除原有别名 = ["1",
                        "true"
                    ].includes(c("strip") || c("strip_alias"))), ["gsstp",
                        "sstpall", "aisstp", "sstp", "nofallback", "gs5",
                        "ais5", "s5", "ghttp", "aihttp", "http"
                    ]),
                q = [];
            for (const L of g) l.searchParams.has(L) && (J = l.searchParams
                .get(L), q.push(J ? L + "=" + J : L));
            var h = (c("pq") || c("pathq") || "").trim().replace(/^[?&]+/,
                    ""),
                u = (h && q.push(h), q.join("&")),
                g = (computeFullNodePath(N, u), N.UUID || a),
                h = (m.token ?? N.优选订阅生成?.TOKEN ?? "").trim(),
                u = (c("token") || "").trim(),
                a = Math.floor(Date.now() / 864e5),
                Q = base64SecretEncode(h || "default_token", g),
                [Q, a] = await Promise.all([MD5MD5(Q + a), MD5MD5(Q + (a -
                    1))]),
                a = u === Q || u === a,
                d = d || t && (c("key") === t || u === t),
                t = (h ? u === h : r === m.path.toLowerCase()) || d;
            if (t || a) {
                u = (c("type") || c("format") || "").toLowerCase();
                if (["yxip-v4", "ip4", "ipv4", "v4", "yxip-v6", "ip6",
                        "ipv6", "v6", "cidr4", "ips-v4", "24", "cidr24",
                        "cidr6", "ips-v6", "cidr48", "48", "ips-v6-48",
                        "cidr64", "64", "ips-v6-64"
                    ].includes(u) || ["yxip-v4", "yxip-v6", "ips-v4",
                        "ips-v6", "cidr4", "cidr6", "cidr48", "cidr64"
                    ].some(e => l.searchParams.has(e))) {
                    var {
                        list: h,
                        fresh: m,
                        apiChanged: d,
                        hasLocal: a
                    } = await fetchAllBestIPs(s, f, N, n, p, {
                        ctx: i
                    }), h = extractIPsAndCIDRs(h);
                    (d || a) && (a = recordGlobalCIDRs(s, h.cidr4Map, h
                        .cidr64Map, h.cidr48Map, m), i?.waitUntil) && i
                        .waitUntil(a), d && (m = recordPermCIDRs(s, h), i
                            ?.waitUntil) && i.waitUntil(m);
                    let e = "yxip-v4";
                    u.includes("48") || l.searchParams.has("cidr48") ? e =
                        "cidr48" : u.includes("64") || "cidr6" === u ||
                        "ips-v6" === u || l.searchParams.has("cidr64") || l
                        .searchParams.has("ips-v6") ? e = "cidr64" : u
                        .includes("cidr") || u.includes("ips") || "24" ===
                        u || l.searchParams.has("cidr4") || l.searchParams
                        .has("ips-v4") ? e = "cidr4" : (u.includes("6") || l
                            .searchParams.has("yxip-v6")) && (e =
                        "yxip-v6");
                    a = (c("limit") || c("top") || "").toLowerCase(), d =
                        parseInt(a, 10), m = "all" !== a && 0 < d;
                    if ("json" === (c("output") || "").toLowerCase() || l
                        .searchParams.has("json")) return e.startsWith(
                        "yxip") ? (u = h["yxip-v4" === e ? "ip4" :
                            "ip6"], a = m ? u.slice(0, d) : u,
                        new Response(JSON.stringify({
                            sub_id: f,
                            type: e,
                            total: u.length,
                            count: a.length,
                            items: a
                        }, null, 2), {
                            headers: {
                                "Content-Type": "application/json;charset=utf-8",
                                "Cache-Control": "no-store"
                            }
                        })) : (u = Object.entries(h[e + "Map"])
                        .sort((e, t) => t[1].length - e[1].length),
                        a = m ? u.slice(0, d) : u, new Response(JSON
                            .stringify({
                                sub_id: f,
                                type: e,
                                total: u.length,
                                count: a.length,
                                items: Object.fromEntries(a)
                            }, null, 2), {
                                headers: {
                                    "Content-Type": "application/json;charset=utf-8",
                                    "Cache-Control": "no-store"
                                }
                            }));
                    let t = e.startsWith("yxip") ? h["yxip-v4" === e ?
                            "ip4" : "ip6"] : Object.entries(h[e + "Map"])
                        .sort((e, t) => t[1].length - e[1].length).map(e =>
                            e[0]);
                    return m && (t = t.slice(0, d)), new Response(t.join(
                        "\n"), {
                        headers: {
                            "Content-Type": "text/plain;charset=utf-8",
                            "Cache-Control": "no-store"
                        }
                    })
                }
                u = o.toLowerCase(), a = {
                        "content-type": "text/plain; charset=utf-8",
                        "Profile-Update-Interval": String(N.优选订阅生成
                            .SUBUpdateTime || 3),
                        "Profile-web-page-url": l.origin + "/admin",
                        "Cache-Control": "no-store"
                    }, h = l.searchParams.has("b64") || l.searchParams.has(
                        "base64") || n.headers.get(
                    "subconverter-request") || u.includes("subconverter") ?
                    "mixed" : l.searchParams.has("target") ? c("target") : l
                    .searchParams.has("clash") || /clash|meta|mihomo/.test(
                        u) ? "clash" : l.searchParams.has("sb") || l
                    .searchParams.has("singbox") || /sing-?box/.test(u) ?
                    "singbox" : l.searchParams.has("surge") || u.includes(
                        "surge") ? "surge&ver=4" : l.searchParams.has(
                        "quanx") || u.includes("quantumult") ? "quanx" : l
                    .searchParams.has("loon") || u.includes("loon") ?
                    "loon" : "mixed";
                u.includes("mozilla") || (a["Content-Disposition"] =
                    "attachment; filename*=utf-8''" +
                    encodeURIComponent(N.优选订阅生成.SUBNAME));
                const ce = (l.searchParams.has("surge") || u.includes(
                    "surge")) && "ss" !== N.协议类型 ? "trojan" : N.协议类型;
                let e = "";
                if ("mixed" === h) {
                    const pe = "Shadowrocket" === N.TLS分片 ? "&fragment=" +
                        encodeURIComponent("1,40-60,30-50,tlshello") :
                        "Happ" === N.TLS分片 ? "&fragment=" +
                        encodeURIComponent("3,1,tlshello") : "";
                    let t = [],
                        a = "",
                        r = [];
                    if (N.优选订阅生成.local) {
                        var v, S, T, Z, ee, m = s.KV ? await s.KV.get(b) :
                            "",
                            d = N.优选订阅生成.本地IP库.随机IP && !m ? (
                                await generateRandomIPs(n, N.优选订阅生成.本地IP库
                                    .随机数量, N.优选订阅生成.本地IP库.指定端口))[0] :
                            await parseLinesToArray(m),
                            o = !1 !== N.优选订阅生成?.追加源别名,
                            te = [],
                            x = [],
                            C = [],
                            ae = new Set;
                        for (const U of d) /^(sub|https?):\/\//i.test(U) ?
                            te.push(U) : U.includes("://") ? -1 < (v = U
                                .indexOf("#")) ? ({
                                    tag: S,
                                    ov: T
                                } = parseNoteWithOverrides(U.slice(v + 1)),
                                C.push(U.slice(0, v) + "#" + S +
                                    encodeOverrideMeta(T))) : C.push(U) : (
                                T = (S = -1 < (v = U.indexOf("#")) ? U
                                    .slice(0, v) : U).includes("*") ?
                                replaceWildcardChars(S) : S, -1 < v ? ({
                                    tag: Z,
                                    ov: ee
                                } = parseNoteWithOverrides(U.slice(v +
                                    1)), x.push(T + "#" + Z +
                                    encodeOverrideMeta(ee))) : x.push(T));
                        for (const Ce of x) {
                            var re = parseItemToAddr(Ce);
                            re && ae.add(re)
                        }
                        let e = !1;
                        if (te.length) {
                            var [c, b, m, d, o] = await fetchBestIpApi(te,
                                "443", p, o, s, i);
                            if (t = t.concat(c), d)
                                for (const Pe of d) ae.add(Pe);
                            e = Boolean(o), r = r.concat(m || []), b
                                .length && C.push(...b)
                        }
                        t = dedupeIpItems(x.concat(t));
                        const xe = !1 !== N.优选订阅生成?.追加时间戳;
                        if (C.length) {
                            const we = formatBeijingTimeTag();
                            a = C.map(e => {
                                var t = e.indexOf("#");
                                if (-1 === t) return xe ? e + "#" +
                                    encodeURIComponent(we) : e;
                                var a = e.slice(0, t),
                                    {
                                        clean: e,
                                        ov: t
                                    } = decodeOverrideMeta(e.slice(
                                        t + 1)),
                                    t = void 0 !== t.time ? t.time :
                                    xe;
                                let r = e;
                                try {
                                    r = decodeURIComponent(r)
                                } catch (e) {}
                                e = (t ? we : "") + r;
                                return e ? a + "#" +
                                    encodeURIComponent(e) : a
                            }).join("\n") + "\n"
                        }(e || 0 < x.length) && (c = extractIPsAndCIDRs(t),
                            d = recordGlobalCIDRs(s, c.cidr4Map, c
                                .cidr64Map, c.cidr48Map, ae), i
                            ?.waitUntil && i.waitUntil(d), e) && (o =
                            recordPermCIDRs(s, c), i?.waitUntil) && i
                            .waitUntil(o)
                    }
                    const de = !1 !== N.优选订阅生成?.追加时间戳,
                        ue = !1 !== N.优选订阅生成?.追加IP类型,
                        he = !1 !== N.优选订阅生成?.追加源别名,
                        fe = !0 === N.优选订阅生成?.去除原有别名,
                        me = formatBeijingTimeTag(),
                        {
                            type: ge,
                            pathFieldName: be,
                            hostFieldName: ye
                        } = getTransportConfig(N),
                        ve = /loon|surge/.test(u) || l.searchParams.has(
                            "loon") || l.searchParams.has("surge"),
                        Se = N.ECH ? "&ech=" + encodeURIComponent((N
                                .ECHConfig.SNI ? N.ECHConfig.SNI + "+" : ""
                                ) + N.ECHConfig.DNS) : "",
                        Te = N.ALPN.trim() ? "&alpn=" + encodeURIComponent(N
                            .ALPN.trim()) : "";
                    e = a + t.map((e, t) => {
                        e = e.trim().match(
                            /^(\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+)(?::(\d+))?(?:#(.*))?$/
                            );
                        if (!e) return null;
                        var [, e, a = "443", r] = e, n = e.replace(
                                /^\[|\]$/g, ""), {
                                clean: r,
                                ov: s
                            } = decodeOverrideMeta(String(r || "")),
                            i = void 0 !== s.time ? s.time : de, o =
                            void 0 !== s.alias ? s.alias : he, l =
                            void 0 !== s.iptype ? s.iptype : ue, s =
                            void 0 !== s.strip ? s.strip : fe, r = r
                            .split(SOURCE_TAG_SEP), c = 1 < r
                            .length, p = c ? (r[0] || "").trim() :
                            "", r = ((c ? r[1] : r[0]) || "")
                        .trim(), i = (i ? me : "") + (o && r ?
                                `[${r}]` : "") + (l ?
                                `[${getIpTypeTag(e)}]` : "") + ((!
                                s || !c) && p || n);
                        let d = N.完整节点路径;
                        ve && (d = d.replace(/,/g, "%2C"));
                        o = `node-${t}.example.com`;
                        return "ss" === ce ?
                            `ss://${btoa(N.SS.加密方式+":00000000-0000-4000-8000-000000000000")}@${e}:${a}?plugin=v2${encodeURIComponent(`ray-plugin;mode=websocket;host=${o};path=`+d)}#` +
                            encodeURIComponent(i) :
                            `${ce}://00000000-0000-4000-8000-000000000000@${e}:${a}?security=tls&type=${ge+Se}&${ye}=${o}&fp=${N.Fingerprint}&sni=${o}&${be}=${encodeURIComponent(getTransportPathValue(N,d))+pe}&encryption=none${Te}#` +
                            encodeURIComponent(i)
                    }).filter(Boolean).join("\n")
                } else {
                    m = N.订阅转换配置, b = (m.SUBAPI || DEFAULT_SUBAPI).replace(
                            /\/+$/, ""), d = q.map(e => {
                            var t = e.indexOf("=");
                            return -1 === t ? encodeURIComponent(e) :
                                encodeURIComponent(e.slice(0, t)) +
                                "=" + encodeURIComponent(e.slice(t + 1))
                        }).join("&"), c =
                        `${b}/sub?target=${h}&url=${encodeURIComponent(`${l.origin}/sub?target=mixed&sub=${encodeURIComponent(f)}&token=${Q}&cnIspCode=`+detectCnIsp(n)+(d?"&"+d:""))}&config=${encodeURIComponent(m.SUBCONFIG)}&emoji=${m.SUBEMOJI}&list=${m.SUBLIST}&scv=${N.跳过证书验证}&xudp=${m.XUDP}&udp=${m.UDP}&tls13=${m.TLS13}&append_type=${m.APPEND_TYPE}&sort=${m.SORT}&expand=` +
                        m.EXPAND;
                    try {
                        var ne = await fetch(c, {
                            headers: {
                                "User-Agent": "SubHub-Client/3.3"
                            }
                        });
                        if (!ne.ok) return new Response("订阅转换后端异常：" + ne
                            .statusText, {
                                status: ne.status
                            });
                        e = await ne.text()
                    } catch (e) {
                        return new Response("订阅转换后端连接失败：" + e.message, {
                            status: 502
                        })
                    }
                }
                if (!u.includes("subconverter") && t) {
                    const _e = [...N.HOSTS].sort(() => Math.random() - .5),
                        Ee = (_e.length || _e.push(p), new Map),
                        Ae = e => (Ee.has(e) || Ee.set(e,
                                replaceWildcardChars(_e[e % _e.length])), Ee
                            .get(e));
                    i = btoa(N.SS.加密方式 +
                            ":00000000-0000-4000-8000-000000000000"), o =
                        btoa(N.SS.加密方式 + ":" + g);
                    e = e.replace(/00000000-0000-4000-8000-000000000000/g,
                        g).replaceAll(i, o).replace(
                        /node-(\d+)\.example\.com/g, (e, t) => Ae(
                            parseInt(t, 10))).replace(/example\.com/g,
                    () => Ae(0))
                }
                return "mixed" !== h || u.includes("mozilla") && !l
                    .searchParams.has("b64") && !l.searchParams.has(
                        "base64") || (e = utf8ToBase64(e)), "singbox" ===
                    h ? (e = await patchSingboxConfig(e, N), a[
                            "content-type"] =
                        "application/json; charset=utf-8") : "clash" ===
                    h && (e = patchClashConfig(e, N), a["content-type"] =
                        "application/x-yaml; charset=utf-8"), new Response(
                        e, {
                            headers: a
                        })
            }
        }
        b = s.URL || s.url;
        return b ? Response.redirect(b.replace(/^http:\/\//i, "https://"),
            302) : new Response(
            "<html><head><title>403 Forbidden</title></head><body><center><h1>403 Forbidden</h1></center><hr><center>nginx</center></body></html>", {
                status: 403,
                headers: {
                    "Content-Type": "text/html; charset=utf-8"
                }
            })
    }
};
